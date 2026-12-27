import dayjs from 'dayjs';
import {
    CalendarOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    CloseCircleOutlined,
    FileTextOutlined,
    SoundOutlined,
    TrophyOutlined,
    UserAddOutlined,
} from '@ant-design/icons';

export const NOTIFICATION_TYPE_META = {
    SYSTEM: {
        key: 'SYSTEM',
        label: 'Hệ thống',
        icon: <SoundOutlined />,
        gradient: 'from-[#0F766E] to-[#0D9488]',
        pillClass: 'bg-teal-50 text-teal-700 border-teal-200/80',
        activeChipClass: 'bg-teal-600 text-white border-teal-600 shadow-sm',
        borderAccent: 'border-l-[#0D9488]',
        bgTint: 'bg-teal-50/40',
        dotColor: '#0D9488',
        hexColor: '#0F766E',
        tagColor: 'cyan',
    },
    TASK_REMINDER: {
        key: 'TASK_REMINDER',
        label: 'Nhắc việc',
        icon: <ClockCircleOutlined />,
        gradient: 'from-[#D97706] to-[#F59E0B]',
        pillClass: 'bg-amber-50 text-amber-700 border-amber-200/80',
        activeChipClass: 'bg-amber-600 text-white border-amber-600 shadow-sm',
        borderAccent: 'border-l-[#D97706]',
        bgTint: 'bg-amber-50/45',
        dotColor: '#D97706',
        hexColor: '#D97706',
        tagColor: 'gold',
    },
    APPROVAL: {
        key: 'APPROVAL',
        label: 'Phê duyệt',
        icon: <CheckCircleOutlined />,
        gradient: 'from-[#059669] to-[#10B981]',
        pillClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
        activeChipClass: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
        borderAccent: 'border-l-[#059669]',
        bgTint: 'bg-emerald-50/40',
        dotColor: '#059669',
        hexColor: '#059669',
        tagColor: 'green',
    },
    REGISTRATION: {
        key: 'REGISTRATION',
        label: 'Đăng ký & Đợt',
        icon: <UserAddOutlined />,
        gradient: 'from-[#0284C7] to-[#0EA5E9]',
        pillClass: 'bg-sky-50 text-sky-700 border-sky-200/80',
        activeChipClass: 'bg-sky-600 text-white border-sky-600 shadow-sm',
        borderAccent: 'border-l-[#0284C7]',
        bgTint: 'bg-sky-50/45',
        dotColor: '#0284C7',
        hexColor: '#0284C7',
        tagColor: 'blue',
    },
    SUBMISSION: {
        key: 'SUBMISSION',
        label: 'Nộp hồ sơ',
        icon: <FileTextOutlined />,
        gradient: 'from-[#4F46E5] to-[#6366F1]',
        pillClass: 'bg-indigo-50 text-indigo-700 border-indigo-200/80',
        activeChipClass: 'bg-indigo-600 text-white border-indigo-600 shadow-sm',
        borderAccent: 'border-l-[#4F46E5]',
        bgTint: 'bg-indigo-50/40',
        dotColor: '#4F46E5',
        hexColor: '#4F46E5',
        tagColor: 'geekblue',
    },
    DEFENSE: {
        key: 'DEFENSE',
        label: 'Bảo vệ',
        icon: <TrophyOutlined />,
        gradient: 'from-[#7C3AED] to-[#8B5CF6]',
        pillClass: 'bg-violet-50 text-violet-700 border-violet-200/80',
        activeChipClass: 'bg-violet-600 text-white border-violet-600 shadow-sm',
        borderAccent: 'border-l-[#7C3AED]',
        bgTint: 'bg-violet-50/40',
        dotColor: '#7C3AED',
        hexColor: '#7C3AED',
        tagColor: 'purple',
    },
    DEFENSE_SCHEDULE_PUBLISHED: {
        key: 'DEFENSE_SCHEDULE_PUBLISHED',
        label: 'Lịch bảo vệ',
        icon: <CalendarOutlined />,
        gradient: 'from-[#7C3AED] to-[#6D28D9]',
        pillClass: 'bg-violet-50 text-violet-700 border-violet-200/80',
        activeChipClass: 'bg-violet-600 text-white border-violet-600 shadow-sm',
        borderAccent: 'border-l-[#7C3AED]',
        bgTint: 'bg-violet-50/45',
        dotColor: '#7C3AED',
        hexColor: '#7C3AED',
        tagColor: 'purple',
    },
    DEFENSE_SCHEDULE_ADJUSTED: {
        key: 'DEFENSE_SCHEDULE_ADJUSTED',
        label: 'Điều chỉnh lịch',
        icon: <CalendarOutlined />,
        gradient: 'from-[#E11D48] to-[#9333EA]',
        pillClass: 'bg-rose-50 text-rose-700 border-rose-200/80',
        activeChipClass: 'bg-rose-600 text-white border-rose-600 shadow-sm',
        borderAccent: 'border-l-[#E11D48]',
        bgTint: 'bg-rose-50/45',
        dotColor: '#E11D48',
        hexColor: '#E11D48',
        tagColor: 'magenta',
    },
};

export const NOTIFICATION_FILTER_GROUPS = [
    {
        key: 'ALL',
        label: 'Tất cả',
        types: null,
        pillClass: 'bg-slate-50 text-slate-700 border-slate-200',
        activeChipClass: 'bg-[#0F766E] text-white border-[#0F766E] shadow-sm',
        dotColor: '#0F766E',
    },
    {
        key: 'SYSTEM',
        label: 'Hệ thống',
        types: ['SYSTEM'],
        pillClass: NOTIFICATION_TYPE_META.SYSTEM.pillClass,
        activeChipClass: NOTIFICATION_TYPE_META.SYSTEM.activeChipClass,
        dotColor: NOTIFICATION_TYPE_META.SYSTEM.dotColor,
    },
    {
        key: 'TASK_REMINDER',
        label: 'Nhắc việc',
        types: ['TASK_REMINDER'],
        pillClass: NOTIFICATION_TYPE_META.TASK_REMINDER.pillClass,
        activeChipClass: NOTIFICATION_TYPE_META.TASK_REMINDER.activeChipClass,
        dotColor: NOTIFICATION_TYPE_META.TASK_REMINDER.dotColor,
    },
    {
        key: 'APPROVAL',
        label: 'Phê duyệt',
        types: ['APPROVAL'],
        pillClass: NOTIFICATION_TYPE_META.APPROVAL.pillClass,
        activeChipClass: NOTIFICATION_TYPE_META.APPROVAL.activeChipClass,
        dotColor: NOTIFICATION_TYPE_META.APPROVAL.dotColor,
    },
    {
        key: 'REGISTRATION',
        label: 'Đăng ký & Đợt',
        types: ['REGISTRATION'],
        pillClass: NOTIFICATION_TYPE_META.REGISTRATION.pillClass,
        activeChipClass: NOTIFICATION_TYPE_META.REGISTRATION.activeChipClass,
        dotColor: NOTIFICATION_TYPE_META.REGISTRATION.dotColor,
    },
    {
        key: 'SUBMISSION',
        label: 'Nộp hồ sơ',
        types: ['SUBMISSION'],
        pillClass: NOTIFICATION_TYPE_META.SUBMISSION.pillClass,
        activeChipClass: NOTIFICATION_TYPE_META.SUBMISSION.activeChipClass,
        dotColor: NOTIFICATION_TYPE_META.SUBMISSION.dotColor,
    },
    {
        key: 'DEFENSE',
        label: 'Bảo vệ',
        types: ['DEFENSE', 'DEFENSE_SCHEDULE_PUBLISHED', 'DEFENSE_SCHEDULE_ADJUSTED'],
        pillClass: NOTIFICATION_TYPE_META.DEFENSE.pillClass,
        activeChipClass: NOTIFICATION_TYPE_META.DEFENSE.activeChipClass,
        dotColor: NOTIFICATION_TYPE_META.DEFENSE.dotColor,
    },
];

const REJECTED_APPROVAL_META = {
    key: 'APPROVAL_REJECTED',
    label: 'Từ chối',
    icon: <CloseCircleOutlined />,
    gradient: 'from-[#E11D48] to-[#DC2626]',
    pillClass: 'bg-rose-50 text-rose-700 border-rose-200/80',
    activeChipClass: 'bg-rose-600 text-white border-rose-600 shadow-sm',
    borderAccent: 'border-l-[#E11D48]',
    bgTint: 'bg-rose-50/45',
    dotColor: '#E11D48',
    hexColor: '#E11D48',
    tagColor: 'error',
};

const REVISION_APPROVAL_META = {
    key: 'APPROVAL_REVISION',
    label: 'Cần chỉnh sửa',
    icon: <ClockCircleOutlined />,
    gradient: 'from-[#D97706] to-[#EA580C]',
    pillClass: 'bg-amber-50 text-amber-800 border-amber-200/80',
    activeChipClass: 'bg-amber-600 text-white border-amber-600 shadow-sm',
    borderAccent: 'border-l-[#D97706]',
    bgTint: 'bg-amber-50/45',
    dotColor: '#D97706',
    hexColor: '#D97706',
    tagColor: 'warning',
};

export const getNotificationTypeMeta = (type, notification = null) => {
    if (type === 'APPROVAL' && notification) {
        const text = `${notification.title || ''} ${notification.content || ''}`.toLowerCase();
        if (text.includes('từ chối') || text.includes('không đạt') || text.includes('bị hủy')) {
            return REJECTED_APPROVAL_META;
        }
        if (text.includes('trả sửa') || text.includes('cần chỉnh sửa') || text.includes('yêu cầu sửa')) {
            return REVISION_APPROVAL_META;
        }
    }
    return NOTIFICATION_TYPE_META[type] || NOTIFICATION_TYPE_META.SYSTEM;
};

export const formatRelativeTime = (dateStr) => {
    if (!dateStr) return '';
    const target = dayjs(dateStr);
    if (!target.isValid()) return '';

    const now = dayjs();
    const diffSeconds = now.diff(target, 'second');

    if (diffSeconds < 60) {
        return 'Vừa xong';
    }

    const diffMinutes = now.diff(target, 'minute');
    if (diffMinutes < 60) {
        return `${diffMinutes} phút trước`;
    }

    const diffHours = now.diff(target, 'hour');
    if (diffHours < 24 && target.isSame(now, 'day')) {
        return `${diffHours} giờ trước`;
    }

    const yesterday = now.subtract(1, 'day');
    if (target.isSame(yesterday, 'day')) {
        return `Hôm qua, ${target.format('HH:mm')}`;
    }

    return target.format('DD/MM/YYYY HH:mm');
};

export const groupNotificationsByDate = (list = []) => {
    const now = dayjs();
    const startOfToday = now.startOf('day');
    const startOfWeek = now.subtract(7, 'day').startOf('day');

    const buckets = {
        today: [],
        week: [],
        earlier: [],
    };

    (Array.isArray(list) ? list : []).forEach((item) => {
        const created = dayjs(item?.createdAt);
        if (!created.isValid()) {
            buckets.earlier.push(item);
            return;
        }
        if (created.isAfter(startOfToday) || created.isSame(startOfToday)) {
            buckets.today.push(item);
        } else if (created.isAfter(startOfWeek) || created.isSame(startOfWeek)) {
            buckets.week.push(item);
        } else {
            buckets.earlier.push(item);
        }
    });

    return [
        { key: 'today', label: 'Hôm nay', items: buckets.today },
        { key: 'week', label: 'Tuần này', items: buckets.week },
        { key: 'earlier', label: 'Trước đó', items: buckets.earlier },
    ].filter((group) => group.items.length > 0);
};

export const extractStudentTopicModalIntent = (notification, userRole) => {
    if (userRole !== 'STUDENT') return null;
    const rawRef = typeof notification?.referenceUrl === 'string' ? notification.referenceUrl.trim() : '';
    const text = `${notification?.title || ''} ${notification?.content || ''}`.toLowerCase();

    if (rawRef.startsWith('/student/topics')) {
        const match = rawRef.match(/[?&]topicId=(\d+)/);
        if (match) {
            return { openModal: true, topicId: Number(match[1]), openLatestRejected: false };
        }
        if (text.includes('đề tài') && text.includes('từ chối')) {
            return { openModal: true, topicId: null, openLatestRejected: true };
        }
    }

    if (!rawRef && text.includes('đề tài') && text.includes('từ chối')) {
        return { openModal: true, topicId: null, openLatestRejected: true };
    }

    return null;
};

const readGroupCodes = (user) => (user?.permissionGroups || [])
    .map((group) => (typeof group === 'string' ? group : group?.code))
    .filter(Boolean);

const normalizeSubmissionReferenceUrl = (rawRef) => {
    if (
        rawRef === '/student/defense/dossier' ||
        rawRef.startsWith('/student/defense/dossier?') ||
        rawRef.startsWith('/student/defense/dossier/')
    ) {
        return '/student/submissions?work=SUBMIT_ARCHIVE';
    }
    if (rawRef === '/student/submissions/') {
        return '/student/submissions';
    }
    if (rawRef.startsWith('/student/submissions?')) {
        return rawRef.replace(/([?&]work=)BM02_A\b/g, '$1BM02A');
    }
    return rawRef;
};

export const resolveNotificationTarget = (notification, userOrRole, maybeUser = null) => {
    const userObj = typeof userOrRole === 'object' && userOrRole !== null ? userOrRole : maybeUser;
    const userRole = typeof userOrRole === 'string' ? userOrRole : userObj?.role;
    const rawRef = typeof notification?.referenceUrl === 'string' ? notification.referenceUrl.trim() : '';
    const text = `${notification?.title || ''} ${notification?.content || ''}`.toLowerCase();
    if (rawRef.startsWith('/')) {
        const normalizedRef = normalizeSubmissionReferenceUrl(rawRef);
        if (userRole === 'STUDENT' && normalizedRef === '/student') {
            return '/student/dashboard';
        }
        if (userRole === 'STUDENT' && normalizedRef === '/student/topics' && text.includes('đề tài') && text.includes('từ chối')) {
            return '/student/topics?tab=my-proposals&openLatestRejected=1';
        }
        if (
            userRole === 'LECTURER' &&
            (normalizedRef === '/lecturer/approvals' || normalizedRef === '/lecturer/topics') &&
            text.includes('đề xuất đề tài')
        ) {
            return '/lecturer/topics?tab=pending';
        }
        return normalizedRef;
    }

    const type = notification?.type;

    if (userRole === 'STUDENT') {
        if (text.includes('quyết định giao đề tài') || text.includes('ban hành quyết định') || text.includes('quyết định số')) {
            return '/student/dashboard';
        }
        if (text.includes('điều chỉnh tên') || text.includes('đổi tên') || text.includes('phụ lục điều chỉnh') || text.includes('bm02a') || text.includes('bm02-a')) {
            return '/student/submissions?work=BM02A';
        }
        if (text.includes('đề xuất đề tài')) return '/student/topics';
        if (text.includes('lưu chiểu') || text.includes('hồ sơ lưu chiểu')) {
            return '/student/submissions?work=SUBMIT_ARCHIVE';
        }
        if (text.includes('bm04') || text.includes('phiếu nhận xét')) {
            return '/student/submissions?work=BM04';
        }
        if (text.includes('bm03') || text.includes('checkpoint') || text.includes('tiến độ')) {
            if (text.includes('khiếu nại') || text.includes('giải trình')) {
                return '/student/submissions?work=BM03_APPEAL';
            }
            if (text.includes('xác nhận') || text.includes('ký') || text.includes('48')) {
                return '/student/submissions?work=BM03_ACK';
            }
            return '/student/submissions?work=BM03';
        }
        if (text.includes('bm02') || text.includes('đơn đăng ký chính thức')) {
            return '/student/submissions?work=BM02';
        }
        if (text.includes('bm01') || text.includes('đề cương')) {
            if (text.includes('nộp lại') || text.includes('chỉnh sửa') || text.includes('sửa')) {
                return '/student/submissions?work=BM01_RESUBMIT';
            }
            return '/student/submissions?work=BM01';
        }
        if (text.includes('trước bảo vệ') || text.includes('sơ bộ')) {
            return '/student/submissions?work=PRE_DEFENSE';
        }
        if (text.includes('điểm') || text.includes('bảo vệ')) return '/student/grades';
        switch (type) {
            case 'REGISTRATION':
            case 'APPROVAL':
                return '/student/topics';
            case 'TASK_REMINDER':
            case 'SUBMISSION':
                return '/student/submissions?work=BM01';
            case 'DEFENSE':
            case 'DEFENSE_SCHEDULE_PUBLISHED':
            case 'DEFENSE_SCHEDULE_ADJUSTED':
                return '/student/grades';
            default:
                return '/student/dashboard';
        }
    }

    if (userRole === 'LECTURER') {
        const groupCodes = readGroupCodes(userObj);
        const isInstituteOfficer = groupCodes.includes('GIAM_DOC_CHUONG_TRINH') || groupCodes.includes('THU_KY');
        if (
            isInstituteOfficer &&
            (
                text.includes('viện') ||
                (text.includes('thẩm định') && !text.includes('đề cương') && !text.includes('bm01')) ||
                text.includes('phụ lục') ||
                text.includes('dừng đề tài') ||
                text.includes('lưu chiểu') ||
                text.includes('giấy xác nhận') ||
                text.includes('kết quả bảo vệ')
            )
        ) {
            return '/lecturer/institute';
        }
        if (text.includes('đổi tên') || text.includes('bm02-a') || text.includes('bm02a')) {
            return '/lecturer/title-adjustments';
        }
        if (text.includes('đề xuất đề tài')) return '/lecturer/topics?tab=pending';
        if (text.includes('đề cương') || text.includes('bm01')) return '/lecturer/outline-evaluations';
        if (text.includes('tiến độ') || text.includes('bm03') || text.includes('bm04')) return '/lecturer/progress';
        switch (type) {
            case 'REGISTRATION':
            case 'APPROVAL':
                return '/lecturer/approvals';
            case 'TASK_REMINDER':
            case 'SUBMISSION':
                return '/lecturer/progress';
            case 'DEFENSE':
            case 'DEFENSE_SCHEDULE_PUBLISHED':
            case 'DEFENSE_SCHEDULE_ADJUSTED':
                return '/lecturer/grading';
            default:
                return '/lecturer/dashboard';
        }
    }

    // ADMIN
    const notificationSemesterId = notification?.semesterId || notification?.metadata?.semesterId;
    const coordinationTarget = notificationSemesterId
        ? `/admin/project-periods/${notificationSemesterId}?tab=coordination`
        : '/admin/project-periods';
    if (text.includes('hội đồng')) return '/admin/defense-councils';
    if (text.includes('đợt') || text.includes('điều phối')) return coordinationTarget;
    switch (type) {
        case 'REGISTRATION':
            return coordinationTarget;
        case 'APPROVAL':
            return text.includes('đề tài') ? '/admin/topics' : '/admin/oversight';
        case 'TASK_REMINDER':
        case 'SUBMISSION':
            return '/admin/oversight';
        case 'DEFENSE':
        case 'DEFENSE_SCHEDULE_PUBLISHED':
        case 'DEFENSE_SCHEDULE_ADJUSTED':
            return '/admin/defense-councils';
        default:
            return '/admin/dashboard';
    }
};
