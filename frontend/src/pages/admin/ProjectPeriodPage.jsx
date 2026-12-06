import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
    Alert,
    Badge,
    Button,
    DatePicker,
    Form,
    Input,
    Modal,
    Popconfirm,
    Select,
    Space,
    Table,
    Tabs,
    Tag,
    message,
} from 'antd';
import {
    ArrowRightOutlined,
    AuditOutlined,
    BookOutlined,
    CalendarOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    DeleteOutlined,
    FileDoneOutlined,
    PlusOutlined,
    ReloadOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';

import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { useSemesters } from '../../queries/semesterQueries';
import {
    usePeriodRegistrations,
    usePeriodTopics,
    usePublicLecturers,
} from '../../queries/periodQueries';
import { useDelegationMutation, useDelegations } from '../../queries/delegationQueries';
import QueryPanel from '../../components/common/QueryPanel';
import {
    buildSemesterCode,
    extractSemesterMeta,
    formatSemesterLabel,
} from '../../utils/semesterDisplay';
import {
    GRANTABLE_CAPABILITIES,
    buildPeriodMilestones,
    statusConfig,
} from '../../components/periods/periodUtils';
import PeriodTimeline from '../../components/periods/PeriodTimeline';
import PeriodFormModal from '../../components/periods/PeriodFormModal';

const EMPTY_LIST = [];

function PeriodCard({ period, onSelect }) {
    const isCompleted = period.status === 'COMPLETED';
    const cfg = statusConfig[period.status] || statusConfig.UPCOMING;
    const topAccentMap = {
        UPCOMING: 'bg-amber-400',
        REGISTRATION: 'bg-sky-500',
        ONGOING: 'bg-[#0F766E]',
        DEFENSE: 'bg-purple-600',
        COMPLETED: 'bg-slate-400',
    };
    const topAccent = topAccentMap[period.status] || 'bg-[#0F766E]';

    const handleKeyDown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(period);
        }
    };

    return (
        <div
            role="button"
            tabIndex={0}
            aria-label={`Mở chi tiết đợt ${period.name}`}
            onClick={() => onSelect(period)}
            onKeyDown={handleKeyDown}
            className={`group relative overflow-hidden bg-white rounded-2xl border border-slate-200/90 shadow-xs hover:shadow-md hover:border-teal-400/90 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] focus-visible:ring-offset-2 ${
                isCompleted ? 'opacity-85 bg-slate-50/40' : ''
            }`}
        >
            <div className={`h-1 w-full ${topAccent}`} />
            <div className="p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-6">
                {/* Period Identity */}
                <div className="w-full xl:w-72 shrink-0 space-y-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold border ${cfg.tw}`}>
                            {cfg.label}
                        </span>
                        {period.projectName && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/90">
                                <BookOutlined className="text-[11px]" aria-hidden="true" />
                                <span>{period.projectName}</span>
                            </span>
                        )}
                        {period.registrationOpen && (
                            <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                Đang mở ĐK
                            </span>
                        )}
                    </div>
                    <h4 className="text-base font-black text-slate-900 leading-snug group-hover:text-[#0F766E] transition-colors">
                        {period.name}
                    </h4>
                    <p className="text-xs text-slate-500 font-mono font-medium">Mã đợt: {period.code}</p>
                    {period.decisionPublishedAt && (
                        <div className="text-[11px] text-purple-700 font-medium flex items-center gap-1">
                            <ClockCircleOutlined />
                            <span>Công bố QĐ: {dayjs(period.decisionPublishedAt).format('DD/MM/YYYY HH:mm')}</span>
                        </div>
                    )}
                </div>

                {/* Progress Steps Timeline */}
                <div className="flex-1 w-full overflow-x-auto py-2">
                    <PeriodTimeline milestones={period.milestones} status={period.status} />
                </div>

                {/* Concise Stats & Detail Indicator */}
                <div className="w-full xl:w-52 shrink-0 flex xl:flex-col items-center xl:items-end justify-between xl:justify-center gap-2.5 pt-3 xl:pt-0 border-t xl:border-t-0 border-slate-100">
                    {period.status === 'UPCOMING' ? (
                        <p className="text-xs text-slate-500 italic font-medium m-0">Chưa mở đợt</p>
                    ) : isCompleted ? (
                        <p className="text-xs text-slate-500 italic font-medium m-0">Đã kết thúc &amp; lưu trữ</p>
                    ) : (
                        <div className="flex items-center gap-2 text-xs bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200/80 tabular-nums">
                            <span className="text-slate-600">
                                <strong className="font-mono text-slate-900">{period.topics}</strong> đề tài
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="text-slate-600">
                                <strong className="font-mono text-[#0F766E]">{period.students}</strong> SV
                            </span>
                        </div>
                    )}

                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F766E] group-hover:translate-x-0.5 transition-transform">
                        <span>Xem chi tiết</span>
                        <ArrowRightOutlined aria-hidden="true" />
                    </span>
                </div>
            </div>
        </div>
    );
}

function ProjectPeriodPage() {
    const { user } = useAuthStore();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const isAdmin = user?.role === 'ADMIN';

    const userPermissions = useMemo(() => user?.permissions || [], [user?.permissions]);
    const canManageSemester = useMemo(
        () => isAdmin || userPermissions.includes('SEMESTER_MANAGE'),
        [isAdmin, userPermissions]
    );
    const canViewDelegations = useMemo(
        () =>
            userPermissions.includes('VIEW_ACADEMIC_DELEGATIONS') ||
            userPermissions.includes('PERMISSION_ASSIGN_ACADEMIC'),
        [userPermissions]
    );
    const canAssignAcademic = useMemo(
        () => userPermissions.includes('PERMISSION_ASSIGN_ACADEMIC'),
        [userPermissions]
    );

    const scope = queryKeys.scope(user);
    const semestersQuery = useSemesters(scope);
    const topicsQuery = usePeriodTopics(scope);
    const registrationsQuery = usePeriodRegistrations(scope, { asInstituteDirector: 'true' });
    const delegationsQuery = useDelegations(scope, canViewDelegations);
    const lecturersQuery = usePublicLecturers(
        scope,
        { department: user?.department || undefined },
        canAssignAcademic
    );
    const delegationMutation = useDelegationMutation(scope);

    const loading = semestersQuery.isPending;
    const delegations = delegationsQuery.data || EMPTY_LIST;
    const delegationsLoading = delegationsQuery.isFetching;
    const departmentLecturers = useMemo(
        () => (lecturersQuery.data || EMPTY_LIST).filter((lec) => lec.id !== user?.id),
        [lecturersQuery.data, user?.id]
    );

    const periods = useMemo(() => {
        const topicData = topicsQuery.data || EMPTY_LIST;
        const registrationData = registrationsQuery.data || EMPTY_LIST;
        const topicsBySemester = topicData.reduce((acc, topic) => {
            acc[topic.semesterId] = (acc[topic.semesterId] || 0) + 1;
            return acc;
        }, {});

        const studentsBySemester = registrationData.reduce((acc, registration) => {
            acc[registration.semesterId] = (acc[registration.semesterId] || 0) + 1;
            return acc;
        }, {});

        return (semestersQuery.data || EMPTY_LIST).map((semester) => {
            const meta = extractSemesterMeta(semester);
            return {
                ...meta,
                projectName: meta.projectName,
                key: semester.id.toString(),
                id: semester.id,
                name: formatSemesterLabel(semester),
                code:
                    semester.code ||
                    buildSemesterCode({
                        projectCode: 'DATN',
                        term: meta.term,
                        academicYear: meta.academicYear,
                    }),
                status: semester.status,
                registrationOpen:
                    typeof semester.registrationOpen === 'boolean' ? semester.registrationOpen : true,
                decisionPublishedAt: semester.decisionPublishedAt || null,
                topics: topicsQuery.data ? topicsBySemester[semester.id] || 0 : '—',
                students: registrationsQuery.data ? studentsBySemester[semester.id] || 0 : '—',
                milestones: buildPeriodMilestones(semester),
                rawData: semester,
            };
        });
    }, [semestersQuery.data, topicsQuery.data, registrationsQuery.data]);

    // Backward-compatible redirect for ?semesterId=...&openDecisions=true or ?tab=decisions
    useEffect(() => {
        const openDecisions = searchParams.get('openDecisions') === 'true';
        const semesterIdParam = searchParams.get('semesterId');
        const tabParam = searchParams.get('tab');

        if (openDecisions && semesterIdParam) {
            navigate(`/admin/project-periods/${semesterIdParam}?tab=decisions`, { replace: true });
            return;
        }

        if (tabParam === 'decisions' && periods.length > 0) {
            const target =
                (semesterIdParam && periods.find((p) => String(p.id) === String(semesterIdParam))) ||
                periods.find((p) => p.status === 'ONGOING' || p.status === 'REGISTRATION') ||
                periods[0];
            if (target) {
                navigate(`/admin/project-periods/${target.id}?tab=decisions`, { replace: true });
            }
        }
    }, [searchParams, periods, navigate]);

    // Navigation Tabs state
    const [activeTab, setActiveTab] = useState(() => {
        const tabParam = searchParams.get('tab');
        if (tabParam === 'delegations' && canViewDelegations) return 'delegations';
        return 'periods';
    });

    useEffect(() => {
        const tabParam = searchParams.get('tab');
        if (tabParam === 'delegations' && canViewDelegations) {
            setActiveTab('delegations');
        } else {
            setActiveTab('periods');
        }
    }, [searchParams, canViewDelegations]);

    const handleTabChange = (key) => {
        setActiveTab(key);
        if (key === 'delegations') {
            setSearchParams({ tab: 'delegations' });
        } else {
            setSearchParams({});
        }
    };

    // Shared create period modal
    const [createModalOpen, setCreateModalOpen] = useState(false);

    // Academic Delegation modal
    const [delegationModalOpen, setDelegationModalOpen] = useState(false);
    const [delegationSubmitting, setDelegationSubmitting] = useState(false);
    const [delegationForm] = Form.useForm();

    const fetchSemesters = () =>
        Promise.all([semestersQuery.refetch(), topicsQuery.refetch(), registrationsQuery.refetch()]);

    const handleSubmitCreateDelegation = async (values) => {
        setDelegationSubmitting(true);
        try {
            const fromDate = values.dateRange[0]?.startOf
                ? values.dateRange[0].startOf('day')
                : values.dateRange[0];
            const toDate = values.dateRange[1]?.endOf
                ? values.dateRange[1].endOf('day')
                : values.dateRange[1];
            const payload = {
                delegateeId: values.delegateeId,
                capabilityCode: values.capabilityCode,
                semesterId: values.semesterId || undefined,
                effectiveFrom: fromDate.toISOString(),
                effectiveTo: toDate.toISOString(),
                reason: values.reason?.trim(),
            };
            const idempotencyKey =
                typeof crypto !== 'undefined' && crypto.randomUUID
                    ? crypto.randomUUID()
                    : `delegation-${Date.now()}`;
            const res = await delegationMutation.mutateAsync({
                action: 'createDelegation',
                args: [payload, idempotencyKey],
            });
            if (res?.success) {
                message.success('Ủy quyền chuyên môn thành công');
                setDelegationModalOpen(false);
                delegationForm.resetFields();
            } else {
                message.error(res?.message || 'Không thể tạo ủy quyền chuyên môn');
            }
        } catch (error) {
            message.error(error?.message || 'Lỗi khi tạo ủy quyền chuyên môn');
        } finally {
            setDelegationSubmitting(false);
        }
    };

    const handleRevokeDelegation = async (id) => {
        try {
            const res = await delegationMutation.mutateAsync({
                action: 'revokeDelegation',
                args: [id],
            });
            if (res?.success) {
                message.success('Thu hồi ủy quyền thành công');
            } else {
                message.error(res?.message || 'Không thể thu hồi ủy quyền');
            }
        } catch (error) {
            message.error(error?.message || 'Lỗi khi thu hồi ủy quyền');
        }
    };

    const activeCount = useMemo(
        () => periods.filter((p) => ['ONGOING', 'REGISTRATION', 'DEFENSE'].includes(p.status)).length,
        [periods]
    );
    const upcomingCount = useMemo(
        () => periods.filter((p) => p.status === 'UPCOMING').length,
        [periods]
    );
    const completedCount = useMemo(
        () => periods.filter((p) => p.status === 'COMPLETED').length,
        [periods]
    );
    const highlightedPeriod = useMemo(
        () =>
            periods.find((p) => ['ONGOING', 'REGISTRATION', 'DEFENSE'].includes(p.status)) ||
            periods[0] ||
            null,
        [periods]
    );
    const activeDelegationsCount = useMemo(
        () => delegations.filter((d) => d.status === 'ACTIVE').length,
        [delegations]
    );

    return (
        <QueryPanel query={semestersQuery}>
            <div className="space-y-5 pb-6">
                {/* Page Header */}
                <div className="flex flex-wrap items-end justify-between gap-3 pb-3 border-b border-slate-200/80">
                    <div>
                        <h1 className="h1">
                            {canManageSemester ? 'Quản lý Đợt Đồ án & Học kỳ Học vụ' : 'Đợt Đồ án & Ban hành Quyết định'}
                        </h1>
                        <p className="text-xs text-slate-600 mt-1">
                            Chọn một đợt đồ án để xem tổng quan tiến độ, cấu hình mốc thời gian, ban hành quyết định và quản lý nhân sự.
                        </p>
                    </div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                        <Button icon={<ReloadOutlined />} onClick={fetchSemesters}>
                            Làm mới
                        </Button>
                        {canManageSemester && (
                            <Button
                                type="primary"
                                icon={<PlusOutlined />}
                                onClick={() => setCreateModalOpen(true)}
                                className="!bg-[#0F766E] hover:!bg-[#115E59] font-semibold"
                            >
                                Khởi tạo Đợt Đồ án mới
                            </Button>
                        )}
                    </div>
                </div>

                {/* 4 Bento KPI Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs flex items-start justify-between gap-3">
                        <div>
                            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                Tổng số đợt đồ án
                            </div>
                            <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1.5 tabular-nums">
                                {periods.length}
                            </div>
                            <div className="text-xs text-slate-500 mt-1">Toàn bộ các khóa học vụ</div>
                        </div>
                        <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center text-lg shrink-0">
                            <CalendarOutlined aria-hidden="true" />
                        </div>
                    </div>

                    <div className="bg-gradient-to-br from-teal-50/70 to-white rounded-2xl border border-teal-200/90 p-4 shadow-xs flex items-start justify-between gap-3">
                        <div>
                            <div className="text-[11px] font-bold uppercase tracking-wider text-teal-800/80">
                                Đợt đang hoạt động
                            </div>
                            <div className="text-2xl font-extrabold font-mono text-[#0F766E] mt-1.5 tabular-nums">
                                {activeCount}
                            </div>
                            <div className="text-xs text-teal-700 font-medium mt-1">
                                Đang mở ĐK, thực hiện hoặc bảo vệ
                            </div>
                        </div>
                        <div className="w-10 h-10 rounded-xl bg-teal-100 text-[#0F766E] flex items-center justify-center text-lg shrink-0">
                            <CheckCircleOutlined aria-hidden="true" />
                        </div>
                    </div>

                    <div className="bg-gradient-to-br from-amber-50/60 to-white rounded-2xl border border-amber-200/90 p-4 shadow-xs flex items-start justify-between gap-3">
                        <div>
                            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-800/80">
                                Sắp tới / Đã kết thúc
                            </div>
                            <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1.5 tabular-nums">
                                {upcomingCount} <span className="text-sm font-normal text-slate-400">/</span>{' '}
                                {completedCount}
                            </div>
                            <div className="text-xs text-slate-500 mt-1">Đợt sắp mở &amp; đợt đã lưu trữ</div>
                        </div>
                        <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center text-lg shrink-0">
                            <ClockCircleOutlined aria-hidden="true" />
                        </div>
                    </div>

                    <div className="bg-gradient-to-br from-sky-50/60 to-white rounded-2xl border border-sky-200/90 p-4 shadow-xs flex items-start justify-between gap-3">
                        <div>
                            <div className="text-[11px] font-bold uppercase tracking-wider text-sky-800/80">
                                Quy mô đợt hiện hành
                            </div>
                            <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1.5 tabular-nums">
                                {highlightedPeriod
                                    ? `${highlightedPeriod.topics} · ${highlightedPeriod.students}`
                                    : '0 · 0'}
                            </div>
                            <div className="text-xs text-slate-500 mt-1 truncate max-w-[190px]">
                                {highlightedPeriod
                                    ? `${highlightedPeriod.topics} đề tài · ${highlightedPeriod.students} SV đã ĐK`
                                    : 'Chưa có đợt đồ án'}
                            </div>
                        </div>
                        <div className="w-10 h-10 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center text-lg shrink-0">
                            <FileDoneOutlined aria-hidden="true" />
                        </div>
                    </div>
                </div>

                {/* Navigation Tabs: Danh sách Đợt đồ án & Ủy quyền chuyên môn */}
                <Tabs
                    activeKey={activeTab}
                    onChange={handleTabChange}
                    type="card"
                    className="project-period-tabs"
                    items={[
                        {
                            key: 'periods',
                            label: (
                                <span className="flex items-center gap-2 font-medium px-1">
                                    <CalendarOutlined />
                                    <span>Danh sách Đợt Đồ Án</span>
                                </span>
                            ),
                            children: (
                                <div className="space-y-4 pt-1">
                                    <div className="flex items-center justify-between pb-1">
                                        <h3 className="text-base font-bold text-slate-900 m-0">
                                            Các Đợt Đồ Án Học Vụ
                                        </h3>
                                        <span className="text-xs text-slate-500 font-mono font-semibold tabular-nums">
                                            Tổng cộng: {periods.length} đợt
                                        </span>
                                    </div>

                                    <QueryPanel query={topicsQuery}>
                                        <QueryPanel query={registrationsQuery}>
                                            <div className="space-y-4 min-h-[160px]">
                                                {periods.length === 0 && !loading ? (
                                                    <div className="relative overflow-hidden rounded-2xl border border-dashed border-teal-300/90 bg-gradient-to-br from-teal-50/70 via-white to-slate-50 p-8 shadow-xs">
                                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                                            <div className="flex items-start gap-4">
                                                                <div className="w-12 h-12 rounded-2xl bg-teal-100/80 border border-teal-200 flex items-center justify-center text-[#0F766E] text-xl shrink-0">
                                                                    <CalendarOutlined aria-hidden="true" />
                                                                </div>
                                                                <div className="space-y-1">
                                                                    <h4 className="text-sm font-bold text-slate-900">
                                                                        Chưa có đợt đồ án nào được khởi tạo
                                                                    </h4>
                                                                    <p className="text-xs text-slate-600 max-w-xl leading-relaxed">
                                                                        Tạo đợt đồ án đầu tiên để thiết lập lịch trình học vụ, mở cổng đăng ký và gán sinh viên, giảng viên tham gia.
                                                                    </p>
                                                                </div>
                                                            </div>
                                                            {canManageSemester && (
                                                                <Button
                                                                    type="primary"
                                                                    icon={<PlusOutlined />}
                                                                    onClick={() => setCreateModalOpen(true)}
                                                                    className="!bg-[#0F766E] hover:!bg-[#115E59] font-semibold shrink-0 self-start sm:self-center"
                                                                >
                                                                    Tạo đợt đầu tiên
                                                                </Button>
                                                            )}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    periods.map((period) => (
                                                        <PeriodCard
                                                            key={period.key}
                                                            period={period}
                                                            onSelect={(p) =>
                                                                navigate(`/admin/project-periods/${p.id}`)
                                                            }
                                                        />
                                                    ))
                                                )}
                                            </div>
                                        </QueryPanel>
                                    </QueryPanel>
                                </div>
                            ),
                        },
                        ...(canViewDelegations
                            ? [
                                  {
                                      key: 'delegations',
                                      label: (
                                          <span className="flex items-center gap-2 font-medium px-1">
                                              <AuditOutlined />
                                              <span>Ủy quyền chuyên môn</span>
                                              {activeDelegationsCount > 0 && (
                                                  <Badge count={activeDelegationsCount} overflowCount={99} />
                                              )}
                                          </span>
                                      ),
                                      children: (
                                          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 space-y-4">
                                              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                                                  <div>
                                                      <h3 className="text-base font-bold text-slate-900 m-0">
                                                          Danh Sách Ủy Quyền Chuyên Môn Học Thuật
                                                      </h3>
                                                      <p className="text-xs text-slate-500 mt-0.5 m-0">
                                                          Ủy quyền quyền thẩm định và chấm điểm đồ án cho giảng viên cùng khoa/viện theo chuẩn phân quyền hai tầng.
                                                      </p>
                                                  </div>
                                                  <Space wrap>
                                                      <Button
                                                          icon={<ReloadOutlined />}
                                                          onClick={() => delegationsQuery.refetch()}
                                                          loading={delegationsLoading}
                                                      >
                                                          Làm mới
                                                      </Button>
                                                      {canAssignAcademic && (
                                                          <Button
                                                              type="primary"
                                                              icon={<PlusOutlined />}
                                                              className="!bg-[#0F766E] hover:!bg-[#115E59] font-medium"
                                                              onClick={() => {
                                                                  delegationForm.resetFields();
                                                                  setDelegationModalOpen(true);
                                                              }}
                                                          >
                                                              Tạo ủy quyền mới
                                                          </Button>
                                                      )}
                                                  </Space>
                                              </div>

                                              <QueryPanel query={delegationsQuery}>
                                                  <Table
                                                      dataSource={delegations}
                                                      rowKey="id"
                                                      loading={delegationsLoading}
                                                      scroll={{ x: 'max-content' }}
                                                      pagination={{ pageSize: 10, showSizeChanger: false }}
                                                      locale={{
                                                          emptyText: 'Chưa có bản ghi ủy quyền chuyên môn nào.',
                                                      }}
                                                      columns={[
                                                          {
                                                              title: 'Người được ủy quyền',
                                                              key: 'delegatee',
                                                              width: 220,
                                                              render: (_, record) => (
                                                                  <div>
                                                                      <div className="font-semibold text-slate-900">
                                                                          {record.delegatee?.fullName || '—'}
                                                                      </div>
                                                                      <div className="text-xs text-slate-500">
                                                                          {record.delegatee?.code ||
                                                                              record.delegatee?.email ||
                                                                              ''}
                                                                          {record.delegatee?.department
                                                                              ? ` • Khoa ${record.delegatee.department}`
                                                                              : ''}
                                                                      </div>
                                                                  </div>
                                                              ),
                                                          },
                                                          {
                                                              title: 'Quyền ủy quyền',
                                                              dataIndex: 'capabilityCode',
                                                              key: 'capabilityCode',
                                                              width: 210,
                                                              render: (code) => {
                                                                  const capConfig = {
                                                                      OUTLINE_REVIEW: {
                                                                          label: 'Thẩm định đề cương',
                                                                          color: 'cyan',
                                                                      },
                                                                      BM02_REVIEW: {
                                                                          label: 'Duyệt đơn đăng ký đề tài',
                                                                          color: 'blue',
                                                                      },
                                                                      DEFENSE_SCORE_SUBMIT: {
                                                                          label: 'Chấm điểm bảo vệ',
                                                                          color: 'purple',
                                                                      },
                                                                      DEFENSE_RESULT_APPROVE: {
                                                                          label: 'Duyệt kết quả bảo vệ',
                                                                          color: 'magenta',
                                                                      },
                                                                  };
                                                                  const conf = capConfig[code] || {
                                                                      label: code,
                                                                      color: 'default',
                                                                  };
                                                                  return (
                                                                      <div>
                                                                          <Tag color={conf.color}>{conf.label}</Tag>
                                                                          <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                                                                              {code}
                                                                          </div>
                                                                      </div>
                                                                  );
                                                              },
                                                          },
                                                          {
                                                              title: 'Phạm vi học kỳ',
                                                              key: 'semester',
                                                              width: 150,
                                                              render: (_, record) =>
                                                                  record.semester?.name || <Tag>Toàn viện</Tag>,
                                                          },
                                                          {
                                                              title: 'Thời hạn hiệu lực',
                                                              key: 'period',
                                                              width: 190,
                                                              render: (_, record) => (
                                                                  <div className="text-xs font-mono">
                                                                      <div>
                                                                          Từ:{' '}
                                                                          {dayjs(record.effectiveFrom).format(
                                                                              'DD/MM/YYYY'
                                                                          )}
                                                                      </div>
                                                                      <div>
                                                                          Đến:{' '}
                                                                          {dayjs(record.effectiveTo).format(
                                                                              'DD/MM/YYYY'
                                                                          )}
                                                                      </div>
                                                                  </div>
                                                              ),
                                                          },
                                                          {
                                                              title: 'Lý do ủy quyền',
                                                              dataIndex: 'reason',
                                                              key: 'reason',
                                                              render: (reason) => (
                                                                  <span className="text-xs text-slate-700 italic">
                                                                      {reason || '—'}
                                                                  </span>
                                                              ),
                                                          },
                                                          {
                                                              title: 'Người ủy quyền',
                                                              key: 'delegator',
                                                              width: 160,
                                                              render: (_, record) => (
                                                                  <div className="text-xs">
                                                                      <div className="font-medium text-slate-800">
                                                                          {record.delegator?.fullName || '—'}
                                                                      </div>
                                                                      <div className="text-slate-400">
                                                                          {record.delegator?.code || ''}
                                                                      </div>
                                                                  </div>
                                                              ),
                                                          },
                                                          {
                                                              title: 'Trạng thái',
                                                              dataIndex: 'status',
                                                              key: 'status',
                                                              width: 120,
                                                              align: 'center',
                                                              render: (status) => {
                                                                  const statusMap = {
                                                                      ACTIVE: { label: 'Đang hiệu lực', color: 'green' },
                                                                      REVOKED: { label: 'Đã thu hồi', color: 'volcano' },
                                                                      EXPIRED: { label: 'Hết hạn', color: 'default' },
                                                                  };
                                                                  const conf = statusMap[status] || {
                                                                      label: status,
                                                                      color: 'default',
                                                                  };
                                                                  return <Tag color={conf.color}>{conf.label}</Tag>;
                                                              },
                                                          },
                                                          {
                                                              title: 'Thao tác',
                                                              key: 'action',
                                                              width: 110,
                                                              align: 'center',
                                                              render: (_, record) => {
                                                                  if (record.status !== 'ACTIVE' || !canAssignAcademic) {
                                                                      return (
                                                                          <span className="text-slate-400 text-xs">—</span>
                                                                      );
                                                                  }
                                                                  return (
                                                                      <Popconfirm
                                                                          title="Thu hồi ủy quyền"
                                                                          description="Bạn có chắc chắn muốn thu hồi ủy quyền này ngay lập tức?"
                                                                          onConfirm={() =>
                                                                              handleRevokeDelegation(record.id)
                                                                          }
                                                                          okText="Thu hồi"
                                                                          cancelText="Hủy"
                                                                          okButtonProps={{ danger: true }}
                                                                      >
                                                                          <Button
                                                                              danger
                                                                              size="small"
                                                                              icon={<DeleteOutlined />}
                                                                          >
                                                                              Thu hồi
                                                                          </Button>
                                                                      </Popconfirm>
                                                                  );
                                                              },
                                                          },
                                                      ]}
                                                  />
                                              </QueryPanel>
                                          </div>
                                      ),
                                  },
                              ]
                            : []),
                    ]}
                />

                {/* Modal Khởi tạo Đợt đồ án mới dùng chung */}
                <PeriodFormModal
                    open={createModalOpen}
                    mode="add"
                    scope={scope}
                    onClose={() => setCreateModalOpen(false)}
                />

                {/* Modal Tạo Ủy Quyền Chuyên Môn */}
                <Modal
                    title="Tạo Ủy Quyền Chuyên Môn Học Thuật"
                    open={delegationModalOpen}
                    onCancel={() => setDelegationModalOpen(false)}
                    footer={null}
                    centered
                    width={620}
                    destroyOnHidden
                >
                    <QueryPanel query={lecturersQuery}>
                        <div className="mb-4">
                            <Alert
                                type="info"
                                showIcon
                                message="Chính sách ủy quyền chuyên môn"
                                description="Việc ủy quyền chỉ áp dụng cho giảng viên thuộc cùng khoa/viện và có hiệu lực trong khoảng thời gian xác định. Mọi hành động được thực hiện qua ủy quyền sẽ ghi nhận đầy đủ Audit Log."
                            />
                        </div>

                        <Form
                            form={delegationForm}
                            layout="vertical"
                            onFinish={handleSubmitCreateDelegation}
                            initialValues={{
                                dateRange: [dayjs(), dayjs().add(30, 'day')],
                            }}
                        >
                            <Form.Item
                                name="delegateeId"
                                label="Giảng viên nhận ủy quyền"
                                rules={[{ required: true, message: 'Vui lòng chọn giảng viên nhận ủy quyền' }]}
                            >
                                <Select
                                    aria-label="Chọn giảng viên nhận ủy quyền"
                                    placeholder={`Chọn giảng viên cùng khoa ${
                                        user?.department ? `(${user.department})` : ''
                                    }`}
                                    showSearch
                                    optionFilterProp="label"
                                    options={departmentLecturers.map((lec) => ({
                                        value: lec.id,
                                        label: `${lec.fullName} (${lec.code || lec.email})${
                                            lec.department ? ` - Khoa ${lec.department}` : ''
                                        }`,
                                    }))}
                                />
                            </Form.Item>

                            <Form.Item
                                name="capabilityCode"
                                label="Quyền chuyên môn"
                                rules={[{ required: true, message: 'Vui lòng chọn quyền ủy quyền' }]}
                            >
                                <Select
                                    aria-label="Chọn quyền chuyên môn ủy quyền"
                                    placeholder="Chọn quyền chuyên môn ủy quyền"
                                    options={GRANTABLE_CAPABILITIES}
                                />
                            </Form.Item>

                            <Form.Item name="semesterId" label="Phạm vi Đợt đồ án / Học kỳ (Tùy chọn)">
                                <Select
                                    aria-label="Chọn phạm vi đợt đồ án ủy quyền"
                                    allowClear
                                    placeholder="Tất cả đợt đồ án thuộc khoa/viện"
                                    options={periods.map((p) => ({ value: p.id, label: p.name }))}
                                />
                            </Form.Item>

                            <Form.Item
                                name="dateRange"
                                label="Thời hạn hiệu lực ủy quyền"
                                rules={[{ required: true, message: 'Vui lòng chọn thời hạn ủy quyền' }]}
                            >
                                <DatePicker.RangePicker
                                    style={{ width: '100%' }}
                                    format="DD/MM/YYYY"
                                    placeholder={['Ngày bắt đầu', 'Ngày hết hạn']}
                                />
                            </Form.Item>

                            <Form.Item
                                name="reason"
                                label="Lý do ủy quyền"
                                rules={[{ required: true, message: 'Vui lòng nhập lý do ủy quyền' }]}
                            >
                                <Input.TextArea
                                    rows={3}
                                    placeholder="Nhập lý do ủy quyền chuyên môn (VD: Đi công tác, phân công nhiệm vụ phụ trách đợt...)"
                                />
                            </Form.Item>

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                                <Button
                                    onClick={() => setDelegationModalOpen(false)}
                                    disabled={delegationSubmitting}
                                >
                                    Hủy
                                </Button>
                                <Button
                                    type="primary"
                                    htmlType="submit"
                                    icon={<CheckCircleOutlined />}
                                    loading={delegationSubmitting}
                                    className="!bg-[#0F766E] hover:!bg-[#115E59]"
                                >
                                    Xác nhận ủy quyền
                                </Button>
                            </div>
                        </Form>
                    </QueryPanel>
                </Modal>
            </div>
        </QueryPanel>
    );
}

export default ProjectPeriodPage;
