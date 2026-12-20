import dayjs from 'dayjs';

/**
 * Nguồn chuẩn duy nhất (Single Source of Truth) cho lộ trình 6 chặng đồ án tốt nghiệp
 * dùng thống nhất trên Portal công khai, Chi tiết Đợt đồ án, Tổng quan SV, GVHD và Admin.
 */
export const UNIFIED_ROADMAP_STAGES = [
    {
        step: 1,
        stepCode: '01',
        key: 'REGISTRATION',
        title: '1. Đăng ký đề tài',
        shortTitle: 'Đăng ký đề tài',
        duration: 'CHẶNG 01',
        tag: 'Khởi đầu',
        tagType: 'teal',
        accent: 'sky',
        iconName: 'file-text',
        description: 'Viện công bố danh sách sinh viên và giảng viên hướng dẫn. Sinh viên tìm chọn hoặc đề xuất đề tài và chờ GVHD phê duyệt.',
        deliverables: [
            'Đăng ký đề tài trực tuyến (1 SV / 1 đề tài)',
            'GVHD phê duyệt nguyện vọng hoặc đề tài đề xuất',
            'Xác nhận phân công GVHD (tối đa 10 SV/GVHD)',
        ],
        rules: [
            'Mỗi sinh viên chỉ đăng ký 1 đề tài duy nhất trong học kỳ',
            'Cổng đăng ký tự động khóa sau hạn đăng ký của đợt',
        ],
        styleVars: {
            '--step-tint': '#F0F9FF',
            '--step-border': '#BAE6FD',
            '--step-accent': '#0284C7',
            '--step-accent-soft': 'rgba(2, 132, 199, 0.14)',
        },
    },
    {
        step: 2,
        stepCode: '02',
        key: 'OUTLINE',
        title: '2. Báo cáo đề cương',
        shortTitle: 'Báo cáo đề cương',
        duration: 'CHẶNG 02',
        tag: 'Xét duyệt',
        tagType: 'blue',
        accent: 'blue',
        iconName: 'solution',
        description: 'Sinh viên hoàn thiện và nộp đề cương chi tiết đúng hạn; Hội đồng xét duyệt đề cương họp đánh giá và quyết định kết quả.',
        deliverables: [
            'Nộp đề cương nghiên cứu chi tiết trước hạn của đợt',
            'Báo cáo trước Hội đồng xét duyệt đề cương',
            'Chỉnh sửa và hoàn thiện theo góp ý hội đồng (nếu có)',
        ],
        rules: [
            'Chỉ sinh viên đã nộp đề cương mới đủ điều kiện xếp Hội đồng đề cương',
            'Đề cương phải đạt kết quả Đạt mới được chuyển sang chặng giao đề tài',
        ],
        styleVars: {
            '--step-tint': '#EFF6FF',
            '--step-border': '#BFDBFE',
            '--step-accent': '#2563EB',
            '--step-accent-soft': 'rgba(37, 99, 235, 0.14)',
        },
    },
    {
        step: 3,
        stepCode: '03',
        key: 'BM02_DECISION',
        title: '3. Giao đề tài & Quyết định',
        shortTitle: 'Giao đề tài & QĐ',
        duration: 'CHẶNG 03',
        tag: 'Pháp lý',
        tagType: 'purple',
        accent: 'violet',
        iconName: 'audit',
        description: 'Sinh viên và GVHD thống nhất tên đề tài chính thức, nộp đơn đăng ký chính thức để Viện thẩm định và ban hành Quyết định giao đề tài.',
        deliverables: [
            'Hoàn thiện Đơn đăng ký đề tài ĐATN',
            'Ban hành Quyết định giao đề tài của Viện',
            'Cửa sổ 7 ngày điều chỉnh tên đề tài sau Quyết định (nếu cần)',
        ],
        rules: [
            'Bắt buộc đạt kết quả xét duyệt đề cương trước khi nộp đơn chính thức',
            'Tên đề tài chính thức được lưu vết đầy đủ trên Quyết định của Viện',
        ],
        styleVars: {
            '--step-tint': '#F5F3FF',
            '--step-border': '#DDD6FE',
            '--step-accent': '#7C3AED',
            '--step-accent-soft': 'rgba(124, 58, 237, 0.14)',
        },
    },
    {
        step: 4,
        stepCode: '04',
        key: 'PROGRESS',
        title: '4. Thực hiện & Tiến độ',
        shortTitle: 'Thực hiện & Tiến độ',
        duration: 'CHẶNG 04',
        tag: 'Giám sát',
        tagType: 'teal',
        accent: 'teal',
        iconName: 'schedule',
        description: 'Sinh viên triển khai đồ án theo kế hoạch, ghi nhận nhật ký gặp mặt định kỳ và hoàn thành các mốc đánh giá tiến độ bắt buộc.',
        deliverables: [
            'Nhật ký trao đổi & hướng dẫn định kỳ với GVHD',
            'Đánh giá tiến độ giữa kỳ (Checkpoint 1)',
            'Đánh giá tiến độ cuối kỳ & xác nhận (Checkpoint 2)',
        ],
        rules: [
            'Phải đạt đầy đủ các mốc kiểm tra tiến độ bắt buộc',
            'Không đạt tiến độ sẽ bị xem xét dừng thực hiện đề tài',
        ],
        styleVars: {
            '--step-tint': '#F0FDFA',
            '--step-border': '#99F6E4',
            '--step-accent': '#0D9488',
            '--step-accent-soft': 'rgba(13, 148, 136, 0.14)',
        },
    },
    {
        step: 5,
        stepCode: '05',
        key: 'PRE_DEFENSE',
        title: '5. Đánh giá trước bảo vệ',
        shortTitle: 'Đánh giá trước BV',
        duration: 'CHẶNG 05',
        tag: 'Tiền bảo vệ',
        tagType: 'amber',
        accent: 'amber',
        iconName: 'file-protect',
        description: 'GVHD lập phiếu nhận xét theo 4 tiêu chí bắt buộc và xác nhận sinh viên đủ điều kiện bảo vệ trước Hội đồng.',
        deliverables: [
            'Nộp bản dự thảo báo cáo hoàn chỉnh cho GVHD',
            'Phiếu nhận xét đánh giá của GVHD (4 tiêu chí)',
            'Chốt danh sách sinh viên đủ điều kiện ra bảo vệ',
        ],
        rules: [
            'Phiếu nhận xét của GVHD được khóa bất biến sau khi ký xác nhận',
            'Chỉ sinh viên được GVHD đồng ý mới đủ điều kiện xếp Hội đồng bảo vệ',
        ],
        styleVars: {
            '--step-tint': '#FFFBEB',
            '--step-border': '#FDE68A',
            '--step-accent': '#D97706',
            '--step-accent-soft': 'rgba(217, 119, 6, 0.14)',
        },
    },
    {
        step: 6,
        stepCode: '06',
        key: 'DEFENSE_ARCHIVE',
        title: '6. Bảo vệ & Lưu chiểu',
        shortTitle: 'Bảo vệ & Lưu chiểu',
        duration: 'CHẶNG 06',
        tag: 'Hoàn tất',
        tagType: 'emerald',
        accent: 'emerald',
        iconName: 'trophy',
        description: 'Sinh viên bảo vệ trước Hội đồng chấm khóa luận, nhận điểm công bố chính thức và hoàn tất hồ sơ lưu chiểu 3 tầng.',
        deliverables: [
            'Bảo vệ trực tiếp trước Hội đồng 3 thành viên (không trùng GVHD)',
            'Công bố điểm tổng kết chính thức',
            'Nộp đủ 4/4 hồ sơ lưu chiểu & nhận Giấy xác nhận hoàn tất',
        ],
        rules: [
            'Điểm bảo vệ là trung bình cộng chấm độc lập của 3 thành viên Hội đồng',
            'Hoàn tất lưu chiểu (GVHD -> Thư ký -> Giám đốc chương trình) mới đạt trạng thái Hoàn tất',
        ],
        styleVars: {
            '--step-tint': '#ECFDF5',
            '--step-border': '#A7F3D0',
            '--step-accent': '#059669',
            '--step-accent-soft': 'rgba(5, 150, 105, 0.14)',
        },
    },
];

export const STAGE_STATUS_BUCKETS = {
    REGISTRATION: ['PENDING', 'APPROVED', 'REGISTERED'],
    OUTLINE: ['BM01_SUBMITTED', 'BM01_NEEDS_REVISION', 'BM01_RESUBMITTED', 'BM01_APPROVED', 'BM01_PASSED'],
    BM02_DECISION: [
        'BM02_OPEN', 'BM02_SUBMITTED', 'BM02_NEEDS_REVISION', 'BM02_REVISION_REQUIRED',
        'BM02_RESUBMITTED', 'BM02_APPROVED', 'BM02_EXCEPTION_REVIEW',
    ],
    PROGRESS: [
        'DECISION_ISSUED', 'IN_PROGRESS', 'IN_PROGRESS_BM03', 'BM03_SIGNATURE_PENDING',
        'CHECKPOINT_SIGNATURE_APPEAL_OPEN', 'CHECKPOINT_SIGNATURE_APPEAL_SUBMITTED',
        'CHECKPOINT_SIGNATURE_APPEAL_REVIEW', 'SIGNATURE_APPEAL_RESOLVED', 'BM03_PASSED',
    ],
    PRE_DEFENSE: ['BM04_REVIEW', 'DEFENSE_READY', 'DEFENSE_ELIGIBLE', 'ELIGIBLE_BY_INSTITUTE'],
    DEFENSE_ARCHIVE: [
        'AWAITING_SCORES', 'AWAITING_FINAL_APPROVAL', 'DEFENDED', 'DEFENSE_PASSED',
        'PENDING_INSTITUTE_SIGNATURE', 'ARCHIVE_INCOMPLETE', 'ARCHIVE_REJECTED', 'COMPLETED',
    ],
};

const isPastDate = (value, nowMs) => {
    if (!value) return false;
    const ms = new Date(value).getTime();
    return !Number.isNaN(ms) && nowMs >= ms;
};

/**
 * Map trạng thái của một TopicRegistration sang số chặng (1..6, hoặc 7 nếu COMPLETED).
 */
export function resolveRegistrationStep(status, semester = null, now = new Date()) {
    const st = String(status || '').toUpperCase();
    if (st === 'COMPLETED') return 7;
    if (STAGE_STATUS_BUCKETS.DEFENSE_ARCHIVE.includes(st)) return 6;
    if (STAGE_STATUS_BUCKETS.PRE_DEFENSE.includes(st)) return 5;
    if (STAGE_STATUS_BUCKETS.PROGRESS.includes(st)) return 4;
    if (STAGE_STATUS_BUCKETS.BM02_DECISION.includes(st)) return 3;
    if (STAGE_STATUS_BUCKETS.OUTLINE.includes(st)) return 2;

    if (st === 'APPROVED' || st === 'REGISTERED') {
        const nowMs = now.getTime();
        const inOutlineWindow =
            isPastDate(semester?.registrationDeadline, nowMs) ||
            isPastDate(semester?.outlineSubmissionOpenAt, nowMs) ||
            (semester && semester.registrationOpen === false && semester.status !== 'UPCOMING' && semester.status !== 'DRAFT');
        if (inOutlineWindow) return 2;
    }

    return 1;
}

/**
 * Xác định chặng đang hoạt động (1..6, hoặc 7 nếu toàn bộ đợt đã hoàn tất) cho một học kỳ/đợt đồ án.
 * Đồng bộ hoàn toàn với thuật toán của Backend (adminDashboardActionsService.js).
 */
export function resolveSemesterActiveStep(semester, countsByKey = {}, now = new Date()) {
    const nowMs = now.getTime();
    if (semester?.status === 'COMPLETED' || isPastDate(semester?.endDate, nowMs)) {
        return 7;
    }

    const c2 = countsByKey.OUTLINE || 0;
    const c3 = countsByKey.BM02_DECISION || 0;
    const c4 = countsByKey.PROGRESS || 0;
    const c5 = countsByKey.PRE_DEFENSE || 0;
    const c6 = countsByKey.DEFENSE_ARCHIVE || 0;

    if (semester?.status === 'DEFENSE' || isPastDate(semester?.defenseDate, nowMs) || c6 > 0) return 6;
    if (isPastDate(semester?.bm03FinalizationOpenAt, nowMs) || c5 > 0) return 5;
    if (isPastDate(semester?.bm03MidtermEvaluationOpenAt, nowMs) || isPastDate(semester?.midtermReportDate, nowMs) || c4 > 0) return 4;
    if (c3 > 0) return 3;
    if (
        isPastDate(semester?.registrationDeadline, nowMs) ||
        isPastDate(semester?.outlineSubmissionOpenAt, nowMs) ||
        (semester && semester.registrationOpen === false && semester.status !== 'UPCOMING' && semester.status !== 'DRAFT') ||
        c2 > 0
    ) {
        return 2;
    }
    return 1;
}

export function formatRoadmapDate(dateVal, prefix = '', includeTime = false) {
    if (!dateVal) return '';
    const d = dayjs(dateVal);
    if (!d.isValid()) return '';
    const formatted = d.format(includeTime ? 'DD/MM/YYYY HH:mm' : 'DD/MM/YYYY');
    return prefix ? `${prefix} ${formatted}` : formatted;
}

export function getStageDateText(stageKey, semester) {
    if (!semester) return '';
    switch (stageKey) {
        case 'REGISTRATION':
            return formatRoadmapDate(semester.registrationDeadline, 'Hạn ĐK', true)
                || formatRoadmapDate(semester.startDate, 'Bắt đầu');
        case 'OUTLINE':
            return formatRoadmapDate(semester.outlineSubmissionDeadline, 'Hạn nộp')
                || formatRoadmapDate(semester.outlineSubmissionOpenAt, 'Mở nộp');
        case 'BM02_DECISION':
            return formatRoadmapDate(semester.outlineSubmissionDeadline, 'Sau');
        case 'PROGRESS':
            return formatRoadmapDate(semester.bm03MidtermEvaluationOpenAt || semester.midtermReportDate, 'Giữa kỳ');
        case 'PRE_DEFENSE':
            return formatRoadmapDate(semester.bm03FinalizationOpenAt, 'Mở từ');
        case 'DEFENSE_ARCHIVE':
            return formatRoadmapDate(semester.defenseDate, 'Bảo vệ')
                || formatRoadmapDate(semester.endDate, 'Kết thúc');
        default:
            return '';
    }
}

export function countRegistrationsByStage(registrations = []) {
    const counts = {
        REGISTRATION: 0,
        OUTLINE: 0,
        BM02_DECISION: 0,
        PROGRESS: 0,
        PRE_DEFENSE: 0,
        DEFENSE_ARCHIVE: 0,
    };
    const activeRegs = (Array.isArray(registrations) ? registrations : []).filter(
        (r) => r && !['REJECTED', 'DROPPED', 'WITHDRAWN', 'CANCELLED'].includes(String(r.status || '').toUpperCase())
    );

    for (const reg of activeRegs) {
        const st = String(reg.status || '').toUpperCase();
        for (const [key, statuses] of Object.entries(STAGE_STATUS_BUCKETS)) {
            if (statuses.includes(st)) {
                counts[key] += 1;
                break;
            }
        }
    }
    return counts;
}

export function computeRoadmapProgressPercent(milestones = []) {
    if (!Array.isArray(milestones) || milestones.length === 0) return 0;
    const completed = milestones.filter((m) => m.state === 'completed').length;
    const active = milestones.filter((m) => m.state === 'active').length;
    return Math.min(100, Math.round(((completed + active * 0.5) / milestones.length) * 100));
}

