import React, { useMemo, useState } from 'react';
import {
    Button,
    Card,
    Empty,
    Input,
    Progress,
    Segmented,
    Tag,
    Tooltip,
} from 'antd';
import {
    AppstoreOutlined,
    BarsOutlined,
    BookOutlined,
    CheckCircleFilled,
    ClockCircleOutlined,
    EditOutlined,
    ExclamationCircleOutlined,
    FileProtectOutlined,
    RightOutlined,
    SearchOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { getStatusTagConfig } from '../common/statusMap';
import { getStudentMissingRequirements } from '../../utils/studentMissingRequirements';
import ResponsiveTable from '../common/ResponsiveTable';

const getSupervisedMissingInfo = (student) =>
    getStudentMissingRequirements({
        ...student,
        mentorId: student?.mentorId ?? student?.topic?.mentorId ?? true,
    });

const ACADEMIC_STEPS = [
    { step: 1, label: 'Đề cương đề tài ĐATN' },
    { step: 2, label: 'Đơn đăng ký đề tài ĐATN' },
    { step: 3, label: 'Phiếu theo dõi tiến độ' },
    { step: 4, label: 'Phiếu nhận xét' },
    { step: 5, label: 'Bảo vệ đồ án' },
];

const getAcademicStep = (status) => {
    switch (status) {
        case 'ASSIGNED':
        case 'BM01_SUBMITTED':
        case 'BM01_REVISION_SUBMITTED':
        case 'BM01_NEEDS_REVISION':
        case 'BM01_REJECTED':
            return 1;
        case 'BM01_APPROVED':
        case 'BM02_PENDING':
        case 'BM02_APPROVED':
            return 2;
        case 'IN_PROGRESS':
        case 'IN_PROGRESS_BM03':
        case 'STOP_REVIEW_PENDING':
        case 'TERMINATED':
            return 3;
        case 'BM04_PENDING':
        case 'BM04_SUBMITTED':
        case 'BM04_REVISION':
        case 'READY_FOR_DEFENSE':
        case 'DEFENSE_READY':
        case 'DEFENSE_ELIGIBLE':
            return 4;
        case 'DEFENSE_PASSED':
        case 'DEFENDED':
        case 'COMPLETED':
            return 5;
        default:
            return 2;
    }
};

const AVATAR_GRADIENTS = [
    'from-teal-600 to-emerald-600',
    'from-blue-600 to-cyan-600',
    'from-indigo-600 to-violet-600',
    'from-amber-600 to-orange-600',
    'from-rose-600 to-pink-600',
];

const getStudentInitials = (name) => {
    if (!name) return 'SV';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const getStudentDecisionBadge = (student) => {
    const decisionNumber = student?.topicDecision?.decisionNumber || student?.decisionNumber || null;
    if (!decisionNumber) return null;
    const publishedAt = student?.topicDecision?.decisionPublishedAt || student?.decisionPublishedAt || null;
    const decisionDate = student?.topicDecision?.decisionDate || student?.decisionDate || null;
    const tooltipParts = [`Quyết định giao đề tài số ${decisionNumber}`];
    if (publishedAt) {
        tooltipParts.push(`Công bố: ${dayjs(publishedAt).format('DD/MM/YYYY HH:mm')}`);
    } else if (decisionDate) {
        tooltipParts.push(`Ngày ký: ${dayjs(decisionDate).format('DD/MM/YYYY')}`);
    }
    return {
        decisionNumber,
        tooltip: tooltipParts.join(' · '),
    };
};

/**
 * Danh sách sinh viên do giảng viên hiện tại hướng dẫn trong học kỳ đang xem.
 * Thiết kế theo phong cách Bento-Box Grid kết hợp Minimalism & Swiss Style,
 * bổ sung họa tiết màu, thanh tiến trình học vụ trực quan và hiệu ứng chuyển động UX.
 */
export default function SupervisedStudentList({
    students = [],
    onOpenGuidance,
    onOpenTitleAdjustment,
    bm02aByRegistrationId,
}) {
    const [searchKeyword, setSearchKeyword] = useState('');
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [viewMode, setViewMode] = useState('grid');

    const filteredStudents = useMemo(() => {
        let list = students;
        if (searchKeyword.trim()) {
            const kw = searchKeyword.trim().toLowerCase();
            list = list.filter((s) =>
                (s.studentName && s.studentName.toLowerCase().includes(kw)) ||
                (s.studentCode && s.studentCode.toLowerCase().includes(kw)) ||
                (s.topicTitle && s.topicTitle.toLowerCase().includes(kw))
            );
        }
        if (statusFilter !== 'ALL') {
            list = list.filter((s) => {
                if (statusFilter === 'MISSING') {
                    return getSupervisedMissingInfo(s).missingItems.length > 0;
                }
                const step = getAcademicStep(s.status);
                if (statusFilter === 'OUTLINE') return step === 1;
                if (statusFilter === 'PROGRESS') return step === 2 || step === 3;
                if (statusFilter === 'EVALUATION') return step === 4;
                if (statusFilter === 'COMPLETED') return step === 5;
                return true;
            });
        }
        return list;
    }, [students, searchKeyword, statusFilter]);

    // Table columns definition for Table View
    const tableColumns = useMemo(() => [
        {
            title: 'Sinh viên & MSSV',
            key: 'student',
            render: (_, student, index) => {
                const gradClass = AVATAR_GRADIENTS[index % AVATAR_GRADIENTS.length];
                return (
                    <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl bg-gradient-to-br ${gradClass} text-white flex items-center justify-center font-bold text-xs shadow-xs shrink-0`}>
                            {getStudentInitials(student.studentName)}
                        </div>
                        <div className="min-w-0">
                            <div className="font-semibold text-slate-900 text-sm group-hover:text-teal-700 transition-colors">
                                {student.studentName}
                            </div>
                            <div className="text-xs font-mono tabular-nums text-slate-500">
                                {student.studentCode}
                            </div>
                        </div>
                    </div>
                );
            },
        },
        {
            title: 'Tên đề tài',
            dataIndex: 'topicTitle',
            key: 'topicTitle',
            render: (title) => (
                <div className="text-xs text-slate-800 font-medium max-w-md line-clamp-2" title={title}>
                    <BookOutlined className="text-teal-600 mr-1.5" />
                    {title || 'Chưa cập nhật đề tài'}
                </div>
            ),
        },
        {
            title: 'Trạng thái học vụ',
            key: 'status',
            render: (_, student) => {
                const statusCfg = getStatusTagConfig(student.status);
                const step = getAcademicStep(student.status);
                const missingInfo = getSupervisedMissingInfo(student);
                const decisionBadge = getStudentDecisionBadge(student);
                const bm02aRequestId =
                    student.bm02aRequestId ??
                    (bm02aByRegistrationId instanceof Map
                        ? bm02aByRegistrationId.get(student.registrationId)
                        : bm02aByRegistrationId?.[student.registrationId]) ??
                    null;
                return (
                    <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <Tag color={statusCfg.color} className="m-0 font-medium text-xs">
                                {statusCfg.label}
                            </Tag>
                            {decisionBadge && (
                                <Tooltip title={decisionBadge.tooltip}>
                                    <Tag
                                        color="success"
                                        icon={<FileProtectOutlined />}
                                        className="m-0 font-mono text-[11px] font-medium"
                                    >
                                        {decisionBadge.decisionNumber}
                                    </Tag>
                                </Tooltip>
                            )}
                            {missingInfo.primaryMissing && (
                                <Tooltip title={missingInfo.primaryMissing.detail}>
                                    <Tag color="warning" className="m-0 text-[11px] font-medium">
                                        Thiếu: {missingInfo.primaryMissing.label}
                                    </Tag>
                                </Tooltip>
                            )}
                            {bm02aRequestId && (
                                <Tooltip title="Sinh viên có Phiếu đề nghị điều chỉnh tên đề tài ĐATN đang chờ duyệt">
                                    <Tag
                                        color="warning"
                                        className="m-0 text-[11px] font-medium border-amber-300 text-amber-800 bg-amber-50 cursor-pointer"
                                        onClick={(e) => {
                                            if (onOpenTitleAdjustment) {
                                                e.stopPropagation();
                                                onOpenTitleAdjustment({
                                                    ...student,
                                                    bm02aRequestId,
                                                });
                                            }
                                        }}
                                    >
                                        <EditOutlined className="mr-1 text-amber-600" />
                                        Phiếu đề nghị điều chỉnh tên đề tài ĐATN
                                    </Tag>
                                </Tooltip>
                            )}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                            Chặng {step}/5: <span className="font-sans">{ACADEMIC_STEPS[step - 1]?.label}</span>
                        </div>
                    </div>
                );
            },
        },
        {
            title: 'Mốc kế tiếp',
            key: 'milestone',
            render: (_, student) => (
                <div className="text-xs text-slate-600">
                    {student.nextMilestone && student.status !== 'COMPLETED' ? (
                        <div className="flex items-center gap-1.5">
                            <ClockCircleOutlined className="text-amber-500" />
                            <span>{student.nextMilestone}</span>
                            {student.nextMilestoneAt && (
                                <span className="text-slate-400 font-mono tabular-nums text-[11px]">
                                    ({dayjs(student.nextMilestoneAt).format('DD/MM')})
                                </span>
                            )}
                        </div>
                    ) : (
                        <span className="text-slate-400 italic">
                            {student.status === 'COMPLETED' ? 'Đã hoàn thành' : 'Đúng tiến độ'}
                        </span>
                    )}
                </div>
            ),
        },
        {
            title: '',
            key: 'navigate',
            width: 36,
            align: 'right',
            render: () => (
                <RightOutlined
                    className="text-slate-400 text-xs transition-transform group-hover:translate-x-0.5 group-hover:text-teal-600"
                    aria-hidden="true"
                />
            ),
        },
    ], [bm02aByRegistrationId, onOpenTitleAdjustment]);

    return (
        <Card
            className="rounded-2xl border border-slate-200/90 shadow-xs hover:shadow-md transition-shadow bg-white overflow-hidden"
            styles={{ body: { padding: '16px 18px' } }}
        >
            {/* Control Bar: Header title, count badge, search, filter tabs & view switch */}
            <div className="flex flex-col gap-4 pb-4 border-b border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                        <div className="w-2.5 h-6 bg-gradient-to-b from-teal-500 to-emerald-600 rounded-full" />
                        <div>
                            <div className="flex items-center gap-2">
                                <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 m-0 tracking-tight">
                                    Sinh viên đang hướng dẫn
                                </h2>
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-mono tabular-nums font-semibold bg-teal-50 text-teal-700 border border-teal-200/80">
                                    {students.length} sinh viên
                                </span>
                            </div>
                            <p className="text-xs text-slate-500 m-0 mt-0.5">
                                Danh sách sinh viên thực hiện đồ án tốt nghiệp thuộc sự quản lý chuyên môn của bạn
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <Segmented
                            value={viewMode}
                            onChange={setViewMode}
                            options={[
                                { value: 'grid', icon: <AppstoreOutlined />, label: 'Dạng thẻ' },
                                { value: 'table', icon: <BarsOutlined />, label: 'Dạng bảng' },
                            ]}
                            className="bg-slate-100 p-0.5"
                        />
                    </div>
                </div>

                {/* Filter & Search Bar */}
                {students.length > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                        <Segmented
                            value={statusFilter}
                            onChange={setStatusFilter}
                            options={[
                                { value: 'ALL', label: `Tất cả (${students.length})` },
                                { value: 'MISSING', label: 'Đang thiếu hồ sơ' },
                                { value: 'OUTLINE', label: 'Đề cương' },
                                { value: 'PROGRESS', label: 'Tiến độ' },
                                { value: 'EVALUATION', label: 'Đánh giá' },
                                { value: 'COMPLETED', label: 'Hoàn thành' },
                            ]}
                            className="bg-slate-100/80 p-0.5 text-xs font-medium overflow-x-auto max-w-full"
                        />

                        <div className="w-full sm:w-64">
                            <Input
                                aria-label="Tìm kiếm sinh viên, MSSV hoặc tên đề tài"
                                placeholder="Tìm sinh viên, MSSV, đề tài..."
                                prefix={<SearchOutlined className="text-slate-400 text-xs" />}
                                value={searchKeyword}
                                onChange={(e) => setSearchKeyword(e.target.value)}
                                allowClear
                                size="middle"
                                className="rounded-xl border-slate-200 text-xs hover:border-teal-500 focus:border-teal-500"
                            />
                        </div>
                    </div>
                )}
            </div>

            {/* Content area: Empty or List/Grid view */}
            {students.length === 0 ? (
                <div className="py-14 text-center">
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={(
                            <div className="space-y-1 mt-2">
                                <div className="font-medium text-slate-700 text-sm">Chưa có sinh viên trong đợt</div>
                                <div className="text-xs text-slate-400">
                                    Chưa có sinh viên nào được phân công hoặc phê duyệt đề tài trong đợt này.
                                </div>
                            </div>
                        )}
                    />
                </div>
            ) : filteredStudents.length === 0 ? (
                <div className="py-12 text-center">
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={(
                            <div className="space-y-2 mt-1">
                                <div className="text-sm font-medium text-slate-700">
                                    Không tìm thấy sinh viên phù hợp bộ lọc
                                </div>
                                <Button
                                    size="small"
                                    onClick={() => {
                                        setSearchKeyword('');
                                        setStatusFilter('ALL');
                                    }}
                                >
                                    Xóa bộ lọc
                                </Button>
                            </div>
                        )}
                    />
                </div>
            ) : viewMode === 'table' ? (
                <div className="pt-4">
                    <ResponsiveTable
                        columns={tableColumns}
                        dataSource={filteredStudents}
                        rowKey="registrationId"
                        pagination={false}
                        size="middle"
                        className="border border-slate-100 rounded-xl overflow-hidden"
                        onRow={(student) => ({
                            role: 'button',
                            tabIndex: 0,
                            className: 'group cursor-pointer transition-colors hover:bg-teal-50/40',
                            onClick: () => onOpenGuidance?.(student),
                            onKeyDown: (e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    onOpenGuidance?.(student);
                                }
                            },
                        })}
                        mobileCardRender={(student, { index }) => {
                            const statusCfg = getStatusTagConfig(student.status);
                            const step = getAcademicStep(student.status);
                            const missingInfo = getSupervisedMissingInfo(student);
                            const decisionBadge = getStudentDecisionBadge(student);
                            const bm02aRequestId =
                                student.bm02aRequestId ??
                                (bm02aByRegistrationId instanceof Map
                                    ? bm02aByRegistrationId.get(student.registrationId)
                                    : bm02aByRegistrationId?.[student.registrationId]) ??
                                null;
                            const gradClass = AVATAR_GRADIENTS[index % AVATAR_GRADIENTS.length];

                            return (
                                <div className="space-y-2.5">
                                    <div className="flex items-start justify-between gap-2.5">
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradClass} text-white flex items-center justify-center font-bold text-xs shadow-xs shrink-0`}>
                                                {getStudentInitials(student.studentName)}
                                            </div>
                                            <div className="min-w-0">
                                                <div className="font-bold text-slate-900 text-sm break-words">
                                                    {student.studentName}
                                                </div>
                                                <div className="text-xs font-mono tabular-nums text-slate-500">
                                                    {student.studentCode}
                                                </div>
                                            </div>
                                        </div>
                                        <Tag color={statusCfg.color} className="m-0 font-medium text-xs shrink-0">
                                            {statusCfg.label}
                                        </Tag>
                                    </div>

                                    <div className="text-xs text-slate-800 font-medium leading-relaxed break-words">
                                        <BookOutlined className="text-teal-600 mr-1.5" />
                                        {student.topicTitle || 'Chưa cập nhật đề tài'}
                                    </div>

                                    {(decisionBadge || missingInfo.primaryMissing || bm02aRequestId) && (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {decisionBadge && (
                                                <Tag
                                                    color="success"
                                                    icon={<FileProtectOutlined />}
                                                    className="m-0 font-mono text-[11px] font-medium"
                                                >
                                                    {decisionBadge.decisionNumber}
                                                </Tag>
                                            )}
                                            {missingInfo.primaryMissing && (
                                                <Tag color="warning" className="m-0 text-[11px] font-medium">
                                                    Thiếu: {missingInfo.primaryMissing.label}
                                                </Tag>
                                            )}
                                            {bm02aRequestId && (
                                                <Tag
                                                    color="warning"
                                                    className="m-0 text-[11px] font-medium border-amber-300 text-amber-800 bg-amber-50 cursor-pointer"
                                                    onClick={(e) => {
                                                        if (onOpenTitleAdjustment) {
                                                            e.stopPropagation();
                                                            onOpenTitleAdjustment({
                                                                ...student,
                                                                bm02aRequestId,
                                                            });
                                                        }
                                                    }}
                                                >
                                                    <EditOutlined className="mr-1 text-amber-600" />
                                                    Đổi tên đề tài
                                                </Tag>
                                            )}
                                        </div>
                                    )}

                                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                                        <span className="font-mono tabular-nums">
                                            Chặng {step}/5: <span className="font-sans font-medium text-slate-700">{ACADEMIC_STEPS[step - 1]?.label}</span>
                                        </span>
                                    </div>

                                    <Button
                                        type="primary"
                                        icon={<RightOutlined />}
                                        onClick={() => onOpenGuidance?.(student)}
                                        className="w-full min-h-[40px] bg-teal-600 hover:bg-teal-700 font-medium"
                                    >
                                        Xem quá trình
                                    </Button>
                                </div>
                            );
                        }}
                    />
                </div>
            ) : (
                /* Bento Grid Cards Layout */
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 pt-4">
                    {filteredStudents.map((student, idx) => {
                        const statusCfg = getStatusTagConfig(student.status);
                        const step = getAcademicStep(student.status);
                        const missingInfo = getSupervisedMissingInfo(student);
                        const decisionBadge = getStudentDecisionBadge(student);
                        const bm02aRequestId =
                            student.bm02aRequestId ??
                            (bm02aByRegistrationId instanceof Map
                                ? bm02aByRegistrationId.get(student.registrationId)
                                : bm02aByRegistrationId?.[student.registrationId]) ??
                            null;

                        const gradClass = AVATAR_GRADIENTS[idx % AVATAR_GRADIENTS.length];
                        const progressPercent = Math.min(100, Math.round((step / 5) * 100));

                        return (
                            <div
                                key={student.registrationId}
                                role="button"
                                tabIndex={0}
                                onClick={() => onOpenGuidance?.(student)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        onOpenGuidance?.(student);
                                    }
                                }}
                                aria-label={`Xem chi tiết quá trình của sinh viên ${student.studentName || ''}`}
                                className="group relative cursor-pointer bg-white rounded-2xl border border-slate-200/90 hover:border-teal-400 p-4 sm:p-5 shadow-xs hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/60 transition-all duration-200 flex flex-col justify-between overflow-hidden"
                            >
                                {/* Decorative ambient gradient corner */}
                                <div className="absolute -right-8 -top-8 w-28 h-28 bg-gradient-to-br from-teal-50 to-emerald-100/50 rounded-full blur-xl group-hover:scale-150 transition-transform duration-500 pointer-events-none" />

                                <div>
                                    {/* Student Info Header */}
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex items-center gap-3 min-w-0">
                                            {/* Initial Avatar */}
                                            <div className={`w-11 h-11 rounded-xl bg-gradient-to-br ${gradClass} text-white flex items-center justify-center font-bold text-sm shadow-sm ring-2 ring-white shrink-0 group-hover:scale-105 transition-transform duration-200`}>
                                                {getStudentInitials(student.studentName)}
                                            </div>

                                            <div className="min-w-0">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="font-display font-bold text-slate-900 text-sm sm:text-base group-hover:text-teal-700 transition-colors truncate">
                                                        {student.studentName}
                                                    </span>
                                                    {student.studentCode && (
                                                        <span className="text-xs font-mono tabular-nums font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200/60">
                                                            {student.studentCode}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-2 mt-1">
                                                    <Tag color={statusCfg.color} className="m-0 font-medium text-xs">
                                                        {statusCfg.label}
                                                    </Tag>
                                                    {decisionBadge && (
                                                        <Tooltip title={decisionBadge.tooltip}>
                                                            <Tag
                                                                color="success"
                                                                icon={<FileProtectOutlined />}
                                                                className="m-0 font-mono text-[11px] font-medium"
                                                            >
                                                                {decisionBadge.decisionNumber}
                                                            </Tag>
                                                        </Tooltip>
                                                    )}
                                                    {missingInfo.primaryMissing && (
                                                        <Tooltip title={missingInfo.primaryMissing.detail}>
                                                            <Tag color="warning" className="m-0 text-[11px] font-medium">
                                                                Thiếu: {missingInfo.primaryMissing.label}
                                                            </Tag>
                                                        </Tooltip>
                                                    )}
                                                    {bm02aRequestId && (
                                                        <Tooltip title="Sinh viên có Phiếu đề nghị điều chỉnh tên đề tài ĐATN đang chờ duyệt">
                                                            <Tag
                                                                color="warning"
                                                                className="m-0 text-[11px] font-medium border-amber-300 text-amber-800 bg-amber-50"
                                                                onClick={(e) => {
                                                                    if (onOpenTitleAdjustment) {
                                                                        e.stopPropagation();
                                                                        onOpenTitleAdjustment({
                                                                            ...student,
                                                                            bm02aRequestId,
                                                                        });
                                                                    }
                                                                }}
                                                            >
                                                                <ExclamationCircleOutlined className="mr-1 text-amber-600" />
                                                                Chờ duyệt Phiếu đề nghị điều chỉnh tên đề tài ĐATN
                                                            </Tag>
                                                        </Tooltip>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        <span
                                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200/80 bg-slate-50/80 text-slate-400 transition-all group-hover:border-teal-300 group-hover:bg-teal-50 group-hover:text-teal-700"
                                            aria-hidden="true"
                                        >
                                            <RightOutlined className="text-[11px] transition-transform group-hover:translate-x-0.5" />
                                        </span>
                                    </div>

                                    {/* Topic Card Motif */}
                                    <div className="mt-3.5 p-3 rounded-xl bg-slate-50/80 border border-slate-100 group-hover:bg-teal-50/30 group-hover:border-teal-100/80 transition-colors">
                                        <div className="flex items-start gap-2">
                                            <BookOutlined className="text-teal-600 mt-0.5 shrink-0 text-sm" />
                                            <p className="text-xs font-medium text-slate-800 m-0 leading-relaxed line-clamp-2">
                                                {student.topicTitle || 'Chưa cập nhật đề tài'}
                                            </p>
                                        </div>
                                    </div>

                                    {/* Academic Milestones Stepper Bar */}
                                    <div className="mt-3.5 pt-3 border-t border-slate-100">
                                        <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1.5 font-medium">
                                            <span>
                                                Tiến độ học vụ (<span className="font-mono tabular-nums">{step}/5</span>)
                                            </span>
                                            <span className="font-semibold text-teal-700">{ACADEMIC_STEPS[step - 1]?.label}</span>
                                        </div>
                                        <Progress
                                            percent={progressPercent}
                                            showInfo={false}
                                            strokeColor={{
                                                '0%': '#0D9488',
                                                '100%': '#10B981',
                                            }}
                                            size={['100%', 6]}
                                            className="m-0"
                                        />
                                        <div className="grid grid-cols-5 gap-1 mt-2 text-[10px] text-center text-slate-400">
                                            {ACADEMIC_STEPS.map((s) => (
                                                <div
                                                    key={s.step}
                                                    className={`truncate font-mono ${
                                                        s.step < step
                                                            ? 'text-teal-700 font-semibold'
                                                            : s.step === step
                                                            ? 'text-emerald-700 font-bold'
                                                            : 'text-slate-400'
                                                    }`}
                                                >
                                                    {s.step <= step && (
                                                        <CheckCircleFilled className="inline mr-0.5 text-[9px] text-emerald-500" />
                                                    )}
                                                    {s.label.split(' ')[0]}
                                                </div>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Next Milestone Notice */}
                                    {student.nextMilestone && student.status !== 'COMPLETED' && (
                                        <div className="mt-3 flex items-center justify-between gap-2 p-2 rounded-lg bg-amber-50/60 border border-amber-200/60 text-[11px]">
                                            <div className="flex items-center gap-1.5 text-amber-900 font-medium min-w-0">
                                                <ClockCircleOutlined className="text-amber-600 shrink-0" />
                                                <span className="truncate">Mốc kế tiếp: {student.nextMilestone}</span>
                                            </div>
                                            {student.nextMilestoneAt && (
                                                <span className="font-mono tabular-nums text-amber-800 font-semibold shrink-0">
                                                    Hạn: {dayjs(student.nextMilestoneAt).format('DD/MM/YYYY')}
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </Card>
    );
}
