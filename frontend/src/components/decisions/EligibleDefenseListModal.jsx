import React, { useRef, useState } from 'react';
import {
    Alert,
    Button,
    Modal,
    Popconfirm,
    Spin,
    Tabs,
    Tag,
    message,
} from 'antd';
import {
    CalendarOutlined,
    CheckCircleOutlined,
    CloseOutlined,
    DownloadOutlined,
    FileTextOutlined,
    PrinterOutlined,
    SafetyCertificateOutlined,
    SendOutlined,
    TeamOutlined,
    UserOutlined,
} from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import * as XLSX from 'xlsx';
import councilService from '../../services/councilService';
import { sanitizeExcelRow } from '../../utils/excelSanitizer';
import EligibleDefenseListPrintSheet from '../prints/EligibleDefenseListPrintSheet';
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

function formatMentorFromItem(item) {
    if (!item?.mentorName) return '';
    const rawTitle = String(item.mentorAcademicTitle || '').trim();
    if (!rawTitle) return item.mentorName;
    const mapped = ACADEMIC_TITLE_MAP[rawTitle.toUpperCase()] || rawTitle;
    const cleanTitle = String(mapped).replace(/\.+$/, '');
    return cleanTitle ? `${cleanTitle}. ${item.mentorName}`.trim() : item.mentorName;
}

function printElementViaIframe(element, documentTitle = 'Danh-sach-du-dieu-kien-bao-ve') {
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

function exportEligibleDefenseExcel(data) {
    const items = Array.isArray(data?.items) ? data.items : [];
    const rows = items.map((item, idx) => sanitizeExcelRow({
        STT: idx + 1,
        MSSV: item?.studentCode || '',
        'Họ và tên': item?.fullName || '',
        Lớp: item?.className || '',
        'Chương trình / Ngành': item?.department || item?.studentDepartment || item?.topicDepartment || '',
        'Tên đề tài chính thức': item?.effectiveTitle || '',
        'Giảng viên hướng dẫn': formatMentorFromItem(item),
    }));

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
    XLSX.utils.book_append_sheet(workbook, worksheet, 'DSDuDieuKienBaoVe');
    const safeSemester = String(data?.semester?.code || data?.semester?.name || 'HocKy')
        .replace(/[^a-zA-Z0-9-_]+/g, '_')
        .replace(/^_+|_+$/g, '');
    XLSX.writeFile(workbook, `DanhSachDuDieuKienBaoVe_${safeSemester || 'DATN'}.xlsx`);
}

/**
 * EligibleDefenseListModal
 * Modal 2 cột Xem, In A4, Xuất Excel và Công bố Danh sách sinh viên đủ điều kiện bảo vệ.
 * Thiết kế Minimalism & Swiss Style, tuân thủ AGENTS.md Rule 2.4 & 2.6.
 */
export default function EligibleDefenseListModal({
    open,
    semesterId,
    onClose,
    canPublish = false,
    onPublished,
}) {
    const printSheetWrapperRef = useRef(null);
    const queryClient = useQueryClient();
    const [publishing, setPublishing] = useState(false);
    const [compactTab, setCompactTab] = useState('preview');
    const { isCompact } = useMobileViewport();

    const listQuery = useQuery({
        queryKey: ['councils', 'eligible-defense-list', String(semesterId || '')],
        queryFn: async () => {
            const res = await councilService.getEligibleDefenseList(semesterId);
            if (res?.success === false) {
                throw new Error(res?.message || 'Không thể tải danh sách sinh viên đủ điều kiện bảo vệ.');
            }
            return res?.data || res;
        },
        enabled: open && Boolean(semesterId),
        staleTime: 0,
    });

    const data = listQuery.data || null;
    const isPublished = Boolean(data?.isPublished || data?.publishedAt);
    const totalEligible = data?.totalEligible ?? (Array.isArray(data?.items) ? data.items.length : 0);
    const publisherName = formatAcademicName(data?.publishedBy) || 'Chưa công bố';
    const lockedRubric = data?.lockedRubric || null;

    const handlePrint = () => {
        if (!data) return;
        const safeCode = data?.semester?.code || semesterId || 'DATN';
        printElementViaIframe(
            printSheetWrapperRef.current,
            `Danh-sach-du-dieu-kien-bao-ve-${safeCode}`,
        );
    };

    const handleExportExcel = () => {
        if (!data) return;
        try {
            exportEligibleDefenseExcel(data);
            message.success('Đã xuất danh sách sinh viên đủ điều kiện bảo vệ ra tệp Excel.');
        } catch (error) {
            message.error(error?.message || 'Không thể xuất danh sách Excel.');
        }
    };

    const handlePublish = async () => {
        if (!semesterId) return;
        try {
            setPublishing(true);
            const res = await councilService.publishEligibleDefenseList(semesterId);
            if (res?.success === false) {
                throw new Error(res?.message || 'Không thể công bố danh sách đủ điều kiện bảo vệ.');
            }
            message.success(
                res?.message || 'Đã công bố danh sách sinh viên đủ điều kiện bảo vệ và gửi thông báo tới SV, GVHD.',
            );
            await queryClient.invalidateQueries({
                queryKey: ['councils', 'eligible-defense-list', String(semesterId)],
            });
            await listQuery.refetch();
            onPublished?.(res);
        } catch (error) {
            message.error(error?.message || 'Không thể công bố danh sách đủ điều kiện bảo vệ.');
        } finally {
            setPublishing(false);
        }
    };

    const previewPane = (
        <ResponsiveA4Preview
            maxScale={isCompact ? 0.95 : 0.85}
            minHeight={isCompact ? '52vh' : '66vh'}
            maxHeight={isCompact ? '68vh' : '78vh'}
            className="flex-1"
        >
            <div ref={printSheetWrapperRef}>
                <EligibleDefenseListPrintSheet data={data || {}} />
            </div>
        </ResponsiveA4Preview>
    );

    const detailsPane = (
        <div className="flex flex-col gap-4">
            <div className="rounded-xl border border-[#E4E5E7] bg-white p-4 space-y-3">
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#E4E5E7]">
                    <div className="min-w-0">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                            Trạng thái công bố
                        </div>
                        <div className="text-base font-bold text-[#1E293B] mt-0.5">
                            {isPublished ? 'Đã công bố chính thức' : 'Chưa công bố'}
                        </div>
                    </div>
                    <Tag
                        color={isPublished ? 'success' : 'warning'}
                        className="m-0 font-semibold text-xs shrink-0"
                    >
                        {isPublished ? 'Đã công bố' : 'Chưa công bố'}
                    </Tag>
                </div>

                <dl className="space-y-2.5 text-sm m-0">
                    <div className="flex items-start justify-between gap-3">
                        <dt className="text-slate-500 flex items-center gap-1.5 shrink-0">
                            <CalendarOutlined className="text-slate-400" />
                            <span>Học kỳ</span>
                        </dt>
                        <dd className="font-medium text-[#1E293B] text-right m-0">
                            {data?.semester?.name || '—'}
                        </dd>
                    </div>

                    <div className="flex items-start justify-between gap-3">
                        <dt className="text-slate-500 flex items-center gap-1.5 shrink-0">
                            <CheckCircleOutlined className="text-slate-400" />
                            <span>Thời điểm công bố</span>
                        </dt>
                        <dd className="font-medium text-[#1E293B] text-right m-0">
                            {data?.publishedAt
                                ? dayjs(data.publishedAt).format('DD/MM/YYYY HH:mm')
                                : 'Chưa công bố'}
                        </dd>
                    </div>

                    <div className="flex items-start justify-between gap-3">
                        <dt className="text-slate-500 flex items-center gap-1.5 shrink-0">
                            <UserOutlined className="text-slate-400" />
                            <span>Người công bố</span>
                        </dt>
                        <dd className="font-medium text-[#1E293B] text-right m-0">
                            {publisherName}
                        </dd>
                    </div>

                    <div className="flex items-start justify-between gap-3">
                        <dt className="text-slate-500 flex items-center gap-1.5 shrink-0">
                            <SafetyCertificateOutlined className="text-slate-400" />
                            <span>Barem chấm đang khóa</span>
                        </dt>
                        <dd className="text-right m-0">
                            {lockedRubric ? (
                                <span className="font-medium text-[#059669]">
                                    {lockedRubric.name || lockedRubric.code || 'Barem chuẩn'}
                                    {lockedRubric.totalMaxScore ? ` (${lockedRubric.totalMaxScore} đ)` : ''}
                                </span>
                            ) : (
                                <span className="text-slate-500">Chưa gắn riêng trên học kỳ</span>
                            )}
                        </dd>
                    </div>

                    <div className="pt-2 border-t border-[#E4E5E7]">
                        <div className="rounded-lg border border-[#E4E5E7] bg-[#F8FAFC] px-3 py-2.5 flex items-center justify-between">
                            <div className="text-xs text-slate-600 flex items-center gap-1.5 font-medium">
                                <TeamOutlined />
                                <span>Tổng số SV đủ điều kiện</span>
                            </div>
                            <div className="text-xl font-bold text-[#1E293B] font-mono tabular-nums">
                                {totalEligible}
                            </div>
                        </div>
                    </div>
                </dl>
            </div>

            {/* Hướng dẫn quy trình trình Trường ký */}
            <Alert
                type="info"
                showIcon
                title="Quy trình trình Trường ký Quyết định"
                description="1. Xuất Excel danh sách (có cột Chương trình / Ngành) để ghép vào mẫu Word của Trường. 2. Trình Hiệu trưởng / Phó Hiệu trưởng ký đóng dấu. 3. Thư ký nhập Số QĐ và tải bản scan PDF đã ký tại mục Quyết định hành chính (Loại: QĐ danh sách SV đủ ĐK bảo vệ)."
            />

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
                    icon={<DownloadOutlined />}
                    onClick={handleExportExcel}
                    disabled={totalEligible === 0}
                    className="cursor-pointer font-medium text-[#1E293B] border-[#CBD5E1] hover:border-[#059669] hover:text-[#059669]"
                >
                    Xuất danh sách Excel
                </Button>

                {canPublish && !isPublished && totalEligible > 0 && (
                    <div className="pt-3 mt-2 border-t border-[#E4E5E7] space-y-2">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                            Phát hành chính thức
                        </div>

                        <Popconfirm
                            title="Công bố danh sách sinh viên đủ điều kiện bảo vệ?"
                            description={`Hệ thống sẽ chốt danh sách ${totalEligible} sinh viên đủ điều kiện và tự động gửi thông báo tới toàn bộ sinh viên và giảng viên hướng dẫn.`}
                            okText="Công bố ngay"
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
                                loading={publishing}
                                style={{ backgroundColor: '#2563EB', borderColor: '#2563EB' }}
                                className="cursor-pointer font-semibold"
                            >
                                Công bố danh sách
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
                    disabled={publishing}
                    className="cursor-pointer text-[#334155] min-h-[40px] sm:min-h-0"
                >
                    Đóng cửa sổ
                </Button>
            </div>
        </div>
    );

    return (
        <Modal
            open={open}
            onCancel={onClose}
            afterOpenChange={(nextOpen) => {
                if (nextOpen) setCompactTab('preview');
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
                                Danh sách sinh viên đủ điều kiện bảo vệ
                            </div>
                            <div className="text-xs font-normal text-[#334155] mt-0.5 truncate">
                                {data?.semester?.name
                                    ? `Học kỳ: ${data.semester.name}`
                                    : 'Xem văn bản A4 chuẩn hành chính, in PDF và xuất danh sách Excel'}
                            </div>
                        </div>
                    </div>
                    {data && (
                        <Tag
                            color={isPublished ? 'success' : 'warning'}
                            className="m-0 font-semibold text-xs px-2.5 py-0.5 rounded-full shrink-0"
                        >
                            {isPublished ? 'Đã công bố' : 'Chưa công bố'}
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
            {listQuery.isPending ? (
                <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
                    <Spin size="large" />
                    <span className="text-sm text-[#334155]">
                        Đang tải danh sách sinh viên đủ điều kiện bảo vệ...
                    </span>
                </div>
            ) : listQuery.isError ? (
                <div className="py-6">
                    <Alert
                        type="error"
                        showIcon
                        title="Không thể tải danh sách sinh viên đủ điều kiện bảo vệ"
                        description={listQuery.error?.message || 'Vui lòng thử lại sau.'}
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
                                    <TeamOutlined />
                                    <span>Danh sách &amp; Ký ban hành</span>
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
    );
}
