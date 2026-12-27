import { useState, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
    Card,
    Tabs,
    Select,
    Space,
    Button,
    Badge,
    Empty,
    Typography,
    Result,
    Tag,
} from 'antd';
import {
    AuditOutlined,
    FileDoneOutlined,
    NotificationOutlined,
    TeamOutlined,
    ReloadOutlined,
    CalendarOutlined,
    ClockCircleOutlined,
    FolderOpenOutlined,
    RadarChartOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useQueryClient } from '@tanstack/react-query';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { topicDecisionKeys } from '../../queries/topicDecisionQueries';
import { getEffectivePermissions } from '../../auth/policyEvaluator';
import { useSemesters } from '../../queries/semesterQueries';
import { useInstituteOperations } from '../../queries/instituteOperationsQueries';
import ReviewQueue from '../../components/institute/ReviewQueue';
import DecisionQueue from '../../components/institute/DecisionQueue';
import PublicationQueue from '../../components/institute/PublicationQueue';
import AcademicDelegationDrawer from '../../components/institute/AcademicDelegationDrawer';
import ProgramDirectorRadarPanel from '../../components/institute/ProgramDirectorRadarPanel';
import ContentSkeleton from '../../components/common/ContentSkeleton';
import QueryErrorState from '../../components/common/QueryErrorState';
import DepartmentScopeBar from '../../components/common/DepartmentScopeBar';
import { formatSemesterLabel } from '../../utils/semesterDisplay';
import useMobileViewport from '../../hooks/useMobileViewport';
import useDepartmentScopeFilter, { extractItemDepartment } from '../../hooks/useDepartmentScopeFilter';

const { Title, Text } = Typography;

const TAB_CAPABILITIES = {
    review: [
        'VIEW_BM02_REVIEWS',
        'BM02_REVIEW',
        'BM02_DEPARTMENT_SIGN',
        'VIEW_CHECKPOINTS',
        'BM03_STOP_REVIEW',
        'BM04_REVIEW',
        'VIEW_BM04_EVALUATIONS',
        'BM04_REJECTION_REVIEW',
        'SIGNATURE_APPEAL_REVIEW',
    ],
    decisions: [
        'VIEW_TOPIC_ASSIGNMENT_DECISIONS',
        'VIEW_ASSIGNMENT_DECISIONS',
        'PROJECT_ASSIGNMENT_PUBLISH',
        'TOPIC_ASSIGNMENT_DECISION_ISSUE',
        'BM02A_FINAL_APPROVE',
        'TITLE_ADJUSTMENT_APPENDIX_ISSUE',
        'VIEW_CLEARANCE_CERTIFICATES',
        'CLEARANCE_CERTIFICATE_SIGN',
        'VIEW_DEFENSE_RESULTS_APPROVAL',
        'VIEW_DEFENSE_RESULT_APPROVALS',
        'DEFENSE_SCORE_VIEW',
        'DEFENSE_RESULT_APPROVE',
    ],
    publish: [
        'VIEW_DEFENSE_ASSIGNMENTS',
        'VIEW_COUNCIL_ASSIGNMENTS',
        'DEFENSE_COUNCIL_MANAGE',
        'VIEW_RESULT_PUBLICATIONS',
        'RESULT_PUBLICATION_PUBLISH',
    ],
    radar: [
        'PERMISSION_ASSIGN_ACADEMIC',
        'BM02_DEPARTMENT_SIGN',
        'VIEW_PROJECT_OVERSIGHT',
        'REPORT_VIEW',
    ],
};

const LEGACY_TAB_MAP = {
    bm02: 'review',
    bm02Queue: 'review',
    review: 'review',
    periods: 'decisions',
    decisions: 'decisions',
    publish: 'publish',
    radar: 'radar',
};

const STATUS_FILTER_OPTIONS = {
    review: [
        { value: 'ALL', label: 'Tất cả trạng thái' },
        { value: 'PENDING_REVIEW', label: 'Chờ thẩm định' },
        { value: 'PENDING_INSTITUTE_REVIEW', label: 'Chờ Viện thẩm định' },
        { value: 'EXCEPTION_REVIEW', label: 'Chờ ngoại lệ' },
        { value: 'STOP_REVIEW_PENDING', label: 'Chờ quyết định dừng' },
        { value: 'MORE_INFO_REQUIRED', label: 'Chờ bổ sung thông tin' },
        { value: 'SUBMITTED', label: 'Đã nộp khiếu nại' },
    ],
    decisions: [
        { value: 'ALL', label: 'Tất cả trạng thái' },
        { value: 'BM02_APPROVED', label: 'Chờ lập QĐ' },
        { value: 'DRAFT', label: 'Dự thảo' },
        { value: 'PENDING_DEPARTMENT_APPROVAL', label: 'Chờ duyệt Phiếu đề nghị điều chỉnh tên đề tài ĐATN' },
        { value: 'APPROVED_PENDING_APPENDIX', label: 'Chờ lập phụ lục' },
        { value: 'AWAITING_FINAL_APPROVAL', label: 'Chờ phê duyệt kết quả' },
    ],
    publish: [
        { value: 'ALL', label: 'Tất cả trạng thái' },
        { value: 'READY_TO_PUBLISH', label: 'Sẵn sàng công bố' },
        { value: 'RUBRIC_NOT_LOCKED', label: 'Chưa khóa tiêu chí chấm' },
        { value: 'APPROVED_PENDING_PUBLICATION', label: 'Chờ công bố' },
        { value: 'EVIDENCE_STALE', label: 'Minh chứng chưa đồng bộ' },
        { value: 'PUBLISHED', label: 'Đã công bố' },
    ],
};

function resolveMappedTab(rawTab) {
    if (!rawTab) return null;
    if (rawTab === 'delegations') return 'decisions';
    return LEGACY_TAB_MAP[rawTab] || null;
}

export default function InstituteOperationsPage() {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const [searchParams, setSearchParams] = useSearchParams();
    const { isMobile } = useMobileViewport();
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const {
        isProgramDirector,
        myDepartment,
        scopeMode,
        setScopeMode,
        matchesScope,
        isCrossDepartmentReadOnly,
    } = useDepartmentScopeFilter(user);

    const semestersQuery = useSemesters(scope);
    const semesters = useMemo(
        () => (Array.isArray(semestersQuery.data) ? semestersQuery.data : []),
        [semestersQuery.data]
    );

    const urlSemesterId = searchParams.get('semesterId');
    const [manualSemesterId, setManualSemesterId] = useState(null);
    const selectedSemesterId = useMemo(() => {
        if (urlSemesterId) {
            const parsed = Number(urlSemesterId);
            if (!Number.isNaN(parsed)) return parsed;
        }
        if (manualSemesterId) return manualSemesterId;
        const active = semesters.find((s) => s.status === 'ACTIVE') || semesters[0];
        return active?.id || null;
    }, [urlSemesterId, manualSemesterId, semesters]);

    const effectivePermissions = useMemo(
        () => getEffectivePermissions(user, { semesterId: selectedSemesterId || undefined }),
        [user, selectedSemesterId]
    );

    const allowedTabs = useMemo(() => {
        return ['review', 'decisions', 'publish', 'radar'].filter((tab) =>
            TAB_CAPABILITIES[tab].some((cap) => effectivePermissions.has(cap))
        );
    }, [effectivePermissions]);

    const canViewDelegations =
        effectivePermissions.has('VIEW_ACADEMIC_DELEGATIONS') ||
        effectivePermissions.has('PERMISSION_ASSIGN_ACADEMIC');
    const canAssignDelegations = effectivePermissions.has('PERMISSION_ASSIGN_ACADEMIC');
    const canPublishResults = effectivePermissions.has('RESULT_PUBLICATION_PUBLISH');
    const canViewPublications =
        canPublishResults || effectivePermissions.has('VIEW_RESULT_PUBLICATIONS');
    const canManageDecisions =
        effectivePermissions.has('TOPIC_ASSIGNMENT_DECISION_ISSUE') ||
        effectivePermissions.has('PROJECT_ASSIGNMENT_PUBLISH');
    const canViewRegistrations =
        effectivePermissions.has('VIEW_ASSIGNMENT_DECISIONS') ||
        effectivePermissions.has('VIEW_TOPIC_ASSIGNMENT_DECISIONS') ||
        effectivePermissions.has('VIEW_BM02_REVIEWS') ||
        effectivePermissions.has('SEMESTER_MANAGE');

    const rawTabParam = searchParams.get('tab');
    const mappedTab = resolveMappedTab(rawTabParam);
    const activeTab = useMemo(() => {
        if (mappedTab && allowedTabs.includes(mappedTab)) {
            return mappedTab;
        }
        return allowedTabs[0] || null;
    }, [mappedTab, allowedTabs]);

    const [statusFilter, setStatusFilter] = useState('ALL');
    const [page, setPage] = useState(1);
    const delegationsDrawerOpen = rawTabParam === 'delegations' && canViewDelegations;

    const selectedKind = searchParams.get('kind') || null;
    const selectedResourceId = searchParams.get('resourceId') || searchParams.get('registrationId') || null;

    const operationsTabForQuery = activeTab === 'radar'
        ? (allowedTabs.find((t) => t !== 'radar') || 'review')
        : (activeTab || 'review');

    const canFetchOperations =
        Boolean(activeTab) &&
        allowedTabs.some((t) => t !== 'radar') &&
        (Boolean(selectedSemesterId) || (semestersQuery.isFetched && semesters.length === 0));

    const operationsQuery = useInstituteOperations(
        scope,
        {
            tab: operationsTabForQuery,
            semesterId: selectedSemesterId,
            status: statusFilter,
            page,
            pageSize: 20,
        },
        {
            enabled: canFetchOperations,
        }
    );

    const handleTabChange = (nextTab) => {
        if (!allowedTabs.includes(nextTab)) return;
        setStatusFilter('ALL');
        setPage(1);
        const nextParams = new URLSearchParams(searchParams);
        nextParams.set('tab', nextTab);
        nextParams.delete('kind');
        nextParams.delete('resourceId');
        setSearchParams(nextParams);
    };

    const handleSemesterChange = (nextSemesterId) => {
        setManualSemesterId(nextSemesterId);
        setStatusFilter('ALL');
        setPage(1);
        const nextParams = new URLSearchParams(searchParams);
        if (nextSemesterId) {
            nextParams.set('semesterId', String(nextSemesterId));
        } else {
            nextParams.delete('semesterId');
        }
        setSearchParams(nextParams);
    };

    const handleOpenDelegations = () => {
        if (!canViewDelegations) return;
        const nextParams = new URLSearchParams(searchParams);
        nextParams.set('tab', 'delegations');
        setSearchParams(nextParams);
    };

    const handleCloseDelegations = () => {
        if (searchParams.get('tab') === 'delegations') {
            const nextParams = new URLSearchParams(searchParams);
            nextParams.set('tab', activeTab || 'decisions');
            setSearchParams(nextParams);
        }
    };

    const queueData = operationsQuery.data;
    const rawItems = useMemo(
        () => (Array.isArray(queueData?.items) ? queueData.items : []),
        [queueData]
    );
    const items = useMemo(
        () => rawItems.filter((item) => matchesScope(extractItemDepartment(item))),
        [rawItems, matchesScope]
    );
    const rawCounts = queueData?.counts || { review: 0, decisions: 0, publish: 0 };
    const counts = useMemo(() => {
        if (!queueData || !['review', 'decisions', 'publish'].includes(activeTab)) {
            return rawCounts;
        }
        return {
            ...rawCounts,
            [activeTab]: items.length,
        };
    }, [queueData, rawCounts, activeTab, items.length]);
    const pagination = queueData?.pagination || null;
    const currentSemester = semesters.find((s) => s.id === (queueData?.semester?.id || selectedSemesterId));

    if (allowedTabs.length === 0) {
        return (
            <Result
                status="403"
                title="Không có quyền truy cập"
                subTitle="Bạn chưa được cấp quyền thao tác trên Trung tâm Điều hành học vụ."
            />
        );
    }

    const tabItems = [
        allowedTabs.includes('review') && {
            key: 'review',
            label: (
                <Space size={6}>
                    <AuditOutlined />
                    <span>Thẩm định</span>
                    <Badge count={counts.review} showZero color="#0f766e" />
                </Space>
            ),
        },
        allowedTabs.includes('decisions') && {
            key: 'decisions',
            label: (
                <Space size={6}>
                    <FileDoneOutlined />
                    <span>Quyết định</span>
                    <Badge count={counts.decisions} showZero color="#0284c7" />
                </Space>
            ),
        },
        allowedTabs.includes('publish') && {
            key: 'publish',
            label: (
                <Space size={6}>
                    <NotificationOutlined />
                    <span>Công bố</span>
                    <Badge count={counts.publish} showZero color="#7c3aed" />
                </Space>
            ),
        },
        allowedTabs.includes('radar') && {
            key: 'radar',
            label: (
                <Space size={6}>
                    <RadarChartOutlined />
                    <span>Giám sát &amp; Phân bổ GVHD</span>
                </Space>
            ),
        },
    ].filter(Boolean);

    const renderQueueBody = () => {
        if (activeTab === 'radar') {
            return (
                <ProgramDirectorRadarPanel
                    semesterId={selectedSemesterId}
                    scopeMode={scopeMode}
                />
            );
        }
        if (operationsQuery.isPending) {
            return <ContentSkeleton variant="table" rows={5} />;
        }
        if (operationsQuery.isError) {
            return (
                <QueryErrorState
                    error={operationsQuery.error}
                    onRetry={() => operationsQuery.refetch()}
                    retrying={operationsQuery.isFetching}
                />
            );
        }
        if (items.length === 0 && activeTab !== 'publish' && activeTab !== 'decisions') {
            return (
                <div className="py-10">
                    <Empty description="Không có hồ sơ nào cần xử lý trong hàng đợi." />
                </div>
            );
        }

        if (activeTab === 'review') {
            return (
                <ReviewQueue
                    scope={scope}
                    items={items}
                    loading={operationsQuery.isFetching}
                    pagination={pagination}
                    onPageChange={setPage}
                    selectedKind={selectedKind}
                    selectedResourceId={selectedResourceId}
                    isCrossDepartmentReadOnly={
                        scopeMode === 'ALL' ? isCrossDepartmentReadOnly : () => false
                    }
                />
            );
        }

        if (activeTab === 'decisions') {
            const resolvedSemester = currentSemester || queueData?.semester || null;
            return (
                <DecisionQueue
                    scope={scope}
                    semester={resolvedSemester}
                    semesterId={resolvedSemester?.id || selectedSemesterId}
                    currentUser={user}
                    canManageDecisions={canManageDecisions}
                    canViewRegistrations={canViewRegistrations}
                    items={items}
                    loading={operationsQuery.isFetching}
                    pagination={pagination}
                    onPageChange={setPage}
                    selectedKind={selectedKind}
                    selectedResourceId={selectedResourceId}
                    isCrossDepartmentReadOnly={
                        scopeMode === 'ALL' ? isCrossDepartmentReadOnly : () => false
                    }
                />
            );
        }

        return (
            <PublicationQueue
                scope={scope}
                semesterId={queueData?.semester?.id || selectedSemesterId}
                semesterName={currentSemester?.name || queueData?.semester?.name}
                items={items}
                loading={operationsQuery.isFetching}
                pagination={pagination}
                onPageChange={setPage}
                selectedKind={selectedKind}
                selectedResourceId={selectedResourceId}
                canViewPublications={canViewPublications}
                canPublishResults={canPublishResults}
                isCrossDepartmentReadOnly={
                    scopeMode === 'ALL' ? isCrossDepartmentReadOnly : () => false
                }
            />
        );
    };

    const kpiCards = [
        allowedTabs.includes('review') && {
            key: 'review',
            title: 'Thẩm định hồ sơ',
            subtitle: 'Đơn đăng ký, dừng đề tài & khiếu nại',
            count: counts.review ?? 0,
            icon: <AuditOutlined />,
            iconClasses: 'bg-teal-100 text-teal-700',
            activeRing: 'border-teal-500 ring-2 ring-teal-500/20 bg-teal-50/30',
            numberClass: 'text-teal-700',
        },
        allowedTabs.includes('decisions') && {
            key: 'decisions',
            title: 'Quyết định & Phê duyệt',
            subtitle: 'Ban hành QĐ, phụ lục & kết quả',
            count: counts.decisions ?? 0,
            icon: <FileDoneOutlined />,
            iconClasses: 'bg-sky-100 text-sky-700',
            activeRing: 'border-sky-500 ring-2 ring-sky-500/20 bg-sky-50/30',
            numberClass: 'text-sky-700',
        },
        allowedTabs.includes('publish') && {
            key: 'publish',
            title: 'Công bố & Phát hành',
            subtitle: 'Danh sách bảo vệ & điểm chính thức',
            count: counts.publish ?? 0,
            icon: <NotificationOutlined />,
            iconClasses: 'bg-violet-100 text-violet-700',
            activeRing: 'border-violet-500 ring-2 ring-violet-500/20 bg-violet-50/30',
            numberClass: 'text-violet-700',
        },
    ].filter(Boolean);

    const statusFilterSelect = (
        <Select
            aria-label="Lọc trạng thái"
            size={isMobile ? 'large' : 'middle'}
            className={isMobile ? 'w-full' : undefined}
            style={isMobile ? { width: '100%' } : { minWidth: 210 }}
            value={statusFilter}
            onChange={(val) => {
                setStatusFilter(val);
                setPage(1);
            }}
            options={STATUS_FILTER_OPTIONS[activeTab] || STATUS_FILTER_OPTIONS.review}
        />
    );

    return (
        <div className="space-y-4 sm:space-y-5">
            {/* Executive Header */}
            <Card className="overflow-hidden rounded-2xl border-slate-200/80 shadow-sm" styles={{ body: { padding: 0 } }}>
                <div className="h-1.5 w-full bg-gradient-to-r from-teal-700 via-teal-500 to-emerald-500" />
                <div className="p-4 sm:p-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="space-y-1.5 min-w-0">
                        <Title level={3} className="!mb-0 !text-slate-900">
                            Điều hành học vụ
                        </Title>
                        <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
                            <Tag color="teal" icon={<CalendarOutlined />} className="m-0 font-semibold border-teal-200 bg-teal-50 text-teal-800 max-w-full whitespace-normal">
                                Đợt: {currentSemester?.name || queueData?.semester?.name || 'Đang tải...'}
                            </Tag>
                            {queueData?.generatedAt && (
                                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                    <ClockCircleOutlined />
                                    Cập nhật lúc {dayjs(queueData.generatedAt).format('HH:mm:ss DD/MM/YYYY')}
                                </span>
                            )}
                        </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full lg:w-auto">
                        <Select
                            aria-label="Chọn học kỳ"
                            size={isMobile ? 'large' : 'middle'}
                            className="w-full sm:w-auto"
                            style={isMobile ? { width: '100%' } : { minWidth: 220 }}
                            value={selectedSemesterId || undefined}
                            placeholder="Chọn học kỳ"
                            loading={semestersQuery.isPending}
                            onChange={handleSemesterChange}
                            options={semesters.map((s) => ({
                                value: s.id,
                                label: formatSemesterLabel(s),
                            }))}
                        />
                        <div className="flex flex-wrap items-center gap-2">
                            {canViewDelegations && (
                                <Button
                                    icon={<TeamOutlined />}
                                    onClick={handleOpenDelegations}
                                    className="min-h-[40px] sm:min-h-0 flex-1 sm:flex-none"
                                >
                                    Ủy quyền chuyên môn
                                </Button>
                            )}
                            {effectivePermissions.has('ARCHIVE_ACADEMIC_AFFAIRS_REVIEW') && (
                                <Button
                                    icon={<FolderOpenOutlined />}
                                    onClick={() => navigate('/admin/oversight?tab=archival')}
                                    className="min-h-[40px] sm:min-h-0 flex-1 sm:flex-none"
                                >
                                    Kho lưu chiểu
                                </Button>
                            )}
                            <Button
                                icon={<ReloadOutlined />}
                                loading={operationsQuery.isFetching}
                                disabled={!canFetchOperations && activeTab !== 'radar'}
                                className="min-h-[40px] sm:min-h-0 flex-1 sm:flex-none"
                                onClick={() => {
                                    if (canFetchOperations) {
                                        operationsQuery.refetch();
                                        queryClient.invalidateQueries({ queryKey: topicDecisionKeys.all });
                                    }
                                    queryClient.invalidateQueries({
                                        queryKey: ['dashboard', 'program-director-radar'],
                                    });
                                }}
                            >
                                Làm mới
                            </Button>
                        </div>
                    </div>
                </div>
            </Card>

            <DepartmentScopeBar
                isProgramDirector={isProgramDirector}
                myDepartment={myDepartment}
                scopeMode={scopeMode}
                onScopeModeChange={setScopeMode}
                scope={scope}
                semesterId={queueData?.semester?.id || selectedSemesterId}
                semesterName={currentSemester?.name || queueData?.semester?.name}
            />

            {/* Interactive 3-Card KPI Strip */}
            {kpiCards.length > 0 && (
                <div className={`grid grid-cols-1 gap-3 sm:gap-4 ${kpiCards.length === 2 ? 'md:grid-cols-2' : kpiCards.length >= 3 ? 'md:grid-cols-3' : ''}`}>
                    {kpiCards.map((kpi) => {
                        const isActive = activeTab === kpi.key;
                        return (
                            <button
                                key={kpi.key}
                                type="button"
                                onClick={() => handleTabChange(kpi.key)}
                                className={`min-h-[40px] w-full text-left rounded-2xl border p-4 transition-all duration-200 cursor-pointer bg-white shadow-sm hover:-translate-y-0.5 hover:shadow-md ${
                                    isActive
                                        ? kpi.activeRing
                                        : 'border-slate-200/80 hover:border-slate-300'
                                }`}
                            >
                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0 space-y-1">
                                        <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                                            {kpi.title}
                                        </div>
                                        <div className={`text-2xl font-bold font-mono tabular-nums ${kpi.numberClass}`}>
                                            {kpi.count}
                                        </div>
                                        <div className="text-xs text-slate-500 truncate">
                                            {kpi.subtitle}
                                        </div>
                                    </div>
                                    <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg ${kpi.iconClasses}`}>
                                        {kpi.icon}
                                    </div>
                                </div>
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Main Operations Workspace */}
            <Card
                className="rounded-2xl border-slate-200/80 shadow-sm"
                styles={{ body: isMobile ? { padding: '12px' } : undefined }}
            >
                <Tabs
                    activeKey={activeTab}
                    onChange={handleTabChange}
                    items={tabItems}
                    tabBarExtraContent={
                        isMobile || activeTab === 'radar'
                            ? undefined
                            : { right: statusFilterSelect }
                    }
                />
                {isMobile && activeTab !== 'radar' && <div className="mb-3">{statusFilterSelect}</div>}
                {renderQueueBody()}
            </Card>

            <AcademicDelegationDrawer
                open={delegationsDrawerOpen}
                onClose={handleCloseDelegations}
                scope={scope}
                semesterId={queueData?.semester?.id || selectedSemesterId}
                canViewDelegations={canViewDelegations}
                canAssignDelegations={canAssignDelegations}
            />
        </div>
    );
}
