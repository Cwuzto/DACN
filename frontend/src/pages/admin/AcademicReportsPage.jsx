import React, { useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Button,
    Card,
    Col,
    Empty,
    Input,
    message,
    Progress,
    Row,
    Select,
    Spin,
    Statistic,
    Table,
    Tabs,
    Tag,
    Tooltip,
} from 'antd';
import {
    BarChartOutlined,
    CheckCircleOutlined,
    DownloadOutlined,
    FallOutlined,
    FileExcelOutlined,
    InfoCircleOutlined,
    ReloadOutlined,
    RiseOutlined,
    SearchOutlined,
    TeamOutlined,
    TrophyOutlined,
    UserOutlined,
    WarningOutlined,
} from '@ant-design/icons';
import { reportService } from '../../services/reportService';
import { useSemesters } from '../../queries/semesterQueries';
import { formatSemesterLabel } from '../../utils/semesterDisplay';
import { useReportOverview, useLecturerWorkload } from '../../queries/reportQueries';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import QueryPanel from '../../components/common/QueryPanel';
import EmptyState from '../../components/common/EmptyState';
import PageHeader from '../../components/common/PageHeader';
import GradeDistributionBarChart from '../../components/charts/GradeDistributionBarChart';
import GradeDonutChart from '../../components/charts/GradeDonutChart';
import FunnelFlowChart from '../../components/charts/FunnelFlowChart';
import MajorComparisonChart from '../../components/charts/MajorComparisonChart';

const GRADE_BAND_COLORS = {
    EXCELLENT: '#10B981',
    GOOD: '#0F766E',
    FAIR: '#F59E0B',
    AVERAGE: '#64748B',
    FAILED: '#EF4444',
    UNGRADED: '#94A3B8',
};

const GRADE_RANGES = {
    EXCELLENT: '8.5 - 10.0',
    GOOD: '7.0 - 8.4',
    FAIR: '5.5 - 6.9',
    AVERAGE: '4.0 - 5.4',
    FAILED: '< 4.0',
    UNGRADED: 'Chưa công bố điểm',
};

export default function AcademicReportsPage() {
    const user = useAuthStore(state => state.user);
    const scope = queryKeys.scope(user);
    const semestersQuery = useSemesters(scope);
    const semesters = semestersQuery.data || [];
    const [selectedSemesterId, setSelectedSemesterId] = useState(undefined);
    const [selectedMajor, setSelectedMajor] = useState('ALL');
    const [availableMajors, setAvailableMajors] = useState([]);

    const [exporting, setExporting] = useState(false);

    const overviewQuery = useReportOverview(scope, {
        semesterId: selectedSemesterId,
        major: selectedMajor !== 'ALL' ? selectedMajor : undefined,
    });
    const workloadQuery = useLecturerWorkload(scope, selectedSemesterId);
    const overviewData = overviewQuery.data;
    const workloadData = workloadQuery.data || [];
    const loading = overviewQuery.isPending;
    const [lecturerSearch, setLecturerSearch] = useState('');

    useEffect(() => {
        if (selectedSemesterId || !semesters.length) return;
        const active = semesters.find(s => ['ONGOING', 'REGISTRATION', 'DEFENSE'].includes(s.status)) || semesters[0];
        setSelectedSemesterId(active.id);
    }, [semesters, selectedSemesterId]);

    useEffect(() => {
        if (selectedMajor === 'ALL' && Array.isArray(overviewData?.majors)) {
            setAvailableMajors(Array.from(new Set(overviewData.majors.map(m => m.major).filter(Boolean))));
        }
    }, [overviewData, selectedMajor]);

    const loadReportData = () => {
        if (!selectedSemesterId) return;
        overviewQuery.refetch();
        workloadQuery.refetch();
    };

    const [exportingWorkload, setExportingWorkload] = useState(false);

    const handleExportWorkloadExcel = async () => {
        if (!selectedSemesterId) {
            message.warning('Vui lòng chọn học kỳ để xuất báo cáo tải giảng viên');
            return;
        }
        setExportingWorkload(true);
        try {
            await reportService.exportLecturerWorkloadExcel({ semesterId: selectedSemesterId });
            message.success('Xuất file Excel tải giảng viên thành công');
        } catch (error) {
            message.error(error?.message || 'Không thể xuất file Excel tải giảng viên');
        } finally {
            setExportingWorkload(false);
        }
    };

    const handleExportExcel = async () => {
        if (!selectedSemesterId) {
            message.warning('Vui lòng chọn học kỳ để xuất báo cáo');
            return;
        }

        setExporting(true);
        try {
            const majorParam = selectedMajor !== 'ALL' ? selectedMajor : undefined;
            const res = await reportService.exportExcel({
                semesterId: selectedSemesterId,
                major: majorParam,
            });

            const blob = new Blob([res], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            });
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;

            const currentSem = semesters.find((s) => s.id === selectedSemesterId);
            const semesterCode = currentSem?.code || currentSem?.name || 'HocKy';
            a.download = `Bang_Tong_Hop_Ket_Qua_Tot_Nghiep_${semesterCode}.xlsx`;

            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);

            message.success('Xuất file Excel báo cáo tốt nghiệp thành công');
        } catch (error) {
            message.error(error?.message || 'Không thể xuất file Excel báo cáo');
        } finally {
            setExporting(false);
        }
    };

    // Dữ liệu KPIs tổng hợp
    const kpis = overviewData?.kpis || {
        totalStudents: 0,
        completedCount: 0,
        completionRate: 0,
        averageScore: 0,
        maxScore: 0,
        minScore: 0,
    };

    const gradeDistribution = overviewData?.gradeDistribution || [];
    const funnel = overviewData?.funnel || [];
    const majorsData = overviewData?.majors || [];

    // Tỷ lệ Xuất sắc & Giỏi
    const excellenceStats = useMemo(() => {
        const excellent = gradeDistribution.find((g) => g.grade === 'EXCELLENT') || { count: 0, percent: 0 };
        const good = gradeDistribution.find((g) => g.grade === 'GOOD') || { count: 0, percent: 0 };
        const totalRate = Math.round((Number(excellent.percent) + Number(good.percent)) * 10) / 10;
        return {
            rate: totalRate,
            excellentCount: excellent.count,
            goodCount: good.count,
        };
    }, [gradeDistribution]);

    // Lọc danh sách Giảng viên theo tìm kiếm
    const filteredWorkload = useMemo(() => {
        if (!lecturerSearch.trim()) return workloadData;
        const q = lecturerSearch.trim().toLowerCase();
        return workloadData.filter((item) =>
            (item.fullName || '').toLowerCase().includes(q) ||
            (item.email || '').toLowerCase().includes(q) ||
            (item.department || '').toLowerCase().includes(q)
        );
    }, [workloadData, lecturerSearch]);

    // Cột bảng Phổ điểm (Tab 1)
    const gradeColumns = [
        {
            title: 'STT',
            key: 'index',
            width: 70,
            align: 'center',
            render: (_, __, idx) => idx + 1,
        },
        {
            title: 'Phân loại học lực',
            dataIndex: 'label',
            key: 'label',
            render: (label, record) => (
                <div className="flex items-center space-x-2">
                    <span
                        className="w-3 h-3 rounded-full inline-block"
                        style={{ backgroundColor: record.color || GRADE_BAND_COLORS[record.grade] }}
                    />
                    <span className="font-semibold text-slate-800">{label}</span>
                </div>
            ),
        },
        {
            title: 'Khoảng điểm quy chuẩn',
            dataIndex: 'grade',
            key: 'range',
            width: 200,
            render: (grade) => (
                <Tag color="blue">{GRADE_RANGES[grade] || '—'}</Tag>
            ),
        },
        {
            title: 'Số lượng sinh viên',
            dataIndex: 'count',
            key: 'count',
            width: 180,
            align: 'center',
            render: (count) => (
                <span className="font-bold text-slate-800 text-base">{count}</span>
            ),
        },
        {
            title: 'Tỷ lệ %',
            dataIndex: 'percent',
            key: 'percent',
            width: 140,
            align: 'center',
            render: (percent) => (
                <span className="font-semibold text-emerald-700">{percent}%</span>
            ),
        },
        {
            title: 'Thanh phân bổ trực quan',
            dataIndex: 'percent',
            key: 'progress',
            render: (percent, record) => (
                <Progress
                    percent={percent}
                    strokeColor={record.color || GRADE_BAND_COLORS[record.grade]}
                    showInfo={false}
                />
            ),
        },
    ];

    // Cột bảng So sánh Chuyên ngành (Tab 3)
    const majorColumns = [
        {
            title: 'STT',
            key: 'index',
            width: 70,
            align: 'center',
            render: (_, __, idx) => idx + 1,
        },
        {
            title: 'Chuyên ngành đào tạo',
            dataIndex: 'major',
            key: 'major',
            render: (major) => <span className="font-semibold text-slate-800">{major}</span>,
        },
        {
            title: 'Tổng số sinh viên',
            dataIndex: 'studentCount',
            key: 'studentCount',
            width: 160,
            align: 'center',
            render: (count) => <span className="font-bold text-slate-800">{count}</span>,
        },
        {
            title: 'Số SV hoàn thành',
            dataIndex: 'completedCount',
            key: 'completedCount',
            width: 160,
            align: 'center',
            render: (count) => <span className="font-semibold text-emerald-600">{count}</span>,
        },
        {
            title: 'Tỷ lệ hoàn thành %',
            key: 'completionRate',
            width: 200,
            render: (_, record) => {
                const rate = record.studentCount > 0
                    ? Math.round((record.completedCount / record.studentCount) * 1000) / 10
                    : 0;
                return (
                    <div className="flex items-center space-x-2">
                        <Progress percent={rate} size="small" strokeColor="#10B981" />
                    </div>
                );
            },
        },
        {
            title: 'Điểm trung bình',
            dataIndex: 'avgScore',
            key: 'avgScore',
            width: 160,
            align: 'center',
            render: (score) => (
                <span className="font-bold text-teal-800 text-base">
                    {score !== undefined && score !== null ? Number(score).toFixed(2) : '—'}
                </span>
            ),
        },
        {
            title: 'Đánh giá chất lượng',
            key: 'evaluation',
            width: 180,
            align: 'center',
            render: (_, record) => {
                const score = Number(record.avgScore) || 0;
                if (score >= 8.0) return <Tag color="success">Xuất sắc & Giỏi</Tag>;
                if (score >= 7.0) return <Tag color="processing">Khá tốt</Tag>;
                if (score >= 5.5) return <Tag color="warning">Trung bình khá</Tag>;
                return <Tag color="error">Cần cải thiện</Tag>;
            },
        },
    ];

    // Cột bảng Tải giảng viên & Độ lệch điểm (Tab 4)
    const workloadColumns = [
        {
            title: 'STT',
            key: 'index',
            width: 60,
            align: 'center',
            render: (_, __, idx) => idx + 1,
        },
        {
            title: 'Giảng viên hướng dẫn',
            dataIndex: 'fullName',
            key: 'fullName',
            render: (name, record) => (
                <div>
                    <div className="font-semibold text-slate-800">{name}</div>
                    <div className="text-xs text-slate-500">{record.email}</div>
                </div>
            ),
        },
        {
            title: 'Bộ môn / Khoa',
            dataIndex: 'department',
            key: 'department',
            width: 180,
            render: (dept) => dept || '—',
        },
        {
            title: 'SV hướng dẫn',
            dataIndex: 'assignedCount',
            key: 'assignedCount',
            width: 130,
            align: 'center',
            render: (val) => <span className="font-bold text-slate-800">{val}</span>,
        },
        {
            title: 'Hoàn thành',
            dataIndex: 'completedCount',
            key: 'completedCount',
            width: 120,
            align: 'center',
            render: (val) => <span className="text-emerald-600 font-semibold">{val}</span>,
        },
        {
            title: 'Tỷ lệ %',
            dataIndex: 'completionRate',
            key: 'completionRate',
            width: 140,
            align: 'center',
            render: (val) => (
                <Progress percent={val} size="small" strokeColor="#10B981" />
            ),
        },
        {
            title: 'Đã lập Phiếu nhận xét',
            dataIndex: 'bm04ReviewedCount',
            key: 'bm04ReviewedCount',
            width: 140,
            align: 'center',
            render: (val, record) => (
                <span className="font-semibold text-slate-700">
                    {val ?? 0}/{record.assignedCount ?? 0}
                </span>
            ),
        },
        {
            title: 'Đồng ý BV (Phiếu nhận xét)',
            dataIndex: 'bm04AgreedCount',
            key: 'bm04AgreedCount',
            width: 140,
            align: 'center',
            render: (val) => (
                <Tag color="cyan">{val ?? 0} SV</Tag>
            ),
        },
        {
            title: 'Điểm HĐ TB (BM05)',
            dataIndex: 'avgCouncilScore',
            key: 'avgCouncilScore',
            width: 150,
            align: 'center',
            render: (val) => (
                <span className="font-semibold text-slate-700">
                    {val !== null && val !== undefined ? Number(val).toFixed(2) : '—'}
                </span>
            ),
        },
    ];

    // Xác định mốc hao hụt lớn nhất trong phễu học vụ
    const funnelDropoffAnalysis = useMemo(() => {
        if (!funnel || funnel.length < 2) return null;
        let maxDrop = { stage: null, dropCount: 0, dropRate: 0 };

        for (let i = 1; i < funnel.length; i++) {
            const prev = funnel[i - 1];
            const curr = funnel[i];
            const drop = prev.count - curr.count;
            const dropPercent = prev.count > 0 ? Math.round((drop / prev.count) * 1000) / 10 : 0;

            if (drop > maxDrop.dropCount) {
                maxDrop = {
                    stage: curr.label,
                    dropCount: drop,
                    dropRate: dropPercent,
                };
            }
        }

        return maxDrop.dropCount > 0 ? maxDrop : null;
    }, [funnel]);

    return (
        <div className="space-y-5">
            <PageHeader
                icon={<BarChartOutlined />}
                accent="amber"
                title="Báo cáo & Thống kê Học vụ"
                subtitle="Trung tâm phân tích kết quả học vụ, phổ điểm, phễu tiến độ và khối lượng hướng dẫn tốt nghiệp"
                actions={
                    <>
                        <Button
                            icon={<ReloadOutlined />}
                            onClick={loadReportData}
                            loading={overviewQuery.isFetching || workloadQuery.isFetching}
                            disabled={!selectedSemesterId}
                        >
                            Làm mới
                        </Button>
                        <Button
                            type="primary"
                            icon={<DownloadOutlined />}
                            onClick={handleExportExcel}
                            loading={exporting}
                        >
                            Xuất Báo cáo Excel
                        </Button>
                    </>
                }
            />

            {/* Thanh bộ lọc học kỳ & chuyên ngành */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Phạm vi phân tích số liệu
                </div>
                <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
                    <Select
                        placeholder="Chọn học kỳ"
                        value={selectedSemesterId}
                        onChange={setSelectedSemesterId}
                        className="w-full sm:w-60"
                        options={semesters.map((s) => ({
                            value: s.id,
                            label: `${formatSemesterLabel(s)}${['ONGOING', 'REGISTRATION', 'DEFENSE'].includes(s.status) ? ' (Hiện tại)' : ''}`,
                        }))}
                    />

                    <Select
                        value={selectedMajor}
                        onChange={setSelectedMajor}
                        className="w-full sm:w-52"
                        options={[
                            { value: 'ALL', label: 'Tất cả chuyên ngành' },
                            ...availableMajors.map((m) => ({ value: m, label: m })),
                        ]}
                    />
                </div>
            </div>

            {/* 4 Thẻ KPI Tổng hợp */}
            <QueryPanel query={semestersQuery} empty={semesters.length === 0} />
            <QueryPanel query={overviewQuery}>
            <Row gutter={[16, 16]}>
                <Col xs={24} sm={12} lg={6}>
                    <Card size="small" className="h-full rounded-2xl border border-sky-200/80 bg-gradient-to-br from-sky-50/60 via-white to-white shadow-sm hover:shadow-md transition-shadow" styles={{ body: { padding: '16px 18px' } }}>
                        <div className="flex items-start justify-between gap-2">
                            <div>
                                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Tổng SV tham gia</div>
                                <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                                    {loading ? <Spin size="small" /> : kpis.totalStudents || 0}
                                </div>
                                <div className="text-xs text-slate-500 mt-1">
                                    Sinh viên đăng ký thực hiện đồ án
                                </div>
                            </div>
                            <div className="w-10 h-10 rounded-xl bg-sky-100/80 border border-sky-200/70 flex items-center justify-center shrink-0">
                                <UserOutlined className="text-sky-700 text-lg" />
                            </div>
                        </div>
                    </Card>
                </Col>

                <Col xs={24} sm={12} lg={6}>
                    <Card size="small" className="h-full rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/60 via-white to-white shadow-sm hover:shadow-md transition-shadow" styles={{ body: { padding: '16px 18px' } }}>
                        <div className="flex items-start justify-between gap-2">
                            <div>
                                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Tỷ lệ hoàn thành</div>
                                <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                                    {loading ? <Spin size="small" /> : `${kpis.completionRate ?? 0}%`}
                                </div>
                                <div className="text-xs text-slate-500 mt-1">
                                    {kpis.completedCount || 0} / {kpis.totalStudents || 0} sinh viên hoàn thành
                                </div>
                            </div>
                            <div className="w-10 h-10 rounded-xl bg-emerald-100/80 border border-emerald-200/70 flex items-center justify-center shrink-0">
                                <CheckCircleOutlined className="text-emerald-700 text-lg" />
                            </div>
                        </div>
                    </Card>
                </Col>

                <Col xs={24} sm={12} lg={6}>
                    <Card size="small" className="h-full rounded-2xl border border-teal-200/80 bg-gradient-to-br from-teal-50/60 via-white to-white shadow-sm hover:shadow-md transition-shadow" styles={{ body: { padding: '16px 18px' } }}>
                        <div className="flex items-start justify-between gap-2">
                            <div>
                                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Điểm trung bình Viện</div>
                                <div className="text-2xl font-bold text-teal-800 mt-1 tabular-nums">
                                    {loading ? <Spin size="small" /> : (kpis.averageScore !== undefined ? Number(kpis.averageScore).toFixed(2) : '0.00')}
                                </div>
                                <div className="text-xs text-slate-500 mt-1">
                                    Min: {kpis.minScore ?? 0} — Max: {kpis.maxScore ?? 0}
                                </div>
                            </div>
                            <div className="w-10 h-10 rounded-xl bg-teal-100/80 border border-teal-200/70 flex items-center justify-center shrink-0">
                                <BarChartOutlined className="text-teal-700 text-lg" />
                            </div>
                        </div>
                    </Card>
                </Col>

                <Col xs={24} sm={12} lg={6}>
                    <Card size="small" className="h-full rounded-2xl border border-amber-200/80 bg-gradient-to-br from-amber-50/60 via-white to-white shadow-sm hover:shadow-md transition-shadow" styles={{ body: { padding: '16px 18px' } }}>
                        <div className="flex items-start justify-between gap-2">
                            <div>
                                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Tỷ lệ Xuất sắc & Giỏi</div>
                                <div className="text-2xl font-bold text-amber-700 mt-1 tabular-nums">
                                    {loading ? <Spin size="small" /> : `${excellenceStats.rate}%`}
                                </div>
                                <div className="text-xs text-slate-500 mt-1">
                                    Xuất sắc: {excellenceStats.excellentCount} | Giỏi: {excellenceStats.goodCount}
                                </div>
                            </div>
                            <div className="w-10 h-10 rounded-xl bg-amber-100/80 border border-amber-200/70 flex items-center justify-center shrink-0">
                                <TrophyOutlined className="text-amber-700 text-lg" />
                            </div>
                        </div>
                    </Card>
                </Col>
            </Row>
            </QueryPanel>

            {/* Hệ thống 4 Tabs Chuyên Sâu */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5">
                <Tabs
                    defaultActiveKey="1"
                    items={[
                        {
                            key: '1',
                            label: 'Phổ điểm & Xếp loại',
                            children: overviewData ? (
                                <div className="space-y-6 pt-2">
                                    {/* Cặp Biểu đồ Trực quan: Histogram và Donut */}
                                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                        <GradeDistributionBarChart data={gradeDistribution} />
                                        <GradeDonutChart data={gradeDistribution} totalStudents={kpis.totalStudents || 0} />
                                    </div>

                                    {/* Thanh phân bổ phổ điểm trực quan */}
                                    <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                                        <div className="flex justify-between items-center mb-2">
                                            <h3 className="font-bold text-slate-700 text-sm uppercase tracking-wide">
                                                Thanh Phân Bổ Tỷ Lệ Xếp Loại Tốt Nghiệp Toàn Khóa
                                            </h3>
                                            <span className="text-xs text-slate-500">
                                                Tổng: {kpis.totalStudents || 0} sinh viên
                                            </span>
                                        </div>

                                        {/* Stacked Bar */}
                                        <div className="w-full h-7 rounded-lg overflow-hidden flex bg-slate-200 border border-slate-300">
                                            {gradeDistribution.map((item) => {
                                                if (!item.percent || item.percent <= 0) return null;
                                                return (
                                                    <Tooltip
                                                        key={item.grade}
                                                        title={`${item.label}: ${item.count} SV (${item.percent}%)`}
                                                    >
                                                        <div
                                                            style={{
                                                                width: `${item.percent}%`,
                                                                backgroundColor: item.color || GRADE_BAND_COLORS[item.grade],
                                                            }}
                                                            className="h-full flex items-center justify-center text-white text-xs font-bold transition-all hover:opacity-90 cursor-pointer"
                                                        >
                                                            {item.percent >= 8 ? `${item.percent}%` : ''}
                                                        </div>
                                                    </Tooltip>
                                                );
                                            })}
                                        </div>

                                        {/* Chú giải màu sắc */}
                                        <div className="flex flex-wrap gap-4 mt-3 pt-2 border-t border-slate-200 text-xs">
                                            {gradeDistribution.map((item) => (
                                                <div key={item.grade} className="flex items-center space-x-1.5">
                                                    <span
                                                        className="w-3 h-3 rounded-full"
                                                        style={{ backgroundColor: item.color || GRADE_BAND_COLORS[item.grade] }}
                                                    />
                                                    <span className="font-medium text-slate-700">{item.label}:</span>
                                                    <span className="font-bold text-slate-900">{item.count} SV ({item.percent}%)</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Bảng chi tiết phân loại */}
                                    <Table
                                        rowKey="grade"
                                        dataSource={gradeDistribution}
                                        columns={gradeColumns}
                                        pagination={false}
                                        locale={{ emptyText: <EmptyState /> }}
                                        loading={loading}
                                        bordered
                                        size="middle"
                                        scroll={{ x: 'max-content' }}
                                    />
                                </div>
                            ) : null,
                        },
                        {
                            key: '2',
                            label: 'Phễu tiến độ học vụ',
                            children: overviewData ? (
                                <div className="space-y-6 pt-2">
                                    {/* Cảnh báo hao hụt nếu có */}
                                    {funnelDropoffAnalysis && (
                                        <Alert
                                            type="warning"
                                            showIcon
                                            icon={<WarningOutlined />}
                                            title="Phát hiện điểm nghẽn học vụ"
                                            description={`Giai đoạn "${funnelDropoffAnalysis.stage}" ghi nhận mức độ hao hụt cao nhất với ${funnelDropoffAnalysis.dropCount} sinh viên không đạt yêu cầu (${funnelDropoffAnalysis.dropRate}% so với mốc trước). Cần chú ý rà soát chất lượng hướng dẫn và hồ sơ tại giai đoạn này.`}
                                            className="rounded-lg"
                                        />
                                    )}

                                    {/* Biểu đồ Dòng chảy Phễu 6 Mốc */}
                                    <FunnelFlowChart data={funnel} />

                                    {/* Hiển thị 6 giai đoạn phễu */}
                                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                        {funnel.map((stage, index) => {
                                            const prev = index > 0 ? funnel[index - 1] : null;
                                            const dropCount = prev ? prev.count - stage.count : 0;
                                            const dropRate = prev && prev.count > 0
                                                ? Math.round((dropCount / prev.count) * 1000) / 10
                                                : 0;

                                            return (
                                                <div
                                                    key={stage.step}
                                                    className="p-5 bg-slate-50 rounded-xl border border-slate-200 hover:border-teal-400 transition-all flex flex-col justify-between"
                                                >
                                                    <div>
                                                        <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
                                                            <span>Mốc {index + 1}</span>
                                                            <Tag color={index === funnel.length - 1 ? 'green' : 'blue'}>
                                                                {stage.step}
                                                            </Tag>
                                                        </div>
                                                        <h4 className="font-bold text-slate-800 text-base mt-2">
                                                            {stage.label}
                                                        </h4>
                                                    </div>

                                                    <div className="mt-4 pt-4 border-t border-slate-200">
                                                        <div className="flex justify-between items-baseline mb-1">
                                                            <span className="text-2xl font-black text-slate-800">
                                                                {stage.count} <span className="text-xs font-normal text-slate-500">sinh viên</span>
                                                            </span>
                                                            <span className="text-base font-bold text-teal-700">
                                                                {stage.rate}%
                                                            </span>
                                                        </div>

                                                        <Progress
                                                            percent={stage.rate}
                                                            strokeColor={index === funnel.length - 1 ? '#10B981' : '#0F766E'}
                                                            size="small"
                                                            showInfo={false}
                                                        />

                                                        {index > 0 && (
                                                            <div className="flex items-center justify-between text-xs text-slate-500 mt-2">
                                                                <span>Hao hụt so với mốc trước:</span>
                                                                {dropCount > 0 ? (
                                                                    <span className="text-red-500 font-semibold flex items-center space-x-1">
                                                                        <FallOutlined />
                                                                        <span>-{dropCount} SV (-{dropRate}%)</span>
                                                                    </span>
                                                                ) : (
                                                                    <span className="text-emerald-600 font-semibold flex items-center space-x-1">
                                                                        <RiseOutlined />
                                                                        <span>Giữ nguyên (100%)</span>
                                                                    </span>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            ) : null,
                        },
                        {
                            key: '3',
                            label: 'So sánh Chuyên ngành',
                            children: overviewData ? (
                                <div className="space-y-4 pt-2">
                                    <div className="flex justify-between items-center">
                                        <p className="text-slate-500 text-sm">
                                            Bảng thống kê đối sánh quy mô sinh viên, tỷ lệ hoàn thành đồ án và chất lượng điểm số giữa các chuyên ngành đào tạo
                                        </p>
                                    </div>

                                    {/* Biểu đồ Đối Sánh Chuyên Ngành Trực Quan */}
                                    <MajorComparisonChart data={majorsData} />

                                    <Table
                                        rowKey="major"
                                        dataSource={majorsData}
                                        columns={majorColumns}
                                        pagination={false}
                                        locale={{ emptyText: <EmptyState /> }}
                                        loading={loading}
                                        bordered
                                        size="middle"
                                        scroll={{ x: 'max-content' }}
                                    />
                                </div>
                            ) : null,
                        },
                        {
                            key: '4',
                            label: 'Tải GVHD & Kết quả BM05',
                            children: (
                                <QueryPanel query={workloadQuery} variant="table">
                                <div className="space-y-4 pt-2">
                                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                                        <p className="text-slate-500 text-sm">
                                            Theo dõi khối lượng hướng dẫn, trạng thái Phiếu nhận xét định tính và điểm Hội đồng bảo vệ BM05 đã công bố
                                        </p>
                                        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                                            <div className="w-full sm:w-72">
                                                <Input
                                                    prefix={<SearchOutlined className="text-slate-400" />}
                                                    placeholder="Tìm theo tên, email, bộ môn..."
                                                    value={lecturerSearch}
                                                    onChange={(e) => setLecturerSearch(e.target.value)}
                                                    allowClear
                                                />
                                            </div>
                                            <Button
                                                icon={<FileExcelOutlined />}
                                                loading={exportingWorkload}
                                                disabled={!selectedSemesterId}
                                                onClick={handleExportWorkloadExcel}
                                            >
                                                Xuất Excel tải GVHD
                                            </Button>
                                        </div>
                                    </div>

                                    <Table
                                        rowKey="lecturerId"
                                        dataSource={filteredWorkload}
                                        columns={workloadColumns}
                                        pagination={{ pageSize: 15, showTotal: (total) => `Tổng cộng ${total} giảng viên` }}
                                        locale={{ emptyText: <EmptyState /> }}
                                        loading={false}
                                        bordered
                                        size="middle"
                                        scroll={{ x: 'max-content' }}
                                    />
                                </div>
                                </QueryPanel>
                            ),
                        },
                    ]}
                />
            </div>
        </div>
    );
}
