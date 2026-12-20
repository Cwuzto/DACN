import { useState } from 'react';
import {
    Button,
    Form,
    Input,
    Modal,
    Space,
    Tag,
    message,
} from 'antd';
import {
    CalendarOutlined,
    FormOutlined,
} from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import defenseAbsenceService from '../../services/defenseAbsenceService';
import gradeAppealService from '../../services/gradeAppealService';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';

const { TextArea } = Input;

const ABSENCE_ELIGIBLE_STATUSES = new Set([
    'DEFENSE_READY',
    'DEFENSE_ELIGIBLE',
    'ELIGIBLE_BY_INSTITUTE',
    'AWAITING_SCORES',
    'AWAITING_FINAL_APPROVAL',
]);

const ABSENCE_STATUS_META = {
    PENDING: { color: 'gold', label: 'Chờ xét duyệt' },
    APPROVED_EXCUSED: { color: 'blue', label: 'Đã duyệt vắng có phép' },
    RESCHEDULED: { color: 'green', label: 'Đã xếp HĐ bổ sung' },
    REJECTED: { color: 'red', label: 'Từ chối' },
};

const APPEAL_STATUS_META = {
    PENDING: { color: 'gold', label: 'Chờ thẩm định' },
    UNDER_REVIEW: { color: 'processing', label: 'Chờ Giám đốc chương trình quyết định' },
    APPROVED_REGRADE: { color: 'purple', label: 'Đang chấm thẩm định lại' },
    RESOLVED: { color: 'green', label: 'Đã hoàn tất phúc khảo' },
    REJECTED: { color: 'red', label: 'Đã bác đơn' },
};

export default function GradeAppealSection({ registration }) {
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const queryClient = useQueryClient();

    const [appealModalOpen, setAppealModalOpen] = useState(false);
    const [absenceModalOpen, setAbsenceModalOpen] = useState(false);
    const [appealForm] = Form.useForm();
    const [absenceForm] = Form.useForm();
    const [submitting, setSubmitting] = useState(false);

    const regId = registration?.id;

    const appealsQuery = useQuery({
        queryKey: ['student-grade-appeals', scope, regId],
        queryFn: () => gradeAppealService.getAll({ registrationId: regId }),
        enabled: Boolean(regId),
    });

    const absencesQuery = useQuery({
        queryKey: ['student-defense-absences', scope, regId],
        queryFn: () => defenseAbsenceService.getAll({ registrationId: regId }),
        enabled: Boolean(regId),
    });

    if (!regId) return null;

    const appeals = appealsQuery.data?.data?.items || [];
    const absences = absencesQuery.data?.data?.items || [];

    const hasResult = Boolean(
        registration?.defenseResult
        && (registration.defenseResult.finalScore != null
            || registration.defenseResult.roundedFinalScore != null
            || ['DEFENSE_PASSED', 'DEFENSE_FAILED', 'COMPLETED', 'AWAITING_FINAL_APPROVAL'].includes(registration?.status)),
    );
    const hasOpenAppeal = appeals.some((a) => ['PENDING', 'UNDER_REVIEW', 'APPROVED_REGRADE'].includes(a.status));

    const canRequestAbsence = (
        ABSENCE_ELIGIBLE_STATUSES.has(registration?.status)
        || (registration?.status === 'DEFENSE_FAILED' && registration?.defenseResult?.attendanceStatus === 'ABSENT')
    );
    const hasOpenAbsence = absences.some((a) => ['PENDING', 'APPROVED_EXCUSED'].includes(a.status));

    const handleAppealSubmit = async (values) => {
        try {
            setSubmitting(true);
            await gradeAppealService.create({
                registrationId: regId,
                reason: values.reason.trim(),
                evidenceUrl: values.evidenceUrl?.trim() || undefined,
            });
            message.success('Đã gửi đơn phúc khảo điểm bảo vệ.');
            setAppealModalOpen(false);
            appealForm.resetFields();
            await queryClient.invalidateQueries({ queryKey: ['student-grade-appeals', scope, regId] });
        } catch (error) {
            message.error(error?.message || 'Không thể gửi đơn phúc khảo điểm.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleAbsenceSubmit = async (values) => {
        try {
            setSubmitting(true);
            await defenseAbsenceService.create({
                registrationId: regId,
                reason: values.reason.trim(),
                evidenceUrl: values.evidenceUrl?.trim() || undefined,
            });
            message.success('Đã gửi đơn xin vắng bảo vệ có phép.');
            setAbsenceModalOpen(false);
            absenceForm.resetFields();
            await queryClient.invalidateQueries({ queryKey: ['student-defense-absences', scope, regId] });
        } catch (error) {
            message.error(error?.message || 'Không thể gửi đơn xin vắng bảo vệ.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3 mt-4" aria-label="Phúc khảo điểm và xin vắng bảo vệ">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h2 className="text-sm font-bold text-slate-900 m-0">Phúc khảo điểm &amp; Vắng bảo vệ có phép</h2>
                    <p className="text-xs text-slate-500 m-0">
                        Gửi yêu cầu phúc khảo kết quả chấm bảo vệ hoặc xin phép vắng mặt để xếp lịch bảo vệ bổ sung.
                    </p>
                </div>
                <Space size="small" wrap>
                    {canRequestAbsence && !hasOpenAbsence && (
                        <Button
                            size="small"
                            icon={<CalendarOutlined />}
                            onClick={() => {
                                absenceForm.resetFields();
                                setAbsenceModalOpen(true);
                            }}
                        >
                            Xin vắng bảo vệ có phép
                        </Button>
                    )}
                    {hasResult && !hasOpenAppeal && (
                        <Button
                            size="small"
                            type="primary"
                            icon={<FormOutlined />}
                            onClick={() => {
                                appealForm.resetFields();
                                setAppealModalOpen(true);
                            }}
                        >
                            Gửi đơn phúc khảo điểm
                        </Button>
                    )}
                </Space>
            </div>

            {(appeals.length > 0 || absences.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    {appeals.map((ap) => {
                        const meta = APPEAL_STATUS_META[ap.status] || { color: 'default', label: ap.status };
                        return (
                            <div key={`ap-${ap.id}`} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-800">Đơn phúc khảo điểm</span>
                                    <Tag color={meta.color} className="m-0">{meta.label}</Tag>
                                </div>
                                <div className="text-slate-600 line-clamp-2">{ap.reason}</div>
                                {ap.updatedScoreSnapshot != null && (
                                    <div className="font-semibold text-emerald-700">
                                        Điểm sau phúc khảo: {Number(ap.updatedScoreSnapshot).toFixed(1)} / 10
                                    </div>
                                )}
                                {ap.finalDecisionNote && (
                                    <div className="text-slate-500">Quyết định: {ap.finalDecisionNote}</div>
                                )}
                            </div>
                        );
                    })}

                    {absences.map((ab) => {
                        const meta = ABSENCE_STATUS_META[ab.status] || { color: 'default', label: ab.status };
                        return (
                            <div key={`ab-${ab.id}`} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-800">Đơn xin vắng bảo vệ có phép</span>
                                    <Tag color={meta.color} className="m-0">{meta.label}</Tag>
                                </div>
                                <div className="text-slate-600 line-clamp-2">{ab.reason}</div>
                                {ab.supplementaryCouncil?.name && (
                                    <div className="font-semibold text-emerald-700">
                                        HĐ bổ sung: {ab.supplementaryCouncil.name}
                                    </div>
                                )}
                                {ab.reviewNote && (
                                    <div className="text-slate-500">Ghi chú: {ab.reviewNote}</div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            <Modal
                open={appealModalOpen}
                title="Gửi đơn phúc khảo điểm bảo vệ"
                onCancel={() => !submitting && setAppealModalOpen(false)}
                onOk={() => appealForm.submit()}
                confirmLoading={submitting}
                okText="Gửi đơn phúc khảo"
                cancelText="Hủy"
                destroyOnHidden
            >
                <Form form={appealForm} layout="vertical" onFinish={handleAppealSubmit} className="pt-2">
                    <Form.Item
                        name="reason"
                        label="Nội dung & lý do phúc khảo"
                        rules={[{ required: true, min: 15, message: 'Lý do phải chi tiết ít nhất 15 ký tự' }]}
                    >
                        <TextArea rows={4} placeholder="Trình bày rõ nội dung đề nghị xem xét lại điểm..." maxLength={800} showCount />
                    </Form.Item>
                    <Form.Item name="evidenceUrl" label="Đường dẫn minh chứng (không bắt buộc)">
                        <Input placeholder="https://..." />
                    </Form.Item>
                </Form>
            </Modal>

            <Modal
                open={absenceModalOpen}
                title="Đơn xin vắng bảo vệ có phép"
                onCancel={() => !submitting && setAbsenceModalOpen(false)}
                onOk={() => absenceForm.submit()}
                confirmLoading={submitting}
                okText="Gửi đơn xin vắng"
                cancelText="Hủy"
                destroyOnHidden
            >
                <Form form={absenceForm} layout="vertical" onFinish={handleAbsenceSubmit} className="pt-2">
                    <Form.Item
                        name="reason"
                        label="Lý do vắng mặt bất khả kháng"
                        rules={[{ required: true, min: 15, message: 'Lý do phải chi tiết ít nhất 15 ký tự' }]}
                    >
                        <TextArea rows={4} placeholder="Trình bày rõ lý do (nhập viện, trùng lịch thi, công tác...)..." maxLength={800} showCount />
                    </Form.Item>
                    <Form.Item name="evidenceUrl" label="Đường dẫn minh chứng (giấy xác nhận...)">
                        <Input placeholder="https://..." />
                    </Form.Item>
                </Form>
            </Modal>
        </section>
    );
}

