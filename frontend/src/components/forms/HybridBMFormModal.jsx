import React, { useState, useEffect, useRef } from 'react';
import { Modal, Form, Input, InputNumber, Radio, Upload, Button, message, Alert, Typography, Divider, Space } from 'antd';
import { UploadOutlined, FilePdfOutlined, FileTextOutlined, CheckCircleOutlined, InfoCircleOutlined, DeleteOutlined, RobotOutlined, EyeOutlined, EyeInvisibleOutlined } from '@ant-design/icons';
import uploadService from '../../services/uploadService';
import { uploadGovernedAsset } from '../../services/resumableUploadService';
import BM01CopilotDrawer from '../student/BM01CopilotDrawer';
import aiService from '../../services/aiService';
import useAuthStore from '../../stores/authStore';

const { TextArea } = Input;
const { Text, Title } = Typography;

const FORM_CONFIGS = {
    BM01: {
        code: 'BM01',
        title: 'Đề cương đề tài ĐATN',
        subtitle: 'Nhập tên đề tài và tải lên tệp PDF đề cương chính thức',
        fields: [
            { name: 'topicTitle', label: 'Tên đề tài', type: 'input', required: true, placeholder: 'Nhập tên đề tài chính xác' },
        ],
        fileRequired: true,
        fileHint: 'Chỉ chấp nhận tệp PDF (.pdf, tối đa 20MB). Bản nộp đầu tiên là bản chính thức và không thể thay thế.',
    },
    BM01_INITIAL_SUBMISSION: {
        code: 'BM01',
        title: 'Đề cương đề tài ĐATN',
        subtitle: 'Nhập tên đề tài và tải lên tệp PDF đề cương chính thức',
        fields: [
            { name: 'topicTitle', label: 'Tên đề tài', type: 'input', required: true, placeholder: 'Nhập tên đề tài chính xác' },
        ],
        fileRequired: true,
        fileHint: 'Chỉ chấp nhận tệp PDF (.pdf, tối đa 20MB). Bản nộp đầu tiên là bản chính thức và không thể thay thế.',
    },
    BM01_RESUBMISSION: {
        code: 'BM01',
        title: 'Nộp lại Đề cương đề tài ĐATN (v2)',
        subtitle: 'Nhập tên đề tài và đính kèm bản đề cương đã tiếp thu, chỉnh sửa theo yêu cầu của Hội đồng (chỉ nộp 1 lần)',
        fields: [
            { name: 'topicTitle', label: 'Tên đề tài', type: 'input', required: true, placeholder: 'Nhập tên đề tài chính xác' },
        ],
        fileRequired: true,
        fileHint: 'Chỉ chấp nhận tệp PDF đề cương đã chỉnh sửa v2 (.pdf, tối đa 20MB, chỉ nộp 1 lần duy nhất).',
    },
    BM02: {
        code: 'BM02',
        title: 'Phiếu đăng ký đề tài',
        subtitle: 'Kiểm tra thông tin và xác nhận tên đề tài trực tuyến',
        fields: [
            { name: 'bm01ApprovedTitle', label: 'Tên đề tài đã duyệt tại Đề cương đề tài ĐATN', type: 'readonly', required: false },
            { name: 'bm02ProposedTitle', label: 'Tên đề tài đăng ký chính thức', type: 'input', required: true, placeholder: 'Nhập tên đề tài đăng ký chính thức' },
        ],
        fileRequired: false,
        fileHint: '',
    },
    BM03_CHECKPOINT_1: {
        code: 'BM03',
        title: 'Báo cáo Tiến độ Đợt 1 (Tuần 6)',
        subtitle: 'Báo cáo khối lượng công việc hoàn thành đợt 1 (Mục tiêu tối thiểu >= 40%)',
        fields: [
            { name: 'progressPercent', label: 'Khối lượng hoàn thành (%)', type: 'number', min: 0, max: 100, required: true, placeholder: 'Nhập % (0 - 100)' },
            { name: 'completedWork', label: 'Công việc & Module đã hoàn thành', type: 'textarea', required: true, rows: 3, placeholder: 'Liệt kê các tính năng, tài liệu, kết quả đã hoàn thành' },
            { name: 'issues', label: 'Khó khăn & Vướng mắc kỹ thuật', type: 'textarea', required: false, rows: 2, placeholder: 'Nêu các khó khăn về công nghệ, thuật toán, dữ liệu cần GVHD hướng dẫn' },
            { name: 'nextStepPlan', label: 'Kế hoạch giai đoạn tiếp theo', type: 'textarea', required: true, rows: 2, placeholder: 'Mục tiêu hoàn thành trong các tuần tới' },
        ],
        fileRequired: false,
        fileHint: 'Đính kèm slide báo cáo / tài liệu tiến độ / video demo (nếu có)',
    },
    BM03_CHECKPOINT_2: {
        code: 'BM03',
        title: 'Báo cáo Tiến độ Đợt 2 (Tuần 10)',
        subtitle: 'Báo cáo hoàn thiện sản phẩm và chuẩn bị bản thảo báo cáo (Mục tiêu >= 80%)',
        fields: [
            { name: 'progressPercent', label: 'Khối lượng hoàn thành (%)', type: 'number', min: 0, max: 100, required: true, placeholder: 'Nhập % (0 - 100)' },
            { name: 'completedWork', label: 'Toàn bộ các module đã hoàn thiện', type: 'textarea', required: true, rows: 3, placeholder: 'Chi tiết các chức năng đã xây dựng và kiểm thử' },
            { name: 'testingAndResults', label: 'Kết quả kiểm thử & Nghiệm thu thử', type: 'textarea', required: false, rows: 2, placeholder: 'Kết quả test case, độ ổn định, hiệu năng hệ thống' },
            { name: 'nextStepPlan', label: 'Kế hoạch hoàn tất và chuẩn bị bảo vệ', type: 'textarea', required: true, rows: 2, placeholder: 'Kế hoạch hoàn thiện quyển báo cáo và slide' },
        ],
        fileRequired: false,
        fileHint: 'Đính kèm slide báo cáo / tài liệu tiến độ / link demo (nếu có)',
    },
    BM03_CHECKPOINT: {
        code: 'BM03',
        title: 'Phiếu theo dõi tiến độ - Báo cáo tiến độ thực hiện',
        subtitle: 'Báo cáo khối lượng công việc hoàn thành và kế hoạch giai đoạn kế tiếp',
        fields: [
            { name: 'progressPercent', label: 'Khối lượng hoàn thành (%)', type: 'number', min: 0, max: 100, required: true, placeholder: 'Nhập % (0 - 100)' },
            { name: 'completedWork', label: 'Công việc đã hoàn thành', type: 'textarea', required: true, rows: 3, placeholder: 'Chi tiết những nội dung, tính năng, tài liệu đã làm xong' },
            { name: 'inProgressAndIssues', label: 'Công việc đang làm & Khó khăn/vướng mắc', type: 'textarea', required: false, rows: 2, placeholder: 'Nêu các khó khăn về kỹ thuật, dữ liệu cần GVHD định hướng' },
            { name: 'nextStepPlan', label: 'Kế hoạch giai đoạn tiếp theo', type: 'textarea', required: true, rows: 2, placeholder: 'Mục tiêu hoàn thành trong 1-2 tuần tới' },
        ],
        fileRequired: false,
        fileHint: 'Đính kèm slide báo cáo / tài liệu tiến độ / link demo (nếu có)',
    },
    REPORT_DRAFT: {
        code: 'BẢN THẢO',
        title: 'Báo cáo toàn văn bản thảo (Thuyết minh đồ án)',
        subtitle: 'Nộp toàn văn báo cáo đồ án và link mã nguồn phục vụ GVHD thẩm định trước bảo vệ',
        fields: [
            { name: 'summaryResult', label: 'Tóm tắt kết quả chính của đồ án', type: 'textarea', required: true, rows: 3, placeholder: 'Tóm tắt các sản phẩm chính và mức độ hoàn thành so với mục tiêu ban đầu' },
            { name: 'repoLink', label: 'Liên kết kho mã nguồn trực tuyến', type: 'input', required: false, placeholder: 'https://github.com/...' },
            { name: 'demoLink', label: 'Liên kết Demo / Video giới thiệu', type: 'input', required: false, placeholder: 'https://youtube.com/watch?... hoặc liên kết lưu trữ trực tuyến' },
        ],
        fileRequired: true,
        fileHint: 'Đính kèm tệp PDF toàn văn Báo cáo thuyết minh đồ án (tối đa 30MB)',
    },
    GENERIC: {
        code: 'GENERIC',
        title: 'Nộp báo cáo nhiệm vụ',
        subtitle: 'Nhập nội dung báo cáo và tải tệp đính kèm',
        fields: [
            { name: 'summary', label: 'Nội dung báo cáo', type: 'textarea', required: true, rows: 4, placeholder: 'Mô tả chi tiết kết quả thực hiện nhiệm vụ...' },
        ],
        fileRequired: false,
        fileHint: 'Tải lên tệp đính kèm (PDF, DOCX, ZIP tối đa 20MB)',
    },
};

export default function HybridBMFormModal({
    visible,
    open,
    task,
    registration,
    onClose,
    onSubmit,
    submitting,
}) {
    const isModalOpen = Boolean(open ?? visible);
    const [form] = Form.useForm();
    const [fileList, setFileList] = useState([]);
    const [uploading, setUploading] = useState(false);
    const [uploadedFile, setUploadedFile] = useState(null);
    const [previewObjectUrl, setPreviewObjectUrl] = useState(null);
    const [previewVisible, setPreviewVisible] = useState(true);
    const previewObjectUrlRef = useRef(null);
    const [copilotOpen, setCopilotOpen] = useState(false);
    const [copilotLoading, setCopilotLoading] = useState(false);
    const [copilotData, setCopilotData] = useState(null);

    const currentUser = useAuthStore((s) => s.user);
    const taskType = task?.taskType || 'GENERIC';
    const config = FORM_CONFIGS[taskType] || FORM_CONFIGS.GENERIC;
    const isBM01Form = taskType === 'BM01' || taskType === 'BM01_INITIAL_SUBMISSION' || taskType === 'BM01_RESUBMISSION';
    const isBM02Form = taskType === 'BM02';

    const bm02Student = registration?.student?.fullName ? registration.student : (currentUser || {});
    const bm02Profile = {
        ...(currentUser?.studentProfile || {}),
        ...(registration?.student?.studentProfile || {}),
        ...(registration?.studentProfile || {}),
    };
    const bm02Mentor = registration?.mentor || registration?.topic?.mentor || {};
    const formatAcademicTitle = (title) => {
        switch (String(title || '').toUpperCase()) {
            case 'PHO_GIAO_SU': return 'PGS.TS';
            case 'GIAO_SU': return 'GS.TS';
            case 'TIEN_SI': return 'TS';
            case 'THAC_SI': return 'ThS';
            case 'CU_NHAN': return 'CN';
            case 'KY_SU': return 'KS';
            default: return title || '';
        }
    };
    const formatBirthDate = (value) => {
        if (!value) return 'Chưa cập nhật';
        const d = new Date(value);
        if (Number.isNaN(d.getTime())) return String(value);
        return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    };
    const bm02MentorTitle = String(formatAcademicTitle(bm02Mentor?.academicTitle) || '').replace(/\.+$/, '');
    const bm02MentorLabel = bm02Mentor?.fullName
        ? `${bm02MentorTitle ? `${bm02MentorTitle}. ` : ''}${bm02Mentor.fullName}`
        : 'Chưa phân công';

    const revokePreviewObjectUrl = () => {
        if (previewObjectUrlRef.current && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
            try {
                URL.revokeObjectURL(previewObjectUrlRef.current);
            } catch {
                // Ignore revoke errors
            }
        }
        previewObjectUrlRef.current = null;
        setPreviewObjectUrl(null);
    };

    useEffect(() => {
        return () => {
            revokePreviewObjectUrl();
        };
    }, []);

    const handleRunCopilot = async () => {
        try {
            const values = form.getFieldsValue();
            const hasUploadedPdf = Boolean(uploadedFile?.assetId || uploadedFile?.url);
            if (!values.topicTitle && !hasUploadedPdf) {
                message.warning('Vui lòng nhập tên đề tài hoặc tải lên tệp PDF Đề cương đề tài ĐATN trước khi đánh giá đề cương.');
                return;
            }
            setCopilotLoading(true);
            setCopilotOpen(true);
            const payload = {
                registrationId: registration?.id || null,
                assetId: uploadedFile?.assetId || undefined,
                fileUrl: uploadedFile?.url || undefined,
                outlineContent: {
                    topicTitle: values.topicTitle || registration?.topic?.title || '',
                    objectives: values.objectives || '',
                    technologies: values.technologies || '',
                    deliverables: values.deliverables || '',
                    revisionSummary: values.revisionSummary || '',
                },
            };
            const res = await aiService.analyzeBM01(payload);
            if (res?.success) {
                setCopilotData(res.data);
            } else {
                message.error(res?.message || 'Không thể đánh giá đề cương với AI');
            }
        } catch (err) {
            message.error(err?.message || 'Lỗi khi gọi AI phân tích đề cương');
        } finally {
            setCopilotLoading(false);
        }
    };

    useEffect(() => {
        if (isModalOpen) {
            form.resetFields();
            setFileList([]);
            setUploadedFile(null);
            revokePreviewObjectUrl();
            setPreviewVisible(true);

            // Prepopulate initial values
            const initialValues = {};
            if (taskType === 'BM01' || taskType === 'BM01_INITIAL_SUBMISSION' || taskType === 'BM01_RESUBMISSION') {
                initialValues.topicTitle = registration?.topic?.title || '';
            } else if (taskType === 'BM02') {
                const approvedTitle = registration?.bm01ApprovedTitleSnapshot || registration?.topic?.title || '';
                const proposedTitle = registration?.currentBM02Submission?.bm02ProposedTitle || approvedTitle;
                initialValues.bm01ApprovedTitle = approvedTitle;
                initialValues.bm02ProposedTitle = proposedTitle;
            } else if (taskType === 'BM03_CHECKPOINT') {
                initialValues.progressPercent = 50;
            }

            // If task already has recent submission, prefill content
            if (task?.submissions?.length > 0) {
                const lastSub = task.submissions[0];
                if (lastSub.content) {
                    try {
                        const parsed = JSON.parse(lastSub.content);
                        if (parsed && typeof parsed === 'object' && parsed.fields) {
                            Object.assign(initialValues, parsed.fields);
                        } else {
                            initialValues.summary = lastSub.content;
                        }
                    } catch {
                        initialValues.summary = lastSub.content;
                    }
                }
                if (lastSub.fileUrl || lastSub.assetId) {
                    setUploadedFile({
                        assetId: lastSub.assetId || null,
                        url: lastSub.fileUrl || null,
                        name: lastSub.fileName || 'Tài liệu đã nộp trước đó',
                    });
                }
            }

            form.setFieldsValue(initialValues);
        } else {
            revokePreviewObjectUrl();
        }
    }, [isModalOpen, task, registration]);

    const BM01_MAX_SIZE_BYTES = 20 * 1024 * 1024;

    const validateBM01PdfFile = (file) => {
        const fileName = String(file?.name || '').toLowerCase();
        const mimeType = String(file?.type || '').toLowerCase();
        if (!fileName.endsWith('.pdf') || (mimeType && mimeType !== 'application/pdf')) {
            message.error('Đề cương đề tài ĐATN chỉ chấp nhận tệp định dạng PDF (.pdf).');
            return false;
        }
        if (file?.size != null && Number(file.size) > BM01_MAX_SIZE_BYTES) {
            message.error('Dung lượng tệp PDF Đề cương đề tài ĐATN không được vượt quá 20MB.');
            return false;
        }
        return true;
    };

    const handleCustomUpload = async ({ file, onSuccess, onError }) => {
        if (isBM01Form && !validateBM01PdfFile(file)) {
            onError?.(new Error('INVALID_BM01_PDF'));
            return;
        }
        try {
            setUploading(true);
            let docType = 'REPORT_PDF';
            if (taskType === 'BM02') docType = 'BM02';
            else if (taskType?.startsWith('BM01')) docType = 'BM01';

            let res;
            try {
                res = await uploadGovernedAsset({
                    file,
                    documentType: docType,
                    resourceContext: { taskId: task?.id, registrationId: registration?.id },
                });
            } catch (err) {
                // Fallback to uploadService ONLY when governed asset upload fails
                const legacyRes = await uploadService.uploadFile(file, 'submissions', { taskId: task?.id });
                if (legacyRes.success && legacyRes.data?.url) {
                    res = {
                        assetId: legacyRes.data.assetId || null,
                        downloadUrl: legacyRes.data.url,
                    };
                } else {
                    throw err;
                }
            }

            const assetId = res?.id || res?.assetId || res?.data?.id || res?.data?.data?.id || null;
            const downloadUrl = res?.downloadUrl || res?.url || res?.data?.downloadUrl || res?.data?.url || (assetId ? `/api/assets/${assetId}/download` : null);

            if (res && (assetId || downloadUrl)) {
                revokePreviewObjectUrl();
                if (isBM01Form && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
                    try {
                        const objUrl = URL.createObjectURL(file);
                        previewObjectUrlRef.current = objUrl;
                        setPreviewObjectUrl(objUrl);
                        setPreviewVisible(true);
                    } catch {
                        // Ignore preview error in non-browser environments
                    }
                }
                setUploadedFile({
                    assetId: assetId,
                    url: downloadUrl,
                    name: file.name,
                    mimeType: file.type || (isBM01Form ? 'application/pdf' : undefined),
                    fileSize: file.size ?? null,
                });
                onSuccess?.(res);
                message.success(`Đã tải lên tệp: ${file.name}`);
            } else {
                throw new Error('Upload thất bại');
            }
        } catch (error) {
            message.error(error.message || 'Không thể tải tệp lên');
            onError?.(error);
        } finally {
            setUploading(false);
        }
    };

    const handleFinish = async (values) => {
        if (config.fileRequired && !uploadedFile) {
            message.error('Vui lòng tải lên tệp đính kèm bắt buộc cho biểu mẫu này.');
            return;
        }

        // Package hybrid data
        const structuredData = {
            taskType,
            formCode: config.code,
            submittedAt: new Date().toISOString(),
            fields: values,
        };

        const payload = {
            content: JSON.stringify(structuredData),
            fileUrl: isBM02Form ? null : (uploadedFile?.url || null),
            fileName: isBM02Form ? null : (uploadedFile?.name || null),
            assetId: isBM02Form ? null : (uploadedFile?.assetId || null),
            ...(uploadedFile?.mimeType ? { mimeType: uploadedFile.mimeType } : {}),
            ...(uploadedFile?.fileSize != null ? { fileSize: uploadedFile.fileSize } : {}),
        };

        if (taskType === 'BM02') {
            payload.registrationId = registration?.id;
            payload.bm01ApprovedTitle = values.bm01ApprovedTitle || registration?.bm01ApprovedTitleSnapshot || registration?.topic?.title;
            payload.bm02ProposedTitle = values.bm02ProposedTitle;
        }

        onSubmit(payload);
    };

    return (
        <Modal
            open={isModalOpen}
            title={null}
            footer={null}
            onCancel={onClose}
            width={720}
            destroyOnHidden
            className="hybrid-bm-modal"
            centered
        >
            <div className="py-1 px-0 sm:py-2 sm:px-1">
                {/* Header */}
                <div className="border-b border-slate-100 pb-4 mb-5">
                    <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-blue-50 text-blue-700 text-xs font-semibold mb-2">
                        <FileTextOutlined className="text-[14px]" />
                        BIỂU MẪU ĐỒ ÁN
                    </div>
                    <Title level={4} className="!mb-1 !text-slate-800">
                        {config.title}
                    </Title>
                    <Text type="secondary" className="text-sm">
                        {config.subtitle}
                    </Text>
                </div>

                {/* Notice banner for single-attempt upload */}
                {(taskType === 'BM01' || taskType === 'BM01_INITIAL_SUBMISSION') && registration?.status !== 'BM01_NEEDS_REVISION' && (
                    <Alert
                        type="info"
                        showIcon
                        className="mb-4 rounded-lg border-blue-200 bg-blue-50/70"
                        title="Lưu ý quy định nộp đề cương"
                        description="Bản nộp đầu tiên là bản chính thức và không thể thay thế sau khi nộp. Vui lòng rà soát kỹ tệp đề cương trước khi nhấn nộp."
                    />
                )}
                {(taskType === 'BM01_RESUBMISSION' || (taskType === 'BM01' && registration?.status === 'BM01_NEEDS_REVISION')) && (
                    <Alert
                        type="warning"
                        showIcon
                        className="mb-4 rounded-lg border-amber-200 bg-amber-50/70"
                        title="Cảnh báo: Nộp lại đề cương lần duy nhất"
                        description="Sinh viên chỉ được nộp lại đúng 01 lần duy nhất. Sau khi nộp, hệ thống sẽ khóa cổng nộp và chuyển cho Chủ tịch Hội đồng phê duyệt."
                    />
                )}

                {/* Notice banner if revision */}
                {task?.status === 'REVISION' && (
                    <Alert
                        type="warning"
                        showIcon
                        className="mb-4 rounded-lg border-amber-200 bg-amber-50/70"
                        title="Yêu cầu chỉnh sửa từ GVHD"
                        description={task.submissions?.[0]?.feedback || 'Vui lòng hoàn thiện lại các mục chưa đạt và nộp lại bản mới.'}
                    />
                )}

                {isBM02Form && (
                    <div className="mb-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm text-slate-700">
                        <div className="font-semibold text-slate-800 mb-2.5">
                            Thông tin sinh viên và giảng viên hướng dẫn
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5">
                            <div>
                                <span className="text-slate-500">Họ tên sinh viên: </span>
                                <span className="font-medium text-slate-900">{bm02Student.fullName || 'Chưa cập nhật'}</span>
                            </div>
                            <div>
                                <span className="text-slate-500">MSSV: </span>
                                <span className="font-medium text-slate-900">{bm02Student.code || bm02Student.studentCode || bm02Profile.studentCode || 'Chưa cập nhật'}</span>
                            </div>
                            <div>
                                <span className="text-slate-500">Ngày sinh: </span>
                                <span className="font-medium text-slate-900">{formatBirthDate(bm02Student.dateOfBirth || bm02Profile.dateOfBirth)}</span>
                            </div>
                            <div>
                                <span className="text-slate-500">Nơi sinh: </span>
                                <span className="font-medium text-slate-900">{bm02Profile.placeOfBirth || bm02Student.placeOfBirth || bm02Student.birthPlace || 'Chưa cập nhật'}</span>
                            </div>
                            <div>
                                <span className="text-slate-500">Lớp: </span>
                                <span className="font-medium text-slate-900">{bm02Profile.className || bm02Student.className || bm02Student.class || 'Chưa cập nhật'}</span>
                            </div>
                            <div>
                                <span className="text-slate-500">Khóa: </span>
                                <span className="font-medium text-slate-900">
                                    {(bm02Profile.academicYear || bm02Student.academicYear)
                                        ? String(bm02Profile.academicYear || bm02Student.academicYear).trim().replace(/^(\d{4})\s*[-–—]\s*(\d{4})$/, '$1 - $2')
                                        : 'Chưa cập nhật'}
                                </span>
                            </div>
                            <div className="sm:col-span-2">
                                <span className="text-slate-500">Chuyên ngành: </span>
                                <span className="font-medium text-slate-900">{bm02Profile.major || bm02Student.major || registration?.topic?.major || 'Chưa cập nhật'}</span>
                            </div>
                            <div className="sm:col-span-2">
                                <span className="text-slate-500">Đề nghị cán bộ hướng dẫn: </span>
                                <span className="font-medium text-slate-900">{bm02MentorLabel}</span>
                            </div>
                        </div>
                    </div>
                )}

                <Form
                    form={form}
                    layout="vertical"
                    onFinish={handleFinish}
                    requiredMark="optional"
                >
                    {/* Render dynamic fields */}
                    {config.fields.map((f) => (
                        <Form.Item
                            key={f.name}
                            name={f.name}
                            label={
                                <span className="font-medium text-slate-700">
                                    {f.label} {f.required && <span className="text-red-500">*</span>}
                                </span>
                            }
                            rules={[{ required: f.required, message: `Vui lòng nhập ${f.label.toLowerCase()}` }]}
                            className="mb-4"
                        >
                            {f.type === 'readonly' ? (
                                <Input
                                    disabled
                                    className="rounded-lg text-sm bg-slate-100 text-slate-700 cursor-not-allowed font-medium h-10 border-slate-200"
                                />
                            ) : f.type === 'textarea' ? (
                                <TextArea
                                    rows={f.rows || 3}
                                    placeholder={f.placeholder}
                                    style={{ resize: 'none' }}
                                    className="rounded-lg text-sm border-slate-200 hover:border-blue-400 focus:border-blue-500 !resize-none"
                                />
                            ) : f.type === 'number' ? (
                                <InputNumber
                                    min={f.min ?? 0}
                                    max={f.max ?? 100}
                                    addonAfter="%"
                                    placeholder={f.placeholder}
                                    className="w-full rounded-lg text-sm"
                                />
                            ) : (
                                <Input
                                    placeholder={f.placeholder}
                                    className="rounded-lg text-sm border-slate-200 hover:border-blue-400 focus:border-blue-500 h-10"
                                />
                            )}
                        </Form.Item>
                    ))}

                    <Divider className="my-5 border-slate-100" />

                    {/* BM02 Online Confirmation Notice OR File Attachment Upload */}
                    {isBM02Form ? (
                        <Alert
                            type="info"
                            showIcon
                            icon={<CheckCircleOutlined />}
                            className="mb-6 rounded-lg border-blue-200 bg-blue-50/70"
                            title="Xác nhận trực tuyến Đơn đăng ký đề tài ĐATN"
                            description="Đơn đăng ký đề tài ĐATN được xác nhận trực tuyến. Sinh viên nhấn xác nhận để đồng ý Nộp đơn đăng ký tên đề tài ĐATN."
                        />
                    ) : (
                        <div className="mb-6">
                            <div className="flex flex-wrap items-center justify-between gap-1 mb-2">
                                <span className="font-medium text-slate-700">
                                    Tệp đính kèm minh chứng {config.fileRequired && <span className="text-red-500">*</span>}
                                </span>
                                <span className="text-xs text-slate-600 font-medium">
                                    {isBM01Form ? 'Định dạng: Chỉ nhận PDF (tối đa 20MB)' : 'Định dạng: PDF, DOCX, ZIP'}
                                </span>
                            </div>

                            {uploadedFile ? (
                                <div className="space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2 p-3 sm:p-3.5 bg-blue-50/60 border border-blue-200 rounded-lg">
                                        <div className="flex items-center gap-3 min-w-0 flex-1 overflow-hidden">
                                            <div className="w-10 h-10 rounded-lg bg-blue-100 flex items-center justify-center text-blue-600 flex-shrink-0">
                                                <FilePdfOutlined className="text-xl" />
                                            </div>
                                            <div className="min-w-0 truncate">
                                                <div className="text-sm font-medium text-slate-800 truncate">{uploadedFile.name}</div>
                                                {(previewObjectUrl || uploadedFile.url) && (
                                                    <a
                                                        href={previewObjectUrl || uploadedFile.url}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="text-xs text-blue-600 hover:underline"
                                                    >
                                                        Xem tệp đã tải lên
                                                    </a>
                                                )}
                                            </div>
                                        </div>
                                        <Space size="small" wrap>
                                            {isBM01Form && (previewObjectUrl || uploadedFile.url) && (
                                                <Button
                                                    type="default"
                                                    size="small"
                                                    icon={previewVisible ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                                                    onClick={() => setPreviewVisible((prev) => !prev)}
                                                    className="min-h-[36px] sm:min-h-0"
                                                >
                                                    {previewVisible ? 'Ẩn xem trước' : 'Xem trước PDF'}
                                                </Button>
                                            )}
                                            <Button
                                                type="text"
                                                danger
                                                icon={<DeleteOutlined />}
                                                onClick={() => {
                                                    setUploadedFile(null);
                                                    revokePreviewObjectUrl();
                                                }}
                                                size="small"
                                                className="min-h-[36px] sm:min-h-0"
                                            >
                                                Xóa
                                            </Button>
                                        </Space>
                                    </div>

                                    {isBM01Form && previewVisible && (previewObjectUrl || uploadedFile.url) && (
                                        <div className="rounded-lg border border-slate-200 overflow-hidden bg-slate-50">
                                            <div className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 border-b border-slate-200">
                                                Xem trước tệp PDF Đề cương đề tài ĐATN trước khi nộp
                                            </div>
                                            <iframe
                                                title="Xem trước PDF Đề cương đề tài ĐATN"
                                                src={`${(previewObjectUrl || uploadedFile.url).split('#')[0]}#navpanes=0&zoom=90`}
                                                className="w-full h-56 sm:h-72 bg-white"
                                            />
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <Upload.Dragger
                                    name="file"
                                    accept={isBM01Form ? '.pdf,application/pdf' : undefined}
                                    beforeUpload={isBM01Form ? (file) => (validateBM01PdfFile(file) ? true : Upload.LIST_IGNORE) : undefined}
                                    customRequest={handleCustomUpload}
                                    showUploadList={false}
                                    disabled={uploading}
                                    className="!bg-slate-50/70 !border-dashed !border-slate-300 hover:!border-blue-400 rounded-xl p-4"
                                >
                                    <p className="ant-upload-drag-icon text-blue-600 text-3xl mb-1">
                                        <UploadOutlined />
                                    </p>
                                    <p className="text-sm font-medium text-slate-700">
                                        {uploading ? 'Đang tải tệp lên...' : 'Nhấp hoặc kéo thả tệp vào đây để tải lên'}
                                    </p>
                                    <p className="text-xs text-slate-600 font-medium mt-1">{config.fileHint}</p>
                                </Upload.Dragger>
                            )}
                        </div>
                    )}

                    {/* Footer Actions */}
                    <div className="flex items-center justify-between pt-3 border-t border-slate-100 flex-wrap gap-2">
                        <div>
                            {isBM01Form && uploadedFile && (
                                <Button
                                    type="dashed"
                                    icon={<RobotOutlined />}
                                    onClick={handleRunCopilot}
                                    loading={copilotLoading}
                                    className="border-teal-500 text-teal-700 hover:text-teal-800 hover:border-teal-600 font-medium min-h-[40px] sm:min-h-0"
                                >
                                    Đánh giá đề cương với AI
                                </Button>
                            )}
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 w-full sm:w-auto">
                            <Button
                                onClick={onClose}
                                disabled={submitting}
                                className="rounded-lg min-h-[40px] sm:min-h-0"
                            >
                                Hủy bỏ
                            </Button>
                            <Button
                                type="primary"
                                htmlType="submit"
                                loading={submitting || uploading}
                                className="bg-[#0052a3] hover:bg-[#004080] rounded-lg px-5 sm:px-6 font-medium shadow-sm min-h-[40px] sm:min-h-0"
                            >
                                {isBM01Form ? 'Xác nhận và nộp' : isBM02Form ? 'Xác nhận & nộp' : 'Nộp biểu mẫu'}
                            </Button>
                        </div>
                    </div>
                </Form>
            </div>

            <BM01CopilotDrawer
                open={copilotOpen}
                onClose={() => setCopilotOpen(false)}
                data={copilotData}
                loading={copilotLoading}
            />
        </Modal>
    );
}
