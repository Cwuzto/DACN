import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import {
    Alert,
    Button,
    DatePicker,
    Drawer,
    Empty,
    Input,
    Modal,
    Popconfirm,
    Space,
    Spin,
    Steps,
    Tag,
    Tooltip,
    message,
} from 'antd';
import {
    CheckCircleOutlined,
    ClockCircleOutlined,
    CloseCircleOutlined,
    DownloadOutlined,
    EyeOutlined,
    FilePdfOutlined,
    FilePptOutlined,
    FileTextOutlined,
    FileWordOutlined,
    FileZipOutlined,
    GithubOutlined,
    HistoryOutlined,
    LinkOutlined,
    RobotOutlined,
    RollbackOutlined,
    SafetyCertificateOutlined,
    VideoCameraOutlined,
    WarningOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import archiveService from '../../services/archiveService';
import { openGovernedAsset, resolveGovernedAssetUrl } from '../../services/resumableUploadService';
import { getSafeAttachmentUrl } from '../../utils/portalSafety';
import { formatMentorDisplayName } from '../../utils/academicTitle';
import {
    ARCHIVE_STATUS_TAG_MAP,
    REQUIRED_DOC_SLOTS,
    resolveArchiveStatusKey,
} from './archiveConstants';

const DOC_ICON_MAP = {
    REPORT_PDF: <FilePdfOutlined className="text-rose-600" />,
    REPORT_WORD: <FileWordOutlined className="text-blue-600" />,
    SLIDE_PPTX: <FilePptOutlined className="text-amber-600" />,
    DEMO_VIDEO: <VideoCameraOutlined className="text-indigo-600" />,
};

const formatDateTime = (value) => {
    if (!value) return 'Chưa có';
    const d = dayjs(value);
    return d.isValid() ? d.format('DD/MM/YYYY HH:mm') : 'Chưa có';
};

const stageReviewToStepStatus = (reviewStatus) => {
    if (reviewStatus === 'APPROVED') return 'finish';
    if (reviewStatus === 'REVISION_REQUIRED' || reviewStatus === 'REJECTED') return 'error';
    return 'wait';
};

export default function ArchiveDetailDrawer({
    open,
    registrationId,
    archiveRecord = null,
    permissions = {},
    onClose,
    onMutated,
    onExportSingleZip,
    onOpenAiCrossCheck,
    onOpenCertificate,
}) {
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const [archiveOverride, setArchiveOverride] = useState(null);
    const [expandedDocTypes, setExpandedDocTypes] = useState({});
    const [actionLoading, setActionLoading] = useState(false);

    // Revision / Reject modal state
    const [reviewModalMode, setReviewModalMode] = useState(null); // 'REVISION_REQUIRED' | 'REJECTED' | null
    const [reviewReason, setReviewReason] = useState('');
    const [reviewReasonError, setReviewReasonError] = useState('');
    const [fileFeedbacks, setFileFeedbacks] = useState({});

    // Reopen archive window modal state
    const [reopenModalOpen, setReopenModalOpen] = useState(false);
    const [reopenDate, setReopenDate] = useState(null);
    const [reopenReason, setReopenReason] = useState('');
    const [previewState, setPreviewState] = useState({
        open: false,
        title: '',
        url: '',
        loading: false,
    });
    const [reopenValidationError, setReopenValidationError] = useState('');

    const dossierQuery = useQuery({
        queryKey: queryKeys.archives.dossier(scope, registrationId),
        queryFn: async () => {
            const res = await archiveService.getDefenseDossier(registrationId);
            return (res?.data ?? res) || null;
        },
        enabled: Boolean(open && registrationId),
    });

    const dossier = dossierQuery.data || null;
    const loading = dossierQuery.isPending || dossierQuery.isFetching;
    const loadError = dossierQuery.error?.message || null;

    const archiveDetailQuery = useQuery({
        queryKey: queryKeys.archives.detail(scope, registrationId),
        queryFn: async () => {
            try {
                const regRes = await archiveService.getArchiveByRegistration(registrationId);
                const regPayload = regRes?.data ?? regRes;
                return regPayload?.archive || null;
            } catch {
                // Optional secondary lookup: ignore 403/404 when dossier endpoint already succeeded
                return null;
            }
        },
        enabled: Boolean(
            open
            && registrationId
            && !archiveRecord?.archive
            && dossierQuery.isSuccess
            && !dossier?.archive,
        ),
        retry: false,
    });

    useEffect(() => {
        if (open && registrationId) {
            setArchiveOverride(null);
            setExpandedDocTypes({});
        } else if (!open) {
            setReviewModalMode(null);
            setReopenModalOpen(false);
        }
    }, [open, registrationId]);

    const effectiveArchive = archiveOverride || archiveRecord?.archive || dossier?.archive || archiveDetailQuery.data || null;
    const effectiveRecord = useMemo(() => ({
        ...(archiveRecord || {}),
        ...(dossier || {}),
        archive: effectiveArchive,
    }), [archiveRecord, dossier, effectiveArchive]);

    const statusKey = resolveArchiveStatusKey(effectiveRecord);
    const statusCfg = ARCHIVE_STATUS_TAG_MAP[statusKey] || { label: statusKey, color: 'default' };
    const archiveId = effectiveArchive?.id || (typeof archiveRecord?.id === 'number' ? archiveRecord.id : null);

    const student = dossier?.student || archiveRecord?.student || {};
    const defenseCouncil = dossier?.defenseCouncil || archiveRecord?.defenseCouncil || null;
    const topicTitle = dossier?.effectiveTitle || dossier?.topic?.title || archiveRecord?.topic?.title || 'Chưa cập nhật đề tài';
    const mentor = dossier?.topic?.mentor || archiveRecord?.mentor || null;

    const windowClosesAt = effectiveArchive?.windowClosesAt
        || dossier?.windows?.windowClosesAt
        || archiveRecord?.windowClosesAt
        || null;
    const windowReopenedCount = effectiveArchive?.windowReopenedCount ?? archiveRecord?.windowReopenedCount ?? 0;
    const windowReopenReason = effectiveArchive?.windowReopenReason || archiveRecord?.archive?.windowReopenReason || '';
    const isWindowClosed = Boolean(
        effectiveArchive?.windowClosedAt
        || dossier?.isWindowClosed
        || (windowClosesAt && dayjs(windowClosesAt).isBefore(dayjs())),
    );

    const currentFiles = dossier?.currentFiles || {};

    const versionsByType = useMemo(() => {
        const list = Array.isArray(dossier?.versionHistory) ? dossier.versionHistory : [];
        const grouped = {};
        for (const slot of REQUIRED_DOC_SLOTS) {
            grouped[slot.key] = list
                .filter((item) => item?.documentType === slot.key)
                .sort((a, b) => (b.versionNumber || 0) - (a.versionNumber || 0));
        }
        return grouped;
    }, [dossier?.versionHistory]);

    const isCompleted = statusKey === 'COMPLETED' || statusKey === 'APPROVED';
    const canReviewAcademicAffairs = Boolean(permissions?.canReviewAcademicAffairs);
    const canManageArchiveWindow = Boolean(permissions?.canManageArchiveWindow);
    const canSignCertificate = Boolean(permissions?.canSignCertificate);

    const toggleHistory = (docType) => {
        setExpandedDocTypes((prev) => ({ ...prev, [docType]: !prev[docType] }));
    };

    const handlePreviewPdfFile = async (fileObj, title = 'Xem trước tài liệu PDF') => {
        if (!fileObj) return;
        setPreviewState({ open: true, title, url: '', loading: true });
        try {
            const url = await resolveGovernedAssetUrl({
                assetId: fileObj.assetId || null,
                fileUrl: fileObj.fileUrl || null,
                inline: true,
            });
            if (!url) {
                setPreviewState({ open: false, title: '', url: '', loading: false });
                message.warning('Liên kết tệp không hợp lệ hoặc đã hết hạn.');
                return;
            }
            setPreviewState({ open: true, title, url, loading: false });
        } catch (err) {
            setPreviewState({ open: false, title: '', url: '', loading: false });
            message.error(err?.message || 'Không thể tải bản xem trước PDF.');
        }
    };

    const handleOpenAssetFile = async (fileObj) => {
        if (!fileObj) return;
        if (fileObj.demoVideoExternalUrl && !fileObj.assetId) {
            const safeUrl = getSafeAttachmentUrl(fileObj.demoVideoExternalUrl);
            if (safeUrl) {
                window.open(safeUrl, '_blank', 'noopener,noreferrer');
                return;
            }
        }
        try {
            const opened = await openGovernedAsset({
                assetId: fileObj.assetId || null,
                fileUrl: fileObj.fileUrl || fileObj.demoVideoExternalUrl || null,
            });
            if (!opened) {
                message.warning('Liên kết tệp không hợp lệ hoặc đã hết hạn.');
            }
        } catch (err) {
            message.error(err?.message || 'Không thể mở tài liệu.');
        }
    };

    const handleApproveAcademicAffairs = async () => {
        if (!archiveId) {
            message.warning('Sinh viên chưa khởi tạo hồ sơ lưu chiểu để phê duyệt.');
            return;
        }
        setActionLoading(true);
        try {
            const res = await archiveService.reviewArchiveByAcademicAffairs(archiveId, { status: 'APPROVED' });
            const updated = res?.data ?? res;
            if (updated) setArchiveOverride(updated);
            message.success('Đã duyệt thủ tục hồ sơ lưu chiểu thành công.');
            await onMutated?.();
        } catch (err) {
            message.error(err?.message || 'Không thể duyệt thủ tục hồ sơ lưu chiểu.');
        } finally {
            setActionLoading(false);
        }
    };

    const openReviewModal = (mode) => {
        setReviewModalMode(mode);
        setReviewReason('');
        setReviewReasonError('');
        setFileFeedbacks({});
    };

    const handleSubmitReviewModal = async () => {
        const trimmed = reviewReason.trim();
        if (!trimmed) {
            setReviewReasonError('Vui lòng nhập lý do chi tiết trước khi xác nhận.');
            return;
        }
        if (!archiveId) {
            setReviewReasonError('Hồ sơ lưu chiểu chưa được sinh viên khởi tạo.');
            return;
        }
        setReviewReasonError('');
        setActionLoading(true);
        try {
            const versionFeedbacks = reviewModalMode === 'REVISION_REQUIRED'
                ? Object.entries(fileFeedbacks)
                    .filter(([, text]) => Boolean(text && text.trim()))
                    .map(([versionId, feedback]) => ({
                        versionId: Number(versionId),
                        feedback: feedback.trim(),
                    }))
                : [];

            const payload = {
                status: reviewModalMode,
                notes: trimmed,
                ...(versionFeedbacks.length > 0 ? { versionFeedbacks } : {}),
            };
            const res = await archiveService.reviewArchiveByAcademicAffairs(archiveId, payload);
            const updated = res?.data ?? res;
            if (updated) setArchiveOverride(updated);
            message.success(
                reviewModalMode === 'REJECTED'
                    ? 'Đã từ chối hồ sơ lưu chiểu.'
                    : 'Đã gửi yêu cầu nộp lại hồ sơ lưu chiểu.',
            );
            setReviewModalMode(null);
            await dossierQuery.refetch();
            await onMutated?.();
        } catch (err) {
            setReviewReasonError(err?.message || 'Không thể cập nhật kết quả đánh giá.');
        } finally {
            setActionLoading(false);
        }
    };

    const openReopenModal = () => {
        setReopenDate(null);
        setReopenReason('');
        setReopenValidationError('');
        setReopenModalOpen(true);
    };

    const handleSubmitReopenWindow = async () => {
        const trimmedReason = reopenReason.trim();
        if (!reopenDate || !dayjs(reopenDate).isValid()) {
            setReopenValidationError('Vui lòng chọn hạn đóng cổng mới hợp lệ.');
            return;
        }
        const nowMs = Date.now();
        const targetMs = dayjs(reopenDate).valueOf();
        if (targetMs <= nowMs) {
            setReopenValidationError('Hạn đóng cổng mới phải nằm trong tương lai.');
            return;
        }
        if (targetMs > nowMs + 30 * 24 * 60 * 60 * 1000) {
            setReopenValidationError('Hạn gia hạn mới không được vượt quá +30 ngày kể từ hiện tại.');
            return;
        }
        if (trimmedReason.length < 10) {
            setReopenValidationError('Lý do gia hạn phải có tối thiểu 10 ký tự.');
            return;
        }

        setReopenValidationError('');
        setActionLoading(true);
        try {
            const res = await archiveService.reopenArchiveWindow(registrationId, {
                newClosesAt: dayjs(reopenDate).toISOString(),
                reason: trimmedReason,
            });
            const updated = res?.data ?? res;
            if (updated) setArchiveOverride(updated);
            message.success('Đã mở gia hạn cổng nộp hồ sơ lưu chiểu.');
            setReopenModalOpen(false);
            await dossierQuery.refetch();
            await onMutated?.();
        } catch (err) {
            setReopenValidationError(err?.message || 'Không thể gia hạn cửa sổ nộp lưu chiểu.');
        } finally {
            setActionLoading(false);
        }
    };

    const handleSignCertificate = async () => {
        if (!archiveId) return;
        setActionLoading(true);
        try {
            const res = await archiveService.signClearanceCertificate(archiveId);
            const payload = res?.data ?? res;
            if (payload?.archive) setArchiveOverride(payload.archive);
            message.success('Đã ký số Giấy xác nhận hoàn thành đồ án.');
            await onMutated?.();
        } catch (err) {
            message.error(err?.message || 'Không thể ký Giấy xác nhận hoàn thành.');
        } finally {
            setActionLoading(false);
        }
    };

    const stageSteps = [
        {
            title: 'Tầng 1: GVHD duyệt chuyên môn',
            status: stageReviewToStepStatus(effectiveArchive?.mentorReviewStatus),
            content: (
                <div className="text-xs text-slate-600 space-y-0.5">
                    <div>
                        Trạng thái:{' '}
                        <span className="font-semibold text-slate-800">
                            {effectiveArchive?.mentorReviewStatus === 'APPROVED'
                                ? 'Đã duyệt'
                                : effectiveArchive?.mentorReviewStatus === 'REVISION_REQUIRED'
                                    ? 'Yêu cầu chỉnh sửa'
                                    : effectiveArchive?.mentorReviewStatus === 'REJECTED'
                                        ? 'Từ chối'
                                        : 'Chờ duyệt'}
                        </span>
                    </div>
                    {effectiveArchive?.mentorReviewedBy?.fullName && (
                        <div>Người duyệt: {effectiveArchive.mentorReviewedBy.fullName}</div>
                    )}
                    {effectiveArchive?.mentorReviewedAt && (
                        <div className="font-mono text-[11px] text-slate-500">
                            {formatDateTime(effectiveArchive.mentorReviewedAt)}
                        </div>
                    )}
                    {effectiveArchive?.mentorReviewNotes && (
                        <div className="text-slate-700 bg-slate-50 border border-slate-200 rounded px-2 py-1 mt-1">
                            {effectiveArchive.mentorReviewNotes}
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: 'Tầng 2: Thư ký duyệt thủ tục',
            status: stageReviewToStepStatus(effectiveArchive?.academicAffairsReviewStatus),
            content: (
                <div className="text-xs text-slate-600 space-y-0.5">
                    <div>
                        Trạng thái:{' '}
                        <span className="font-semibold text-slate-800">
                            {effectiveArchive?.academicAffairsReviewStatus === 'APPROVED'
                                ? 'Đã duyệt'
                                : effectiveArchive?.academicAffairsReviewStatus === 'REVISION_REQUIRED'
                                    ? 'Yêu cầu nộp lại'
                                    : effectiveArchive?.academicAffairsReviewStatus === 'REJECTED'
                                        ? 'Từ chối'
                                        : 'Chờ duyệt'}
                        </span>
                    </div>
                    {effectiveArchive?.academicAffairsReviewedBy?.fullName && (
                        <div>Người duyệt: {effectiveArchive.academicAffairsReviewedBy.fullName}</div>
                    )}
                    {effectiveArchive?.academicAffairsReviewedAt && (
                        <div className="font-mono text-[11px] text-slate-500">
                            {formatDateTime(effectiveArchive.academicAffairsReviewedAt)}
                        </div>
                    )}
                    {effectiveArchive?.academicAffairsReviewNotes && (
                        <div className="text-slate-700 bg-slate-50 border border-slate-200 rounded px-2 py-1 mt-1">
                            {effectiveArchive.academicAffairsReviewNotes}
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: 'Tầng 3: Giám đốc chương trình ký Giấy xác nhận',
            status: effectiveArchive?.certificateSignedAt || isCompleted ? 'finish' : 'wait',
            content: (
                <div className="text-xs text-slate-600 space-y-0.5">
                    <div>
                        Trạng thái:{' '}
                        <span className="font-semibold text-slate-800">
                            {effectiveArchive?.certificateSignedAt || isCompleted
                                ? 'Đã ký số phát hành'
                                : statusKey === 'PENDING_INSTITUTE_SIGNATURE'
                                    ? 'Sẵn sàng ký số'
                                    : 'Chờ hoàn tất tầng 1 & 2'}
                        </span>
                    </div>
                    {effectiveArchive?.certificateSignedBy?.fullName && (
                        <div>Người ký: {effectiveArchive.certificateSignedBy.fullName}</div>
                    )}
                    {effectiveArchive?.certificateNumber && (
                        <div className="font-mono text-[11px] text-emerald-700 font-semibold">
                            Số GXN: {effectiveArchive.certificateNumber}
                        </div>
                    )}
                    {effectiveArchive?.certificateSignedAt && (
                        <div className="font-mono text-[11px] text-slate-500">
                            {formatDateTime(effectiveArchive.certificateSignedAt)}
                        </div>
                    )}
                </div>
            ),
        },
    ];

    const footerActions = (
        <div className="flex flex-wrap items-center justify-between gap-2">
            <Space wrap size={8}>
                {canReviewAcademicAffairs && !isCompleted && (
                    <>
                        <Tooltip title={!archiveId ? 'Sinh viên chưa nộp hồ sơ để duyệt' : undefined}>
                            <Button
                                type="primary"
                                icon={<CheckCircleOutlined />}
                                disabled={!archiveId || actionLoading}
                                loading={actionLoading}
                                onClick={handleApproveAcademicAffairs}
                            >
                                Duyệt thủ tục
                            </Button>
                        </Tooltip>
                        <Button
                            icon={<RollbackOutlined />}
                            disabled={!archiveId || actionLoading}
                            onClick={() => openReviewModal('REVISION_REQUIRED')}
                        >
                            Yêu cầu nộp lại
                        </Button>
                        <Button
                            danger
                            icon={<CloseCircleOutlined />}
                            disabled={!archiveId || actionLoading}
                            onClick={() => openReviewModal('REJECTED')}
                        >
                            Từ chối
                        </Button>
                    </>
                )}

                {canSignCertificate && statusKey === 'PENDING_INSTITUTE_SIGNATURE' && archiveId && (
                    <Popconfirm
                        title="Ký số Giấy xác nhận hoàn thành?"
                        description="Hệ thống sẽ cấp số chứng nhận và khóa hoàn tất hồ sơ lưu chiểu."
                        okText="Ký xác nhận"
                        cancelText="Hủy"
                        onConfirm={handleSignCertificate}
                    >
                        <Button
                            type="primary"
                            icon={<SafetyCertificateOutlined />}
                            loading={actionLoading}
                        >
                            Ký Giấy xác nhận
                        </Button>
                    </Popconfirm>
                )}

                {canManageArchiveWindow && !isCompleted && (
                    <Button
                        icon={<ClockCircleOutlined />}
                        disabled={actionLoading}
                        onClick={openReopenModal}
                    >
                        Mở gia hạn cổng
                    </Button>
                )}
            </Space>

            <Space wrap size={8}>
                {isCompleted && onOpenCertificate && (
                    <Button
                        icon={<SafetyCertificateOutlined />}
                        onClick={() => onOpenCertificate(registrationId)}
                    >
                        Xem Giấy xác nhận
                    </Button>
                )}
                {onOpenAiCrossCheck && (
                    <Button
                        icon={<RobotOutlined />}
                        onClick={() => onOpenAiCrossCheck(registrationId)}
                    >
                        AI Đối soát
                    </Button>
                )}
                {onExportSingleZip && (
                    <Button
                        icon={<FileZipOutlined />}
                        onClick={() => onExportSingleZip(effectiveRecord)}
                    >
                        Tải ZIP hồ sơ
                    </Button>
                )}
            </Space>
        </div>
    );

    return (
        <>
            <Drawer
                open={open}
                onClose={onClose}
                size={760}
                styles={{
                    wrapper: { maxWidth: '100vw' },
                    body: { padding: 0 },
                    footer: { background: '#FAFAFA', borderTop: '1px solid #E2E8F0', padding: '12px 20px' },
                }}
                title={
                    <div className="flex items-center justify-between gap-2 pr-4">
                        <span className="font-bold text-slate-900 text-base">
                            Chi tiết Hồ sơ Lưu chiểu
                        </span>
                        <Tag color={statusCfg.color} className="m-0 font-semibold">
                            {statusCfg.label}
                        </Tag>
                    </div>
                }
                footer={footerActions}
                destroyOnHidden
            >
                {loading && !dossier ? (
                    <div className="flex flex-col items-center justify-center py-16 gap-3">
                        <Spin size="large" />
                        <span className="text-xs text-slate-600">Đang tải hồ sơ tài liệu bảo vệ...</span>
                    </div>
                ) : loadError ? (
                    <div className="p-5">
                        <Alert
                            type="error"
                            showIcon
                            title="Không thể tải chi tiết hồ sơ"
                            description={loadError}
                            action={
                                <Button size="small" onClick={() => dossierQuery.refetch()}>
                                    Thử lại
                                </Button>
                            }
                        />
                    </div>
                ) : (
                    <div className="divide-y divide-slate-200">
                        {/* Sticky Identity & Deadline Header */}
                        <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-5 py-4 space-y-2.5">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-bold text-slate-900 text-base">
                                            {student.fullName || 'Chưa cập nhật'}
                                        </span>
                                        <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                            {student.code || 'N/A'}
                                        </span>
                                        {(student.department || student.className) && (
                                            <span className="text-xs text-slate-600">
                                                Lớp: {student.className || student.department}
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-sm font-medium text-slate-800 leading-snug">
                                        {topicTitle}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                                        <span>GVHD: <strong className="text-slate-800">{formatMentorDisplayName(mentor)}</strong></span>
                                        {defenseCouncil?.name && (
                                            <span>Hội đồng: <strong className="text-slate-800">{defenseCouncil.name}</strong></span>
                                        )}
                                    </div>
                                </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                                <Tag
                                    color={isWindowClosed ? 'error' : 'blue'}
                                    icon={isWindowClosed ? <WarningOutlined /> : <ClockCircleOutlined />}
                                    className="m-0 font-medium"
                                >
                                    Hạn nộp cổng: {formatDateTime(windowClosesAt)} {isWindowClosed ? '(Đã đóng)' : ''}
                                </Tag>
                                {windowReopenedCount > 0 && (
                                    <Tag color="gold" className="m-0 font-medium">
                                        Đã gia hạn {windowReopenedCount} lần
                                    </Tag>
                                )}
                            </div>
                            {windowReopenedCount > 0 && windowReopenReason && (
                                <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                                    <strong>Lý do gia hạn gần nhất:</strong> {windowReopenReason}
                                </div>
                            )}
                        </div>

                        {Array.isArray(dossier?.postDefenseRevisions) && dossier.postDefenseRevisions.length > 0 && (
                            <div className="px-5 py-3 bg-white">
                                <Alert
                                    type={dossier.hasUnconfirmedRevisions ? 'warning' : 'success'}
                                    showIcon
                                    title="Yêu cầu chỉnh sửa sau bảo vệ từ Hội đồng"
                                    description={
                                        <div className="space-y-1 text-xs mt-1">
                                            {dossier.postDefenseRevisions.map((rev, idx) => (
                                                <div key={`${rev.registrationId || idx}-${idx}`} className="flex flex-wrap items-center gap-2">
                                                    <span>- {rev.requirement || 'Chỉnh sửa theo góp ý của Hội đồng'}</span>
                                                    {rev.deadline && (
                                                        <span className="text-slate-500 font-mono">
                                                            (Hạn: {dayjs(rev.deadline).format('DD/MM/YYYY')})
                                                        </span>
                                                    )}
                                                    <Tag color={rev.confirmed ? 'success' : 'warning'} className="m-0 text-[11px]">
                                                        {rev.confirmed ? 'Đã xác nhận sửa' : 'Chưa xác nhận sửa'}
                                                    </Tag>
                                                </div>
                                            ))}
                                        </div>
                                    }
                                />
                            </div>
                        )}

                        {/* Section 1: Documents & Version History */}
                        <section className="px-5 py-4 space-y-3 bg-[#FAFAFA]">
                            <div className="flex items-center justify-between">
                                <h3 className="text-sm font-bold text-slate-900 m-0">
                                    1. Thành phần tài liệu &amp; Lịch sử phiên bản
                                </h3>
                                <span className="text-xs text-slate-600">
                                    {(REQUIRED_DOC_SLOTS.filter((s) => Boolean(currentFiles[s.key])).length)} / 4 tệp bắt buộc
                                </span>
                            </div>

                            <div className="space-y-2.5">
                                {REQUIRED_DOC_SLOTS.map((slot) => {
                                    const file = currentFiles[slot.key];
                                    const versions = versionsByType[slot.key] || [];
                                    const isExpanded = Boolean(expandedDocTypes[slot.key]);

                                    return (
                                        <div
                                            key={slot.key}
                                            className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2"
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    <span className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                                                        {DOC_ICON_MAP[slot.key]}
                                                    </span>
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <span className="text-xs font-bold text-slate-900">
                                                                {slot.label}
                                                            </span>
                                                            {file ? (
                                                                <Tag color="blue" className="m-0 font-mono text-[11px]">
                                                                    v{file.versionNumber || 1}
                                                                </Tag>
                                                            ) : (
                                                                <Tag color="default" className="m-0 text-[11px]">
                                                                    Chưa nộp
                                                                </Tag>
                                                            )}
                                                        </div>
                                                        <div className="text-xs text-slate-600 truncate">
                                                            {file ? (file.fileName || file.demoVideoExternalUrl || 'Tệp đính kèm') : 'Chưa có tệp tải lên'}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    {versions.length > 0 && (
                                                        <Button
                                                            size="small"
                                                            type="link"
                                                            icon={<HistoryOutlined />}
                                                            onClick={() => toggleHistory(slot.key)}
                                                        >
                                                            Lịch sử phiên bản ({versions.length})
                                                        </Button>
                                                    )}
                                                    {file && (
                                                        <>
                                                            {(slot.key === 'REPORT_PDF' || String(file.fileName || '').toLowerCase().endsWith('.pdf')) && (
                                                                <Button
                                                                    size="small"
                                                                    type="primary"
                                                                    ghost
                                                                    icon={<EyeOutlined />}
                                                                    onClick={() => handlePreviewPdfFile(file, `${slot.label} — ${file.fileName || 'PDF'}`)}
                                                                >
                                                                    Xem trước
                                                                </Button>
                                                            )}
                                                            <Button
                                                                size="small"
                                                                icon={slot.key === 'DEMO_VIDEO' && file.demoVideoExternalUrl ? <LinkOutlined /> : <DownloadOutlined />}
                                                                onClick={() => handleOpenAssetFile(file)}
                                                            >
                                                                Mở tệp
                                                            </Button>
                                                        </>
                                                    )}
                                                </div>
                                            </div>

                                            {isExpanded && (
                                                <div className="pt-2 mt-2 border-t border-slate-100 space-y-1.5">
                                                    {versions.length === 0 ? (
                                                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có lịch sử phiên bản" />
                                                    ) : (
                                                        versions.map((ver) => (
                                                            <div
                                                                key={ver.id || `${slot.key}-v${ver.versionNumber}`}
                                                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2 text-xs"
                                                            >
                                                                <div className="min-w-0 space-y-0.5">
                                                                    <div className="flex items-center gap-2 flex-wrap">
                                                                        <Tag className="m-0 font-mono text-[11px]">
                                                                            v{ver.versionNumber}
                                                                        </Tag>
                                                                        <span className="font-medium text-slate-800 truncate">
                                                                            {ver.fileName || ver.demoVideoExternalUrl || 'Tệp phiên bản'}
                                                                        </span>
                                                                        <span className="text-slate-500 font-mono text-[11px]">
                                                                            {formatDateTime(ver.uploadedAt)}
                                                                        </span>
                                                                    </div>
                                                                    {ver.mentorFeedback && (
                                                                        <div className="text-amber-800">
                                                                            Góp ý GVHD: {ver.mentorFeedback}
                                                                        </div>
                                                                    )}
                                                                    {ver.academicAffairsFeedback && (
                                                                        <div className="text-rose-700">
                                                                            Góp ý Thư ký: {ver.academicAffairsFeedback}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                                <Button
                                                                    size="small"
                                                                    type="text"
                                                                    icon={<DownloadOutlined />}
                                                                    onClick={() => handleOpenAssetFile(ver)}
                                                                >
                                                                    Tải
                                                                </Button>
                                                            </div>
                                                        ))
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Optional Linked Governance Documents */}
                            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                                <div className="text-xs font-bold text-slate-900 mb-2">
                                    Biểu mẫu &amp; Tài liệu liên kết
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    {effectiveArchive?.sourceCodeUrl && getSafeAttachmentUrl(effectiveArchive.sourceCodeUrl) && (
                                        <Button
                                            size="small"
                                            icon={<GithubOutlined />}
                                            href={getSafeAttachmentUrl(effectiveArchive.sourceCodeUrl)}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                        >
                                            Mã nguồn (Repository)
                                        </Button>
                                    )}
                                    {dossier?.linkedBm03?.finalPdfFileUrl && (
                                        <Button
                                            size="small"
                                            icon={<EyeOutlined />}
                                            onClick={() => handlePreviewPdfFile({ fileUrl: dossier.linkedBm03.finalPdfFileUrl }, 'Phiếu tiến độ (BM03)')}
                                        >
                                            Xem BM03
                                        </Button>
                                    )}
                                    {dossier?.linkedBm04?.finalPdfFileUrl && (
                                        <Button
                                            size="small"
                                            icon={<EyeOutlined />}
                                            onClick={() => handlePreviewPdfFile({ fileUrl: dossier.linkedBm04.finalPdfFileUrl }, 'Phiếu nhận xét (BM04)')}
                                        >
                                            Xem BM04
                                        </Button>
                                    )}
                                    {effectiveArchive?.certificatePdfUrl && (
                                        <Button
                                            size="small"
                                            type="primary"
                                            ghost
                                            icon={<SafetyCertificateOutlined />}
                                            onClick={() => handlePreviewPdfFile({
                                                assetId: effectiveArchive.certificatePdfAssetId,
                                                fileUrl: effectiveArchive.certificatePdfUrl,
                                            }, 'Giấy xác nhận lưu chiểu')}
                                        >
                                            Xem PDF Giấy xác nhận
                                        </Button>
                                    )}
                                    {!effectiveArchive?.sourceCodeUrl &&
                                        !dossier?.linkedBm03?.finalPdfFileUrl &&
                                        !dossier?.linkedBm04?.finalPdfFileUrl &&
                                        !effectiveArchive?.certificatePdfUrl && (
                                        <span className="text-xs text-slate-500">Chưa có biểu mẫu PDF hoặc liên kết bổ sung.</span>
                                    )}
                                </div>
                            </div>
                        </section>

                        {/* Section 2: 3-Stage Approval Steps */}
                        <section className="px-5 py-4 space-y-3 bg-white">
                            <h3 className="text-sm font-bold text-slate-900 m-0">
                                2. Tiến trình phê duyệt 3 tầng
                            </h3>
                            <Steps
                                orientation="vertical"
                                size="small"
                                items={stageSteps}
                            />
                        </section>
                    </div>
                )}
            </Drawer>

            {/* Modal: Yêu cầu nộp lại / Từ chối */}
            <Modal
                open={Boolean(reviewModalMode)}
                title={reviewModalMode === 'REJECTED' ? 'Từ chối hồ sơ lưu chiểu' : 'Yêu cầu nộp lại hồ sơ lưu chiểu'}
                onCancel={() => !actionLoading && setReviewModalMode(null)}
                destroyOnHidden
                footer={[
                    <Button key="cancel" disabled={actionLoading} onClick={() => setReviewModalMode(null)}>
                        Hủy
                    </Button>,
                    <Button
                        key="submit"
                        type="primary"
                        danger={reviewModalMode === 'REJECTED'}
                        loading={actionLoading}
                        onClick={handleSubmitReviewModal}
                    >
                        {reviewModalMode === 'REJECTED' ? 'Xác nhận từ chối' : 'Xác nhận yêu cầu nộp lại'}
                    </Button>,
                ]}
            >
                <div className="space-y-4 pt-2">
                    {reviewReasonError && (
                        <Alert type="error" showIcon title={reviewReasonError} />
                    )}

                    <div>
                        <label htmlFor="archive-review-reason" className="block text-xs font-semibold text-slate-800 mb-1">
                            Lý do / Ghi chú thủ tục <span className="text-rose-600">*</span>
                        </label>
                        <Input.TextArea
                            id="archive-review-reason"
                            rows={3}
                            value={reviewReason}
                            onChange={(e) => setReviewReason(e.target.value)}
                            placeholder="Nhập rõ nội dung thiếu sót hoặc yêu cầu chỉnh sửa đối với sinh viên..."
                            maxLength={1000}
                            showCount
                        />
                    </div>

                    {reviewModalMode === 'REVISION_REQUIRED' && (
                        <div className="space-y-2 border-t border-slate-200 pt-3">
                            <div className="text-xs font-semibold text-slate-700">
                                Góp ý riêng theo từng tệp (tùy chọn)
                            </div>
                            {REQUIRED_DOC_SLOTS.map((slot) => {
                                const file = currentFiles[slot.key];
                                if (!file?.id) return null;
                                return (
                                    <div key={slot.key} className="space-y-1">
                                        <label
                                            htmlFor={`file-feedback-${file.id}`}
                                            className="block text-xs text-slate-600"
                                        >
                                            {slot.label} ({file.fileName || `v${file.versionNumber}`})
                                        </label>
                                        <Input
                                            id={`file-feedback-${file.id}`}
                                            size="small"
                                            value={fileFeedbacks[file.id] || ''}
                                            onChange={(e) => setFileFeedbacks((prev) => ({ ...prev, [file.id]: e.target.value }))}
                                            placeholder={`Nhận xét cho ${slot.shortLabel}...`}
                                        />
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </Modal>

            {/* Modal: Mở gia hạn cổng nộp */}
            <Modal
                open={reopenModalOpen}
                title="Mở gia hạn cổng nộp hồ sơ lưu chiểu"
                onCancel={() => !actionLoading && setReopenModalOpen(false)}
                destroyOnHidden
                footer={[
                    <Button key="cancel" disabled={actionLoading} onClick={() => setReopenModalOpen(false)}>
                        Hủy
                    </Button>,
                    <Button
                        key="submit"
                        type="primary"
                        loading={actionLoading}
                        onClick={handleSubmitReopenWindow}
                    >
                        Xác nhận gia hạn
                    </Button>,
                ]}
            >
                <div className="space-y-4 pt-2">
                    <Alert
                        type="info"
                        showIcon
                        title="Quy định gia hạn"
                        description="Hạn đóng cổng mới phải nằm trong tương lai và tối đa +30 ngày kể từ hiện tại. Lý do gia hạn bắt buộc tối thiểu 10 ký tự."
                    />

                    {reopenValidationError && (
                        <Alert type="error" showIcon title={reopenValidationError} />
                    )}

                    <div>
                        <label htmlFor="reopen-window-deadline" className="block text-xs font-semibold text-slate-800 mb-1">
                            Hạn đóng cổng mới <span className="text-rose-600">*</span>
                        </label>
                        <DatePicker
                            id="reopen-window-deadline"
                            showTime={{ format: 'HH:mm' }}
                            format="DD/MM/YYYY HH:mm"
                            className="w-full"
                            placeholder="Chọn ngày giờ đóng cổng mới"
                            value={reopenDate}
                            onChange={(val) => setReopenDate(val)}
                            disabledDate={(current) => current && current < dayjs().startOf('day')}
                        />
                    </div>

                    <div>
                        <label htmlFor="reopen-window-reason" className="block text-xs font-semibold text-slate-800 mb-1">
                            Lý do gia hạn <span className="text-rose-600">*</span>
                        </label>
                        <Input.TextArea
                            id="reopen-window-reason"
                            rows={3}
                            value={reopenReason}
                            onChange={(e) => setReopenReason(e.target.value)}
                            placeholder="Nhập lý do mở lại hoặc gia hạn cổng nộp (tối thiểu 10 ký tự)..."
                            maxLength={1000}
                            showCount
                        />
                    </div>
                </div>
            </Modal>

            {/* Inline PDF Preview Modal */}
            <Modal
                open={previewState.open}
                title={previewState.title || 'Xem trước tài liệu PDF'}
                onCancel={() => setPreviewState({ open: false, title: '', url: '', loading: false })}
                width={960}
                styles={{ wrapper: { maxWidth: '100vw' } }}
                footer={[
                    previewState.url && (
                        <Button
                            key="open-tab"
                            icon={<LinkOutlined />}
                            onClick={() => window.open(previewState.url, '_blank', 'noopener,noreferrer')}
                        >
                            Mở tab mới
                        </Button>
                    ),
                    <Button
                        key="close"
                        type="primary"
                        onClick={() => setPreviewState({ open: false, title: '', url: '', loading: false })}
                    >
                        Đóng
                    </Button>,
                ].filter(Boolean)}
                destroyOnHidden
            >
                {previewState.loading ? (
                    <div className="flex flex-col items-center justify-center py-16 gap-3">
                        <Spin size="large" />
                        <span className="text-xs text-slate-600">Đang tải bản xem trước PDF...</span>
                    </div>
                ) : previewState.url ? (
                    <iframe
                        src={previewState.url}
                        title={previewState.title || 'Xem trước PDF'}
                        className="w-full h-[75vh] border border-slate-200 rounded-lg bg-slate-50"
                    />
                ) : (
                    <Empty description="Không có nội dung PDF để hiển thị." />
                )}
            </Modal>
        </>
    );
}
