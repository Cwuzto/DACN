import { useState, useEffect, useMemo } from 'react';
import {
    Drawer,
    Button,
    Form,
    Input,
    Radio,
    Descriptions,
    Tag,
    Space,
    Typography,
    Divider,
    message,
    Alert,
    Steps,
    Spin,
} from 'antd';
import {
    CheckCircleOutlined,
    CloseCircleOutlined,
    ClockCircleOutlined,
    ExclamationCircleOutlined,
    FilePdfOutlined,
    InfoCircleOutlined,
    SafetyCertificateOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { reviewBM02 } from '../../services/registrationService';
import { useQueryClient } from '@tanstack/react-query';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { getEffectivePermissions } from '../../auth/policyEvaluator';
import {
    useBm02AdvisorSignMutation,
    useBm02DepartmentSignMutation,
    useBm02Verification,
} from '../../queries/bm02VerificationQueries';

const { TextArea } = Input;
const { Text } = Typography;

const BM02_NOTE_FIELD_LABELS = {
    bm01ApprovedTitle: 'Tên đề tài đã duyệt (Đề cương đề tài ĐATN)',
    bm02ProposedTitle: 'Tên đề tài đề xuất (Đơn đăng ký đề tài ĐATN)',
    titleChangeReason: 'Lý do điều chỉnh tên đề tài',
    mainTasks: 'Nhiệm vụ chính',
    timelineMilestones: 'Các mốc thời gian & tiến độ',
    specialRequirements: 'Yêu cầu kỹ thuật đặc thù',
    topicTitle: 'Tên đề tài',
    objectives: 'Mục tiêu & Phạm vi nghiên cứu',
    technologies: 'Công nghệ & Phương pháp',
    deliverables: 'Sản phẩm dự kiến',
    summary: 'Nội dung tóm tắt',
    note: 'Ghi chú',
    notes: 'Ghi chú',
    reason: 'Lý do',
};

const IGNORED_META_KEYS = new Set(['taskType', 'formCode', 'submittedAt']);

const renderStudentSubmissionNotes = (rawContent) => {
    if (rawContent == null) return null;
    let parsed = null;
    if (typeof rawContent === 'object' && !Array.isArray(rawContent)) {
        parsed = rawContent;
    } else if (typeof rawContent === 'string') {
        const trimmed = rawContent.trim();
        if (!trimmed) return null;
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
            try {
                const candidate = JSON.parse(trimmed);
                if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
                    parsed = candidate;
                }
            } catch {
                parsed = null;
            }
        }
    }

    if (parsed) {
        const source = parsed.fields && typeof parsed.fields === 'object' && !Array.isArray(parsed.fields)
            ? parsed.fields
            : parsed;
        const entries = Object.entries(source).filter(([key, val]) => {
            if (IGNORED_META_KEYS.has(key)) return false;
            if (val === null || val === undefined) return false;
            if (typeof val === 'string' && !val.trim()) return false;
            return true;
        });

        if (entries.length > 0) {
            return (
                <div className="space-y-1.5">
                    {entries.map(([key, val]) => {
                        const label = BM02_NOTE_FIELD_LABELS[key] || key;
                        const displayVal = typeof val === 'object' ? JSON.stringify(val) : String(val).trim();
                        return (
                            <div key={key} className="text-xs text-slate-700 leading-relaxed">
                                <span className="font-semibold text-slate-800">{label}: </span>
                                <span className="whitespace-pre-wrap">{displayVal}</span>
                            </div>
                        );
                    })}
                </div>
            );
        }
    }

    return (
        <p className="text-xs text-slate-600 whitespace-pre-wrap m-0">
            {String(rawContent)}
        </p>
    );
};

export default function BM02ReviewDrawer({
    open,
    onClose,
    registration,
    onSuccess,
}) {
    const [form] = Form.useForm();
    const [submitting, setSubmitting] = useState(false);
    const [selectedAction, setSelectedAction] = useState('APPROVE');
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const queryClient = useQueryClient();

    useEffect(() => {
        if (open && registration) {
            form.resetFields();
            form.setFieldsValue({
                action: 'APPROVE',
                issues: '',
                note: '',
            });
            setSelectedAction('APPROVE');
        }
    }, [open, registration, form]);

    const handleActionChange = (e) => {
        const val = e.target.value;
        setSelectedAction(val);
    };

    const submission = registration?.currentBM02Submission;
    const submissionId = submission?.id || registration?.currentBM02SubmissionId || null;
    const semesterId = registration?.semesterId || registration?.topic?.semesterId || undefined;
    const department = registration?.topic?.mentor?.department || registration?.topic?.proposedBy?.department || undefined;

    const effectivePermissions = useMemo(
        () => getEffectivePermissions(user, { semesterId, department }),
        [user, semesterId, department],
    );

    const canAdvisorSign = effectivePermissions.has('BM02_ADVISOR_SIGN')
        && Number(registration?.topic?.mentorId) === Number(user?.id);
    const canDepartmentSign = effectivePermissions.has('BM02_DEPARTMENT_SIGN');
    const canAcademicReview = effectivePermissions.has('BM02_REVIEW');

    const verificationQuery = useBm02Verification(scope, submissionId, open && Boolean(submissionId));
    const verification = verificationQuery.data || null;
    const advisorSignMutation = useBm02AdvisorSignMutation(scope);
    const departmentSignMutation = useBm02DepartmentSignMutation(scope);

    const isPendingSubmission = !submission?.outcome || submission.outcome === 'PENDING_REVIEW';
    const isVerificationLoading = Boolean(submissionId) && verificationQuery.isPending;
    const isSignatureChainIncomplete = Boolean(
        verification && !verification.isHistorical && !verification.allValid,
    );

    const handleAdvisorSign = async () => {
        if (!submissionId) return;
        try {
            await advisorSignMutation.mutateAsync({
                submissionId,
                expectedPayloadHash: verification?.payloadHash || submission?.payloadHash || null,
            });
            message.success('GVHD đã ký xác nhận Đơn đăng ký đề tài ĐATN.');
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) }),
                onSuccess ? Promise.resolve(onSuccess()) : Promise.resolve(),
            ]);
        } catch (error) {
            message.error(error?.message || 'Không thể ký xác nhận GVHD.');
        }
    };

    const handleDepartmentSign = async () => {
        if (!submissionId) return;
        try {
            await departmentSignMutation.mutateAsync({
                submissionId,
                expectedPayloadHash: verification?.payloadHash || submission?.payloadHash || null,
            });
            message.success('Phụ trách bộ môn đã ký xác nhận Đơn đăng ký đề tài ĐATN.');
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) }),
                onSuccess ? Promise.resolve(onSuccess()) : Promise.resolve(),
            ]);
        } catch (error) {
            message.error(error?.message || 'Không thể ký xác nhận bộ môn.');
        }
    };

    const handleSubmit = async (values) => {
        if (!registration?.id) return;
        if (isSignatureChainIncomplete) {
            message.warning('Đơn đăng ký đề tài ĐATN chưa đủ 3 xác nhận hợp lệ để thẩm định học vụ.');
            return;
        }

        const action = values.action;
        if (action !== 'APPROVE' && action !== 'RETURN_FOR_REVISION') {
            message.error('Hành động thẩm định không hợp lệ');
            return;
        }

        const issuesText = values.issues?.trim() || '';
        if (action === 'RETURN_FOR_REVISION' && !issuesText) {
            message.error('Vui lòng nhập lý do / nội dung yêu cầu chỉnh sửa!');
            form.setFields([
                {
                    name: 'issues',
                    errors: ['Nội dung yêu cầu chỉnh sửa là bắt buộc khi trả hồ sơ!'],
                },
            ]);
            return;
        }

        const payload = {
            action,
            issues: action === 'RETURN_FOR_REVISION'
                ? [issuesText]
                : (values.note?.trim() ? [values.note.trim()] : []),
        };

        try {
            setSubmitting(true);
            const res = await reviewBM02(registration.id, payload);
            if (res.success || res.submission) {
                message.success(
                    action === 'APPROVE'
                        ? 'Đã phê duyệt đơn đăng ký đề tài thành công!'
                        : 'Đã gửi yêu cầu chỉnh sửa đơn đăng ký đề tài cho sinh viên.'
                );
                if (onSuccess) onSuccess(res.data || res);
                await queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) });
                if (onClose) onClose();
            } else {
                message.error(res.message || 'Không thể cập nhật kết quả thẩm định');
            }
        } catch (error) {
            message.error(error?.message || 'Đã xảy ra lỗi khi thẩm định hồ sơ');
        } finally {
            setSubmitting(false);
        }
    };

    const attemptNo = submission?.attemptNo || registration?.attemptNo || 1;
    const fileUrl = submission?.fileUrl;

    const verificationSteps = [
        { key: 'student', title: 'Sinh viên nộp & xác nhận', data: verification?.student },
        { key: 'advisor', title: 'GVHD ký xác nhận', data: verification?.advisor },
        { key: 'department', title: 'Phụ trách bộ môn ký', data: verification?.department },
    ];

    const renderStepDescription = (stepData) => {
        if (!stepData?.signed) {
            return <Tag color="default">Chờ xác nhận</Tag>;
        }
        if (stepData.valid === true) {
            return (
                <div className="text-xs text-emerald-700 space-y-0.5">
                    <Tag color="success">Đã xác thực nội bộ</Tag>
                    <div>
                        {stepData.signer?.fullName || 'N/A'}
                        {stepData.signedAt ? ` · ${dayjs(stepData.signedAt).format('DD/MM/YYYY HH:mm')}` : ''}
                    </div>
                </div>
            );
        }
        return <Tag color="error">Không khớp phiên bản</Tag>;
    };

    return (
        <Drawer
            title={(
                <div className="flex items-center gap-2">
                    <CheckCircleOutlined className="text-teal-600 text-lg" />
                    <span className="font-bold text-slate-800">Thẩm định Đơn Đăng Ký Đề Tài</span>
                </div>
            )}
            open={open}
            onClose={onClose}
            size={580}
            destroyOnHidden
            footer={(
                <div className="flex justify-end gap-2 py-1">
                    <Button onClick={onClose} disabled={submitting}>
                        Đóng
                    </Button>
                    {canAcademicReview && (
                        <Button
                            type="primary"
                            icon={selectedAction === 'APPROVE' ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
                            loading={submitting}
                            disabled={isVerificationLoading || isSignatureChainIncomplete}
                            onClick={() => form.submit()}
                            className={selectedAction === 'APPROVE' ? '!bg-teal-600 hover:!bg-teal-700' : '!bg-amber-600 hover:!bg-amber-700'}
                        >
                            {selectedAction === 'APPROVE' ? 'Xác nhận Phê duyệt Đơn' : 'Xác nhận Yêu cầu Sửa đổi'}
                        </Button>
                    )}
                </div>
            )}
        >
            <div className="space-y-4">
                {/* Thông tin hồ sơ sinh viên & đề tài */}
                <Descriptions
                    size="small"
                    bordered
                    column={1}
                    className="bg-slate-50/60 rounded-lg overflow-hidden"
                >
                    <Descriptions.Item label={<Text strong>Sinh viên</Text>}>
                        <div>
                            <span className="font-bold text-slate-900">{registration?.student?.fullName || 'N/A'}</span>
                            <span className="text-xs text-slate-500 font-mono ml-2">({registration?.student?.code || 'N/A'})</span>
                            {registration?.student?.class && (
                                <span className="text-xs text-slate-600 ml-2">Lớp: {registration?.student?.class}</span>
                            )}
                        </div>
                    </Descriptions.Item>
                    <Descriptions.Item label={<Text strong>Tên Đề cương đề tài ĐATN</Text>}>
                        <span className="font-medium text-slate-800">
                            {submission?.bm01ApprovedTitle || registration?.bm01ApprovedTitleSnapshot || registration?.topic?.title || 'Chưa cập nhật'}
                        </span>
                    </Descriptions.Item>
                    {submission?.bm02ProposedTitle && (
                        <Descriptions.Item label={<Text strong>Tên đề tài đề xuất (Đơn đăng ký đề tài ĐATN)</Text>}>
                            <span className="font-semibold text-blue-700">
                                {submission.bm02ProposedTitle}
                            </span>
                        </Descriptions.Item>
                    )}
                    {submission?.titleChangeReason && (
                        <Descriptions.Item label={<Text strong>Lý do điều chỉnh tên</Text>}>
                            <span className="text-amber-800 text-xs italic">
                                {submission.titleChangeReason}
                            </span>
                        </Descriptions.Item>
                    )}
                    <Descriptions.Item label={<Text strong>Giảng viên hướng dẫn</Text>}>
                        <span className="text-slate-700">
                            {registration?.topic?.mentor?.fullName || 'Chưa phân công'}
                        </span>
                    </Descriptions.Item>
                    <Descriptions.Item label={<Text strong>Lần nộp hồ sơ</Text>}>
                        <Tag color={attemptNo > 1 ? 'volcano' : 'blue'}>
                            Lần {attemptNo}
                        </Tag>
                    </Descriptions.Item>
                    <Descriptions.Item label={<Text strong>Trạng thái hiện tại</Text>}>
                        <Tag color={registration?.status === 'BM02_RESUBMITTED' ? 'purple' : 'cyan'}>
                            {registration?.status}
                        </Tag>
                    </Descriptions.Item>
                    {fileUrl && (
                        <Descriptions.Item label={<Text strong>Tệp đơn đăng ký đề tài</Text>}>
                            <a
                                href={fileUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 text-blue-600 hover:text-blue-800 font-medium text-xs bg-blue-50 px-2.5 py-1 rounded border border-blue-200"
                            >
                                <FilePdfOutlined />
                                <span>Xem tài liệu đề cương đã nộp</span>
                            </a>
                        </Descriptions.Item>
                    )}
                    {submission?.content && (
                        <Descriptions.Item label={<Text strong>Ghi chú sinh viên</Text>}>
                            {renderStudentSubmissionNotes(submission.content)}
                        </Descriptions.Item>
                    )}
                </Descriptions>

                <Divider titlePlacement="left" className="!my-2 text-xs font-bold text-slate-500">
                    CHUỖI XÁC NHẬN ĐƠN ĐĂNG KÝ ĐỀ TÀI ĐATN (3 BƯỚC)
                </Divider>

                {submissionId ? (
                    verificationQuery.isPending ? (
                        <div className="py-4 text-center">
                            <Spin size="small" />
                        </div>
                    ) : verificationQuery.isError ? (
                        <Alert
                            type="error"
                            showIcon
                            title="Không thể tải trạng thái xác thực Đơn đăng ký đề tài ĐATN"
                            description={verificationQuery.error?.message || 'Vui lòng thử lại.'}
                        />
                    ) : (
                        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-3">
                            {verification?.isHistorical && (
                                <Tag color="default">Hồ sơ lịch sử (trước quy trình ký 3 bước)</Tag>
                            )}
                            <Steps
                                direction="vertical"
                                size="small"
                                items={verificationSteps.map((step) => ({
                                    title: <span className="text-xs font-semibold text-slate-800">{step.title}</span>,
                                    description: renderStepDescription(step.data),
                                    status: step.data?.valid === true
                                        ? 'finish'
                                        : step.data?.signed
                                            ? 'error'
                                            : 'wait',
                                    icon: step.data?.valid === true
                                        ? <CheckCircleOutlined />
                                        : step.data?.signed
                                            ? <ExclamationCircleOutlined />
                                            : <ClockCircleOutlined />,
                                }))}
                            />
                            <div className="flex flex-wrap gap-2">
                                {canAdvisorSign && isPendingSubmission && verification?.student?.valid && !verification?.advisor?.valid && (
                                    <Button
                                        type="primary"
                                        size="small"
                                        icon={<SafetyCertificateOutlined />}
                                        loading={advisorSignMutation.isPending}
                                        onClick={handleAdvisorSign}
                                    >
                                        Ký xác nhận GVHD
                                    </Button>
                                )}
                                {canDepartmentSign && isPendingSubmission && verification?.student?.valid && verification?.advisor?.valid && !verification?.department?.valid && (
                                    <Button
                                        type="primary"
                                        size="small"
                                        icon={<SafetyCertificateOutlined />}
                                        loading={departmentSignMutation.isPending}
                                        onClick={handleDepartmentSign}
                                    >
                                        Ký xác nhận Bộ môn
                                    </Button>
                                )}
                            </div>
                        </div>
                    )
                ) : null}

                {isSignatureChainIncomplete && (
                    <Alert
                        type="warning"
                        showIcon
                        title="Chưa thể thẩm định học vụ"
                        description="Đơn đăng ký đề tài ĐATN mới chưa đủ 3 xác nhận hợp lệ (Sinh viên → GVHD → Phụ trách bộ môn). Vui lòng hoàn tất các bước xác nhận trước khi thẩm định."
                        className="text-xs"
                    />
                )}

                <Alert
                    title="Quy chuẩn Thẩm định Viện"
                    description="Viện trưởng / Đại diện Viện thẩm định chỉ có 2 hành động hợp lệ: Phê duyệt nếu đề cương đạt chuẩn, hoặc Yêu cầu chỉnh sửa kèm lý do cụ thể. Sinh viên sẽ nhận được thông báo để chỉnh sửa trong thời hạn quy định."
                    type="info"
                    showIcon
                    icon={<InfoCircleOutlined />}
                    className="text-xs"
                />

                <Divider titlePlacement="left" className="!my-2 text-xs font-bold text-slate-500">
                    KẾT QUẢ THẨM ĐỊNH
                </Divider>

                {/* Form quyết định thẩm định */}
                <Form
                    form={form}
                    layout="vertical"
                    onFinish={handleSubmit}
                    initialValues={{ action: 'APPROVE', issues: '', note: '' }}
                >
                    <Form.Item
                        name="action"
                        label={<Text strong>Quyết định thẩm định</Text>}
                        rules={[{ required: true, message: 'Vui lòng chọn kết quả thẩm định!' }]}
                    >
                        <Radio.Group onChange={handleActionChange} className="w-full">
                            <Space orientation="vertical" className="w-full">
                                <Radio
                                    value="APPROVE"
                                    className="p-3 border rounded-lg border-emerald-200 bg-emerald-50/50 hover:bg-emerald-50 w-full"
                                >
                                    <div className="inline-block ml-1">
                                        <div className="font-semibold text-emerald-800">
                                            <CheckCircleOutlined className="mr-1.5 text-emerald-600" />
                                            Phê duyệt
                                        </div>
                                        <div className="text-xs text-emerald-600">
                                            Đề cương đạt yêu cầu, sẵn sàng để ban hành Quyết định giao đề tài.
                                        </div>
                                    </div>
                                </Radio>
                                <Radio
                                    value="RETURN_FOR_REVISION"
                                    className="p-3 border rounded-lg border-amber-200 bg-amber-50/50 hover:bg-amber-50 w-full"
                                >
                                    <div className="inline-block ml-1">
                                        <div className="font-semibold text-amber-800">
                                            <CloseCircleOutlined className="mr-1.5 text-amber-600" />
                                            Yêu cầu chỉnh sửa
                                        </div>
                                        <div className="text-xs text-amber-600">
                                            Yêu cầu sinh viên bổ sung, chỉnh sửa nội dung theo góp ý thẩm định.
                                        </div>
                                    </div>
                                </Radio>
                            </Space>
                        </Radio.Group>
                    </Form.Item>

                    {selectedAction === 'RETURN_FOR_REVISION' && (
                        <Form.Item
                            name="issues"
                            label={<Text strong className="text-amber-800">Nội dung yêu cầu chỉnh sửa (Bắt buộc)</Text>}
                            rules={[
                                {
                                    required: true,
                                    message: 'Vui lòng nhập lý do / nội dung yêu cầu sinh viên chỉnh sửa!',
                                },
                                {
                                    validator: (_, val) => {
                                        if (!val || !val.trim()) {
                                            return Promise.reject(new Error('Nội dung yêu cầu chỉnh sửa không được để trống!'));
                                        }
                                        return Promise.resolve();
                                    },
                                },
                            ]}
                        >
                            <TextArea
                                rows={4}
                                placeholder="Ghi rõ các thiếu sót, nội dung chưa đạt hoặc chỉ dẫn cụ thể cho sinh viên..."
                                showCount
                                maxLength={1000}
                            />
                        </Form.Item>
                    )}

                    {selectedAction === 'APPROVE' && (
                        <Form.Item
                            name="note"
                            label={<Text strong className="text-slate-700">Ghi chú phê duyệt (Tùy chọn)</Text>}
                        >
                            <TextArea
                                rows={3}
                                placeholder="Ghi chú thêm nếu có (ví dụ: Lưu ý trong quá trình triển khai)..."
                                showCount
                                maxLength={500}
                            />
                        </Form.Item>
                    )}
                </Form>
            </div>
        </Drawer>
    );
}
