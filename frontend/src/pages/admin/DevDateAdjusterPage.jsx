import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Button,
    DatePicker,
    Empty,
    Form,
    Select,
    Space,
    Spin,
    Switch,
    Tag,
    message,
} from 'antd';
import {
    CalendarOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    CloseCircleOutlined,
    MinusOutlined,
    PlusOutlined,
    ReloadOutlined,
    SaveOutlined,
    ThunderboltOutlined,
    UndoOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { useSemesters } from '../../queries/semesterQueries';
import { usePeriodMutation } from '../../queries/periodQueries';
import { statusConfig, validatePeriodTimeline } from '../../components/periods/periodUtils';
import { formatSemesterLabel } from '../../utils/semesterDisplay';

const MILESTONE_FIELDS = [
    {
        name: 'startDate',
        label: '1. Ngày bắt đầu đợt',
        hint: 'Mốc khởi động đợt đồ án học vụ.',
        required: true,
    },
    {
        name: 'registrationDeadline',
        label: '2. Đóng đăng ký đề tài',
        hint: 'Hạn chót sinh viên đăng ký đề tài và chọn GVHD.',
        required: true,
    },
    {
        name: 'outlineSubmissionOpenAt',
        label: '3. Mở nộp Đề cương đề tài ĐATN',
        hint: 'Thời điểm mở cổng nộp đề cương chi tiết PDF.',
        required: false,
    },
    {
        name: 'outlineSubmissionDeadline',
        label: '4. Hạn nộp Đề cương đề tài ĐATN',
        hint: 'Hạn cuối sinh viên nộp đề cương chi tiết.',
        required: false,
    },
    {
        name: 'bm03MidtermEvaluationOpenAt',
        label: '5. Mở đánh giá giữa kỳ (Phiếu theo dõi tiến độ)',
        hint: 'GVHD thực hiện đánh giá tiến độ giữa kỳ.',
        required: false,
    },
    {
        name: 'midtermReportDate',
        label: '6. Hạn báo cáo giữa kỳ',
        hint: 'Mốc sinh viên hoàn thành báo cáo tiến độ giữa kỳ.',
        required: false,
    },
    {
        name: 'bm03FinalizationOpenAt',
        label: '7. Mở chốt cuối kỳ (Phiếu theo dõi tiến độ)',
        hint: 'Mốc GVHD đánh giá cuối kỳ và xác nhận đủ điều kiện bảo vệ.',
        required: false,
    },
    {
        name: 'defenseDate',
        label: '8. Ngày dự kiến bảo vệ',
        hint: 'Thời điểm tổ chức các hội đồng bảo vệ đồ án (Phiếu nhận xét).',
        required: false,
    },
    {
        name: 'endDate',
        label: '9. Ngày kết thúc đợt',
        hint: 'Hoàn tất công bố điểm, lưu chiểu hồ sơ và đóng đợt.',
        required: true,
    },
];

const STAGE_PRESETS = [
    {
        key: 'upcoming',
        label: 'Sắp tới (Chưa mở)',
        description: 'Đợt chưa bắt đầu, cổng đăng ký đang đóng.',
        tagColor: 'blue',
        status: 'UPCOMING',
        registrationOpen: false,
        offsets: {
            startDate: 10,
            registrationDeadline: 25,
            outlineSubmissionOpenAt: 26,
            outlineSubmissionDeadline: 40,
            bm03MidtermEvaluationOpenAt: 55,
            midtermReportDate: 65,
            bm03FinalizationOpenAt: 85,
            defenseDate: 100,
            endDate: 120,
        },
    },
    {
        key: 'registration',
        label: 'Đang mở Đăng ký',
        description: 'Trong cửa sổ đăng ký đề tài, mở cổng đăng ký.',
        tagColor: 'orange',
        status: 'REGISTRATION',
        registrationOpen: true,
        offsets: {
            startDate: -5,
            registrationDeadline: 10,
            outlineSubmissionOpenAt: 11,
            outlineSubmissionDeadline: 25,
            bm03MidtermEvaluationOpenAt: 40,
            midtermReportDate: 50,
            bm03FinalizationOpenAt: 70,
            defenseDate: 85,
            endDate: 105,
        },
    },
    {
        key: 'bm01',
        label: 'Nộp Đề cương đề tài ĐATN',
        description: 'Đã đóng đăng ký, đang mở cổng nộp Đề cương đề tài ĐATN.',
        tagColor: 'cyan',
        status: 'ONGOING',
        registrationOpen: false,
        offsets: {
            startDate: -25,
            registrationDeadline: -10,
            outlineSubmissionOpenAt: -5,
            outlineSubmissionDeadline: 10,
            bm03MidtermEvaluationOpenAt: 20,
            midtermReportDate: 30,
            bm03FinalizationOpenAt: 50,
            defenseDate: 65,
            endDate: 85,
        },
    },
    {
        key: 'bm03-midterm',
        label: 'Đánh giá Giữa kỳ (Phiếu theo dõi tiến độ)',
        description: 'Đang trong giai đoạn GVHD đánh giá giữa kỳ Phiếu theo dõi tiến độ.',
        tagColor: 'green',
        status: 'ONGOING',
        registrationOpen: false,
        offsets: {
            startDate: -55,
            registrationDeadline: -40,
            outlineSubmissionOpenAt: -35,
            outlineSubmissionDeadline: -20,
            bm03MidtermEvaluationOpenAt: -5,
            midtermReportDate: 7,
            bm03FinalizationOpenAt: 25,
            defenseDate: 40,
            endDate: 60,
        },
    },
    {
        key: 'bm03-final',
        label: 'Chốt Phiếu theo dõi tiến độ Cuối kỳ',
        description: 'Mở chốt đánh giá cuối kỳ trước khi vào bảo vệ.',
        tagColor: 'teal',
        status: 'ONGOING',
        registrationOpen: false,
        offsets: {
            startDate: -85,
            registrationDeadline: -70,
            outlineSubmissionOpenAt: -65,
            outlineSubmissionDeadline: -50,
            bm03MidtermEvaluationOpenAt: -35,
            midtermReportDate: -25,
            bm03FinalizationOpenAt: -5,
            defenseDate: 10,
            endDate: 30,
        },
    },
    {
        key: 'defense',
        label: 'Đang Bảo vệ (Phiếu nhận xét)',
        description: 'Đang tổ chức hội đồng chấm điểm bảo vệ (Phiếu nhận xét).',
        tagColor: 'purple',
        status: 'DEFENSE',
        registrationOpen: false,
        offsets: {
            startDate: -105,
            registrationDeadline: -90,
            outlineSubmissionOpenAt: -85,
            outlineSubmissionDeadline: -70,
            bm03MidtermEvaluationOpenAt: -55,
            midtermReportDate: -45,
            bm03FinalizationOpenAt: -20,
            defenseDate: -3,
            endDate: 15,
        },
    },
    {
        key: 'completed',
        label: 'Đã kết thúc / Lưu chiểu',
        description: 'Toàn bộ mốc đợt đã qua, hoàn tất lưu chiểu.',
        tagColor: 'default',
        status: 'COMPLETED',
        registrationOpen: false,
        offsets: {
            startDate: -130,
            registrationDeadline: -115,
            outlineSubmissionOpenAt: -110,
            outlineSubmissionDeadline: -95,
            bm03MidtermEvaluationOpenAt: -80,
            midtermReportDate: -70,
            bm03FinalizationOpenAt: -45,
            defenseDate: -25,
            endDate: -5,
        },
    },
];

function toDayjsOrNull(value) {
    if (!value) return null;
    const d = dayjs(value);
    return d.isValid() ? d.startOf('day') : null;
}

export default function DevDateAdjusterPage() {
    const { user } = useAuthStore();
    const scope = queryKeys.scope(user);
    const [form] = Form.useForm();

    const semestersQuery = useSemesters(scope);
    const periodMutation = usePeriodMutation(scope);

    const semesters = useMemo(
        () => (Array.isArray(semestersQuery.data) ? semestersQuery.data : []),
        [semestersQuery.data]
    );

    const [selectedSemesterId, setSelectedSemesterId] = useState(null);
    const [activePresetKey, setActivePresetKey] = useState(null);
    const [pendingStatus, setPendingStatus] = useState(null);

    useEffect(() => {
        if (!selectedSemesterId && semesters.length > 0) {
            setSelectedSemesterId(semesters[0].id);
        }
    }, [semesters, selectedSemesterId]);

    const selectedSemester = useMemo(
        () => semesters.find((item) => String(item.id) === String(selectedSemesterId)) || null,
        [semesters, selectedSemesterId]
    );

    const syncFormFromSemester = useCallback(
        (semester) => {
            if (!semester) {
                form.resetFields();
                return;
            }
            form.setFieldsValue({
                startDate: toDayjsOrNull(semester.startDate),
                registrationDeadline: toDayjsOrNull(semester.registrationDeadline),
                outlineSubmissionOpenAt: toDayjsOrNull(semester.outlineSubmissionOpenAt),
                outlineSubmissionDeadline: toDayjsOrNull(semester.outlineSubmissionDeadline),
                bm03MidtermEvaluationOpenAt: toDayjsOrNull(semester.bm03MidtermEvaluationOpenAt),
                midtermReportDate: toDayjsOrNull(semester.midtermReportDate),
                bm03FinalizationOpenAt: toDayjsOrNull(semester.bm03FinalizationOpenAt),
                defenseDate: toDayjsOrNull(semester.defenseDate),
                endDate: toDayjsOrNull(semester.endDate),
                registrationOpen: Boolean(semester.registrationOpen),
            });
            setActivePresetKey(null);
            setPendingStatus(semester.status || null);
        },
        [form]
    );

    useEffect(() => {
        syncFormFromSemester(selectedSemester);
    }, [selectedSemester, syncFormFromSemester]);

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

    const applyPreset = (preset) => {
        if (!selectedSemester) {
            message.warning('Vui lòng chọn một đợt đồ án trước.');
            return;
        }
        const today = dayjs().startOf('day');
        const nextValues = {
            registrationOpen: preset.registrationOpen,
        };
        Object.entries(preset.offsets).forEach(([fieldName, offsetDays]) => {
            nextValues[fieldName] = today.add(offsetDays, 'day');
        });
        form.setFieldsValue(nextValues);
        setActivePresetKey(preset.key);
        setPendingStatus(preset.status);
        message.info(`Đã điền sẵn 9 mốc ngày theo kịch bản "${preset.label}". Bấm Lưu thay đổi mốc ngày để áp dụng.`);
    };

    const shiftDateField = (fieldName, deltaDays) => {
        const current = form.getFieldValue(fieldName);
        const base = current && dayjs.isDayjs(current) && current.isValid()
            ? current.startOf('day')
            : dayjs().startOf('day');
        const nextDate = deltaDays === 0 ? dayjs().startOf('day') : base.add(deltaDays, 'day');
        form.setFieldValue(fieldName, nextDate);
        setActivePresetKey(null);
    };

    const handleResetFromDb = () => {
        syncFormFromSemester(selectedSemester);
        message.info('Đã khôi phục toàn bộ mốc ngày theo dữ liệu hiện tại trong CSDL.');
    };

    const handleSave = async () => {
        if (!selectedSemester) return;
        try {
            const values = await form.validateFields();
            const validation = validatePeriodTimeline(values);
            if (!validation.passed) {
                message.error(validation.message);
                return;
            }

            const toIso = (val) => (val && dayjs.isDayjs(val) && val.isValid() ? val.toISOString() : null);

            const payload = {
                name: selectedSemester.name,
                code: selectedSemester.code,
                status: pendingStatus || selectedSemester.status,
                registrationOpen: Boolean(values.registrationOpen),
                defenseCouncilTargetSize: Number(selectedSemester.defenseCouncilTargetSize) || 22,
                startDate: toIso(values.startDate),
                endDate: toIso(values.endDate),
                registrationDeadline: toIso(values.registrationDeadline),
                outlineSubmissionOpenAt: toIso(values.outlineSubmissionOpenAt),
                outlineSubmissionDeadline: toIso(values.outlineSubmissionDeadline),
                bm03MidtermEvaluationOpenAt: toIso(values.bm03MidtermEvaluationOpenAt),
                midtermReportDate: toIso(values.midtermReportDate),
                bm03FinalizationOpenAt: toIso(values.bm03FinalizationOpenAt),
                defenseDate: toIso(values.defenseDate),
            };

            const res = await periodMutation.mutateAsync({
                action: 'update',
                args: [selectedSemester.id, payload],
            });

            if (res?.success) {
                message.success(`Đã cập nhật mốc ngày cho đợt "${selectedSemester.name}" thành công.`);
                await semestersQuery.refetch();
            }
        } catch (error) {
            if (error?.errorFields) return;
            message.error(error?.message || 'Không thể lưu thay đổi mốc ngày đợt đồ án.');
        }
    };

    const todayDisplay = dayjs().format('DD/MM/YYYY');
    const currentStatusMeta = selectedSemester
        ? statusConfig[selectedSemester.status] || { label: selectedSemester.status, color: 'default' }
        : null;

    return (
        <div className="space-y-6">
            {/* Warning Banner */}
            <Alert
                type="warning"
                showIcon
                className="!rounded-2xl !border-amber-300 !bg-amber-50/90"
                message={
                    <span className="font-semibold text-amber-900">
                        Công cụ tạm thời (Dev / Demo Date Adjuster)
                    </span>
                }
                description={
                    <span className="text-amber-800">
                        Công cụ tạm thời phục vụ kiểm thử & trình diễn các giai đoạn của đợt đồ án — sẽ được gỡ bỏ sau khi hoàn tất.
                    </span>
                }
            />

            {/* Header & Semester Selector */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight text-slate-900 font-display m-0">
                            Điều chỉnh mốc ngày Đợt đồ án
                        </h1>
                        <p className="text-sm text-slate-600 mt-1 mb-0">
                            Chuyển nhanh giai đoạn học vụ (1-click) hoặc dịch chỉnh thủ công 9 mốc ngày chuẩn theo ngày hệ thống.
                        </p>
                    </div>
                    <Button
                        icon={<ReloadOutlined />}
                        loading={semestersQuery.isFetching}
                        onClick={() => semestersQuery.refetch()}
                    >
                        Làm mới danh sách đợt
                    </Button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center pt-3 border-t border-slate-100">
                    <div className="lg:col-span-6">
                        <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                            Chọn đợt đồ án cần điều chỉnh
                        </label>
                        <Select
                            className="w-full"
                            size="large"
                            placeholder="Chọn đợt đồ án..."
                            loading={semestersQuery.isPending}
                            value={selectedSemesterId}
                            onChange={(val) => setSelectedSemesterId(val)}
                            options={semesters.map((sem) => ({
                                value: sem.id,
                                label: `${formatSemesterLabel(sem)} (${sem.code})`,
                            }))}
                        />
                    </div>

                    <div className="lg:col-span-6 flex flex-wrap items-center gap-2.5 lg:justify-end">
                        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-700 tabular-nums">
                            <CalendarOutlined className="text-teal-700" />
                            <span>Ngày hệ thống:</span>
                            <span className="font-mono font-bold text-slate-900">{todayDisplay}</span>
                        </div>

                        {currentStatusMeta && (
                            <Tag color={currentStatusMeta.color} className="!m-0 !px-3 !py-1 !rounded-lg !font-semibold">
                                {currentStatusMeta.label}
                            </Tag>
                        )}

                        {selectedSemester && (
                            <Tag
                                color={selectedSemester.registrationOpen ? 'green' : 'default'}
                                className="!m-0 !px-3 !py-1 !rounded-lg !font-semibold"
                            >
                                {selectedSemester.registrationOpen ? 'Cổng đăng ký: Đang mở' : 'Cổng đăng ký: Đang đóng'}
                            </Tag>
                        )}
                    </div>
                </div>
            </div>

            {semestersQuery.isPending ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-12 flex justify-center">
                    <Spin />
                </div>
            ) : !selectedSemester ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-12">
                    <Empty description="Chưa có đợt đồ án nào trong hệ thống." />
                </div>
            ) : (
                <>
                    {/* 7 Quick Presets */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <ThunderboltOutlined className="text-amber-600 text-base" />
                                <h2 className="text-base font-bold text-slate-900 m-0">
                                    Chuyển nhanh giai đoạn (1-click Preset)
                                </h2>
                            </div>
                            <span className="text-xs text-slate-500">
                                Tự động tính 9 mốc ngày hợp lệ 100% so với hôm nay ({todayDisplay})
                            </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            {STAGE_PRESETS.map((preset) => {
                                const isSelected = activePresetKey === preset.key;
                                return (
                                    <div
                                        key={preset.key}
                                        className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 transition-colors ${
                                            isSelected
                                                ? 'border-teal-500 bg-teal-50/50'
                                                : 'border-slate-200 bg-slate-50/40 hover:border-slate-300'
                                        }`}
                                    >
                                        <div className="space-y-1">
                                            <div className="flex items-center justify-between gap-2">
                                                <Tag color={preset.tagColor} className="!m-0 !text-[11px] !font-semibold">
                                                    {preset.status}
                                                </Tag>
                                                <span className="text-[11px] font-medium text-slate-500">
                                                    {preset.registrationOpen ? 'Mở ĐK' : 'Đóng ĐK'}
                                                </span>
                                            </div>
                                            <p className="text-sm font-bold text-slate-900 m-0 pt-1">
                                                {preset.label}
                                            </p>
                                            <p className="text-xs text-slate-600 m-0">
                                                {preset.description}
                                            </p>
                                        </div>
                                        <Button
                                            size="small"
                                            type={isSelected ? 'primary' : 'default'}
                                            icon={<ClockCircleOutlined />}
                                            onClick={() => applyPreset(preset)}
                                            block
                                        >
                                            Áp dụng mốc
                                        </Button>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Manual 9-Milestone Form */}
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-5">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-100">
                            <div>
                                <h2 className="text-base font-bold text-slate-900 m-0">
                                    Chỉnh tay chi tiết 9 mốc ngày & Cổng đăng ký
                                </h2>
                                <p className="text-xs text-slate-500 mt-0.5 mb-0">
                                    Đợt đang chọn: <span className="font-semibold text-slate-700">{selectedSemester.name}</span> ({selectedSemester.code})
                                </p>
                            </div>

                            <div
                                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold ${
                                    timelineCheck.passed
                                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                        : 'bg-rose-50 border-rose-200 text-rose-700'
                                }`}
                            >
                                {timelineCheck.passed ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
                                <span>{timelineCheck.message}</span>
                            </div>
                        </div>

                        <Form form={form} layout="vertical">
                            <div className="mb-5 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                                <div>
                                    <p className="text-sm font-semibold text-slate-900 m-0">
                                        Cho phép đăng ký đề tài
                                    </p>
                                    <p className="text-xs text-slate-500 m-0">
                                        Bật/tắt cờ registrationOpen đồng bộ cùng 9 mốc ngày khi lưu.
                                    </p>
                                </div>
                                <Form.Item name="registrationOpen" valuePropName="checked" className="!mb-0">
                                    <Switch checkedChildren="Đang mở" unCheckedChildren="Đang đóng" />
                                </Form.Item>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                                {MILESTONE_FIELDS.map((field) => (
                                    <div
                                        key={field.name}
                                        className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5"
                                    >
                                        <div>
                                            <p className="text-sm font-semibold text-slate-900 m-0">
                                                {field.label}
                                            </p>
                                            <p className="text-xs text-slate-500 mt-0.5 mb-0">
                                                {field.hint}
                                            </p>
                                        </div>

                                        <Form.Item
                                            name={field.name}
                                            className="!mb-0"
                                            rules={
                                                field.required
                                                    ? [{ required: true, message: 'Vui lòng chọn ngày.' }]
                                                    : []
                                            }
                                        >
                                            <DatePicker
                                                format="DD/MM/YYYY"
                                                className="!w-full"
                                                placeholder="Chọn ngày..."
                                            />
                                        </Form.Item>

                                        <div className="flex items-center gap-1.5 pt-0.5">
                                            <Button
                                                size="small"
                                                icon={<MinusOutlined />}
                                                onClick={() => shiftDateField(field.name, -7)}
                                                className="flex-1"
                                            >
                                                7 ngày
                                            </Button>
                                            <Button
                                                size="small"
                                                icon={<CalendarOutlined />}
                                                onClick={() => shiftDateField(field.name, 0)}
                                                className="flex-1"
                                            >
                                                Hôm nay
                                            </Button>
                                            <Button
                                                size="small"
                                                icon={<PlusOutlined />}
                                                onClick={() => shiftDateField(field.name, 7)}
                                                className="flex-1"
                                            >
                                                7 ngày
                                            </Button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </Form>

                        {/* Footer Actions */}
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-4 border-t border-slate-100">
                            <Space wrap>
                                <Button
                                    icon={<UndoOutlined />}
                                    disabled={periodMutation.isPending}
                                    onClick={handleResetFromDb}
                                >
                                    Khôi phục theo DB
                                </Button>
                                <Button
                                    type="primary"
                                    icon={<SaveOutlined />}
                                    loading={periodMutation.isPending}
                                    disabled={!timelineCheck.passed}
                                    onClick={handleSave}
                                >
                                    Lưu thay đổi mốc ngày
                                </Button>
                            </Space>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

