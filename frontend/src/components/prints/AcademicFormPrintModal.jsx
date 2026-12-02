import React, { useState, useEffect, useCallback } from 'react';
import { Modal, Button, Space, Tag, Tooltip, Alert } from 'antd';
import {
    PrinterOutlined,
    CloseOutlined,
    ZoomInOutlined,
    ZoomOutOutlined,
    UndoOutlined,
} from '@ant-design/icons';

/**
 * AcademicFormPrintModal
 * Unified Modal Dialog for Previewing & Printing Standardized A4 Academic Forms.
 * Strictly adheres to AGENTS.md Rule 2.4 (UTF-8 no BOM) and Rule 2.6 (Button UI standards).
 */
const DOCUMENT_BADGE_LABELS = {
    BM01: 'Đề cương ĐATN',
    BM02: 'Đơn đăng ký đề tài',
    'BM02-A': 'Điều chỉnh tên đề tài',
    BM03: 'Theo dõi tiến độ',
    BM04: 'Phiếu nhận xét',
    BM05: 'Biên bản bảo vệ',
};

export default function AcademicFormPrintModal({
    open,
    onClose,
    onCancel,
    title = 'Bản In Văn Bản Học Thuật',
    documentCode = 'A4',
    children,
    onPrint,
    canPrint = true,
    printBlockedReason = '',
    extraFooterActions = null,
}) {
    const handleClose = onClose || onCancel;
    const [zoomScale, setZoomScale] = useState(1);

    const handleZoomIn = () => setZoomScale((prev) => Math.min(prev + 0.1, 1.4));
    const handleZoomOut = () => setZoomScale((prev) => Math.max(prev - 0.1, 0.7));
    const handleZoomReset = () => setZoomScale(1);

    const clearAcademicPrintMode = useCallback(() => {
        if (typeof document !== 'undefined' && document.body.getAttribute('data-print-mode') === 'academic-form') {
            document.body.removeAttribute('data-print-mode');
        }
    }, []);

    useEffect(() => {
        if (!open || typeof document === 'undefined') {
            clearAcademicPrintMode();
            return undefined;
        }

        document.body.setAttribute('data-print-mode', 'academic-form');

        const handleBeforePrint = () => {
            document.body.setAttribute('data-print-mode', 'academic-form');
        };
        const handleAfterPrint = () => {
            clearAcademicPrintMode();
        };

        window.addEventListener('beforeprint', handleBeforePrint);
        window.addEventListener('afterprint', handleAfterPrint);

        return () => {
            window.removeEventListener('beforeprint', handleBeforePrint);
            window.removeEventListener('afterprint', handleAfterPrint);
            clearAcademicPrintMode();
        };
    }, [open, clearAcademicPrintMode]);

    const handlePrintClick = () => {
        if (!canPrint) return;
        if (typeof document !== 'undefined') {
            document.body.setAttribute('data-print-mode', 'academic-form');
        }
        if (typeof onPrint === 'function') {
            onPrint();
        } else {
            window.print();
        }
    };

    return (
        <Modal
            open={open}
            onCancel={handleClose}
            width={1020}
            centered
            destroyOnHidden
            title={
                <div className="flex items-center justify-between pr-8 no-print">
                    <div className="flex items-center gap-2">
                        <Tag color="cyan" className="font-semibold px-2 py-0.5 text-xs m-0">
                            {DOCUMENT_BADGE_LABELS[documentCode] || documentCode}
                        </Tag>
                        <span className="font-semibold text-slate-800 text-sm sm:text-base">
                            {title}
                        </span>
                    </div>
                    {/* Zoom toolbar */}
                    <Space size="small">
                        <Tooltip title="Thu nhỏ">
                            <Button
                                size="small"
                                icon={<ZoomOutOutlined />}
                                onClick={handleZoomOut}
                                disabled={zoomScale <= 0.7}
                            >
                                Thu nhỏ
                            </Button>
                        </Tooltip>
                        <Tooltip title="Tỷ lệ thực tế 100%">
                            <Button size="small" icon={<UndoOutlined />} onClick={handleZoomReset}>
                                {Math.round(zoomScale * 100)}%
                            </Button>
                        </Tooltip>
                        <Tooltip title="Phóng to">
                            <Button
                                size="small"
                                icon={<ZoomInOutlined />}
                                onClick={handleZoomIn}
                                disabled={zoomScale >= 1.4}
                            >
                                Phóng to
                            </Button>
                        </Tooltip>
                    </Space>
                </div>
            }
            footer={
                <div className="flex justify-between items-center no-print">
                    <span className="text-xs text-slate-500 italic">
                        Mẹo: Trong hộp thoại in, chọn "Lưu dưới dạng PDF" (Save as PDF) để xuất tệp lưu trữ.
                    </span>
                    <Space>
                        <Button icon={<CloseOutlined />} onClick={handleClose}>
                            Đóng
                        </Button>
                        <Button
                            type="primary"
                            icon={<PrinterOutlined />}
                            onClick={handlePrintClick}
                            disabled={!canPrint}
                            className="bg-sky-600 hover:bg-sky-700 border-sky-600"
                        >
                            In văn bản
                        </Button>
                        {extraFooterActions}
                    </Space>
                </div>
            }
            styles={{
                body: {
                    backgroundColor: '#e2e8f0',
                    padding: '24px 16px',
                    maxHeight: '75vh',
                    overflowY: 'auto',
                },
            }}
        >
            {!canPrint && printBlockedReason && (
                <div className="mb-3 no-print">
                    <Alert type="warning" showIcon title={printBlockedReason} />
                </div>
            )}
            <div
                data-academic-print-root=""
                style={{
                    transform: `scale(${zoomScale})`,
                    transformOrigin: 'top center',
                    transition: 'transform 0.15s ease-out',
                }}
            >
                {children}
            </div>
        </Modal>
    );
}

