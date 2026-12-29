import React, { useState, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Dropdown, Input, Modal, Progress, Segmented, Spin, Tag, Tooltip, message } from 'antd';
import {
    AuditOutlined,
    ClockCircleOutlined,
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
    MoreOutlined,
    PlayCircleOutlined,
    ReloadOutlined,
    SafetyCertificateOutlined,
    SunOutlined,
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
import useMobileViewport from '../../hooks/useMobileViewport';
import { formatMentorDisplayName } from '../../utils/academicTitle';
import { extractAssetIdFromUrl, openSafeExternalUrl } from '../../utils/portalSafety';

const COUNCIL_ROLE_LABELS = {
    CHAIRMAN: 'Chủ tịch Hội đồng',
    SECRETARY: 'Thư ký Hội đồng',
    REVIEWER: 'Phản biện viên',
    MEMBER: 'Phản biện viên',
};

const SHIFT_SECTIONS = [
    {
        key: 'MORNING',
        label: 'Ca Sáng',
        timeRange: '07:00 – 11:00',
        headerClass: 'bg-amber-50/80 border-amber-200 text-amber-900',
        badgeColor: 'gold',
        icon: <SunOutlined className="text-amber-600" />,
    },
    {
        key: 'AFTERNOON',
        label: 'Ca Chiều',
        timeRange: '13:00 – 17:00',
        headerClass: 'bg-sky-50/80 border-sky-200 text-sky-900',
        badgeColor: 'blue',
        icon: <ClockCircleOutlined className="text-sky-600" />,
    },
    {
        key: 'UNASSIGNED',
        label: 'Chưa xếp ca',
        timeRange: 'Chờ phân ca',
        headerClass: 'bg-slate-50 border-slate-200 text-slate-800',
        badgeColor: 'default',
        icon: <ClockCircleOutlined className="text-slate-500" />,
    },
];

const SHORT_ROLE_CHIPS = [
    { role: 'CHAIRMAN', shortLabel: 'CT', title: 'Chủ tịch' },
    { role: 'SECRETARY', shortLabel: 'TK', title: 'Thư ký' },
    { role: 'REVIEWER', shortLabel: 'PB', title: 'Phản biện' },
];

const FINISHED_DEFENSE_REG_STATUSES = new Set([
    'AWAITING_FINAL_APPROVAL',
    'DEFENDED',
    'DEFENSE_PASSED',
    'DEFENSE_FAILED',
    'COMPLETED',
]);

const BM04_RECOMMENDATION_LABELS = {
    APPROVE_FOR_DEFENSE: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    AGREED_FOR_DEFENSE: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    APPROVED: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    ALLOW_DEFENSE: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    SIGNED_APPROVED: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    PASS: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    NOT_APPROVE_FOR_DEFENSE: { label: 'Không đồng ý cho bảo vệ', color: 'error' },
    NOT_AGREED_FOR_DEFENSE: { label: 'Không đồng ý cho bảo vệ', color: 'error' },
    REJECTED: { label: 'Không đồng ý cho bảo vệ', color: 'error' },
    NOT_ALLOWED: { label: 'Không đồng ý cho bảo vệ', color: 'error' },
    PENDING_INSTITUTE_REVIEW: { label: 'Chờ Viện thẩm định', color: 'warning' },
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

const resolveFileAccessUrl = async (file, { inline = false } = {}) => {
    if (!file) return '';
    const resolvedAssetId = file.assetId || extractAssetIdFromUrl(file.demoVideoExternalUrl || file.fileUrl);
    if (resolvedAssetId) {
        try {
            const dl = await getAssetDownloadUrl(resolvedAssetId, { inline });
            if (dl?.downloadUrl || dl?.url) {
                return dl.downloadUrl || dl.url;
            }
        } catch (err) {
            console.error('Failed to get asset download url:', err);
        }
    }
    return file.demoVideoExternalUrl || file.fileUrl || '';
};

const toYouTubeEmbedUrl = (rawUrl) => {
    if (typeof rawUrl !== 'string') return null;
    try {
        const parsed = new URL(rawUrl.trim());
        if (parsed.hostname.includes('youtube.com')) {
            const v = parsed.searchParams.get('v');
            if (v) return `https://www.youtube.com/embed/${v}`;
        }
        if (parsed.hostname === 'youtu.be') {
            const id = parsed.pathname.replace(/^\//, '');
            if (id) return `https://www.youtube.com/embed/${id}`;
        }
    } catch (_) {
        return null;
    }
    return null;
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
    const { isMobile } = useMobileViewport();
    const currentUser = useAuthStore((s) => s.user);
    const scope = useMemo(() => queryKeys.scope(currentUser), [currentUser]);

    const councilsQuery = useCouncilDefenses(scope);
    const councils = useMemo(
        () => (Array.isArray(councilsQuery.data) ? councilsQuery.data : []),
        [councilsQuery.data]
    );
    const [activeStage, setActiveStage] = useState('defense'); // 'defense' | 'outline'
    const [shiftFilterByCouncil, setShiftFilterByCouncil] = useState({});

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
    const [docPreviewState, setDocPreviewState] = useState({ open: false, kind: 'office', url: '', rawUrl: '', title: '', file: null });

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
                const mergedBm04 = (bm04Data || dossierData.linkedBm04)
                    ? {
                        ...(dossierData.linkedBm04 || {}),
                        ...(bm04Data || {}),
                        advisorScore: bm04Data?.advisorScore ?? dossierData.linkedBm04?.advisorScore ?? cand?.advisorScore ?? null,
                    }
                    : null;
                setViewingDossier({
                    ...dossierData,
                    bm04Detail: mergedBm04,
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
        const url = await resolveFileAccessUrl(file, { inline: true });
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

    const handlePreviewDossierFile = async (itemKey, file, title) => {
        if (!file) return;
        if (itemKey === 'REPORT_PDF') {
            await handlePreviewPdfFile(file, title);
            return;
        }
        if (itemKey === 'DEMO_VIDEO' && file.demoVideoExternalUrl) {
            const ytEmbed = toYouTubeEmbedUrl(file.demoVideoExternalUrl);
            if (ytEmbed) {
                setDocPreviewState({
                    open: true,
                    kind: 'iframe',
                    url: ytEmbed,
                    rawUrl: file.demoVideoExternalUrl,
                    title: title || 'Video Demo sản phẩm',
                    file,
                });
                return;
            }
            openSafeExternalUrl(file.demoVideoExternalUrl);
            return;
        }

        const url = await resolveFileAccessUrl(file, { inline: true });
        if (!url) {
            message.warning('Không tìm thấy đường dẫn tài liệu để xem trước.');
            return;
        }

        if (itemKey === 'DEMO_VIDEO') {
            setDocPreviewState({
                open: true,
                kind: 'video',
                url,
                rawUrl: url,
                title: title || file?.fileName || 'Video Demo sản phẩm',
                file,
            });
            return;
        }

        let canUseOfficeViewer = false;
        try {
            const parsed = new URL(url, window.location.origin);
            const isLocal = ['localhost', '127.0.0.1'].includes(parsed.hostname);
            canUseOfficeViewer = parsed.protocol === 'https:' && !isLocal;
        } catch (_) {
            canUseOfficeViewer = false;
        }

        setDocPreviewState({
            open: true,
            kind: canUseOfficeViewer ? 'office' : 'fallback',
            url: canUseOfficeViewer ? `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(url)}` : url,
            rawUrl: url,
            title: title || file?.fileName || 'Xem trước tài liệu',
            file,
        });
    };

    const handleDownloadFile = async (file) => {
        const url = await resolveFileAccessUrl(file, { inline: false });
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
        <section id="view-grading" className="view-pane active min-w-0 max-w-full" style={{ display: 'block' }}>
            {/* 1. Header Toolbar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-5">
                <div className="min-w-0">
                    <h1 style={{ fontSize: 22, fontWeight: 700 }} className="font-display text-slate-900">
                        Hội Đồng Chấm Bảo Vệ Khóa Luận
                    </h1>
                    <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 2 }}>
                        Danh sách các hội đồng bạn được phân công tham gia đánh giá học thuật.
                    </p>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
                    <div className="segmented-tabs flex-col sm:flex-row w-full sm:w-auto max-w-full" role="tablist">
                        <div
                            role="tab"
                            tabIndex={0}
                            aria-selected={activeStage === 'defense'}
                            className={`seg-tab text-center sm:text-left min-h-[40px] sm:min-h-0 flex items-center justify-center sm:justify-start ${activeStage === 'defense' ? 'active' : ''}`}
                            onClick={() => setActiveStage('defense')}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setActiveStage('defense');
                                }
                            }}
                        >
                            Hội đồng Khóa luận tốt nghiệp ({defenseCouncils.length} Hội đồng)
                        </div>
                        <div
                            role="tab"
                            tabIndex={0}
                            aria-selected={activeStage === 'outline'}
                            className={`seg-tab text-center sm:text-left min-h-[40px] sm:min-h-0 flex items-center justify-center sm:justify-start ${activeStage === 'outline' ? 'active' : ''}`}
                            onClick={() => setActiveStage('outline')}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setActiveStage('outline');
                                }
                            }}
                        >
                            Hội đồng Thẩm định Đề cương ({outlineCouncils.length} Hội đồng)
                        </div>
                    </div>
                    <Button
                        icon={<ReloadOutlined />}
                        loading={councilsQuery.isFetching}
                        onClick={() => councilsQuery.refetch()}
                        className="w-full sm:w-auto min-h-[40px] sm:min-h-0 shrink-0"
                    >
                        Làm mới
                    </Button>
                </div>
            </div>

            {/* 2. Council Cards List */}
            <QueryPanel query={councilsQuery}>
                <div className="flex flex-col gap-5 min-w-0">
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
                            const chairmanMember = members.find((m) => m.roleInCouncil === 'CHAIRMAN' || m.role === 'CHAIRMAN');
                            const secretaryMember = members.find((m) => m.roleInCouncil === 'SECRETARY' || m.role === 'SECRETARY');
                            const reviewerMember = members.find((m) => m.roleInCouncil === 'REVIEWER' || m.role === 'REVIEWER');
                            const chairman = formatMentorDisplayName(chairmanMember?.lecturer, 'Chưa phân công');
                            const secretary = formatMentorDisplayName(secretaryMember?.lecturer, 'Chưa phân công');
                            const reviewer = formatMentorDisplayName(reviewerMember?.lecturer, 'Chưa phân công');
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

                            const groupedByShift = SHIFT_SECTIONS.map((section) => {
                                const items = candidates
                                    .filter((cand) => {
                                        const rawShift = cand.defenseShift || cand.defenseSessionShift || 'UNASSIGNED';
                                        return rawShift === section.key;
                                    })
                                    .sort((a, b) => {
                                        const orderA = Number(a.orderInShift || a.defenseOrderInShift || 9999);
                                        const orderB = Number(b.orderInShift || b.defenseOrderInShift || 9999);
                                        if (orderA !== orderB) return orderA - orderB;
                                        return Number(a.id || 0) - Number(b.id || 0);
                                    });
                                const lockedInShift = items.filter((cand) => {
                                    const isAbsent = (cand.attendanceStatus || cand.defenseResult?.attendanceStatus) === 'ABSENT';
                                    if (isAbsent) return true;
                                    return (cand.memberScores || []).some(
                                        (s) => Number(s.evaluatorId) === Number(currentUser?.id) && (s.scoreLocked || s.isLocked)
                                    );
                                }).length;
                                return { ...section, items, lockedInShift };
                            });

                            const activeShiftFilter = shiftFilterByCouncil[council.id] || 'ALL';
                            const visibleShiftGroups = groupedByShift.filter((g) => {
                                if (g.items.length === 0) return false;
                                if (activeShiftFilter === 'ALL') return true;
                                return g.key === activeShiftFilter;
                            });

                            const shiftOptions = [
                                { label: `Tất cả (${candidates.length})`, value: 'ALL' },
                                ...groupedByShift
                                    .filter((g) => g.items.length > 0)
                                    .map((g) => ({
                                        label: `${g.label} (${g.items.length})`,
                                        value: g.key,
                                    })),
                            ];

                            const renderMemberProgressChips = (cand) => {
                                const scoringMembers = (council.members || []).filter(
                                    (m) => m.isActive !== false && m.isScoringMember !== false
                                );
                                return (
                                    <div className="flex items-center gap-1 flex-wrap mt-1">
                                        {SHORT_ROLE_CHIPS.map((chip) => {
                                            const member = scoringMembers.find(
                                                (m) => (m.roleInCouncil || m.role) === chip.role
                                            );
                                            if (!member) return null;
                                            const scoreRow = (cand.memberScores || []).find(
                                                (s) => Number(s.evaluatorId) === Number(member.lecturerId)
                                            );
                                            const locked = Boolean(scoreRow?.scoreLocked || scoreRow?.isLocked);
                                            const drafted = Boolean(
                                                scoreRow && !locked && scoreRow.finalScore !== null && scoreRow.finalScore !== undefined
                                            );
                                            const chipClass = locked
                                                ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                                                : drafted
                                                    ? 'bg-amber-50 text-amber-700 border-amber-300'
                                                    : 'bg-slate-50 text-slate-500 border-slate-200';
                                            const stateText = locked
                                                ? `Đã khóa (${Number(scoreRow.finalScore).toFixed(2)}đ)`
                                                : drafted
                                                    ? 'Đang lưu nháp'
                                                    : 'Chưa chấm';
                                            return (
                                                <Tooltip
                                                    key={chip.role}
                                                    title={`${chip.title} (${member.lecturer?.fullName || 'GV'}): ${stateText}`}
                                                >
                                                    <span
                                                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold border ${chipClass}`}
                                                    >
                                                        {chip.shortLabel}
                                                    </span>
                                                </Tooltip>
                                            );
                                        })}
                                    </div>
                                );
                            };

                            return (
                                <div key={council.id || idx} className="card min-w-0 max-w-full overflow-hidden" style={{ marginBottom: 0 }}>
                                    <div className="card-head flex-wrap gap-3 px-4 py-3 sm:px-5 sm:py-4" style={{ background: '#F0FDFA' }}>
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="card-title break-words" style={{ color: '#0F766E' }}>
                                                    {council.name || `Hội Đồng ${idx + 1}`}
                                                </span>
                                                <span className="tag teal">
                                                    Vai trò: {myRoleLabel}
                                                </span>
                                            </div>
                                            <div className="card-subtitle break-words" style={{ color: '#115E59' }}>
                                                Ngày bảo vệ: <strong>{council.defenseDate ? dayjs(council.defenseDate).format('dddd, DD/MM/YYYY') : 'Chưa xếp ngày'}</strong> · Địa điểm: <strong>{council.location || 'Chưa phân phòng'}</strong>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="tag green">
                                                Tiến độ của bạn: {myLockedCount} / {candidates.length} SV đã khóa phiếu
                                            </span>
                                        </div>
                                    </div>

                                    <div className="px-4 py-2.5 sm:px-5 bg-slate-50 border-b border-slate-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                            <span><strong>Cơ cấu Hội đồng:</strong></span>
                                            <span>Chủ tịch: <strong>{chairman}</strong></span>
                                            <span>· Thư ký: <strong>{secretary}</strong></span>
                                            <span>· Phản biện viên: <strong>{reviewer}</strong></span>
                                        </div>
                                        {candidates.length > 0 && shiftOptions.length > 2 && (
                                            <Segmented
                                                size="small"
                                                value={activeShiftFilter}
                                                options={shiftOptions}
                                                onChange={(val) =>
                                                    setShiftFilterByCouncil((prev) => ({ ...prev, [council.id]: val }))
                                                }
                                            />
                                        )}
                                    </div>

                                    {candidates.length === 0 ? (
                                        <div className="text-center py-8 px-4 text-slate-500 text-sm">
                                            Danh sách ca thi đang được Phòng Đào tạo sắp xếp.
                                        </div>
                                    ) : (
                                        <div className="divide-y divide-slate-200">
                                            {visibleShiftGroups.map((group) => {
                                                const shiftPercent = group.items.length > 0
                                                    ? Math.round((group.lockedInShift / group.items.length) * 100)
                                                    : 0;

                                                return (
                                                    <div key={group.key} className="bg-white">
                                                        <div className={`px-4 py-2.5 sm:px-5 border-b flex flex-wrap items-center justify-between gap-2 ${group.headerClass}`}>
                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                {group.icon}
                                                                <span className="font-bold text-sm">{group.label}</span>
                                                                <span className="text-xs opacity-80 font-medium">({group.timeRange})</span>
                                                                <Tag color={group.badgeColor} className="m-0 font-semibold">
                                                                    {group.items.length} sinh viên
                                                                </Tag>
                                                            </div>
                                                            <div className="flex items-center gap-2.5 min-w-[190px]">
                                                                <span className="text-xs font-semibold whitespace-nowrap">
                                                                    Bạn đã khóa: {group.lockedInShift}/{group.items.length}
                                                                </span>
                                                                <Progress
                                                                    percent={shiftPercent}
                                                                    size="small"
                                                                    showInfo={false}
                                                                    strokeColor="#0F766E"
                                                                    className="w-24 !m-0"
                                                                />
                                                            </div>
                                                        </div>

                                                        {isMobile ? (
                                                            <div className="p-3 space-y-2.5">
                                                                {group.items.map((cand, cIdx) => {
                                                                    const sName = cand.student?.fullName || cand.studentName || 'Sinh viên';
                                                                    const sCode = cand.student?.code || cand.studentCode || 'N/A';
                                                                    const sClass = cand.student?.studentProfile?.className || cand.student?.className || null;
                                                                    const displayTitle = cand.effectiveTitle || cand.adjustedTitle || cand.topic?.title || 'Đề tài tốt nghiệp';
                                                                    const hasAdjustedTitle = Boolean(cand.adjustedTitle && cand.topic?.title && cand.adjustedTitle !== cand.topic.title);
                                                                    const score = cand.defenseResult?.finalScore ?? cand.finalScore ?? null;
                                                                    const hasScore = score !== null && score !== undefined;
                                                                    const mentorName = cand.topic?.mentor
                                                                        ? formatMentorDisplayName(cand.topic.mentor)
                                                                        : (cand.mentorName || 'Chưa phân công');
                                                                    const isChairman = resolvedMyRole === 'CHAIRMAN';
                                                                    const isAbsent = (cand.attendanceStatus || cand.defenseResult?.attendanceStatus) === 'ABSENT';
                                                                    const isLocked = Boolean(cand.isScoreBookLocked || cand.defenseResult?.scoreLocked || cand.defenseResult?.isLocked);
                                                                    const advisorScore = cand.advisorScore ?? cand.defenseResult?.advisorScoreSnapshot ?? cand.bm04Evaluation?.advisorScore ?? null;
                                                                    const hasAdvisorScore = advisorScore !== null && advisorScore !== undefined && Number.isFinite(Number(advisorScore));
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
                                                                    const orderNum = cand.orderInShift || cand.defenseOrderInShift;
                                                                    const orderLabel = orderNum ? `#${orderNum}` : `#${cIdx + 1}`;
                                                                    const hasApprovedMinutes = Boolean(cand.defenseResult?.defenseMinutes?.chairApprovedAt);
                                                                    const canLockScoreBook = isChairman && !isLocked && (
                                                                        isAbsent
                                                                            ? Boolean(cand.defenseResult?.absentMinutesText || cand.absentMinutesText)
                                                                            : (lockedCount >= totalScorers && hasAdvisorScore && hasApprovedMinutes)
                                                                    );

                                                                    const chairmanOverflowItems = [];
                                                                    if (isChairman && !isAbsent && !isLocked && lockedCount === 0 && !isMyScoreLocked) {
                                                                        chairmanOverflowItems.push({
                                                                            key: 'absent',
                                                                            icon: <CloseCircleOutlined />,
                                                                            danger: true,
                                                                            label: 'Biên bản vắng mặt',
                                                                            onClick: () => handleOpenAbsentModal(cand),
                                                                        });
                                                                    }
                                                                    if (isChairman && !isLocked && !canLockScoreBook) {
                                                                        chairmanOverflowItems.push({
                                                                            key: 'lock-disabled',
                                                                            icon: <LockOutlined />,
                                                                            disabled: true,
                                                                            label: !isAbsent && !hasAdvisorScore
                                                                                ? 'Khóa sổ điểm (thiếu điểm GVHD)'
                                                                                : `Khóa sổ điểm (${lockedCount}/${totalScorers} phiếu)`,
                                                                        });
                                                                    }

                                                                    return (
                                                                        <div
                                                                            key={cand.id || cIdx}
                                                                            className="rounded-xl border border-slate-200 bg-white p-3 space-y-2 shadow-2xs"
                                                                        >
                                                                            {/* Hàng 1: #STT + Tên SV + Trạng thái của bạn */}
                                                                            <div className="flex items-center justify-between gap-2">
                                                                                <div className="flex items-center gap-1.5 min-w-0">
                                                                                    <Tag color="teal" className="m-0 font-mono text-[11px] shrink-0">
                                                                                        {orderLabel}
                                                                                    </Tag>
                                                                                    <span className="font-bold text-sm text-slate-900 truncate">
                                                                                        {sName}
                                                                                    </span>
                                                                                </div>
                                                                                <div className="shrink-0">
                                                                                    {isAbsent ? (
                                                                                        <Tag color="error" className="m-0 font-bold text-[11px]">Vắng mặt</Tag>
                                                                                    ) : isMyScoreLocked ? (
                                                                                        <Tag color="success" className="m-0 font-semibold text-[11px]">
                                                                                            Đã khóa ({Number(myScore.finalScore).toFixed(2)}đ)
                                                                                        </Tag>
                                                                                    ) : hasMyDraft ? (
                                                                                        <Tag color="warning" className="m-0 font-semibold text-[11px]">
                                                                                            Nháp ({Number(myScore.finalScore).toFixed(2)}đ)
                                                                                        </Tag>
                                                                                    ) : (
                                                                                        <Tag className="m-0 text-[11px] text-slate-600 bg-slate-100 border-slate-200">
                                                                                            Chưa chấm
                                                                                        </Tag>
                                                                                    )}
                                                                                </div>
                                                                            </div>

                                                                            {/* Hàng 2: Tên đề tài (tối đa 2 dòng) + MSSV · Lớp · GVHD · BM04 */}
                                                                            <div className="space-y-1">
                                                                                <div className="text-xs font-semibold text-slate-800 leading-snug line-clamp-2">
                                                                                    {displayTitle}
                                                                                </div>
                                                                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                                                                                    <span className="mono">{sCode}{sClass ? ` · ${sClass}` : ''}</span>
                                                                                    <span>· GVHD: <strong className="text-slate-700">{mentorName}</strong></span>
                                                                                    {hasAdvisorScore ? (
                                                                                        <span className="mono font-semibold text-teal-700">
                                                                                            · Điểm GVHD: {Number(advisorScore).toFixed(2)}
                                                                                        </span>
                                                                                    ) : (!isAbsent && !isLocked) ? (
                                                                                        <span className="font-semibold text-rose-600">
                                                                                            · Thiếu điểm GVHD
                                                                                        </span>
                                                                                    ) : null}
                                                                                    {hasAdjustedTitle && (
                                                                                        <Tag color="blue" className="m-0 text-[10px]">
                                                                                            Đã đổi tên
                                                                                        </Tag>
                                                                                    )}
                                                                                </div>
                                                                            </div>

                                                                            {/* Hàng 3: Tiến độ HĐ + Nút chính + Tài liệu + Menu Chủ tịch */}
                                                                            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                                                                                <div className="min-w-0">
                                                                                    {isAbsent ? (
                                                                                        <span className="text-[11px] font-semibold text-rose-600">Đã xác nhận vắng</span>
                                                                                    ) : hasScore ? (
                                                                                        <span className="mono font-bold text-xs text-teal-700">
                                                                                            TK: {Number(score).toFixed(2)} / 10
                                                                                        </span>
                                                                                    ) : (
                                                                                        renderMemberProgressChips(cand)
                                                                                    )}
                                                                                </div>
                                                                                <div className="flex items-center gap-1.5 shrink-0">
                                                                                    {!isAbsent && (
                                                                                        isMyScoreLocked || isLocked ? (
                                                                                            <Button
                                                                                                icon={<EyeOutlined />}
                                                                                                onClick={() => navigate(`/lecturer/grading/sheet/${cand.id}`)}
                                                                                                className="min-h-[44px] px-3"
                                                                                            >
                                                                                                Xem phiếu
                                                                                            </Button>
                                                                                        ) : hasMyDraft ? (
                                                                                            <Button
                                                                                                icon={<EditOutlined />}
                                                                                                onClick={() => navigate(`/lecturer/grading/sheet/${cand.id}`)}
                                                                                                className="min-h-[44px] px-3"
                                                                                            >
                                                                                                Tiếp tục
                                                                                            </Button>
                                                                                        ) : (
                                                                                            <Button
                                                                                                type="primary"
                                                                                                icon={<FormOutlined />}
                                                                                                onClick={() => navigate(`/lecturer/grading/sheet/${cand.id}`)}
                                                                                                className="min-h-[44px] px-3"
                                                                                            >
                                                                                                Vào chấm
                                                                                            </Button>
                                                                                        )
                                                                                    )}
                                                                                     <Button
                                                                                        icon={<FileTextOutlined />}
                                                                                        onClick={() => handleViewDossier(cand)}
                                                                                        aria-label="Xem tài liệu và nhận xét GVHD"
                                                                                        className="min-h-[44px] min-w-[44px]"
                                                                                    />
                                                                                    {chairmanOverflowItems.length > 0 && (
                                                                                        <Dropdown
                                                                                            menu={{ items: chairmanOverflowItems }}
                                                                                            trigger={['click']}
                                                                                            placement="bottomRight"
                                                                                        >
                                                                                            <Button
                                                                                                icon={<MoreOutlined />}
                                                                                                aria-label="Thao tác Chủ tịch hội đồng"
                                                                                                className="min-h-[44px] min-w-[44px]"
                                                                                            />
                                                                                        </Dropdown>
                                                                                    )}
                                                                                </div>
                                                                            </div>
                                                                            {canLockScoreBook && (
                                                                                <div className="pt-1">
                                                                                    <Button
                                                                                        type="primary"
                                                                                        icon={<LockOutlined />}
                                                                                        onClick={() => handleLockScoreBook(cand)}
                                                                                        className="w-full min-h-[44px] font-semibold bg-amber-600 hover:bg-amber-700"
                                                                                    >
                                                                                        Khóa sổ điểm
                                                                                    </Button>
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        ) : (
                                                            <div className="table-wrap w-full max-w-full overflow-x-auto">
                                                                <table>
                                                                    <thead>
                                                                        <tr>
                                                                            <th style={{ width: 64 }}>STT</th>
                                                                            <th>Sinh viên bảo vệ</th>
                                                                            <th>Tên Đề tài Khóa luận</th>
                                                                            <th>Điểm GVHD</th>
                                                                            <th>Tiến độ Hội đồng</th>
                                                                            <th>Phiếu chấm của bạn</th>
                                                                            <th style={{ textAlign: 'right' }}>Thao tác</th>
                                                                        </tr>
                                                                    </thead>
                                                                    <tbody>
                                                                        {group.items.map((cand, cIdx) => {
                                                                            const sName = cand.student?.fullName || cand.studentName || 'Sinh viên';
                                                                            const sCode = cand.student?.code || cand.studentCode || 'N/A';
                                                                            const sClass = cand.student?.studentProfile?.className || cand.student?.className || null;
                                                                            const displayTitle = cand.effectiveTitle || cand.adjustedTitle || cand.topic?.title || 'Đề tài tốt nghiệp';
                                                                            const hasAdjustedTitle = Boolean(cand.adjustedTitle && cand.topic?.title && cand.adjustedTitle !== cand.topic.title);
                                                                            const score = cand.defenseResult?.finalScore ?? cand.finalScore ?? null;
                                                                            const hasScore = score !== null && score !== undefined;
                                                                            const mentorName = cand.topic?.mentor
                                                                        ? formatMentorDisplayName(cand.topic.mentor)
                                                                        : (cand.mentorName || 'Chưa phân công');
                                                                            const isChairman = resolvedMyRole === 'CHAIRMAN';
                                                                            const isAbsent = (cand.attendanceStatus || cand.defenseResult?.attendanceStatus) === 'ABSENT';
                                                                            const isLocked = Boolean(cand.isScoreBookLocked || cand.defenseResult?.scoreLocked || cand.defenseResult?.isLocked);
                                                                            const advisorScore = cand.advisorScore ?? cand.defenseResult?.advisorScoreSnapshot ?? cand.bm04Evaluation?.advisorScore ?? null;
                                                                            const hasAdvisorScore = advisorScore !== null && advisorScore !== undefined && Number.isFinite(Number(advisorScore));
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
                                                                            const orderNum = cand.orderInShift || cand.defenseOrderInShift;
                                                                            const orderLabel = orderNum ? `#${orderNum}` : `#${cIdx + 1}`;

                                                                            return (
                                                                                <tr key={cand.id || cIdx}>
                                                                                    <td className="mono" style={{ whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                                                                                        <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 font-bold text-xs">
                                                                                            {orderLabel}
                                                                                        </span>
                                                                                    </td>
                                                                                    <td style={{ whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                                                                                        <strong>{sName}</strong>
                                                                                        <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                                                                                            {sCode}
                                                                                        </div>
                                                                                        {sClass && (
                                                                                            <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                                                                                                Lớp: {sClass}
                                                                                            </div>
                                                                                        )}
                                                                                    </td>
                                                                                    <td style={{ minWidth: 220, verticalAlign: 'top' }}>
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
                                                                                                    Đã điều chỉnh tên đề tài
                                                                                                </Tag>
                                                                                            )}
                                                                                        </div>
                                                                                    </td>
                                                                                    <td style={{ whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                                                                                        <div className="font-medium text-slate-800">{mentorName}</div>
                                                                                        <div className="mt-1">
                                                                                            {hasAdvisorScore ? (
                                                                                                <Tag color="cyan" className="m-0 font-mono text-[11px] font-semibold">
                                                                                                    Điểm GVHD: {Number(advisorScore).toFixed(2)}
                                                                                                </Tag>
                                                                                            ) : (!isAbsent && !isLocked) ? (
                                                                                                <Tag color="error" className="m-0 text-[11px]">
                                                                                                    Thiếu điểm GVHD
                                                                                                </Tag>
                                                                                            ) : null}
                                                                                        </div>
                                                                                    </td>
                                                                                    <td style={{ whiteSpace: 'nowrap', verticalAlign: 'top' }}>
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
                                                                                                {lockedCount}/{totalScorers} phiếu khóa
                                                                                            </span>
                                                                                        )}
                                                                                        {!isAbsent && renderMemberProgressChips(cand)}
                                                                                        {isLocked && !isAbsent && (
                                                                                            <div className="mt-1">
                                                                                                <Tag color="cyan" style={{ fontSize: 11, marginInlineEnd: 0 }}>
                                                                                                    Đã khóa sổ điểm
                                                                                                </Tag>
                                                                                            </div>
                                                                                        )}
                                                                                    </td>
                                                                                    <td style={{ whiteSpace: 'nowrap', verticalAlign: 'top' }}>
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
                                                                                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                                                                                        <div className="flex flex-col items-end gap-1.5">
                                                                                            <div className="flex items-center gap-1.5">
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
                                                                                                <Tooltip title="Xem tài liệu số & nhận xét của GVHD">
                                                                                                    <Button
                                                                                                        size="small"
                                                                                                        icon={<FileTextOutlined />}
                                                                                                        onClick={() => handleViewDossier(cand)}
                                                                                                        aria-label="Xem tài liệu số"
                                                                                                    />
                                                                                                </Tooltip>
                                                                                            </div>
                                                                                            {isChairman && !isAbsent && !isLocked && lockedCount === 0 && !isMyScoreLocked && (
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
                                                                                                    disabled={isAbsent ? !(cand.defenseResult?.absentMinutesText || cand.absentMinutesText) : (lockedCount < totalScorers || !hasAdvisorScore || !cand.defenseResult?.defenseMinutes?.chairApprovedAt)}
                                                                                                    title={
                                                                                                        !isAbsent && !hasAdvisorScore
                                                                                                            ? 'Hồ sơ chưa có điểm đánh giá của GVHD'
                                                                                                            : !isAbsent && !cand.defenseResult?.defenseMinutes?.chairApprovedAt
                                                                                                            ? 'Biên bản bảo vệ chưa được Thư ký lập và Chủ tịch ký duyệt'
                                                                                                            : undefined
                                                                                                    }
                                                                                                    className="bg-amber-600 hover:bg-amber-700"
                                                                                                >
                                                                                                    Khóa sổ điểm
                                                                                                </Button>
                                                                                            )}
                                                                                        </div>
                                                                                    </td>
                                                                                </tr>
                                                                            );
                                                                        })}
                                                                    </tbody>
                                                                </table>
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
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
                width="min(760px, 100vw)"
                styles={{ body: { padding: isMobile ? '12px' : undefined } }}
                destroyOnHidden
            >
                {dossierLoading ? (
                    <div className="p-10 text-center">
                        <Spin description="Đang tải hồ sơ tài liệu bảo vệ...">
                            <div className="h-12" />
                        </Spin>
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
                                            <div className="flex flex-wrap items-center gap-1.5 shrink-0 w-full sm:w-auto">
                                                {hasFile ? (
                                                    <>
                                                        {['REPORT_PDF', 'REPORT_WORD', 'SLIDE_PPTX', 'DEMO_VIDEO'].includes(item.key) && (
                                                            <Button
                                                                size="small"
                                                                type="primary"
                                                                ghost
                                                                icon={item.key === 'DEMO_VIDEO' ? <PlayCircleOutlined /> : <EyeOutlined />}
                                                                onClick={() => handlePreviewDossierFile(item.key, item.file, `${item.label} — ${viewingDossier.student?.fullName || ''}`)}
                                                                className="min-h-[40px] sm:min-h-0"
                                                            >
                                                                {item.key === 'DEMO_VIDEO' ? 'Phát' : 'Xem nhanh'}
                                                            </Button>
                                                        )}
                                                        <Button
                                                            size="small"
                                                            icon={<DownloadOutlined />}
                                                            onClick={() => handleDownloadFile(item.file)}
                                                            className="min-h-[40px] sm:min-h-0"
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

                        {/* Mentor Review Section */}
                        <div>
                            <div className="font-bold text-slate-800 text-sm mb-2 flex items-center gap-1.5">
                                <SafetyCertificateOutlined className="text-teal-700" />
                                <span>Phiếu nhận xét của Giảng viên hướng dẫn</span>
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
                                            {viewingDossier.bm04Detail.advisorScore !== null && viewingDossier.bm04Detail.advisorScore !== undefined ? (
                                                <Tag color="cyan" className="m-0 font-mono font-bold">
                                                    Điểm GVHD (20%): {Number(viewingDossier.bm04Detail.advisorScore).toFixed(2)} / 10
                                                </Tag>
                                            ) : (
                                                <Tag color="warning" className="m-0">
                                                    Chưa có điểm GVHD
                                                </Tag>
                                            )}
                                        </div>
                                        {viewingDossier.bm04Detail.finalPdfFileUrl && (
                                            <Button
                                                size="small"
                                                icon={<EyeOutlined />}
                                                onClick={() => handlePreviewPdfFile(
                                                    { fileUrl: viewingDossier.bm04Detail.finalPdfFileUrl },
                                                    'Phiếu nhận xét của Giảng viên hướng dẫn'
                                                )}
                                            >
                                                Xem bản PDF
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

            {/* Modal Xem nhanh Slide / Word / Video */}
            <Modal
                open={docPreviewState.open}
                onCancel={() => setDocPreviewState((prev) => ({ ...prev, open: false }))}
                title={docPreviewState.title || 'Xem trước tài liệu'}
                width="min(960px, 96vw)"
                footer={null}
                destroyOnHidden
            >
                <div className="space-y-3">
                    <div className="flex items-center justify-end gap-2 flex-wrap">
                        {docPreviewState.rawUrl && (
                            <Button
                                size="small"
                                type="primary"
                                ghost
                                icon={<EyeOutlined />}
                                onClick={() => openSafeExternalUrl(docPreviewState.rawUrl)}
                            >
                                Mở ở tab mới
                            </Button>
                        )}
                        {docPreviewState.file && (
                            <Button
                                size="small"
                                icon={<DownloadOutlined />}
                                onClick={() => handleDownloadFile(docPreviewState.file)}
                            >
                                Tải về máy
                            </Button>
                        )}
                    </div>
                    {docPreviewState.kind === 'video' && (
                        <video
                            controls
                            className="w-full max-h-[70vh] rounded-lg bg-black"
                            src={docPreviewState.url}
                        />
                    )}
                    {(docPreviewState.kind === 'office' || docPreviewState.kind === 'iframe') && (
                        <iframe
                            title={docPreviewState.title}
                            src={docPreviewState.url}
                            className="w-full h-[72vh] rounded-lg border border-slate-200 bg-white"
                            allowFullScreen
                        />
                    )}
                    {docPreviewState.kind === 'fallback' && (
                        <div className="p-6 rounded-xl border border-slate-200 bg-slate-50 text-center space-y-2">
                            <div className="text-sm font-semibold text-slate-800">
                                Trình xem trực tuyến Office chỉ hỗ trợ đường dẫn HTTPS công khai.
                            </div>
                            <div className="text-xs text-slate-600">
                                Bạn có thể bấm <strong>Mở ở tab mới</strong> hoặc <strong>Tải về máy</strong> ở góc trên để xem nhanh tài liệu này.
                            </div>
                        </div>
                    )}
                </div>
            </Modal>
        </section>
    );
}
