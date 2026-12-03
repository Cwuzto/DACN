import React, { useState, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Input, Modal, Spin, Tag, message } from 'antd';
import {
    AuditOutlined,
    CloseCircleOutlined,
    CodeOutlined,
    DownloadOutlined,
    EditOutlined,
    EyeOutlined,
    FilePdfOutlined,
    FilePptOutlined,
    FileTextOutlined,
    FileWordOutlined,
    FormOutlined,
    LockOutlined,
    PlayCircleOutlined,
    ReloadOutlined,
    SafetyCertificateOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useQueryClient } from '@tanstack/react-query';

import evaluationService from '../../services/evaluationService';
import archiveService from '../../services/archiveService';
import { getAssetDownloadUrl } from '../../services/resumableUploadService';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { useCouncilDefenses, gradingCustomKeys } from '../../queries/gradingQueries';
import QueryPanel from '../../components/common/QueryPanel';
import PdfPreviewModal from '../../components/common/PdfPreviewModal';
import OutlineCouncilGradingCard from './components/OutlineCouncilGradingCard';

const COUNCIL_ROLE_LABELS = {
    CHAIRMAN: 'Chủ tịch Hội đồng',
    SECRETARY: 'Thư ký Hội đồng',
    REVIEWER: 'Phản biện viên',
    MEMBER: 'Phản biện viên',
};

const FINISHED_DEFENSE_REG_STATUSES = new Set([
    'AWAITING_FINAL_APPROVAL',
    'DEFENDED',
    'DEFENSE_PASSED',
    'DEFENSE_FAILED',
    'COMPLETED',
]);

const BM04_RECOMMENDATION_LABELS = {
    APPROVED: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    ALLOW_DEFENSE: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    PASS: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    REJECTED: { label: 'Không đồng ý cho bảo vệ', color: 'error' },
    NOT_ALLOWED: { label: 'Không đồng ý cho bảo vệ', color: 'error' },
    FAIL: { label: 'Không đồng ý cho bảo vệ', color: 'error' },
};

const isCandidateFinished = (cand) => Boolean(
    cand?.isScoreBookLocked
    || cand?.defenseResult?.scoreLocked
    || cand?.defenseResult?.isLocked
    || cand?.defenseResult?.isPublished
    || FINISHED_DEFENSE_REG_STATUSES.has(cand?.status),
);

const isUpcomingOrActiveDefenseCouncil = (council) => {
    if (!council || council.councilType === 'OUTLINE_REVIEW') return false;
    if (council.semester?.status === 'COMPLETED') return false;

    const candidates = council.registrations || council.candidates || [];
    if (candidates.length > 0) {
        return !candidates.every(isCandidateFinished);
    }

    if (council.scoreBookLocked) return false;

    if (council.defenseDate) {
        return !dayjs(council.defenseDate).isBefore(dayjs(), 'day');
    }

    return true;
};

const appendPdfViewerParams = (url) => {
    if (!url) return '';
    return url.includes('#') ? url : `${url}#navpanes=0&zoom=90`;
};

const resolveFileAccessUrl = async (file) => {
    if (!file) return '';
    if (file.assetId) {
        try {
            const dl = await getAssetDownloadUrl(file.assetId);
            if (dl?.downloadUrl || dl?.url) {
                return dl.downloadUrl || dl.url;
            }
        } catch (err) {
            console.error('Failed to get asset download url:', err);
        }
    }
    return file.demoVideoExternalUrl || file.fileUrl || '';
};

const buildDossierFileItems = (dossier) => {
    if (!dossier) return [];
    const current = dossier.currentFiles || {};
    const archive = dossier.archive || null;

    const pdfFile = current.REPORT_PDF || (
        (archive?.reportPdfFileUrl || archive?.reportFileUrl)
            ? {
                fileUrl: archive.reportPdfFileUrl || archive.reportFileUrl,
                fileName: archive.reportPdfFileName || archive.reportFileName || 'Bao_cao_khoa_luan.pdf',
                uploadedAt: archive.submittedAt,
            }
            : null
    );

    const wordFile = current.REPORT_WORD || (
        archive?.reportWordFileUrl
            ? {
                fileUrl: archive.reportWordFileUrl,
                fileName: archive.reportWordFileName || 'Bao_cao_khoa_luan.docx',
                uploadedAt: archive.submittedAt,
            }
            : null
    );

    const slideFile = current.SLIDE_PPTX || (
        archive?.slideFileUrl
            ? {
                fileUrl: archive.slideFileUrl,
                fileName: archive.slideFileName || 'Slide_trinh_bay.pptx',
                uploadedAt: archive.submittedAt,
            }
            : null
    );

    const videoFile = current.DEMO_VIDEO || (
        archive?.demoVideoUrl
            ? {
                fileUrl: archive.demoVideoUrl,
                demoVideoExternalUrl: archive.demoVideoUrl,
                fileName: 'Video Demo sản phẩm',
                uploadedAt: archive.submittedAt,
            }
            : null
    );

    const items = [
        {
            key: 'REPORT_PDF',
            label: 'Báo cáo toàn văn (PDF)',
            file: pdfFile,
            canPreviewPdf: true,
            icon: <FilePdfOutlined className="text-rose-600 text-base" />,
        },
        {
            key: 'REPORT_WORD',
            label: 'Báo cáo toàn văn (Word)',
            file: wordFile,
            canPreviewPdf: false,
            icon: <FileWordOutlined className="text-blue-600 text-base" />,
        },
        {
            key: 'SLIDE_PPTX',
            label: 'Slide trình bày bảo vệ',
            file: slideFile,
            canPreviewPdf: false,
            icon: <FilePptOutlined className="text-amber-600 text-base" />,
        },
        {
            key: 'DEMO_VIDEO',
            label: 'Video Demo sản phẩm',
            file: videoFile,
            canPreviewPdf: false,
            icon: <PlayCircleOutlined className="text-teal-600 text-base" />,
        },
    ];

    if (archive?.sourceCodeUrl) {
        items.push({
            key: 'SOURCE_CODE',
            label: 'Mã nguồn sản phẩm',
            file: {
                fileUrl: archive.sourceCodeUrl,
                fileName: archive.sourceCodeUrl,
                uploadedAt: archive.submittedAt,
            },
            canPreviewPdf: false,
            icon: <CodeOutlined className="text-slate-700 text-base" />,
        });
    }

    return items;
};

export default function GradingPage() {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const currentUser = useAuthStore((s) => s.user);
    const scope = useMemo(() => queryKeys.scope(currentUser), [currentUser]);

    const councilsQuery = useCouncilDefenses(scope);
    const councils = useMemo(
        () => (Array.isArray(councilsQuery.data) ? councilsQuery.data : []),
        [councilsQuery.data]
    );
    const [activeStage, setActiveStage] = useState('defense'); // 'defense' | 'outline'

    // Absent state
    const [absentModalVisible, setAbsentModalVisible] = useState(false);
    const [absentingReg, setAbsentingReg] = useState(null);
    const [absentMinutesText, setAbsentMinutesText] = useState('');
    const [submittingAbsent, setSubmittingAbsent] = useState(false);

    // Dossier modal & inline PDF preview state
    const [snapshotModalVisible, setSnapshotModalVisible] = useState(false);
    const [viewingDossier, setViewingDossier] = useState(null);
    const [dossierLoading, setDossierLoading] = useState(false);
    const [pdfPreviewState, setPdfPreviewState] = useState({ open: false, url: '', title: '' });

    const refreshCouncils = useCallback(async () => {
        await queryClient.invalidateQueries({ queryKey: gradingCustomKeys.councils(scope) });
    }, [queryClient, scope]);

    const handleOpenAbsentModal = (cand) => {
        setAbsentingReg(cand);
        setAbsentMinutesText(`Hội đồng xác nhận sinh viên ${cand.student?.fullName || cand.studentName} (MSSV: ${cand.student?.code || cand.studentCode}) vắng mặt không lý do vào thời điểm tổ chức bảo vệ.`);
        setAbsentModalVisible(true);
    };

    const handleConfirmMarkAbsent = async () => {
        if (!absentMinutesText.trim()) {
            message.warning('Bắt buộc nhập biên bản xác nhận vắng mặt.');
            return;
        }
        const regId = absentingReg?.registrationId || absentingReg?.id;
        if (!regId) {
            message.error('Không tìm thấy mã hồ sơ sinh viên hợp lệ.');
            return;
        }
        try {
            setSubmittingAbsent(true);
            const res = await evaluationService.markStudentAbsent(regId, {
                absentMinutesText: absentMinutesText.trim(),
            });
            if (res.success) {
                message.success('Đã lập biên bản vắng mặt thành công!');
                setAbsentModalVisible(false);
                setAbsentingReg(null);
                await refreshCouncils();
            } else {
                message.error(res.message || 'Không thể lập biên bản vắng mặt.');
            }
        } catch (err) {
            message.error(err.message || 'Lỗi khi lập biên bản vắng mặt');
        } finally {
            setSubmittingAbsent(false);
        }
    };

    const handleLockScoreBook = async (cand) => {
        const regId = cand?.registrationId || cand?.id;
        if (!regId) {
            message.error('Không tìm thấy mã hồ sơ sinh viên hợp lệ.');
            return;
        }
        try {
            const res = await evaluationService.lockScoreBookByChairman(regId);
            if (res.success) {
                message.success('Đã khóa sổ điểm Hội đồng thành công!');
                await refreshCouncils();
            } else {
                message.error(res.message || 'Không thể khóa sổ điểm.');
            }
        } catch (err) {
            message.error(err.message || 'Lỗi khi khóa sổ điểm Hội đồng');
        }
    };

    const handleViewDossier = async (cand) => {
        const regId = cand?.registrationId || cand?.id;
        if (!regId) {
            message.error('Không tìm thấy mã hồ sơ sinh viên hợp lệ.');
            return;
        }
        try {
            setDossierLoading(true);
            setViewingDossier(null);
            setSnapshotModalVisible(true);

            const [dossierRes, bm04Res] = await Promise.allSettled([
                archiveService.getDefenseDossier(regId),
                evaluationService.getBM04Record(regId),
            ]);

            const dossierData = dossierRes.status === 'fulfilled' && dossierRes.value?.success
                ? dossierRes.value.data
                : null;
            const bm04Data = bm04Res.status === 'fulfilled' && bm04Res.value?.success
                ? bm04Res.value.data
                : null;

            if (dossierData) {
                setViewingDossier({
                    ...dossierData,
                    bm04Detail: bm04Data || dossierData.linkedBm04 || null,
                    fallbackCandidate: cand,
                });
            } else {
                const errMsg = dossierRes.status === 'fulfilled'
                    ? dossierRes.value?.message
                    : dossierRes.reason?.message;
                message.error(errMsg || 'Không thể tải bộ tài liệu bảo vệ');
            }
        } catch (err) {
            message.error(err.message || 'Lỗi khi tải bộ tài liệu bảo vệ');
        } finally {
            setDossierLoading(false);
        }
    };

    const handlePreviewPdfFile = async (file, title) => {
        const url = await resolveFileAccessUrl(file);
        if (!url) {
            message.warning('Không tìm thấy đường dẫn tệp PDF để xem trực tiếp.');
            return;
        }
        setPdfPreviewState({
            open: true,
            url: appendPdfViewerParams(url),
            title: title || file?.fileName || 'Xem trước tài liệu PDF',
        });
    };

    const handleDownloadFile = async (file) => {
        const url = await resolveFileAccessUrl(file);
        if (!url) {
            message.warning('Không tìm thấy đường dẫn tải xuống của tài liệu.');
            return;
        }
        window.open(url, '_blank', 'noopener,noreferrer');
    };

    const defenseCouncils = useMemo(() => {
        return councils.filter((c) => isUpcomingOrActiveDefenseCouncil(c));
    }, [councils]);

    const outlineCouncils = useMemo(() => {
        return councils.filter((c) => c.councilType === 'OUTLINE_REVIEW');
    }, [councils]);

    const currentList = activeStage === 'defense' ? defenseCouncils : outlineCouncils;
    const dossierItems = useMemo(() => buildDossierFileItems(viewingDossier), [viewingDossier]);

    return (
        <section id="view-grading" className="view-pane active" style={{ display: 'block' }}>
            {/* 1. Header Toolbar */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }} className="flex-wrap gap-4">
                <div>
                    <h1 style={{ fontSize: 22, fontWeight: 700 }} className="font-display text-slate-900">
                        Hội Đồng Chấm Bảo Vệ Khóa Luận
                    </h1>
                    <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 2 }}>
                        Danh sách các hội đồng bạn được phân công tham gia đánh giá học thuật.
                    </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    <div className="segmented-tabs">
                        <div
                            className={`seg-tab ${activeStage === 'defense' ? 'active' : ''}`}
                            onClick={() => setActiveStage('defense')}
                        >
                            Hội đồng Khóa luận tốt nghiệp ({defenseCouncils.length} Hội đồng)
                        </div>
                        <div
                            className={`seg-tab ${activeStage === 'outline' ? 'active' : ''}`}
                            onClick={() => setActiveStage('outline')}
                        >
                            Hội đồng Thẩm định Đề cương ({outlineCouncils.length} Hội đồng)
                        </div>
                    </div>
                    <Button
                        icon={<ReloadOutlined />}
                        loading={councilsQuery.isFetching}
                        onClick={() => councilsQuery.refetch()}
                    >
                        Làm mới
                    </Button>
                </div>
            </div>

            {/* 2. Council Cards List */}
            <QueryPanel query={councilsQuery}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                    {currentList.length === 0 ? (
                        <div className="card" style={{ padding: '48px 24px', textAlign: 'center', color: 'var(--muted)' }}>
                            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                                <AuditOutlined style={{ fontSize: 22 }} />
                            </div>
                            <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--fg)' }}>
                                {activeStage === 'defense'
                                    ? 'Hiện chưa có hội đồng bảo vệ nào sắp diễn ra'
                                    : 'Chưa có Hội đồng nào trong danh mục này'}
                            </h3>
                            <p style={{ fontSize: 13, marginTop: 4 }}>
                                {activeStage === 'defense'
                                    ? 'Các hội đồng chuẩn bị có lịch bảo vệ bạn tham gia sẽ hiển thị tại đây. Các hội đồng đã hoàn tất chấm và khóa sổ toàn bộ sinh viên sẽ tự động ẩn.'
                                    : 'Phòng Đào tạo & Ban Chủ nhiệm Viện sẽ thông báo khi có quyết định phân công chính thức.'}
                            </p>
                        </div>
                    ) : activeStage === 'outline' ? (
                        currentList.map((council) => (
                            <OutlineCouncilGradingCard
                                key={council.id}
                                council={council}
                                onRefreshParent={refreshCouncils}
                            />
                        ))
                    ) : (
                        currentList.map((council, idx) => {
                            const members = council.members || [];
                            const chairman = members.find((m) => m.roleInCouncil === 'CHAIRMAN' || m.role === 'CHAIRMAN')?.lecturer?.fullName || 'Chưa phân công';
                            const secretary = members.find((m) => m.roleInCouncil === 'SECRETARY' || m.role === 'SECRETARY')?.lecturer?.fullName || 'Chưa phân công';
                            const reviewer = members.find((m) => m.roleInCouncil === 'REVIEWER' || m.role === 'REVIEWER')?.lecturer?.fullName || 'Chưa phân công';
                            const resolvedMyRole = council.myRole
                                || members.find((m) => Number(m.lecturerId) === Number(currentUser?.id))?.roleInCouncil
                                || null;
                            const myRoleLabel = COUNCIL_ROLE_LABELS[resolvedMyRole] || 'Thành viên Hội đồng';

                            const candidates = council.registrations || council.candidates || [];
                            const myLockedCount = candidates.filter((cand) => {
                                const isAbsent = (cand.attendanceStatus || cand.defenseResult?.attendanceStatus) === 'ABSENT';
                                if (isAbsent) return true;
                                return (cand.memberScores || []).some(
                                    (s) => Number(s.evaluatorId) === Number(currentUser?.id) && (s.scoreLocked || s.isLocked)
                                );
                            }).length;

                            return (
                                <div key={council.id || idx} className="card" style={{ marginBottom: 0 }}>
                                    <div className="card-head flex-wrap gap-3" style={{ background: '#F0FDFA' }}>
                                        <div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }} className="flex-wrap">
                                                <span className="card-title" style={{ color: '#0F766E' }}>
                                                    {council.name || `Hội Đồng ${idx + 1}`}
                                                </span>
                                                <span className="tag teal">
                                                    Vai trò: {myRoleLabel}
                                                </span>
                                            </div>
                                            <div className="card-subtitle" style={{ color: '#115E59' }}>
                                                Ngày bảo vệ: <strong>{council.defenseDate ? dayjs(council.defenseDate).format('dddd, DD/MM/YYYY') : 'Chưa xếp ngày'}</strong> · Địa điểm: <strong>{council.location || 'Chưa phân phòng'}</strong>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="tag green">
                                                Tiến độ của bạn: {myLockedCount} / {candidates.length} SV đã khóa phiếu
                                            </span>
                                        </div>
                                    </div>

                                    <div style={{ padding: '12px 20px', background: '#F8FAFC', borderBottom: '1px solid var(--border)', fontSize: '12.5px' }}>
                                        <strong>Cơ cấu Hội đồng 3 thành viên:</strong> Chủ tịch: <strong>{chairman}</strong> · Thư ký: <strong>{secretary}</strong> · Phản biện viên: <strong>{reviewer}</strong>
                                    </div>

                                    <div className="table-wrap overflow-x-auto">
                                        <table>
                                            <thead>
                                                <tr>
                                                    <th>Ca thi</th>
                                                    <th>Sinh viên bảo vệ</th>
                                                    <th>Tên Đề tài Khóa luận</th>
                                                    <th>Giảng viên HD</th>
                                                    <th>Tiến độ Hội đồng</th>
                                                    <th>Phiếu chấm của bạn</th>
                                                    <th style={{ textAlign: 'right' }}>Thao tác</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {candidates.length === 0 ? (
                                                    <tr>
                                                        <td colSpan={7} style={{ textAlign: 'center', padding: '24px 16px', color: 'var(--muted)' }}>
                                                            Danh sách ca thi đang được Phòng Đào tạo sắp xếp.
                                                        </td>
                                                    </tr>
                                                ) : (
                                                    candidates.map((cand, cIdx) => {
                                                        const sName = cand.student?.fullName || cand.studentName || 'Sinh viên';
                                                        const sCode = cand.student?.code || cand.studentCode || 'N/A';
                                                        const displayTitle = cand.effectiveTitle || cand.adjustedTitle || cand.topic?.title || 'Đề tài tốt nghiệp';
                                                        const hasAdjustedTitle = Boolean(cand.adjustedTitle && cand.topic?.title && cand.adjustedTitle !== cand.topic.title);
                                                        const score = cand.defenseResult?.finalScore ?? cand.finalScore ?? null;
                                                        const hasScore = score !== null && score !== undefined;
                                                        const mentorName = cand.topic?.mentor?.fullName || cand.mentorName || 'Chưa phân công';
                                                        const isChairman = resolvedMyRole === 'CHAIRMAN';
                                                        const isAbsent = (cand.attendanceStatus || cand.defenseResult?.attendanceStatus) === 'ABSENT';
                                                        const isLocked = Boolean(cand.isScoreBookLocked || cand.defenseResult?.scoreLocked || cand.defenseResult?.isLocked);
                                                        const lockedCount = cand.lockedScoreCount ?? (cand.memberScores?.filter((m) => m.scoreLocked || m.isLocked)?.length || 0);
                                                        const totalScorers = cand.totalScorers ?? (council.members?.filter((m) => m.isScoringMember !== false)?.length || 3);

                                                        const myScore = (cand.memberScores || []).find(
                                                            (s) => Number(s.evaluatorId) === Number(currentUser?.id)
                                                        );
                                                        const isMyScoreLocked = Boolean(myScore?.scoreLocked || myScore?.isLocked);
                                                        const hasMyDraft = Boolean(
                                                            myScore
                                                            && !isMyScoreLocked
                                                            && myScore.finalScore !== null
                                                            && myScore.finalScore !== undefined
                                                        );

                                                        const shiftCode = cand.defenseShift || cand.defenseSessionShift;
                                                        const shiftLabel = shiftCode === 'MORNING'
                                                            ? 'Ca Sáng (07:00–11:00)'
                                                            : shiftCode === 'AFTERNOON'
                                                                ? 'Ca Chiều (13:00–17:00)'
                                                                : 'Chưa xếp ca';
                                                        const orderNum = cand.orderInShift || cand.defenseOrderInShift;
                                                        const orderLabel = orderNum ? `#${orderNum}` : `#${cIdx + 1}`;

                                                        return (
                                                            <tr key={cand.id || cIdx}>
                                                                <td className="mono" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                                                                    <div className="font-bold text-slate-800">{shiftLabel}</div>
                                                                    <div className="text-xs text-slate-500 font-semibold">{orderLabel}</div>
                                                                    <Button
                                                                        size="small"
                                                                        type="link"
                                                                        icon={<FileTextOutlined />}
                                                                        onClick={() => handleViewDossier(cand)}
                                                                        className="p-0 text-xs text-teal-700 mt-1"
                                                                    >
                                                                        Tài liệu báo cáo
                                                                    </Button>
                                                                </td>
                                                                <td style={{ whiteSpace: 'nowrap' }}>
                                                                    <strong>{sName}</strong>
                                                                    <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                                                                        {sCode}
                                                                    </div>
                                                                </td>
                                                                <td style={{ minWidth: 220 }}>
                                                                    <div style={{ fontWeight: 600 }} className="text-slate-900">
                                                                        {displayTitle}
                                                                    </div>
                                                                    <div className="flex items-center gap-2 flex-wrap mt-0.5">
                                                                        {cand.topic?.code && (
                                                                            <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                                                                                {cand.topic.code}
                                                                            </span>
                                                                        )}
                                                                        {hasAdjustedTitle && (
                                                                            <Tag color="blue" style={{ fontSize: 10, marginInlineEnd: 0 }}>
                                                                                Đã điều chỉnh tên
                                                                            </Tag>
                                                                        )}
                                                                    </div>
                                                                </td>
                                                                <td style={{ whiteSpace: 'nowrap' }}>{mentorName}</td>
                                                                <td style={{ whiteSpace: 'nowrap' }}>
                                                                    {isAbsent ? (
                                                                        <Tag color="error" className="font-bold">
                                                                            VẮNG MẶT
                                                                        </Tag>
                                                                    ) : hasScore ? (
                                                                        <strong className="mono" style={{ color: 'var(--primary)', fontSize: 14 }}>
                                                                            {Number(score).toFixed(2)} / 10
                                                                        </strong>
                                                                    ) : (
                                                                        <span className="text-xs font-semibold text-slate-600">
                                                                            Chờ đủ phiếu
                                                                        </span>
                                                                    )}
                                                                    <div className="text-[11px] text-slate-500 mt-1">
                                                                        <strong>{lockedCount} / {totalScorers}</strong> thành viên đã khóa
                                                                    </div>
                                                                    {isLocked && !isAbsent && (
                                                                        <div className="mt-1">
                                                                            <Tag color="cyan" style={{ fontSize: 11, marginInlineEnd: 0 }}>
                                                                                Đã khóa sổ điểm
                                                                            </Tag>
                                                                        </div>
                                                                    )}
                                                                </td>
                                                                <td style={{ whiteSpace: 'nowrap' }}>
                                                                    {isAbsent ? (
                                                                        <Tag color="error">Đã xác nhận vắng</Tag>
                                                                    ) : isMyScoreLocked ? (
                                                                        <Tag color="success" className="font-semibold">
                                                                            Đã khóa phiếu ({Number(myScore.finalScore).toFixed(2)} đ)
                                                                        </Tag>
                                                                    ) : hasMyDraft ? (
                                                                        <Tag color="warning" className="font-semibold">
                                                                            Đang lưu nháp ({Number(myScore.finalScore).toFixed(2)} đ)
                                                                        </Tag>
                                                                    ) : (
                                                                        <Tag className="text-slate-600 bg-slate-100 border-slate-200">
                                                                            Chưa chấm
                                                                        </Tag>
                                                                    )}
                                                                </td>
                                                                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                                                    <div className="flex flex-col items-end gap-1.5">
                                                                        {!isAbsent && (
                                                                            isMyScoreLocked || isLocked ? (
                                                                                <Button
                                                                                    size="small"
                                                                                    icon={<EyeOutlined />}
                                                                                    onClick={() => navigate(`/lecturer/grading/sheet/${cand.id}`)}
                                                                                >
                                                                                    Xem phiếu đã khóa
                                                                                </Button>
                                                                            ) : hasMyDraft ? (
                                                                                <Button
                                                                                    size="small"
                                                                                    icon={<EditOutlined />}
                                                                                    onClick={() => navigate(`/lecturer/grading/sheet/${cand.id}`)}
                                                                                >
                                                                                    Tiếp tục chấm
                                                                                </Button>
                                                                            ) : (
                                                                                <Button
                                                                                    size="small"
                                                                                    type="primary"
                                                                                    icon={<FormOutlined />}
                                                                                    onClick={() => navigate(`/lecturer/grading/sheet/${cand.id}`)}
                                                                                >
                                                                                    Vào chấm điểm
                                                                                </Button>
                                                                            )
                                                                        )}
                                                                        {isChairman && !isAbsent && !isLocked && (
                                                                            <Button
                                                                                size="small"
                                                                                danger
                                                                                icon={<CloseCircleOutlined />}
                                                                                onClick={() => handleOpenAbsentModal(cand)}
                                                                            >
                                                                                Biên bản vắng mặt
                                                                            </Button>
                                                                        )}
                                                                        {isChairman && !isLocked && (
                                                                            <Button
                                                                                size="small"
                                                                                type="primary"
                                                                                icon={<LockOutlined />}
                                                                                onClick={() => handleLockScoreBook(cand)}
                                                                                disabled={isAbsent ? !(cand.defenseResult?.absentMinutesText || cand.absentMinutesText) : lockedCount < totalScorers}
                                                                                className="bg-amber-600 hover:bg-amber-700"
                                                                            >
                                                                                Khóa sổ điểm
                                                                            </Button>
                                                                        )}
                                                                    </div>
                                                                </td>
                                                            </tr>
                                                        );
                                                    })
                                                )}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>
            </QueryPanel>

            {/* Modal Lập Biên Bản Vắng Mặt */}
            <Modal
                title={`Lập Biên bản Xác nhận Vắng mặt cho SV ${absentingReg?.student?.fullName || absentingReg?.studentName || ''}`}
                open={absentModalVisible}
                onOk={handleConfirmMarkAbsent}
                onCancel={() => {
                    setAbsentModalVisible(false);
                    setAbsentingReg(null);
                }}
                confirmLoading={submittingAbsent}
                okText="Xác nhận vắng mặt"
                cancelText="Hủy"
                okButtonProps={{ danger: true }}
                destroyOnHidden
            >
                <div className="space-y-4 py-2">
                    <p className="text-xs text-slate-600">
                        Xác nhận sinh viên vắng mặt trong buổi bảo vệ. Hệ thống sẽ ghi nhận trạng thái vắng mặt, hủy các phiếu chấm nháp và cho phép Chủ tịch khóa sổ điểm không cần phiếu của các thành viên.
                    </p>
                    <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Nội dung biên bản xác nhận <span className="text-rose-500">*</span>
                        </label>
                        <Input.TextArea
                            rows={4}
                            value={absentMinutesText}
                            onChange={(e) => setAbsentMinutesText(e.target.value)}
                            placeholder="Nhập nội dung biên bản vắng mặt..."
                        />
                    </div>
                </div>
            </Modal>

            {/* Modal Xem Bộ Tài Liệu Bảo Vệ & Phiếu Nhận Xét GVHD */}
            <Modal
                title="Hồ sơ Tài liệu Bảo vệ & Phiếu nhận xét GVHD"
                open={snapshotModalVisible}
                onCancel={() => {
                    setSnapshotModalVisible(false);
                    setViewingDossier(null);
                }}
                footer={[
                    <Button key="close" onClick={() => setSnapshotModalVisible(false)}>
                        Đóng
                    </Button>,
                ]}
                width="min(760px, 95vw)"
                destroyOnHidden
            >
                {dossierLoading ? (
                    <div className="p-10 text-center">
                        <Spin tip="Đang tải hồ sơ tài liệu bảo vệ..." />
                    </div>
                ) : viewingDossier ? (
                    <div className="space-y-4 py-2 text-xs">
                        {/* Topic & Student Header */}
                        <div className="p-3.5 bg-teal-50 border border-teal-200 rounded-lg">
                            <div className="font-bold text-teal-900 text-sm leading-snug">
                                {viewingDossier.effectiveTitle
                                    || viewingDossier.adjustedTitle
                                    || viewingDossier.topic?.title
                                    || viewingDossier.fallbackCandidate?.effectiveTitle
                                    || viewingDossier.fallbackCandidate?.topic?.title
                                    || 'Đề tài tốt nghiệp'}
                            </div>
                            <div className="text-teal-800 mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                                <span>
                                    Sinh viên: <strong>{viewingDossier.student?.fullName || viewingDossier.fallbackCandidate?.student?.fullName || '—'}</strong> ({viewingDossier.student?.code || viewingDossier.fallbackCandidate?.student?.code || '—'})
                                </span>
                                {(viewingDossier.topic?.mentor?.fullName || viewingDossier.fallbackCandidate?.topic?.mentor?.fullName) && (
                                    <span>
                                        GVHD: <strong>{viewingDossier.topic?.mentor?.fullName || viewingDossier.fallbackCandidate?.topic?.mentor?.fullName}</strong>
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* Uploaded Defense Files */}
                        <div>
                            <div className="font-bold text-slate-800 text-sm mb-2">
                                Tài liệu báo cáo sinh viên đã nộp
                            </div>
                            <div className="space-y-2">
                                {dossierItems.map((item) => {
                                    const hasFile = Boolean(item.file && (item.file.assetId || item.file.fileUrl || item.file.demoVideoExternalUrl));
                                    return (
                                        <div
                                            key={item.key}
                                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-lg"
                                        >
                                            <div className="flex items-start gap-2.5 min-w-0">
                                                <div className="mt-0.5 shrink-0">{item.icon}</div>
                                                <div className="min-w-0">
                                                    <div className="font-semibold text-slate-800">{item.label}</div>
                                                    {hasFile ? (
                                                        <div className="text-slate-600 truncate">
                                                            {item.file.fileName || item.file.fileUrl}
                                                            {item.file.versionNumber ? ` (v${item.file.versionNumber})` : ''}
                                                            {item.file.uploadedAt ? ` · ${dayjs(item.file.uploadedAt).format('DD/MM/YYYY HH:mm')}` : ''}
                                                        </div>
                                                    ) : (
                                                        <div className="text-slate-400 italic">Sinh viên chưa nộp tệp này</div>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                {hasFile ? (
                                                    <>
                                                        {item.canPreviewPdf && (
                                                            <Button
                                                                size="small"
                                                                type="primary"
                                                                icon={<EyeOutlined />}
                                                                onClick={() => handlePreviewPdfFile(item.file, `${item.label} — ${viewingDossier.student?.fullName || ''}`)}
                                                            >
                                                                Xem trực tiếp PDF
                                                            </Button>
                                                        )}
                                                        <Button
                                                            size="small"
                                                            icon={<DownloadOutlined />}
                                                            onClick={() => handleDownloadFile(item.file)}
                                                        >
                                                            {item.key === 'DEMO_VIDEO' || item.key === 'SOURCE_CODE' ? 'Mở liên kết' : 'Tải xuống'}
                                                        </Button>
                                                    </>
                                                ) : (
                                                    <Tag color="default">Chưa nộp</Tag>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* BM04 Mentor Review Section */}
                        <div>
                            <div className="font-bold text-slate-800 text-sm mb-2 flex items-center gap-1.5">
                                <SafetyCertificateOutlined className="text-teal-700" />
                                <span>Phiếu nhận xét của Giảng viên hướng dẫn (BM04)</span>
                            </div>
                            {viewingDossier.bm04Detail ? (
                                <div className="p-3.5 bg-white border border-slate-200 rounded-lg space-y-2.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="font-semibold text-slate-700">Đề xuất của GVHD:</span>
                                            {(() => {
                                                const recKey = viewingDossier.bm04Detail.defenseRecommendation || viewingDossier.bm04Detail.conclusion || viewingDossier.bm04Detail.status;
                                                const recCfg = BM04_RECOMMENDATION_LABELS[recKey];
                                                if (recCfg) {
                                                    return <Tag color={recCfg.color} className="font-semibold">{recCfg.label}</Tag>;
                                                }
                                                return <Tag color="blue">{recKey || 'Đã xác nhận'}</Tag>;
                                            })()}
                                            {viewingDossier.bm04Detail.signedAt && (
                                                <span className="text-slate-500">
                                                    Ký lúc {dayjs(viewingDossier.bm04Detail.signedAt).format('DD/MM/YYYY HH:mm')}
                                                </span>
                                            )}
                                        </div>
                                        {viewingDossier.bm04Detail.finalPdfFileUrl && (
                                            <Button
                                                size="small"
                                                icon={<EyeOutlined />}
                                                onClick={() => handlePreviewPdfFile(
                                                    { fileUrl: viewingDossier.bm04Detail.finalPdfFileUrl },
                                                    'Phiếu nhận xét của Giảng viên hướng dẫn (BM04)'
                                                )}
                                            >
                                                Xem PDF BM04
                                            </Button>
                                        )}
                                    </div>

                                    {(viewingDossier.bm04Detail.thesisFormatScore != null
                                        || viewingDossier.bm04Detail.researchContentScore != null
                                        || viewingDossier.bm04Detail.applicabilityScore != null
                                        || viewingDossier.bm04Detail.attitudeScore != null) && (
                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                                            <div className="p-2 bg-slate-50 rounded border border-slate-200">
                                                <div className="text-[11px] text-slate-500">Hình thức báo cáo</div>
                                                <div className="font-bold text-slate-800 mono">{viewingDossier.bm04Detail.thesisFormatScore ?? '—'}</div>
                                            </div>
                                            <div className="p-2 bg-slate-50 rounded border border-slate-200">
                                                <div className="text-[11px] text-slate-500">Nội dung nghiên cứu</div>
                                                <div className="font-bold text-slate-800 mono">{viewingDossier.bm04Detail.researchContentScore ?? '—'}</div>
                                            </div>
                                            <div className="p-2 bg-slate-50 rounded border border-slate-200">
                                                <div className="text-[11px] text-slate-500">Tính ứng dụng</div>
                                                <div className="font-bold text-slate-800 mono">{viewingDossier.bm04Detail.applicabilityScore ?? '—'}</div>
                                            </div>
                                            <div className="p-2 bg-slate-50 rounded border border-slate-200">
                                                <div className="text-[11px] text-slate-500">Thái độ làm việc</div>
                                                <div className="font-bold text-slate-800 mono">{viewingDossier.bm04Detail.attitudeScore ?? '—'}</div>
                                            </div>
                                        </div>
                                    )}

                                    {viewingDossier.bm04Detail.generalNotes && (
                                        <div className="p-2.5 bg-slate-50 rounded border border-slate-200 text-slate-700 leading-relaxed">
                                            <div className="font-semibold text-slate-800 mb-0.5">Nhận xét chi tiết của GVHD:</div>
                                            <div>{viewingDossier.bm04Detail.generalNotes}</div>
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-500">
                                    Chưa có dữ liệu Phiếu nhận xét của Giảng viên hướng dẫn.
                                </div>
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="p-6 text-center text-slate-500">
                        Chưa có dữ liệu tài liệu bảo vệ cho hồ sơ này.
                    </div>
                )}
            </Modal>

            {/* Modal Xem trực tiếp PDF */}
            <PdfPreviewModal
                open={pdfPreviewState.open}
                onCancel={() => setPdfPreviewState({ open: false, url: '', title: '' })}
                url={pdfPreviewState.url}
                title={pdfPreviewState.title}
            />
        </section>
    );
}
