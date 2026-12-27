import { useMemo, useState } from 'react';
import {
    Button,
    DatePicker,
    Form,
    Input,
    Modal,
    Select,
    Space,
    Table,
    Tag,
    message,
} from 'antd';
import {
    CheckCircleOutlined,
    CloseCircleOutlined,
    FieldTimeOutlined,
    PlusOutlined,
    ReloadOutlined,
    StopOutlined,
} from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import deadlineExtensionService from '../../services/deadlineExtensionService';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import QueryPanel from '../common/QueryPanel';

const { TextArea } = Input;

const MILESTONE_OPTIONS = [
    { value: 'BM01_OUTLINE', label: 'Nộp Đề cương đề tài ĐATN' },
    { value: 'BM01_REVISION', label: 'Nộp lại Đề cương đề tài ĐATN' },
    { value: 'BM02_SUBMISSION', label: 'Nộp Đơn đăng ký đề tài ĐATN' },
    { value: 'BM04_SUBMISSION', label: 'Nộp Hồ sơ bảo vệ ĐATN' },
];

const MILESTONE_LABEL_MAP = Object.fromEntries(MILESTONE_OPTIONS.map((m) => [m.value, m.label]));

const STATUS_TAG_MAP = {
    PENDING: { color: 'gold', label: 'Chờ duyệt' },
    APPROVED: { color: 'green', label: 'Đã gia hạn' },
    REJECTED: { color: 'red', label: 'Từ chối' },
    REVOKED: { color: 'default', label: 'Đã thu hồi' },
};

export default function DeadlineExtensionsTab({
    semesterId = null,
    canManageExtensions = false,
    registrations = [],
}) {
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const queryClient = useQueryClient();

    const [statusFilter, setStatusFilter] = useState('ALL');
    const [milestoneFilter, setMilestoneFilter] = useState('ALL');
    const [searchText, setSearchText] = useState('');

    const [actionModal, setActionModal] = useState({ open: false, mode: null, record: null });
    const [actionForm] = Form.useForm();
    const [directModalOpen, setDirectModalOpen] = useState(false);
    const [directForm] = Form.useForm();
    const [submitting, setSubmitting] = useState(false);

    const extensionsQuery = useQuery({
        queryKey: ['deadline-extensions', scope, semesterId, statusFilter, milestoneFilter, searchText],
        queryFn: () => deadlineExtensionService.getAll({
            ...(semesterId ? { semesterId } : {}),
            ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
            ...(milestoneFilter !== 'ALL' ? { milestoneType: milestoneFilter } : {}),
            ...(searchText.trim() ? { search: searchText.trim() } : {}),
        }),
    });

    const items = extensionsQuery.data?.data?.items || [];
    const summary = extensionsQuery.data?.data?.summary || { pending: 0, approved: 0, rejectedOrRevoked: 0 };

    const registrationOptions = useMemo(() => {
        return (registrations || [])
            .filter((r) => !['REJECTED', 'DROPPED', 'WITHDRAWN', 'COMPLETED'].includes(r.status))
            .map((r) => ({
                value: r.id,
                label: `${r.student?.code || ''} - ${r.student?.fullName || 'SV'} | ${r.topic?.title || ''}`,
            }));
    }, [registrations]);

    const invalidateExtensions = async () => {
        await queryClient.invalidateQueries({ queryKey: ['deadline-extensions'] });
    };

    const openActionModal = (mode, record) => {
        actionForm.resetFields();
        if (mode === 'APPROVE' && record?.requestedDeadline) {
            actionForm.setFieldsValue({
                approvedDeadline: dayjs(record.requestedDeadline),
                reviewNote: '',
            });
        }
        setActionModal({ open: true, mode, record });
    };

    const handleActionSubmit = async (values) => {
        if (!actionModal.record) return;
        try {
            setSubmitting(true);
            if (actionModal.mode === 'APPROVE') {
                await deadlineExtensionService.approve(actionModal.record.id, {
                    approvedDeadline: values.approvedDeadline?.toISOString(),
                    reviewNote: values.reviewNote?.trim() || undefined,
                });
                message.success('Đã phê duyệt gia hạn hạn nộp.');
            } else if (actionModal.mode === 'REJECT') {
                await deadlineExtensionService.reject(actionModal.record.id, {
                    reviewNote: values.reviewNote.trim(),
                });
                message.success('Đã từ chối đơn xin gia hạn.');
            } else if (actionModal.mode === 'REVOKE') {
                await deadlineExtensionService.revoke(actionModal.record.id, {
                    reviewNote: values.reviewNote.trim(),
                });
                message.success('Đã thu hồi gia hạn hạn nộp.');
            }
            setActionModal({ open: false, mode: null, record: null });
            await invalidateExtensions();
        } catch (error) {
            message.error(error?.message || 'Không thể xử lý đơn gia hạn.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleDirectGrant = async (values) => {
        try {
            setSubmitting(true);
            await deadlineExtensionService.create({
                registrationId: Number(values.registrationId),
                milestoneType: values.milestoneType,
                requestedDeadline: values.requestedDeadline.toISOString(),
                reason: values.reason.trim(),
                reviewNote: values.reviewNote?.trim() || undefined,
                directApprove: true,
            });
            message.success('Đã cấp gia hạn hạn nộp cá nhân thành công.');
            setDirectModalOpen(false);
            directForm.resetFields();
            await invalidateExtensions();
        } catch (error) {
            message.error(error?.message || 'Không thể cấp gia hạn hạn nộp.');
        } finally {
            setSubmitting(false);
        }
    };

    const columns = [
        {
            title: 'Sinh viên',
            key: 'student',
            width: 190,
            render: (_, record) => (
                <div>
                    <div className="font-semibold text-slate-900 text-xs">{record.registration?.student?.fullName || '—'}</div>
                    <div className="text-[11px] font-mono text-slate-500">{record.registration?.student?.code || '—'}</div>
                </div>
            ),
        },
        {
            title: 'Đề tài & GVHD',
            key: 'topic',
            width: 240,
            ellipsis: true,
            render: (_, record) => (
                <div>
                    <div className="font-medium text-slate-800 text-xs truncate" title={record.registration?.topic?.title}>
                        {record.registration?.topic?.title || '—'}
                    </div>
                    <div className="text-[11px] text-teal-700">
                        GVHD: {record.registration?.topic?.mentor?.fullName || 'Chưa gán'}
                    </div>
                </div>
            ),
        },
        {
            title: 'Mốc học vụ',
            dataIndex: 'milestoneType',
            key: 'milestoneType',
            width: 190,
            render: (val) => <Tag color="blue" className="text-xs">{MILESTONE_LABEL_MAP[val] || val}</Tag>,
        },
        {
            title: 'Hạn đề nghị / Đã duyệt',
            key: 'deadlines',
            width: 195,
            render: (_, record) => (
                <div className="text-xs space-y-0.5 tabular-nums">
                    <div className="text-slate-500">
                        Đề nghị: {record.requestedDeadline ? dayjs(record.requestedDeadline).format('DD/MM/YYYY HH:mm') : '—'}
                    </div>
                    {record.approvedDeadline && (
                        <div className="font-semibold text-emerald-700">
                            Hạn mới: {dayjs(record.approvedDeadline).format('DD/MM/YYYY HH:mm')}
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: 'Lý do',
            dataIndex: 'reason',
            key: 'reason',
            width: 220,
            render: (text) => <span className="text-xs text-slate-700 line-clamp-2">{text}</span>,
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            width: 120,
            render: (status) => {
                const cfg = STATUS_TAG_MAP[status] || { color: 'default', label: status };
                return <Tag color={cfg.color}>{cfg.label}</Tag>;
            },
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 210,
            align: 'right',
            render: (_, record) => {
                if (!canManageExtensions) return <span className="text-xs text-slate-400">Chỉ xem</span>;
                return (
                    <Space size="small">
                        {record.status === 'PENDING' && (
                            <>
                                <Button
                                    size="small"
                                    type="primary"
                                    icon={<CheckCircleOutlined />}
                                    onClick={() => openActionModal('APPROVE', record)}
                                >
                                    Duyệt
                                </Button>
                                <Button
                                    size="small"
                                    danger
                                    icon={<CloseCircleOutlined />}
                                    onClick={() => openActionModal('REJECT', record)}
                                >
                                    Từ chối
                                </Button>
                            </>
                        )}
                        {record.status === 'APPROVED' && (
                            <Button
                                size="small"
                                danger
                                icon={<StopOutlined />}
                                onClick={() => openActionModal('REVOKE', record)}
                            >
                                Thu hồi
                            </Button>
                        )}
                    </Space>
                );
            },
        },
    ];

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                    <div className="text-xs font-medium text-amber-800">Chờ duyệt gia hạn</div>
                    <div className="text-2xl font-bold text-amber-900 tabular-nums mt-1">{summary.pending}</div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                    <div className="text-xs font-medium text-emerald-800">Đang hiệu lực gia hạn</div>
                    <div className="text-2xl font-bold text-emerald-900 tabular-nums mt-1">{summary.approved}</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <div className="text-xs font-medium text-slate-600">Từ chối / Đã thu hồi</div>
                    <div className="text-2xl font-bold text-slate-800 tabular-nums mt-1">{summary.rejectedOrRevoked}</div>
                </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm p-4 lg:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                        <Select
                            value={statusFilter}
                            onChange={setStatusFilter}
                            className="w-[170px]"
                            options={[
                                { label: 'Tất cả trạng thái', value: 'ALL' },
                                { label: 'Chờ duyệt', value: 'PENDING' },
                                { label: 'Đã gia hạn', value: 'APPROVED' },
                                { label: 'Từ chối', value: 'REJECTED' },
                                { label: 'Đã thu hồi', value: 'REVOKED' },
                            ]}
                        />
                        <Select
                            value={milestoneFilter}
                            onChange={setMilestoneFilter}
                            className="w-[210px]"
                            options={[{ label: 'Tất cả mốc học vụ', value: 'ALL' }, ...MILESTONE_OPTIONS]}
                        />
                        <Input.Search
                            allowClear
                            placeholder="Tìm tên SV, MSSV, đề tài..."
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                            className="w-[230px]"
                        />
                        <Button icon={<ReloadOutlined />} onClick={() => extensionsQuery.refetch()}>
                            Làm mới
                        </Button>
                    </div>
                    {canManageExtensions && (
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={() => {
                                directForm.resetFields();
                                setDirectModalOpen(true);
                            }}
                        >
                            Cấp gia hạn trực tiếp
                        </Button>
                    )}
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                    <QueryPanel query={extensionsQuery} variant="table">
                        <Table
                            dataSource={items}
                            rowKey="id"
                            columns={columns}
                            scroll={{ x: 1150 }}
                            size="middle"
                            pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (t) => `Tổng cộng ${t} yêu cầu` }}
                        />
                    </QueryPanel>
                </div>
            </div>

            <Modal
                open={actionModal.open}
                title={
                    <span className="flex items-center gap-2 font-semibold text-slate-900">
                        <FieldTimeOutlined className="text-teal-700" />
                        <span>
                            {actionModal.mode === 'APPROVE'
                                ? 'Phê duyệt gia hạn hạn nộp'
                                : actionModal.mode === 'REJECT'
                                    ? 'Từ chối đơn xin gia hạn'
                                    : 'Thu hồi gia hạn hạn nộp'}
                        </span>
                    </span>
                }
                onCancel={() => !submitting && setActionModal({ open: false, mode: null, record: null })}
                onOk={() => actionForm.submit()}
                confirmLoading={submitting}
                okText="Xác nhận"
                cancelText="Hủy"
                destroyOnHidden
            >
                <Form form={actionForm} layout="vertical" onFinish={handleActionSubmit} className="pt-2">
                    {actionModal.mode === 'APPROVE' && (
                        <Form.Item
                            name="approvedDeadline"
                            label="Hạn nộp mới được phê duyệt"
                            rules={[{ required: true, message: 'Vui lòng chọn hạn nộp mới' }]}
                        >
                            <DatePicker showTime format="DD/MM/YYYY HH:mm" className="w-full" />
                        </Form.Item>
                    )}
                    <Form.Item
                        name="reviewNote"
                        label={actionModal.mode === 'APPROVE' ? 'Ghi chú phê duyệt (không bắt buộc)' : 'Lý do xử lý'}
                        rules={actionModal.mode === 'APPROVE' ? [] : [{ required: true, min: 5, message: 'Tối thiểu 5 ký tự' }]}
                    >
                        <TextArea rows={3} placeholder="Nhập ghi chú xử lý..." maxLength={500} showCount />
                    </Form.Item>
                </Form>
            </Modal>

            <Modal
                open={directModalOpen}
                title={
                    <span className="flex items-center gap-2 font-semibold text-slate-900">
                        <PlusOutlined className="text-teal-700" />
                        <span>Cấp gia hạn hạn nộp cá nhân trực tiếp</span>
                    </span>
                }
                onCancel={() => !submitting && setDirectModalOpen(false)}
                onOk={() => directForm.submit()}
                confirmLoading={submitting}
                okText="Cấp gia hạn"
                cancelText="Hủy"
                width={580}
                destroyOnHidden
            >
                <Form form={directForm} layout="vertical" onFinish={handleDirectGrant} className="pt-2">
                    <Form.Item
                        name="registrationId"
                        label="Hồ sơ sinh viên"
                        rules={[{ required: true, message: 'Vui lòng chọn sinh viên' }]}
                    >
                        <Select
                            showSearch
                            optionFilterProp="label"
                            placeholder="Tìm theo MSSV, tên sinh viên hoặc đề tài..."
                            options={registrationOptions}
                        />
                    </Form.Item>
                    <Form.Item
                        name="milestoneType"
                        label="Mốc học vụ"
                        rules={[{ required: true, message: 'Vui lòng chọn mốc học vụ' }]}
                    >
                        <Select options={MILESTONE_OPTIONS} placeholder="Chọn mốc học vụ cần gia hạn" />
                    </Form.Item>
                    <Form.Item
                        name="requestedDeadline"
                        label="Hạn nộp mới"
                        rules={[{ required: true, message: 'Vui lòng chọn hạn nộp mới' }]}
                    >
                        <DatePicker showTime format="DD/MM/YYYY HH:mm" className="w-full" />
                    </Form.Item>
                    <Form.Item
                        name="reason"
                        label="Lý do gia hạn"
                        rules={[{ required: true, min: 10, message: 'Lý do phải có ít nhất 10 ký tự' }]}
                    >
                        <TextArea rows={3} placeholder="Nêu rõ lý do cấp gia hạn..." maxLength={500} showCount />
                    </Form.Item>
                </Form>
            </Modal>
        </div>
    );
}

