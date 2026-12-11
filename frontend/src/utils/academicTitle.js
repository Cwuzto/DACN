const ACADEMIC_TITLE_FULL_LABELS = {
    THAC_SI: 'Thạc sĩ',
    TIEN_SI: 'Tiến sĩ',
    PHO_GIAO_SU: 'Phó Giáo sư',
    GIAO_SU: 'Giáo sư',
    CU_NHAN: 'Cử nhân',
    KY_SU: 'Kỹ sư',
};

const ACADEMIC_TITLE_SHORT_LABELS = {
    THAC_SI: 'ThS',
    TIEN_SI: 'TS',
    PHO_GIAO_SU: 'PGS',
    GIAO_SU: 'GS',
    CU_NHAN: 'CN',
    KY_SU: 'KS',
};

const EXISTING_TITLE_PREFIX_REGEX = /^(PGS\.?\s*TS\.?|GS\.?\s*TS\.?|PGS\.?|GS\.?|TS\.?|ThS\.?|NCS\.?|KS\.?|CN\.?)\s+/i;

export function formatAcademicTitle(title, fallback = '') {
    if (!title) return fallback;
    const key = String(title).trim().toUpperCase();
    return ACADEMIC_TITLE_FULL_LABELS[key] || String(title).trim() || fallback;
}

export function formatAcademicTitleShort(title, fallback = '') {
    if (!title) return fallback;
    const key = String(title).trim().toUpperCase();
    return ACADEMIC_TITLE_SHORT_LABELS[key] || String(title).trim() || fallback;
}

export function formatMentorDisplayName(mentor, fallback = 'Chưa phân công') {
    if (!mentor) return fallback;
    const fullName = String(mentor.fullName || mentor.name || '').trim();
    if (!fullName) return fallback;
    if (EXISTING_TITLE_PREFIX_REGEX.test(fullName)) {
        return fullName;
    }
    const shortTitle = formatAcademicTitleShort(mentor.academicTitle);
    if (!shortTitle) return fullName;
    const cleanTitle = shortTitle.replace(/\.+$/, '');
    return `${cleanTitle}. ${fullName}`;
}

