import React, { useState } from 'react';
import { Button, Card, Empty, Tag } from 'antd';
import {
    ArrowRightOutlined,
    BellOutlined,
    BulbOutlined,
    CheckOutlined,
    ClockCircleOutlined,
    ExclamationCircleOutlined,
    FileProtectOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';

const PRIORITY_CONFIG = {
    URGENT: {
        label: 'Quá hạn',
        color: 'error',
        cardClass: 'border-red-300 bg-red-50/40',
    },
    OVERDUE: {
        label: 'Quá hạn',
        color: 'error',
        cardClass: 'border-red-300 bg-red-50/40',
    },
    HIGH: {
        label: 'Ưu tiên cao',
        color: 'warning',
        cardClass: 'border-amber-300 bg-amber-50/30',
    },
    DUE_SOON: {
        label: 'Sắp đến hạn',
        color: 'warning',
        cardClass: 'border-amber-300 bg-amber-50/30',
    },
    NORMAL: {
        label: 'Cần xử lý',
        color: 'processing',
        cardClass: 'border-slate-200 bg-white',
    },
    INFO: {
        label: 'Thông báo',
        color: 'default',
        cardClass: 'border-slate-200 bg-slate-50/70',
    },
};

const SOURCE_LABELS = {
    MENTOR: { label: 'GVHD', color: 'teal', isNonMentor: false },
    GVHD: { label: 'GVHD', color: 'teal', isNonMentor: false },
    OUTLINE_COUNCIL: { label: 'HĐ Đề cương', color: 'geekblue', isNonMentor: false },
    DEFENSE_COUNCIL: { label: 'HĐ Bảo vệ', color: 'cyan', isNonMentor: false },
    INSTITUTE_DIRECTOR: { label: 'Giám đốc chương trình', color: 'gold', isNonMentor: true },
    GIAM_DOC_CHUONG_TRINH: { label: 'Giám đốc chương trình', color: 'gold', isNonMentor: true },
    DEAN: { label: 'Trưởng khoa', color: 'purple', isNonMentor: true },
    ADMIN: { label: 'Quản trị', color: 'geekblue', isNonMentor: true },
    DEPARTMENT_HEAD: { label: 'Phụ trách bộ môn', color: 'cyan', isNonMentor: true },
};

const ACTION_LABELS = {
    REVIEW_REGISTRATION: 'Xem xét đăng ký',
    REVIEW_STUDENT_PROPOSAL: 'Xem xét đề xuất',
    REVIEW_BM01: 'Duyệt đề cương',
    REVIEW_OUTLINE_COUNCIL: 'Thẩm định ngay',
    GRADE_DEFENSE_COUNCIL: 'Chấm điểm ngay',
    REVIEW_TITLE_ADJUSTMENT: 'Xử lý đổi tên',
    PROVIDE_FEEDBACK: 'Phản hồi bài nộp',
    REVIEW_BM02: 'Thẩm định Đơn đăng ký đề tài ĐATN',
    ISSUE_DECISION: 'Ban hành QĐ',
    PUBLISH_SCHEDULE: 'Công bố lịch HĐ',
    APPROVE_DEFENSE_RESULT: 'Phê duyệt kết quả',
};

/**
 * Hàng đợi chung cho việc GVHD và việc/thông báo Giám đốc chương trình đã kiểm tra quyền.
 */
export default function AttentionQueue({
    items = [],
    summary = null,
    syncKey = null,
    onNavigate,
    maxVisible = 8,
}) {
    const versionKey = syncKey ?? items;
    const [motionState, setMotionState] = useState(() => ({
        prevVersion: null,
        signatureMap: new Map(),
        animatedIds: new Set(),
    }));

    if (versionKey !== motionState.prevVersion) {
        const nextAnimated = new Set();
        const nextMap = new Map();

        for (const item of items) {
            nextMap.set(item.id, item.priority);
            const prevSig = motionState.signatureMap.get(item.id);
            const isNewUrgent = prevSig === undefined && ['OVERDUE', 'DUE_SOON', 'URGENT', 'HIGH'].includes(item.priority);
            const escalatedToOverdue = prevSig !== undefined && !['OVERDUE', 'URGENT'].includes(prevSig) && ['OVERDUE', 'URGENT'].includes(item.priority);
            if (isNewUrgent || escalatedToOverdue) {
                nextAnimated.add(item.id);
            }
        }

        setMotionState({
            prevVersion: versionKey,
            signatureMap: nextMap,
            animatedIds: nextAnimated,
        });
    }

    const animatedIds = motionState.animatedIds;

    const visibleItems = items.slice(0, maxVisible);
    const pendingRegistrationsCount = summary?.pendingRegistrationsCount
        ?? items.filter((item) => item.kind === 'REGISTRATION_PENDING').length;
    const pendingStudentProposalsCount = summary?.pendingStudentProposalsCount
        ?? items.filter((item) => item.kind === 'STUDENT_TOPIC_PROPOSAL_PENDING').length;

    return (
        <Card
            className="rounded-xl border border-slate-200 shadow-sm h-full"
            styles={{ body: { padding: '16px 18px' } }}
        >
            <div className="flex items-center justify-between gap-2 mb-3">
                <div className="min-w-0">
                    <h2 className="text-base font-bold text-slate-900 m-0">
                        Cần chú ý và xử lý
                    </h2>
                    <p className="text-xs text-slate-500 m-0 mt-0.5">
                        Sắp xếp theo mức ưu tiên và hạn xử lý thực tế
                    </p>
                </div>
                <Tag color="blue" className="m-0 font-semibold shrink-0">
                    {items.length} mục
                </Tag>
            </div>

            {/* Thống kê nhanh: Nguyện vọng đề tài cần duyệt & Đề tài SV đề xuất cần xem xét */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-3.5">
                <button
                    type="button"
                    onClick={() => onNavigate?.('/lecturer/approvals?tab=proposals')}
                    className={`group text-left rounded-xl border p-3 transition-all cursor-pointer flex items-center justify-between gap-2.5 ${
                        pendingRegistrationsCount > 0
                            ? 'border-sky-200 bg-gradient-to-br from-sky-50/90 to-white hover:border-sky-400 hover:shadow-xs'
                            : 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
                    }`}
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 text-base ${
                            pendingRegistrationsCount > 0
                                ? 'bg-sky-600 text-white shadow-xs'
                                : 'bg-slate-200/80 text-slate-500'
                        }`}>
                            <FileProtectOutlined />
                        </div>
                        <div className="min-w-0">
                            <div className="text-[11px] font-semibold text-slate-600 leading-tight">
                                Nguyện vọng đề tài cần duyệt
                            </div>
                            <div className={`text-lg font-extrabold font-mono leading-tight mt-0.5 tabular-nums ${
                                pendingRegistrationsCount > 0 ? 'text-sky-700' : 'text-slate-500'
                            }`}>
                                {pendingRegistrationsCount}
                            </div>
                        </div>
                    </div>
                    <ArrowRightOutlined className="text-xs text-slate-400 group-hover:text-sky-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                </button>

                <button
                    type="button"
                    onClick={() => onNavigate?.('/lecturer/approvals?tab=proposals')}
                    className={`group text-left rounded-xl border p-3 transition-all cursor-pointer flex items-center justify-between gap-2.5 ${
                        pendingStudentProposalsCount > 0
                            ? 'border-amber-200 bg-gradient-to-br from-amber-50/90 to-white hover:border-amber-400 hover:shadow-xs'
                            : 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
                    }`}
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 text-base ${
                            pendingStudentProposalsCount > 0
                                ? 'bg-amber-500 text-white shadow-xs'
                                : 'bg-slate-200/80 text-slate-500'
                        }`}>
                            <BulbOutlined />
                        </div>
                        <div className="min-w-0">
                            <div className="text-[11px] font-semibold text-slate-600 leading-tight">
                                Đề tài SV đề xuất cần xem xét
                            </div>
                            <div className={`text-lg font-extrabold font-mono leading-tight mt-0.5 tabular-nums ${
                                pendingStudentProposalsCount > 0 ? 'text-amber-700' : 'text-slate-500'
                            }`}>
                                {pendingStudentProposalsCount}
                            </div>
                        </div>
                    </div>
                    <ArrowRightOutlined className="text-xs text-slate-400 group-hover:text-amber-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                </button>
            </div>

            {visibleItems.length === 0 ? (
                <div className="py-8">
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description="Không có việc cần xử lý"
                    />
                </div>
            ) : (
                <ul className="space-y-2.5 m-0 p-0 list-none">
                    {visibleItems.map((item) => {
                        const prio = PRIORITY_CONFIG[item.priority] || PRIORITY_CONFIG.NORMAL;
                        const src = SOURCE_LABELS[item.source] || (item.source && item.source !== 'MENTOR'
                            ? { label: item.source, color: 'gold', isNonMentor: true }
                            : SOURCE_LABELS.MENTOR);
                        const isAnimated = animatedIds.has(item.id);
                        const canMutate = Boolean(item.isActionable && item.allowedAction && item.priority !== 'INFO');
                        const actionLabel = canMutate
                            ? (ACTION_LABELS[item.allowedAction] || 'Xử lý ngay')
                            : 'Xem chi tiết';

                        return (
                            <li
                                key={item.id}
                                data-priority={item.priority}
                                data-source={item.source || 'MENTOR'}
                                className={`lecturer-attention-item rounded-lg border p-3 transition-colors ${prio.cardClass} ${
                                    isAnimated ? 'lecturer-attention-enter' : ''
                                }`}
                            >
                                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                            <Tag color={src.color} className="m-0 text-xs font-semibold">
                                                {src.label}
                                            </Tag>
                                            {src.isNonMentor && (
                                                <Tag color="default" className="m-0 text-xs">
                                                    Nhiệm vụ chức vụ
                                                </Tag>
                                            )}
                                            <Tag
                                                color={prio.color}
                                                icon={
                                                    item.priority === 'OVERDUE' || item.priority === 'URGENT'
                                                        ? <ExclamationCircleOutlined />
                                                        : item.priority === 'INFO'
                                                            ? <BellOutlined />
                                                            : <ClockCircleOutlined />
                                                }
                                                className="m-0 text-xs font-semibold"
                                            >
                                                {prio.label}
                                            </Tag>
                                            {item.dueAt && (
                                                <span className="text-xs text-slate-500">
                                                    Hạn: {dayjs(item.dueAt).format('DD/MM/YYYY HH:mm')}
                                                </span>
                                            )}
                                        </div>

                                        <h3 className="text-sm font-semibold text-slate-900 m-0 break-words">
                                            {item.title}
                                        </h3>
                                        {item.description && (
                                            <p className="text-xs text-slate-600 m-0 mt-1 break-words">
                                                {item.description}
                                            </p>
                                        )}
                                    </div>

                                    {item.target && (
                                        <div className="shrink-0 w-full sm:w-auto">
                                            <Button
                                                size="small"
                                                type={canMutate ? 'primary' : 'default'}
                                                icon={canMutate ? <CheckOutlined /> : <ArrowRightOutlined />}
                                                onClick={() => onNavigate?.(item.target, item)}
                                                className="w-full sm:w-auto min-h-[40px] sm:min-h-0"
                                            >
                                                {actionLabel}
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}
        </Card>
    );
}
