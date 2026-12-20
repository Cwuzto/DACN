import React, { useMemo, useRef, useState } from 'react';
import {
    Alert,
    Button,
    Modal,
    Popconfirm,
    Select,
    Spin,
    Tabs,
    Tag,
    Upload,
    message,
} from 'antd';
import {
    CalendarOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    CloseOutlined,
    DeleteOutlined,
    DownloadOutlined,
    EditOutlined,
    EyeOutlined,
    FilePdfOutlined,
    FileProtectOutlined,
    FileTextOutlined,
    FileWordOutlined,
    PrinterOutlined,
    SendOutlined,
    TeamOutlined,
    UploadOutlined,
    UserOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import * as XLSX from 'xlsx';
import {
    useAttachTopicDecisionSignedPdfMutation,
    useDeleteDraftTopicDecisionMutation,
    usePublishTopicDecisionMutation,
    useTopicDecisionDetailQuery,
} from '../../queries/topicDecisionQueries';
import { resolveGovernedAssetUrl, uploadGovernedAsset } from '../../services/resumableUploadService';
import topicDecisionService from '../../services/topicDecisionService';
import TopicAssignmentDecisionPrintSheet from '../prints/TopicAssignmentDecisionPrintSheet';
import ResponsiveA4Preview from '../prints/ResponsiveA4Preview';
import useMobileViewport from '../../hooks/useMobileViewport';

const ACADEMIC_TITLE_MAP = {
    PHO_GIAO_SU: 'PGS.TS',
    GIAO_SU: 'GS.TS',
    TIEN_SI: 'TS',
    THAC_SI: 'ThS',
    CU_NHAN: 'CN',
    KY_SU: 'KS',
};

function formatAcademicName(user) {
    if (!user) return '';
    const fullName = user.fullName || user.name || '';
    const rawTitle = String(user.academicTitle || '').trim();
    if (!rawTitle) return fullName;
    const mapped = ACADEMIC_TITLE_MAP[rawTitle.toUpperCase()] || rawTitle;
    const cleanTitle = String(mapped).replace(/\.+$/, '');
    return cleanTitle ? `${cleanTitle}. ${fullName}`.trim() : fullName;
}

function printElementViaIframe(element, documentTitle = 'Quyet-dinh-giao-de-tai') {
    if (!element || typeof document === 'undefined') {
        window.print();
        return;
    }

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
        document.body.removeChild(iframe);
        window.print();
        return;
    }

    const headStyles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
        .map((node) => node.outerHTML)
        .join('\n');

    doc.open();
    doc.write(`<!DOCTYPE html>
<html lang="vi">
<head>
    <meta charset="utf-8" />
    <title>${String(documentTitle).replace(/</g, '&lt;').replace(/>/g, '&gt;')}</title>
    ${headStyles}
    <style>
        @page {
            size: A4 portrait;
            margin: 0;
        }
        html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
        }
        .simulated-a4-sheet {
            box-shadow: none !important;
            border: none !important;
            margin: 0 auto !important;
            width: 210mm !important;
            min-height: auto !important;
            padding: 18mm 15mm 18mm 22mm !important;
            box-sizing: border-box !important;
        }
    </style>
</head>
<body>
    ${element.innerHTML}
</body>
</html>`);
    doc.close();

    const cleanup = () => {
        setTimeout(() => {
            if (iframe.parentNode) {
                iframe.parentNode.removeChild(iframe);
            }
        }, 500);
    };

    iframe.onload = () => {
        try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
        } finally {
            cleanup();
        }
    };

    // Fallback in case onload does not fire synchronously after doc.close()
    setTimeout(() => {
        if (document.body.contains(iframe)) {
            try {
                iframe.contentWindow?.focus();
                iframe.contentWindow?.print();
            } finally {
                cleanup();
            }
        }
    }, 350);
}

function resolveItemDepartment(item) {
    const reg = item?.registration || {};
    const student = reg?.student || {};
    const topic = reg?.topic || {};
    return item?.department || reg?.department || topic?.department || student?.department || student?.studentProfile?.major || '';
}

function exportDecisionExcel(decision, departmentFilter = 'ALL') {
    const allItems = Array.isArray(decision?.items) ? decision.items : [];
    const items = departmentFilter && departmentFilter !== 'ALL'
        ? allItems.filter((item) => resolveItemDepartment(item) === departmentFilter)
        : allItems;
    const rows = items.map((item, idx) => {
        const reg = item?.registration || {};
        const student = reg?.student || {};
        const topic = reg?.topic || {};
        const mentor = topic?.mentor || {};
        return {
            STT: idx + 1,
            MSSV: item?.studentCodeSnapshot || student?.code || '',
            'Họ và tên': item?.studentNameSnapshot || student?.fullName || '',
            Lớp: student?.studentProfile?.className || student?.className || '',
            'Chương trình / Ngành': resolveItemDepartment(item),
            'Tên đề tài chính thức': item?.approvedTitleSnapshot || reg?.adjustedTitle || topic?.title || '',
            'Giảng viên hướng dẫn': item?.mentorNameSnapshot || formatAcademicName(mentor) || mentor?.fullName || '',
        };
    });

    const worksheet = XLSX.utils.json_to_sheet(rows);
    worksheet['!cols'] = [
        { wch: 6 },
        { wch: 15 },
        { wch: 26 },
        { wch: 14 },
        { wch: 28 },
        { wch: 52 },
        { wch: 26 },
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'DanhSachDeTai');
    const safeNumber = String(decision?.decisionNumber || 'QuyetDinh')
        .replace(/[^a-zA-Z0-9-_]+/g, '_')
        .replace(/^_+|_+$/g, '');
    const deptSuffix = departmentFilter && departmentFilter !== 'ALL'
        ? `_${String(departmentFilter).replace(/[^a-zA-Z0-9-_]+/g, '_').replace(/^_+|_+$/g, '')}`
        : '';
    XLSX.writeFile(workbook, `QuyetDinh_${safeNumber || 'GiaoDeTai'}${deptSuffix}.xlsx`);
    return items.length;
}

/**
 * TopicDecisionDetailModal
 * Modal 2 cột Xem, In A4, Xuất Excel và Quản lý Quyết định giao đề tài.
 * Thiết kế Minimalism & Swiss Style, tuân thủ AGENTS.md Rule 2.4 & 2.6.
 */
export default function TopicDecisionDetailModal({
    open,
    decisionId,
    onClose,
    canManage = false,
    onEditDraft,
    onPublished,
    onDeleted,
}) {
    const printSheetWrapperRef = useRef(null);
    const { isCompact } = useMobileViewport();
    const [compactTab, setCompactTab] = useState('preview');
    const [exportDepartment, setExportDepartment] = useState('ALL');
    const [downloadingDocx, setDownloadingDocx] = useState(false);
    const [uploadingPdf, setUploadingPdf] = useState(false);
    const [scanPreview, setScanPreview] = useState({ open: false, url: '', title: '' });

    const detailQuery = useTopicDecisionDetailQuery(decisionId, {
        enabled: open && Boolean(decisionId),
    });
    const publishMutation = usePublishTopicDecisionMutation();
    const deleteMutation = useDeleteDraftTopicDecisionMutation();
    const attachSignedPdfMutation = useAttachTopicDecisionSignedPdfMutation();

    const decision = detailQuery.data || null;
    const isDraft = decision?.status === 'DRAFT';
    const isPublished = decision?.status === 'PUBLISHED';

    const adjustmentDeadline = decision?.titleAdjustmentDeadline
        ? dayjs(decision.titleAdjustmentDeadline)
        : (decision?.decisionPublishedAt ? dayjs(decision.decisionPublishedAt).add(7, 'day') : null);

    const isDeadlineActive = Boolean(adjustmentDeadline && adjustmentDeadline.isAfter(dayjs()));
    const itemCount = decision?.itemCount ?? (Array.isArray(decision?.items) ? decision.items.length : 0);
    const appendixCount = decision?.appendixCount ?? (Array.isArray(decision?.appendices) ? decision.appendices.length : 0);
    const signerTitleDisplay = decision?.signerTitle || 'HIỆU TRƯỞNG';
    const signerNameDisplay = decision?.signerName?.trim() || 'Chưa nhập họ tên người ký';
    const issuerName = formatAcademicName(decision?.issuedBy) || 'Chưa cập nhật';
    const signedAssetId = decision?.assetId || decision?.asset?.id || null;

    const departmentOptions = useMemo(() => {
        const unique = new Set();
        for (const item of Array.isArray(decision?.items) ? decision.items : []) {
            const dept = resolveItemDepartment(item);
            if (dept) unique.add(dept);
        }
        return [
            { value: 'ALL', label: 'Xuất toàn đợt (tất cả ngành)' },
            ...Array.from(unique).sort((a, b) => a.localeCompare(b, 'vi')).map((dept) => ({
                value: dept,
                label: `Chỉ ngành: ${dept}`,
            })),
        ];
    }, [decision?.items]);

    const handlePrint = () => {
        if (!decision) return;
        printElementViaIframe(
            printSheetWrapperRef.current,
            `Quyet-dinh-${decision.decisionNumber || decision.id}`,
        );
    };

    const handleDownloadDocx = async () => {
        if (!decision?.id) return;
        try {
            setDownloadingDocx(true);
            const safeNumber = String(decision?.decisionNumber || decision.id)
                .replace(/[^a-zA-Z0-9-_]+/g, '_')
                .replace(/^_+|_+$/g, '');
            await topicDecisionService.exportDocx(
                decision.id,
                `QuyetDinh_${safeNumber || decision.id}.docx`,
            );
            message.success('Đã tải tệp Word (.docx) Quyết định giao đề tài.');
        } catch (error) {
            message.error(error?.message || 'Không thể tải tệp Word Quyết định giao đề tài.');
        } finally {
            setDownloadingDocx(false);
        }
    };

    const handleExportExcel = () => {
        if (!decision) return;
        try {
            const exportedCount = exportDecisionExcel(decision, exportDepartment);
            if (exportedCount === 0) {
                message.warning('Không có sinh viên nào thuộc chương trình/ngành đã chọn.');
                return;
            }
            message.success(`Đã xuất danh sách ${exportedCount} sinh viên ra tệp Excel.`);
        } catch (error) {
            message.error(error?.message || 'Không thể xuất danh sách Excel.');
        }
    };

    const handleOpenSignedPdf = async () => {
        if (!signedAssetId) return;
        try {
            const url = await resolveGovernedAssetUrl({ assetId: signedAssetId, inline: true });
            if (!url) {
                message.error('Không thể lấy đường dẫn xem bản scan PDF.');
                return;
            }
            setScanPreview({
                open: true,
                url,
                title: `Bản scan Quyết định ${decision?.decisionNumber || ''}`.trim(),
            });
        } catch (error) {
            message.error(error?.message || 'Không thể mở bản scan PDF.');
        }
    };

    const handleUploadSignedPdf = async (file) => {
        if (!decision?.id) return false;
        const isPdf = file.type === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf');
        if (!isPdf) {
            message.error('Chỉ chấp nhận tệp PDF bản scan đã ký đóng dấu.');
            return false;
        }
        try {
            setUploadingPdf(true);
            const uploaded = await uploadGovernedAsset({
                file,
                documentType: 'ASSIGNMENT_DECISION',
                resourceContext: {
                    semesterId: decision.semesterId || decision.semester?.id,
                    topicDecisionId: decision.id,
                },
            });
            const assetId = uploaded?.asset?.id || uploaded?.id;
            if (!assetId) {
                throw new Error('Không nhận được mã tài sản sau khi tải lên.');
            }
            await attachSignedPdfMutation.mutateAsync({
                decisionId: decision.id,
                assetId,
                fileUrl: uploaded?.asset?.fileUrl || uploaded?.fileUrl || undefined,
                fileName: uploaded?.asset?.originalName || file.name || 'ban-scan-quyet-dinh.pdf',
            });
            message.success('Đã tải lên và đính kèm bản scan PDF Quyết định.');
        } catch (error) {
            message.error(error?.message || 'Không thể tải lên bản scan PDF.');
        } finally {
            setUploadingPdf(false);
        }
        return false;
    };

    const handlePublish = async () => {
        if (!decision?.id) return;
        try {
            const published = await publishMutation.mutateAsync({ decisionId: decision.id });
            message.success('Đã ban hành Quyết định giao đề tài và gửi thông báo tới sinh viên, GVHD.');
            onPublished?.(published);
        } catch (error) {
            message.error(error?.message || 'Không thể ban hành Quyết định giao đề tài.');
        }
    };

    const handleDelete = async () => {
        if (!decision?.id) return;
        try {
            await deleteMutation.mutateAsync(decision.id);
            message.success('Đã xóa bản nháp Quyết định giao đề tài.');
            onDeleted?.(decision);
            onClose?.();
        } catch (error) {
            message.error(error?.message || 'Không thể xóa bản nháp Quyết định.');
        }
    };

    const isMutating = publishMutation.isPending
        || deleteMutation.isPending
        || attachSignedPdfMutation.isPending
        || uploadingPdf;

    const previewPane = (
        <ResponsiveA4Preview
            maxScale={isCompact ? 0.95 : 0.85}
            minHeight={isCompact ? '52vh' : '66vh'}
            maxHeight={isCompact ? '68vh' : '78vh'}
            className="flex-1"
        >
            <div ref={printSheetWrapperRef}>
                <TopicAssignmentDecisionPrintSheet decision={decision || {}} />
            </div>
        </ResponsiveA4Preview>
    );

    const detailsPane = (
        <div className="flex flex-col gap-4">
            {/* Header metadata */}
            <div className="rounded-xl border border-[#E4E5E7] bg-white p-4 space-y-3">
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#E4E5E7]">
                    <div className="min-w-0">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                            Số Quyết định
                        </div>
                        <div className="text-base font-bold font-mono text-[#1E293B] mt-0.5 break-words">
                            {decision?.decisionNumber || 'Chưa cấp số'}
                        </div>
                    </div>
                    <Tag
                        color={isPublished ? 'success' : 'warning'}
                        className="m-0 font-semibold text-xs shrink-0"
                    >
                        {isPublished ? 'Đã ban hành' : 'Bản nháp'}
                    </Tag>
                </div>

                <dl className="space-y-2.5 text-sm m-0">
                    <div className="flex items-start justify-between gap-3">
                        <dt className="text-slate-500 flex items-center gap-1.5 shrink-0">
                            <CalendarOutlined className="text-slate-400" />
                            <span>Học kỳ</span>
                        </dt>
                        <dd className="font-medium text-[#1E293B] text-right m-0">
                            {decision?.semester?.name || '—'}
                        </dd>
                    </div>

                    <div className="flex items-start justify-between gap-3">
                        <dt className="text-slate-500 flex items-center gap-1.5 shrink-0">
                            <CalendarOutlined className="text-slate-400" />
                            <span>Ngày ký</span>
                        </dt>
                        <dd className="font-medium text-[#1E293B] text-right m-0">
                            {decision?.decisionDate
                                ? dayjs(decision.decisionDate).format('DD/MM/YYYY')
                                : '—'}
                        </dd>
                    </div>

                    <div className="flex items-start justify-between gap-3">
                        <dt className="text-slate-500 flex items-center gap-1.5 shrink-0">
                            <CheckCircleOutlined className="text-slate-400" />
                            <span>Ngày công bố</span>
                        </dt>
                        <dd className="font-medium text-[#1E293B] text-right m-0">
                            {decision?.decisionPublishedAt
                                ? dayjs(decision.decisionPublishedAt).format('DD/MM/YYYY HH:mm')
                                : 'Chưa công bố'}
                        </dd>
                    </div>

                    <div className="flex items-start justify-between gap-3">
                        <dt className="text-slate-500 flex items-center gap-1.5 shrink-0">
                            <ClockCircleOutlined className="text-slate-400" />
                            <span>Hạn điều chỉnh tên</span>
                        </dt>
                        <dd className="text-right m-0">
                            {adjustmentDeadline ? (
                                <div className="flex flex-col items-end">
                                    <span className="font-medium text-[#1E293B]">
                                        {adjustmentDeadline.format('DD/MM/YYYY HH:mm')}
                                    </span>
                                    <span
                                        className={`text-[11px] font-medium ${
                                            isDeadlineActive ? 'text-[#059669]' : 'text-slate-500'
                                        }`}
                                    >
                                        {isDeadlineActive ? 'Còn hạn (7 ngày)' : 'Đã hết hạn 7 ngày'}
                                    </span>
                                </div>
                            ) : (
                                <span className="text-slate-500">Chưa kích hoạt</span>
                            )}
                        </dd>
                    </div>

                    <div className="flex items-start justify-between gap-3">
                        <dt className="text-slate-500 flex items-center gap-1.5 shrink-0">
                            <UserOutlined className="text-slate-400" />
                            <span>Người ký</span>
                        </dt>
                        <dd className="text-right m-0">
                            <div className="font-medium text-[#1E293B]">{signerNameDisplay}</div>
                            <div className="text-[11px] text-slate-500">{signerTitleDisplay}</div>
                        </dd>
                    </div>

                    <div className="flex items-start justify-between gap-3">
                        <dt className="text-slate-500 flex items-center gap-1.5 shrink-0">
                            <UserOutlined className="text-slate-400" />
                            <span>Người lập</span>
                        </dt>
                        <dd className="font-medium text-[#1E293B] text-right m-0">
                            {issuerName}
                        </dd>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#E4E5E7]">
                        <div className="rounded-lg border border-[#E4E5E7] bg-[#F8FAFC] px-3 py-2">
                            <div className="text-[11px] text-slate-500 flex items-center gap-1">
                                <TeamOutlined />
                                <span>Sinh viên</span>
                            </div>
                            <div className="text-lg font-bold text-[#1E293B] mt-0.5">
                                {itemCount}
                            </div>
                        </div>
                        <div className="rounded-lg border border-[#E4E5E7] bg-[#F8FAFC] px-3 py-2">
                            <div className="text-[11px] text-slate-500 flex items-center gap-1">
                                <FileTextOutlined />
                                <span>Phụ lục điều chỉnh</span>
                            </div>
                            <div className="text-lg font-bold text-[#1E293B] mt-0.5">
                                {appendixCount}
                            </div>
                        </div>
                    </div>
                </dl>
            </div>

            {/* Cụm nút hành động */}
            <div className="rounded-xl border border-[#E4E5E7] bg-white p-4 space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Thao tác văn bản
                </div>

                <Button
                    block
                    size="large"
                    icon={<PrinterOutlined />}
                    onClick={handlePrint}
                    className="cursor-pointer font-medium text-[#1E293B] border-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB]"
                >
                    In / Lưu PDF
                </Button>

                <Button
                    block
                    size="large"
                    icon={<FileWordOutlined />}
                    loading={downloadingDocx}
                    onClick={handleDownloadDocx}
                    disabled={!decision?.id}
                    className="cursor-pointer font-medium text-[#1E293B] border-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB]"
                >
                    Tải Word (.docx)
                </Button>

                {departmentOptions.length > 2 && (
                    <Select
                        value={exportDepartment}
                        onChange={setExportDepartment}
                        options={departmentOptions}
                        className="w-full"
                        size="middle"
                    />
                )}

                <Button
                    block
                    size="large"
                    icon={<DownloadOutlined />}
                    onClick={handleExportExcel}
                    disabled={itemCount === 0}
                    className="cursor-pointer font-medium text-[#1E293B] border-[#CBD5E1] hover:border-[#059669] hover:text-[#059669]"
                >
                    Xuất danh sách Excel
                </Button>

                {signedAssetId && (
                    <Button
                        block
                        size="large"
                        icon={<EyeOutlined />}
                        onClick={handleOpenSignedPdf}
                        className="cursor-pointer font-medium text-[#1E293B] border-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB]"
                    >
                        Xem bản scan
                    </Button>
                )}

                {!signedAssetId && decision?.fileUrl && (
                    <Button
                        block
                        size="large"
                        icon={<FilePdfOutlined />}
                        href={decision.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="cursor-pointer font-medium text-[#1E293B] border-[#CBD5E1]"
                    >
                        Xem bản scan đính kèm
                    </Button>
                )}

                {canManage && (isDraft || isPublished) && (
                    <Upload
                        accept=".pdf,application/pdf"
                        showUploadList={false}
                        beforeUpload={handleUploadSignedPdf}
                        disabled={isMutating}
                    >
                        <Button
                            block
                            size="large"
                            icon={<UploadOutlined />}
                            loading={uploadingPdf}
                            disabled={isMutating}
                            className="cursor-pointer font-medium text-[#1E293B] border-[#CBD5E1]"
                        >
                            {signedAssetId ? 'Cập nhật bản scan PDF' : 'Tải lên bản scan PDF'}
                        </Button>
                    </Upload>
                )}

                {canManage && isDraft && (
                    <div className="pt-3 mt-2 border-t border-[#E4E5E7] space-y-2.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                            Quản trị bản nháp
                        </div>

                        <Popconfirm
                            title="Ban hành Quyết định giao đề tài?"
                            description="Quyết định sẽ chính thức có hiệu lực, gửi thông báo tới tất cả sinh viên & GVHD và kích hoạt thời hạn 07 ngày điều chỉnh tên đề tài."
                            okText="Ban hành ngay"
                            cancelText="Hủy"
                            okButtonProps={{
                                style: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
                            }}
                            onConfirm={handlePublish}
                        >
                            <Button
                                block
                                type="primary"
                                size="large"
                                icon={<SendOutlined />}
                                loading={publishMutation.isPending}
                                disabled={isMutating || itemCount === 0}
                                style={{ backgroundColor: '#2563EB', borderColor: '#2563EB' }}
                                className="cursor-pointer font-semibold"
                            >
                                Ban hành Quyết định
                            </Button>
                        </Popconfirm>

                        <Button
                            block
                            size="large"
                            icon={<EditOutlined />}
                            disabled={isMutating}
                            onClick={() => onEditDraft?.(decision)}
                            className="cursor-pointer font-medium text-[#334155]"
                        >
                            Chỉnh sửa bản nháp
                        </Button>

                        <Popconfirm
                            title="Xóa bản nháp Quyết định?"
                            description="Bản nháp này sẽ bị xóa vĩnh viễn và các sinh viên sẽ trở lại danh sách chờ lập Quyết định."
                            okText="Xóa bản nháp"
                            cancelText="Hủy"
                            okButtonProps={{ danger: true }}
                            onConfirm={handleDelete}
                        >
                            <Button
                                block
                                danger
                                size="large"
                                icon={<DeleteOutlined />}
                                loading={deleteMutation.isPending}
                                disabled={isMutating}
                                className="cursor-pointer font-medium"
                            >
                                Xóa bản nháp
                            </Button>
                        </Popconfirm>
                    </div>
                )}
            </div>

            <div className="mt-auto">
                <Button
                    block
                    size={isCompact ? 'large' : 'middle'}
                    icon={<CloseOutlined />}
                    onClick={onClose}
                    disabled={isMutating}
                    className="cursor-pointer text-[#334155] min-h-[40px] sm:min-h-0"
                >
                    Đóng cửa sổ
                </Button>
            </div>
        </div>
    );

    return (
        <>
        <Modal
            open={open}
            onCancel={onClose}
            afterOpenChange={(nextOpen) => {
                if (nextOpen) {
                    setCompactTab('preview');
                    setExportDepartment('ALL');
                }
            }}
            width={isCompact ? 'calc(100vw - 16px)' : 1180}
            centered
            destroyOnHidden
            footer={null}
            title={(
                <div className="flex items-center justify-between gap-2 sm:gap-3 pr-8">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1E293B] text-white">
                            <FileTextOutlined className="text-sm" />
                        </span>
                        <div className="min-w-0">
                            <div className="font-semibold text-[#1E293B] text-sm sm:text-base leading-tight truncate">
                                Chi tiết Quyết định giao đề tài
                            </div>
                            <div className="text-xs font-normal text-[#334155] mt-0.5 truncate">
                                {decision?.decisionNumber
                                    ? `Số hiệu: ${decision.decisionNumber}`
                                    : 'Xem văn bản A4 chuẩn hành chính và thông tin ban hành'}
                            </div>
                        </div>
                    </div>
                    {decision && (
                        <Tag
                            color={isPublished ? 'success' : 'warning'}
                            className="m-0 font-semibold text-xs px-2.5 py-0.5 rounded-full shrink-0"
                        >
                            {isPublished ? 'Đã ban hành' : 'Bản nháp'}
                        </Tag>
                    )}
                </div>
            )}
            styles={{
                body: {
                    padding: isCompact ? '10px 12px 14px' : '16px 20px 20px',
                },
            }}
        >
            {detailQuery.isPending ? (
                <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
                    <Spin size="large" />
                    <span className="text-sm text-[#334155]">Đang tải nội dung Quyết định giao đề tài...</span>
                </div>
            ) : detailQuery.isError ? (
                <div className="py-6">
                    <Alert
                        type="error"
                        showIcon
                        title="Không thể tải chi tiết Quyết định"
                        description={detailQuery.error?.message || 'Vui lòng thử lại sau.'}
                    />
                    <div className="mt-4 flex justify-end">
                        <Button
                            icon={<CloseOutlined />}
                            onClick={onClose}
                            className="min-h-[40px] sm:min-h-0"
                        >
                            Đóng
                        </Button>
                    </div>
                </div>
            ) : isCompact ? (
                <Tabs
                    activeKey={compactTab}
                    onChange={setCompactTab}
                    items={[
                        {
                            key: 'preview',
                            forceRender: true,
                            label: (
                                <span className="inline-flex items-center gap-1.5">
                                    <FileTextOutlined />
                                    <span>Bản xem A4</span>
                                </span>
                            ),
                            children: previewPane,
                        },
                        {
                            key: 'details',
                            forceRender: true,
                            label: (
                                <span className="inline-flex items-center gap-1.5">
                                    <FileProtectOutlined />
                                    <span>Thông tin &amp; Ký ban hành</span>
                                </span>
                            ),
                            children: detailsPane,
                        },
                    ]}
                />
            ) : (
                <div className="flex flex-col lg:flex-row gap-5 items-stretch">
                    {/* Cột trái: Khung cuộn văn bản A4 */}
                    <div className="flex-1 min-w-0 flex flex-col">
                        {previewPane}
                    </div>

                    {/* Cột phải: Metadata & Hành động */}
                    <div className="w-full lg:w-[360px] shrink-0 flex flex-col">
                        {detailsPane}
                    </div>
                </div>
            )}
        </Modal>
        <Modal
            open={scanPreview.open}
            title={scanPreview.title || 'Xem bản scan PDF Quyết định'}
            onCancel={() => setScanPreview({ open: false, url: '', title: '' })}
            footer={null}
            width={900}
            destroyOnHidden
        >
            {scanPreview.url && (
                <iframe
                    src={scanPreview.url}
                    title={scanPreview.title || 'Bản scan PDF Quyết định'}
                    className="w-full h-[75vh] rounded-lg border border-slate-200"
                />
            )}
        </Modal>
        </>
    );
}
