import React, { useEffect, useRef, useState } from 'react';
import { Button } from 'antd';
import { CompressOutlined, ZoomInOutlined, ZoomOutOutlined } from '@ant-design/icons';

const A4_PX_WIDTH = 794; // ~210mm ở 96dpi
const A4_PX_HEIGHT = 1123; // ~297mm ở 96dpi

/**
 * ResponsiveA4Preview
 * Tự động co tỷ lệ tờ A4 (210mm) vừa khít chiều rộng khung chứa trên điện thoại/tablet
 * mà không bị cắt chữ hay tràn ngang viewport.
 */
export default function ResponsiveA4Preview({
    children,
    maxScale = 1,
    minHeight = '52vh',
    maxHeight = '76vh',
    showControls = true,
    className = '',
}) {
    const containerRef = useRef(null);
    const sheetHostRef = useRef(null);
    const [fitScale, setFitScale] = useState(maxScale);
    const [manualMultiplier, setManualMultiplier] = useState(1);
    const [sheetHeight, setSheetHeight] = useState(A4_PX_HEIGHT);

    useEffect(() => {
        const el = containerRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return undefined;

        const updateFitScale = () => {
            const available = Math.max(240, el.clientWidth - 20);
            const nextFit = Math.min(maxScale, Math.max(0.32, Number((available / A4_PX_WIDTH).toFixed(3))));
            setFitScale(nextFit);
        };

        updateFitScale();
        const observer = new ResizeObserver(updateFitScale);
        observer.observe(el);
        return () => observer.disconnect();
    }, [maxScale]);

    useEffect(() => {
        const host = sheetHostRef.current;
        if (!host || typeof ResizeObserver === 'undefined') return undefined;

        const updateHeight = () => {
            const sheet = host.firstElementChild;
            const h = sheet ? sheet.scrollHeight : host.scrollHeight;
            if (h > 0) setSheetHeight(h);
        };

        updateHeight();
        const observer = new ResizeObserver(updateHeight);
        observer.observe(host);
        return () => observer.disconnect();
    }, [children]);

    const effectiveScale = Math.min(1.3, Math.max(0.32, Number((fitScale * manualMultiplier).toFixed(3))));
    const scaledWidth = Math.round(A4_PX_WIDTH * effectiveScale);
    const scaledHeight = Math.round(sheetHeight * effectiveScale);

    return (
        <div className={`flex flex-col rounded-xl border border-slate-200 bg-slate-200/80 overflow-hidden ${className}`}>
            {showControls && (
                <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-white/90 border-b border-slate-200 text-xs">
                    <span className="font-medium text-slate-600 tabular-nums">
                        Tỷ lệ A4: {Math.round(effectiveScale * 100)}%
                    </span>
                    <div className="flex items-center gap-1.5">
                        <Button
                            size="small"
                            icon={<ZoomOutOutlined />}
                            aria-label="Thu nhỏ bản A4"
                            onClick={() => setManualMultiplier((prev) => Math.max(0.7, Number((prev - 0.15).toFixed(2))))}
                        />
                        <Button
                            size="small"
                            icon={<CompressOutlined />}
                            aria-label="Vừa khung màn hình"
                            onClick={() => setManualMultiplier(1)}
                        >
                            Vừa khung
                        </Button>
                        <Button
                            size="small"
                            icon={<ZoomInOutlined />}
                            aria-label="Phóng to bản A4"
                            onClick={() => setManualMultiplier((prev) => Math.min(1.6, Number((prev + 0.15).toFixed(2))))}
                        />
                    </div>
                </div>
            )}

            <div
                ref={containerRef}
                className="flex-1 overflow-auto p-2.5 sm:p-3"
                style={{ minHeight, maxHeight }}
            >
                <div
                    className="mx-auto relative"
                    style={{
                        width: `${scaledWidth}px`,
                        height: `${scaledHeight}px`,
                    }}
                >
                    <div
                        ref={sheetHostRef}
                        style={{
                            width: `${A4_PX_WIDTH}px`,
                            transform: `scale(${effectiveScale})`,
                            transformOrigin: 'top left',
                        }}
                    >
                        {children}
                    </div>
                </div>
            </div>
        </div>
    );
}

