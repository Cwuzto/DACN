import React, { useState, useEffect } from 'react';
import { Drawer, Form, Input, DatePicker, Button, Typography, Space, Tag, Divider, Alert, message, Radio } from 'antd';
import {
    AuditOutlined,
    CheckCircleOutlined,
    CloseCircleOutlined,
    FileTextOutlined,
    FormOutlined,
    UserOutlined,
    ClockCircleOutlined,
    ExclamationCircleOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import BMSubmissionViewer from './BMSubmissionViewer';
import taskService from '../../services/taskService';
import { useQueryClient } from '@tanstack/react-query';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import useMobileViewport from '../../hooks/useMobileViewport';

const { Title, Text, Paragraph } = Typography;
const { TextArea } = Input;

export default function BMReviewDrawer({
    visible,
    task,
    registration,
    onClose,
    onSuccess,
}) {
    const [form] = Form.useForm();
    const [submitting, setSubmitting] = useState(false);
    const [decision, setDecision] = useState('COMPLETED');
    const { isMobile } = useMobileViewport();
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const queryClient = useQueryClient();
    const isCheckpoint = task?.taskType === 'BM03_CHECKPOINT_1' || task?.taskType === 'BM03_CHECKPOINT_2';

    const submissions = task?.submissions || [];
    const latestSubmission = submissions.length > 0 ? submissions[0] : null;

    useEffect(() => {
        if (visible) {
            form.resetFields();
            setDecision('COMPLETED');
            if (latestSubmission?.feedback) {
                form.setFieldsValue({
                    feedback: latestSubmission.feedback,
                });
            }
        }
    }, [visible, task, latestSubmission]);

    const handleFinish = async (values) => {
        if (!task) return;
        try {
            setSubmitting(true);
            const feedbackText = values.feedback?.trim() || '';

            if (latestSubmission?.id) {
                // Call gradeSubmission API
                const res = await taskService.gradeSubmission(latestSubmission.id, {
                    feedback: feedbackText || (decision === 'COMPLETED' ? 'Đã duyệt đạt yêu cầu.' : 'Cần chỉnh sửa theo hướng dẫn.'),
                    decision,
                });

                if (res.success) {
                    message.success(decision === 'COMPLETED' ? 'Đã phê duyệt biểu mẫu thành công!' : 'Đã gửi yêu cầu chỉnh sửa cho sinh viên.');
                    await queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) });
                    onSuccess && onSuccess();
                    onClose && onClose();
                }
            } else {
                // Fallback: update task status directly if no submission object exists yet
                const payload = {
                    status: decision,
                    reviewComment: feedbackText,
                    dueDate: values.newDueDate ? values.newDueDate.toISOString() : undefined,
                };
                const res = await taskService.updateTaskStatus(task.id, payload);
                if (res.success) {
                    message.success('Đã cập nhật trạng thái nhiệm vụ!');
                    await queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) });
                    onSuccess && onSuccess();
                    onClose && onClose();
                }
            }
        } catch (error) {
            message.error(error?.message || 'Không thể lưu đánh giá');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Drawer
            open={visible}
            onClose={onClose}
            size={isMobile ? '100vw' : 680}
            title={
                <div className="flex flex-wrap items-center justify-between gap-2 pr-4">
                    <div className="flex items-center gap-2 min-w-0">
                        <AuditOutlined className="text-blue-600 text-xl shrink-0" />
                        <span className="font-bold text-slate-800 text-base">Xét duyệt biểu mẫu &amp; báo cáo</span>
                    </div>
                    {task?.taskType && (
                        <Tag color="blue" className="font-semibold text-xs px-2.5 py-0.5 rounded-full m-0">
                            {task.taskType}
                        </Tag>
                    )}
                </div>
            }
            destroyOnHidden
            className="bm-review-drawer"
        >
            <div className="space-y-6 pb-6">
                {/* Student & Topic Info Card */}
                <div className="bg-slate-50 rounded-xl p-3.5 sm:p-4 border border-slate-100">
                    <div className="flex flex-col sm:flex-row items-start justify-between gap-3">
                        <div className="min-w-0">
                            <div className="text-xs text-slate-500 font-semibold uppercase tracking-wider mb-1">
                                Sinh viên thực hiện
                            </div>
                            <div className="font-bold text-slate-800 text-base flex flex-wrap items-center gap-2">
                                <UserOutlined className="text-slate-500" />
                                <span>{registration?.student?.fullName || 'Sinh viên'}</span>
                                <span className="text-xs text-slate-600 font-mono font-medium">
                                    ({registration?.student?.code || 'N/A'})
                                </span>
                            </div>
                            <div className="text-sm text-slate-600 mt-1 break-words">
                                Đề tài: <strong>{registration?.topic?.title || 'Chưa rõ tên đề tài'}</strong>
                            </div>
                        </div>

                        <div className="text-left sm:text-right shrink-0">
                            <Tag color={task?.status === 'COMPLETED' ? 'success' : task?.status === 'REVISION' ? 'error' : 'processing'} className="font-semibold text-xs m-0">
                                {task?.status === 'COMPLETED' ? 'Đã duyệt' : task?.status === 'REVISION' ? 'Cần sửa' : task?.status === 'SUBMITTED' ? 'Chờ duyệt' : task?.status || 'OPEN'}
                            </Tag>
                        </div>
                    </div>
                </div>

                {/* Task Details */}
                <div>
                    <h4 className="font-bold text-slate-800 text-sm mb-1">{task?.title}</h4>
                    <p className="text-xs text-slate-600 font-medium">{task?.content}</p>
                </div>

                <Divider className="my-3 border-slate-100" />

                {/* Submission Content Viewer */}
                <div>
                    <div className="flex items-center justify-between mb-3">
                        <span className="font-bold text-slate-800 text-sm flex items-center gap-1.5">
                            <FileTextOutlined className="text-blue-600" /> Nội dung sinh viên đã nộp
                        </span>
                        {submissions.length > 1 && (
                            <span className="text-xs text-slate-600 font-medium">
                                Lần nộp thứ {submissions.length}
                            </span>
                        )}
                    </div>

                    <BMSubmissionViewer submission={latestSubmission} showFeedback={false} />
                </div>

                <Divider className="my-3 border-slate-100" />

                {/* Lecturer Evaluation & Feedback Form */}
                <div className="bg-white rounded-xl border border-slate-200 p-3.5 sm:p-5 shadow-sm">
                    <div className="text-sm font-bold text-slate-800 mb-4 flex items-center gap-1.5">
                        <FormOutlined className="text-blue-600 text-[18px]" />
                        Đánh giá & Nhận xét của Giảng viên hướng dẫn
                    </div>

                    {isCheckpoint && (
                        <Alert
                            type="warning"
                            showIcon
                            icon={<ExclamationCircleOutlined className="text-rose-600" />}
                            title={<span className="font-bold text-rose-900 text-xs">CẢNH BÁO QUY CHẾ CHECKPOINT TIẾN ĐỘ BẮT BUỘC</span>}
                            description="Đồ án gồm 2 đợt đánh giá tiến độ. Chỉ có 2 kết quả: ĐẠT hoặc KHÔNG ĐẠT. Nếu đánh giá KHÔNG ĐẠT, hệ thống sẽ dừng thực hiện đề tài ngay lập tức theo quy chế đào tạo và sinh viên không đủ điều kiện ra bảo vệ."
                            className="mb-4 border-rose-300 bg-rose-50/70"
                        />
                    )}

                    <Form form={form} layout="vertical" onFinish={handleFinish}>
                        <Form.Item label={<span className="font-semibold text-slate-700">Kết quả đánh giá</span>} required>
                            <Radio.Group
                                value={decision}
                                onChange={(e) => setDecision(e.target.value)}
                                className="w-full grid grid-cols-1 sm:grid-cols-2 gap-3"
                            >
                                <Radio.Button
                                    value="COMPLETED"
                                    className={`!h-auto min-h-[44px] py-2 !flex !items-center !justify-center !rounded-xl !border ${
                                        decision === 'COMPLETED' ? '!bg-emerald-50 !border-emerald-500 !text-emerald-700 font-bold' : '!border-slate-200'
                                    }`}
                                >
                                    <CheckCircleOutlined className="mr-1.5 text-emerald-600" /> {isCheckpoint ? 'Đạt tiến độ' : 'Phê duyệt (Đạt)'}
                                </Radio.Button>

                                {isCheckpoint ? (
                                    <Radio.Button
                                        value="FAILED"
                                        className={`!h-auto min-h-[44px] py-2 !flex !items-center !justify-center !rounded-xl !border ${
                                            decision === 'FAILED' ? '!bg-rose-50 !border-rose-500 !text-rose-700 font-bold' : '!border-slate-200'
                                        }`}
                                    >
                                        <CloseCircleOutlined className="mr-1.5 text-rose-600" /> Không đạt (Dừng đề tài)
                                    </Radio.Button>
                                ) : (
                                    <Radio.Button
                                        value="REVISION"
                                        className={`!h-auto min-h-[44px] py-2 !flex !items-center !justify-center !rounded-xl !border ${
                                            decision === 'REVISION' ? '!bg-amber-50 !border-amber-500 !text-amber-700 font-bold' : '!border-slate-200'
                                        }`}
                                    >
                                        <CloseCircleOutlined className="mr-1.5 text-amber-600" /> Yêu cầu sửa lại
                                    </Radio.Button>
                                )}
                            </Radio.Group>
                        </Form.Item>

                        <Form.Item
                            name="feedback"
                            label={<span className="font-semibold text-slate-700">Nhận xét / Góp ý chi tiết</span>}
                            rules={[{ required: decision === 'REVISION' || decision === 'FAILED', message: decision === 'FAILED' ? 'Bắt buộc nhập lý do đánh giá không đạt' : 'Vui lòng nhập nhận xét khi yêu cầu sửa' }]}
                        >
                            <TextArea
                                rows={4}
                                placeholder={
                                    decision === 'COMPLETED'
                                        ? 'Nhập lời khen hoặc dặn dò cho bước tiếp theo (tùy chọn)...'
                                        : decision === 'FAILED'
                                            ? 'Nêu rõ lý do không đạt yêu cầu tiến độ, khối lượng công việc chưa hoàn thành...'
                                            : 'Chỉ rõ các điểm sinh viên cần bổ sung, chỉnh sửa hoặc làm lại...'
                                }
                                className="rounded-lg text-sm"
                            />
                        </Form.Item>

                        {!isCheckpoint && decision === 'REVISION' && (
                            <Form.Item
                                name="newDueDate"
                                label={<span className="font-semibold text-slate-700">Gia hạn nộp lại (mới)</span>}
                                rules={[{ required: true, message: 'Vui lòng chọn hạn nộp mới khi yêu cầu sửa' }]}
                            >
                                <DatePicker
                                    showTime
                                    format="HH:mm DD/MM/YYYY"
                                    placeholder="Chọn hạn nộp mới"
                                    className="w-full rounded-lg h-10"
                                />
                            </Form.Item>
                        )}

                        <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 pt-3">
                            <Button
                                onClick={onClose}
                                disabled={submitting}
                                className="rounded-lg min-h-[40px] sm:min-h-0"
                            >
                                Đóng
                            </Button>
                            <Button
                                type="primary"
                                htmlType="submit"
                                loading={submitting}
                                danger={decision === 'FAILED'}
                                className={`rounded-lg px-5 sm:px-6 font-semibold shadow-sm min-h-[40px] sm:min-h-0 ${
                                    decision === 'COMPLETED' ? 'bg-emerald-600 hover:bg-emerald-700' : decision === 'FAILED' ? '' : 'bg-amber-600 hover:bg-amber-700'
                                }`}
                            >
                                {decision === 'COMPLETED'
                                    ? isCheckpoint ? 'Xác nhận Đạt' : 'Duyệt đạt'
                                    : decision === 'FAILED'
                                        ? 'Không đạt (Dừng đề tài)'
                                        : 'Yêu cầu sửa'}
                            </Button>
                        </div>
                    </Form>
                </div>
            </div>
        </Drawer>
    );
}
