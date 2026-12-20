import { useSemesters } from '../../queries/semesterQueries';
import { useProjectCatalogs, useEnrollments, useEnrollmentAudit, useEnrollmentMutation, useAvailableStudents } from '../../queries/enrollmentQueries';
import { useLecturerAssignments } from '../../queries/lecturerAssignmentQueries';
import { queryKeys } from '../../query/queryKeys';
import QueryPanel from '../../components/common/QueryPanel';
import EmptyState from '../../components/common/EmptyState';
import PageHeader from '../../components/common/PageHeader';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, Form, message, Modal, Popconfirm, Select, Table, Tag, Tabs } from 'antd';
import {
    CalendarOutlined,
    DownloadOutlined,
    UserAddOutlined,
    DeleteOutlined,
    DashboardOutlined,
    TeamOutlined,
    UserOutlined,
    UserSwitchOutlined,
    UserDeleteOutlined,
    FilterOutlined,
    ReloadOutlined,
    UploadOutlined,
} from '@ant-design/icons';

import AuthorizedAction from '../../components/common/AuthorizedAction';
import { getEffectivePermissions, canPerformFeatureAction } from '../../auth/policyEvaluator';
import projectEnrollmentService from '../../services/projectEnrollmentService';

import useAuthStore from '../../stores/authStore';
import { extractProjectNameFromSemester, formatSemesterLabel } from '../../utils/semesterDisplay';
import CoordinationOverviewTab from '../../components/coordination/CoordinationOverviewTab';
import LecturerAssignmentTab from '../../components/coordination/LecturerAssignmentTab';
import AdvisorAssignmentTab from '../../components/coordination/AdvisorAssignmentTab';
import SemesterOptOutTab from '../../components/coordination/SemesterOptOutTab';
import BulkAssignRosterModal from '../../components/coordination/BulkAssignRosterModal';
import EnrollmentExcelImportModal from '../../components/enrollments/EnrollmentExcelImportModal';

const EMPTY_LIST = [];

export function ProjectEnrollmentPage({ embeddedSemesterId = null } = {}) {
    const navigate = useNavigate();
    const { roundId } = useParams();
    const [searchParams, setSearchParams] = useSearchParams();
    const user = useAuthStore((state) => state.user);

    const parsedEmbeddedSemesterId = embeddedSemesterId !== null && embeddedSemesterId !== undefined
        ? Number(embeddedSemesterId)
        : null;
    const isEmbedded = Number.isInteger(parsedEmbeddedSemesterId) && parsedEmbeddedSemesterId > 0;

    // Tab-level RBAC
    const canAccessLecturers = useMemo(() => {
        if (!user) return false;
        const perms = getEffectivePermissions(user);
        return (
            perms.has('PERMISSION_ASSIGN_ACADEMIC') ||
            perms.has('MENTOR_ASSIGN') ||
            perms.has('ENROLLMENT_MANAGE')
        );
    }, [user]);

    const canAccessOverview = useMemo(() => {
        if (!user) return false;
        const perms = getEffectivePermissions(user);
        return (
            perms.has('VIEW_PROJECT_ENROLLMENTS') ||
            perms.has('PERMISSION_ASSIGN_ACADEMIC') ||
            perms.has('MENTOR_ASSIGN')
        );
    }, [user]);

    const canAccessStudents = useMemo(() => {
        if (!user) return false;
        const perms = getEffectivePermissions(user);
        return (
            perms.has('VIEW_PROJECT_ENROLLMENTS') ||
            perms.has('ENROLLMENT_MANAGE') ||
            perms.has('PROJECT_CATALOG_MANAGE')
        );
    }, [user]);

    // Active tab state from local state (embedded) or URL/permissions (standalone)
    const rawTab = searchParams.get('tab');
    const defaultTab = canAccessOverview ? 'overview' : (canAccessStudents ? 'students' : 'lecturers');
    const [embeddedActiveTab, setEmbeddedActiveTab] = useState(defaultTab);
    const isEmbeddedTabPermitted =
        (embeddedActiveTab === 'overview' && canAccessOverview) ||
        (embeddedActiveTab === 'students' && canAccessStudents) ||
        (embeddedActiveTab === 'lecturers' && canAccessLecturers) ||
        (embeddedActiveTab === 'advisor-assignments' && (canAccessLecturers || canAccessStudents)) ||
        (embeddedActiveTab === 'opt-outs' && (canAccessStudents || canAccessLecturers));
    const validTabKeys = ['overview', 'students', 'lecturers', 'advisor-assignments', 'opt-outs'];
    const activeTab = isEmbedded
        ? (isEmbeddedTabPermitted ? embeddedActiveTab : defaultTab)
        : ((rawTab && validTabKeys.includes(rawTab)) ? rawTab : defaultTab);

    const handleTabChange = (newTab) => {
        if (isEmbedded) {
            setEmbeddedActiveTab(newTab);
            return;
        }
        const next = new URLSearchParams(searchParams);
        next.set('tab', newTab);
        setSearchParams(next, { replace: true });
    };

    // Filters (Semester & Catalog)
    const [filterSemesterIdState, setFilterSemesterIdState] = useState(() => {
        if (isEmbedded) return parsedEmbeddedSemesterId;
        if (roundId) return Number(roundId);
        const qSem = searchParams.get('semesterId');
        return qSem ? Number(qSem) : null;
    });
    const filterSemesterId = isEmbedded ? parsedEmbeddedSemesterId : filterSemesterIdState;

    const [filterCatalogId, setFilterCatalogId] = useState(() => {
        if (isEmbedded) return null;
        const qCat = searchParams.get('projectCatalogId');
        return qCat ? Number(qCat) : null;
    });

    // Student tab state
    const [saving, setSaving] = useState(false);
    const [selectedStudentIds, setSelectedStudentIds] = useState([]);
    const [showAssignPanel, setShowAssignPanel] = useState(false);
    const [bulkRosterOpen, setBulkRosterOpen] = useState(false);
    const [importModalOpen, setImportModalOpen] = useState(false);
    const [exporting, setExporting] = useState(false);

    // Audit state
    const [fixing, setFixing] = useState(false);
    const [topicFixModalOpen, setTopicFixModalOpen] = useState(false);
    const [topicToFix, setTopicToFix] = useState(null);
    const [topicFixCatalogId, setTopicFixCatalogId] = useState(null);

    const [form] = Form.useForm();

    // Sync state with URL params (standalone mode only)
    const updateFilterSemester = (id) => {
        if (isEmbedded) return;
        setFilterSemesterIdState(id);
        form.setFieldsValue({ semesterId: id });
        const next = new URLSearchParams(searchParams);
        if (id && !roundId) next.set('semesterId', id);
        else next.delete('semesterId');
        setSearchParams(next, { replace: true });
    };

    const updateFilterCatalog = (id) => {
        setFilterCatalogId(id);
        form.setFieldsValue({ projectCatalogId: id });
        if (isEmbedded) return;
        const next = new URLSearchParams(searchParams);
        if (id) next.set('projectCatalogId', id);
        else next.delete('projectCatalogId');
        setSearchParams(next, { replace: true });
    };

    const scope = queryKeys.scope(user);
    const semestersQuery = useSemesters(scope);
    const catalogsQuery = useProjectCatalogs(scope);
    const availableStudentsQuery = useAvailableStudents(
        scope,
        { semesterId: filterSemesterId, projectCatalogId: filterCatalogId || undefined },
        canAccessStudents && showAssignPanel && Boolean(filterSemesterId)
    );
    const availableStudents = availableStudentsQuery.data || EMPTY_LIST;
    const loadingAvailableStudents = availableStudentsQuery.isFetching;
    const semesters = semestersQuery.data || EMPTY_LIST;
    const catalogs = catalogsQuery.data || EMPTY_LIST;
    const enrollmentFilters = { semesterId: filterSemesterId };
    if (filterCatalogId) enrollmentFilters.projectCatalogId = filterCatalogId;
    const canFetchStudentData = canAccessStudents && Boolean(filterSemesterId);
    const rowsQuery = useEnrollments(scope, enrollmentFilters, canFetchStudentData);
    const rows = rowsQuery.data || EMPTY_LIST;
    const loading = rowsQuery.isFetching;
    const auditQuery = useEnrollmentAudit(scope, filterSemesterId, canFetchStudentData);
    const audit = auditQuery.data || { enrolledWithoutTopicRegistration: [], topicsMissingProjectCatalog: [], registrationsRuleMismatch: [] };
    const auditLoading = auditQuery.isFetching;
    const fetchAudit = () => (canFetchStudentData ? auditQuery.refetch() : Promise.resolve());
    const enrollmentMutation = useEnrollmentMutation(scope, filterSemesterId);
    const lecturerAssignmentsQuery = useLecturerAssignments(
        scope,
        { semesterId: filterSemesterId, projectCatalogId: filterCatalogId || undefined },
        canAccessLecturers && Boolean(filterSemesterId)
    );
    const assignedLecturersCount = lecturerAssignmentsQuery.data?.length ?? 0;
    useEffect(() => {
        if (isEmbedded) {
            form.setFieldsValue({ semesterId: parsedEmbeddedSemesterId });
            return;
        }
        if (filterSemesterId || !semesters.length) return;
        const matched = roundId ? semesters.find(s => s.id === Number(roundId)) : semesters.find(s => ['REGISTRATION', 'ONGOING', 'DEFENSE'].includes(s.status));
        const selectedId = matched?.id || semesters[0]?.id;
        setFilterSemesterIdState(selectedId);
        form.setFieldsValue({ semesterId: selectedId });
    }, [isEmbedded, parsedEmbeddedSemesterId, filterSemesterId, semesters, roundId, form]);

    useEffect(() => {
        if (!catalogs.length) return;
        if (isEmbedded) {
            const currentSemester = semesters.find((s) => Number(s.id) === parsedEmbeddedSemesterId);
            const semesterProjectName = currentSemester
                ? extractProjectNameFromSemester(currentSemester).toLowerCase()
                : '';
            const matchedCatalog = semesterProjectName
                ? catalogs.find((c) => String(c?.name || '').trim().toLowerCase() === semesterProjectName)
                : null;
            const resolvedCatalogId = matchedCatalog?.id || catalogs[0]?.id || null;
            if (resolvedCatalogId && filterCatalogId !== resolvedCatalogId) {
                setFilterCatalogId(resolvedCatalogId);
            }
            if (resolvedCatalogId) {
                form.setFieldsValue({ projectCatalogId: resolvedCatalogId });
            }
            return;
        }
        const defaultCatId = filterCatalogId || catalogs[0]?.id;
        if (catalogs.length === 1 && !filterCatalogId) {
            setFilterCatalogId(defaultCatId);
        }
        if (defaultCatId && !form.getFieldValue('projectCatalogId')) {
            form.setFieldsValue({ projectCatalogId: defaultCatId });
        }
    }, [isEmbedded, parsedEmbeddedSemesterId, semesters, catalogs, filterCatalogId, form]);

    useEffect(() => {
        if (showAssignPanel) {
            const semId = form.getFieldValue('semesterId') || filterSemesterId || semesters[0]?.id;
            const catId = form.getFieldValue('projectCatalogId') || filterCatalogId || catalogs[0]?.id;
            form.setFieldsValue({
                semesterId: semId,
                projectCatalogId: catId,
            });
        }
    }, [showAssignPanel, filterSemesterId, filterCatalogId, semesters, catalogs, form]);

    // Student Operations
    const handleExport = async () => {
        try {
            setExporting(true);
            message.loading({ content: 'Đang chuẩn bị file Excel...', key: 'export-enrollment' });
            await projectEnrollmentService.exportEnrollmentsExcel({
                semesterId: filterSemesterId || undefined,
                projectCatalogId: filterCatalogId || undefined,
            });
            message.success({ content: 'Xuất danh sách gán đồ án thành công!', key: 'export-enrollment' });
        } catch (error) {
            message.error({ content: error?.message || 'Lỗi khi xuất file Excel', key: 'export-enrollment' });
        } finally {
            setExporting(false);
        }
    };

    const handleAssignSingle = async (values) => {
        if (!values.studentId) {
            message.warning('Vui lòng chọn 1 sinh viên');
            return;
        }
        setSaving(true);
        try {
            const res = await enrollmentMutation.mutateAsync({ action: 'createEnrollment', args: [{
                semesterId: values.semesterId || filterSemesterId,
                projectCatalogId: values.projectCatalogId || filterCatalogId || catalogs[0]?.id,
                studentId: values.studentId,
            }] });
            if (res.success) {
                message.success('Gán môn đồ án thành công');
                form.setFieldsValue({ studentId: null });
            }
        } catch (error) {
            message.error(error?.message || 'Lỗi khi gán môn đồ án');
        } finally {
            setSaving(false);
        }
    };

    const handleAssignBulk = async (overrideStudentIds = null) => {
        const targetSemesterId = form.getFieldValue('semesterId') || filterSemesterId;
        const targetCatalogId = form.getFieldValue('projectCatalogId') || filterCatalogId || catalogs[0]?.id;
        const targetIds = Array.isArray(overrideStudentIds) ? overrideStudentIds : selectedStudentIds;

        if (!targetSemesterId || !targetCatalogId) {
            message.warning('Vui lòng chọn đợt đồ án và loại đồ án');
            return;
        }

        if (!targetIds.length) {
            message.warning('Vui lòng chọn ít nhất 1 sinh viên để gán');
            return;
        }

        setSaving(true);
        try {
            const res = await enrollmentMutation.mutateAsync({ action: 'bulkAssign', args: [{
                semesterId: targetSemesterId,
                projectCatalogId: targetCatalogId,
                studentIds: targetIds,
            }] });
            if (res.success) {
                message.success(`Đã gán ${res.data?.created || targetIds.length} sinh viên`);
                setSelectedStudentIds([]);
            }
        } catch (error) {
            message.error(error?.message || 'Lỗi khi gán hàng loạt');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id) => {
        try {
            const res = await enrollmentMutation.mutateAsync({ action: 'deleteEnrollment', args: [id] });
            if (res.success) {
                message.success('Đã xóa gán môn đồ án');
            }
        } catch (error) {
            message.error(error?.message || 'Lỗi khi xóa gán');
        }
    };

    const handleFixTopicCatalog = async () => {
        if (!topicToFix?.id || !topicFixCatalogId) {
            message.warning('Vui lòng chọn Loại đồ án cần gán');
            return;
        }
        setFixing(true);
        try {
            const res = await enrollmentMutation.mutateAsync({ action: 'updateTopic', args: [topicToFix.id, { projectCatalogId: topicFixCatalogId }] });
            if (res.success) {
                message.success('Đã cập nhật Loại đồ án cho đề tài');
                setTopicFixModalOpen(false);
                setTopicToFix(null);
                setTopicFixCatalogId(null);
            }
        } catch (error) {
            message.error(error?.message || 'Không thể cập nhật đề tài');
        } finally {
            setFixing(false);
        }
    };

    const semesterOptions = useMemo(
        () => semesters.map((s) => ({ value: s.id, label: formatSemesterLabel(s) })),
        [semesters]
    );

    const catalogOptions = useMemo(
        () => catalogs.map((c) => ({ value: c.id, label: `${c.code} - ${c.name}` })),
        [catalogs]
    );

    const studentOptions = useMemo(() => {
        const existingStudentIds = new Set(rows.map((r) => r.studentId));
        return availableStudents
            .filter((s) => !s.accountRestricted && (!filterCatalogId || !existingStudentIds.has(s.id)))
            .map((s) => {
                const resolvedMajor = s.major || s.studentProfile?.major || s.department;
                return {
                    value: s.id,
                    label: `${s.fullName} (${s.code || 'Chưa có mã'})${resolvedMajor ? ` - ${resolvedMajor}` : ''}`,
                    raw: s,
                };
            });
    }, [availableStudents, rows, filterCatalogId]);

    const bulkStudentItems = useMemo(
        () => studentOptions.map((o) => o.raw).filter(Boolean),
        [studentOptions]
    );

    const studentColumns = [
        {
            title: 'Sinh viên',
            key: 'student',
            render: (_, row) => (
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-800 flex items-center justify-center font-bold text-xs shrink-0 border border-teal-100">
                        {row.student?.fullName?.[0]?.toUpperCase() || 'S'}
                    </div>
                    <div className="min-w-0">
                        <div className="font-bold text-slate-900 text-sm truncate">
                            {row.student?.fullName || 'Chưa có tên'}
                        </div>
                        <div className="text-xs text-slate-600 font-mono font-medium">
                            {row.student?.code || 'Chưa có mã'}
                        </div>
                    </div>
                </div>
            ),
        },
        {
            title: 'Đợt đồ án',
            key: 'semester',
            render: (_, row) => <span className="text-xs font-semibold text-slate-700">{row.semester?.name || 'N/A'}</span>,
        },
        {
            title: 'Loại đồ án',
            key: 'projectCatalog',
            render: (_, row) => (
                <Tag color="blue" className="font-semibold text-xs">
                    {row.projectCatalog?.name || 'N/A'}
                </Tag>
            ),
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            width: 130,
            align: 'center',
            render: (status) => (
                status === 'ACTIVE'
                    ? <Tag color="green" className="font-semibold text-[11px] px-2.5 py-0.5 rounded-full">Đang hiệu lực</Tag>
                    : <Tag color="default" className="text-[11px] px-2.5 py-0.5 rounded-full">Đã hủy</Tag>
            ),
        },
        ...(canPerformFeatureAction(user, 'project-enrollments', 'manageEnrollment')
            ? [
                {
                    title: 'Hành động',
                    key: 'actions',
                    width: 90,
                    align: 'center',
                    render: (_, row) => (
                        <Popconfirm
                            title="Gỡ sinh viên này khỏi đợt đồ án?"
                            description="Sinh viên sẽ không còn trong danh sách đủ điều kiện đăng ký đợt này."
                            onConfirm={() => handleDelete(row.id)}
                            okText="Gỡ"
                            cancelText="Hủy"
                            okButtonProps={{ danger: true }}
                        >
                            <Button
                                danger
                                type="text"
                                size="small"
                                icon={<DeleteOutlined />}
                                aria-label="Gỡ sinh viên khỏi đợt đồ án"
                                title="Gỡ sinh viên khỏi đợt đồ án"
                            />
                        </Popconfirm>
                    ),
                },
            ]
            : []),
    ];

    // Tab Items definition with RBAC Guards
    const tabItems = [
        canAccessOverview && {
            key: 'overview',
            label: (
                <span className="flex items-center gap-1.5 font-semibold text-sm">
                    <DashboardOutlined /> Tổng quan đợt
                </span>
            ),
            children: (
                <CoordinationOverviewTab
                    semesterId={filterSemesterId}
                    projectCatalogId={filterCatalogId}
                    semesters={semesters}
                    catalogs={catalogs}
                    onNavigateTab={handleTabChange}
                />
            ),
        },
        canAccessStudents && {
            key: 'students',
            label: (
                <span className="flex items-center gap-1.5 font-semibold text-sm">
                    <TeamOutlined /> Sinh viên ({rowsQuery.data ? rows.length : '—'})
                </span>
            ),
            children: (
                <QueryPanel query={rowsQuery}>
                <div className="space-y-4">
                    {/* Student Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200/90 shadow-xs">
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                                Danh sách ({rows.length} sinh viên)
                            </span>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <Button
                                icon={<ReloadOutlined />}
                                loading={rowsQuery.isFetching}
                                disabled={!canFetchStudentData}
                                onClick={() => {
                                    if (!canFetchStudentData) return;
                                    rowsQuery.refetch();
                                    auditQuery.refetch();
                                }}
                            >
                                Làm mới
                            </Button>
                            <AuthorizedAction feature="project-enrollments" action="manageEnrollment">
                                <Button
                                    type={showAssignPanel ? 'primary' : 'default'}
                                    icon={<UserAddOutlined />}
                                    onClick={() => setShowAssignPanel((prev) => !prev)}
                                >
                                    {showAssignPanel ? 'Ẩn form gán' : 'Gán sinh viên vào đợt'}
                                </Button>
                            </AuthorizedAction>
                            <AuthorizedAction feature="project-enrollments" action="manageEnrollment">
                                <Button
                                    icon={<UploadOutlined />}
                                    disabled={!filterSemesterId}
                                    onClick={() => setImportModalOpen(true)}
                                >
                                    Import Excel
                                </Button>
                            </AuthorizedAction>
                            <Button
                                icon={<DownloadOutlined />}
                                onClick={handleExport}
                                loading={exporting}
                            >
                                Xuất Excel
                            </Button>
                        </div>
                    </div>

                    {/* Manual Assign Panel (Expandable) */}
                    {showAssignPanel && (
                        <QueryPanel query={availableStudentsQuery}>
                        <div className="bg-white rounded-lg border border-teal-200 bg-teal-50/20 p-5 shadow-xs space-y-4">
                            <div className="flex items-center justify-between">
                                <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                                    <UserAddOutlined className="text-teal-700" />
                                    Gán Sinh viên Thủ công vào Đợt Đồ Án
                                </h4>
                                <span className="text-xs text-slate-600 font-medium">Hiện có {availableStudents.length} sinh viên khả dụng</span>
                            </div>

                            <Form form={form} layout="vertical" onFinish={handleAssignSingle}>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                    <Form.Item name="semesterId" label="Đợt đồ án" rules={[{ required: true }]}>
                                        <Select
                                            options={semesterOptions}
                                            value={filterSemesterId}
                                            onChange={updateFilterSemester}
                                            disabled={isEmbedded}
                                        />
                                    </Form.Item>
                                    <Form.Item name="projectCatalogId" label="Loại đồ án" rules={[{ required: true, message: 'Vui lòng chọn loại đồ án' }]}>
                                        <Select
                                            options={catalogOptions}
                                            value={form.getFieldValue('projectCatalogId') || filterCatalogId || catalogs[0]?.id}
                                            onChange={updateFilterCatalog}
                                            disabled={isEmbedded || catalogOptions.length <= 1}
                                            placeholder="Chọn loại đồ án"
                                        />
                                    </Form.Item>
                                    <Form.Item name="studentId" label="Sinh viên (gán lẻ 1 bạn)">
                                        <Select
                                            showSearch
                                            loading={loadingAvailableStudents}
                                            optionFilterProp="label"
                                            options={studentOptions}
                                            allowClear
                                            placeholder="Chọn sinh viên khả dụng (MSSV hoặc tên)..."
                                            notFoundContent={
                                                <div className="py-2 text-center text-xs text-slate-500">
                                                    Không có sinh viên khả dụng (đã được gán vào đợt hoặc đã hoàn thành đồ án)
                                                </div>
                                            }
                                        />
                                    </Form.Item>
                                    <div className="flex items-end gap-2 pb-1 flex-wrap">
                                        <Button type="primary" htmlType="submit" loading={saving}>
                                            Gán 1 SV
                                        </Button>
                                        <Button
                                            onClick={() => handleAssignBulk()}
                                            loading={saving}
                                            disabled={selectedStudentIds.length === 0}
                                        >
                                            Gán hàng loạt ({selectedStudentIds.length})
                                        </Button>
                                        <Button
                                            type="primary"
                                            ghost
                                            icon={<UserAddOutlined />}
                                            loading={saving}
                                            disabled={studentOptions.length === 0}
                                            onClick={() => setBulkRosterOpen(true)}
                                        >
                                            Gán nhanh từ danh sách ({studentOptions.length})
                                        </Button>
                                    </div>
                                </div>
                            </Form>

                            <div className="pt-2">
                                <div className="flex items-center justify-between gap-2 mb-1.5">
                                    <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider">
                                        Chọn nhiều sinh viên cùng lúc
                                    </label>
                                    <div className="flex items-center gap-2">
                                        <Button
                                            type="link"
                                            size="small"
                                            className="p-0 h-auto text-xs font-semibold"
                                            disabled={studentOptions.length === 0}
                                            onClick={() => setSelectedStudentIds(studentOptions.map((o) => o.value))}
                                        >
                                            Chọn tất cả ({studentOptions.length})
                                        </Button>
                                        {selectedStudentIds.length > 0 && (
                                            <Button
                                                type="link"
                                                size="small"
                                                danger
                                                className="p-0 h-auto text-xs font-semibold"
                                                onClick={() => setSelectedStudentIds([])}
                                            >
                                                Bỏ chọn
                                            </Button>
                                        )}
                                    </div>
                                </div>
                                <Select
                                    mode="multiple"
                                    className="w-full"
                                    loading={loadingAvailableStudents}
                                    placeholder="Chọn sinh viên khả dụng (MSSV hoặc tên)..."
                                    options={studentOptions}
                                    value={selectedStudentIds}
                                    onChange={setSelectedStudentIds}
                                    showSearch
                                    optionFilterProp="label"
                                    notFoundContent={
                                        <div className="py-2 text-center text-xs text-slate-500">
                                            Không có sinh viên khả dụng (đã được gán vào đợt hoặc đã hoàn thành đồ án)
                                        </div>
                                    }
                                />
                            </div>
                        </div>
                        </QueryPanel>
                    )}

                    {/* Students Data Table Card */}
                    <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs overflow-hidden">
                        <Table
                            rowKey="id"
                            loading={loading}
                            columns={studentColumns}
                            dataSource={rows}
                            pagination={{ pageSize: 10, showSizeChanger: true }}
                            scroll={{ x: 'max-content' }}
                            locale={{
                                emptyText: (
                                    <div className="py-8 text-center text-slate-500 font-medium">
                                        Chưa có sinh viên nào được gán vào đợt đồ án này.
                                    </div>
                                ),
                            }}
                        />
                    </div>

                    <QueryPanel query={auditQuery}>
                    {/* Audit Integrity Section */}
                    <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs p-5 space-y-4">
                        <div className="flex items-center justify-between">
                            <div>
                                <h3 className="text-base font-bold text-slate-900">
                                    Đối soát Tính Toàn Vẹn Quy Tắc Gán
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Tự động phát hiện sinh viên chưa đăng ký đề tài hoặc lệch thông tin học kỳ
                                </p>
                            </div>
                            <Button size="small" onClick={fetchAudit} loading={auditLoading} disabled={!canFetchStudentData}>
                                Quét lại
                            </Button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
                                <div className="text-xs font-semibold uppercase tracking-wide text-amber-800">Đã gán nhưng chưa đăng ký đề tài</div>
                                <div className="text-2xl font-bold text-amber-900 mt-1 tabular-nums">
                                    {audit?.enrolledWithoutTopicRegistration?.length || 0}
                                </div>
                            </div>
                            <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3.5">
                                <div className="text-xs font-semibold uppercase tracking-wide text-rose-800">Đề tài thiếu tên danh mục</div>
                                <div className="text-2xl font-bold text-rose-900 mt-1 tabular-nums">
                                    {audit?.topicsMissingProjectCatalog?.length || 0}
                                </div>
                            </div>
                            <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3.5">
                                <div className="text-xs font-semibold uppercase tracking-wide text-blue-800">Lệch quy tắc gán đồ án</div>
                                <div className="text-2xl font-bold text-blue-900 mt-1 tabular-nums">
                                    {audit?.registrationsRuleMismatch?.length || 0}
                                </div>
                            </div>
                        </div>
                    </div>
                    </QueryPanel>
                </div>
                </QueryPanel>
            ),
        },
        canAccessLecturers && {
            key: 'lecturers',
            label: (
                <span className="flex items-center gap-1.5 font-semibold text-sm">
                    <UserOutlined /> Giảng viên hướng dẫn ({lecturerAssignmentsQuery.data ? assignedLecturersCount : '—'})
                </span>
            ),
            children: (
                <LecturerAssignmentTab
                    semesterId={filterSemesterId}
                    projectCatalogId={filterCatalogId}
                    semesters={semesters}
                    catalogs={catalogs}
                    user={user}

                />
            ),
        },
        (canAccessLecturers || canAccessStudents) && {
            key: 'advisor-assignments',
            label: (
                <span className="flex items-center gap-1.5 font-semibold text-sm">
                    <UserSwitchOutlined /> Phân công GVHD cho SV
                </span>
            ),
            children: (
                <AdvisorAssignmentTab
                    semesterId={filterSemesterId}
                    user={user}
                />
            ),
        },
        (canAccessStudents || canAccessLecturers) && {
            key: 'opt-outs',
            label: (
                <span className="flex items-center gap-1.5 font-semibold text-sm">
                    <UserDeleteOutlined /> Không tham gia đợt
                </span>
            ),
            children: (
                <SemesterOptOutTab
                    semesterId={filterSemesterId}
                    user={user}
                />
            ),
        },
    ].filter(Boolean);

    return (
        <QueryPanel query={semestersQuery}><QueryPanel query={catalogsQuery}>
        <div className="space-y-4">
            {!isEmbedded && (
                <PageHeader
                    icon={<TeamOutlined />}
                    accent="sky"
                    title="Điều phối Đợt đồ án & Phân công"
                    subtitle="Quản lý danh sách sinh viên tham gia, phân công giảng viên hướng dẫn và kiểm tra tiến độ điều phối theo đợt."
                />
            )}

            {/* Global Filters Strip (standalone mode only) */}
            {!isEmbedded && (
                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Phạm vi điều phối
                    </div>
                    <div className="flex items-center gap-3 flex-wrap w-full sm:w-auto">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
                            <span className="text-xs font-semibold text-slate-500">Đợt đồ án:</span>
                            <Select
                                placeholder={semesters.length === 0 ? 'Chưa có đợt đồ án' : 'Chọn đợt đồ án'}
                                className="w-full sm:w-[220px]"
                                loading={semestersQuery.isPending}
                                disabled={semesters.length === 0}
                                value={filterSemesterId}
                                onChange={updateFilterSemester}
                                options={semesterOptions}
                            />
                        </div>
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
                            <span className="text-xs font-semibold text-slate-500">Loại đồ án:</span>
                            <Select
                                placeholder="Tất cả loại đồ án"
                                className="w-full sm:w-[200px]"
                                value={filterCatalogId}
                                onChange={updateFilterCatalog}
                                options={catalogOptions}
                                allowClear
                            />
                        </div>
                    </div>
                </div>
            )}

            {/* 3-Tab Coordination Hub or Empty State when no semesters */}
            {!semestersQuery.isPending && semesters.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200/80 p-8 shadow-sm flex flex-col items-center justify-center gap-4">
                    <EmptyState description="Chưa có đợt đồ án nào được thiết lập. Hãy tạo đợt đồ án trước khi điều phối sinh viên và giảng viên." />
                    <Button
                        type="primary"
                        icon={<CalendarOutlined />}
                        onClick={() => navigate('/admin/project-periods')}
                    >
                        Đi tới Quản lý Đợt đồ án
                    </Button>
                </div>
            ) : (
                <Tabs
                    activeKey={activeTab}
                    onChange={handleTabChange}
                    items={tabItems}
                    type="card"
                    className="coordination-tabs bg-transparent"
                />
            )}

            {/* Modal Sửa Đề tài thiếu catalog */}
            <Modal
                title="Gán loại đồ án cho đề tài"
                open={topicFixModalOpen}
                onCancel={() => setTopicFixModalOpen(false)}
                onOk={handleFixTopicCatalog}
                okText="Lưu cập nhật"
                cancelText="Hủy"
                confirmLoading={fixing}
                destroyOnHidden
            >
                <div className="space-y-3">
                    <div className="text-sm text-slate-600">
                        Đề tài: <span className="font-semibold text-slate-900">{topicToFix?.title || 'Chưa có'}</span>
                    </div>
                    <Select
                        className="w-full"
                        placeholder="Chọn Loại đồ án"
                        value={topicFixCatalogId}
                        onChange={setTopicFixCatalogId}
                        options={catalogOptions}
                    />
                </div>
            </Modal>

            <BulkAssignRosterModal
                open={bulkRosterOpen}
                onCancel={() => setBulkRosterOpen(false)}
                title="Xác nhận gán danh sách Sinh viên vào đợt"
                subtitle="Mặc định chọn tất cả sinh viên khả dụng. Bỏ tick những sinh viên không muốn gán trước khi xác nhận."
                items={bulkStudentItems}
                loading={loadingAvailableStudents}
                submitting={saving}
                searchPlaceholder="Tìm theo MSSV, họ tên, ngành, email..."
                columns={[
                    {
                        title: 'MSSV',
                        dataIndex: 'code',
                        width: 120,
                        render: (c) => <code className="text-xs font-mono font-bold text-teal-800">{c}</code>,
                    },
                    {
                        title: 'Họ và tên',
                        dataIndex: 'fullName',
                        render: (name) => <span className="text-xs font-semibold text-slate-900">{name}</span>,
                    },
                    {
                        title: 'Ngành',
                        key: 'major',
                        render: (_, r) => <span className="text-xs text-slate-600">{r.major || r.studentProfile?.major || r.department || '—'}</span>,
                    },
                    {
                        title: 'Email',
                        dataIndex: 'email',
                        render: (e) => <span className="text-xs text-slate-500">{e}</span>,
                    },
                ]}
                onConfirm={async (ids) => {
                    await handleAssignBulk(ids);
                    setBulkRosterOpen(false);
                }}
            />

            <EnrollmentExcelImportModal
                open={importModalOpen}
                onClose={() => setImportModalOpen(false)}
                semesterId={filterSemesterId}
                catalogs={catalogs}
                defaultCatalogId={filterCatalogId || catalogs[0]?.id || null}
                onSuccess={() => {
                    rowsQuery.refetch();
                    auditQuery.refetch();
                    if (showAssignPanel) {
                        availableStudentsQuery.refetch();
                    }
                }}
            />
        </div>
        </QueryPanel></QueryPanel>
    );
}

export default ProjectEnrollmentPage;
