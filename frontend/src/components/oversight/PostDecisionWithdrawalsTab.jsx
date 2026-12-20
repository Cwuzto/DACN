import { useState } from 'react';
import {
    Alert,
    Button,
    Form,
    Input,
    Modal,
    Radio,
    Select,
    Space,
    Switch,
    Table,
    Tag,
    message,
} from 'antd';
import {
    AuditOutlined,
    ReloadOutlined,
    SafetyCertificateOutlined,
} from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import postDecisionWithdrawalService from '../../services/postDecisionWithdrawalService';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import QueryPanel from '../common/QueryPanel';

const { TextArea } = Input;

const STATUS_META = {
    PENDING_ADVISOR: { color: 'gold', label: 'Chờ GVHD xác nhận' },
    PENDING_INSTITUTE: { color: 'processing', label: 'Chờ Giám đốc chương trình duyệt' },
    APPROVED: { color: 'green', label: 'Đã phê duyệt' },
    REJECTED: { color: 'red', label: 'Đã từ chối' },
    CANCELLED: { color: 'default', label: 'SV đã hủy' },
};

export default function PostDecisionWithdrawalsTab({
    semesterId = null,
    canAcademicAffairsReview = false,
    canFinalApprove = false,
}) {
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const queryClient = useQueryClient();

    const [statusFilter, setStatusFilter] = useState('ALL');
    const [typeFilter, setTypeFilter] = useState('ALL');
    const [searchText, setSearchText] = useState('');

    const [aaModal, setAaModal] = useState({ open: false, record: null });
    const [aaForm] = Form.useForm();
    const [decisionModal, setDecisionModal] = useState({ open: false, record: null });
    const [decisionForm] = Form.useForm();
    const [submitting, setSubmitting] = useState(false);
    const decisionValue = Form.useWatch('decision', decisionForm);

    const withdrawalsQuery = useQuery({
        queryKey: ['post-decision-withdrawals', scope, semesterId, statusFilter, typeFilter, searchText],
        queryFn: () => postDecisionWithdrawalService.getAll({
            ...(semesterId ? { semesterId } : {}),
            ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
            ...(typeFilter !== 'ALL' ? { requestType: typeFilter } : {}),
            ...(searchText.trim() ? { search: searchText.trim() } : {}),
        }),
    });

    const items = withdrawalsQuery.data?.data?.items || [];
    const summary = withdrawalsQuery.data?.data?.summary || {
        pendingAdvisor: 0,
        pendingInstitute: 0,
        approved: 0,
        rejected: 0,
    };

    const invalidateAll = async () => {
        await queryClient.invalidateQueries({ queryKey: ['post-decision-withdrawals'] });
        await queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) });
    };

    const handleAcademicAffairsSubmit = async (values) => {
        if (!aaModal.record) return;
        try {
            setSubmitting(true);
            await postDecisionWithdrawalService.recordAcademicAffairsNote(aaModal.record.id, {
                note: values.note.trim(),
                escalateToInstitute: Boolean(values.escalateToInstitute),
            });
            message.success('Đã ghi nhận ý kiến thẩm định của Thư ký.');
            setAaModal({ open: false, record: null });
            await invalidateAll();
        } catch (error) {
            message.error(error?.message || 'Không thể ghi nhận ý kiến thẩm định.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleDecisionSubmit = async (values) => {
        if (!decisionModal.record) return;
        try {
            setSubmitting(true);
            await postDecisionWithdrawalService.decide(decisionModal.record.id, {
                decision: values.decision,
                decisionNumber: values.decision === 'APPROVE' ? values.decisionNumber?.trim() : undefined,
                reviewNote: values.reviewNote.trim(),
            });
            message.success(
                values.decision === 'APPROVE'
                    ? 'Đã phê duyệt rút / bảo lưu và giải phóng quota GVHD.'
                    : 'Đã từ chối đơn xin rút / bảo lưu.',
            );
            setDecisionModal({ open: false, record: null });
            await invalidateAll();
        } catch (error) {
            message.error(error?.message || 'Không thể ra quyết định.');
        } finally {
            setSubmitting(false);
        }
    };

    const columns = [
        {
            title: 'Sinh viên',
            key: 'student',
            width: 185,
            render: (_, record) => (
                <div>
                    <div className="font-semibold text-slate-900 text-xs">{record.student?.fullName || '—'}</div>
                    <div className="text-[11px] font-mono text-slate-500">{record.student?.code || '—'}</div>
                </div>
            ),
        },
        {
            title: 'Đề tài & GVHD',
            key: 'topic',
            width: 230,
            render: (_, record) => (
                <div>
                    <div className="font-medium text-slate-800 text-xs truncate" title={record.registration?.topic?.title}>
                        {record.registration?.topic?.title || '—'}
                    </div>
                    <div className="text-[11px] text-teal-700">
                        GVHD: {record.advisor?.fullName || record.registration?.topic?.mentor?.fullName || '—'}
                    </div>
                </div>
            ),
        },
        {
            title: 'Loại đơn',
            dataIndex: 'requestType',
            key: 'requestType',
            width: 120,
            render: (val) => (
                <Tag color={val === 'DEFER' ? 'purple' : 'volcano'}>
                    {val === 'DEFER' ? 'Bảo lưu' : 'Rút đề tài'}
                </Tag>
            ),
        },
        {
            title: 'Lý do & Ý kiến GVHD',
            key: 'details',
            width: 260,
            render: (_, record) => (
                <div className="text-xs space-y-1">
                    <div className="text-slate-700 line-clamp-2">{record.reason}</div>
                    {record.advisorComment && (
                        <div className="text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-2 py-0.5">
                            GVHD: {record.advisorComment}
                        </div>
                    )}
                    {record.academicAffairsNote && (
                        <div className="text-sky-700 bg-sky-50 border border-sky-200 rounded px-2 py-0.5">
                            Thư ký: {record.academicAffairsNote}
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: 'Trạng thái / Số QĐ',
            key: 'status',
            width: 175,
            render: (_, record) => {
                const meta = STATUS_META[record.status] || { color: 'default', label: record.status };
                return (
                    <div className="space-y-1">
                        <Tag color={meta.color}>{meta.label}</Tag>
                        {record.decisionNumber && (
                            <div className="text-[11px] font-mono text-slate-700">Số QĐ: {record.decisionNumber}</div>
                        )}
                        <div className="text-[11px] text-slate-400">
                            {record.createdAt ? dayjs(record.createdAt).format('DD/MM/YYYY') : ''}
                        </div>
                    </div>
                );
            },
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 230,
            align: 'right',
            render: (_, record) => {
                const isOpen = ['PENDING_ADVISOR', 'PENDING_INSTITUTE'].includes(record.status);
                if (!isOpen) return <span className="text-xs text-slate-400">Đã kết thúc</span>;
                return (
                    <Space size="small" wrap>
                        {canAcademicAffairsReview && (
                            <Button
                                size="small"
                                icon={<AuditOutlined />}
                                onClick={() => {
                                    aaForm.setFieldsValue({
                                        note: record.academicAffairsNote || '',
                                        escalateToInstitute: false,
                                    });
                                    setAaModal({ open: true, record });
                                }}
                            >
                                Thẩm định
                            </Button>
                        )}
                        {canFinalApprove && record.status === 'PENDING_INSTITUTE' && (
                            <Button
                                size="small"
                                type="primary"
                                icon={<SafetyCertificateOutlined />}
                                onClick={() => {
                                    decisionForm.setFieldsValue({
                                        decision: 'APPROVE',
                                        decisionNumber: '',
                                        reviewNote: '',
                                    });
                                    setDecisionModal({ open: true, record });
                                }}
                            >
                                Ra quyết định
                            </Button>
                        )}
                    </Space>
                );
            },
        },
    ];

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                    <div className="text-xs font-medium text-amber-800">Chờ GVHD xác nhận</div>
                    <div className="text-2xl font-bold text-amber-900 tabular-nums mt-1">{summary.pendingAdvisor}</div>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5">
                    <div className="text-xs font-medium text-sky-800">Chờ Giám đốc chương trình duyệt</div>
                    <div className="text-2xl font-bold text-sky-900 tabular-nums mt-1">{summary.pendingInstitute}</div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                    <div className="text-xs font-medium text-emerald-800">Đã phê duyệt</div>
                    <div className="text-2xl font-bold text-emerald-900 tabular-nums mt-1">{summary.approved}</div>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5">
                    <div className="text-xs font-medium text-rose-800">Đã từ chối</div>
                    <div className="text-2xl font-bold text-rose-900 tabular-nums mt-1">{summary.rejected}</div>
                </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm p-4 lg:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                        <Select
                            value={statusFilter}
                            onChange={setStatusFilter}
                            className="w-[200px]"
                            options={[
                                { label: 'Tất cả trạng thái', value: 'ALL' },
                                { label: 'Chờ GVHD xác nhận', value: 'PENDING_ADVISOR' },
                                { label: 'Chờ Giám đốc chương trình duyệt', value: 'PENDING_INSTITUTE' },
                                { label: 'Đã phê duyệt', value: 'APPROVED' },
                                { label: 'Đã từ chối', value: 'REJECTED' },
                            ]}
                        />
                        <Select
                            value={typeFilter}
                            onChange={setTypeFilter}
                            className="w-[160px]"
                            options={[
                                { label: 'Tất cả loại đơn', value: 'ALL' },
                                { label: 'Rút đề tài', value: 'WITHDRAW' },
                                { label: 'Bảo lưu', value: 'DEFER' },
                            ]}
                        />
                        <Input.Search
                            allowClear
                            placeholder="Tìm SV, MSSV, Số QĐ..."
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                            className="w-[220px]"
                        />
                        <Button icon={<ReloadOutlined />} onClick={() => withdrawalsQuery.refetch()}>
                            Làm mới
                        </Button>
                    </div>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                    <QueryPanel query={withdrawalsQuery} variant="table">
                        <Table
                            dataSource={items}
                            rowKey="id"
                            columns={columns}
                            scroll={{ x: 1150 }}
                            size="middle"
                            pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (t) => `Tổng cộng ${t} đơn` }}
                        />
                    </QueryPanel>
                </div>
            </div>

            <Modal
                open={aaModal.open}
                title={
                    <span className="flex items-center gap-2 font-semibold text-slate-900">
                        <AuditOutlined className="text-sky-600" />
                        <span>Ghi nhận thẩm định Thư ký</span>
                    </span>
                }
                onCancel={() => !submitting && setAaModal({ open: false, record: null })}
                onOk={() => aaForm.submit()}
                confirmLoading={submitting}
                okText="Lưu thẩm định"
                cancelText="Hủy"
                destroyOnHidden
            >
                <Form form={aaForm} layout="vertical" onFinish={handleAcademicAffairsSubmit} className="pt-2">
                    <Form.Item
                        name="note"
                        label="Ý kiến thẩm định hồ sơ"
                        rules={[{ required: true, min: 5, message: 'Tối thiểu 5 ký tự' }]}
                    >
                        <TextArea rows={3} placeholder="Ghi nhận tính hợp lệ của minh chứng, tình trạng học vụ..." maxLength={600} showCount />
                    </Form.Item>
                    {aaModal.record?.status === 'PENDING_ADVISOR' && (
                        <Form.Item
                            name="escalateToInstitute"
                            label="Chuyển thẳng lên Giám đốc chương trình (khi GVHD vắng/quá hạn)"
                            valuePropName="checked"
                        >
                            <Switch />
                        </Form.Item>
                    )}
                </Form>
            </Modal>

            <Modal
                open={decisionModal.open}
                title={
                    <span className="flex items-center gap-2 font-semibold text-slate-900">
                        <SafetyCertificateOutlined className="text-teal-700" />
                        <span>Giám đốc chương trình quyết định đơn rút / bảo lưu</span>
                    </span>
                }
                onCancel={() => !submitting && setDecisionModal({ open: false, record: null })}
                onOk={() => decisionForm.submit()}
                confirmLoading={submitting}
                okText="Xác nhận quyết định"
                cancelText="Hủy"
                destroyOnHidden
            >
                <div className="space-y-3 pt-2">
                    <Alert
                        type="warning"
                        showIcon
                        title="Lưu ý hiệu lực pháp lý"
                        description="Khi phê duyệt, trạng thái đề tài sẽ chuyển sang WITHDRAWN và giải phóng 1 chỉ tiêu hướng dẫn của GVHD."
                    />
                    <Form form={decisionForm} layout="vertical" onFinish={handleDecisionSubmit}>
                        <Form.Item name="decision" label="Quyết định" rules={[{ required: true }]}>
                            <Radio.Group>
                                <Radio value="APPROVE">Phê duyệt rút / bảo lưu</Radio>
                                <Radio value="REJECT">Bác đơn (tiếp tục thực hiện)</Radio>
                            </Radio.Group>
                        </Form.Item>
                        {decisionValue === 'APPROVE' && (
                            <Form.Item
                                name="decisionNumber"
                                label="Số Quyết định"
                                rules={[{ required: true, message: 'Vui lòng nhập Số Quyết định' }]}
                            >
                                <Input placeholder="Ví dụ: QĐ-128/ĐH-DATN" />
                            </Form.Item>
                        )}
                        <Form.Item
                            name="reviewNote"
                            label="Ghi chú quyết định"
                            rules={[{ required: true, min: 5, message: 'Tối thiểu 5 ký tự' }]}
                        >
                            <TextArea rows={3} placeholder="Nhập nội dung quyết định..." maxLength={600} showCount />
                        </Form.Item>
                    </Form>
                </div>
            </Modal>
        </div>
    );
}

