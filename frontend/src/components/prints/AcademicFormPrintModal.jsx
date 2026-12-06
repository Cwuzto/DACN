import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Modal, Button, Space, Tag, Tooltip, Alert } from 'antd';
import {
    PrinterOutlined,
    CloseOutlined,
    ZoomInOutlined,
    ZoomOutOutlined,
    UndoOutlined,
} from '@ant-design/icons';
import useMobileViewport from '../../hooks/useMobileViewport';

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
    const { isMobile } = useMobileViewport();
    const previewWrapRef = useRef(null);
    const [fitScale, setFitScale] = useState(1);
    const [zoomScale, setZoomScale] = useState(1);

    useEffect(() => {
        if (!open) return undefined;
        const el = previewWrapRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return undefined;

        const updateFit = () => {
            const avail = Math.max(240, el.clientWidth - 24);
            const ratio = Math.min(1, Math.max(0.32, Number((avail / 794).toFixed(3))));
            setFitScale(ratio);
        };

        updateFit();
        const observer = new ResizeObserver(updateFit);
        observer.observe(el);
        return () => observer.disconnect();
    }, [open]);

    const effectiveScale = Number((fitScale * zoomScale).toFixed(3));

    const handleZoomIn = () => setZoomScale((prev) => Math.min(prev + 0.15, 1.6));
    const handleZoomOut = () => setZoomScale((prev) => Math.max(prev - 0.15, 0.7));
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
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pr-8 no-print">
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                        <Tag color="cyan" className="font-semibold px-2 py-0.5 text-xs m-0 shrink-0">
                            {DOCUMENT_BADGE_LABELS[documentCode] || documentCode}
                        </Tag>
                        <span className="font-semibold text-slate-800 text-sm sm:text-base truncate">
                            {title}
                        </span>
                    </div>
                    {/* Zoom toolbar */}
                    <Space size="small" className="shrink-0">
                        <Tooltip title="Thu nhỏ">
                            <Button
                                size="small"
                                icon={<ZoomOutOutlined />}
                                aria-label="Thu nhỏ"
                                onClick={handleZoomOut}
                                disabled={zoomScale <= 0.7}
                            >
                                {!isMobile && 'Thu nhỏ'}
                            </Button>
                        </Tooltip>
                        <Tooltip title="Vừa khung màn hình">
                            <Button size="small" icon={<UndoOutlined />} onClick={handleZoomReset}>
                                {Math.round(effectiveScale * 100)}%
                            </Button>
                        </Tooltip>
                        <Tooltip title="Phóng to">
                            <Button
                                size="small"
                                icon={<ZoomInOutlined />}
                                aria-label="Phóng to"
                                onClick={handleZoomIn}
                                disabled={zoomScale >= 1.6}
                            >
                                {!isMobile && 'Phóng to'}
                            </Button>
                        </Tooltip>
                    </Space>
                </div>
            }
            footer={
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 no-print">
                    <span className="text-xs text-slate-500 italic hidden sm:inline">
                        Mẹo: Trong hộp thoại in, chọn "Lưu dưới dạng PDF" (Save as PDF) để xuất tệp lưu trữ.
                    </span>
                    <Space wrap className="justify-end w-full sm:w-auto">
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
                    padding: isMobile ? '12px 8px' : '24px 16px',
                    maxHeight: '75dvh',
                    overflowY: 'auto',
                    overflowX: 'auto',
                },
            }}
        >
            {!canPrint && printBlockedReason && (
                <div className="mb-3 no-print">
                    <Alert type="warning" showIcon title={printBlockedReason} />
                </div>
            )}
            <div ref={previewWrapRef} className="w-full overflow-x-auto">
                <div
                    data-academic-print-root=""
                    style={{
                        width: effectiveScale < 1 ? `${Math.round(794 * effectiveScale)}px` : '100%',
                        margin: '0 auto',
                    }}
                >
                    <div
                        style={{
                            width: effectiveScale < 1 ? '794px' : '100%',
                            transform: `scale(${effectiveScale})`,
                            transformOrigin: 'top left',
                            transition: 'transform 0.15s ease-out',
                        }}
                    >
                        {children}
                    </div>
                </div>
            </div>
        </Modal>
    );
}

