import { UNIFIED_ROADMAP_STAGES } from './academicRoadmap.js';

const PORTAL_FORM_LABELS = {
    BM01: 'Đề cương chi tiết',
    BM02: 'Đơn đăng ký đề tài',
    'BM02-A': 'Đơn điều chỉnh tên đề tài',
    BM02A: 'Đơn điều chỉnh tên đề tài',
    BM03: 'Phiếu theo dõi tiến độ',
    BM04: 'Phiếu nhận xét GVHD',
    BM05: 'Biên bản chấm bảo vệ',
};

export function formatPortalFormLabel(code) {
    const raw = typeof code === 'string' ? code.trim() : '';
    if (!raw) return '';
    return PORTAL_FORM_LABELS[raw.toUpperCase()] || raw;
}

const STAGE_FORM_CODES = {
    REGISTRATION: '',
    OUTLINE: 'Đề cương chi tiết',
    BM02_DECISION: 'Đơn đăng ký đề tài',
    PROGRESS: 'Phiếu theo dõi tiến độ',
    PRE_DEFENSE: 'Phiếu nhận xét GVHD',
    DEFENSE_ARCHIVE: 'Biên bản chấm bảo vệ',
};

export const DEFAULT_ROADMAP_STAGES = UNIFIED_ROADMAP_STAGES.map((stage, index) => ({
    id: stage.key || `STAGE_${index + 1}`,
    stepNumber: stage.step ?? index + 1,
    stepCode: stage.stepCode || String(index + 1).padStart(2, '0'),
    title: stage.title,
    shortTitle: stage.shortTitle || stage.title,
    timeframe: stage.duration || `CHẶNG ${String(index + 1).padStart(2, '0')}`,
    summary: stage.description || '',
    formCode: STAGE_FORM_CODES[stage.key] ?? '',
    deliverables: Array.isArray(stage.deliverables) ? [...stage.deliverables] : [],
    rules: Array.isArray(stage.rules) ? [...stage.rules] : [],
}));

export const DEFAULT_SECTIONS = {
    roadmap: {
        eyebrow: 'Lộ trình học thuật',
        title: 'Quy trình 6 chặng Đồ án Tốt nghiệp',
        description:
            'Theo dõi đầy đủ các mốc triển khai từ lúc đăng ký đề tài, duyệt đề cương, thực hiện tiến độ đến bảo vệ và lưu chiểu.',
    },
    lecturers: {
        eyebrow: 'Đội ngũ giảng viên',
        title: 'Tra cứu Giảng viên & Hướng nghiên cứu',
        description:
            'Tìm kiếm giảng viên hướng dẫn theo chuyên môn, lĩnh vực nghiên cứu và chỉ tiêu tiếp nhận sinh viên trong học kỳ.',
    },
    templates: {
        eyebrow: 'Tài nguyên & Hướng dẫn',
        title: 'Tài liệu & Hướng dẫn Đồ án',
        description:
            'Tải về mẫu Đề cương chi tiết, mẫu quyển báo cáo Word, slide thuyết trình và quy chế áp dụng chung. Các biểu mẫu trực tuyến (Đơn đăng ký đề tài, Đơn điều chỉnh tên đề tài, Phiếu theo dõi tiến độ, Phiếu nhận xét của GVHD, Biên bản chấm bảo vệ) được thực hiện trực tiếp trong hệ thống sau khi đăng nhập.',
    },
    announcements: {
        eyebrow: 'Thông báo học vụ',
        title: 'Bản tin & Quyết định mới nhất',
        description:
            'Cập nhật kịp thời kế hoạch triển khai, lịch hội đồng, quyết định giao đề tài và các thông báo quan trọng từ Viện.',
    },
    cta: {
        eyebrow: 'Sẵn sàng bắt đầu',
        title: 'Đăng nhập để theo dõi tiến độ Đồ án của bạn',
        description:
            'Truy cập không gian làm việc dành cho Sinh viên, Giảng viên hướng dẫn và Ban quản trị học vụ.',
        buttonLabel: 'Đăng nhập hệ thống',
    },
};

export const DEFAULT_CONFIGURATION = {
    siteTitle: 'Hệ thống Quản lý Đồ án',
    institutionName: 'Viện Công nghệ Số',
    logoUrl: '/assets/tdmu-logo.svg',
    heroImageUrl: '/assets/tdmu-campus-hero.png',
    heroSlogan: 'Cổng thông tin Đồ án Tốt nghiệp chính thức',
    heroTitle: 'Khởi đầu Đồ án Tốt nghiệp với Quy chuẩn Học thuật Số',
    heroDescription: 'Cổng thông tin chính thức dành cho sinh viên thực hiện Đồ án tốt nghiệp.',
    primaryCtaLabel: 'Đăng nhập hệ thống',
    primaryCtaHref: '/login',
    secondaryCtaLabel: 'Xem lộ trình 6 chặng',
    secondaryCtaHref: '#roadmap',
    email: 'viencongngheso@tdmu.edu.vn',
    phone: '(0274) 3822 518',
    address: 'Số 06 Trần Văn Ơn, Phường Phú Hòa, TP. Thủ Dầu Một, Tỉnh Bình Dương',
    mapQuery: 'Trường Đại học Thủ Dầu Một, 06 Trần Văn Ơn, Phú Hòa, Thủ Dầu Một, Bình Dương',
    mapEmbedUrl: '',
    facebookUrl: 'https://www.facebook.com/dhtdm2009',
    youtubeUrl: 'https://www.youtube.com',
    zaloUrl: 'https://zalo.me',
    copyrightText: '© 2026 Hệ thống Quản lý Đồ án',
    sections: DEFAULT_SECTIONS,
    roadmapStages: DEFAULT_ROADMAP_STAGES,
};

const pickNonEmptyString = (value, fallback) => {
    if (typeof value === 'string' && value.trim().length > 0) {
        return value.trim();
    }
    return fallback;
};

const pickOptionalString = (value, fallback = '') => {
    if (typeof value === 'string') {
        return value.trim();
    }
    return fallback;
};

const normalizeStringList = (value) => {
    if (Array.isArray(value)) {
        return value
            .map((item) => (typeof item === 'string' ? item.trim() : ''))
            .filter(Boolean);
    }
    if (typeof value === 'string') {
        return value
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);
    }
    return [];
};

const cloneDefaultStages = () =>
    DEFAULT_ROADMAP_STAGES.map((stage) => ({
        ...stage,
        deliverables: [...stage.deliverables],
        rules: [...stage.rules],
    }));

export function mergePortalConfiguration(rawConfig = {}) {
    const source = rawConfig && typeof rawConfig === 'object' ? rawConfig : {};
    const rawSections = source.sections && typeof source.sections === 'object' ? source.sections : {};

    const mergedSections = {};
    for (const [key, defaultSection] of Object.entries(DEFAULT_SECTIONS)) {
        const incoming = rawSections[key] && typeof rawSections[key] === 'object' ? rawSections[key] : {};
        mergedSections[key] = {
            eyebrow: pickNonEmptyString(incoming.eyebrow, defaultSection.eyebrow),
            title: pickNonEmptyString(incoming.title, defaultSection.title),
            description: pickNonEmptyString(incoming.description, defaultSection.description),
            ...(key === 'cta'
                ? { buttonLabel: pickNonEmptyString(incoming.buttonLabel, defaultSection.buttonLabel) }
                : {}),
        };
    }

    const rawStages = Array.isArray(source.roadmapStages) ? source.roadmapStages : [];
    const validStages = rawStages.filter(
        (stage) => stage && typeof stage === 'object' && typeof stage.title === 'string' && stage.title.trim().length > 0
    );

    const roadmapStages =
        validStages.length > 0
            ? validStages.map((stage, index) => {
                  const stepNumber = index + 1;
                  const title = stage.title.trim();
                  return {
                      id: pickNonEmptyString(stage.id, `STAGE_${stepNumber}`),
                      stepNumber,
                      stepCode: pickNonEmptyString(stage.stepCode, String(stepNumber).padStart(2, '0')),
                      title,
                      shortTitle: pickNonEmptyString(stage.shortTitle, title),
                      timeframe: pickOptionalString(stage.timeframe, `CHẶNG ${String(stepNumber).padStart(2, '0')}`),
                      summary: pickOptionalString(stage.summary, ''),
                      formCode: pickOptionalString(stage.formCode, ''),
                      deliverables: normalizeStringList(stage.deliverables),
                      rules: normalizeStringList(stage.rules),
                  };
              })
            : cloneDefaultStages();

    return {
        ...DEFAULT_CONFIGURATION,
        ...source,
        siteTitle: pickNonEmptyString(source.siteTitle, DEFAULT_CONFIGURATION.siteTitle),
        institutionName: pickNonEmptyString(source.institutionName, DEFAULT_CONFIGURATION.institutionName),
        logoUrl: pickNonEmptyString(source.logoUrl, DEFAULT_CONFIGURATION.logoUrl),
        heroImageUrl: pickNonEmptyString(source.heroImageUrl, DEFAULT_CONFIGURATION.heroImageUrl),
        heroSlogan: pickOptionalString(source.heroSlogan, DEFAULT_CONFIGURATION.heroSlogan),
        heroTitle: pickNonEmptyString(source.heroTitle, DEFAULT_CONFIGURATION.heroTitle),
        heroDescription: pickNonEmptyString(source.heroDescription, DEFAULT_CONFIGURATION.heroDescription),
        primaryCtaLabel: pickNonEmptyString(source.primaryCtaLabel, DEFAULT_CONFIGURATION.primaryCtaLabel),
        primaryCtaHref: pickNonEmptyString(source.primaryCtaHref, DEFAULT_CONFIGURATION.primaryCtaHref),
        secondaryCtaLabel: pickOptionalString(source.secondaryCtaLabel, DEFAULT_CONFIGURATION.secondaryCtaLabel),
        secondaryCtaHref: pickOptionalString(source.secondaryCtaHref, DEFAULT_CONFIGURATION.secondaryCtaHref),
        email: pickOptionalString(source.email, DEFAULT_CONFIGURATION.email),
        phone: pickOptionalString(source.phone, DEFAULT_CONFIGURATION.phone),
        address: pickOptionalString(source.address, DEFAULT_CONFIGURATION.address),
        mapQuery: pickOptionalString(source.mapQuery, DEFAULT_CONFIGURATION.mapQuery),
        mapEmbedUrl: pickOptionalString(source.mapEmbedUrl, DEFAULT_CONFIGURATION.mapEmbedUrl),
        facebookUrl: pickOptionalString(source.facebookUrl, DEFAULT_CONFIGURATION.facebookUrl),
        youtubeUrl: pickOptionalString(source.youtubeUrl, DEFAULT_CONFIGURATION.youtubeUrl),
        zaloUrl: pickOptionalString(source.zaloUrl, DEFAULT_CONFIGURATION.zaloUrl),
        copyrightText: pickNonEmptyString(source.copyrightText, DEFAULT_CONFIGURATION.copyrightText),
        sections: mergedSections,
        roadmapStages,
    };
}

export function getPublicPortalView(content = {}) {
    const links = Array.isArray(content.links) ? content.links : [];
    const linksByGroup = { QUICK_LINK: [], SOCIAL: [], LEGAL: [] };
    for (const link of links) {
        if (linksByGroup[link.group]) linksByGroup[link.group].push(link);
    }
    return {
        configuration: mergePortalConfiguration(content.configuration || {}),
        links,
        linksByGroup,
        templates: Array.isArray(content.templates) ? content.templates : [],
        announcements: Array.isArray(content.announcements) ? content.announcements : [],
    };
}
