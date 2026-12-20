import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Skeleton } from 'antd';
import {
    ArrowRightOutlined,
    CheckCircleOutlined,
    CheckOutlined,
    CheckSquareOutlined,
    RobotOutlined,
} from '@ant-design/icons';

const getStorageKey = (semesterId) => `dacn_admin_checklist_v1_${semesterId || 'default'}`;

const readStoredState = (storageKey) => {
    try {
        const raw = window.localStorage.getItem(storageKey);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
};

const writeStoredState = (storageKey, value) => {
    try {
        window.localStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
        // Ignore storage quota or private mode errors
    }
};

function AdminSemesterChecklist({
    semesterId,
    semesterName = '',
    items = [],
    loading = false,
    onNavigate,
}) {
    const storageKey = useMemo(() => getStorageKey(semesterId), [semesterId]);
    const [manualOverrides, setManualOverrides] = useState(() => readStoredState(storageKey));

    useEffect(() => {
        setManualOverrides(readStoredState(storageKey));
    }, [storageKey]);

    const handleToggle = useCallback(
        (itemKey, currentDone) => {
            if (!itemKey) return;
            setManualOverrides((prev) => {
                const next = {
                    ...prev,
                    [itemKey]: !currentDone,
                };
                writeStoredState(storageKey, next);
                return next;
            });
        },
        [storageKey]
    );

    const { pendingItems, completedItems, totalCount, doneCount, progressPercent } = useMemo(() => {
        const safeItems = Array.isArray(items) ? items : [];
        const pending = [];
        const completed = [];

        safeItems.forEach((item, index) => {
            if (!item) return;
            const itemKey = item.key || item.id || `item-${index}`;
            const hasOverride = Object.prototype.hasOwnProperty.call(manualOverrides, itemKey);
            const isDone = hasOverride ? Boolean(manualOverrides[itemKey]) : Boolean(item.autoCompleted);

            const normalized = {
                ...item,
                _itemKey: itemKey,
                _isDone: isDone,
            };

            if (isDone) {
                completed.push(normalized);
            } else {
                pending.push(normalized);
            }
        });

        const total = pending.length + completed.length;
        const done = completed.length;
        const percent = total > 0 ? Math.round((done / total) * 100) : 0;

        return {
            pendingItems: pending,
            completedItems: completed,
            totalCount: total,
            doneCount: done,
            progressPercent: percent,
        };
    }, [items, manualOverrides]);

    const renderItemRow = (item) => {
        const isDone = item._isDone;
        const itemKey = item._itemKey;
        const subtitle = item.description || item.metric;

        return (
            <div
                key={itemKey}
                className={`group flex items-start gap-3 rounded-xl border p-3 transition-all duration-200 motion-reduce:transition-none ${
                    isDone
                        ? 'border-slate-200/70 bg-slate-50/70'
                        : 'border-slate-200/90 bg-white hover:border-[#0D9488]/40 hover:bg-[#F0FDFA]/50'
                }`}
            >
                <button
                    type="button"
                    role="checkbox"
                    aria-checked={isDone}
                    aria-label={`${isDone ? 'Bỏ đánh dấu' : 'Đánh dấu hoàn thành'} ${item.title || 'công việc'}`}
                    onClick={() => handleToggle(itemKey, isDone)}
                    className={`mt-0.5 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-md border transition-colors duration-200 motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] focus-visible:ring-offset-1 ${
                        isDone
                            ? 'border-[#0D9488] bg-[#0D9488] text-white hover:bg-[#0F766E]'
                            : 'border-slate-300 bg-white text-transparent hover:border-[#0D9488]'
                    }`}
                >
                    <CheckOutlined className="text-[11px]" aria-hidden="true" />
                </button>

                <div
                    role={item.target ? 'button' : undefined}
                    tabIndex={item.target ? 0 : undefined}
                    onClick={() => {
                        if (item.target) {
                            onNavigate?.(item.target);
                        }
                    }}
                    onKeyDown={(e) => {
                        if (item.target && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            onNavigate?.(item.target);
                        }
                    }}
                    className={`min-w-0 flex-1 space-y-1 ${item.target ? 'cursor-pointer' : ''}`}
                >
                    <div className="flex flex-wrap items-center gap-1.5">
                        {item.stageLabel && (
                            <span
                                className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                                    isDone
                                        ? 'bg-slate-200/70 text-slate-500'
                                        : 'bg-[#F0FDFA] text-[#0F766E] border border-[#0D9488]/20'
                                }`}
                            >
                                {item.stageLabel}
                            </span>
                        )}
                        {item.autoCompleted && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309] border border-[#D97706]/25">
                                <RobotOutlined className="text-[10px]" aria-hidden="true" />
                                Tự động
                            </span>
                        )}
                    </div>

                    <p
                        className={`text-xs font-semibold leading-snug ${
                            isDone ? 'line-through text-slate-400' : 'text-slate-900'
                        }`}
                    >
                        {item.title}
                    </p>

                    {subtitle && (
                        <p
                            className={`text-[11px] leading-relaxed ${
                                isDone ? 'line-through text-slate-400' : 'text-slate-600'
                            }`}
                        >
                            {subtitle}
                        </p>
                    )}

                    {item.description && item.metric && (
                        <p
                            className={`text-[11px] font-mono font-medium ${
                                isDone ? 'text-slate-400' : 'text-[#0F766E]'
                            }`}
                        >
                            {item.metric}
                        </p>
                    )}
                </div>

                {item.target && (
                    <Button
                        type="text"
                        size="small"
                        icon={<ArrowRightOutlined aria-hidden="true" />}
                        onClick={() => onNavigate?.(item.target)}
                        aria-label={`Đi tới ${item.title || 'chức năng'}`}
                        className="shrink-0 cursor-pointer text-slate-500 hover:!bg-[#F0FDFA] hover:!text-[#0F766E] transition-colors duration-200 motion-reduce:transition-none"
                    />
                )}
            </div>
        );
    };

    return (
        <section
            aria-labelledby="admin-semester-checklist-heading"
            className="flex flex-col h-full rounded-2xl border border-slate-200 bg-white shadow-sm"
        >
            {/* Header */}
            <div className="border-b border-slate-100 p-5 pb-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                            <CheckSquareOutlined className="text-[#0D9488] text-sm" aria-hidden="true" />
                            <h2
                                id="admin-semester-checklist-heading"
                                className="text-xs font-bold font-display uppercase tracking-wider text-slate-900"
                            >
                                Checklist điều hành đợt
                            </h2>
                        </div>
                        {semesterName && (
                            <p className="truncate text-xs font-medium text-slate-600">
                                {semesterName}
                            </p>
                        )}
                    </div>

                    <span className="inline-flex shrink-0 items-center rounded-full border border-[#0D9488]/25 bg-[#F0FDFA] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#0F766E] tabular-nums">
                        {doneCount}/{totalCount} xong
                    </span>
                </div>

                {/* Progress bar */}
                <div
                    className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100"
                    role="progressbar"
                    aria-valuenow={progressPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Tiến độ checklist điều hành đợt"
                >
                    <div
                        className="h-full rounded-full bg-[#0D9488] transition-all duration-200 motion-reduce:transition-none"
                        style={{ width: `${progressPercent}%` }}
                    />
                </div>
            </div>

            {/* Body */}
            <div className="p-4 pt-3 flex-1 flex flex-col min-h-0">
                {loading ? (
                    <div className="space-y-3 py-1">
                        <Skeleton active paragraph={{ rows: 1 }} title={{ width: '70%' }} />
                        <Skeleton active paragraph={{ rows: 1 }} title={{ width: '85%' }} />
                        <Skeleton active paragraph={{ rows: 1 }} title={{ width: '60%' }} />
                    </div>
                ) : totalCount === 0 ? (
                    <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-8 text-center">
                        <CheckCircleOutlined className="mb-2 text-2xl text-[#0D9488]" aria-hidden="true" />
                        <p className="text-xs font-semibold text-slate-700">
                            Chưa có đầu việc checklist cho đợt này
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500">
                            Các mốc điều hành theo đợt sẽ tự động hiển thị khi có dữ liệu.
                        </p>
                    </div>
                ) : (
                    <div className="flex-1 overflow-y-auto max-h-[420px] pr-1 space-y-2">
                        {pendingItems.length > 0 && (
                            <div className="space-y-2">
                                <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                                    Cần thực hiện ({pendingItems.length})
                                </div>
                                {pendingItems.map(renderItemRow)}
                            </div>
                        )}

                        {completedItems.length > 0 && (
                            <div className={`space-y-2 ${pendingItems.length > 0 ? 'pt-2' : ''}`}>
                                <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                    Đã hoàn thành ({completedItems.length})
                                </div>
                                {completedItems.map(renderItemRow)}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </section>
    );
}

export default AdminSemesterChecklist;
