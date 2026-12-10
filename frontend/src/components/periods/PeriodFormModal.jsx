import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    Button,
    Col,
    DatePicker,
    Form,
    Input,
    InputNumber,
    message,
    Modal,
    Row,
    Select,
    Spin,
    Switch,
    Upload,
} from 'antd';
import {
    ArrowRightOutlined,
    CheckCircleOutlined,
    CloseCircleOutlined,
    DeleteOutlined,
    FilePdfOutlined,
    ReloadOutlined,
    UploadOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';

import { useSemesterReadiness } from '../../queries/semesterQueries';
import { usePeriodMutation } from '../../queries/periodQueries';
import { useProjectCatalogs } from '../../queries/enrollmentQueries';
import { uploadGovernedAsset } from '../../services/resumableUploadService';
import {
    PROJECT_NAME,
    buildSemesterCode,
    buildSemesterName,
    extractSemesterMeta,
    formatSemesterLabel,
} from '../../utils/semesterDisplay';
import { validatePeriodTimeline } from './periodUtils';

export default function PeriodFormModal({
    open,
    mode = 'add',
    initialPeriod = null,
    scope,
    onClose,
    onSuccess,
}) {
    const navigate = useNavigate();
    const [form] = Form.useForm();
    const periodMutation = usePeriodMutation(scope);
    const [templateUploading, setTemplateUploading] = useState(false);
    const [uploadedTemplateName, setUploadedTemplateName] = useState(null);

    const isCreateLike = mode === 'add' || mode === 'clone';
    const readinessQuery = useSemesterReadiness(scope, open && isCreateLike);
    const catalogsQuery = useProjectCatalogs(scope);

    const projectTypeOptions = useMemo(() => {
        const defaultOption = {
            value: PROJECT_NAME,
            label: PROJECT_NAME,
            code: 'DATN',
        };
        const map = new Map();
        map.set(defaultOption.value.toLowerCase(), defaultOption);

        const catalogs = Array.isArray(catalogsQuery.data) ? catalogsQuery.data : [];
        catalogs.forEach((cat) => {
            const rawName = String(cat?.name || '').trim();
            if (!rawName) return;
            const key = rawName.toLowerCase();
            const code = String(cat?.code || '').trim().toUpperCase() || 'DATN';
            if (map.has(key)) {
                const existing = map.get(key);
                map.set(key, {
                    ...existing,
                    code: code || existing.code,
                });
            } else {
                map.set(key, {
                    value: rawName,
                    label: rawName,
                    code,
                });
            }
        });

        const raw = initialPeriod?.rawData || initialPeriod;
        if (raw) {
            const existingName = extractSemesterMeta(raw).projectName;
            const key = String(existingName || '').trim().toLowerCase();
            if (key && !map.has(key)) {
                map.set(key, {
                    value: existingName,
                    label: existingName,
                    code: 'DATN',
                });
            }
        }

        return Array.from(map.values());
    }, [catalogsQuery.data, initialPeriod]);

    const resolveProjectCode = (projectName) => {
        const key = String(projectName || PROJECT_NAME).trim().toLowerCase();
        const found = projectTypeOptions.find((opt) => opt.value.toLowerCase() === key);
        return found?.code || 'DATN';
    };

    const editingSemesterId = Form.useWatch('id', form);
    const watchedOutlineTemplateFileUrl = Form.useWatch('outlineTemplateFileUrl', form);
    const watchedOutlineTemplateAssetId = Form.useWatch('outlineTemplateAssetId', form);
    const hasConfiguredTemplate = Boolean(
        watchedOutlineTemplateFileUrl || watchedOutlineTemplateAssetId || uploadedTemplateName
    );

    const watchedStartDate = Form.useWatch('startDate', form);
    const watchedEndDate = Form.useWatch('endDate', form);
    const watchedRegistrationDeadline = Form.useWatch('registrationDeadline', form);
    const watchedOutlineOpenAt = Form.useWatch('outlineSubmissionOpenAt', form);
    const watchedOutlineDeadline = Form.useWatch('outlineSubmissionDeadline', form);
    const watchedBm03MidtermOpenAt = Form.useWatch('bm03MidtermEvaluationOpenAt', form);
    const watchedMidtermReportDate = Form.useWatch('midtermReportDate', form);
    const watchedBm03FinalOpenAt = Form.useWatch('bm03FinalizationOpenAt', form);
    const watchedDefenseDate = Form.useWatch('defenseDate', form);

    const timelineCheck = useMemo(
        () =>
            validatePeriodTimeline({
                startDate: watchedStartDate,
                endDate: watchedEndDate,
                registrationDeadline: watchedRegistrationDeadline,
                outlineSubmissionOpenAt: watchedOutlineOpenAt,
                outlineSubmissionDeadline: watchedOutlineDeadline,
                bm03MidtermEvaluationOpenAt: watchedBm03MidtermOpenAt,
                midtermReportDate: watchedMidtermReportDate,
                bm03FinalizationOpenAt: watchedBm03FinalOpenAt,
                defenseDate: watchedDefenseDate,
            }),
        [
            watchedStartDate,
            watchedEndDate,
            watchedRegistrationDeadline,
            watchedOutlineOpenAt,
            watchedOutlineDeadline,
            watchedBm03MidtermOpenAt,
            watchedMidtermReportDate,
            watchedBm03FinalOpenAt,
            watchedDefenseDate,
        ]
    );

    useEffect(() => {
        if (!open) return;

        const raw = initialPeriod?.rawData || initialPeriod;

        if (mode === 'edit' && raw) {
            const meta = extractSemesterMeta(raw);
            const startYear = Number.parseInt((meta.academicYear || '').split('-')[0], 10) || dayjs().year();
            const projectName = meta.projectName || PROJECT_NAME;
            setUploadedTemplateName(
                raw.outlineTemplateAsset?.originalName ||
                    (raw.outlineTemplateFileUrl ? 'Mẫu đề cương hiện tại' : null)
            );
            form.setFieldsValue({
                id: raw.id,
                code: raw.code || buildSemesterCode({
                    projectCode: resolveProjectCode(projectName),
                    term: meta.term,
                    academicYear: meta.academicYear,
                }),
                projectName,
                term: meta.term,
                academicStartYear: startYear,
                status: raw.status,
                registrationOpen: typeof raw.registrationOpenConfigured === 'boolean'
                    ? raw.registrationOpenConfigured
                    : Boolean(raw.registrationOpen),
                defenseCouncilTargetSize: raw.defenseCouncilTargetSize ?? 22,
                startDate: raw.startDate ? dayjs(raw.startDate) : null,
                endDate: raw.endDate ? dayjs(raw.endDate) : null,
                registrationDeadline: raw.registrationDeadline ? dayjs(raw.registrationDeadline) : null,
                midtermReportDate: raw.midtermReportDate ? dayjs(raw.midtermReportDate) : null,
                defenseDate: raw.defenseDate ? dayjs(raw.defenseDate) : null,
                bm03MidtermEvaluationOpenAt: raw.bm03MidtermEvaluationOpenAt
                    ? dayjs(raw.bm03MidtermEvaluationOpenAt)
                    : null,
                bm03FinalizationOpenAt: raw.bm03FinalizationOpenAt ? dayjs(raw.bm03FinalizationOpenAt) : null,
                outlineSubmissionOpenAt: raw.outlineSubmissionOpenAt ? dayjs(raw.outlineSubmissionOpenAt) : null,
                outlineSubmissionDeadline: raw.outlineSubmissionDeadline
                    ? dayjs(raw.outlineSubmissionDeadline)
                    : null,
                outlineTemplateAssetId: raw.outlineTemplateAssetId || null,
                outlineTemplateFileUrl: raw.outlineTemplateFileUrl || null,
                outlineAllowedFormat: 'pdf',
            });
            return;
        }

        if (mode === 'clone' && raw) {
            const meta = extractSemesterMeta(raw);
            const cloneStartYear = Number.parseInt((meta.academicYear || '').split('-')[0], 10) + 1;
            const targetYear = Number.isInteger(cloneStartYear) ? cloneStartYear : dayjs().year() + 1;
            const projectName = meta.projectName || PROJECT_NAME;
            setUploadedTemplateName(
                raw.outlineTemplateAsset?.originalName ||
                    (raw.outlineTemplateFileUrl ? 'Mẫu đề cương hiện tại' : null)
            );
            form.resetFields();
            form.setFieldsValue({
                code: buildSemesterCode({
                    projectCode: resolveProjectCode(projectName),
                    term: meta.term,
                    academicYear: `${targetYear}-${targetYear + 1}`,
                }),
                projectName,
                term: meta.term,
                academicStartYear: targetYear,
                status: 'UPCOMING',
                registrationOpen: Boolean(raw.registrationOpenConfigured ?? raw.registrationOpen ?? true),
                defenseCouncilTargetSize: raw.defenseCouncilTargetSize ?? 22,
                startDate: raw.startDate ? dayjs(raw.startDate).add(1, 'year') : dayjs().startOf('day'),
                endDate: raw.endDate ? dayjs(raw.endDate).add(1, 'year') : dayjs().startOf('day').add(105, 'day'),
                registrationDeadline: raw.registrationDeadline
                    ? dayjs(raw.registrationDeadline).add(1, 'year')
                    : null,
                midtermReportDate: raw.midtermReportDate ? dayjs(raw.midtermReportDate).add(1, 'year') : null,
                defenseDate: raw.defenseDate ? dayjs(raw.defenseDate).add(1, 'year') : null,
                bm03MidtermEvaluationOpenAt: raw.bm03MidtermEvaluationOpenAt
                    ? dayjs(raw.bm03MidtermEvaluationOpenAt).add(1, 'year')
                    : null,
                bm03FinalizationOpenAt: raw.bm03FinalizationOpenAt
                    ? dayjs(raw.bm03FinalizationOpenAt).add(1, 'year')
                    : null,
                outlineSubmissionOpenAt: raw.outlineSubmissionOpenAt
                    ? dayjs(raw.outlineSubmissionOpenAt).add(1, 'year')
                    : null,
                outlineSubmissionDeadline: raw.outlineSubmissionDeadline
                    ? dayjs(raw.outlineSubmissionDeadline).add(1, 'year')
                    : null,
                outlineTemplateAssetId: raw.outlineTemplateAssetId || null,
                outlineTemplateFileUrl: raw.outlineTemplateFileUrl || null,
                outlineAllowedFormat: 'pdf',
            });
            message.info(`Đã sao chép cấu hình từ đợt ${formatSemesterLabel(raw)}`);
            return;
        }

        // Default 'add' mode
        form.resetFields();
        setUploadedTemplateName(null);
        const today = dayjs().startOf('day');
        const currentYear = today.year();
        form.setFieldsValue({
            status: 'UPCOMING',
            registrationOpen: true,
            projectName: PROJECT_NAME,
            term: 1,
            academicStartYear: currentYear,
            defenseCouncilTargetSize: 22,
            code: buildSemesterCode({
                projectCode: 'DATN',
                term: 1,
                academicYear: `${currentYear}-${currentYear + 1}`,
            }),
            startDate: today,
            registrationDeadline: today.add(14, 'day').hour(23).minute(59).second(0).millisecond(0),
            outlineSubmissionOpenAt: today.add(15, 'day'),
            outlineSubmissionDeadline: today.add(30, 'day'),
            bm03MidtermEvaluationOpenAt: today.add(50, 'day'),
            midtermReportDate: today.add(55, 'day'),
            bm03FinalizationOpenAt: today.add(85, 'day'),
            defenseDate: today.add(95, 'day'),
            endDate: today.add(105, 'day'),
        });
    }, [open, mode, initialPeriod, form]);

    const isReadinessLoading = isCreateLike && (readinessQuery.isPending || readinessQuery.isFetching);
    const isReadinessError = isCreateLike && readinessQuery.isError;
    const readinessChecks = readinessQuery.data?.checks;
    const projectCatalogPassed = Boolean(readinessChecks?.projectCatalog?.passed);
    const rubricCheck = readinessChecks?.rubric;
    const rubricPassed = Boolean(rubricCheck?.passed);
    const activeRubric = rubricCheck?.activeRubric || null;

    const canSubmitModal = isCreateLike
        ? !isReadinessLoading && !isReadinessError && projectCatalogPassed && rubricPassed && timelineCheck.passed
        : timelineCheck.passed;

    const getDisabledDateForField = (fieldName) => (current) => {
        if (!current) return false;
        const cur = current.startOf('day');
        const getDay = (name) => {
            const val = form.getFieldValue(name);
            return val ? val.startOf('day') : null;
        };
        const minDates = [];
        const maxDates = [];
        const start = getDay('startDate');
        const end = getDay('endDate');
        const reg = getDay('registrationDeadline');
        const midterm = getDay('midtermReportDate');
        const defense = getDay('defenseDate');
        const outlineOpen = getDay('outlineSubmissionOpenAt');
        const outlineDeadline = getDay('outlineSubmissionDeadline');
        const bm03Mid = getDay('bm03MidtermEvaluationOpenAt');
        const bm03Final = getDay('bm03FinalizationOpenAt');

        if (fieldName === 'startDate') {
            if (end) maxDates.push(end.subtract(1, 'day'));
            [reg, midterm, defense, outlineOpen, outlineDeadline, bm03Mid, bm03Final].forEach((d) => {
                if (d) maxDates.push(d);
            });
        } else if (fieldName === 'endDate') {
            if (start) minDates.push(start.add(1, 'day'));
            [reg, midterm, defense, outlineOpen, outlineDeadline, bm03Mid, bm03Final].forEach((d) => {
                if (d) minDates.push(d);
            });
        } else {
            if (start) minDates.push(start);
            if (end) maxDates.push(end);
            if (fieldName === 'registrationDeadline') {
                if (midterm) maxDates.push(midterm);
                if (outlineDeadline) maxDates.push(outlineDeadline);
                if (defense) maxDates.push(defense);
            } else if (fieldName === 'midtermReportDate') {
                if (reg) minDates.push(reg);
                if (defense) maxDates.push(defense);
            } else if (fieldName === 'defenseDate') {
                if (reg) minDates.push(reg);
                if (outlineDeadline) minDates.push(outlineDeadline);
                if (midterm) minDates.push(midterm);
                if (bm03Final) minDates.push(bm03Final);
            } else if (fieldName === 'outlineSubmissionOpenAt') {
                if (outlineDeadline) maxDates.push(outlineDeadline);
            } else if (fieldName === 'outlineSubmissionDeadline') {
                if (outlineOpen) minDates.push(outlineOpen);
                if (reg) minDates.push(reg);
                if (defense) maxDates.push(defense);
            } else if (fieldName === 'bm03MidtermEvaluationOpenAt') {
                if (bm03Final) maxDates.push(bm03Final.subtract(1, 'day'));
            } else if (fieldName === 'bm03FinalizationOpenAt') {
                if (bm03Mid) minDates.push(bm03Mid.add(1, 'day'));
                if (defense) maxDates.push(defense);
            }
        }

        if (minDates.some((d) => cur.isBefore(d))) return true;
        if (maxDates.some((d) => cur.isAfter(d))) return true;
        return false;
    };

    const handleUploadTemplate = async ({ file, onSuccess: uploadOk, onError: uploadErr }) => {
        try {
            setTemplateUploading(true);
            const asset = await uploadGovernedAsset({
                file,
                documentType: 'OUTLINE_TEMPLATE',
                resourceContext: { semesterId: editingSemesterId || 'new' },
            });
            const assetId = asset?.id || asset?.assetId || null;
            const fileUrl = asset?.publicUrl || asset?.url || asset?.fileUrl || null;
            form.setFieldsValue({
                outlineTemplateAssetId: assetId,
                outlineTemplateFileUrl: fileUrl,
            });
            setUploadedTemplateName(asset?.originalName || file.name);
            message.success('Đã tải lên mẫu Đề cương đề tài ĐATN thành công.');
            uploadOk?.(asset);
        } catch (error) {
            message.error(error?.message || 'Không thể tải lên mẫu đề cương.');
            uploadErr?.(error);
        } finally {
            setTemplateUploading(false);
        }
    };

    const handleClearTemplate = () => {
        form.setFieldsValue({
            outlineTemplateAssetId: null,
            outlineTemplateFileUrl: null,
        });
        setUploadedTemplateName(null);
    };

    const handleModalSubmit = async () => {
        if (!canSubmitModal) return;
        try {
            const values = await form.validateFields();
            const selectedProjectName = values.projectName || PROJECT_NAME;
            const payload = {
                name: buildSemesterName({
                    projectName: selectedProjectName,
                    term: values.term,
                    academicYear: `${values.academicStartYear}-${values.academicStartYear + 1}`,
                }),
                code: values.code
                    ? values.code.trim().toUpperCase()
                    : buildSemesterCode({
                          projectCode: resolveProjectCode(selectedProjectName),
                          term: values.term,
                          academicYear: `${values.academicStartYear}-${values.academicStartYear + 1}`,
                      }),
                status: values.status,
                registrationOpen: !!values.registrationOpen,
                defenseCouncilTargetSize: Number(values.defenseCouncilTargetSize) || 22,
                startDate: values.startDate.toISOString(),
                endDate: values.endDate.toISOString(),
                registrationDeadline: values.registrationDeadline.toISOString(),
                midtermReportDate: values.midtermReportDate ? values.midtermReportDate.toISOString() : null,
                defenseDate: values.defenseDate ? values.defenseDate.toISOString() : null,
                bm03MidtermEvaluationOpenAt: values.bm03MidtermEvaluationOpenAt
                    ? values.bm03MidtermEvaluationOpenAt.toISOString()
                    : null,
                bm03FinalizationOpenAt: values.bm03FinalizationOpenAt
                    ? values.bm03FinalizationOpenAt.toISOString()
                    : null,
                outlineSubmissionOpenAt: values.outlineSubmissionOpenAt
                    ? values.outlineSubmissionOpenAt.toISOString()
                    : null,
                outlineSubmissionDeadline: values.outlineSubmissionDeadline
                    ? values.outlineSubmissionDeadline.toISOString()
                    : null,
                outlineTemplateAssetId: values.outlineTemplateAssetId || null,
                outlineTemplateFileUrl: values.outlineTemplateFileUrl || null,
                outlineAllowedExtensions: ['pdf'],
            };

            const response = isCreateLike
                ? await periodMutation.mutateAsync({ action: 'create', args: [payload] })
                : await periodMutation.mutateAsync({ action: 'update', args: [values.id, payload] });

            if (response.success) {
                message.success(isCreateLike ? 'Khởi tạo đợt thành công' : 'Cập nhật đợt thành công');
                onClose?.();
                onSuccess?.(response, mode);

                if (isCreateLike) {
                    const createdSemesterId = response.data?.id;
                    const createdName = response.data?.name || payload.name;
                    Modal.confirm({
                        title: 'Nhắc nhở: Gán sinh viên và giảng viên vào đợt',
                        content: `Đợt "${createdName}" vừa được tạo nhưng chưa có sinh viên và giảng viên tham gia. Bạn có muốn chuyển sang tab Điều phối để gán ngay không?`,
                        okText: 'Gán SV & GV ngay',
                        cancelText: 'Để sau',
                        onOk: () => {
                            navigate(
                                createdSemesterId
                                    ? `/admin/project-periods/${createdSemesterId}?tab=coordination`
                                    : '/admin/project-periods'
                            );
                        },
                    });
                }
            }
        } catch (error) {
            if (error?.errorFields) return;
            message.error(error?.message || 'Có lỗi xảy ra');
        }
    };

    const modalTitle =
        mode === 'edit'
            ? 'Cập nhật đợt đồ án'
            : mode === 'clone'
            ? 'Sao chép cấu hình đợt đồ án'
            : 'Tạo đợt đồ án mới';

    return (
        <Modal
            title={modalTitle}
            open={open}
            onOk={handleModalSubmit}
            onCancel={onClose}
            okText={isCreateLike ? 'Lưu và khởi tạo' : 'Cập nhật'}
            cancelText="Hủy"
            okButtonProps={{
                disabled: !canSubmitModal || periodMutation.isPending || templateUploading,
                loading: periodMutation.isPending,
            }}
            width={720}
            centered
            destroyOnHidden
        >
            <div className="mt-3 mb-4 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                        {isCreateLike ? 'Kiểm tra điều kiện mở đợt' : 'Kiểm tra mốc thời gian đợt'}
                    </span>
                    {isCreateLike && isReadinessLoading && (
                        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                            <Spin size="small" />
                            <span>Đang kiểm tra...</span>
                        </span>
                    )}
                </div>

                {isCreateLike && (
                    <div className="flex items-start justify-between gap-3 rounded-lg bg-white border border-slate-200/80 px-3 py-2.5">
                        {isReadinessLoading ? (
                            <div className="flex items-center gap-2 text-xs text-slate-600">
                                <Spin size="small" />
                                <span>Đang kiểm tra bộ tiêu chí chấm điểm đang áp dụng...</span>
                            </div>
                        ) : isReadinessError ? (
                            <>
                                <div className="flex items-start gap-2 text-xs text-rose-700">
                                    <CloseCircleOutlined className="mt-0.5 text-sm text-rose-600 shrink-0" />
                                    <div>
                                        <div className="font-semibold">Không thể kiểm tra bộ tiêu chí chấm điểm</div>
                                        <div className="text-rose-600/90 mt-0.5">
                                            {readinessQuery.error?.message || 'Vui lòng thử kiểm tra lại trước khi tạo đợt.'}
                                        </div>
                                    </div>
                                </div>
                                <Button
                                    size="small"
                                    icon={<ReloadOutlined />}
                                    onClick={() => readinessQuery.refetch()}
                                >
                                    Thử lại
                                </Button>
                            </>
                        ) : rubricPassed && activeRubric ? (
                            <div className="flex items-start gap-2 text-xs text-slate-700">
                                <CheckCircleOutlined className="mt-0.5 text-sm text-emerald-600 shrink-0" />
                                <div>
                                    <div className="font-semibold text-emerald-800">
                                        Bộ tiêu chí chấm điểm đã sẵn sàng
                                    </div>
                                    <div className="text-slate-600 mt-0.5">
                                        <span className="font-medium text-slate-800">
                                            {activeRubric.title || activeRubric.name}
                                        </span>
                                        {activeRubric.version ? (
                                            <span className="ml-1.5 font-mono text-[11px] text-slate-500">
                                                ({activeRubric.version})
                                            </span>
                                        ) : null}
                                        {activeRubric.appliedAt ? (
                                            <span className="ml-2 text-slate-500">
                                                • Ngày áp dụng:{' '}
                                                <strong className="text-slate-700">
                                                    {dayjs(activeRubric.appliedAt).format('DD/MM/YYYY')}
                                                </strong>
                                            </span>
                                        ) : null}
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <>
                                <div className="flex items-start gap-2 text-xs text-rose-700">
                                    <CloseCircleOutlined className="mt-0.5 text-sm text-rose-600 shrink-0" />
                                    <div>
                                        <div className="font-semibold">Chưa có bộ tiêu chí chấm điểm đang áp dụng</div>
                                        <div className="text-rose-600/90 mt-0.5">
                                            Cần thiết lập và kích hoạt bộ tiêu chí chấm điểm trước khi tạo đợt đồ án mới.
                                        </div>
                                    </div>
                                </div>
                                <Button
                                    size="small"
                                    type="primary"
                                    ghost
                                    icon={<ArrowRightOutlined />}
                                    onClick={() => {
                                        onClose?.();
                                        navigate(rubricCheck?.actionPath || '/admin/rubric-management');
                                    }}
                                    className="shrink-0"
                                >
                                    Thiết lập Rubric
                                </Button>
                            </>
                        )}
                    </div>
                )}

                <div className="flex items-start gap-2 rounded-lg bg-white border border-slate-200/80 px-3 py-2.5 text-xs">
                    {timelineCheck.passed ? (
                        <>
                            <CheckCircleOutlined className="mt-0.5 text-sm text-emerald-600 shrink-0" />
                            <div>
                                <span className="font-semibold text-emerald-800">Mốc thời gian đợt:</span>{' '}
                                <span className="text-slate-600">{timelineCheck.message}</span>
                            </div>
                        </>
                    ) : (
                        <>
                            <CloseCircleOutlined className="mt-0.5 text-sm text-rose-600 shrink-0" />
                            <div className="text-rose-700">
                                <span className="font-semibold">Mốc thời gian chưa hợp lệ:</span>{' '}
                                <span>{timelineCheck.message}</span>
                            </div>
                        </>
                    )}
                </div>
            </div>

            <Form
                form={form}
                layout="vertical"
                name="project_period_form"
                style={{ marginTop: 8 }}
                onValuesChange={(changedValues, allValues) => {
                    if (
                        isCreateLike &&
                        (changedValues.projectName || changedValues.term || changedValues.academicStartYear)
                    ) {
                        const term = allValues.term || 1;
                        const year = allValues.academicStartYear || dayjs().year();
                        const projectCode = resolveProjectCode(allValues.projectName || PROJECT_NAME);
                        form.setFieldValue(
                            'code',
                            buildSemesterCode({
                                projectCode,
                                term,
                                academicYear: `${year}-${year + 1}`,
                            })
                        );
                    }
                }}
            >
                <Form.Item name="id" hidden>
                    <Input />
                </Form.Item>
                <Form.Item name="outlineTemplateAssetId" hidden>
                    <Input />
                </Form.Item>
                <Form.Item name="outlineTemplateFileUrl" hidden>
                    <Input />
                </Form.Item>

                <Row gutter={16}>
                    <Col xs={24} sm={12}>
                        <Form.Item
                            name="code"
                            label="Mã đợt đồ án"
                            rules={[{ required: true, message: 'Nhập mã đợt đồ án (VD: DATN-HK2-2026-27)' }]}
                            tooltip="Quy chuẩn mã đợt đồ án: Tên-HK-Năm (VD: DATN-HK2-2026-27)"
                        >
                            <Input placeholder="VD: DATN-HK2-2026-27" style={{ textTransform: 'uppercase' }} />
                        </Form.Item>
                    </Col>
                    <Col xs={24} sm={12}>
                        <Form.Item
                            name="projectName"
                            label="Loại đồ án"
                            initialValue={PROJECT_NAME}
                            rules={[{ required: true, message: 'Chọn loại đồ án' }]}
                        >
                            <Select
                                options={projectTypeOptions}
                                placeholder="Chọn loại đồ án"
                                showSearch
                                optionFilterProp="label"
                                loading={catalogsQuery.isPending}
                            />
                        </Form.Item>
                    </Col>
                </Row>

                <Row gutter={16}>
                    <Col xs={24} sm={8}>
                        <Form.Item name="term" label="Học kỳ" rules={[{ required: true, message: 'Chọn học kỳ' }]}>
                            <Select
                                options={[
                                    { value: 1, label: 'Học kỳ 1' },
                                    { value: 2, label: 'Học kỳ 2' },
                                ]}
                            />
                        </Form.Item>
                    </Col>
                    <Col xs={24} sm={8}>
                        <Form.Item
                            name="academicStartYear"
                            label="Năm học bắt đầu"
                            rules={[{ required: true, message: 'Nhập năm bắt đầu' }]}
                        >
                            <InputNumber min={2000} max={2100} style={{ width: '100%' }} />
                        </Form.Item>
                    </Col>
                    <Col xs={24} sm={8}>
                        <Form.Item
                            name="defenseCouncilTargetSize"
                            label="Quy mô hội đồng (SV)"
                            tooltip="Số sinh viên mục tiêu tối đa trên mỗi hội đồng bảo vệ (1 - 30)."
                            rules={[{ required: true, message: 'Nhập quy mô hội đồng' }]}
                        >
                            <InputNumber min={1} max={30} style={{ width: '100%' }} />
                        </Form.Item>
                    </Col>
                </Row>

                <Row gutter={16}>
                    <Col xs={24} sm={12}>
                        <Form.Item
                            name="status"
                            label="Trạng thái học kỳ"
                            rules={[{ required: true, message: 'Chọn trạng thái học kỳ' }]}
                        >
                            <Select
                                options={[
                                    { value: 'UPCOMING', label: 'Sắp tới' },
                                    { value: 'REGISTRATION', label: 'Đang đăng ký' },
                                    { value: 'ONGOING', label: 'Đang diễn ra' },
                                    { value: 'DEFENSE', label: 'Bảo vệ' },
                                    { value: 'COMPLETED', label: 'Hoàn thành' },
                                ]}
                            />
                        </Form.Item>
                    </Col>
                    <Col xs={24} sm={12}>
                        <Form.Item name="registrationOpen" label="Mở đăng ký đề tài" valuePropName="checked">
                            <Switch />
                        </Form.Item>
                    </Col>
                </Row>

                <Row gutter={16}>
                    <Col xs={24} sm={12}>
                        <Form.Item
                            name="registrationDeadline"
                            label="Thời điểm kết thúc đăng ký đề tài"
                            dependencies={['startDate', 'endDate', 'midtermReportDate', 'defenseDate']}
                            extra={(() => {
                                const graceDays = initialPeriod?.rawData?.assignedTopicRegistrationDays
                                    ?? initialPeriod?.assignedTopicRegistrationDays
                                    ?? 5;
                                return watchedRegistrationDeadline
                                    ? `Hạn SV được phân công GVHD đăng ký đề tài (+${graceDays} ngày): ${watchedRegistrationDeadline.add(graceDays, 'day').format('DD/MM/YYYY')} 23:59`
                                    : 'Chọn ngày và giờ:phút kết thúc đăng ký.';
                            })()}
                            rules={[
                                { required: true, message: 'Chọn ngày giờ kết thúc đăng ký' },
                                ({ getFieldValue }) => ({
                                    validator(_, value) {
                                        if (!value) return Promise.resolve();
                                        const v = value.startOf('day');
                                        const startRaw = getFieldValue('startDate');
                                        const start = startRaw?.startOf('day');
                                        const end = getFieldValue('endDate')?.startOf('day');
                                        const midterm = getFieldValue('midtermReportDate')?.startOf('day');
                                        const defense = getFieldValue('defenseDate')?.startOf('day');
                                        if (start && v.isBefore(start)) return Promise.reject(new Error('Không được trước ngày bắt đầu đợt'));
                                        if (startRaw && !value.isAfter(startRaw)) return Promise.reject(new Error('Thời điểm kết thúc đăng ký phải sau thời điểm bắt đầu đợt'));
                                        if (end && v.isAfter(end)) return Promise.reject(new Error('Không được sau ngày kết thúc đợt'));
                                        if (midterm && v.isAfter(midterm)) return Promise.reject(new Error('Phải trước hoặc bằng hạn nộp báo cáo giữa kỳ'));
                                        if (defense && v.isAfter(defense)) return Promise.reject(new Error('Phải trước hoặc bằng ngày dự kiến bảo vệ'));
                                        return Promise.resolve();
                                    },
                                }),
                            ]}
                        >
                            <DatePicker
                                showTime={{ format: 'HH:mm', defaultOpenValue: dayjs('23:59', 'HH:mm') }}
                                format="DD/MM/YYYY HH:mm"
                                style={{ width: '100%' }}
                                disabledDate={getDisabledDateForField('registrationDeadline')}
                            />
                        </Form.Item>
                    </Col>
                    <Col xs={24} sm={12}>
                        <Form.Item
                            name="midtermReportDate"
                            label="Ngày hạn nộp báo cáo giữa kỳ"
                            dependencies={['startDate', 'endDate', 'registrationDeadline', 'defenseDate']}
                            rules={[
                                { required: true, message: 'Chọn ngày' },
                                ({ getFieldValue }) => ({
                                    validator(_, value) {
                                        if (!value) return Promise.resolve();
                                        const v = value.startOf('day');
                                        const start = getFieldValue('startDate')?.startOf('day');
                                        const end = getFieldValue('endDate')?.startOf('day');
                                        const reg = getFieldValue('registrationDeadline')?.startOf('day');
                                        const defense = getFieldValue('defenseDate')?.startOf('day');
                                        if (start && v.isBefore(start)) return Promise.reject(new Error('Không được trước ngày bắt đầu đợt'));
                                        if (end && v.isAfter(end)) return Promise.reject(new Error('Không được sau ngày kết thúc đợt'));
                                        if (reg && v.isBefore(reg)) return Promise.reject(new Error('Phải sau hoặc bằng ngày đóng đăng ký'));
                                        if (defense && v.isAfter(defense)) return Promise.reject(new Error('Phải trước hoặc bằng ngày dự kiến bảo vệ'));
                                        return Promise.resolve();
                                    },
                                }),
                            ]}
                        >
                            <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} disabledDate={getDisabledDateForField('midtermReportDate')} />
                        </Form.Item>
                    </Col>
                </Row>

                <Row gutter={16}>
                    <Col span={24}>
                        <Form.Item
                            name="defenseDate"
                            label="Ngày dự kiến bảo vệ"
                            dependencies={['startDate', 'endDate', 'registrationDeadline', 'outlineSubmissionDeadline', 'midtermReportDate', 'bm03FinalizationOpenAt']}
                            rules={[
                                { required: true, message: 'Chọn ngày' },
                                ({ getFieldValue }) => ({
                                    validator(_, value) {
                                        if (!value) return Promise.resolve();
                                        const v = value.startOf('day');
                                        const start = getFieldValue('startDate')?.startOf('day');
                                        const end = getFieldValue('endDate')?.startOf('day');
                                        const reg = getFieldValue('registrationDeadline')?.startOf('day');
                                        const outlineEnd = getFieldValue('outlineSubmissionDeadline')?.startOf('day');
                                        const midterm = getFieldValue('midtermReportDate')?.startOf('day');
                                        const finalOpen = getFieldValue('bm03FinalizationOpenAt')?.startOf('day');
                                        if (start && v.isBefore(start)) return Promise.reject(new Error('Không được trước ngày bắt đầu đợt'));
                                        if (end && v.isAfter(end)) return Promise.reject(new Error('Không được sau ngày kết thúc đợt'));
                                        if (reg && v.isBefore(reg)) return Promise.reject(new Error('Phải sau hoặc bằng ngày đóng đăng ký'));
                                        if (outlineEnd && v.isBefore(outlineEnd)) return Promise.reject(new Error('Phải sau hoặc bằng hạn nộp đề cương'));
                                        if (midterm && v.isBefore(midterm)) return Promise.reject(new Error('Phải sau hoặc bằng hạn nộp báo cáo giữa kỳ'));
                                        if (finalOpen && v.isBefore(finalOpen)) return Promise.reject(new Error('Phải sau hoặc bằng ngày mở chốt đánh giá cuối kỳ'));
                                        return Promise.resolve();
                                    },
                                }),
                            ]}
                        >
                            <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} disabledDate={getDisabledDateForField('defenseDate')} />
                        </Form.Item>
                    </Col>
                </Row>

                <Row gutter={16}>
                    <Col xs={24} sm={12}>
                        <Form.Item
                            name="outlineSubmissionOpenAt"
                            label="Ngày mở nộp đề cương chi tiết"
                            dependencies={['outlineSubmissionDeadline']}
                            tooltip="Thời điểm bắt đầu cho phép sinh viên nộp đề cương chi tiết."
                            rules={[
                                { required: true, message: 'Chọn ngày' },
                                ({ getFieldValue }) => ({
                                    validator(_, value) {
                                        const deadline = getFieldValue('outlineSubmissionDeadline');
                                        if (value && deadline && value.isAfter(deadline)) {
                                            return Promise.reject(
                                                new Error('Ngày mở nộp đề cương phải trước hoặc bằng hạn nộp đề cương')
                                            );
                                        }
                                        return Promise.resolve();
                                    },
                                }),
                            ]}
                        >
                            <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} placeholder="Chọn ngày mở nộp đề cương" disabledDate={getDisabledDateForField('outlineSubmissionOpenAt')} />
                        </Form.Item>
                    </Col>
                    <Col xs={24} sm={12}>
                        <Form.Item
                            name="outlineSubmissionDeadline"
                            label="Hạn nộp đề cương chi tiết"
                            dependencies={['outlineSubmissionOpenAt', 'registrationDeadline']}
                            tooltip="Hạn chót sinh viên phải hoàn thành nộp đề cương chi tiết."
                            extra={
                                watchedRegistrationDeadline && watchedOutlineDeadline
                                && watchedOutlineDeadline.startOf('day').isBefore(watchedRegistrationDeadline.add(5, 'day').startOf('day'))
                                    ? (
                                        <span className="text-amber-600 text-xs">
                                            Lưu ý: Hạn nộp đề cương sớm hơn mốc +5 ngày ({watchedRegistrationDeadline.add(5, 'day').format('DD/MM/YYYY')} 23:59) của SV được Viện phân công GVHD.
                                        </span>
                                    )
                                    : null
                            }
                            rules={[
                                { required: true, message: 'Chọn ngày' },
                                ({ getFieldValue }) => ({
                                    validator(_, value) {
                                        const openAt = getFieldValue('outlineSubmissionOpenAt');
                                        if (value && openAt && value.isBefore(openAt)) {
                                            return Promise.reject(
                                                new Error('Hạn nộp đề cương phải sau hoặc bằng ngày mở nộp đề cương')
                                            );
                                        }
                                        return Promise.resolve();
                                    },
                                }),
                            ]}
                        >
                            <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} placeholder="Chọn hạn nộp đề cương" disabledDate={getDisabledDateForField('outlineSubmissionDeadline')} />
                        </Form.Item>
                    </Col>
                </Row>

                <Row gutter={16}>
                    <Col xs={24} sm={12}>
                        <Form.Item
                            name="bm03MidtermEvaluationOpenAt"
                            label="Ngày mở đánh giá giữa kỳ"
                            dependencies={['bm03FinalizationOpenAt']}
                            tooltip="Mốc mở đánh giá giai đoạn giữa kỳ trên nhật ký hướng dẫn (tách biệt với hạn nộp báo cáo giữa kỳ)."
                            rules={[
                                { required: true, message: 'Chọn ngày' },
                                ({ getFieldValue }) => ({
                                    validator(_, value) {
                                        const finalOpenAt = getFieldValue('bm03FinalizationOpenAt');
                                        if (value && finalOpenAt && !value.isBefore(finalOpenAt)) {
                                            return Promise.reject(
                                                new Error('Ngày mở đánh giá giữa kỳ phải trước ngày mở chốt đánh giá cuối kỳ')
                                            );
                                        }
                                        return Promise.resolve();
                                    },
                                }),
                            ]}
                        >
                            <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} disabledDate={getDisabledDateForField('bm03MidtermEvaluationOpenAt')} />
                        </Form.Item>
                    </Col>
                    <Col xs={24} sm={12}>
                        <Form.Item
                            name="bm03FinalizationOpenAt"
                            label="Ngày mở chốt đánh giá cuối kỳ"
                            dependencies={['bm03MidtermEvaluationOpenAt']}
                            tooltip="Mốc mở đánh giá cuối kỳ và ký chốt toàn bộ nhật ký hướng dẫn."
                            rules={[
                                { required: true, message: 'Chọn ngày' },
                                ({ getFieldValue }) => ({
                                    validator(_, value) {
                                        const midtermOpenAt = getFieldValue('bm03MidtermEvaluationOpenAt');
                                        if (value && midtermOpenAt && !midtermOpenAt.isBefore(value)) {
                                            return Promise.reject(
                                                new Error('Ngày mở chốt đánh giá cuối kỳ phải sau ngày mở đánh giá giữa kỳ')
                                            );
                                        }
                                        return Promise.resolve();
                                    },
                                }),
                            ]}
                        >
                            <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} disabledDate={getDisabledDateForField('bm03FinalizationOpenAt')} />
                        </Form.Item>
                    </Col>
                </Row>

                <hr className="my-3 border-slate-100" />

                <Row gutter={16}>
                    <Col xs={24} sm={12}>
                        <Form.Item
                            name="startDate"
                            label="Ngày bắt đầu đợt"
                            dependencies={['endDate']}
                            rules={[
                                { required: true, message: 'Chọn ngày' },
                                ({ getFieldValue }) => ({
                                    validator(_, value) {
                                        const end = getFieldValue('endDate')?.startOf('day');
                                        if (value && end && !value.startOf('day').isBefore(end)) {
                                            return Promise.reject(new Error('Ngày bắt đầu đợt phải trước ngày kết thúc đợt'));
                                        }
                                        return Promise.resolve();
                                    },
                                }),
                            ]}
                        >
                            <DatePicker
                                format="DD/MM/YYYY"
                                style={{ width: '100%' }}
                                disabled={mode === 'edit'}
                                disabledDate={getDisabledDateForField('startDate')}
                            />
                        </Form.Item>
                    </Col>
                    <Col xs={24} sm={12}>
                        <Form.Item
                            name="endDate"
                            label="Ngày kết thúc đợt"
                            dependencies={['startDate']}
                            rules={[
                                { required: true, message: 'Chọn ngày' },
                                ({ getFieldValue }) => ({
                                    validator(_, value) {
                                        const start = getFieldValue('startDate')?.startOf('day');
                                        if (value && start && !value.startOf('day').isAfter(start)) {
                                            return Promise.reject(new Error('Ngày kết thúc đợt phải sau ngày bắt đầu đợt'));
                                        }
                                        return Promise.resolve();
                                    },
                                }),
                            ]}
                        >
                            <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} disabledDate={getDisabledDateForField('endDate')} />
                        </Form.Item>
                    </Col>
                </Row>

                {/* Mẫu đề cương BM01 */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 mt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                            <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                <FilePdfOutlined className="text-[#0F766E]" />
                                <span>Mẫu Đề cương đề tài ĐATN</span>
                            </div>
                            <p className="text-[11px] text-slate-500 m-0">
                                Tệp mẫu sinh viên tải về khi lập đề cương. Định dạng nộp bắt buộc của sinh viên: <strong className="font-mono">.pdf</strong>.
                            </p>
                        </div>
                        <div className="flex items-center gap-2">
                            <Upload
                                accept=".pdf,.doc,.docx"
                                showUploadList={false}
                                customRequest={handleUploadTemplate}
                                disabled={templateUploading}
                            >
                                <Button size="small" icon={<UploadOutlined />} loading={templateUploading}>
                                    {hasConfiguredTemplate ? 'Thay mẫu khác' : 'Tải mẫu đề cương'}
                                </Button>
                            </Upload>
                            {hasConfiguredTemplate && (
                                <Button
                                    size="small"
                                    danger
                                    icon={<DeleteOutlined />}
                                    onClick={handleClearTemplate}
                                    disabled={templateUploading}
                                >
                                    Gỡ mẫu
                                </Button>
                            )}
                        </div>
                    </div>
                    {hasConfiguredTemplate && (
                        <div className="mt-2.5 flex items-center gap-2 rounded-lg bg-white border border-teal-200/80 px-3 py-1.5 text-xs text-teal-800">
                            <CheckCircleOutlined className="text-emerald-600 shrink-0" />
                            <span className="truncate font-medium">
                                {uploadedTemplateName || 'Đã cấu hình mẫu Đề cương đề tài ĐATN'}
                            </span>
                        </div>
                    )}
                </div>
            </Form>
        </Modal>
    );
}

