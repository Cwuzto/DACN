import { useState } from 'react';
import {
    Alert,
    Button,
    Form,
    Input,
    InputNumber,
    Modal,
    Radio,
    Select,
    Space,
    Table,
    Tag,
    message,
} from 'antd';
import {
    AuditOutlined,
    CheckCircleOutlined,
    ReloadOutlined,
    SafetyCertificateOutlined,
} from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import gradeAppealService from '../../services/gradeAppealService';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import QueryPanel from '../common/QueryPanel';

const { TextArea } = Input;

const STATUS_META = {
    PENDING: { color: 'gold', label: 'Chờ thẩm định' },
    UNDER_REVIEW: { color: 'processing', label: 'Đã thẩm định / Chờ Giám đốc chương trình' },
    APPROVED_REGRADE: { color: 'purple', label: 'Đã mở khóa chấm lại' },
    RESOLVED: { color: 'green', label: 'Đã hoàn tất phúc khảo' },
    REJECTED: { color: 'red', label: 'Đã bác đơn' },
};

export default function GradeAppealsTab({
    semesterId = null,
    canAcademicReview = false,
    canFinalDecide = false,
}) {
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const queryClient = useQueryClient();

    const [statusFilter, setStatusFilter] = useState('ALL');
    const [searchText, setSearchText] = useState('');
    const [modalState, setModalState] = useState({ open: false, mode: null, record: null });
    const [form] = Form.useForm();
    const [submitting, setSubmitting] = useState(false);

    const appealsQuery = useQuery({
        queryKey: ['defense-grade-appeals', scope, semesterId, statusFilter, searchText],
        queryFn: () => gradeAppealService.getAll({
            ...(semesterId ? { semesterId } : {}),
            ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
            ...(searchText.trim() ? { search: searchText.trim() } : {}),
        }),
    });

    const items = appealsQuery.data?.data?.items || [];
    const summary = appealsQuery.data?.data?.summary || {
        pending: 0,
        underReview: 0,
        approvedRegrade: 0,
        resolved: 0,
        rejected: 0,
    };

    const openModal = (mode, record) => {
        form.resetFields();
        if (mode === 'DECIDE') {
            form.setFieldsValue({ decision: 'APPROVE_REGRADE', finalDecisionNote: '' });
        }
        if (mode === 'REVIEW') {
            form.setFieldsValue({ note: record?.academicAffairsNote || '' });
        }
        setModalState({ open: true, mode, record });
    };

    const handleSubmit = async (values) => {
        if (!modalState.record) return;
        try {
            setSubmitting(true);
            if (modalState.mode === 'REVIEW') {
                await gradeAppealService.recordAcademicReview(modalState.record.id, {
                    note: values.note.trim(),
                });
                message.success('Đã ghi nhận thẩm định hồ sơ phúc khảo.');
            } else if (modalState.mode === 'DECIDE') {
                await gradeAppealService.decide(modalState.record.id, {
                    decision: values.decision,
                    finalDecisionNote: values.finalDecisionNote.trim(),
                });
                message.success(
                    values.decision === 'APPROVE_REGRADE'
                        ? 'Đã chấp thuận phúc khảo và mở khóa chấm lại.'
                        : 'Đã bác đơn phúc khảo điểm.',
                );
            } else if (modalState.mode === 'RESOLVE') {
                await gradeAppealService.resolve(modalState.record.id, {
                    updatedScoreSnapshot: values.updatedScoreSnapshot,
                    finalDecisionNote: values.finalDecisionNote?.trim() || undefined,
                });
                message.success('Đã hoàn tất kết quả phúc khảo điểm.');
            }
            setModalState({ open: false, mode: null, record: null });
            await queryClient.invalidateQueries({ queryKey: ['defense-grade-appeals'] });
        } catch (error) {
            message.error(error?.message || 'Không thể xử lý đơn phúc khảo điểm.');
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
            title: 'Đề tài & Hội đồng',
            key: 'topic',
            width: 235,
            render: (_, record) => (
                <div>
                    <div className="font-medium text-slate-800 text-xs truncate" title={record.registration?.topic?.title}>
                        {record.registration?.topic?.title || '—'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                        HĐ: {record.registration?.defenseCouncil?.name || '—'}
                    </div>
                </div>
            ),
        },
        {
            title: 'Điểm trước / sau',
            key: 'scores',
            width: 135,
            render: (_, record) => (
                <div className="text-xs tabular-nums space-y-0.5">
                    <div>
                        Công bố:{' '}
                        <strong>
                            {record.publishedScoreSnapshot != null ? Number(record.publishedScoreSnapshot).toFixed(1) : '—'}
                        </strong>
                    </div>
                    {record.updatedScoreSnapshot != null && (
                        <div className="text-emerald-700 font-semibold">
                            Sau PK: {Number(record.updatedScoreSnapshot).toFixed(1)}
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: 'Lý do & Thẩm định',
            key: 'reason',
            width: 260,
            render: (_, record) => (
                <div className="text-xs space-y-1">
                    <div className="text-slate-700 line-clamp-2">{record.reason}</div>
                    {record.academicAffairsNote && (
                        <div className="text-sky-700 bg-sky-50 border border-sky-200 rounded px-2 py-0.5">
                            Thư ký: {record.academicAffairsNote}
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            width: 185,
            render: (status) => {
                const meta = STATUS_META[status] || { color: 'default', label: status };
                return <Tag color={meta.color}>{meta.label}</Tag>;
            },
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 240,
            align: 'right',
            render: (_, record) => (
                <Space size="small" wrap>
                    {canAcademicReview && ['PENDING', 'UNDER_REVIEW'].includes(record.status) && (
                        <Button
                            size="small"
                            icon={<AuditOutlined />}
                            onClick={() => openModal('REVIEW', record)}
                        >
                            Thẩm định
                        </Button>
                    )}
                    {canFinalDecide && ['PENDING', 'UNDER_REVIEW'].includes(record.status) && (
                        <Button
                            size="small"
                            type="primary"
                            icon={<SafetyCertificateOutlined />}
                            onClick={() => openModal('DECIDE', record)}
                        >
                            Ra quyết định
                        </Button>
                    )}
                    {canFinalDecide && record.status === 'APPROVED_REGRADE' && (
                        <Button
                            size="small"
                            type="primary"
                            icon={<CheckCircleOutlined />}
                            onClick={() => openModal('RESOLVE', record)}
                        >
                            Hoàn tất phúc khảo
                        </Button>
                    )}
                </Space>
            ),
        },
    ];

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                    <div className="text-xs font-medium text-amber-800">Chờ thẩm định</div>
                    <div className="text-2xl font-bold text-amber-900 tabular-nums mt-1">{summary.pending}</div>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5">
                    <div className="text-xs font-medium text-sky-800">Chờ Giám đốc chương trình quyết định</div>
                    <div className="text-2xl font-bold text-sky-900 tabular-nums mt-1">{summary.underReview}</div>
                </div>
                <div className="rounded-xl border border-purple-200 bg-purple-50/70 p-3.5">
                    <div className="text-xs font-medium text-purple-800">Đang chấm lại</div>
                    <div className="text-2xl font-bold text-purple-900 tabular-nums mt-1">{summary.approvedRegrade}</div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                    <div className="text-xs font-medium text-emerald-800">Đã hoàn tất</div>
                    <div className="text-2xl font-bold text-emerald-900 tabular-nums mt-1">{summary.resolved}</div>
                </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm p-4 lg:p-6 space-y-4">
                <div className="flex flex-wrap items-center gap-2.5">
                    <Select
                        value={statusFilter}
                        onChange={setStatusFilter}
                        className="w-[220px]"
                        options={[
                            { label: 'Tất cả trạng thái', value: 'ALL' },
                            { label: 'Chờ thẩm định', value: 'PENDING' },
                            { label: 'Đã thẩm định', value: 'UNDER_REVIEW' },
                            { label: 'Đã mở khóa chấm lại', value: 'APPROVED_REGRADE' },
                            { label: 'Đã hoàn tất', value: 'RESOLVED' },
                            { label: 'Đã bác đơn', value: 'REJECTED' },
                        ]}
                    />
                    <Input.Search
                        allowClear
                        placeholder="Tìm SV, MSSV, đề tài..."
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        className="w-[230px]"
                    />
                    <Button icon={<ReloadOutlined />} onClick={() => appealsQuery.refetch()}>
                        Làm mới
                    </Button>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                    <QueryPanel query={appealsQuery} variant="table">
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
                open={modalState.open}
                title={
                    modalState.mode === 'REVIEW'
                        ? 'Thẩm định hồ sơ phúc khảo điểm'
                        : modalState.mode === 'DECIDE'
                            ? 'Giám đốc chương trình quyết định phúc khảo điểm'
                            : 'Hoàn tất kết quả phúc khảo điểm'
                }
                onCancel={() => !submitting && setModalState({ open: false, mode: null, record: null })}
                onOk={() => form.submit()}
                confirmLoading={submitting}
                okText="Xác nhận"
                cancelText="Hủy"
                destroyOnHidden
            >
                <div className="space-y-3 pt-2">
                    {modalState.mode === 'DECIDE' && (
                        <Alert
                            type="info"
                            showIcon
                            title="Mở khóa bảng điểm khi chấp thuận"
                            description="Khi chọn Chấp thuận & mở khóa chấm lại, hệ thống sẽ mở khóa DefenseResult để hội đồng chấm thẩm định lại."
                        />
                    )}
                    <Form form={form} layout="vertical" onFinish={handleSubmit}>
                        {modalState.mode === 'REVIEW' && (
                            <Form.Item
                                name="note"
                                label="Nội dung thẩm định của Thư ký"
                                rules={[{ required: true, min: 5, message: 'Tối thiểu 5 ký tự' }]}
                            >
                                <TextArea rows={3} placeholder="Xác nhận điều kiện thời hạn, minh chứng..." maxLength={500} showCount />
                            </Form.Item>
                        )}
                        {modalState.mode === 'DECIDE' && (
                            <>
                                <Form.Item name="decision" label="Quyết định" rules={[{ required: true }]}>
                                    <Radio.Group>
                                        <Radio value="APPROVE_REGRADE">Chấp thuận &amp; mở khóa chấm lại</Radio>
                                        <Radio value="REJECT">Bác đơn phúc khảo</Radio>
                                    </Radio.Group>
                                </Form.Item>
                                <Form.Item
                                    name="finalDecisionNote"
                                    label="Ghi chú quyết định"
                                    rules={[{ required: true, min: 5, message: 'Tối thiểu 5 ký tự' }]}
                                >
                                    <TextArea rows={3} placeholder="Nhập nội dung quyết định..." maxLength={500} showCount />
                                </Form.Item>
                            </>
                        )}
                        {modalState.mode === 'RESOLVE' && (
                            <>
                                <Form.Item
                                    name="updatedScoreSnapshot"
                                    label="Điểm sau phúc khảo (nếu có thay đổi)"
                                >
                                    <InputNumber min={0} max={10} step={0.1} className="w-full" placeholder="Ví dụ: 8.5" />
                                </Form.Item>
                                <Form.Item name="finalDecisionNote" label="Kết luận sau phúc khảo">
                                    <TextArea rows={3} placeholder="Ghi nhận kết quả chấm lại của hội đồng..." maxLength={500} showCount />
                                </Form.Item>
                            </>
                        )}
                    </Form>
                </div>
            </Modal>
        </div>
    );
}

