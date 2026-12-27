import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
    Alert,
    Badge,
    Button,
    Empty,
    Input,
    Progress,
    Select,
    Space,
    Table,
    Tabs,
    Tag,
    Typography,
} from 'antd';
import {
    AlertOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    ReloadOutlined,
    SearchOutlined,
    TeamOutlined,
    UsergroupAddOutlined,
    WarningOutlined,
} from '@ant-design/icons';
import dashboardService from '../../services/dashboardService';
import ContentSkeleton from '../common/ContentSkeleton';
import QueryErrorState from '../common/QueryErrorState';

const { Text } = Typography;

const ACADEMIC_TITLE_LABELS = {
    THAC_SI: 'ThS.',
    TIEN_SI: 'TS.',
    PHO_GIAO_SU: 'PGS.TS.',
    GIAO_SU: 'GS.TS.',
    CU_NHAN: 'CN.',
    KY_SU: 'KS.',
};

const formatAcademicTitle = (title) => {
    if (!title) return '';
    return ACADEMIC_TITLE_LABELS[title] || title;
};

const LOAD_STATUS_META = {
    OVERLOADED: { label: 'Vượt định mức', color: 'error' },
    NEAR_FULL: { label: 'Gần đầy', color: 'warning' },
    NORMAL: { label: 'Ổn định', color: 'processing' },
    AVAILABLE: { label: 'Còn trống', color: 'success' },
};

const LOAD_FILTER_OPTIONS = [
    { value: 'ALL', label: 'Tất cả trạng thái định mức' },
    { value: 'OVERLOADED', label: 'Vượt định mức' },
    { value: 'NEAR_FULL', label: 'Gần đầy (>= 80%)' },
    { value: 'NORMAL', label: 'Ổn định' },
    { value: 'AVAILABLE', label: 'Còn trống chỉ tiêu' },
    { value: 'SLOW', label: 'Chậm chấm Tiến độ / Nhận xét' },
];

const RISK_LEVEL_META = {
    HIGH: { label: 'Rủi ro cao', color: 'red' },
    MEDIUM: { label: 'Trung bình', color: 'orange' },
};

const RISK_FILTER_OPTIONS = [
    { value: 'ALL', label: 'Tất cả mức độ' },
    { value: 'HIGH', label: 'Mức độ cao' },
    { value: 'MEDIUM', label: 'Mức độ trung bình' },
];

const RISK_REASON_FALLBACK_LABELS = {
    NO_TOPIC: 'Chưa đăng ký đề tài',
    BM01_RISK: 'Đề cương có vấn đề',
    BM03_STOP_OR_WARNING: 'Cảnh báo tiến độ / Đề nghị dừng đề tài',
    BM04_NOT_RECOMMENDED: 'Phiếu nhận xét không đề nghị bảo vệ',
    BM04_PENDING: 'Chưa hoàn tất / chưa khóa Phiếu nhận xét',
};

const normalizeText = (value) =>
    String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[đĐ]/g, 'd')
        .toLowerCase()
        .trim();

export default function ProgramDirectorRadarPanel({ semesterId, scopeMode }) {
    const [activeSubTab, setActiveSubTab] = useState('workload');
    const [mentorSearch, setMentorSearch] = useState('');
    const [loadFilter, setLoadFilter] = useState('ALL');
    const [riskFilter, setRiskFilter] = useState('ALL');
    const [studentSearch, setStudentSearch] = useState('');

    const radarQuery = useQuery({
        queryKey: ['dashboard', 'program-director-radar', semesterId ?? 'active', scopeMode ?? 'MY_DEPARTMENT'],
        queryFn: async () => {
            const res = await dashboardService.getProgramDirectorRadar({
                semesterId,
                scope: scopeMode,
            });
            if (res?.success === false) {
                throw new Error(res.message || 'Không thể tải dữ liệu giám sát rủi ro và phân bổ giảng viên');
            }
            return res?.data ?? res;
        },
    });

    const radarData = radarQuery.data || {};
    const summary = radarData.summary || {};

    const mentorWorkload = useMemo(
        () => (Array.isArray(radarData.mentorWorkload) ? radarData.mentorWorkload : []),
        [radarData.mentorWorkload]
    );
    const atRiskStudents = useMemo(
        () => (Array.isArray(radarData.atRiskStudents) ? radarData.atRiskStudents : []),
        [radarData.atRiskStudents]
    );

    const overloadedCount = summary.overloadedLecturers ?? summary.overloadedMentors ?? 0;
    const nearFullCount = summary.nearFullLecturers ?? summary.nearCapacityMentors ?? 0;
    const overloadedAndNearCount = overloadedCount + nearFullCount;
    const availableMentorsCount = summary.availableLecturers ?? summary.availableMentors ?? 0;
    const slowEvaluationCount = summary.slowEvaluationLecturers ?? summary.slowEvaluationMentors ?? 0;
    const atRiskCount = summary.atRiskTotal ?? summary.atRiskStudents ?? atRiskStudents.length;

    const filteredMentors = useMemo(() => {
        const keyword = normalizeText(mentorSearch);
        return mentorWorkload.filter((mentor) => {
            if (loadFilter === 'SLOW') {
                if (!mentor.slowEvaluation) return false;
            } else if (loadFilter !== 'ALL' && mentor.loadStatus !== loadFilter) {
                return false;
            }
            if (!keyword) return true;
            const hay = normalizeText(
                `${mentor.fullName || ''} ${mentor.code || ''} ${mentor.department || ''} ${mentor.academicTitle || ''}`
            );
            return hay.includes(keyword);
        });
    }, [mentorWorkload, mentorSearch, loadFilter]);

    const filteredStudents = useMemo(() => {
        const keyword = normalizeText(studentSearch);
        return atRiskStudents.filter((student) => {
            if (riskFilter !== 'ALL' && student.riskLevel !== riskFilter) {
                return false;
            }
            if (!keyword) return true;
            const hay = normalizeText(
                `${student.studentCode || ''} ${student.studentName || ''} ${student.className || ''} ${student.topicTitle || ''} ${student.mentorName || ''}`
            );
            return hay.includes(keyword);
        });
    }, [atRiskStudents, riskFilter, studentSearch]);

    if (radarQuery.isPending) {
        return <ContentSkeleton variant="table" rows={5} />;
    }

    if (radarQuery.isError) {
        return (
            <QueryErrorState
                error={radarQuery.error}
                onRetry={() => radarQuery.refetch()}
                retrying={radarQuery.isFetching}
            />
        );
    }

    const kpiCards = [
        {
            key: 'overloaded',
            title: 'GVHD vượt / gần chạm định mức',
            value: overloadedAndNearCount,
            subtitle: `${overloadedCount} vượt định mức, ${nearFullCount} gần đầy`,
            icon: <WarningOutlined />,
            iconClasses: 'bg-rose-100 text-rose-700',
            valueClass: 'text-rose-700',
            borderClass: 'border-rose-200/70',
            onClick: () => {
                setActiveSubTab('workload');
                setLoadFilter(overloadedCount > 0 ? 'OVERLOADED' : 'NEAR_FULL');
            },
        },
        {
            key: 'available',
            title: 'GVHD còn trống chỉ tiêu',
            value: availableMentorsCount,
            subtitle: `Trên tổng ${summary.totalLecturers ?? mentorWorkload.length} GVHD`,
            icon: <UsergroupAddOutlined />,
            iconClasses: 'bg-emerald-100 text-emerald-700',
            valueClass: 'text-emerald-700',
            borderClass: 'border-emerald-200/70',
            onClick: () => {
                setActiveSubTab('workload');
                setLoadFilter('AVAILABLE');
            },
        },
        {
            key: 'slow',
            title: 'GVHD chậm chấm Tiến độ / Nhận xét',
            value: slowEvaluationCount,
            subtitle: 'Còn phiếu tiến độ hoặc nhận xét chưa khóa',
            icon: <ClockCircleOutlined />,
            iconClasses: 'bg-amber-100 text-amber-700',
            valueClass: 'text-amber-700',
            borderClass: 'border-amber-200/70',
            onClick: () => {
                setActiveSubTab('workload');
                setLoadFilter('SLOW');
            },
        },
        {
            key: 'atRisk',
            title: 'SV có nguy cơ rớt / trễ hạn',
            value: atRiskCount,
            subtitle: `${summary.highRiskCount ?? 0} mức cao, ${summary.mediumRiskCount ?? 0} trung bình`,
            icon: <AlertOutlined />,
            iconClasses: 'bg-orange-100 text-orange-700',
            valueClass: 'text-orange-700',
            borderClass: 'border-orange-200/70',
            onClick: () => {
                setActiveSubTab('risk');
                setRiskFilter('ALL');
            },
        },
    ];

    const mentorColumns = [
        {
            title: 'GVHD',
            key: 'mentor',
            width: 240,
            render: (_, record) => (
                <div className="space-y-0.5">
                    <div className="font-semibold text-slate-900">
                        {record.academicTitle ? `${formatAcademicTitle(record.academicTitle)} ` : ''}
                        {record.fullName || 'Chưa cập nhật'}
                    </div>
                    <div className="text-xs text-slate-500 font-mono">
                        {record.code || `#${record.lecturerId}`}
                    </div>
                </div>
            ),
        },
        {
            title: 'Ngành',
            dataIndex: 'department',
            key: 'department',
            width: 180,
            render: (dept) => dept || <Text type="secondary">Chưa phân ngành</Text>,
        },
        {
            title: 'Định mức hướng dẫn',
            key: 'load',
            width: 210,
            render: (_, record) => {
                const current = Number(record.currentStudents ?? 0);
                const max = Number(record.maxStudents ?? 10);
                const ratio = Number.isFinite(record.loadRatio)
                    ? record.loadRatio
                    : max > 0
                        ? Math.round((current / max) * 100)
                        : 0;
                const strokeColor =
                    record.loadStatus === 'OVERLOADED'
                        ? '#e11d48'
                        : record.loadStatus === 'NEAR_FULL'
                            ? '#d97706'
                            : record.loadStatus === 'AVAILABLE'
                                ? '#059669'
                                : '#0284c7';
                return (
                    <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                            <span className="font-mono font-semibold text-slate-800">
                                {current} / {max} SV
                            </span>
                            <span className="text-slate-500 font-mono">{ratio}%</span>
                        </div>
                        <Progress
                            percent={Math.min(100, ratio)}
                            size="small"
                            showInfo={false}
                            strokeColor={strokeColor}
                        />
                    </div>
                );
            },
        },
        {
            title: 'Trạng thái',
            dataIndex: 'loadStatus',
            key: 'loadStatus',
            width: 130,
            render: (status) => {
                const meta = LOAD_STATUS_META[status] || { label: status || 'Không rõ', color: 'default' };
                return <Tag color={meta.color}>{meta.label}</Tag>;
            },
        },
        {
            title: 'Chậm đánh giá',
            key: 'slowEvaluation',
            width: 210,
            render: (_, record) => {
                const bm03 = Number(record.pendingBm03Count ?? 0);
                const bm04 = Number(record.pendingBm04Count ?? 0);
                if (bm03 === 0 && bm04 === 0) {
                    return (
                        <Tag color="success" icon={<CheckCircleOutlined />}>
                            Đúng tiến độ
                        </Tag>
                    );
                }
                return (
                    <Space size={[4, 4]} wrap>
                        {bm03 > 0 && <Tag color="orange">Tiến độ: {bm03}</Tag>}
                        {bm04 > 0 && <Tag color="volcano">Nhận xét: {bm04}</Tag>}
                    </Space>
                );
            },
        },
    ];

    const studentColumns = [
        {
            title: 'Sinh viên',
            key: 'student',
            width: 220,
            render: (_, record) => (
                <div className="space-y-0.5">
                    <div className="font-semibold text-slate-900">{record.studentName || 'Chưa cập nhật'}</div>
                    <div className="text-xs text-slate-500">
                        <span className="font-mono">{record.studentCode || `#${record.studentId}`}</span>
                        {record.className ? ` · Lớp ${record.className}` : ''}
                    </div>
                </div>
            ),
        },
        {
            title: 'Ngành',
            dataIndex: 'department',
            key: 'department',
            width: 160,
            render: (dept) => dept || <Text type="secondary">Chưa phân ngành</Text>,
        },
        {
            title: 'Đề tài & GVHD',
            key: 'topicMentor',
            width: 280,
            render: (_, record) => (
                <div className="space-y-0.5">
                    <div className="text-sm text-slate-800 line-clamp-2">
                        {record.topicTitle || <Text type="secondary">Chưa đăng ký đề tài</Text>}
                    </div>
                    {record.mentorName && (
                        <div className="text-xs text-slate-500">
                            GVHD: {record.mentorName}
                            {record.mentorCode ? ` (${record.mentorCode})` : ''}
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: 'Mức độ',
            dataIndex: 'riskLevel',
            key: 'riskLevel',
            width: 120,
            render: (level) => {
                const meta = RISK_LEVEL_META[level] || { label: level || 'Không rõ', color: 'default' };
                return <Tag color={meta.color}>{meta.label}</Tag>;
            },
        },
        {
            title: 'Cảnh báo',
            dataIndex: 'riskReasons',
            key: 'riskReasons',
            width: 260,
            render: (reasons) => {
                const list = Array.isArray(reasons) ? reasons : [];
                if (list.length === 0) {
                    return <Text type="secondary">Không có cảnh báo</Text>;
                }
                return (
                    <Space size={[4, 4]} wrap>
                        {list.map((reason, idx) => {
                            const code = typeof reason === 'string' ? reason : reason?.code;
                            const label =
                                typeof reason === 'string'
                                    ? RISK_REASON_FALLBACK_LABELS[reason] || reason
                                    : reason?.label || RISK_REASON_FALLBACK_LABELS[code] || code;
                            const level = typeof reason === 'object' ? reason?.level : 'HIGH';
                            return (
                                <Tag key={`${code || 'reason'}-${idx}`} color={level === 'HIGH' ? 'red' : 'orange'}>
                                    {label}
                                </Tag>
                            );
                        })}
                    </Space>
                );
            },
        },
    ];

    return (
        <div className="space-y-4">
            {radarData.isReadOnlyScope && (
                <Alert
                    type="info"
                    showIcon
                    title="Đang xem dữ liệu ở chế độ chỉ đọc toàn Viện. Chuyển về phạm vi Ngành của tôi để tập trung theo dõi giảng viên và sinh viên phụ trách."
                />
            )}

            {/* 4 KPI Summary Cards */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {kpiCards.map((kpi) => (
                    <button
                        key={kpi.key}
                        type="button"
                        onClick={kpi.onClick}
                        className={`w-full text-left rounded-xl border bg-white p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md cursor-pointer ${kpi.borderClass}`}
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                    {kpi.title}
                                </div>
                                <div className={`text-2xl font-bold font-mono tabular-nums ${kpi.valueClass}`}>
                                    {kpi.value}
                                </div>
                                <div className="text-xs text-slate-500">{kpi.subtitle}</div>
                            </div>
                            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-lg ${kpi.iconClasses}`}>
                                {kpi.icon}
                            </div>
                        </div>
                    </button>
                ))}
            </div>

            {/* 2 Sub-tabs */}
            <Tabs
                activeKey={activeSubTab}
                onChange={setActiveSubTab}
                tabBarExtraContent={{
                    right: (
                        <Button
                            size="small"
                            icon={<ReloadOutlined />}
                            loading={radarQuery.isFetching}
                            onClick={() => radarQuery.refetch()}
                        >
                            Làm mới
                        </Button>
                    ),
                }}
                items={[
                    {
                        key: 'workload',
                        label: (
                            <Space size={6}>
                                <TeamOutlined />
                                <span>Phân bổ hướng dẫn GVHD</span>
                                <Badge count={mentorWorkload.length} showZero color="#0f766e" />
                            </Space>
                        ),
                        children: (
                            <div className="space-y-3">
                                <div className="flex flex-col sm:flex-row gap-2 sm:items-center sm:justify-between">
                                    <Input
                                        allowClear
                                        prefix={<SearchOutlined className="text-slate-400" />}
                                        placeholder="Tìm tên, mã giảng viên hoặc ngành..."
                                        value={mentorSearch}
                                        onChange={(e) => setMentorSearch(e.target.value)}
                                        className="w-full sm:max-w-sm"
                                    />
                                    <Select
                                        aria-label="Lọc trạng thái định mức giảng viên"
                                        value={loadFilter}
                                        onChange={setLoadFilter}
                                        options={LOAD_FILTER_OPTIONS}
                                        style={{ minWidth: 220 }}
                                    />
                                </div>
                                <Table
                                    rowKey="lecturerId"
                                    size="small"
                                    loading={radarQuery.isFetching}
                                    dataSource={filteredMentors}
                                    columns={mentorColumns}
                                    scroll={{ x: 900 }}
                                    pagination={{
                                        pageSize: 10,
                                        showSizeChanger: true,
                                        showTotal: (total) => `Tổng ${total} giảng viên`,
                                    }}
                                    locale={{
                                        emptyText: (
                                            <Empty description="Không tìm thấy giảng viên phù hợp với bộ lọc." />
                                        ),
                                    }}
                                />
                            </div>
                        ),
                    },
                    {
                        key: 'risk',
                        label: (
                            <Space size={6}>
                                <AlertOutlined />
                                <span>Cảnh báo rủi ro sinh viên</span>
                                <Badge count={atRiskStudents.length} showZero color="#ea580c" />
                            </Space>
                        ),
                        children: (
                            <div className="space-y-3">
                                <div className="flex flex-col sm:flex-row gap-2 sm:items-center sm:justify-between">
                                    <Input
                                        allowClear
                                        prefix={<SearchOutlined className="text-slate-400" />}
                                        placeholder="Tìm MSSV, họ tên, lớp, đề tài hoặc GVHD..."
                                        value={studentSearch}
                                        onChange={(e) => setStudentSearch(e.target.value)}
                                        className="w-full sm:max-w-sm"
                                    />
                                    <Select
                                        aria-label="Lọc mức độ rủi ro sinh viên"
                                        value={riskFilter}
                                        onChange={setRiskFilter}
                                        options={RISK_FILTER_OPTIONS}
                                        style={{ minWidth: 200 }}
                                    />
                                </div>
                                <Table
                                    rowKey={(record) => `${record.studentId}-${record.registrationId ?? 'none'}`}
                                    size="small"
                                    loading={radarQuery.isFetching}
                                    dataSource={filteredStudents}
                                    columns={studentColumns}
                                    scroll={{ x: 960 }}
                                    pagination={{
                                        pageSize: 10,
                                        showSizeChanger: true,
                                        showTotal: (total) => `Tổng ${total} sinh viên có cảnh báo`,
                                    }}
                                    locale={{
                                        emptyText: (
                                            <Empty description="Không có sinh viên nào có cảnh báo rủi ro trong bộ lọc này." />
                                        ),
                                    }}
                                />
                            </div>
                        ),
                    },
                ]}
            />
        </div>
    );
}
