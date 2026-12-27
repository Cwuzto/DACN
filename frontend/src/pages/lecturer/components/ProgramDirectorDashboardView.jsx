import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Empty, Progress, Select, Tag, Typography } from 'antd';
import {
    ApartmentOutlined,
    ArrowRightOutlined,
    CalendarOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    ControlOutlined,
    FundProjectionScreenOutlined,
    ReloadOutlined,
    SafetyCertificateOutlined,
    SendOutlined,
    TeamOutlined,
    UserOutlined,
    WarningOutlined,
} from '@ant-design/icons';
import api from '../../../services/api';
import useDepartmentScopeFilter from '../../../hooks/useDepartmentScopeFilter';
import DepartmentScopeBar from '../../../components/common/DepartmentScopeBar';
import DepartmentHandoffModal from '../../../components/common/DepartmentHandoffModal';
import ContentSkeleton from '../../../components/common/ContentSkeleton';
import { formatSemesterLabel } from '../../../utils/semesterDisplay';

const { Title, Text } = Typography;

const LOAD_STATUS_META = {
    OVERLOADED: { label: 'Vượt định mức', color: 'red', strokeColor: '#dc2626' },
    NEAR_FULL: { label: 'Gần đầy', color: 'orange', strokeColor: '#d97706' },
    NORMAL: { label: 'Đang hướng dẫn', color: 'blue', strokeColor: '#0284c7' },
    AVAILABLE: { label: 'Còn trống', color: 'green', strokeColor: '#0d9488' },
};

export default function ProgramDirectorDashboardView({
    user,
    scope,
    semesters = [],
    selectedSemesterId = null,
    onSemesterChange,
}) {
    const navigate = useNavigate();
    const [handoffOpen, setHandoffOpen] = useState(false);

    const {
        isProgramDirector,
        myDepartment,
        scopeMode,
        setScopeMode,
    } = useDepartmentScopeFilter(user);

    const radarQuery = useQuery({
        queryKey: [
            'dashboard',
            scope,
            'program-director-radar',
            {
                semesterId: selectedSemesterId ?? 'active',
                scopeMode,
            },
        ],
        queryFn: async () => {
            const params = { scopeMode };
            if (selectedSemesterId) {
                params.semesterId = selectedSemesterId;
            }
            const res = await api.get('/dashboard/program-director-radar', { params });
            return res?.data ?? res;
        },
        enabled: Boolean(user?.id),
    });

    const radar = radarQuery.data || {};
    const summary = radar.summary || {};
    const mentorWorkload = useMemo(
        () => (Array.isArray(radar.mentorWorkload) ? radar.mentorWorkload : []),
        [radar.mentorWorkload],
    );
    const atRiskStudents = useMemo(
        () => (Array.isArray(radar.atRiskStudents) ? radar.atRiskStudents : []),
        [radar.atRiskStudents],
    );

    const activeSemester = radar.semester || null;
    const effectiveSemesterId = selectedSemesterId ?? activeSemester?.id ?? semesters[0]?.id ?? null;
    const displayDepartment = radar.userDepartment || myDepartment || user?.department || 'Toàn Viện';

    const semesterOptions = useMemo(
        () => semesters.map((s) => ({ value: s.id, label: formatSemesterLabel(s) })),
        [semesters],
    );

    const topLecturers = useMemo(() => mentorWorkload.slice(0, 5), [mentorWorkload]);
    const topAtRiskStudents = useMemo(() => atRiskStudents.slice(0, 5), [atRiskStudents]);

    const overloadedCount = Number(summary.overloadedLecturers ?? 0);
    const nearFullCount = Number(summary.nearFullLecturers ?? 0);
    const overloadedOrNearFullCount = overloadedCount + nearFullCount;
    const availableLecturersCount = Number(summary.availableLecturers ?? 0);
    const slowEvaluationCount = Number(summary.slowEvaluationLecturers ?? 0);
    const atRiskTotalCount = Number(summary.atRiskTotal ?? 0);
    const highRiskCount = Number(summary.highRiskCount ?? 0);
    const mediumRiskCount = Number(summary.mediumRiskCount ?? 0);
    const totalLecturersCount = Number(summary.totalLecturers ?? mentorWorkload.length);

    if (radarQuery.isPending && !radarQuery.data) {
        return <ContentSkeleton variant="dashboard" />;
    }

    const kpiCards = [
        {
            key: 'overloaded',
            title: 'GVHD vượt / gần chạm định mức',
            value: overloadedOrNearFullCount,
            subtitle: `${overloadedCount} vượt định mức · ${nearFullCount} gần đầy`,
            icon: <TeamOutlined />,
            tone: overloadedOrNearFullCount > 0 ? 'rose' : 'slate',
        },
        {
            key: 'available',
            title: 'GVHD còn trống chỉ tiêu',
            value: availableLecturersCount,
            subtitle: `Trên tổng ${totalLecturersCount} GVHD trong phạm vi`,
            icon: <CheckCircleOutlined />,
            tone: 'teal',
        },
        {
            key: 'slow-eval',
            title: 'GVHD chậm chấm Tiến độ / Nhận xét',
            value: slowEvaluationCount,
            subtitle: 'Cần nhắc hoàn tất ký tiến độ & đánh giá',
            icon: <ClockCircleOutlined />,
            tone: slowEvaluationCount > 0 ? 'amber' : 'slate',
        },
        {
            key: 'at-risk',
            title: 'SV rủi ro cần hỗ trợ',
            value: atRiskTotalCount,
            subtitle: `${highRiskCount} rủi ro cao · ${mediumRiskCount} cần theo dõi`,
            icon: <WarningOutlined />,
            tone: atRiskTotalCount > 0 ? 'purple' : 'slate',
        },
    ];

    const toneClasses = {
        rose: {
            border: 'border-rose-200/90',
            accent: 'bg-rose-600',
            iconWrap: 'bg-rose-100 text-rose-700',
            value: 'text-rose-700',
        },
        teal: {
            border: 'border-teal-200/90',
            accent: 'bg-teal-600',
            iconWrap: 'bg-teal-100 text-teal-700',
            value: 'text-teal-700',
        },
        amber: {
            border: 'border-amber-200/90',
            accent: 'bg-amber-500',
            iconWrap: 'bg-amber-100 text-amber-700',
            value: 'text-amber-700',
        },
        purple: {
            border: 'border-purple-200/90',
            accent: 'bg-purple-600',
            iconWrap: 'bg-purple-100 text-purple-700',
            value: 'text-purple-700',
        },
        slate: {
            border: 'border-slate-200/80',
            accent: 'bg-slate-300',
            iconWrap: 'bg-slate-100 text-slate-600',
            value: 'text-slate-700',
        },
    };

    const instituteBaseRoute = '/lecturer/institute';
    const buildInstituteUrl = (tab) => {
        const params = new URLSearchParams();
        if (tab) params.set('tab', tab);
        if (effectiveSemesterId) params.set('semesterId', String(effectiveSemesterId));
        const qs = params.toString();
        return qs ? `${instituteBaseRoute}?${qs}` : instituteBaseRoute;
    };

    return (
        <section className="space-y-5 min-w-0">
            {/* 1. Header điều hành chương trình */}
            <Card className="overflow-hidden rounded-2xl border-slate-200/80 shadow-sm" styles={{ body: { padding: 0 } }}>
                <div className="h-1.5 w-full bg-gradient-to-r from-purple-700 via-indigo-600 to-amber-500" />
                <div className="p-4 sm:p-6 space-y-4">
                    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                        <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2.5">
                                <Title level={3} className="!mb-0 !text-slate-900">
                                    Điều hành chương trình ĐATN
                                </Title>
                                <Tag
                                    color="purple"
                                    icon={<ApartmentOutlined />}
                                    className="m-0 font-semibold border-purple-200 bg-purple-50 text-purple-800"
                                >
                                    Ngành: {displayDepartment}
                                </Tag>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                                {activeSemester?.name && (
                                    <Tag
                                        color="blue"
                                        icon={<CalendarOutlined />}
                                        className="m-0 font-semibold border-sky-200 bg-sky-50 text-sky-800"
                                    >
                                        Học kỳ: {activeSemester.name}
                                    </Tag>
                                )}
                                <span>
                                    Tổng quan phân bổ hướng dẫn GVHD và cảnh báo sớm sinh viên rủi ro theo ngành phụ trách
                                </span>
                            </div>
                        </div>

                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
                            {semesterOptions.length > 0 && (
                                <Select
                                    aria-label="Chọn học kỳ điều hành"
                                    value={effectiveSemesterId || undefined}
                                    onChange={(val) => onSemesterChange?.(val)}
                                    options={semesterOptions}
                                    className="w-full sm:w-[230px]"
                                    placeholder="Chọn học kỳ"
                                />
                            )}
                            <Button
                                icon={<ReloadOutlined />}
                                onClick={() => radarQuery.refetch()}
                                loading={radarQuery.isFetching}
                                className="w-full sm:w-auto min-h-[38px] sm:min-h-0"
                            >
                                Làm mới
                            </Button>
                        </div>
                    </div>

                    {/* Quick Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
                        <Button
                            type="primary"
                            icon={<ControlOutlined />}
                            onClick={() => navigate(buildInstituteUrl())}
                            className="bg-purple-700 hover:bg-purple-800 border-purple-700"
                        >
                            Trung tâm điều hành
                        </Button>
                        <Button
                            icon={<FundProjectionScreenOutlined />}
                            onClick={() => navigate(buildInstituteUrl('radar'))}
                        >
                            Giám sát &amp; Phân bổ GVHD
                        </Button>
                        <Button
                            icon={<SafetyCertificateOutlined />}
                            onClick={() => navigate(buildInstituteUrl('delegations'))}
                        >
                            Ủy quyền tạm thời
                        </Button>
                        <Button
                            icon={<SendOutlined />}
                            disabled={!effectiveSemesterId}
                            onClick={() => setHandoffOpen(true)}
                        >
                            Bàn giao Thư ký
                        </Button>
                    </div>
                </div>
            </Card>

            {/* 2. Department Scope Bar */}
            <DepartmentScopeBar
                isProgramDirector={isProgramDirector}
                myDepartment={myDepartment}
                scopeMode={scopeMode}
                onScopeModeChange={setScopeMode}
                scope={scope}
                semesterId={effectiveSemesterId}
                semesterName={activeSemester?.name}
            />

            {radarQuery.isError && (
                <Alert
                    type="error"
                    showIcon
                    title="Không thể tải dữ liệu giám sát điều hành chương trình"
                    description={radarQuery.error?.message || 'Vui lòng thử lại sau.'}
                    action={
                        <Button
                            size="small"
                            type="primary"
                            icon={<ReloadOutlined />}
                            onClick={() => radarQuery.refetch()}
                        >
                            Thử lại
                        </Button>
                    }
                />
            )}

            {/* 3. 4 KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {kpiCards.map((card) => {
                    const style = toneClasses[card.tone] || toneClasses.slate;
                    return (
                        <div
                            key={card.key}
                            className={`relative overflow-hidden rounded-2xl border bg-white p-4 sm:p-5 shadow-xs ${style.border}`}
                        >
                            <div className={`absolute inset-x-0 top-0 h-1 ${style.accent}`} />
                            <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0 space-y-1">
                                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                                        {card.title}
                                    </div>
                                    <div className={`text-2xl sm:text-3xl font-bold font-mono tabular-nums leading-tight ${style.value}`}>
                                        {card.value}
                                    </div>
                                </div>
                                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg ${style.iconWrap}`}>
                                    {card.icon}
                                </div>
                            </div>
                            <div className="mt-3 pt-2.5 border-t border-slate-100 text-xs text-slate-600">
                                {card.subtitle}
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* 4. 2 Card tóm tắt nhanh */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
                {/* Card A: Top GVHD tải cao / chậm đánh giá */}
                <Card
                    className="rounded-2xl border-slate-200/80 shadow-sm"
                    title={
                        <div className="flex items-center gap-2 min-w-0">
                            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                                <TeamOutlined />
                            </span>
                            <span className="font-bold text-slate-900 truncate">
                                GVHD hướng dẫn nhiều / chậm đánh giá
                            </span>
                        </div>
                    }
                    extra={
                        <Button
                            type="link"
                            size="small"
                            icon={<ArrowRightOutlined />}
                            onClick={() => navigate(buildInstituteUrl('radar'))}
                            className="px-0 font-semibold"
                        >
                            Xem tất cả
                        </Button>
                    }
                >
                    {topLecturers.length === 0 ? (
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description="Chưa có dữ liệu phân bổ hướng dẫn của GVHD trong phạm vi này"
                        />
                    ) : (
                        <div className="space-y-3">
                            {topLecturers.map((lecturer) => {
                                const loadMeta = LOAD_STATUS_META[lecturer.loadStatus] || LOAD_STATUS_META.NORMAL;
                                const ratio = Math.min(100, Math.max(0, Number(lecturer.loadRatio ?? 0)));
                                return (
                                    <div
                                        key={lecturer.lecturerId || lecturer.code}
                                        className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 space-y-2"
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="text-sm font-bold text-slate-900 truncate">
                                                    {lecturer.fullName || 'Chưa cập nhật'}
                                                </div>
                                                <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                                                    {lecturer.code && <span className="font-mono">{lecturer.code}</span>}
                                                    {lecturer.department && <span>· {lecturer.department}</span>}
                                                </div>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                                <Tag color={loadMeta.color} className="m-0 text-xs font-medium">
                                                    {loadMeta.label}
                                                </Tag>
                                                {lecturer.slowEvaluation && (
                                                    <Tag color="gold" className="m-0 text-xs font-medium">
                                                        Chậm chấm ({Number(lecturer.pendingBm03Count ?? 0)} Tiến độ / {Number(lecturer.pendingBm04Count ?? 0)} Nhận xét)
                                                    </Tag>
                                                )}
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-3">
                                            <Progress
                                                percent={ratio}
                                                size="small"
                                                showInfo={false}
                                                strokeColor={loadMeta.strokeColor}
                                                className="flex-1 m-0"
                                            />
                                            <span className="text-xs font-mono font-semibold text-slate-700 tabular-nums shrink-0">
                                                {lecturer.currentStudents ?? 0}/{lecturer.maxStudents ?? 10} SV ({ratio}%)
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </Card>

                {/* Card B: Top SV cần ưu tiên hỗ trợ */}
                <Card
                    className="rounded-2xl border-slate-200/80 shadow-sm"
                    title={
                        <div className="flex items-center gap-2 min-w-0">
                            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-100 text-rose-700">
                                <WarningOutlined />
                            </span>
                            <span className="font-bold text-slate-900 truncate">
                                Top SV cần ưu tiên hỗ trợ
                            </span>
                        </div>
                    }
                    extra={
                        <Button
                            type="link"
                            size="small"
                            icon={<ArrowRightOutlined />}
                            onClick={() => navigate(buildInstituteUrl('radar'))}
                            className="px-0 font-semibold"
                        >
                            Xem tất cả
                        </Button>
                    }
                >
                    {topAtRiskStudents.length === 0 ? (
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description={
                                <Text type="secondary" className="text-xs">
                                    Không ghi nhận sinh viên rủi ro trong phạm vi hiện tại
                                </Text>
                            }
                        />
                    ) : (
                        <div className="space-y-3">
                            {topAtRiskStudents.map((student, index) => {
                                const isHighRisk = student.riskLevel === 'HIGH';
                                const reasons = Array.isArray(student.riskReasons) ? student.riskReasons : [];
                                return (
                                    <div
                                        key={student.registrationId || student.studentId || index}
                                        className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 space-y-2"
                                    >
                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                            <div className="min-w-0 flex-1">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="text-sm font-bold text-slate-900">
                                                        {student.studentName || 'Sinh viên'}
                                                    </span>
                                                    {student.studentCode && (
                                                        <span className="text-xs font-mono text-slate-500">
                                                            ({student.studentCode})
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-xs text-slate-600 truncate mt-0.5">
                                                    {student.topicTitle || 'Chưa có đề tài đăng ký'}
                                                </div>
                                                {student.mentorName && (
                                                    <div className="text-[11px] text-slate-500 mt-0.5 inline-flex items-center gap-1">
                                                        <UserOutlined />
                                                        <span>GVHD: {student.mentorName}</span>
                                                    </div>
                                                )}
                                            </div>
                                            <Tag
                                                color={isHighRisk ? 'red' : 'orange'}
                                                className="m-0 shrink-0 font-semibold text-xs"
                                            >
                                                {isHighRisk ? 'Rủi ro cao' : 'Cần theo dõi'}
                                            </Tag>
                                        </div>

                                        {reasons.length > 0 && (
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                {reasons.map((reason) => (
                                                    <Tag
                                                        key={reason.code || reason.label}
                                                        color={reason.level === 'HIGH' ? 'volcano' : 'gold'}
                                                        className="m-0 text-[11px]"
                                                    >
                                                        {reason.label}
                                                    </Tag>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </Card>
            </div>

            <DepartmentHandoffModal
                open={handoffOpen}
                onClose={() => setHandoffOpen(false)}
                scope={scope}
                semesterId={effectiveSemesterId}
                semesterName={activeSemester?.name}
                department={displayDepartment}
            />
        </section>
    );
}
