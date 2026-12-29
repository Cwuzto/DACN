import { useState, useEffect, useMemo } from 'react';
import { getSafeAttachmentUrl } from '../../utils/portalSafety';
import {
    Modal,
    Button,
    Form,
    Input,
    Radio,
    Tag,
    Typography,
    message,
    Alert,
    Spin,
    Tabs,
} from 'antd';
import {
    AuditOutlined,
    CheckCircleOutlined,
    CloseCircleOutlined,
    CloseOutlined,
    ClockCircleOutlined,
    ExclamationCircleOutlined,
    FilePdfOutlined,
    FileTextOutlined,
    SafetyCertificateOutlined,
    UserOutlined,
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
import BM02PrintSheet from '../prints/BM02PrintSheet';
import ResponsiveA4Preview from '../prints/ResponsiveA4Preview';
import useMobileViewport from '../../hooks/useMobileViewport';

const { TextArea } = Input;
const { Text } = Typography;

export default function BM02ReviewDrawer({
    open,
    onClose,
    registration,
    onSuccess,
}) {
    const [form] = Form.useForm();
    const [submitting, setSubmitting] = useState(false);
    const [selectedAction, setSelectedAction] = useState('APPROVE');
    const [compactTab, setCompactTab] = useState('preview');
    const { isCompact } = useMobileViewport();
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
            setCompactTab('preview');
        }
    }, [open, registration, form]);

    const handleActionChange = (e) => {
        setSelectedAction(e.target.value);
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

    const isStudentSigned = Boolean(verification?.student?.valid || submission?.studentSignatureEventId);
    const isAdvisorSigned = Boolean(verification?.advisor?.valid || submission?.advisorSignatureEventId);
    const isDepartmentSigned = Boolean(verification?.department?.valid || submission?.departmentSignatureEventId);

    // Cho phép Giám đốc chương trình/Phụ trách bộ môn ký Bộ môn + Phê duyệt trong 1 lần bấm khi đã có xác nhận SV & GVHD
    const canAutoDeptSignOnApprove = Boolean(
        selectedAction === 'APPROVE'
        && canDepartmentSign
        && isPendingSubmission
        && isStudentSigned
        && isAdvisorSigned
        && !isDepartmentSigned,
    );

    const isSignatureChainBlocked = Boolean(
        selectedAction === 'APPROVE'
        && verification
        && !verification.isHistorical
        && !verification.allValid
        && !canAutoDeptSignOnApprove,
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
        if (isSignatureChainBlocked) {
            message.warning('Đơn đăng ký đề tài ĐATN chưa đủ xác nhận của Sinh viên và GVHD để phê duyệt.');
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
            if (action === 'APPROVE' && canAutoDeptSignOnApprove && submissionId) {
                await departmentSignMutation.mutateAsync({
                    submissionId,
                    expectedPayloadHash: verification?.payloadHash || submission?.payloadHash || null,
                });
            }

            const res = await reviewBM02(registration.id, payload);
            if (res.success || res.submission) {
                message.success(
                    action === 'APPROVE'
                        ? 'Đã ký xác nhận và phê duyệt Đơn đăng ký đề tài ĐATN thành công!'
                        : 'Đã gửi yêu cầu chỉnh sửa Đơn đăng ký đề tài ĐATN cho sinh viên.',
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
    const approvedTitle = submission?.bm01ApprovedTitle || registration?.bm01ApprovedTitleSnapshot || registration?.topic?.title || '';
    const proposedTitle = submission?.bm02ProposedTitle || '';
    const isTitleRefined = Boolean(approvedTitle && proposedTitle && approvedTitle.trim() !== proposedTitle.trim());

    const verificationSteps = [
        { key: 'student', label: 'Sinh viên', data: verification?.student, signedFallback: isStudentSigned },
        { key: 'advisor', label: 'GVHD', data: verification?.advisor, signedFallback: isAdvisorSigned },
        { key: 'department', label: 'Bộ môn', data: verification?.department, signedFallback: isDepartmentSigned },
    ];

    const primaryButtonLabel = selectedAction === 'APPROVE'
        ? (canAutoDeptSignOnApprove ? 'Ký Bộ môn & Phê duyệt' : 'Phê duyệt đơn đăng ký')
        : 'Gửi yêu cầu chỉnh sửa';

    const previewPane = (
        <div className="flex flex-col gap-3 min-w-0">
            {(isTitleRefined || submission?.titleChangeReason || fileUrl) && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-1.5 text-xs">
                    {isTitleRefined && (
                        <>
                            <div>
                                <span className="font-semibold text-slate-600">Tên đề cương đã duyệt: </span>
                                <span className="text-slate-700">{approvedTitle}</span>
                            </div>
                            <div>
                                <span className="font-semibold text-blue-700">Tên đề tài đề xuất mới: </span>
                                <span className="font-semibold text-blue-800">{proposedTitle}</span>
                            </div>
                        </>
                    )}
                    {submission?.titleChangeReason && (
                        <div>
                            <span className="font-semibold text-amber-800">Lý do điều chỉnh: </span>
                            <span className="italic text-amber-900">{submission.titleChangeReason}</span>
                        </div>
                    )}
                    {getSafeAttachmentUrl(fileUrl) && (
                        <div className="pt-1">
                            <a
                                href={getSafeAttachmentUrl(fileUrl)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 text-blue-600 hover:text-blue-800 font-medium bg-blue-50 px-2.5 py-1.5 rounded border border-blue-200"
                            >
                                <FilePdfOutlined />
                                <span>Mở tệp đính kèm</span>
                            </a>
                        </div>
                    )}
                </div>
            )}

            <ResponsiveA4Preview
                maxScale={isCompact ? 0.95 : 0.85}
                minHeight={isCompact ? '52vh' : '66vh'}
                maxHeight={isCompact ? '68vh' : '78vh'}
                className="flex-1"
            >
                <BM02PrintSheet
                    registration={registration || {}}
                    submission={submission}
                    verification={verification}
                />
            </ResponsiveA4Preview>
        </div>
    );

    const reviewPane = (
        <div className="flex flex-col gap-4 min-w-0">
            {/* Chuỗi xác nhận 3 bước dạng gọn */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                        Chuỗi xác nhận
                    </span>
                    {verification?.isHistorical && (
                        <Tag color="default" className="m-0 text-[11px]">Hồ sơ lịch sử</Tag>
                    )}
                </div>

                {isVerificationLoading ? (
                    <div className="py-3 text-center">
                        <Spin size="small" />
                    </div>
                ) : verificationQuery.isError ? (
                    <Alert
                        type="error"
                        showIcon
                        title="Không thể tải trạng thái xác thực"
                        description={verificationQuery.error?.message || 'Vui lòng thử lại.'}
                    />
                ) : (
                    <div className="space-y-2">
                        {verificationSteps.map((step) => {
                            const valid = step.data?.valid === true || (!verification && step.signedFallback);
                            const signedError = !valid && step.data?.signed;
                            return (
                                <div
                                    key={step.key}
                                    className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                                        valid
                                            ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                                            : signedError
                                            ? 'border-rose-200 bg-rose-50/70 text-rose-900'
                                            : 'border-slate-200 bg-white text-slate-600'
                                    }`}
                                >
                                    <div className="min-w-0">
                                        <div className="font-semibold flex items-center gap-1.5">
                                            {valid ? (
                                                <CheckCircleOutlined className="text-emerald-600" />
                                            ) : signedError ? (
                                                <ExclamationCircleOutlined className="text-rose-600" />
                                            ) : (
                                                <ClockCircleOutlined className="text-slate-400" />
                                            )}
                                            <span>{step.label}</span>
                                        </div>
                                        {valid && (step.data?.signer?.fullName || step.data?.signedAt) && (
                                            <div className="text-[11px] text-emerald-800/80 mt-0.5 truncate">
                                                {step.data?.signer?.fullName || ''}
                                                {step.data?.signedAt ? ` · ${dayjs(step.data.signedAt).format('DD/MM/YYYY HH:mm')}` : ''}
                                            </div>
                                        )}
                                    </div>
                                    <Tag
                                        color={valid ? 'success' : signedError ? 'error' : 'default'}
                                        className="m-0 text-[11px] shrink-0"
                                    >
                                        {valid ? 'Đã xác nhận' : signedError ? 'Lệch phiên bản' : 'Chờ ký'}
                                    </Tag>
                                </div>
                            );
                        })}

                        <div className="flex flex-wrap gap-2 pt-1">
                            {canAdvisorSign && isPendingSubmission && isStudentSigned && !isAdvisorSigned && (
                                <Button
                                    type="primary"
                                    size={isCompact ? 'middle' : 'small'}
                                    icon={<SafetyCertificateOutlined />}
                                    loading={advisorSignMutation.isPending}
                                    className={isCompact ? 'min-h-[40px]' : undefined}
                                    onClick={handleAdvisorSign}
                                >
                                    Ký xác nhận GVHD
                                </Button>
                            )}
                            {canDepartmentSign && isPendingSubmission && isStudentSigned && isAdvisorSigned && !isDepartmentSigned && (
                                <Button
                                    size={isCompact ? 'middle' : 'small'}
                                    icon={<SafetyCertificateOutlined />}
                                    loading={departmentSignMutation.isPending}
                                    className={isCompact ? 'min-h-[40px]' : undefined}
                                    onClick={handleDepartmentSign}
                                >
                                    Chỉ ký Bộ môn
                                </Button>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {isSignatureChainBlocked && (
                <Alert
                    type="warning"
                    showIcon
                    title="Chưa đủ xác nhận để phê duyệt"
                    description="Cần hoàn tất xác nhận của Sinh viên và GVHD trước khi Viện phê duyệt đơn đăng ký."
                    className="text-xs rounded-xl"
                />
            )}

            {/* Form quyết định thẩm định */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 flex-1">
                <Form
                    form={form}
                    layout="vertical"
                    onFinish={handleSubmit}
                    onFinishFailed={() => {
                        if (isCompact) setCompactTab('review');
                    }}
                    initialValues={{ action: 'APPROVE', issues: '', note: '' }}
                >
                    <Form.Item
                        name="action"
                        label={<Text strong className="text-slate-800">Quyết định thẩm định</Text>}
                        rules={[{ required: true, message: 'Vui lòng chọn kết quả thẩm định!' }]}
                        className="mb-4"
                    >
                        <Radio.Group onChange={handleActionChange} className="w-full">
                            <div className="grid grid-cols-1 gap-2.5">
                                <Radio
                                    value="APPROVE"
                                    className={`!m-0 p-3 border rounded-xl w-full transition-colors ${
                                        selectedAction === 'APPROVE'
                                            ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500/30'
                                            : 'border-slate-200 bg-white hover:border-emerald-300'
                                    }`}
                                >
                                    <div className="ml-1">
                                        <div className="font-semibold text-emerald-800 text-sm">
                                            Phê duyệt đơn đăng ký
                                        </div>
                                        <div className="text-xs text-slate-600">
                                            Hồ sơ hợp lệ, chuyển sang lập Quyết định giao đề tài.
                                        </div>
                                    </div>
                                </Radio>
                                <Radio
                                    value="RETURN_FOR_REVISION"
                                    className={`!m-0 p-3 border rounded-xl w-full transition-colors ${
                                        selectedAction === 'RETURN_FOR_REVISION'
                                            ? 'border-amber-500 bg-amber-50/70 ring-1 ring-amber-500/30'
                                            : 'border-slate-200 bg-white hover:border-amber-300'
                                    }`}
                                >
                                    <div className="ml-1">
                                        <div className="font-semibold text-amber-800 text-sm">
                                            Yêu cầu chỉnh sửa
                                        </div>
                                        <div className="text-xs text-slate-600">
                                            Trả lại hồ sơ kèm góp ý cụ thể để sinh viên cập nhật.
                                        </div>
                                    </div>
                                </Radio>
                            </div>
                        </Radio.Group>
                    </Form.Item>

                    {selectedAction === 'RETURN_FOR_REVISION' ? (
                        <Form.Item
                            name="issues"
                            label={<Text strong className="text-amber-800">Nội dung yêu cầu chỉnh sửa</Text>}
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
                            className="mb-0"
                        >
                            <TextArea
                                rows={4}
                                placeholder="Ghi rõ nội dung cần chỉnh sửa cho sinh viên..."
                                showCount
                                maxLength={1000}
                            />
                        </Form.Item>
                    ) : (
                        <Form.Item
                            name="note"
                            label={<Text strong className="text-slate-700">Ghi chú phê duyệt</Text>}
                            className="mb-0"
                        >
                            <TextArea
                                rows={3}
                                placeholder="Ghi chú thêm nếu có..."
                                showCount
                                maxLength={500}
                            />
                        </Form.Item>
                    )}
                </Form>
            </div>
        </div>
    );

    return (
        <Modal
            open={open}
            onCancel={onClose}
            width={isCompact ? 'calc(100vw - 16px)' : 1140}
            centered
            destroyOnHidden
            title={(
                <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-100 text-teal-700">
                            <SafetyCertificateOutlined className="text-base" />
                        </span>
                        <div className="min-w-0">
                            <div className="font-bold text-slate-900 text-sm sm:text-base leading-tight">
                                Thẩm định Đơn đăng ký đề tài ĐATN
                            </div>
                            <div className="text-xs font-normal text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                                    <UserOutlined />
                                    {registration?.student?.fullName || 'Sinh viên'}
                                </span>
                                {registration?.student?.code && (
                                    <span className="font-mono text-slate-500">({registration.student.code})</span>
                                )}
                                <Tag color={attemptNo > 1 ? 'volcano' : 'blue'} className="m-0 text-[11px]">
                                    Lần nộp {attemptNo}
                                </Tag>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            footer={(
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <div className="text-xs text-slate-500 hidden sm:block">
                        {canAutoDeptSignOnApprove
                            ? 'Bấm phê duyệt sẽ tự động ký xác nhận cấp Bộ môn và chuyển sang tab Quyết định.'
                            : 'Kiểm tra kỹ phiếu đăng ký trước khi xác nhận quyết định.'}
                    </div>
                    <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                        <Button
                            icon={<CloseOutlined />}
                            onClick={onClose}
                            disabled={submitting}
                            className="w-full sm:w-auto min-h-[40px] sm:min-h-0"
                        >
                            Đóng
                        </Button>
                        {canAcademicReview && (
                            <Button
                                type="primary"
                                icon={selectedAction === 'APPROVE' ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
                                loading={submitting || departmentSignMutation.isPending}
                                disabled={isVerificationLoading || isSignatureChainBlocked}
                                onClick={() => form.submit()}
                                className={`w-full sm:w-auto min-h-[40px] sm:min-h-0 ${
                                    selectedAction === 'APPROVE'
                                        ? 'bg-teal-600 hover:bg-teal-700 border-teal-600 font-semibold'
                                        : 'bg-amber-600 hover:bg-amber-700 border-amber-600 font-semibold'
                                }`}
                            >
                                {primaryButtonLabel}
                            </Button>
                        )}
                    </div>
                </div>
            )}
            styles={{
                body: {
                    padding: isCompact ? '10px 12px 14px' : '12px 20px',
                },
            }}
        >
            {isCompact ? (
                <Tabs
                    activeKey={compactTab}
                    onChange={setCompactTab}
                    items={[
                        {
                            key: 'preview',
                            forceRender: true,
                            label: (
                                <span className="inline-flex items-center gap-1.5">
                                    <FileTextOutlined />
                                    <span>Bản xem A4</span>
                                </span>
                            ),
                            children: previewPane,
                        },
                        {
                            key: 'review',
                            forceRender: true,
                            label: (
                                <span className="inline-flex items-center gap-1.5">
                                    <AuditOutlined />
                                    <span>Thẩm định &amp; Ký duyệt</span>
                                </span>
                            ),
                            children: reviewPane,
                        },
                    ]}
                />
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    {/* Cột trái (7/12): Xem trước trực tiếp Phiếu đăng ký đề tài A4 */}
                    <div className="lg:col-span-7 flex flex-col min-w-0">
                        {previewPane}
                    </div>

                    {/* Cột phải (5/12): Chuỗi xác nhận & Bảng quyết định thẩm định */}
                    <div className="lg:col-span-5 flex flex-col min-w-0">
                        {reviewPane}
                    </div>
                </div>
            )}
        </Modal>
    );
}
