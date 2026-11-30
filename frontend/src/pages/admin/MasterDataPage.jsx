import { useMemo, useState } from 'react';
import {
    Alert,
    Button,
    Empty,
    Form,
    Input,
    InputNumber,
    Modal,
    Popconfirm,
    Select,
    Space,
    Switch,
    Table,
    Tabs,
    Tag,
    Tooltip,
    message,
} from 'antd';
import {
    AppstoreOutlined,
    BankOutlined,
    DeleteOutlined,
    EditOutlined,
    PlusOutlined,
    ReadOutlined,
    ReloadOutlined,
    SearchOutlined,
} from '@ant-design/icons';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { canPerformFeatureAction } from '../../auth/policyEvaluator';
import {
    useMasterAcademicUnits,
    useMasterDataMutation,
    useMasterProjectCatalogs,
} from '../../queries/masterDataQueries';

const CODE_PATTERN = /^[A-Z0-9_-]{2,20}$/;

const STATUS_FILTER_OPTIONS = [
    { value: 'ALL', label: 'Tất cả trạng thái' },
    { value: 'ACTIVE', label: 'Đang áp dụng' },
    { value: 'INACTIVE', label: 'Ngừng áp dụng' },
];

const ENTITY_META = {
    'project-catalogs': {
        singular: 'loại đồ án',
        addTitle: 'Thêm loại đồ án mới',
        editTitle: 'Cập nhật loại đồ án',
        addButtonLabel: 'Thêm loại đồ án',
        codeLabel: 'Mã loại đồ án',
        codePlaceholder: 'Ví dụ: DATN, DAMH, KLTN',
        nameLabel: 'Tên loại đồ án',
        namePlaceholder: 'Ví dụ: Đồ án Tốt nghiệp',
        codeRequired: true,
    },
    departments: {
        singular: 'bộ môn',
        unitType: 'DEPARTMENT',
        addTitle: 'Thêm bộ môn mới',
        editTitle: 'Cập nhật bộ môn',
        addButtonLabel: 'Thêm bộ môn',
        codeLabel: 'Mã bộ môn',
        codePlaceholder: 'Để trống để tự tạo mã (VD: DEPT_CNTT)',
        nameLabel: 'Tên bộ môn',
        namePlaceholder: 'Ví dụ: Công Nghệ Thông Tin',
        codeRequired: false,
    },
    majors: {
        singular: 'ngành học',
        unitType: 'MAJOR',
        addTitle: 'Thêm ngành đào tạo mới',
        editTitle: 'Cập nhật ngành đào tạo',
        addButtonLabel: 'Thêm ngành học',
        codeLabel: 'Mã ngành đào tạo',
        codePlaceholder: 'Để trống để tự tạo mã (VD: MAJ_KTPM)',
        nameLabel: 'Tên ngành đào tạo',
        namePlaceholder: 'Ví dụ: Kỹ thuật Phần mềm',
        codeRequired: false,
    },
};

function filterRecords(records, searchText, statusFilter) {
    const list = Array.isArray(records) ? records : [];
    const keyword = String(searchText || '').trim().toLowerCase();

    return list.filter((item) => {
        if (statusFilter === 'ACTIVE' && !item.isActive) return false;
        if (statusFilter === 'INACTIVE' && item.isActive) return false;
        if (!keyword) return true;

        const code = String(item.code || '').toLowerCase();
        const name = String(item.name || '').toLowerCase();
        return code.includes(keyword) || name.includes(keyword);
    });
}

function getCatalogTotalUsage(record) {
    const counts = record?._count || {};
    return (counts.topics || 0) + (counts.enrollments || 0) + (counts.lecturerAssignments || 0);
}

export default function MasterDataPage() {
    const { user } = useAuthStore();
    const scope = queryKeys.scope(user);
    const canManage = canPerformFeatureAction(user, 'master-data', 'manage');

    const [activeTab, setActiveTab] = useState('project-catalogs');
    const [searchText, setSearchText] = useState('');
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [togglingKey, setTogglingKey] = useState(null);

    const [modalState, setModalState] = useState({
        open: false,
        mode: 'create',
        entityKey: 'project-catalogs',
        record: null,
    });
    const [form] = Form.useForm();

    const catalogsQuery = useMasterProjectCatalogs(scope, true);
    const departmentsQuery = useMasterAcademicUnits(scope, 'DEPARTMENT', true);
    const majorsQuery = useMasterAcademicUnits(scope, 'MAJOR', true);
    const mutation = useMasterDataMutation(scope);

    const catalogs = useMemo(
        () => (Array.isArray(catalogsQuery.data) ? catalogsQuery.data : []),
        [catalogsQuery.data]
    );
    const departments = useMemo(
        () => (Array.isArray(departmentsQuery.data) ? departmentsQuery.data : []),
        [departmentsQuery.data]
    );
    const majors = useMemo(
        () => (Array.isArray(majorsQuery.data) ? majorsQuery.data : []),
        [majorsQuery.data]
    );

    const filteredCatalogs = useMemo(
        () => filterRecords(catalogs, searchText, statusFilter),
        [catalogs, searchText, statusFilter]
    );
    const filteredDepartments = useMemo(
        () => filterRecords(departments, searchText, statusFilter),
        [departments, searchText, statusFilter]
    );
    const filteredMajors = useMemo(
        () => filterRecords(majors, searchText, statusFilter),
        [majors, searchText, statusFilter]
    );

    const kpiStats = useMemo(() => {
        const countActive = (items) => items.filter((item) => item.isActive).length;
        return {
            catalogs: { active: countActive(catalogs), total: catalogs.length },
            departments: { active: countActive(departments), total: departments.length },
            majors: { active: countActive(majors), total: majors.length },
        };
    }, [catalogs, departments, majors]);

    const isRefreshing = catalogsQuery.isFetching || departmentsQuery.isFetching || majorsQuery.isFetching;
    const hasLoadError = catalogsQuery.isError || departmentsQuery.isError || majorsQuery.isError;

    const handleRefreshAll = async () => {
        await Promise.all([
            catalogsQuery.refetch(),
            departmentsQuery.refetch(),
            majorsQuery.refetch(),
        ]);
        message.success('Đã làm mới dữ liệu danh mục chuẩn.');
    };

    const handleTabChange = (nextKey) => {
        setActiveTab(nextKey);
        setSearchText('');
        setStatusFilter('ALL');
    };

    const openCreateModal = (entityKey) => {
        form.resetFields();
        const defaultSortOrder =
            entityKey === 'departments'
                ? departments.length + 1
                : entityKey === 'majors'
                ? majors.length + 1
                : 0;

        form.setFieldsValue({
            code: '',
            name: '',
            sortOrder: defaultSortOrder,
            isActive: true,
        });
        setModalState({
            open: true,
            mode: 'create',
            entityKey,
            record: null,
        });
    };

    const openEditModal = (entityKey, record) => {
        form.resetFields();
        form.setFieldsValue({
            code: record.code || '',
            name: record.name || '',
            sortOrder: record.sortOrder ?? 0,
            isActive: Boolean(record.isActive),
        });
        setModalState({
            open: true,
            mode: 'edit',
            entityKey,
            record,
        });
    };

    const closeModal = () => {
        setModalState((prev) => ({ ...prev, open: false, record: null }));
        form.resetFields();
    };

    const handleModalSubmit = async () => {
        try {
            const values = await form.validateFields();
            const meta = ENTITY_META[modalState.entityKey];
            const normalizedCode = String(values.code || '').trim().toUpperCase();
            const normalizedName = String(values.name || '').trim().replace(/\s+/g, ' ');

            if (modalState.entityKey === 'project-catalogs') {
                const payload = {
                    code: normalizedCode,
                    name: normalizedName,
                    isActive: Boolean(values.isActive),
                };

                if (modalState.mode === 'create') {
                    const res = await mutation.mutateAsync({
                        action: 'createProjectCatalog',
                        args: [payload],
                    });
                    message.success(res?.message || 'Đã thêm loại đồ án mới thành công.');
                } else {
                    const res = await mutation.mutateAsync({
                        action: 'updateProjectCatalog',
                        args: [modalState.record.id, payload],
                    });
                    message.success(res?.message || 'Đã cập nhật loại đồ án thành công.');
                }
            } else {
                const payload = {
                    type: meta.unitType,
                    name: normalizedName,
                    sortOrder: Number.isFinite(Number(values.sortOrder)) ? Number(values.sortOrder) : 0,
                    isActive: Boolean(values.isActive),
                };
                if (normalizedCode) {
                    payload.code = normalizedCode;
                }

                if (modalState.mode === 'create') {
                    const res = await mutation.mutateAsync({
                        action: 'createAcademicUnit',
                        args: [payload],
                    });
                    message.success(res?.message || `Đã thêm ${meta.singular} mới thành công.`);
                } else {
                    const res = await mutation.mutateAsync({
                        action: 'updateAcademicUnit',
                        args: [modalState.record.id, payload],
                    });
                    message.success(res?.message || `Đã cập nhật ${meta.singular} thành công.`);
                }
            }

            closeModal();
        } catch (error) {
            if (error?.errorFields) return;
            message.error(error?.message || 'Không thể lưu thay đổi danh mục chuẩn.');
        }
    };

    const handleToggleActive = async (entityKey, record, nextChecked) => {
        const key = `${entityKey}-${record.id}`;
        setTogglingKey(key);
        try {
            if (entityKey === 'project-catalogs') {
                const res = await mutation.mutateAsync({
                    action: 'updateProjectCatalog',
                    args: [record.id, { isActive: nextChecked }],
                });
                message.success(
                    res?.message
                        || (nextChecked ? 'Đã bật áp dụng loại đồ án.' : 'Đã ngừng áp dụng loại đồ án.')
                );
            } else {
                const res = await mutation.mutateAsync({
                    action: 'updateAcademicUnit',
                    args: [record.id, { isActive: nextChecked }],
                });
                message.success(
                    res?.message
                        || (nextChecked ? 'Đã bật áp dụng đơn vị học thuật.' : 'Đã ngừng áp dụng đơn vị học thuật.')
                );
            }
        } catch (error) {
            message.error(error?.message || 'Không thể cập nhật trạng thái áp dụng.');
        } finally {
            setTogglingKey(null);
        }
    };

    const handleDeleteRecord = async (entityKey, record) => {
        try {
            if (entityKey === 'project-catalogs') {
                const res = await mutation.mutateAsync({
                    action: 'deleteProjectCatalog',
                    args: [record.id],
                });
                message.success(res?.message || 'Đã xóa loại đồ án thành công.');
            } else {
                const res = await mutation.mutateAsync({
                    action: 'deleteAcademicUnit',
                    args: [record.id],
                });
                message.success(res?.message || 'Đã xóa đơn vị học thuật thành công.');
            }
        } catch (error) {
            message.error(error?.message || 'Không thể xóa mục danh mục này.');
        }
    };

    const projectCatalogColumns = [
        {
            title: 'Mã loại',
            dataIndex: 'code',
            key: 'code',
            width: 150,
            render: (code) => (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200/80 font-mono text-xs font-semibold tracking-wide">
                    {code}
                </span>
            ),
        },
        {
            title: 'Tên loại đồ án',
            dataIndex: 'name',
            key: 'name',
            render: (name) => <span className="font-semibold text-slate-900">{name}</span>,
        },
        {
            title: 'Dữ liệu liên kết',
            key: 'usage',
            width: 300,
            render: (_, record) => {
                const topics = record?._count?.topics || 0;
                const enrollments = record?._count?.enrollments || 0;
                const lecturerAssignments = record?._count?.lecturerAssignments || 0;
                const total = topics + enrollments + lecturerAssignments;

                if (total === 0) {
                    return <span className="text-xs text-slate-400">Chưa có dữ liệu liên kết</span>;
                }

                return (
                    <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                        <Tag className="!m-0 !border-slate-200 !bg-slate-50 !text-slate-700">
                            {topics} đề tài
                        </Tag>
                        <Tag className="!m-0 !border-sky-200 !bg-sky-50 !text-sky-700">
                            {enrollments} ghi danh
                        </Tag>
                        <Tag className="!m-0 !border-violet-200 !bg-violet-50 !text-violet-700">
                            {lecturerAssignments} phân công GV
                        </Tag>
                    </div>
                );
            },
        },
        {
            title: 'Áp dụng',
            dataIndex: 'isActive',
            key: 'isActive',
            width: 170,
            render: (isActive, record) => (
                <div className="flex items-center gap-2.5">
                    <Switch
                        size="small"
                        checked={Boolean(isActive)}
                        disabled={!canManage}
                        loading={togglingKey === `project-catalogs-${record.id}`}
                        onChange={(checked) => handleToggleActive('project-catalogs', record, checked)}
                    />
                    <span className={`text-xs font-medium ${isActive ? 'text-teal-700' : 'text-slate-500'}`}>
                        {isActive ? 'Đang áp dụng' : 'Ngừng áp dụng'}
                    </span>
                </div>
            ),
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 180,
            align: 'right',
            render: (_, record) => {
                const totalUsage = getCatalogTotalUsage(record);
                const deleteDisabled = !canManage || totalUsage > 0;
                const deleteTooltip = !canManage
                    ? 'Bạn không có quyền chỉnh sửa danh mục chuẩn'
                    : totalUsage > 0
                    ? `Không thể xóa vì đang có ${totalUsage} bản ghi liên kết. Hãy tắt trạng thái áp dụng thay thế.`
                    : 'Xóa loại đồ án khỏi danh mục';

                return (
                    <Space size="small">
                        <Button
                            size="small"
                            icon={<EditOutlined />}
                            disabled={!canManage}
                            onClick={() => openEditModal('project-catalogs', record)}
                        >
                            Sửa
                        </Button>
                        <Tooltip title={deleteTooltip}>
                            <span>
                                <Popconfirm
                                    title="Xác nhận xóa loại đồ án?"
                                    description={`Loại đồ án "${record.name}" sẽ bị xóa vĩnh viễn.`}
                                    okText="Xóa"
                                    cancelText="Hủy"
                                    okButtonProps={{ danger: true }}
                                    disabled={deleteDisabled}
                                    onConfirm={() => handleDeleteRecord('project-catalogs', record)}
                                >
                                    <Button
                                        size="small"
                                        danger
                                        icon={<DeleteOutlined />}
                                        disabled={deleteDisabled}
                                    >
                                        Xóa
                                    </Button>
                                </Popconfirm>
                            </span>
                        </Tooltip>
                    </Space>
                );
            },
        },
    ];

    const buildAcademicUnitColumns = (entityKey, countLabel, badgeClass) => [
        {
            title: entityKey === 'departments' ? 'Mã bộ môn' : 'Mã ngành',
            dataIndex: 'code',
            key: 'code',
            width: 160,
            render: (code) => (
                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md border font-mono text-xs font-semibold tracking-wide ${badgeClass}`}>
                    {code}
                </span>
            ),
        },
        {
            title: entityKey === 'departments' ? 'Tên bộ môn' : 'Tên ngành đào tạo',
            dataIndex: 'name',
            key: 'name',
            render: (name) => <span className="font-semibold text-slate-900">{name}</span>,
        },
        {
            title: 'Thứ tự',
            dataIndex: 'sortOrder',
            key: 'sortOrder',
            width: 100,
            align: 'center',
            render: (sortOrder) => (
                <span className="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-xs font-semibold tabular-nums">
                    {sortOrder ?? 0}
                </span>
            ),
        },
        {
            title: countLabel,
            dataIndex: 'usageCount',
            key: 'usageCount',
            width: 160,
            align: 'center',
            render: (usageCount) => (
                <span className="font-semibold text-slate-800 tabular-nums">
                    {usageCount || 0}
                </span>
            ),
        },
        {
            title: 'Áp dụng',
            dataIndex: 'isActive',
            key: 'isActive',
            width: 170,
            render: (isActive, record) => (
                <div className="flex items-center gap-2.5">
                    <Switch
                        size="small"
                        checked={Boolean(isActive)}
                        disabled={!canManage}
                        loading={togglingKey === `${entityKey}-${record.id}`}
                        onChange={(checked) => handleToggleActive(entityKey, record, checked)}
                    />
                    <span className={`text-xs font-medium ${isActive ? 'text-teal-700' : 'text-slate-500'}`}>
                        {isActive ? 'Đang áp dụng' : 'Ngừng áp dụng'}
                    </span>
                </div>
            ),
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 180,
            align: 'right',
            render: (_, record) => {
                const usageCount = record.usageCount || 0;
                const deleteDisabled = !canManage || usageCount > 0;
                const deleteTooltip = !canManage
                    ? 'Bạn không có quyền chỉnh sửa danh mục chuẩn'
                    : usageCount > 0
                    ? `Không thể xóa vì đang có ${usageCount} hồ sơ sử dụng. Hãy tắt trạng thái áp dụng thay thế.`
                    : `Xóa ${ENTITY_META[entityKey].singular} khỏi danh mục`;

                return (
                    <Space size="small">
                        <Button
                            size="small"
                            icon={<EditOutlined />}
                            disabled={!canManage}
                            onClick={() => openEditModal(entityKey, record)}
                        >
                            Sửa
                        </Button>
                        <Tooltip title={deleteTooltip}>
                            <span>
                                <Popconfirm
                                    title={`Xác nhận xóa ${ENTITY_META[entityKey].singular}?`}
                                    description={`"${record.name}" sẽ bị xóa khỏi hệ thống.`}
                                    okText="Xóa"
                                    cancelText="Hủy"
                                    okButtonProps={{ danger: true }}
                                    disabled={deleteDisabled}
                                    onConfirm={() => handleDeleteRecord(entityKey, record)}
                                >
                                    <Button
                                        size="small"
                                        danger
                                        icon={<DeleteOutlined />}
                                        disabled={deleteDisabled}
                                    >
                                        Xóa
                                    </Button>
                                </Popconfirm>
                            </span>
                        </Tooltip>
                    </Space>
                );
            },
        },
    ];

    const departmentColumns = useMemo(
        () =>
            buildAcademicUnitColumns(
                'departments',
                'Số giảng viên',
                'bg-sky-50 text-sky-800 border-sky-200/80'
            ),
        [canManage, togglingKey]
    );

    const majorColumns = useMemo(
        () =>
            buildAcademicUnitColumns(
                'majors',
                'Số sinh viên',
                'bg-violet-50 text-violet-800 border-violet-200/80'
            ),
        [canManage, togglingKey]
    );

    const activeEntityMeta = ENTITY_META[activeTab];
    const modalEntityMeta = ENTITY_META[modalState.entityKey];
    const isAcademicUnitModal = modalState.entityKey !== 'project-catalogs';

    const renderToolbar = (entityKey, placeholder) => (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
                <Input
                    allowClear
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    prefix={<SearchOutlined className="text-slate-400" />}
                    placeholder={placeholder}
                    className="sm:max-w-xs"
                />
                <Select
                    value={statusFilter}
                    onChange={setStatusFilter}
                    options={STATUS_FILTER_OPTIONS}
                    className="w-full sm:w-44"
                />
            </div>
            {canManage && (
                <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => openCreateModal(entityKey)}
                >
                    {ENTITY_META[entityKey].addButtonLabel}
                </Button>
            )}
        </div>
    );

    return (
        <div className="space-y-6">
            {/* Page Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900 font-display m-0">
                        Quản lý Danh mục chuẩn
                    </h1>
                    <p className="text-sm text-slate-600 mt-1 mb-0">
                        Quản trị danh mục Loại đồ án, Bộ môn giảng viên và Ngành đào tạo sinh viên đồng bộ toàn hệ thống.
                    </p>
                </div>
                <Button
                    icon={<ReloadOutlined />}
                    loading={isRefreshing}
                    onClick={handleRefreshAll}
                >
                    Làm mới
                </Button>
            </div>

            {hasLoadError && (
                <Alert
                    type="error"
                    showIcon
                    message="Không thể tải đầy đủ dữ liệu danh mục chuẩn"
                    description="Vui lòng kiểm tra kết nối máy chủ hoặc bấm Làm mới để thử lại."
                />
            )}

            {/* 3 Bento KPI Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="rounded-2xl border border-teal-200/80 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
                    <div className="flex items-start justify-between gap-3">
                        <div>
                            <p className="text-xs font-semibold uppercase tracking-wider text-teal-700 m-0">
                                Loại đồ án
                            </p>
                            <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                                <span className="text-3xl font-bold text-slate-900">
                                    {kpiStats.catalogs.active}
                                </span>
                                <span className="text-sm font-medium text-slate-500">
                                    đang áp dụng / {kpiStats.catalogs.total} tổng số
                                </span>
                            </div>
                        </div>
                        <div className="w-11 h-11 rounded-xl bg-teal-50 border border-teal-100 text-teal-700 flex items-center justify-center text-lg shrink-0">
                            <AppstoreOutlined />
                        </div>
                    </div>
                </div>

                <div className="rounded-2xl border border-sky-200/80 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
                    <div className="flex items-start justify-between gap-3">
                        <div>
                            <p className="text-xs font-semibold uppercase tracking-wider text-sky-700 m-0">
                                Bộ môn (Giảng viên)
                            </p>
                            <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                                <span className="text-3xl font-bold text-slate-900">
                                    {kpiStats.departments.active}
                                </span>
                                <span className="text-sm font-medium text-slate-500">
                                    đang áp dụng / {kpiStats.departments.total} tổng số
                                </span>
                            </div>
                        </div>
                        <div className="w-11 h-11 rounded-xl bg-sky-50 border border-sky-100 text-sky-700 flex items-center justify-center text-lg shrink-0">
                            <BankOutlined />
                        </div>
                    </div>
                </div>

                <div className="rounded-2xl border border-violet-200/80 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
                    <div className="flex items-start justify-between gap-3">
                        <div>
                            <p className="text-xs font-semibold uppercase tracking-wider text-violet-700 m-0">
                                Ngành đào tạo (Sinh viên)
                            </p>
                            <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                                <span className="text-3xl font-bold text-slate-900">
                                    {kpiStats.majors.active}
                                </span>
                                <span className="text-sm font-medium text-slate-500">
                                    đang áp dụng / {kpiStats.majors.total} tổng số
                                </span>
                            </div>
                        </div>
                        <div className="w-11 h-11 rounded-xl bg-violet-50 border border-violet-100 text-violet-700 flex items-center justify-center text-lg shrink-0">
                            <ReadOutlined />
                        </div>
                    </div>
                </div>
            </div>

            {/* Main Content Card with 3 Tabs */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <Tabs
                    activeKey={activeTab}
                    onChange={handleTabChange}
                    items={[
                        {
                            key: 'project-catalogs',
                            label: (
                                <span className="inline-flex items-center gap-2 font-medium">
                                    <AppstoreOutlined />
                                    <span>Loại đồ án</span>
                                    <span className="px-1.5 py-0.5 rounded-full bg-teal-50 text-teal-700 text-xs font-semibold tabular-nums">
                                        {catalogs.length}
                                    </span>
                                </span>
                            ),
                            children: (
                                <div>
                                    {renderToolbar(
                                        'project-catalogs',
                                        'Tìm theo mã hoặc tên loại đồ án...'
                                    )}
                                    <Table
                                        rowKey="id"
                                        columns={projectCatalogColumns}
                                        dataSource={filteredCatalogs}
                                        loading={catalogsQuery.isPending}
                                        pagination={{ pageSize: 10, showSizeChanger: false }}
                                        scroll={{ x: 820 }}
                                        locale={{
                                            emptyText: (
                                                <Empty
                                                    description="Không tìm thấy loại đồ án nào phù hợp"
                                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                />
                                            ),
                                        }}
                                    />
                                </div>
                            ),
                        },
                        {
                            key: 'departments',
                            label: (
                                <span className="inline-flex items-center gap-2 font-medium">
                                    <BankOutlined />
                                    <span>Bộ môn</span>
                                    <span className="px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-700 text-xs font-semibold tabular-nums">
                                        {departments.length}
                                    </span>
                                </span>
                            ),
                            children: (
                                <div>
                                    {renderToolbar(
                                        'departments',
                                        'Tìm theo mã hoặc tên bộ môn...'
                                    )}
                                    <Table
                                        rowKey="id"
                                        columns={departmentColumns}
                                        dataSource={filteredDepartments}
                                        loading={departmentsQuery.isPending}
                                        pagination={{ pageSize: 10, showSizeChanger: false }}
                                        scroll={{ x: 800 }}
                                        locale={{
                                            emptyText: (
                                                <Empty
                                                    description="Không tìm thấy bộ môn nào phù hợp"
                                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                />
                                            ),
                                        }}
                                    />
                                </div>
                            ),
                        },
                        {
                            key: 'majors',
                            label: (
                                <span className="inline-flex items-center gap-2 font-medium">
                                    <ReadOutlined />
                                    <span>Ngành đào tạo</span>
                                    <span className="px-1.5 py-0.5 rounded-full bg-violet-50 text-violet-700 text-xs font-semibold tabular-nums">
                                        {majors.length}
                                    </span>
                                </span>
                            ),
                            children: (
                                <div>
                                    {renderToolbar(
                                        'majors',
                                        'Tìm theo mã hoặc tên ngành đào tạo...'
                                    )}
                                    <Table
                                        rowKey="id"
                                        columns={majorColumns}
                                        dataSource={filteredMajors}
                                        loading={majorsQuery.isPending}
                                        pagination={{ pageSize: 10, showSizeChanger: false }}
                                        scroll={{ x: 800 }}
                                        locale={{
                                            emptyText: (
                                                <Empty
                                                    description="Không tìm thấy ngành đào tạo nào phù hợp"
                                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                />
                                            ),
                                        }}
                                    />
                                </div>
                            ),
                        },
                    ]}
                />
            </div>

            {/* Centered Add/Edit Modal */}
            <Modal
                title={modalState.mode === 'create' ? modalEntityMeta.addTitle : modalEntityMeta.editTitle}
                open={modalState.open}
                onOk={handleModalSubmit}
                onCancel={closeModal}
                okText={modalState.mode === 'create' ? 'Thêm mới' : 'Lưu thay đổi'}
                cancelText="Hủy"
                okButtonProps={{ loading: mutation.isPending }}
                width={520}
                centered
                destroyOnHidden
            >
                <Form
                    form={form}
                    layout="vertical"
                    className="mt-4"
                    initialValues={{ isActive: true, sortOrder: 0 }}
                >
                    <Form.Item
                        name="code"
                        label={modalEntityMeta.codeLabel}
                        normalize={(value) => (value ? String(value).toUpperCase() : value)}
                        rules={[
                            ...(modalEntityMeta.codeRequired || modalState.mode === 'edit'
                                ? [
                                      {
                                          required: true,
                                          whitespace: true,
                                          message: `Vui lòng nhập ${modalEntityMeta.codeLabel.toLowerCase()}.`,
                                      },
                                  ]
                                : []),
                            {
                                validator: (_, value) => {
                                    const trimmed = String(value || '').trim();
                                    if (!trimmed) return Promise.resolve();
                                    if (!CODE_PATTERN.test(trimmed)) {
                                        return Promise.reject(
                                            new Error(
                                                'Mã phải từ 2 đến 20 ký tự, chỉ gồm chữ in hoa, số, dấu gạch dưới (_) hoặc gạch ngang (-).'
                                            )
                                        );
                                    }
                                    return Promise.resolve();
                                },
                            },
                        ]}
                    >
                        <Input
                            placeholder={modalEntityMeta.codePlaceholder}
                            className="font-mono"
                            maxLength={20}
                        />
                    </Form.Item>

                    <Form.Item
                        name="name"
                        label={modalEntityMeta.nameLabel}
                        rules={[
                            {
                                required: true,
                                whitespace: true,
                                message: `Vui lòng nhập ${modalEntityMeta.nameLabel.toLowerCase()}.`,
                            },
                        ]}
                    >
                        <Input placeholder={modalEntityMeta.namePlaceholder} maxLength={120} />
                    </Form.Item>

                    {isAcademicUnitModal && (
                        <Form.Item
                            name="sortOrder"
                            label="Thứ tự hiển thị"
                            rules={[
                                {
                                    type: 'number',
                                    min: 0,
                                    message: 'Thứ tự hiển thị phải là số nguyên không âm.',
                                },
                            ]}
                        >
                            <InputNumber min={0} max={9999} className="!w-full" />
                        </Form.Item>
                    )}

                    <Form.Item
                        name="isActive"
                        label="Trạng thái áp dụng"
                        valuePropName="checked"
                        extra={
                            modalState.entityKey === 'project-catalogs'
                                ? 'Loại đồ án đang áp dụng sẽ hiển thị trong biểu mẫu khởi tạo Đợt đồ án.'
                                : `Đơn vị đang áp dụng sẽ hiển thị trong danh sách chọn ${activeEntityMeta?.singular || 'đơn vị'} của hệ thống.`
                        }
                    >
                        <Switch checkedChildren="Đang áp dụng" unCheckedChildren="Ngừng áp dụng" />
                    </Form.Item>
                </Form>
            </Modal>
        </div>
    );
}

