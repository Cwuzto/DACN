import { useState } from 'react';
import {
    Alert,
    Button,
    DatePicker,
    Form,
    Input,
    Modal,
    Popconfirm,
    Radio,
    Select,
    Space,
    Tag,
    message,
} from 'antd';
import {
    FieldTimeOutlined,
    StopOutlined,
    SwapOutlined,
} from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import deadlineExtensionService from '../../services/deadlineExtensionService';
import postDecisionWithdrawalService from '../../services/postDecisionWithdrawalService';
import registrationService from '../../services/registrationService';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';

const { TextArea } = Input;

const POST_DECISION_ELIGIBLE_STATUSES = new Set([
    'DECISION_ISSUED',
    'IN_PROGRESS',
    'IN_PROGRESS_BM03',
    'BM03_SIGNATURE_PENDING',
    'CHECKPOINT_SIGNATURE_APPEAL_OPEN',
    'CHECKPOINT_SIGNATURE_APPEAL_SUBMITTED',
    'CHECKPOINT_SIGNATURE_APPEAL_REVIEW',
    'SIGNATURE_APPEAL_RESOLVED',
    'BM03_PASSED',
    'BM04_REVIEW',
    'DEFENSE_READY',
    'DEFENSE_ELIGIBLE',
    'ELIGIBLE_BY_INSTITUTE',
    'STOP_REVIEW_PENDING',
    'SUBMITTED',
]);

const MILESTONE_LABELS = {
    BM01_OUTLINE: 'Nộp Đề cương (BM01)',
    BM01_REVISION: 'Nộp lại Đề cương (BM01)',
    BM02_SUBMISSION: 'Nộp Phiếu giao đề tài (BM02)',
    BM04_SUBMISSION: 'Nộp Hồ sơ bảo vệ (BM04)',
};

const EXT_STATUS_META = {
    PENDING: { color: 'gold', label: 'Chờ duyệt' },
    APPROVED: { color: 'green', label: 'Đã gia hạn' },
    REJECTED: { color: 'red', label: 'Từ chối' },
    REVOKED: { color: 'default', label: 'Đã thu hồi' },
};

const WITHDRAWAL_STATUS_META = {
    PENDING_ADVISOR: { color: 'gold', label: 'Chờ GVHD xác nhận' },
    PENDING_INSTITUTE: { color: 'processing', label: 'Chờ Giám đốc chương trình duyệt' },
    APPROVED: { color: 'green', label: 'Đã phê duyệt' },
    REJECTED: { color: 'red', label: 'Đã từ chối' },
    CANCELLED: { color: 'default', label: 'Đã hủy' },
};

export default function StudentExceptionRequestsPanel({ registration }) {
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const queryClient = useQueryClient();

    const [extModalOpen, setExtModalOpen] = useState(false);
    const [extForm] = Form.useForm();
    const [withdrawModalOpen, setWithdrawModalOpen] = useState(false);
    const [withdrawForm] = Form.useForm();
    const [submitting, setSubmitting] = useState(false);

    const regId = registration?.id;

    const extensionsQuery = useQuery({
        queryKey: ['student-deadline-extensions', scope, regId],
        queryFn: () => deadlineExtensionService.getAll({ registrationId: regId }),
        enabled: Boolean(regId),
    });

    const withdrawalsQuery = useQuery({
        queryKey: ['student-post-decision-withdrawals', scope, regId],
        queryFn: () => postDecisionWithdrawalService.getAll({ registrationId: regId }),
        enabled: Boolean(regId),
    });

    const transfersQuery = useQuery({
        queryKey: ['mentor-transfers', scope, regId],
        queryFn: () => registrationService.getMentorTransferHistory(regId),
        enabled: Boolean(regId),
    });

    if (!regId) return null;

    const extensions = extensionsQuery.data?.data?.items || [];
    const activeExtensions = extensions.filter((e) => e.status === 'APPROVED' && e.approvedDeadline);
    const withdrawals = withdrawalsQuery.data?.data?.items || [];
    const transfers = Array.isArray(transfersQuery.data?.data) ? transfersQuery.data.data : [];
    const canSubmitPostDecisionWithdrawal = POST_DECISION_ELIGIBLE_STATUSES.has(registration?.status);
    const hasOpenWithdrawal = withdrawals.some((w) => ['PENDING_ADVISOR', 'PENDING_INSTITUTE'].includes(w.status));

    const handleExtensionSubmit = async (values) => {
        try {
            setSubmitting(true);
            await deadlineExtensionService.create({
                registrationId: regId,
                milestoneType: values.milestoneType,
                requestedDeadline: values.requestedDeadline.toISOString(),
                reason: values.reason.trim(),
                evidenceUrl: values.evidenceUrl?.trim() || undefined,
            });
            message.success('Đã gửi đơn xin gia hạn hạn nộp.');
            setExtModalOpen(false);
            extForm.resetFields();
            await queryClient.invalidateQueries({ queryKey: ['student-deadline-extensions', scope, regId] });
        } catch (error) {
            message.error(error?.message || 'Không thể gửi đơn xin gia hạn.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleWithdrawalSubmit = async (values) => {
        try {
            setSubmitting(true);
            await postDecisionWithdrawalService.create({
                registrationId: regId,
                requestType: values.requestType,
                reason: values.reason.trim(),
                evidenceUrl: values.evidenceUrl?.trim() || undefined,
            });
            message.success('Đã nộp đơn xin rút / bảo lưu đề tài.');
            setWithdrawModalOpen(false);
            withdrawForm.resetFields();
            await queryClient.invalidateQueries({ queryKey: ['student-post-decision-withdrawals', scope, regId] });
        } catch (error) {
            message.error(error?.message || 'Không thể gửi đơn xin rút / bảo lưu.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleCancelWithdrawal = async (id) => {
        try {
            await postDecisionWithdrawalService.cancel(id);
            message.success('Đã hủy đơn xin rút / bảo lưu.');
            await queryClient.invalidateQueries({ queryKey: ['student-post-decision-withdrawals', scope, regId] });
        } catch (error) {
            message.error(error?.message || 'Không thể hủy đơn.');
        }
    };

    return (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3" aria-label="Đơn từ ngoại lệ học vụ">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h2 className="text-sm font-bold text-slate-900 m-0">Đơn từ &amp; Ngoại lệ học vụ</h2>
                    <p className="text-xs text-slate-500 m-0">
                        Gia hạn hạn nộp cá nhân, theo dõi điều chuyển GVHD và đơn xin rút / bảo lưu sau Quyết định giao.
                    </p>
                </div>
                <Space size="small" wrap>
                    <Button
                        size="small"
                        icon={<FieldTimeOutlined />}
                        onClick={() => {
                            extForm.resetFields();
                            setExtModalOpen(true);
                        }}
                    >
                        Xin gia hạn hạn nộp
                    </Button>
                    {canSubmitPostDecisionWithdrawal && !hasOpenWithdrawal && (
                        <Button
                            size="small"
                            danger
                            icon={<StopOutlined />}
                            onClick={() => {
                                withdrawForm.setFieldsValue({ requestType: 'WITHDRAW' });
                                setWithdrawModalOpen(true);
                            }}
                        >
                            Xin rút / bảo lưu đề tài
                        </Button>
                    )}
                </Space>
            </div>

            {activeExtensions.length > 0 && (
                <Alert
                    type="success"
                    showIcon
                    title="Bạn đang có gia hạn hạn nộp cá nhân được phê duyệt"
                    description={
                        <div className="flex flex-wrap gap-2 mt-1">
                            {activeExtensions.map((ext) => (
                                <Tag key={ext.id} color="green">
                                    {MILESTONE_LABELS[ext.milestoneType] || ext.milestoneType}: đến{' '}
                                    {dayjs(ext.approvedDeadline).format('DD/MM/YYYY HH:mm')}
                                </Tag>
                            ))}
                        </div>
                    }
                />
            )}

            {transfers.length > 0 && (
                <Alert
                    type="info"
                    showIcon
                    icon={<SwapOutlined />}
                    title={`Đề tài đã từng điều chuyển GVHD (${transfers.length} lần)`}
                    description={`Gần nhất: ${transfers[0].previousMentor?.fullName || '—'} sang ${transfers[0].newMentor?.fullName || '—'} (${transfers[0].reason})`}
                />
            )}

            {(extensions.length > 0 || withdrawals.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    {extensions.map((ext) => {
                        const meta = EXT_STATUS_META[ext.status] || { color: 'default', label: ext.status };
                        return (
                            <div key={`ext-${ext.id}`} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-800">
                                        Gia hạn: {MILESTONE_LABELS[ext.milestoneType] || ext.milestoneType}
                                    </span>
                                    <Tag color={meta.color} className="m-0">{meta.label}</Tag>
                                </div>
                                <div className="text-slate-600">
                                    Hạn đề nghị: {dayjs(ext.requestedDeadline).format('DD/MM/YYYY HH:mm')}
                                </div>
                                {ext.reviewNote && <div className="text-slate-500">Ghi chú: {ext.reviewNote}</div>}
                            </div>
                        );
                    })}

                    {withdrawals.map((wd) => {
                        const meta = WITHDRAWAL_STATUS_META[wd.status] || { color: 'default', label: wd.status };
                        const canCancel = ['PENDING_ADVISOR', 'PENDING_INSTITUTE'].includes(wd.status);
                        return (
                            <div key={`wd-${wd.id}`} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-800">
                                        {wd.requestType === 'DEFER' ? 'Đơn xin bảo lưu đề tài' : 'Đơn xin rút đề tài'}
                                    </span>
                                    <Tag color={meta.color} className="m-0">{meta.label}</Tag>
                                </div>
                                <div className="text-slate-600 line-clamp-2">{wd.reason}</div>
                                {wd.decisionNumber && (
                                    <div className="font-mono text-emerald-700">Số QĐ: {wd.decisionNumber}</div>
                                )}
                                {canCancel && (
                                    <div className="pt-1">
                                        <Popconfirm
                                            title="Hủy đơn xin rút / bảo lưu này?"
                                            onConfirm={() => handleCancelWithdrawal(wd.id)}
                                            okText="Hủy đơn"
                                            cancelText="Không"
                                        >
                                            <Button size="small" danger>Hủy đơn</Button>
                                        </Popconfirm>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            <Modal
                open={extModalOpen}
                title="Gửi đơn xin gia hạn hạn nộp cá nhân"
                onCancel={() => !submitting && setExtModalOpen(false)}
                onOk={() => extForm.submit()}
                confirmLoading={submitting}
                okText="Gửi đơn gia hạn"
                cancelText="Hủy"
                destroyOnHidden
            >
                <Form form={extForm} layout="vertical" onFinish={handleExtensionSubmit} className="pt-2">
                    <Form.Item
                        name="milestoneType"
                        label="Mốc học vụ cần gia hạn"
                        rules={[{ required: true, message: 'Vui lòng chọn mốc học vụ' }]}
                    >
                        <Select
                            placeholder="Chọn mốc học vụ..."
                            options={Object.entries(MILESTONE_LABELS).map(([value, label]) => ({ value, label }))}
                        />
                    </Form.Item>
                    <Form.Item
                        name="requestedDeadline"
                        label="Hạn nộp đề xuất"
                        rules={[{ required: true, message: 'Vui lòng chọn thời hạn đề xuất' }]}
                    >
                        <DatePicker showTime format="DD/MM/YYYY HH:mm" className="w-full" />
                    </Form.Item>
                    <Form.Item
                        name="reason"
                        label="Lý do xin gia hạn"
                        rules={[{ required: true, min: 10, message: 'Lý do phải chi tiết ít nhất 10 ký tự' }]}
                    >
                        <TextArea rows={3} placeholder="Nêu rõ lý do bất khả kháng hoặc kế hoạch hoàn thành..." maxLength={500} showCount />
                    </Form.Item>
                    <Form.Item name="evidenceUrl" label="Đường dẫn minh chứng (không bắt buộc)">
                        <Input placeholder="https://... (nếu có giấy xác nhận/minh chứng)" />
                    </Form.Item>
                </Form>
            </Modal>

            <Modal
                open={withdrawModalOpen}
                title="Đơn xin rút / bảo lưu đề tài sau Quyết định giao"
                onCancel={() => !submitting && setWithdrawModalOpen(false)}
                onOk={() => withdrawForm.submit()}
                confirmLoading={submitting}
                okText="Nộp đơn"
                cancelText="Hủy"
                destroyOnHidden
            >
                <Form form={withdrawForm} layout="vertical" onFinish={handleWithdrawalSubmit} className="pt-2">
                    <Form.Item name="requestType" label="Hình thức" rules={[{ required: true }]}>
                        <Radio.Group>
                            <Radio value="WITHDRAW">Rút khỏi đợt đồ án</Radio>
                            <Radio value="DEFER">Bảo lưu kết quả / chuyển đợt sau</Radio>
                        </Radio.Group>
                    </Form.Item>
                    <Form.Item
                        name="reason"
                        label="Lý do chi tiết"
                        rules={[{ required: true, min: 15, message: 'Lý do phải chi tiết ít nhất 15 ký tự' }]}
                    >
                        <TextArea rows={4} placeholder="Trình bày rõ lý do xin rút hoặc bảo lưu để GVHD và Viện xem xét..." maxLength={800} showCount />
                    </Form.Item>
                    <Form.Item name="evidenceUrl" label="Đường dẫn minh chứng (không bắt buộc)">
                        <Input placeholder="https://... (giấy khám bệnh, đơn xác nhận...)" />
                    </Form.Item>
                </Form>
            </Modal>
        </section>
    );
}

