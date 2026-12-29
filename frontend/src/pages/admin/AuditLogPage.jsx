import { useEffect, useMemo, useState } from 'react';
import {
    Button,
    DatePicker,
    Descriptions,
    Drawer,
    Empty,
    Input,
    Select,
    Table,
    Tag,
    message,
} from 'antd';
import {
    AuditOutlined,
    CopyOutlined,
    EyeOutlined,
    FileExcelOutlined,
    ReloadOutlined,
    SearchOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import auditLogService from '../../services/auditLogService';
import PageHeader from '../../components/common/PageHeader';
import QueryPanel from '../../components/common/QueryPanel';

const EMPTY_LIST = [];
const { RangePicker } = DatePicker;

const getActionTagColor = (action = '') => {
    const upper = String(action).toUpperCase();
    if (upper.includes('REJECT') || upper.includes('DELETE') || upper.includes('STOP') || upper.includes('FAIL')) {
        return 'error';
    }
    if (upper.includes('APPROVE') || upper.includes('SIGN') || upper.includes('PUBLISH') || upper.includes('COMPLETE')) {
        return 'success';
    }
    if (upper.includes('REOPEN') || upper.includes('RETURN') || upper.includes('AMEND') || upper.includes('UPDATE')) {
        return 'warning';
    }
    if (upper.includes('CREATE') || upper.includes('ASSIGN')) {
        return 'blue';
    }
    return 'default';
};

const ROLE_BADGE_COLORS = {
    ADMIN: 'volcano',
    LECTURER: 'blue',
    STUDENT: 'green',
};

const ROLE_LABELS = {
    ADMIN: 'Quản trị viên',
    LECTURER: 'Giảng viên',
    STUDENT: 'Sinh viên',
};

const ACTION_LABELS = {
    UPDATE_PERMISSION_GROUP: 'Cập nhật nhóm quyền',
    CREATE_PERMISSION_GROUP: 'Tạo nhóm quyền',
    DELETE_PERMISSION_GROUP: 'Xóa nhóm quyền',
    BULK_UPDATE_PERMISSION_MATRIX: 'Cập nhật ma trận phân quyền',
    UPDATE_USER: 'Cập nhật người dùng',
    UPDATE_USER_ROLE: 'Cập nhật vai trò người dùng',
    PORTAL_CONTENT_DRAFT_CREATED: 'Tạo bản nháp Cổng thông tin',
    PORTAL_CONTENT_PUBLISHED: 'Xuất bản Cổng thông tin',
    PORTAL_CONTENT_ROLLED_BACK: 'Khôi phục phiên bản Cổng thông tin',
    COMPLETE_SEMESTER: 'Kết thúc đợt đồ án',
    SEMESTER_COMPLETED: 'Kết thúc đợt đồ án',
    APPROVE_DEFENSE_RESULT: 'Phê duyệt kết quả bảo vệ',
    RESULT_PUBLICATION_CREATED: 'Công bố kết quả học kỳ',
    SIGN_CLEARANCE_CERTIFICATE: 'Ký Giấy xác nhận lưu chiểu',
    TOPIC_CLONE: 'Sao chép đề tài',
    RESOLVE_MANUAL_REVIEW_CASE: 'Xử lý hồ sơ rà soát thủ công',
    PUBLISH_COUNCIL_SCHEDULE: 'Công bố lịch hội đồng',
    AUTO_ASSIGN_COUNCIL: 'Tự động phân công hội đồng',
    AUTO_ASSIGN_OUTLINE_COUNCILS: 'Tự động phân công hội đồng đề cương',
    DEPARTMENT_HANDOFF_TO_SECRETARY: 'Bàn giao sang Thư ký Viện',
    SUBMIT_BM04_EVALUATION: 'Nộp Phiếu nhận xét GVHD',
    BM04_ADVISOR_SCORE_SUPPLEMENTED: 'Bổ sung điểm quá trình GVHD',
    DEFENSE_MINUTES_SAVED: 'Lưu biên bản bảo vệ',
    DEFENSE_MINUTES_SUBMITTED: 'Gửi duyệt biên bản bảo vệ',
    DEFENSE_MINUTES_APPROVED: 'Chủ tịch duyệt biên bản bảo vệ',
    DEFENSE_MINUTES_RETURNED: 'Trả lại biên bản bảo vệ',
    LOCK_SCOREBOOK: 'Khóa sổ điểm hội đồng',
    RETURN_SCOREBOOK: 'Trả lại sổ điểm hội đồng',
};

const ACTION_PREFIX_LABELS = [
    ['CREATE_', 'Tạo mới'],
    ['UPDATE_', 'Cập nhật'],
    ['DELETE_', 'Xóa'],
    ['APPROVE_', 'Phê duyệt'],
    ['REJECT_', 'Từ chối'],
    ['LOCK_', 'Khóa'],
    ['UNLOCK_', 'Mở khóa'],
    ['PUBLISH_', 'Công bố'],
    ['SIGN_', 'Ký duyệt'],
    ['ASSIGN_', 'Phân công'],
    ['REVOKE_', 'Thu hồi'],
    ['RETURN_', 'Trả lại'],
];

const getActionLabel = (action = '') => {
    const key = String(action || '').trim().toUpperCase();
    if (!key) return '—';
    if (ACTION_LABELS[key]) return ACTION_LABELS[key];
    for (const [prefix, label] of ACTION_PREFIX_LABELS) {
        if (key.startsWith(prefix)) {
            const rest = key.slice(prefix.length).replace(/_/g, ' ').toLowerCase();
            return rest ? `${label} (${rest})` : label;
        }
    }
    return key.replace(/_/g, ' ');
};

const ENTITY_TYPE_LABELS = {
    PermissionGroup: 'Nhóm phân quyền',
    PortalContentRevision: 'Nội dung Cổng thông tin',
    Semester: 'Đợt đồ án',
    User: 'Người dùng',
    Topic: 'Đề tài',
    TopicRegistration: 'Hồ sơ đăng ký',
    Council: 'Hội đồng',
    DefenseResult: 'Kết quả bảo vệ',
    DefenseResultApproval: 'Phê duyệt kết quả',
    ResultPublication: 'Công bố kết quả',
    AdministrativeDecision: 'Quyết định hành chính',
    TopicAssignmentDecision: 'Quyết định giao đề tài',
    ProjectArchive: 'Hồ sơ lưu chiểu',
    BM04Evaluation: 'Phiếu nhận xét GVHD',
    BM03ProgressRecord: 'Phiếu theo dõi tiến độ',
};

const getEntityTypeLabel = (entityType = '') => ENTITY_TYPE_LABELS[entityType] || entityType || '—';
const getRoleLabel = (role = '') => ROLE_LABELS[role] || role || '—';
const getRoleBadgeColor = (role = '') => ROLE_BADGE_COLORS[role] || 'default';

export default function AuditLogPage() {
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);

    const [searchInput, setSearchInput] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [entityTypeFilter, setEntityTypeFilter] = useState('ALL');
    const [actionFilter, setActionFilter] = useState('ALL');
    const [dateRange, setDateRange] = useState(null);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(25);
    const [selectedLog, setSelectedLog] = useState(null);
    const [exporting, setExporting] = useState(false);

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchInput.trim());
            setPage(1);
        }, 180);
        return () => clearTimeout(timer);
    }, [searchInput]);

    const queryParams = useMemo(() => ({
        page,
        limit: pageSize,
        search: debouncedSearch || undefined,
        entityType: entityTypeFilter !== 'ALL' ? entityTypeFilter : undefined,
        action: actionFilter !== 'ALL' ? actionFilter : undefined,
        dateFrom: dateRange?.[0] ? dateRange[0].format('YYYY-MM-DD') : undefined,
        dateTo: dateRange?.[1] ? dateRange[1].format('YYYY-MM-DD') : undefined,
    }), [page, pageSize, debouncedSearch, entityTypeFilter, actionFilter, dateRange]);

    const logsQuery = useQuery({
        queryKey: [...scope, 'audit-logs', queryParams],
        queryFn: async () => {
            const res = await auditLogService.getAuditLogs(queryParams);
            return res?.data ?? res;
        },
        staleTime: 10000,
    });

    const data = logsQuery.data || {};
    const items = Array.isArray(data.items) ? data.items : EMPTY_LIST;
    const total = data.total ?? items.length;
    const summary = data.summary || {};
    const facets = data.facets || {};

    const entityTypeOptions = useMemo(() => [
        { value: 'ALL', label: 'Tất cả loại đối tượng' },
        ...(facets.entityTypes || []).map((t) => ({ value: t, label: getEntityTypeLabel(t) })),
    ], [facets.entityTypes]);

    const actionOptions = useMemo(() => [
        { value: 'ALL', label: 'Tất cả hành động' },
        ...(facets.actions || []).map((a) => ({ value: a, label: getActionLabel(a) })),
    ], [facets.actions]);

    const handleExportExcel = async () => {
        setExporting(true);
        try {
            await auditLogService.exportAuditLogsExcel({
                search: debouncedSearch || undefined,
                entityType: entityTypeFilter !== 'ALL' ? entityTypeFilter : undefined,
                action: actionFilter !== 'ALL' ? actionFilter : undefined,
                dateFrom: dateRange?.[0] ? dateRange[0].format('YYYY-MM-DD') : undefined,
                dateTo: dateRange?.[1] ? dateRange[1].format('YYYY-MM-DD') : undefined,
            });
            message.success('Đã xuất file Excel nhật ký hệ thống.');
        } catch (err) {
            message.error(err?.message || 'Không thể xuất file Excel nhật ký.');
        } finally {
            setExporting(false);
        }
    };

    const handleCopyDetailsJson = async () => {
        if (!selectedLog?.details) return;
        try {
            await navigator.clipboard.writeText(JSON.stringify(selectedLog.details, null, 2));
            message.success('Đã sao chép chi tiết JSON.');
        } catch {
            message.warning('Không thể truy cập clipboard.');
        }
    };

    const columns = [
        {
            title: 'Thời gian',
            dataIndex: 'createdAt',
            key: 'createdAt',
            width: 165,
            render: (val) => (
                <span className="font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                    {val ? dayjs(val).format('DD/MM/YYYY HH:mm:ss') : '—'}
                </span>
            ),
        },
        {
            title: 'Người thực hiện',
            key: 'user',
            width: 220,
            render: (_, record) => (
                <div className="space-y-0.5 min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                        {record.user?.fullName || 'Hệ thống'}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                        {record.user?.code && (
                            <span className="font-mono text-[11px] text-slate-600 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded">
                                {record.user.code}
                            </span>
                        )}
                        {record.user?.role && (
                            <Tag color={getRoleBadgeColor(record.user.role)} className="m-0 text-[10px]">
                                {getRoleLabel(record.user.role)}
                            </Tag>
                        )}
                    </div>
                </div>
            ),
        },
        {
            title: 'Hành động',
            dataIndex: 'action',
            key: 'action',
            width: 230,
            render: (action) => (
                <Tag color={getActionTagColor(action)} className="m-0 text-[11px] font-semibold">
                    {getActionLabel(action)}
                </Tag>
            ),
        },
        {
            title: 'Đối tượng',
            key: 'entity',
            width: 210,
            render: (_, record) => (
                <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-medium text-slate-800">{getEntityTypeLabel(record.entityType)}</span>
                    {record.entityId && (
                        <span className="font-mono text-[11px] text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded">
                            #{record.entityId}
                        </span>
                    )}
                </div>
            ),
        },
        {
            title: 'Địa chỉ IP',
            dataIndex: 'ipAddress',
            key: 'ipAddress',
            width: 135,
            render: (ip) => (
                <span className="font-mono text-xs text-slate-600">
                    {ip || '—'}
                </span>
            ),
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 120,
            align: 'right',
            render: (_, record) => (
                <Button
                    size="small"
                    icon={<EyeOutlined />}
                    onClick={() => setSelectedLog(record)}
                >
                    Xem chi tiết
                </Button>
            ),
        },
    ];

    const detailEntries = selectedLog?.details && typeof selectedLog.details === 'object'
        ? Object.entries(selectedLog.details)
        : [];

    return (
        <div className="space-y-5">
            <PageHeader
                icon={<AuditOutlined />}
                accent="slate"
                title="Nhật ký kiểm toán hệ thống"
                subtitle="Tra cứu lịch sử thao tác phân quyền, học kỳ, hội đồng, điểm số và lưu chiểu toàn hệ thống"
                actions={
                    <>
                        <Button
                            icon={<ReloadOutlined />}
                            loading={logsQuery.isFetching}
                            onClick={() => logsQuery.refetch()}
                        >
                            Làm mới
                        </Button>
                        <Button
                            type="primary"
                            icon={<FileExcelOutlined />}
                            loading={exporting}
                            onClick={handleExportExcel}
                        >
                            Xuất Excel
                        </Button>
                    </>
                }
            />

            {/* 4 Compact KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <div className="text-xs font-semibold text-slate-600">Tổng sự kiện khớp lọc</div>
                    <div className="text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
                        {summary.total ?? total ?? 0}
                    </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <div className="text-xs font-semibold text-slate-600">Người thao tác</div>
                    <div className="text-2xl font-bold text-blue-700 mt-1 font-mono tabular-nums">
                        {summary.distinctActors ?? 0}
                    </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <div className="text-xs font-semibold text-slate-600">Nhóm đối tượng</div>
                    <div className="text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
                        {summary.entityTypeCount ?? (facets.entityTypes?.length || 0)}
                    </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <div className="text-xs font-semibold text-slate-600">Bản ghi gần nhất</div>
                    <div className="text-sm font-bold text-slate-800 mt-2 font-mono tabular-nums">
                        {summary.latestCreatedAt
                            ? dayjs(summary.latestCreatedAt).format('DD/MM/YYYY HH:mm:ss')
                            : 'Chưa có'}
                    </div>
                </div>
            </div>

            {/* Filter Toolbar + Table */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-2.5 items-center">
                    <div className="xl:col-span-4">
                        <Input
                            aria-label="Tìm kiếm nhật ký hệ thống"
                            placeholder="Tìm người dùng, mã đối tượng, hành động..."
                            prefix={<SearchOutlined className="text-slate-500" />}
                            value={searchInput}
                            onChange={(e) => setSearchInput(e.target.value)}
                            allowClear
                        />
                    </div>
                    <div className="xl:col-span-3">
                        <Select
                            aria-label="Lọc loại đối tượng"
                            className="w-full"
                            showSearch
                            optionFilterProp="label"
                            value={entityTypeFilter}
                            onChange={(val) => {
                                setEntityTypeFilter(val || 'ALL');
                                setPage(1);
                            }}
                            options={entityTypeOptions}
                        />
                    </div>
                    <div className="xl:col-span-2">
                        <Select
                            aria-label="Lọc hành động"
                            className="w-full"
                            showSearch
                            optionFilterProp="label"
                            value={actionFilter}
                            onChange={(val) => {
                                setActionFilter(val || 'ALL');
                                setPage(1);
                            }}
                            options={actionOptions}
                        />
                    </div>
                    <div className="xl:col-span-3">
                        <RangePicker
                            className="w-full"
                            format="DD/MM/YYYY"
                            placeholder={['Từ ngày', 'Đến ngày']}
                            value={dateRange}
                            onChange={(vals) => {
                                setDateRange(vals || null);
                                setPage(1);
                            }}
                        />
                    </div>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <QueryPanel query={logsQuery} variant="table">
                        <Table
                            rowKey="id"
                            columns={columns}
                            dataSource={items}
                            scroll={{ x: 'max-content' }}
                            size="middle"
                            pagination={{
                                current: page,
                                pageSize,
                                total,
                                showSizeChanger: true,
                                showTotal: (t) => `Tổng ${t} bản ghi nhật ký`,
                                onChange: (nextPage, nextSize) => {
                                    setPage(nextPage);
                                    setPageSize(nextSize);
                                },
                            }}
                            locale={{
                                emptyText: (
                                    <Empty
                                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                                        description="Không có bản ghi nhật ký nào phù hợp với bộ lọc hiện tại"
                                    />
                                ),
                            }}
                        />
                    </QueryPanel>
                </div>
            </div>

            {/* Detail Drawer */}
            <Drawer
                open={Boolean(selectedLog)}
                onClose={() => setSelectedLog(null)}
                size={560}
                styles={{ wrapper: { maxWidth: '100vw' } }}
                title="Chi tiết nhật ký hệ thống"
                destroyOnHidden
            >
                {selectedLog && (
                    <div className="space-y-4">
                        <Descriptions bordered size="small" column={1}>
                            <Descriptions.Item label="ID bản ghi">
                                <span className="font-mono">#{selectedLog.id}</span>
                            </Descriptions.Item>
                            <Descriptions.Item label="Thời gian">
                                <span className="font-mono">
                                    {selectedLog.createdAt ? dayjs(selectedLog.createdAt).format('DD/MM/YYYY HH:mm:ss') : '—'}
                                </span>
                            </Descriptions.Item>
                            <Descriptions.Item label="Người thực hiện">
                                {selectedLog.user?.fullName || 'Hệ thống'}{' '}
                                {selectedLog.user?.code ? `(${selectedLog.user.code})` : ''}
                            </Descriptions.Item>
                            <Descriptions.Item label="Hành động">
                                <Tag color={getActionTagColor(selectedLog.action)}>
                                    {getActionLabel(selectedLog.action)}
                                </Tag>
                            </Descriptions.Item>
                            <Descriptions.Item label="Đối tượng">
                                {getEntityTypeLabel(selectedLog.entityType)} {selectedLog.entityId ? `#${selectedLog.entityId}` : ''}
                            </Descriptions.Item>
                            <Descriptions.Item label="Địa chỉ IP">
                                <span className="font-mono">{selectedLog.ipAddress || '—'}</span>
                            </Descriptions.Item>
                        </Descriptions>

                        {detailEntries.length > 0 && (
                            <div className="space-y-2">
                                <div className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                                    Thông số thay đổi
                                </div>
                                <Descriptions bordered size="small" column={1}>
                                    {detailEntries.map(([k, v]) => (
                                        <Descriptions.Item key={k} label={<span className="font-mono text-xs">{k}</span>}>
                                            <span className="font-mono text-xs break-all">
                                                {typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '—')}
                                            </span>
                                        </Descriptions.Item>
                                    ))}
                                </Descriptions>
                            </div>
                        )}

                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                                    Dữ liệu JSON đầy đủ
                                </span>
                                {selectedLog.details && (
                                    <Button
                                        size="small"
                                        icon={<CopyOutlined />}
                                        onClick={handleCopyDetailsJson}
                                    >
                                        Sao chép JSON
                                    </Button>
                                )}
                            </div>
                            <pre className="bg-slate-950 text-slate-100 rounded-xl p-3.5 text-xs font-mono overflow-x-auto max-h-80 m-0">
                                {selectedLog.details ? JSON.stringify(selectedLog.details, null, 2) : '{}'}
                            </pre>
                        </div>
                    </div>
                )}
            </Drawer>
        </div>
    );
}

