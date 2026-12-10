import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    Button,
    Input,
    Modal,
    Popconfirm,
    Select,
    Space,
    Table,
    Tag,
    message,
} from 'antd';
import {
    CheckCircleOutlined,
    CloseCircleOutlined,
    DownloadOutlined,
    ReloadOutlined,
    SearchOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import semesterOptOutService from '../../services/semesterOptOutService';
import { queryKeys } from '../../query/queryKeys';
import QueryPanel from '../common/QueryPanel';

const STATUS_TAG = {
    PENDING: { color: 'warning', label: 'Chờ Viện xử lý' },
    APPROVED: { color: 'success', label: 'Đã duyệt rút khỏi đợt' },
    REJECTED: { color: 'error', label: 'Đã từ chối' },
    WITHDRAWN: { color: 'default', label: 'SV đã rút thông báo' },
};

export default function SemesterOptOutTab({ semesterId, user }) {
    const queryClient = useQueryClient();
    const scope = queryKeys.scope(user);
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [searchText, setSearchText] = useState('');
    const [selectedRowKeys, setSelectedRowKeys] = useState([]);
    const [exportingType, setExportingType] = useState(null);

    const [reviewModalOpen, setReviewModalOpen] = useState(false);
    const [reviewTarget, setReviewTarget] = useState(null);
    const [reviewAction, setReviewAction] = useState('REJECT');
    const [reviewNote, setReviewNote] = useState('');

    const optOutQuery = useQuery({
        queryKey: [...scope, 'semester-opt-outs', semesterId, statusFilter],
        queryFn: () => semesterOptOutService.listBySemester(
            semesterId,
            statusFilter !== 'ALL' ? { status: statusFilter } : {},
        ),
        enabled: Boolean(semesterId),
        select: (res) => res?.data || null,
    });

    const items = useMemo(() => optOutQuery.data?.items || [], [optOutQuery.data?.items]);
    const summary = optOutQuery.data?.summary || {};

    const filteredItems = useMemo(() => {
        const q = searchText.trim().toLowerCase();
        if (!q) return items;
        return items.filter((item) => {
            const code = (item.student?.code || '').toLowerCase();
            const name = (item.student?.fullName || '').toLowerCase();
            const reason = (item.reason || '').toLowerCase();
            return code.includes(q) || name.includes(q) || reason.includes(q);
        });
    }, [items, searchText]);

    const invalidateAll = () => {
        queryClient.invalidateQueries({ queryKey: [...scope, 'semester-opt-outs'] });
        queryClient.invalidateQueries({ queryKey: [...scope, 'advisor-assignments'] });
        queryClient.invalidateQueries({ queryKey: [...scope, 'enrollments'] });
        queryClient.invalidateQueries({ queryKey: [...scope, 'lecturer-assignments'] });
        queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) });
        queryClient.invalidateQueries({ queryKey: queryKeys.topics.all(scope) });
    };

    const reviewMutation = useMutation({
        mutationFn: ({ id, action, note }) => semesterOptOutService.reviewRequest(id, { action, reviewNote: note }),
        onSuccess: (res) => {
            message.success(res?.message || 'Đã xử lý yêu cầu thành công.');
            setReviewModalOpen(false);
            setReviewTarget(null);
            setReviewNote('');
            setSelectedRowKeys([]);
            invalidateAll();
        },
        onError: (err) => {
            message.error(err?.message || 'Không thể xử lý yêu cầu.');
        },
    });

    const bulkApproveMutation = useMutation({
        mutationFn: (requestIds) => semesterOptOutService.bulkApprove(semesterId, { requestIds }),
        onSuccess: (res) => {
            message.success(res?.message || 'Đã duyệt hàng loạt và cập nhật danh sách đợt.');
            setSelectedRowKeys([]);
            invalidateAll();
        },
        onError: (err) => {
            message.error(err?.message || 'Lỗi khi duyệt hàng loạt.');
        },
    });

    const handleExport = async (type) => {
        try {
            setExportingType(type);
            await semesterOptOutService.exportExcel(semesterId, type);
            message.success('Đã xuất file Excel thành công.');
        } catch (err) {
            message.error(err?.message || 'Không thể xuất file Excel.');
        } finally {
            setExportingType(null);
        }
    };

    const openReviewModal = (record, action) => {
        setReviewTarget(record);
        setReviewAction(action);
        setReviewNote('');
        setReviewModalOpen(true);
    };

    const handleConfirmReviewModal = () => {
        if (!reviewTarget) return;
        if (reviewAction === 'REJECT' && !reviewNote.trim()) {
            message.warning('Vui lòng nhập lý do từ chối.');
            return;
        }
        reviewMutation.mutate({
            id: reviewTarget.id,
            action: reviewAction,
            note: reviewNote.trim(),
        });
    };

    const columns = [
        {
            title: 'Sinh viên',
            key: 'student',
            minWidth: 210,
            render: (_, record) => (
                <div>
                    <div className="flex items-center gap-2">
                        <code className="text-xs font-mono font-bold text-teal-800 bg-teal-50 px-1.5 py-0.5 rounded">
                            {record.student?.code || '—'}
                        </code>
                        <span className="font-semibold text-slate-900 text-sm">
                            {record.student?.fullName || '—'}
                        </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                        {record.student?.studentProfile?.className || 'Chưa rõ lớp'} · {record.student?.email || '—'}
                    </div>
                </div>
            ),
        },
        {
            title: 'Lý do không tham gia đợt',
            dataIndex: 'reason',
            key: 'reason',
            minWidth: 260,
            render: (text) => <div className="text-sm text-slate-700 whitespace-pre-line">{text}</div>,
        },
        {
            title: 'Ngày gửi',
            dataIndex: 'createdAt',
            key: 'createdAt',
            width: 140,
            render: (val) => (
                <span className="text-xs text-slate-600 tabular-nums">
                    {val ? dayjs(val).format('DD/MM/YYYY HH:mm') : '—'}
                </span>
            ),
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            width: 170,
            render: (st, record) => {
                const cfg = STATUS_TAG[st] || { color: 'default', label: st };
                return (
                    <div className="space-y-1">
                        <Tag color={cfg.color}>{cfg.label}</Tag>
                        {record.reviewNote && (
                            <div className="text-xs text-slate-500">Ghi chú: {record.reviewNote}</div>
                        )}
                    </div>
                );
            },
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 185,
            align: 'right',
            render: (_, record) => {
                if (record.status !== 'PENDING') {
                    return (
                        <span className="text-xs text-slate-400">
                            {record.reviewedBy?.fullName ? `Xử lý bởi ${record.reviewedBy.fullName}` : 'Đã xử lý'}
                        </span>
                    );
                }
                return (
                    <Space size="small">
                        <Popconfirm
                            title="Duyệt không tham gia đợt?"
                            description="Sinh viên sẽ được chuyển khỏi danh sách tham gia đợt hiện tại."
                            okText="Duyệt & Cập nhật"
                            cancelText="Hủy"
                            onConfirm={() => reviewMutation.mutate({ id: record.id, action: 'APPROVE', note: '' })}
                        >
                            <Button
                                type="primary"
                                size="small"
                                icon={<CheckCircleOutlined />}
                                loading={reviewMutation.isPending}
                            >
                                Duyệt
                            </Button>
                        </Popconfirm>
                        <Button
                            danger
                            size="small"
                            icon={<CloseCircleOutlined />}
                            onClick={() => openReviewModal(record, 'REJECT')}
                        >
                            Từ chối
                        </Button>
                    </Space>
                );
            },
        },
    ];

    if (!semesterId) {
        return (
            <div className="bg-white rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-500">
                Vui lòng chọn đợt đồ án để quản lý danh sách không tham gia đợt.
            </div>
        );
    }

    return (
        <QueryPanel query={optOutQuery}>
            <div className="space-y-4">
                {/* Summary KPI Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="bg-white rounded-xl border border-amber-200 bg-amber-50/40 p-4 shadow-xs">
                        <div className="text-xs font-semibold uppercase tracking-wide text-amber-800">Chờ Viện xử lý</div>
                        <div className="text-2xl font-bold text-amber-900 mt-1 tabular-nums" role="status" aria-atomic="true">
                            {summary.pendingCount ?? 0}
                        </div>
                    </div>
                    <div className="bg-white rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 shadow-xs">
                        <div className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Đã duyệt rút đợt</div>
                        <div className="text-2xl font-bold text-emerald-900 mt-1 tabular-nums">
                            {summary.approvedCount ?? 0}
                        </div>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
                        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">SV tham gia thực tế</div>
                        <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                            {summary.totalActiveEnrolled ?? 0}
                        </div>
                    </div>
                    <div className="bg-white rounded-xl border border-rose-200 bg-rose-50/40 p-4 shadow-xs">
                        <div className="text-xs font-semibold uppercase tracking-wide text-rose-800">Từ chối yêu cầu</div>
                        <div className="text-2xl font-bold text-rose-900 mt-1 tabular-nums">
                            {summary.rejectedCount ?? 0}
                        </div>
                    </div>
                </div>

                {/* Toolbar */}
                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5 flex-1">
                        <Input
                            allowClear
                            prefix={<SearchOutlined className="text-slate-400" />}
                            placeholder="Tìm MSSV, họ tên, lý do..."
                            className="w-full sm:w-60"
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                        />
                        <Select
                            className="w-full sm:w-48"
                            value={statusFilter}
                            onChange={setStatusFilter}
                            options={[
                                { value: 'ALL', label: 'Tất cả trạng thái' },
                                { value: 'PENDING', label: 'Chờ Viện xử lý' },
                                { value: 'APPROVED', label: 'Đã duyệt rút đợt' },
                                { value: 'REJECTED', label: 'Đã từ chối' },
                                { value: 'WITHDRAWN', label: 'SV đã rút lại' },
                            ]}
                        />
                    </div>
                    <Space wrap>
                        <Button
                            icon={<ReloadOutlined />}
                            onClick={() => optOutQuery.refetch()}
                            loading={optOutQuery.isFetching}
                        >
                            Làm mới
                        </Button>
                        <Button
                            icon={<DownloadOutlined />}
                            loading={exportingType === 'opt_out'}
                            onClick={() => handleExport('opt_out')}
                        >
                            Xuất DS không tham gia
                        </Button>
                        <Button
                            icon={<DownloadOutlined />}
                            loading={exportingType === 'active_roster'}
                            onClick={() => handleExport('active_roster')}
                        >
                            Xuất DS SV cập nhật
                        </Button>
                        <Popconfirm
                            title={`Duyệt ${selectedRowKeys.length} yêu cầu đã chọn?`}
                            description="Toàn bộ sinh viên được chọn sẽ được chuyển sang trạng thái rút khỏi đợt và cập nhật danh sách mới."
                            okText="Duyệt & Cập nhật"
                            cancelText="Hủy"
                            disabled={selectedRowKeys.length === 0}
                            onConfirm={() => bulkApproveMutation.mutate(selectedRowKeys)}
                        >
                            <Button
                                type="primary"
                                icon={<CheckCircleOutlined />}
                                disabled={selectedRowKeys.length === 0}
                                loading={bulkApproveMutation.isPending}
                            >
                                {`Duyệt & Cập nhật danh sách (${selectedRowKeys.length})`}
                            </Button>
                        </Popconfirm>
                    </Space>
                </div>

                {/* Table */}
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
                    <div className="overflow-x-auto">
                        <Table
                            rowKey="id"
                            loading={optOutQuery.isFetching}
                            columns={columns}
                            dataSource={filteredItems}
                            rowSelection={{
                                selectedRowKeys,
                                onChange: setSelectedRowKeys,
                                getCheckboxProps: (record) => ({
                                    disabled: record.status !== 'PENDING',
                                }),
                            }}
                            pagination={{ pageSize: 10, showSizeChanger: true }}
                            scroll={{ x: 'max-content' }}
                            locale={{
                                emptyText: (
                                    <div className="py-8 text-center text-slate-500 text-sm">
                                        Chưa có sinh viên nào gửi thông báo không tham gia đợt này.
                                    </div>
                                ),
                            }}
                        />
                    </div>
                </div>

                <Modal
                    title="Từ chối thông báo không tham gia đợt"
                    open={reviewModalOpen}
                    onCancel={() => setReviewModalOpen(false)}
                    onOk={handleConfirmReviewModal}
                    confirmLoading={reviewMutation.isPending}
                    okText="Xác nhận từ chối"
                    cancelText="Đóng"
                    okButtonProps={{ danger: true }}
                    destroyOnHidden
                >
                    <div className="space-y-3 pt-2">
                        <div className="text-sm text-slate-700">
                            Sinh viên: <strong>{reviewTarget?.student?.fullName}</strong> ({reviewTarget?.student?.code})
                        </div>
                        <div>
                            <label htmlFor="optout-reject-note" className="block text-xs font-semibold text-slate-700 mb-1">
                                Lý do từ chối (bắt buộc)
                            </label>
                            <Input.TextArea
                                id="optout-reject-note"
                                rows={3}
                                maxLength={1000}
                                showCount
                                value={reviewNote}
                                onChange={(e) => setReviewNote(e.target.value)}
                                placeholder="Nhập lý do từ chối để sinh viên nắm thông tin..."
                            />
                        </div>
                    </div>
                </Modal>
            </div>
        </QueryPanel>
    );
}

