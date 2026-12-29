import { useState, useEffect } from 'react';
import { Modal, Form, Input, InputNumber, Radio, Alert, Popconfirm, message, Divider, Button, Tag } from 'antd';
import {
    SafetyCertificateOutlined,
    CheckCircleOutlined,
    CloseCircleOutlined,
    SaveOutlined,
    FileDoneOutlined,
    InfoCircleOutlined,
    PrinterOutlined,
    RobotOutlined,
    EditOutlined,
    LockOutlined,
} from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import evaluationService from '../../services/evaluationService';
import aiService from '../../services/aiService';
import AcademicFormPrintModal from '../prints/AcademicFormPrintModal';
import BM04PrintSheet from '../prints/BM04PrintSheet';
import BM04AiSuggestionDrawer from './BM04AiSuggestionDrawer';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { useBM04Record } from '../../queries/gradingQueries';
import useMobileViewport from '../../hooks/useMobileViewport';

const { TextArea } = Input;

export default function BM04EvaluationModal({
    open,
    onClose,
    onSuccess,
    registration,
    archive,
    currentLecturerName,
}) {
    const [form] = Form.useForm();
    const [submitting, setSubmitting] = useState(false);
    const [savingDraft, setSavingDraft] = useState(false);
    const [confirmSignOpen, setConfirmSignOpen] = useState(false);
    const [printModalOpen, setPrintModalOpen] = useState(false);
    const [loadingAi, setLoadingAi] = useState(false);
    const [aiSuggestion, setAiSuggestion] = useState(null);
    const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
    const [supplementScore, setSupplementScore] = useState(null);
    const [savingSupplement, setSavingSupplement] = useState(false);
    const { isMobile } = useMobileViewport();
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const queryClient = useQueryClient();

    const bm04Query = useBM04Record(scope, registration?.id, Boolean(open && registration?.id));
    const loadingRecord = bm04Query.isPending && bm04Query.fetchStatus !== 'idle';
    const bm04Status = bm04Query.data?.status || registration?.bm04Evaluation?.status || null;
    const isLocked = Boolean(
        bm04Query.data?.isLocked
        || registration?.bm04Evaluation?.isLocked
        || ['SIGNED_APPROVED', 'PENDING_INSTITUTE_REVIEW', 'OFFICIAL', 'INSTITUTE_APPROVED', 'INSTITUTE_REJECTED'].includes(bm04Status)
    );
    const savedAdvisorScore = bm04Query.data?.advisorScore ?? registration?.bm04Evaluation?.advisorScore ?? null;
    const isScoreBookLocked = Boolean(registration?.defenseResult?.scoreLocked || registration?.isScoreBookLocked);
    const needsSupplementAdvisorScore = isLocked && (savedAdvisorScore === null || savedAdvisorScore === undefined) && !isScoreBookLocked;
    const effectiveArchive = archive || registration?.archive || null;
    const hasPreliminaryReport = Boolean(
        effectiveArchive?.reportPdfFileUrl
        || effectiveArchive?.reportWordFileUrl
        || effectiveArchive?.reportFileUrl
        || (Array.isArray(effectiveArchive?.dossierFiles) && effectiveArchive.dossierFiles.some(
            (f) => ['REPORT_PDF', 'REPORT_WORD'].includes(f?.docType || f?.documentType) && (f?.fileUrl || f?.assetId)
        ))
    );

    const programOutcome = Form.useWatch('programOutcome', form);
    const defenseRecommendation = Form.useWatch('defenseRecommendation', form);

    const effectiveTitle = registration?.adjustedTitle
        || registration?.bm01ApprovedTitleSnapshot
        || registration?.effectiveTitleSnapshot
        || registration?.effectiveTitle
        || registration?.topic?.title
        || 'Chưa có tên đề tài';

    // Auto-force NOT_APPROVE_FOR_DEFENSE if DOES_NOT_MEET_PROGRAM_OUTCOMES
    useEffect(() => {
        if (programOutcome === 'DOES_NOT_MEET_PROGRAM_OUTCOMES') {
            form.setFieldsValue({
                defenseRecommendation: 'NOT_APPROVE_FOR_DEFENSE',
            });
        }
    }, [programOutcome, form]);

    useEffect(() => {
        if (!open || !registration?.id) return;

        form.resetFields();
        form.setFieldsValue({
            lecturerSignature: currentLecturerName || '',
            programOutcome: 'MEETS_PROGRAM_OUTCOMES',
            defenseRecommendation: 'APPROVE_FOR_DEFENSE',
        });

        if (bm04Query.data) {
            const d = bm04Query.data;
            form.setFieldsValue({
                thesisFormatScore: d.thesisFormatScore || '',
                researchContentScore: d.researchContentScore || '',
                applicabilityScore: d.applicabilityScore || '',
                attitudeScore: d.attitudeScore || '',
                advisorScore: d.advisorScore !== undefined && d.advisorScore !== null ? Number(d.advisorScore) : null,
                programOutcome: d.programOutcome || 'MEETS_PROGRAM_OUTCOMES',
                defenseRecommendation: d.defenseRecommendation || 'APPROVE_FOR_DEFENSE',
                mismatchReason: d.mismatchReason || '',
                generalNotes: d.generalNotes || '',
                lecturerSignature: d.lecturerSignature || currentLecturerName || '',
            });
        }
    }, [open, registration?.id, currentLecturerName, form, bm04Query.data]);

    const handleSaveDraft = async () => {
        try {
            const values = form.getFieldsValue();
            setSavingDraft(true);
            const res = await evaluationService.saveBM04Draft(registration?.id, {
                thesisFormatScore: values.thesisFormatScore ? String(values.thesisFormatScore).trim() : null,
                researchContentScore: values.researchContentScore ? String(values.researchContentScore).trim() : null,
                applicabilityScore: values.applicabilityScore ? String(values.applicabilityScore).trim() : null,
                attitudeScore: values.attitudeScore ? String(values.attitudeScore).trim() : null,
                advisorScore: values.advisorScore !== undefined && values.advisorScore !== null && values.advisorScore !== '' ? Number(values.advisorScore) : null,
                programOutcome: values.programOutcome || null,
                defenseRecommendation: values.defenseRecommendation || null,
                mismatchReason: values.mismatchReason ? String(values.mismatchReason).trim() : null,
                generalNotes: values.generalNotes ? String(values.generalNotes).trim() : null,
            });

            if (res.success) {
                message.success('Đã lưu nháp Phiếu nhận xét thành công!');
                await queryClient.invalidateQueries({ queryKey: queryKeys.grading.all(scope) });
                await queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) });
                onSuccess?.();
            } else {
                message.error(res.message || 'Không thể lưu nháp phiếu nhận xét.');
            }
        } catch (error) {
            message.error(error.message || 'Đã có lỗi xảy ra khi lưu nháp.');
        } finally {
            setSavingDraft(false);
        }
    };

    const handleRequestSignAndSubmit = async () => {
        try {
            await form.validateFields();
            setConfirmSignOpen(true);
        } catch (error) {
            if (error?.errorFields) {
                message.warning('Vui lòng điền đầy đủ các trường nhận xét bắt buộc trước khi ký và nộp.');
            }
        }
    };

    const handleSignAndSubmit = async () => {
        setConfirmSignOpen(false);
        try {
            const values = await form.validateFields();
            setSubmitting(true);
            const res = await evaluationService.signAndSubmitBM04(registration?.id, {
                thesisFormatScore: values.thesisFormatScore.trim(),
                researchContentScore: values.researchContentScore.trim(),
                applicabilityScore: values.applicabilityScore.trim(),
                attitudeScore: values.attitudeScore.trim(),
                advisorScore: values.advisorScore !== undefined && values.advisorScore !== null && values.advisorScore !== '' ? Number(values.advisorScore) : null,
                programOutcome: values.programOutcome,
                defenseRecommendation: values.defenseRecommendation,
                mismatchReason: values.mismatchReason ? values.mismatchReason.trim() : null,
                generalNotes: values.generalNotes ? values.generalNotes.trim() : null,
                lecturerSignature: String(
                    bm04Query.data?.lecturerSignature ||
                    currentLecturerName ||
                    user?.fullName ||
                    registration?.topic?.mentor?.fullName ||
                    'GVHD'
                ).trim(),
            });

            if (res.success) {
                message.success('Đã ký và nộp Phiếu nhận xét thành công!');
                form.resetFields();
                await queryClient.invalidateQueries({ queryKey: queryKeys.grading.all(scope) });
                await queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) });
                onSuccess?.();
                onClose?.();
            } else {
                message.error(res.message || 'Không thể nộp phiếu nhận xét.');
            }
        } catch (error) {
            if (error?.errorFields) {
                message.warning('Vui lòng kiểm tra lại các trường thông tin bắt buộc.');
            } else {
                message.error(error.message || 'Đã có lỗi xảy ra khi nộp phiếu nhận xét.');
            }
        } finally {
            setSubmitting(false);
        }
    };

    const handleSaveSupplementScore = async () => {
        if (supplementScore === null || supplementScore === undefined || !Number.isFinite(Number(supplementScore)) || Number(supplementScore) < 0 || Number(supplementScore) > 10) {
            message.warning('Vui lòng nhập điểm GVHD hợp lệ từ 0.0 đến 10.0.');
            return;
        }
        try {
            setSavingSupplement(true);
            const res = await evaluationService.supplementBM04AdvisorScore(registration?.id, Number(supplementScore));
            if (res.success) {
                message.success('Đã bổ sung điểm đánh giá GVHD trên Phiếu nhận xét thành công!');
                setSupplementScore(null);
                await queryClient.invalidateQueries({ queryKey: queryKeys.grading.all(scope) });
                await queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) });
                onSuccess?.();
            } else {
                message.error(res.message || 'Không thể bổ sung điểm đánh giá GVHD.');
            }
        } catch (error) {
            message.error(error.message || 'Đã có lỗi xảy ra khi bổ sung điểm đánh giá GVHD.');
        } finally {
            setSavingSupplement(false);
        }
    };

    const handleOpenAiSuggestions = async () => {
        if (!registration?.id) return;
        try {
            setLoadingAi(true);
            const res = await aiService.generateBM04Suggestions({
                registrationId: registration.id,
            });
            if (res.success && res.data) {
                setAiSuggestion(res.data);
                setAiDrawerOpen(true);
                message.success('Đã phân tích Phiếu theo dõi tiến độ và sinh gợi ý Phiếu nhận xét thành công!');
            } else {
                message.error(res.message || 'Không thể tạo gợi ý nhận xét từ Phiếu theo dõi tiến độ.');
            }
        } catch (err) {
            message.error(err.message || 'Lỗi khi gọi AI gợi ý Phiếu nhận xét.');
        } finally {
            setLoadingAi(false);
        }
    };

    const handleApplyAllAiSuggestions = () => {
        if (!aiSuggestion) return;
        form.setFieldsValue({
            thesisFormatScore: aiSuggestion.thesisFormatScore || '',
            researchContentScore: aiSuggestion.researchContentScore || '',
            applicabilityScore: aiSuggestion.applicabilityScore || '',
            attitudeScore: aiSuggestion.attitudeScore || '',
            programOutcome: aiSuggestion.programOutcome || 'MEETS_PROGRAM_OUTCOMES',
            defenseRecommendation: aiSuggestion.defenseRecommendation || 'APPROVE_FOR_DEFENSE',
            generalNotes: aiSuggestion.generalNotes || '',
        });
        setAiDrawerOpen(false);
        message.success('Đã áp dụng toàn bộ nhận xét gợi ý từ Phiếu theo dõi tiến độ vào biểu mẫu!');
    };

    const handleApplyAiField = (fieldName, value) => {
        form.setFieldsValue({ [fieldName]: value });
        message.success('Đã áp dụng nội dung gợi ý vào biểu mẫu!');
    };

    const isMismatch = programOutcome === 'MEETS_PROGRAM_OUTCOMES' && defenseRecommendation === 'NOT_APPROVE_FOR_DEFENSE';

    return (
        <Modal
            title={
                <div className="flex items-center gap-2 text-base font-semibold text-slate-800 flex-wrap">
                    {isLocked ? (
                        <LockOutlined className="text-slate-600 text-lg" />
                    ) : (
                        <SafetyCertificateOutlined className="text-emerald-600 text-lg" />
                    )}
                    <span>
                        {isLocked
                            ? 'Chi Tiết Phiếu Nhận Xét & Đánh Giá Của Người Hướng Dẫn'
                            : 'Lập Phiếu Nhận Xét & Đánh Giá Của Người Hướng Dẫn'}
                    </span>
                    {isLocked && (
                        <Tag color="green" icon={<LockOutlined />} className="!m-0 text-xs font-medium">
                            Đã khóa vĩnh viễn
                        </Tag>
                    )}
                </div>
            }
            open={open}
            onCancel={onClose}
            footer={null}
            destroyOnHidden
            width={isMobile ? 'calc(100vw - 16px)' : 760}
        >
            <div className="space-y-4 pt-2">
                {isLocked ? (
                    <Alert
                        type="info"
                        showIcon
                        title="Phiếu nhận xét đã được ký và khóa vĩnh viễn"
                        description="Biểu mẫu này đã hoàn tất thẩm định và xuất bản chính thức. Tất cả các trường thông tin đang ở chế độ chỉ đọc."
                    />
                ) : (
                    <Alert
                        type="warning"
                        showIcon
                        title="Tính bất biến & Trách nhiệm pháp lý của GVHD"
                        description="Phiếu nhận xét yêu cầu chữ ký điện tử của GVHD. Khi ký và nộp, biểu mẫu sẽ được khóa vĩnh viễn và xuất PDF có mã băm bảo mật. Nếu kết luận ĐỒNG Ý cho ra bảo vệ, sinh viên sẽ đủ điều kiện xếp hội đồng bảo vệ."
                    />
                )}

                {!isLocked && !hasPreliminaryReport && (
                    <Alert
                        type="warning"
                        showIcon
                        title="Sinh viên chưa nộp tệp Báo cáo tốt nghiệp (PDF/Word)"
                        description="Hệ thống ghi nhận sinh viên chưa tải lên tệp Báo cáo (PDF hoặc Word) trước bảo vệ. Sinh viên cần nộp tệp Báo cáo (PDF/Word) trước khi GVHD ký đồng ý cho ra bảo vệ; bạn vẫn có thể lưu nháp nhận xét trong thời gian chờ."
                    />
                )}

                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div>
                        <span className="text-slate-500 font-medium">Sinh viên thực hiện:</span>{' '}
                        <b className="text-slate-900">{registration?.student?.fullName} ({registration?.student?.code})</b>
                    </div>
                    <div>
                        <span className="text-slate-500 font-medium">Học kỳ / Đợt đồ án:</span>{' '}
                        <b className="text-slate-900">{registration?.semester?.name || 'Đợt hiện tại'}</b>
                    </div>
                    <div className="md:col-span-2">
                        <span className="text-slate-500 font-medium">Tên đề tài hiệu lực:</span>{' '}
                        <b className="text-slate-900">{effectiveTitle}</b>
                    </div>
                </div>

                <div className="mb-3">
                    {needsSupplementAdvisorScore && (
                        <div className="p-3.5 mb-3 rounded-lg border border-amber-300 bg-amber-50/90 space-y-2.5">
                            <div className="text-xs font-bold text-amber-900">
                                Phiếu nhận xét này đã khóa nhưng chưa có điểm đánh giá của GVHD.
                            </div>
                            <div className="text-xs text-amber-800">
                                Cần bổ sung điểm đánh giá GVHD trước khi Hội đồng có thể khóa sổ điểm bảo vệ cho sinh viên.
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <InputNumber
                                    min={0}
                                    max={10}
                                    step={0.1}
                                    precision={2}
                                    inputMode="decimal"
                                    value={supplementScore}
                                    onChange={(val) => setSupplementScore(val)}
                                    placeholder="Nhập điểm (0.0 – 10.0)"
                                    className="w-48"
                                    addonAfter="/ 10"
                                />
                                <Button
                                    type="primary"
                                    icon={<EditOutlined />}
                                    loading={savingSupplement}
                                    onClick={handleSaveSupplementScore}
                                    className="bg-amber-600 hover:!bg-amber-700 border-amber-600"
                                >
                                    Lưu điểm GVHD bổ sung
                                </Button>
                            </div>
                        </div>
                    )}
                </div>

                <Form
                    form={form}
                    layout="vertical"
                    requiredMark="optional"
                    disabled={loadingRecord || isLocked}
                >
                    {/* AI Assistant Banner */}
                    {!isLocked && (
                        <div className="mb-3 p-3 bg-gradient-to-r from-teal-50 to-emerald-50 rounded-lg border border-teal-200 flex flex-wrap items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2">
                                <RobotOutlined className="text-teal-700 text-lg" />
                                <div>
                                    <div className="text-xs font-semibold text-teal-900">
                                        Trợ Lý AI: Sinh Gợi Ý Nhận Xét Từ Minh Chứng Phiếu Theo Dõi Tiến Độ
                                    </div>
                                    <div className="text-[11px] text-teal-700">
                                        Tự động rà soát nhật ký các buổi gặp định kỳ và 2 mốc Checkpoint để gợi ý nhận xét 4 tiêu chí CĐR.
                                    </div>
                                </div>
                            </div>
                            <Button
                                type="primary"
                                icon={<RobotOutlined />}
                                onClick={handleOpenAiSuggestions}
                                loading={loadingAi}
                                className="bg-teal-700 hover:bg-teal-800 text-white border-teal-700 text-xs font-medium shadow-sm hover:!text-white hover:!bg-teal-800"
                            >
                                AI gợi ý nhận xét
                            </Button>
                        </div>
                    )}

                    <Divider titlePlacement="left" className="text-xs text-slate-600 font-bold uppercase tracking-wider !my-2">
                        4 Tiêu Chí Đánh Giá Bắt Buộc
                    </Divider>

                    <Form.Item
                        name="thesisFormatScore"
                        label={<span className="font-semibold text-slate-700">1. Hình thức đáp ứng yêu cầu của Báo cáo tốt nghiệp (*)</span>}
                        rules={[{ required: true, whitespace: true, message: 'Vui lòng nhận xét về hình thức BCTN.' }]}
                    >
                        <TextArea
                            rows={2}
                            placeholder="Nhận xét bố cục, chính tả, cách trình bày bảng biểu, tài liệu tham khảo..."
                        />
                    </Form.Item>

                    <Form.Item
                        name="researchContentScore"
                        label={<span className="font-semibold text-slate-700">2. Nội dung nghiên cứu của đề tài (*)</span>}
                        rules={[{ required: true, whitespace: true, message: 'Vui lòng nhận xét về nội dung nghiên cứu.' }]}
                    >
                        <TextArea
                            rows={3}
                            placeholder="Đánh giá mức độ hoàn thành mục tiêu đề ra, phương pháp nghiên cứu, giải thuật, công nghệ áp dụng..."
                        />
                    </Form.Item>

                    <Form.Item
                        name="applicabilityScore"
                        label={<span className="font-semibold text-slate-700">3. Tính ứng dụng và triển vọng phát triển (*)</span>}
                        rules={[{ required: true, whitespace: true, message: 'Vui lòng nhận xét về tính ứng dụng của đề tài.' }]}
                    >
                        <TextArea
                            rows={2}
                            placeholder="Đánh giá khả năng áp dụng thực tế của sản phẩm hoặc đóng góp học thuật, hướng mở rộng..."
                        />
                    </Form.Item>

                    <Form.Item
                        name="attitudeScore"
                        label={<span className="font-semibold text-slate-700">4. Đánh giá thái độ và ý thức làm việc của sinh viên (*)</span>}
                        rules={[{ required: true, whitespace: true, message: 'Vui lòng nhận xét về thái độ làm việc của sinh viên.' }]}
                    >
                        <TextArea
                            rows={2}
                            placeholder="Nhận xét tính chủ động, chuyên cần trong các buổi họp định kỳ, sự tiếp thu góp ý của GVHD..."
                        />
                    </Form.Item>

                    <div className="my-3 p-3.5 rounded-lg border border-teal-200 bg-teal-50/50">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                            <span className="text-xs font-bold uppercase tracking-wider text-teal-900">
                                Điểm đánh giá của Giảng viên hướng dẫn
                            </span>
                            <Tag color="cyan" className="!m-0 font-semibold">
                                Tính trung bình cộng cùng 3 thành viên Hội đồng (chia 4)
                            </Tag>
                        </div>
                        <Form.Item
                            name="advisorScore"
                            className="!mb-1"
                            label={
                                <span className="font-semibold text-slate-700">
                                    Điểm tổng đánh giá GVHD (thang 0.0 – 10.0){' '}
                                    {defenseRecommendation === 'APPROVE_FOR_DEFENSE' ? '(*)' : '(Tùy chọn khi không cho bảo vệ)'}
                                </span>
                            }
                            rules={[
                                ({ getFieldValue }) => ({
                                    validator(_, value) {
                                        const isApprove = getFieldValue('defenseRecommendation') === 'APPROVE_FOR_DEFENSE';
                                        if (value === undefined || value === null || value === '') {
                                            if (isApprove) {
                                                return Promise.reject(new Error('Vui lòng nhập điểm đánh giá của GVHD (0.0 – 10.0) khi đồng ý cho bảo vệ.'));
                                            }
                                            return Promise.resolve();
                                        }
                                        const num = Number(value);
                                        if (!Number.isFinite(num) || num < 0 || num > 10) {
                                            return Promise.reject(new Error('Điểm phải nằm trong khoảng từ 0.0 đến 10.0.'));
                                        }
                                        return Promise.resolve();
                                    },
                                }),
                            ]}
                        >
                            <InputNumber
                                min={0}
                                max={10}
                                step={0.1}
                                precision={2}
                                inputMode="decimal"
                                placeholder="VD: 8.50"
                                className="w-full sm:w-56"
                                addonAfter="/ 10"
                            />
                        </Form.Item>
                        <div className="text-[11px] text-slate-600">
                            Điểm tổng kết của sinh viên được tính theo công thức: <strong>(Tổng điểm 3 thành viên Hội đồng bảo vệ + Điểm GVHD) / 4</strong> (làm tròn 1 chữ số thập phân).
                        </div>
                    </div>

                    <Divider titlePlacement="left" className="text-xs text-slate-600 font-bold uppercase tracking-wider !my-2">
                        2 Kết Luận Thẩm Định Trước Bảo Vệ
                    </Divider>

                    {/* Kết luận 1: Chuẩn đầu ra */}
                    <Form.Item
                        name="programOutcome"
                        label={<span className="font-semibold text-slate-700">1. Đánh giá chuẩn đầu ra chương trình đào tạo (*)</span>}
                        rules={[{ required: true, message: 'Vui lòng chọn kết luận chuẩn đầu ra.' }]}
                    >
                        <Radio.Group className="w-full">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <label className="p-3 border rounded-lg cursor-pointer flex items-center gap-3 hover:bg-emerald-50/50 has-[:checked]:border-emerald-500 has-[:checked]:bg-emerald-50">
                                    <Radio value="MEETS_PROGRAM_OUTCOMES" />
                                    <div>
                                        <div className="font-bold text-emerald-800 flex items-center gap-1">
                                            <CheckCircleOutlined className="text-emerald-600" />
                                            ĐẠT chuẩn đầu ra
                                        </div>
                                        <div className="text-[11px] text-emerald-600 mt-0.5">
                                            Đáp ứng chuẩn đầu ra đồ án tốt nghiệp.
                                        </div>
                                    </div>
                                </label>

                                <label className="p-3 border rounded-lg cursor-pointer flex items-center gap-3 hover:bg-rose-50/50 has-[:checked]:border-rose-500 has-[:checked]:bg-rose-50">
                                    <Radio value="DOES_NOT_MEET_PROGRAM_OUTCOMES" />
                                    <div>
                                        <div className="font-bold text-rose-800 flex items-center gap-1">
                                            <CloseCircleOutlined className="text-rose-600" />
                                            KHÔNG ĐẠT chuẩn đầu ra
                                        </div>
                                        <div className="text-[11px] text-rose-600 mt-0.5">
                                            Chưa đáp ứng chuẩn đầu ra (Bắt buộc không cho bảo vệ).
                                        </div>
                                    </div>
                                </label>
                            </div>
                        </Radio.Group>
                    </Form.Item>

                    {/* Kết luận 2: Cho phép ra bảo vệ */}
                    <Form.Item
                        name="defenseRecommendation"
                        label={<span className="font-semibold text-slate-700">2. Ý kiến cho phép ra bảo vệ trước Hội đồng (*)</span>}
                        rules={[{ required: true, message: 'Vui lòng chọn ý kiến cho phép ra bảo vệ.' }]}
                    >
                        <Radio.Group className="w-full">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <label className={`p-3 border rounded-lg flex items-center gap-3 ${
                                    programOutcome === 'DOES_NOT_MEET_PROGRAM_OUTCOMES'
                                        ? 'opacity-50 cursor-not-allowed bg-slate-100'
                                        : 'cursor-pointer hover:bg-emerald-50/50 has-[:checked]:border-emerald-500 has-[:checked]:bg-emerald-50'
                                }`}>
                                    <Radio
                                        value="APPROVE_FOR_DEFENSE"
                                        disabled={programOutcome === 'DOES_NOT_MEET_PROGRAM_OUTCOMES'}
                                    />
                                    <div>
                                        <div className="font-bold text-emerald-800 flex items-center gap-1">
                                            <CheckCircleOutlined className="text-emerald-600" />
                                            ĐỒNG Ý cho ra bảo vệ
                                        </div>
                                        <div className="text-[11px] text-emerald-600 mt-0.5">
                                            Sinh viên đủ điều kiện ra bảo vệ trước Hội đồng.
                                        </div>
                                    </div>
                                </label>

                                <label className="p-3 border rounded-lg cursor-pointer flex items-center gap-3 hover:bg-rose-50/50 has-[:checked]:border-rose-500 has-[:checked]:bg-rose-50">
                                    <Radio value="NOT_APPROVE_FOR_DEFENSE" />
                                    {/* Legacy contract alias */}
                                    <span style={{ display: 'none' }}>
                                        <Radio value="NOT_AGREED_FOR_DEFENSE" />
                                    </span>
                                    <div>
                                        <div className="font-bold text-rose-800 flex items-center gap-1">
                                            <CloseCircleOutlined className="text-rose-600" />
                                            KHÔNG ĐỒNG Ý cho ra bảo vệ
                                        </div>
                                        <div className="text-[11px] text-rose-600 mt-0.5">
                                            Hồ sơ sẽ được chuyển lên Giám đốc chương trình xem xét và ra quyết định cuối cùng.
                                        </div>
                                    </div>
                                </label>
                            </div>
                        </Radio.Group>
                    </Form.Item>

                    {/* Trường mismatchReason bắt buộc khi MEETS_PROGRAM_OUTCOMES + NOT_APPROVE_FOR_DEFENSE */}
                    {isMismatch && (
                        <div className="p-3 bg-amber-50 rounded-lg border border-amber-200 space-y-2">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800">
                                <InfoCircleOutlined className="text-amber-600" />
                                <span>Giải trình lý do không cho bảo vệ dù đạt chuẩn đầu ra (bắt buộc)</span>
                            </div>
                            <Form.Item
                                name="mismatchReason"
                                rules={[{ required: true, whitespace: true, message: 'Bắt buộc nhập lý do không cho bảo vệ khi sinh viên đã đạt chuẩn đầu ra.' }]}
                                className="!mb-0"
                            >
                                <TextArea
                                    rows={2}
                                    placeholder="Nêu rõ lý do cụ thể (ví dụ: vi phạm đạo đức học thuật, chưa hoàn tất thủ tục liên quan, v.v.)..."
                                />
                            </Form.Item>
                        </div>
                    )}

                    <Form.Item
                        name="generalNotes"
                        label={<span className="font-semibold text-slate-700">Ghi chú bổ sung (nếu có)</span>}
                    >
                        <TextArea rows={2} placeholder="Các lưu ý thêm cho Hội đồng chấm bảo vệ..." />
                    </Form.Item>
                </Form>

                <div className="flex flex-wrap justify-end items-center gap-2 sm:gap-3 pt-3 border-t border-slate-100">
                    <Button onClick={onClose}>
                        {isLocked ? 'Đóng' : 'Hủy bỏ'}
                    </Button>
                    <Button
                        type={isLocked ? 'primary' : 'default'}
                        icon={<PrinterOutlined />}
                        onClick={() => setPrintModalOpen(true)}
                    >
                        Xem &amp; In phiếu
                    </Button>
                    {!isLocked && (
                        <>
                            <Button
                                icon={<SaveOutlined />}
                                loading={savingDraft}
                                onClick={handleSaveDraft}
                            >
                                Lưu nháp
                            </Button>
                            <Popconfirm
                                open={confirmSignOpen}
                                title="Xác nhận nộp & Khóa vĩnh viễn phiếu nhận xét?"
                                description="Sau khi ký nộp, biểu mẫu sẽ được khóa và xuất bản PDF chính thức. Bạn có chắc chắn muốn nộp?"
                                onConfirm={handleSignAndSubmit}
                                onCancel={() => setConfirmSignOpen(false)}
                                okText="Đồng ý ký nộp"
                                cancelText="Xem lại"
                                okButtonProps={{ danger: false, type: 'primary', loading: submitting }}
                            >
                                <Button
                                    type="primary"
                                    icon={<SafetyCertificateOutlined />}
                                    loading={submitting}
                                    onClick={handleRequestSignAndSubmit}
                                    className="!bg-[#0F766E] hover:!bg-[#115E59]"
                                >
                                    Ký và nộp
                                </Button>
                            </Popconfirm>
                        </>
                    )}
                </div>
            </div>

            <AcademicFormPrintModal
                open={printModalOpen}
                onClose={() => setPrintModalOpen(false)}
                onCancel={() => setPrintModalOpen(false)}
                title="PHIẾU NHẬN XÉT KHÓA LUẬN TỐT NGHIỆP CỦA NGƯỜI HƯỚNG DẪN"
                documentCode="BM04"
                canPrint={Boolean(bm04Query.data || defenseRecommendation || form.getFieldValue('defenseRecommendation'))}
                printBlockedReason="Vui lòng nhập hoặc lưu kết luận Phiếu nhận xét trước khi in."
            >
                <BM04PrintSheet
                    evaluation={{
                        ...bm04Query.data,
                        ...form.getFieldsValue(),
                    }}
                    registration={registration}
                />
            </AcademicFormPrintModal>

            {/* BM04 AI Suggestion Drawer */}
            <BM04AiSuggestionDrawer
                open={aiDrawerOpen}
                onClose={() => setAiDrawerOpen(false)}
                suggestion={aiSuggestion}
                onApplyAll={handleApplyAllAiSuggestions}
                onApplyField={handleApplyAiField}
            />
        </Modal>
    );
}
