import dayjs from 'dayjs';

export const GRANTABLE_CAPABILITIES = [
    { value: 'OUTLINE_REVIEW', label: 'Thẩm định đề cương chi tiết' },
    { value: 'BM02_REVIEW', label: 'Duyệt đơn đăng ký đề tài' },
    { value: 'DEFENSE_SCORE_SUBMIT', label: 'Chấm điểm bảo vệ đồ án' },
    { value: 'DEFENSE_RESULT_APPROVE', label: 'Phê duyệt kết quả bảo vệ' },
];

export const statusConfig = {
    ONGOING: { label: 'Đang diễn ra', color: 'green', tw: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    REGISTRATION: { label: 'Đang đăng ký', color: 'orange', tw: 'bg-amber-50 text-amber-700 border-amber-200' },
    UPCOMING: { label: 'Sắp tới', color: 'blue', tw: 'bg-blue-50 text-blue-700 border-blue-200' },
    DEFENSE: { label: 'Bảo vệ', color: 'purple', tw: 'bg-purple-50 text-purple-700 border-purple-200' },
    COMPLETED: { label: 'Hoàn thành', color: 'default', tw: 'bg-slate-100 text-slate-600 border-slate-200' },
};

export const REGISTRATION_TOGGLE_WARNING_WINDOW_DAYS = 14;

export const toDayStartMs = (value) => {
    if (!value) return null;
    const d = dayjs.isDayjs(value) ? value : dayjs(value);
    if (!d.isValid()) return null;
    return d.startOf('day').valueOf();
};

export const validatePeriodTimeline = ({
    startDate,
    endDate,
    registrationDeadline,
    outlineSubmissionOpenAt,
    outlineSubmissionDeadline,
    bm03MidtermEvaluationOpenAt,
    midtermReportDate,
    bm03FinalizationOpenAt,
    defenseDate,
}) => {
    const startMs = toDayStartMs(startDate);
    const endMs = toDayStartMs(endDate);
    const regMs = toDayStartMs(registrationDeadline);

    if (startMs === null || endMs === null) {
        return {
            passed: false,
            message: 'Cần chọn đầy đủ ngày bắt đầu đợt và ngày kết thúc đợt.',
        };
    }

    if (startMs >= endMs) {
        return {
            passed: false,
            message: 'Ngày bắt đầu đợt phải trước ngày kết thúc đợt.',
        };
    }

    if (startDate && registrationDeadline) {
        const exactStart = dayjs(startDate);
        const exactReg = dayjs(registrationDeadline);
        if (exactStart.isValid() && exactReg.isValid() && !exactReg.isAfter(exactStart)) {
            return {
                passed: false,
                message: 'Thời điểm kết thúc đăng ký đề tài phải sau thời điểm bắt đầu đợt.',
            };
        }
    }

    if (regMs === null) {
        return {
            passed: false,
            message: 'Cần chọn ngày đóng đăng ký đề tài.',
        };
    }

    const outlineOpenMs = toDayStartMs(outlineSubmissionOpenAt);
    const outlineDeadlineMs = toDayStartMs(outlineSubmissionDeadline);
    const bm03MidMs = toDayStartMs(bm03MidtermEvaluationOpenAt);
    const midtermMs = toDayStartMs(midtermReportDate);
    const finalOpenMs = toDayStartMs(bm03FinalizationOpenAt);
    const defenseMs = toDayStartMs(defenseDate);

    if (bm03MidMs !== null && finalOpenMs !== null && bm03MidMs >= finalOpenMs) {
        return {
            passed: false,
            message: 'Ngày mở đánh giá giữa kỳ (Phiếu theo dõi tiến độ) phải trước ngày bắt đầu chốt Phiếu theo dõi tiến độ cuối kỳ.',
        };
    }

    if (outlineOpenMs !== null && outlineDeadlineMs !== null && outlineOpenMs > outlineDeadlineMs) {
        return {
            passed: false,
            message: 'Ngày mở nộp Đề cương đề tài ĐATN phải trước hoặc bằng hạn nộp đề cương.',
        };
    }

    const boundedFields = [
        { label: 'Ngày đóng đăng ký đề tài', ms: regMs },
        { label: 'Ngày mở nộp đề cương chi tiết', ms: outlineOpenMs },
        { label: 'Hạn nộp đề cương chi tiết', ms: outlineDeadlineMs },
        { label: 'Ngày mở đánh giá giữa kỳ', ms: bm03MidMs },
        { label: 'Hạn nộp báo cáo giữa kỳ', ms: midtermMs },
        { label: 'Ngày mở chốt đánh giá cuối kỳ', ms: finalOpenMs },
        { label: 'Ngày dự kiến bảo vệ', ms: defenseMs },
    ];

    for (const field of boundedFields) {
        if (field.ms === null) continue;
        if (field.ms < startMs) {
            return {
                passed: false,
                message: `${field.label} không được trước ngày bắt đầu đợt.`,
            };
        }
        if (field.ms > endMs) {
            return {
                passed: false,
                message: `${field.label} không được sau ngày kết thúc đợt.`,
            };
        }
    }

    if (defenseMs !== null) {
        if (regMs !== null && regMs > defenseMs) {
            return {
                passed: false,
                message: 'Ngày đóng đăng ký đề tài phải trước hoặc bằng ngày dự kiến bảo vệ.',
            };
        }
        if (outlineDeadlineMs !== null && outlineDeadlineMs > defenseMs) {
            return {
                passed: false,
                message: 'Hạn nộp đề cương chi tiết phải trước hoặc bằng ngày dự kiến bảo vệ.',
            };
        }
        if (midtermMs !== null && midtermMs > defenseMs) {
            return {
                passed: false,
                message: 'Hạn nộp báo cáo giữa kỳ phải trước hoặc bằng ngày dự kiến bảo vệ.',
            };
        }
    }

    if (regMs !== null && midtermMs !== null && regMs > midtermMs) {
        return {
            passed: false,
            message: 'Ngày đóng đăng ký đề tài phải trước hoặc bằng hạn nộp báo cáo giữa kỳ.',
        };
    }

    if (regMs !== null && outlineDeadlineMs !== null && outlineDeadlineMs < regMs) {
        return {
            passed: false,
            message: 'Hạn nộp đề cương chi tiết phải sau hoặc bằng ngày đóng đăng ký đề tài.',
        };
    }

    if (finalOpenMs !== null && defenseMs !== null && finalOpenMs > defenseMs) {
        return {
            passed: false,
            message: 'Ngày mở chốt đánh giá cuối kỳ phải trước hoặc bằng ngày dự kiến bảo vệ.',
        };
    }

    return {
        passed: true,
        message: 'Các mốc thời gian hợp lệ.',
    };
};

export const getToggleWindowWarning = (periodOrSemester) => {
    const raw = periodOrSemester?.rawData || periodOrSemester;
    const startDate = raw?.startDate;
    const registrationDeadline = raw?.registrationDeadline;

    if (!startDate || !registrationDeadline) {
        return 'Học kỳ chưa đủ mốc thời gian để đối chiếu cửa sổ khuyến nghị, hệ thống vẫn cho phép thay đổi.';
    }

    const start = dayjs(startDate);
    const deadline = dayjs(registrationDeadline);
    if (!start.isValid() || !deadline.isValid()) {
        return 'Dữ liệu ngày không hợp lệ, hệ thống vẫn cho phép thay đổi trạng thái đăng ký.';
    }

    const now = dayjs();
    const windowStart = start.subtract(REGISTRATION_TOGGLE_WARNING_WINDOW_DAYS, 'day');
    const windowEnd = deadline.add(REGISTRATION_TOGGLE_WARNING_WINDOW_DAYS, 'day');

    if (now.isBefore(windowStart) || now.isAfter(windowEnd)) {
        return `Bạn đang thay đổi ngoài khuyến nghị (${windowStart.format('DD/MM/YYYY')} - ${windowEnd.format('DD/MM/YYYY')}).`;
    }

    return null;
};

export const computeAssignedDeadlineDayjs = (registrationDeadline, days = 5) => {
    if (!registrationDeadline) return null;
    const d = dayjs.isDayjs(registrationDeadline) ? registrationDeadline : dayjs(registrationDeadline);
    if (!d.isValid()) return null;
    const n = Number.isInteger(Number(days)) && Number(days) >= 1 ? Number(days) : 5;
    return d.add(n, 'day').hour(23).minute(59).second(59).millisecond(0);
};

export const buildPeriodMilestones = (semester) => {
    if (!semester) return [];
    const formatDate = (val) => (val ? new Date(val).toLocaleDateString('vi-VN') : '');
    const formatDateTime = (val) => {
        if (!val) return '';
        const d = dayjs(val);
        return d.isValid() ? d.format('DD/MM/YYYY HH:mm') : '';
    };
    return [
        { title: 'Bắt đầu', date: formatDate(semester.startDate) },
        { title: 'Hạn đăng ký', date: formatDateTime(semester.registrationDeadline) },
        { title: 'Báo cáo giữa kỳ', date: formatDate(semester.midtermReportDate) },
        { title: 'Bảo vệ', date: formatDate(semester.defenseDate) },
        { title: 'Kết thúc', date: formatDate(semester.endDate) },
    ];
};

export const buildDetailedPeriodMilestones = (semester) => {
    if (!semester) return [];
    const now = dayjs().startOf('day');

    const resolveMilestoneState = (value, rangeEndValue = null) => {
        if (!value) {
            return { code: 'UNSET', label: 'Chưa thiết lập', color: 'default' };
        }
        const date = dayjs(value).startOf('day');
        if (!date.isValid()) {
            return { code: 'UNSET', label: 'Chưa thiết lập', color: 'default' };
        }
        if (rangeEndValue) {
            const end = dayjs(rangeEndValue).startOf('day');
            if (end.isValid()) {
                if (now.isBefore(date)) return { code: 'UPCOMING', label: 'Sắp tới', color: 'blue' };
                if (now.isAfter(end)) return { code: 'PASSED', label: 'Đã qua', color: 'default' };
                return { code: 'OPEN', label: 'Đang mở', color: 'green' };
            }
        }
        if (now.isSame(date, 'day')) return { code: 'OPEN', label: 'Đang mở', color: 'green' };
        if (now.isAfter(date)) return { code: 'PASSED', label: 'Đã qua', color: 'default' };
        return { code: 'UPCOMING', label: 'Sắp tới', color: 'blue' };
    };

    const items = [
        {
            key: 'startDate',
            label: 'Bắt đầu đợt đồ án',
            description: 'Thời điểm chính thức khởi động đợt đồ án học vụ.',
            rawDate: semester.startDate,
            state: resolveMilestoneState(semester.startDate, semester.endDate),
        },
        {
            key: 'registrationDeadline',
            label: 'Đóng đăng ký đề tài',
            description: 'Hạn chót sinh viên đăng ký đề tài và chọn GVHD.',
            rawDate: semester.registrationDeadline,
            state: resolveMilestoneState(semester.registrationDeadline),
        },
        {
            key: 'outlineSubmissionOpenAt',
            label: 'Mở nộp Đề cương đề tài ĐATN',
            description: 'Bắt đầu mở cổng nộp đề cương chi tiết định dạng PDF.',
            rawDate: semester.outlineSubmissionOpenAt,
            state: resolveMilestoneState(semester.outlineSubmissionOpenAt, semester.outlineSubmissionDeadline),
        },
        {
            key: 'outlineSubmissionDeadline',
            label: 'Hạn nộp Đề cương đề tài ĐATN',
            description: 'Hạn cuối sinh viên nộp đề cương chi tiết để thẩm định.',
            rawDate: semester.outlineSubmissionDeadline,
            state: resolveMilestoneState(semester.outlineSubmissionDeadline),
        },
        {
            key: 'bm03MidtermEvaluationOpenAt',
            label: 'Mở đánh giá Phiếu theo dõi tiến độ giữa kỳ',
            description: 'GVHD thực hiện đánh giá tiến độ giai đoạn giữa kỳ.',
            rawDate: semester.bm03MidtermEvaluationOpenAt,
            state: resolveMilestoneState(semester.bm03MidtermEvaluationOpenAt, semester.bm03FinalizationOpenAt),
        },
        {
            key: 'midtermReportDate',
            label: 'Hạn báo cáo giữa kỳ',
            description: 'Mốc sinh viên hoàn thành báo cáo tiến độ giữa kỳ.',
            rawDate: semester.midtermReportDate,
            state: resolveMilestoneState(semester.midtermReportDate),
        },
        {
            key: 'bm03FinalizationOpenAt',
            label: 'Mở chốt Phiếu theo dõi tiến độ cuối kỳ',
            description: 'Mốc GVHD đánh giá cuối kỳ và xác nhận đủ điều kiện bảo vệ.',
            rawDate: semester.bm03FinalizationOpenAt,
            state: resolveMilestoneState(semester.bm03FinalizationOpenAt, semester.defenseDate),
        },
        {
            key: 'defenseDate',
            label: 'Ngày dự kiến bảo vệ',
            description: 'Thời điểm tổ chức các hội đồng chấm bảo vệ đồ án.',
            rawDate: semester.defenseDate,
            state: resolveMilestoneState(semester.defenseDate),
        },
        {
            key: 'endDate',
            label: 'Kết thúc đợt đồ án',
            description: 'Hoàn tất công bố điểm, lưu chiểu hồ sơ và đóng đợt.',
            rawDate: semester.endDate,
            state: resolveMilestoneState(semester.endDate),
        },
    ];

    return items.map((item) => ({
        ...item,
        dateDisplay: item.rawDate && dayjs(item.rawDate).isValid()
            ? dayjs(item.rawDate).format('DD/MM/YYYY')
            : 'Chưa thiết lập',
    }));
};

const STAGE_STATUS_MAP = {
    registration: new Set([
        'REGISTERED',
        'PENDING',
        'APPROVED',
        'REJECTED',
    ]),
    bm01: new Set([
        'BM01_SUBMITTED',
        'BM01_NEEDS_REVISION',
        'BM01_RESUBMITTED',
        'BM01_PASSED',
        'TERMINATED_BM01',
    ]),
    bm02: new Set([
        'BM02_OPEN',
        'BM02_SUBMITTED',
        'BM02_NEEDS_REVISION',
        'BM02_REVISION_REQUIRED',
        'BM02_RESUBMITTED',
        'BM02_APPROVED',
        'BM02_REJECTED',
        'BM02_EXCEPTION_REVIEW',
        'DECISION_ISSUED',
        'TERMINATED_BM02',
    ]),
    bm03: new Set([
        'IN_PROGRESS',
        'IN_PROGRESS_BM03',
        'BM03_SIGNATURE_PENDING',
        'CHECKPOINT_SIGNATURE_APPEAL_OPEN',
        'CHECKPOINT_SIGNATURE_APPEAL_SUBMITTED',
        'CHECKPOINT_SIGNATURE_APPEAL_REVIEW',
        'SIGNATURE_APPEAL_RESOLVED',
        'BM03_PASSED',
        'STOP_REVIEW_PENDING',
        'TERMINATED_FAILED_PROGRESS',
    ]),
    bm04: new Set([
        'BM04_REVIEW',
        'DEFENSE_READY',
        'DEFENSE_ELIGIBLE',
        'NOT_ELIGIBLE_FOR_DEFENSE',
        'ELIGIBLE_BY_INSTITUTE',
        'AUTO_NOT_ELIGIBLE',
        'AWAITING_SCORES',
        'AWAITING_FINAL_APPROVAL',
        'DEFENDED',
        'DEFENSE_PASSED',
        'DEFENSE_FAILED',
        'TERMINATED_BM04',
    ]),
    archive: new Set([
        'PENDING_INSTITUTE_SIGNATURE',
        'ARCHIVE_INCOMPLETE',
        'ARCHIVE_REJECTED',
        'SUBMITTED',
        'COMPLETED',
    ]),
};

export const PIPELINE_STAGE_META = [
    { key: 'registration', title: 'Đăng ký đề tài', shortCode: 'B1', accent: 'sky' },
    { key: 'bm01', title: 'Đề cương đề tài ĐATN', shortCode: 'B2', accent: 'blue' },
    { key: 'bm02', title: 'Đơn đăng ký đề tài ĐATN', shortCode: 'B3', accent: 'violet' },
    { key: 'bm03', title: 'Phiếu theo dõi tiến độ', shortCode: 'B4', accent: 'teal' },
    { key: 'bm04', title: 'Phiếu nhận xét & Hội đồng', shortCode: 'B5', accent: 'amber' },
    { key: 'archive', title: 'Lưu chiểu & Hoàn tất', shortCode: 'B6', accent: 'emerald' },
];

export const getStageForStatus = (status) => {
    const normalized = String(status || '').trim();
    for (const [stageKey, statusSet] of Object.entries(STAGE_STATUS_MAP)) {
        if (statusSet.has(normalized)) return stageKey;
    }
    return null;
};

const DEFENSE_ELIGIBLE_STATUSES = new Set([
    'BM03_PASSED',
    'BM04_REVIEW',
    'DEFENSE_READY',
    'DEFENSE_ELIGIBLE',
    'ELIGIBLE_BY_INSTITUTE',
    'AWAITING_SCORES',
    'AWAITING_FINAL_APPROVAL',
    'DEFENDED',
    'DEFENSE_PASSED',
    'DEFENSE_FAILED',
    'PENDING_INSTITUTE_SIGNATURE',
    'ARCHIVE_INCOMPLETE',
    'ARCHIVE_REJECTED',
    'SUBMITTED',
    'COMPLETED',
]);

const SCORED_STATUSES = new Set([
    'AWAITING_FINAL_APPROVAL',
    'DEFENDED',
    'DEFENSE_PASSED',
    'DEFENSE_FAILED',
    'PENDING_INSTITUTE_SIGNATURE',
    'ARCHIVE_INCOMPLETE',
    'ARCHIVE_REJECTED',
    'SUBMITTED',
    'COMPLETED',
]);

const TERMINATED_OR_DROPPED_STATUSES = new Set([
    'DROPPED',
    'WITHDRAWN',
    'REJECTED',
    'AUTO_TERMINATED',
    'TERMINATED_BM01',
    'TERMINATED_BM02',
    'TERMINATED_FAILED_PROGRESS',
    'TERMINATED_BM04',
]);

export const computePeriodPipelineStats = (registrations = []) => {
    const list = Array.isArray(registrations) ? registrations : [];
    const counts = {
        registration: 0,
        bm01: 0,
        bm02: 0,
        bm03: 0,
        bm04: 0,
        archive: 0,
    };

    let activeCount = 0;
    let defenseEligibleCount = 0;
    let scoredCount = 0;
    let completedCount = 0;
    let droppedCount = 0;

    for (const reg of list) {
        const status = reg?.status || reg?.workflowState || '';
        const stageKey = getStageForStatus(status);
        if (stageKey) {
            counts[stageKey] += 1;
        }

        if (TERMINATED_OR_DROPPED_STATUSES.has(status)) {
            droppedCount += 1;
        } else {
            activeCount += 1;
        }

        if (DEFENSE_ELIGIBLE_STATUSES.has(status)) {
            defenseEligibleCount += 1;
        }

        if (SCORED_STATUSES.has(status) || reg?.defenseResult?.finalScore != null) {
            scoredCount += 1;
        }

        if (status === 'COMPLETED') {
            completedCount += 1;
        }
    }

    const stages = PIPELINE_STAGE_META.map((meta) => ({
        ...meta,
        count: counts[meta.key] || 0,
    }));

    return {
        total: list.length,
        activeCount,
        defenseEligibleCount,
        scoredCount,
        completedCount,
        droppedCount,
        stages,
    };
};

