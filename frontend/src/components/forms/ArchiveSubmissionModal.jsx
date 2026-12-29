import React, { useState, useEffect } from 'react';
import {
    Modal,
    Button,
    Upload,
    Alert,
    Flex,
    Tag,
    Divider,
    Input,
    Progress,
    message,
} from 'antd';
import {
    CloudUploadOutlined,
    FilePdfOutlined,
    FileWordOutlined,
    FilePptOutlined,
    VideoCameraOutlined,
    CodeOutlined,
    DownloadOutlined,
    ReloadOutlined,
    ScanOutlined,
    LinkOutlined,
    ExportOutlined,
    CheckCircleOutlined,
    ExclamationCircleOutlined,
    SendOutlined,
} from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import archiveService from '../../services/archiveService';
import { openGovernedAsset, uploadGovernedAsset } from '../../services/resumableUploadService';
import { openSafeExternalUrl } from '../../utils/portalSafety';
import {
    useDefenseDossier,
    useStudentArchive,
    useUploadDefenseDocument,
    canUploadArchive,
    PRE_DEFENSE_STATUSES,
} from '../../queries/archiveQueries';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import QueryErrorState from '../common/QueryErrorState';
import ContentSkeleton from '../common/ContentSkeleton';
import ContentRefreshIndicator from '../common/ContentRefreshIndicator';
import aiService from '../../services/aiService';
import ArchivalCrossCheckModal from '../admin/ArchivalCrossCheckModal';
import ArchiveDeadlineBanner from './ArchiveDeadlineBanner';

const DOCUMENT_TYPE_LABELS = {
    REPORT_PDF: 'Báo cáo PDF',
    REPORT_WORD: 'Báo cáo Word',
    SLIDE_PPTX: 'Slide thuyết trình',
    DEMO_VIDEO: 'Video Demo',
};

const REPORT_DOCUMENT_TYPES = [
    {
        key: 'REPORT_PDF',
        title: 'Báo cáo tốt nghiệp (PDF)',
        ext: '.pdf',
        accept: '.pdf,application/pdf',
        icon: <FilePdfOutlined className="text-rose-600 text-xl" />,
        desc: 'Định dạng .pdf dùng cho Hội đồng đọc trực tiếp, lưu chiểu và kiểm tra trùng lặp.',
    },
    {
        key: 'REPORT_WORD',
        title: 'Báo cáo tốt nghiệp (Word)',
        ext: '.docx',
        accept: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        icon: <FileWordOutlined className="text-blue-600 text-xl" />,
        desc: 'Định dạng .docx theo quy chuẩn biểu mẫu học vụ Viện.',
    },
];

const SUPPLEMENTAL_DOCUMENT_TYPES = [
    {
        key: 'SLIDE_PPTX',
        title: 'Slide thuyết trình (PPTX / PDF)',
        ext: '.pptx,.ppt,.pdf',
        accept: '.pptx,.ppt,.pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation',
        icon: <FilePptOutlined className="text-amber-600 text-xl" />,
        desc: 'Slide trình chiếu bảo vệ trước Hội đồng chuyên môn.',
    },
    {
        key: 'DEMO_VIDEO',
        title: 'Video Demo sản phẩm (Link HTTPS)',
        isExternalLink: true,
        icon: <VideoCameraOutlined className="text-purple-600 text-xl" />,
        desc: 'Dán đường dẫn HTTPS công khai (YouTube, Google Drive, OneDrive...) ghi hình vận hành hệ thống thực tế.',
    },
];

export default function ArchiveSubmissionModal({
    visible,
    open: openProp,
    onClose,
    onCancel,
    registration,
    registrationId,
    onSuccess,
}) {
    const isOpen = openProp !== undefined ? openProp : visible;
    const handleClose = onClose || onCancel;
    const regId = registration?.id || registrationId;

    const queryClient = useQueryClient();
    const user = useAuthStore(state => state.user);
    const scope = queryKeys.scope(user);
    const canFetchDossier = Boolean(isOpen && regId);
    const dossierQuery = useDefenseDossier(scope, regId, { enabled: canFetchDossier });
    const archiveQuery = useStudentArchive(scope, canFetchDossier ? regId : null);
    const uploadMutation = useUploadDefenseDocument(scope, regId);
    const dossier = dossierQuery.data?.data;
    const archiveRecord = archiveQuery.data?.data?.archive || registration?.archive || null;
    const loading = dossierQuery.isFetching || archiveQuery.isFetching;
    const fetchDossier = () => (canFetchDossier
        ? Promise.all([dossierQuery.refetch(), archiveQuery.refetch()])
        : Promise.resolve());
    const [uploadingType, setUploadingType] = useState(null);
    const [demoVideoUrlInput, setDemoVideoUrlInput] = useState('');
    const [sourceCodeUrlInput, setSourceCodeUrlInput] = useState('');

    // AI Archival Cross-Check state
    const [crossCheckModalOpen, setCrossCheckModalOpen] = useState(false);
    const [crossCheckLoading, setCrossCheckLoading] = useState(false);
    const [crossCheckData, setCrossCheckData] = useState(null);

    const handleRunCrossCheck = async () => {
        if (!regId) {
            message.warning('Không tìm thấy thông tin đăng ký để đối soát.');
            return;
        }
        setCrossCheckModalOpen(true);
        setCrossCheckLoading(true);
        try {
            const res = await aiService.crossCheckArchive(regId);
            if (res.success) {
                setCrossCheckData(res.data);
            } else {
                message.error(res.message || 'Không thể đối soát hồ sơ lưu chiểu với AI');
            }
        } catch (err) {
            message.error(err?.message || 'Lỗi khi gọi AI đối soát hồ sơ lưu chiểu');
        } finally {
            setCrossCheckLoading(false);
        }
    };

    const isPreDefense = PRE_DEFENSE_STATUSES.includes(registration?.status);
    const isWindowClosed = Boolean(dossier?.isWindowClosed);
    const ineligible = !canUploadArchive(registration?.status);
    const uploadDisabled = !regId || !dossier || dossierQuery.isError || dossierQuery.isFetching || isWindowClosed || ineligible;
    const docs = dossier?.documents || [];
    const bm03Record = dossier?.bm03Record;
    const bm04Record = dossier?.bm04Record;
    const bm05Record = dossier?.bm05Record || null;
    const bm05PdfUrl = bm05Record?.finalPdfFileUrl
        || registration?.defenseResult?.bm05PdfUrl
        || registration?.bm05PdfUrl
        || null;

    const existingDemoDoc = docs.find((d) => d.documentType === 'DEMO_VIDEO');
    const existingDemoUrl = existingDemoDoc?.demoVideoExternalUrl || existingDemoDoc?.fileUrl || '';
    const existingSourceCodeUrl = archiveRecord?.sourceCodeUrl || '';

    const hasReportPdf = Boolean(docs.some((d) => d.documentType === 'REPORT_PDF') || archiveRecord?.reportPdfFileUrl);
    const hasReportWord = Boolean(docs.some((d) => d.documentType === 'REPORT_WORD') || archiveRecord?.reportWordFileUrl);
    const hasSlide = Boolean(docs.some((d) => d.documentType === 'SLIDE_PPTX') || archiveRecord?.slideFileUrl);
    const hasDemoVideo = Boolean(existingDemoUrl || archiveRecord?.demoVideoUrl);

    const requiredChecklist = isPreDefense
        ? [
            { key: 'REPORT_PDF', label: 'Báo cáo PDF (.pdf)', done: hasReportPdf },
            { key: 'REPORT_WORD', label: 'Báo cáo Word (.docx)', done: hasReportWord },
        ]
        : [
            { key: 'REPORT_PDF', label: 'Báo cáo PDF (.pdf)', done: hasReportPdf },
            { key: 'REPORT_WORD', label: 'Báo cáo Word (.docx)', done: hasReportWord },
            { key: 'SLIDE_PPTX', label: 'Slide thuyết trình', done: hasSlide },
            { key: 'DEMO_VIDEO', label: 'Video Demo (HTTPS)', done: hasDemoVideo },
        ];
    const completedRequiredCount = requiredChecklist.filter((c) => c.done).length;
    const missingRequiredItems = requiredChecklist.filter((c) => !c.done);
    const completionPercent = requiredChecklist.length > 0
        ? Math.round((completedRequiredCount / requiredChecklist.length) * 100)
        : 0;
    const [finalizing, setFinalizing] = useState(false);
    const [finalizedSuccess, setFinalizedSuccess] = useState(false);

    const handleFinalizeSubmission = async () => {
        if (uploadDisabled) {
            message.error('Chưa thể nộp hồ sơ. Vui lòng kiểm tra trạng thái đề tài và cửa sổ nộp.');
            return;
        }
        if (missingRequiredItems.length > 0) {
            message.warning(`Vui lòng hoàn thành đủ các tệp bắt buộc: ${missingRequiredItems.map((m) => m.label).join(', ')}`);
            return;
        }
        try {
            setFinalizing(true);
            const pdfDoc = docs.find((d) => d.documentType === 'REPORT_PDF');
            const wordDoc = docs.find((d) => d.documentType === 'REPORT_WORD');
            const slideDoc = docs.find((d) => d.documentType === 'SLIDE_PPTX');
            let res;
            if (isPreDefense) {
                res = await archiveService.submitPreDefenseArchive(regId, {
                    reportFileUrl: pdfDoc?.fileUrl || archiveRecord?.reportPdfFileUrl || wordDoc?.fileUrl || archiveRecord?.reportWordFileUrl,
                    reportFileName: pdfDoc?.fileName || archiveRecord?.reportPdfFileName || 'Bao_cao_DATN.pdf',
                    reportPdfFileUrl: pdfDoc?.fileUrl || archiveRecord?.reportPdfFileUrl || undefined,
                    reportPdfFileName: pdfDoc?.fileName || archiveRecord?.reportPdfFileName || undefined,
                    reportWordFileUrl: wordDoc?.fileUrl || archiveRecord?.reportWordFileUrl || undefined,
                    reportWordFileName: wordDoc?.fileName || archiveRecord?.reportWordFileName || undefined,
                    slideFileUrl: slideDoc?.fileUrl || archiveRecord?.slideFileUrl || undefined,
                    slideFileName: slideDoc?.fileName || archiveRecord?.slideFileName || undefined,
                    sourceCodeUrl: existingSourceCodeUrl || undefined,
                    demoVideoUrl: existingDemoUrl || undefined,
                });
            } else {
                res = await archiveService.submitArchive(regId, {
                    reportFileUrl: pdfDoc?.fileUrl || archiveRecord?.reportPdfFileUrl,
                    reportPdfFileUrl: pdfDoc?.fileUrl || archiveRecord?.reportPdfFileUrl,
                    reportWordFileUrl: wordDoc?.fileUrl || archiveRecord?.reportWordFileUrl,
                    slideFileUrl: slideDoc?.fileUrl || archiveRecord?.slideFileUrl,
                    sourceCodeUrl: existingSourceCodeUrl || undefined,
                    demoVideoUrl: existingDemoUrl,
                });
            }
            if (res?.success) {
                setFinalizedSuccess(true);
                message.success(
                    isPreDefense
                        ? 'Đã hoàn tất nộp đủ tài liệu bắt buộc trước bảo vệ!'
                        : 'Đã hoàn tất nộp đủ hồ sơ lưu chiểu chính thức!'
                );
                await Promise.all([
                    queryClient.invalidateQueries({ queryKey: queryKeys.archives.detail(scope, regId), exact: true }),
                    queryClient.invalidateQueries({ queryKey: queryKeys.archives.dossier(scope, regId), exact: true }),
                    queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) }),
                ]);
                if (onSuccess) onSuccess();
                if (!isPreDefense && handleClose) {
                    handleClose();
                }
            } else {
                message.error(res?.message || 'Không thể xác nhận hoàn tất nộp hồ sơ.');
            }
        } catch (err) {
            message.error(err?.message || 'Có lỗi khi xác nhận nộp hồ sơ.');
        } finally {
            setFinalizing(false);
        }
    };

    useEffect(() => {
        if (isOpen) {
            setDemoVideoUrlInput(existingDemoUrl);
            setSourceCodeUrlInput(existingSourceCodeUrl);
        } else {
            setFinalizedSuccess(false);
        }
    }, [isOpen, existingDemoUrl, existingSourceCodeUrl]);

    const handleSaveSourceCodeUrl = async () => {
        if (uploadDisabled) {
            message.error('Chưa thể nộp tài liệu. Vui lòng kiểm tra trạng thái đề tài và cửa sổ nộp hồ sơ.');
            return;
        }
        const trimmedUrl = sourceCodeUrlInput.trim();
        let isValidUrl = false;
        if (trimmedUrl.startsWith('https://') || trimmedUrl.startsWith('http://')) {
            try {
                const parsed = new URL(trimmedUrl);
                isValidUrl = parsed.protocol === 'https:' || parsed.protocol === 'http:';
            } catch {
                isValidUrl = false;
            }
        }
        if (!isValidUrl) {
            message.warning('Vui lòng nhập đường dẫn Mã nguồn hợp lệ (ví dụ: https://github.com/... hoặc https://gitlab.com/...).');
            return;
        }

        try {
            setUploadingType('SOURCE_CODE');
            message.loading({ content: 'Đang lưu đường dẫn Mã nguồn...', key: 'SOURCE_CODE' });

            let res;
            if (isPreDefense) {
                const pdfDoc = docs.find((d) => d.documentType === 'REPORT_PDF');
                const wordDoc = docs.find((d) => d.documentType === 'REPORT_WORD');
                const fallbackReportUrl = pdfDoc?.fileUrl
                    || wordDoc?.fileUrl
                    || archiveRecord?.reportPdfFileUrl
                    || archiveRecord?.reportWordFileUrl
                    || archiveRecord?.reportFileUrl
                    || null;
                if (!fallbackReportUrl) {
                    message.warning({
                        content: 'Vui lòng tải lên ít nhất 1 tệp Báo cáo (PDF hoặc Word) trước khi lưu đường dẫn Mã nguồn.',
                        key: 'SOURCE_CODE',
                    });
                    return;
                }
                res = await archiveService.submitPreDefenseArchive(regId, {
                    reportFileUrl: fallbackReportUrl,
                    reportPdfFileUrl: pdfDoc?.fileUrl || archiveRecord?.reportPdfFileUrl || undefined,
                    reportPdfFileName: pdfDoc?.fileName || archiveRecord?.reportPdfFileName || undefined,
                    reportWordFileUrl: wordDoc?.fileUrl || archiveRecord?.reportWordFileUrl || undefined,
                    reportWordFileName: wordDoc?.fileName || archiveRecord?.reportWordFileName || undefined,
                    sourceCodeUrl: trimmedUrl,
                });
            } else {
                res = await archiveService.submitArchive(regId, {
                    sourceCodeUrl: trimmedUrl,
                });
            }

            if (res.success) {
                message.success({ content: 'Đã lưu đường dẫn Mã nguồn thành công!', key: 'SOURCE_CODE' });
                await Promise.all([
                    queryClient.invalidateQueries({ queryKey: queryKeys.archives.detail(scope, regId), exact: true }),
                    queryClient.invalidateQueries({ queryKey: queryKeys.archives.dossier(scope, regId), exact: true }),
                ]);
                if (onSuccess) onSuccess();
            } else {
                message.error({ content: res.message || 'Lỗi khi lưu đường dẫn Mã nguồn', key: 'SOURCE_CODE' });
            }
        } catch (err) {
            message.error({ content: err?.message || 'Lưu đường dẫn Mã nguồn thất bại', key: 'SOURCE_CODE' });
        } finally {
            setUploadingType(null);
        }
    };

    const handleSaveDemoVideoUrl = async () => {
        if (uploadDisabled) {
            message.error('Chưa thể nộp tài liệu. Vui lòng kiểm tra trạng thái đề tài và cửa sổ nộp hồ sơ.');
            return;
        }
        const trimmedUrl = demoVideoUrlInput.trim();
        if (!trimmedUrl) {
            message.warning('Vui lòng nhập đường dẫn Video Demo.');
            return;
        }

        try {
            setUploadingType('DEMO_VIDEO');
            message.loading({ content: 'Đang lưu đường dẫn Video Demo...', key: 'DEMO_VIDEO' });
            const res = await uploadMutation.mutateAsync({
                documentType: 'DEMO_VIDEO',
                demoVideoExternalUrl: trimmedUrl,
                fileName: 'Video Demo Sản phẩm',
            });
            if (res.success) {
                message.success({ content: 'Đã lưu đường dẫn Video Demo thành công!', key: 'DEMO_VIDEO' });
                if (onSuccess) onSuccess();
            } else {
                message.error({ content: res.message || 'Lỗi khi lưu đường dẫn Video Demo', key: 'DEMO_VIDEO' });
            }
        } catch (err) {
            message.error({ content: err?.message || 'Lưu đường dẫn Video Demo thất bại', key: 'DEMO_VIDEO' });
        } finally {
            setUploadingType(null);
        }
    };

    const handleUploadFile = async (documentType, file) => {
        if (uploadDisabled) {
            message.error('Chưa thể nộp tài liệu. Vui lòng kiểm tra trạng thái đề tài và cửa sổ nộp hồ sơ.');
            return false;
        }

        try {
            const docLabel = DOCUMENT_TYPE_LABELS[documentType] || 'tài liệu';
            setUploadingType(documentType);
            message.loading({ content: `Đang tải lên ${docLabel}...`, key: documentType });

            const uploadRes = await uploadGovernedAsset({
                file,
                documentType,
                resourceContext: { registrationId: regId, source: 'archive-submission' },
            });
            const assetId = uploadRes?.id || uploadRes?.assetId || uploadRes?.data?.id || uploadRes?.data?.assetId || null;
            const fileUrl = uploadRes?.downloadUrl || uploadRes?.url || uploadRes?.data?.downloadUrl || uploadRes?.data?.url || (assetId ? `/api/assets/${assetId}/download` : '');
            const checksum = uploadRes?.sha256 || uploadRes?.checksum || uploadRes?.data?.sha256 || uploadRes?.data?.checksum || null;

            if (!fileUrl && !assetId) throw new Error(uploadRes?.message || 'Không thể tải tệp lên');

            const res = await uploadMutation.mutateAsync({
                documentType,
                assetId,
                fileUrl,
                fileName: file.name,
                fileSizeBytes: file.size,
                checksum,
            });

            if (res.success) {
                message.success({ content: `Đã nộp thành công: ${file.name}`, key: documentType });
                if (onSuccess) onSuccess();
            } else {
                message.error({ content: res.message || 'Lỗi khi ghi nhận tài liệu', key: documentType });
            }
        } catch (err) {
            message.error({ content: err?.message || 'Tải lên thất bại', key: documentType });
        } finally {
            setUploadingType(null);
        }
        return false;
    };

    const renderDocumentCard = (dt, badgeMeta) => {
        const latestDoc = docs.find((d) => d.documentType === dt.key);
        const isCurrentlyUploading = uploadingType === dt.key;
        const gvhdFeedback = latestDoc?.mentorFeedback || latestDoc?.advisorFeedback || null;

        return (
            <div
                key={dt.key}
                className={`p-3.5 border rounded-xl transition-all flex flex-col justify-between ${
                    latestDoc
                        ? 'border-emerald-300 bg-emerald-50/30 hover:border-emerald-400'
                        : badgeMeta.missingColor === 'error'
                        ? 'border-rose-200 bg-white hover:border-rose-300'
                        : 'border-slate-200 bg-slate-50/60 hover:bg-white hover:border-teal-500'
                }`}
            >
                <div>
                    <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                            {dt.icon}
                            <span className="font-bold text-slate-900 text-xs">{dt.title}</span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                            {latestDoc ? (
                                <Tag color="success" className="text-[10px] font-mono m-0">
                                    v{latestDoc.versionNumber || 1}
                                </Tag>
                            ) : (
                                <Tag color={badgeMeta.missingColor} className="text-[10px] m-0">
                                    {badgeMeta.missingText}
                                </Tag>
                            )}
                        </div>
                    </div>
                    <div className="mt-1.5">
                        <Tag color={badgeMeta.color} className="text-[10px] font-medium m-0">
                            {badgeMeta.label}
                        </Tag>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1.5 mb-2">{dt.desc}</p>

                    {latestDoc && (
                        <div className="p-2 bg-white rounded border border-slate-200 text-[11px] space-y-0.5 mb-2">
                            <div className="font-medium text-slate-800 truncate" title={latestDoc.fileName}>
                                {latestDoc.fileName || latestDoc.fileUrl}
                            </div>
                            <div className="flex items-center justify-end text-slate-500 font-mono text-[10px]">
                                <span>{latestDoc.uploadedAt ? `Đã tải: ${new Date(latestDoc.uploadedAt).toLocaleDateString('vi-VN')}` : ''}</span>
                            </div>
                            {gvhdFeedback && (
                                <div className="text-amber-800 font-sans text-[11px] pt-1">
                                    GVHD: {gvhdFeedback}
                                </div>
                            )}
                            {latestDoc.academicAffairsFeedback && (
                                <div className="text-purple-800 font-sans text-[11px] pt-0.5">
                                    Thư ký: {latestDoc.academicAffairsFeedback}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {dt.isExternalLink ? (
                    <div className="pt-2 space-y-2 border-t border-slate-200/80">
                        <Input
                            size="small"
                            prefix={<LinkOutlined className="text-slate-400" />}
                            placeholder="https://youtube.com/... hoặc https://drive.google.com/..."
                            value={demoVideoUrlInput}
                            onChange={(e) => setDemoVideoUrlInput(e.target.value)}
                            disabled={uploadDisabled || Boolean(uploadingType)}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            {(latestDoc?.demoVideoExternalUrl || latestDoc?.fileUrl) ? (
                                <Button
                                    size="small"
                                    type="link"
                                    icon={<ExportOutlined />}
                                    onClick={() => openSafeExternalUrl(latestDoc.demoVideoExternalUrl || latestDoc.fileUrl)}
                                    className="p-0 text-xs min-h-[36px] sm:min-h-0"
                                >
                                    Mở link video
                                </Button>
                            ) : <span />}
                            <Button
                                size="small"
                                type="primary"
                                icon={<LinkOutlined />}
                                loading={isCurrentlyUploading}
                                disabled={uploadDisabled || Boolean(uploadingType)}
                                onClick={handleSaveDemoVideoUrl}
                                className="bg-teal-700 hover:bg-teal-800 min-h-[40px] sm:min-h-0"
                            >
                                {latestDoc ? 'Cập nhật link' : 'Lưu link video'}
                            </Button>
                        </div>
                    </div>
                ) : (
                    <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80">
                        {(latestDoc?.fileUrl || latestDoc?.assetId) ? (
                            <Button
                                size="small"
                                type="link"
                                icon={<DownloadOutlined />}
                                onClick={() => {
                                    openGovernedAsset({
                                        assetId: latestDoc.assetId,
                                        fileUrl: latestDoc.fileUrl,
                                    }).catch((err) => {
                                        message.error(err?.message || 'Không thể mở tệp đính kèm');
                                    });
                                }}
                                className="p-0 text-xs min-h-[36px] sm:min-h-0"
                            >
                                Tải về xem
                            </Button>
                        ) : <span />}
                        <Upload
                            beforeUpload={(file) => handleUploadFile(dt.key, file)}
                            showUploadList={false}
                            accept={dt.accept}
                            disabled={uploadDisabled || Boolean(uploadingType)}
                        >
                            <Button
                                size="small"
                                type="primary"
                                icon={<CloudUploadOutlined />}
                                loading={isCurrentlyUploading}
                                disabled={uploadDisabled || Boolean(uploadingType)}
                                className="bg-teal-700 hover:bg-teal-800 min-h-[40px] sm:min-h-0"
                            >
                                {latestDoc ? 'Nộp phiên bản mới' : 'Tải tệp lên'}
                            </Button>
                        </Upload>
                    </div>
                )}
            </div>
        );
    };

    const reportBadgeMeta = {
        label: 'Bắt buộc trước bảo vệ',
        color: 'blue',
        missingColor: 'error',
        missingText: 'Chưa nộp',
    };

    const supplementalBadgeMeta = isPreDefense
        ? {
            label: 'Có thể bổ sung sau bảo vệ',
            color: 'default',
            missingColor: 'default',
            missingText: 'Chưa nộp',
        }
        : {
            label: 'Bắt buộc lưu chiểu',
            color: 'volcano',
            missingColor: 'warning',
            missingText: 'Chưa nộp',
        };

    return (
        <Modal
            open={isOpen}
            onCancel={handleClose}
            width={900}
            centered
            title={(
                <Flex align="center" gap={8}>
                    <CloudUploadOutlined className="text-teal-700 text-xl" />
                    <span className="font-bold text-slate-800 text-base">
                        Nộp & Cập Nhật Hồ Sơ Lưu Chiểu Đồ Án (Kho Lưu Chiểu Số)
                    </span>
                </Flex>
            )}
            footer={[
                <Button
                    key="crosscheck"
                    icon={<ScanOutlined />}
                    onClick={handleRunCrossCheck}
                    loading={crossCheckLoading}
                    className="border-teal-500 text-teal-700 hover:text-teal-800 hover:border-teal-600 font-medium min-h-[40px] sm:min-h-0"
                >
                    AI Đối soát hồ sơ
                </Button>,
                <Button key="close" onClick={handleClose} className="min-h-[40px] sm:min-h-0">
                    Đóng
                </Button>,
                <Button
                    key="refresh"
                    icon={<ReloadOutlined />}
                    onClick={fetchDossier}
                    loading={loading}
                    disabled={!canFetchDossier}
                    className="min-h-[40px] sm:min-h-0"
                >
                    Làm mới hồ sơ
                </Button>,
                <Button
                    key="finalize"
                    type="primary"
                    icon={<SendOutlined />}
                    loading={finalizing}
                    disabled={uploadDisabled || Boolean(uploadingType)}
                    onClick={handleFinalizeSubmission}
                    className="bg-teal-700 hover:bg-teal-800 min-h-[40px] sm:min-h-0"
                >
                    {missingRequiredItems.length === 0 ? 'Hoàn tất nộp hồ sơ' : `Còn thiếu ${missingRequiredItems.length} mục bắt buộc`}
                </Button>,
            ]}
            destroyOnHidden
        >
            <div className="py-2 space-y-4 max-h-[75vh] overflow-y-auto pr-1">
                {dossierQuery.isError && <QueryErrorState error={dossierQuery.error} onRetry={fetchDossier} retrying={loading} />}
                {!regId && <Alert type="warning" showIcon title="Chưa có đăng ký đề tài để nộp hồ sơ." />}
                {regId && dossierQuery.isPending && <ContentSkeleton variant="form" rows={2} />}
                {dossier && <>
                <ContentRefreshIndicator refreshing={dossierQuery.isFetching} />
                {ineligible && <Alert type="warning" showIcon title="Trạng thái đề tài chưa đủ điều kiện nộp hồ sơ lưu chiểu." />}
                {finalizedSuccess && missingRequiredItems.length === 0 && (
                    <Alert
                        type="success"
                        showIcon
                        title={isPreDefense ? 'Đã ghi nhận đủ tài liệu trước bảo vệ' : 'Đã ghi nhận đủ hồ sơ lưu chiểu chính thức'}
                        description="Hệ thống đã lưu đầy đủ các mục bắt buộc. Bạn có thể xem lại danh sách tệp bên dưới hoặc nhấn Đóng khi xong."
                    />
                )}
                {/* Time Windows, Countdown & Missing Documents Banner */}
                <ArchiveDeadlineBanner
                    dossier={dossier}
                    archive={archiveRecord}
                    registrationStatus={registration?.status}
                    variant="prominent"
                    showAction={false}
                />

                {Array.isArray(dossier?.postDefenseRevisions) && dossier.postDefenseRevisions.length > 0 && (
                    <Alert
                        type={dossier.hasUnconfirmedRevisions ? 'warning' : 'success'}
                        showIcon
                        title="Yêu cầu chỉnh sửa sau bảo vệ từ Hội đồng"
                        description={
                            <div className="space-y-1.5 text-xs mt-1">
                                {dossier.postDefenseRevisions.map((rev, idx) => (
                                    <div key={`${rev.registrationId || idx}-${idx}`} className="space-y-0.5">
                                        <div className="flex flex-wrap items-start gap-2">
                                            <span className="whitespace-pre-line">- {rev.requirement || 'Chỉnh sửa theo góp ý của Hội đồng'}</span>
                                            <Tag color={rev.confirmed ? 'success' : 'warning'} className="m-0 text-[11px]">
                                                {rev.confirmed ? 'Đã xác nhận sửa' : 'Chờ xác nhận sửa'}
                                            </Tag>
                                        </div>
                                        {rev.revisionWindowStart && rev.revisionWindowEnd && (
                                            <div className="text-[11px] text-amber-800 font-medium pl-2">
                                                Thời hạn chỉnh sửa (7 ngày): từ 00:00 ngày{' '}
                                                {new Date(rev.revisionWindowStart).toLocaleDateString('vi-VN')} đến 23:59 ngày{' '}
                                                {new Date(rev.revisionWindowEnd).toLocaleDateString('vi-VN')}.
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        }
                    />
                )}

                {/* Bento Required Files Checklist Header */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-800">
                            {isPreDefense
                                ? 'Tiến độ tài liệu bắt buộc trước bảo vệ'
                                : 'Tiến độ tài liệu bắt buộc lưu chiểu chính thức'}
                        </span>
                        <Tag color={missingRequiredItems.length === 0 ? 'success' : 'processing'} className="m-0 font-semibold">
                            {completedRequiredCount} / {requiredChecklist.length} mục bắt buộc
                        </Tag>
                    </div>
                    <Progress
                        percent={completionPercent}
                        size="small"
                        status={missingRequiredItems.length === 0 ? 'success' : 'active'}
                        strokeColor={missingRequiredItems.length === 0 ? '#16a34a' : '#0f766e'}
                        showInfo={false}
                    />
                    <div className="flex flex-wrap gap-1.5">
                        {requiredChecklist.map((item) => (
                            <Tag
                                key={item.key}
                                icon={item.done ? <CheckCircleOutlined /> : <ExclamationCircleOutlined />}
                                color={item.done ? 'success' : 'error'}
                                className="m-0 text-[11px]"
                            >
                                {item.label}
                            </Tag>
                        ))}
                    </div>
                </div>

                {/* Group 1: Mandatory Pre-Defense Reports (PDF & Word) */}
                <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-slate-900 text-sm">
                            1. Tài liệu bắt buộc trước buổi báo cáo — Báo cáo tốt nghiệp (PDF & Word)
                        </div>
                        <Tag color="blue" className="m-0 font-semibold">
                            Bắt buộc trước bảo vệ
                        </Tag>
                    </div>
                    <p className="text-xs text-slate-600 m-0">
                        Phải nộp tệp Báo cáo (PDF/Word) trước buổi báo cáo để GVHD và Hội đồng đọc trực tiếp. Cho phép nộp lại nhiều phiên bản trước khi đóng cổng.
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {REPORT_DOCUMENT_TYPES.map((dt) => renderDocumentCard(dt, reportBadgeMeta))}
                    </div>
                </div>

                <Divider className="my-2" />

                {/* Group 2: Supplemental Documents (Slide, Demo Video, Source Code URL) */}
                <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-slate-900 text-sm">
                            2. Tài liệu bổ sung (Slide thuyết trình, Video Demo, Mã nguồn tùy chọn)
                        </div>
                        <Tag color={isPreDefense ? 'default' : 'volcano'} className="m-0 font-semibold">
                            {isPreDefense ? 'Có thể bổ sung sau bảo vệ' : 'Bắt buộc lưu chiểu'}
                        </Tag>
                    </div>
                    <p className="text-xs text-slate-600 m-0">
                        {isPreDefense
                            ? 'Các tệp này có thể nộp sớm trước buổi bảo vệ hoặc bổ sung hoàn thiện sau buổi báo cáo trong thời hạn lưu chiểu.'
                            : 'Cần hoàn thiện Slide thuyết trình và Video Demo để nghiệm thu lưu chiểu sau bảo vệ. Đường dẫn Mã nguồn là tùy chọn.'}
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {SUPPLEMENTAL_DOCUMENT_TYPES.map((dt) => renderDocumentCard(dt, supplementalBadgeMeta))}

                        {/* Source Code URL Slot (Optional) */}
                        <div className="md:col-span-2 p-3.5 border border-slate-200 rounded-xl bg-slate-50/50 hover:bg-white hover:border-teal-500 transition-all flex flex-col justify-between space-y-2.5">
                            <div>
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <CodeOutlined className="text-slate-700 text-xl" />
                                        <span className="font-bold text-slate-900 text-xs">Đường dẫn Mã nguồn (GitHub / GitLab / Drive) (Tùy chọn)</span>
                                    </div>
                                    <Tag color={existingSourceCodeUrl ? 'success' : 'default'} className="text-[10px] m-0">
                                        {existingSourceCodeUrl ? 'Đã lưu' : 'Chưa nộp'}
                                    </Tag>
                                </div>
                                <div className="mt-1.5">
                                    <Tag color="default" className="text-[10px] font-medium m-0">
                                        Tùy chọn (Không bắt buộc)
                                    </Tag>
                                </div>
                                <p className="text-[11px] text-slate-600 mt-1.5 mb-0">
                                    Cung cấp đường dẫn kho mã nguồn hoặc gói mã nguồn lưu trữ (tùy chọn, không bắt buộc khi nộp hồ sơ lưu chiểu).
                                </p>
                            </div>

                            <div className="pt-2 space-y-2 border-t border-slate-200/80">
                                <Input
                                    size="small"
                                    prefix={<LinkOutlined className="text-slate-400" />}
                                    placeholder="https://github.com/username/project hoặc https://gitlab.com/..."
                                    value={sourceCodeUrlInput}
                                    onChange={(e) => setSourceCodeUrlInput(e.target.value)}
                                    disabled={uploadDisabled || Boolean(uploadingType)}
                                />
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    {existingSourceCodeUrl ? (
                                        <Button
                                            size="small"
                                            type="link"
                                            icon={<ExportOutlined />}
                                            onClick={() => openSafeExternalUrl(existingSourceCodeUrl)}
                                            className="p-0 text-xs min-h-[36px] sm:min-h-0"
                                        >
                                            Mở đường dẫn mã nguồn
                                        </Button>
                                    ) : <span />}
                                    <Button
                                        size="small"
                                        type="primary"
                                        icon={<LinkOutlined />}
                                        loading={uploadingType === 'SOURCE_CODE'}
                                        disabled={uploadDisabled || Boolean(uploadingType)}
                                        onClick={handleSaveSourceCodeUrl}
                                        className="bg-teal-700 hover:bg-teal-800 min-h-[40px] sm:min-h-0"
                                    >
                                        {existingSourceCodeUrl ? 'Cập nhật mã nguồn' : 'Lưu đường dẫn mã nguồn'}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <Divider className="my-2" />

                {/* Auto-linked Legal Records */}
                <div className="space-y-2">
                    <div className="font-bold text-slate-900 text-sm">
                        3. Văn bản pháp lý tự động liên kết hệ thống (Chỉ đọc, không upload đè):
                    </div>

                    <div className={`grid grid-cols-1 ${bm05PdfUrl || bm05Record || registration?.defenseResult ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-3`}>
                        <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl text-xs space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="font-bold text-emerald-900">Phiếu theo dõi tiến độ</span>
                                <Tag color={bm03Record?.advisorSignedAt ? 'success' : 'warning'} className="m-0">{!bm03Record ? 'Chưa có bản ghi' : bm03Record.advisorSignedAt ? 'Đã ký số' : 'Chưa ký số'}</Tag>
                            </div>
                            <p className="text-slate-600 text-[11px]">
                                Nhật ký hướng dẫn và tiến độ được liên kết từ Phiếu theo dõi tiến độ trên hệ thống.
                            </p>
                            <div className="pt-1 font-semibold text-emerald-800">
                                {(bm03Record?.finalPdfAssetId || bm03Record?.finalPdfFileUrl) ? (
                                    <Button
                                        type="link"
                                        onClick={() => openGovernedAsset({ assetId: bm03Record.finalPdfAssetId, fileUrl: bm03Record.finalPdfFileUrl }).catch((err) => message.error(err?.message || 'Không thể mở PDF Phiếu tiến độ'))}
                                        icon={<DownloadOutlined aria-hidden="true" />}
                                        className="px-0 min-h-[36px] sm:min-h-0"
                                    >
                                        Tải phiếu tiến độ
                                    </Button>
                                ) : 'Chưa có bản PDF Phiếu theo dõi tiến độ'}
                            </div>
                        </div>

                        <div className="p-3 bg-teal-50/70 border border-teal-200 rounded-xl text-xs space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="font-bold text-teal-900">Phiếu nhận xét của GVHD</span>
                                <Tag color={bm04Record?.signedAt ? 'success' : 'warning'} className="m-0">{!bm04Record ? 'Chưa có bản ghi' : bm04Record.signedAt ? 'Đã ký số' : 'Chưa ký số'}</Tag>
                            </div>
                            <p className="text-slate-600 text-[11px]">
                                Phiếu nhận xét của GVHD được liên kết từ Phiếu nhận xét trên hệ thống.
                            </p>
                            <div className="pt-1 font-semibold text-teal-800">
                                {(bm04Record?.finalPdfAssetId || bm04Record?.finalPdfFileUrl) ? (
                                    <Button
                                        type="link"
                                        onClick={() => openGovernedAsset({ assetId: bm04Record.finalPdfAssetId, fileUrl: bm04Record.finalPdfFileUrl }).catch((err) => message.error(err?.message || 'Không thể mở PDF Phiếu nhận xét'))}
                                        icon={<DownloadOutlined aria-hidden="true" />}
                                        className="px-0 min-h-[36px] sm:min-h-0"
                                    >
                                        Tải phiếu nhận xét
                                    </Button>
                                ) : 'Chưa có bản PDF Phiếu nhận xét'}
                            </div>
                        </div>

                        {(bm05PdfUrl || bm05Record || registration?.defenseResult) && (
                            <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-xl text-xs space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                    <span className="font-bold text-indigo-900">Biên bản Hội đồng bảo vệ</span>
                                    <Tag color={bm05PdfUrl || bm05Record?.lockedAt || registration?.defenseResult?.scoreLocked ? 'success' : 'processing'} className="m-0">
                                        {bm05PdfUrl || bm05Record?.lockedAt || registration?.defenseResult?.scoreLocked ? 'Đã chốt sổ' : 'Đang tổng hợp'}
                                    </Tag>
                                </div>
                                <p className="text-slate-600 text-[11px]">
                                    Biên bản tổng hợp điểm bảo vệ Hội đồng được tự động liên kết sau buổi bảo vệ.
                                </p>
                                <div className="pt-1 font-semibold text-indigo-800">
                                    {(bm05Record?.finalPdfAssetId || bm05PdfUrl) ? (
                                        <Button
                                            type="link"
                                            onClick={() => openGovernedAsset({ assetId: bm05Record?.finalPdfAssetId, fileUrl: bm05PdfUrl }).catch((err) => message.error(err?.message || 'Không thể mở PDF Biên bản HĐ'))}
                                            icon={<DownloadOutlined aria-hidden="true" />}
                                            className="px-0 min-h-[36px] sm:min-h-0"
                                        >
                                            Tải biên bản HĐ
                                        </Button>
                                    ) : 'Chưa xuất bản PDF Biên bản Hội đồng bảo vệ'}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
                </>}
            </div>

            {/* AI Archival Cross-Check Modal */}
            <ArchivalCrossCheckModal
                open={crossCheckModalOpen}
                onClose={() => setCrossCheckModalOpen(false)}
                data={crossCheckData}
                loading={crossCheckLoading}
            />
        </Modal>
    );
}
