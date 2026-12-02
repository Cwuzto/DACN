const crypto = require('crypto');

const DEFAULT_INSTITUTE_SLUG = 'vien-cong-nghe-so';
const DEFAULT_CATALOG_SLUG = 'datn';
const DEFAULT_SEMESTER_SLUG = 'hk-chung';

const DOCUMENT_TYPE_SLUG_MAP = Object.freeze({
    BM01: 'de-cuong-de-tai-datn',
    BM02: 'don-dang-ky-de-tai-datn',
    BM02A: 'phieu-de-nghi-dieu-chinh-ten-de-tai',
    BM02_A: 'phieu-de-nghi-dieu-chinh-ten-de-tai',
    BM03: 'phieu-theo-doi-tien-do',
    BM04: 'phieu-nhan-xet',
    BM05: 'bien-ban-bao-ve',
    REPORT_PDF: 'bao-cao-pdf',
    REPORT_WORD: 'bao-cao-word',
    SLIDE_PPTX: 'slide-thuyet-trinh',
    DEMO_VIDEO: 'video-demo',
    VIDEO_DEMO: 'video-demo',
    SOURCE_ZIP: 'ma-nguon',
    CHECKPOINT_EVIDENCE: 'minh-chung-tien-do',
    CLEARANCE_CERTIFICATE: 'giay-xac-nhan-hoan-thanh',
    ASSIGNMENT_DECISION: 'quyet-dinh-giao-de-tai',
    ADJUSTMENT_APPENDIX: 'phu-luc-dieu-chinh-ten-de-tai',
    COUNCIL_DOCUMENT: 'tai-lieu-hoi-dong',
});

/**
 * Convert Vietnamese text (including đ/Đ) into an ASCII lowercase slug containing only [a-z0-9-].
 *
 * @param {string|number|null|undefined} input
 * @param {Object} [options]
 * @param {number} [options.maxLength=80]
 * @returns {string}
 */
const slugifyVietnamese = (input, { maxLength = 80 } = {}) => {
    if (input === null || input === undefined) {
        return '';
    }

    let str = String(input).trim();
    if (!str) {
        return '';
    }

    str = str.replace(/[đĐ\u0111\u0110]/g, 'd');
    str = str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    str = str.normalize('NFC').replace(/[đĐ]/g, 'd');
    str = str.toLowerCase();
    str = str.replace(/[^a-z0-9]+/g, '-');
    str = str.replace(/-+/g, '-').replace(/^-+|-+$/g, '');

    if (maxLength > 0 && str.length > maxLength) {
        str = str.slice(0, maxLength).replace(/-+$/g, '');
    }

    return str;
};

/**
 * Map a stored documentType code to a clean Vietnamese kebab-case slug.
 *
 * @param {string} documentType
 * @returns {string}
 */
const mapDocumentTypeSlug = (documentType) => {
    if (!documentType) {
        return 'tai-lieu';
    }

    const normalizedKey = String(documentType).trim().toUpperCase();
    if (DOCUMENT_TYPE_SLUG_MAP[normalizedKey]) {
        return DOCUMENT_TYPE_SLUG_MAP[normalizedKey];
    }

    return slugifyVietnamese(documentType) || 'tai-lieu';
};

/**
 * Extract academic year (e.g. '2026-2027' or '2026') from a semester object or string.
 *
 * @param {Object|string|null|undefined} semester
 * @param {Date} [now=new Date()]
 * @returns {string}
 */
const extractAcademicYear = (semester, now = new Date()) => {
    const yearRangeRegex = /(20\d{2})\s*[-–]\s*(20\d{2})/;

    if (semester && typeof semester === 'object') {
        if (semester.academicYear) {
            const rawYear = String(semester.academicYear).trim();
            const rangeMatch = rawYear.match(yearRangeRegex);
            if (rangeMatch) {
                return `${rangeMatch[1]}-${rangeMatch[2]}`;
            }
            const slug = slugifyVietnamese(rawYear, { maxLength: 20 });
            if (slug) {
                return slug;
            }
        }

        const candidates = [semester.name, semester.code];
        for (const candidate of candidates) {
            if (!candidate) continue;
            const match = String(candidate).match(yearRangeRegex);
            if (match) {
                return `${match[1]}-${match[2]}`;
            }
        }

        if (semester.startDate) {
            const parsedDate = new Date(semester.startDate);
            if (!Number.isNaN(parsedDate.getTime())) {
                return String(parsedDate.getUTCFullYear());
            }
        }
    } else if (typeof semester === 'string' && semester.trim()) {
        const match = semester.match(yearRangeRegex);
        if (match) {
            return `${match[1]}-${match[2]}`;
        }
    }

    const fallbackDate = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
    return String(fallbackDate.getUTCFullYear());
};

/**
 * Extract a clean semester slug (e.g. 'hk1', 'hk2', 'hk-he') from a semester object, string, or number.
 *
 * @param {Object|string|number|null|undefined} semester
 * @returns {string}
 */
const extractSemesterSlug = (semester) => {
    if (semester === null || semester === undefined) {
        return DEFAULT_SEMESTER_SLUG;
    }

    if (typeof semester === 'number' && Number.isFinite(semester)) {
        return `hk${Math.trunc(semester)}`;
    }

    const rawValues = [];
    if (typeof semester === 'object') {
        if (semester.code) rawValues.push(String(semester.code));
        if (semester.name) rawValues.push(String(semester.name));
    } else {
        rawValues.push(String(semester));
    }

    for (const raw of rawValues) {
        const slug = slugifyVietnamese(raw, { maxLength: 60 });
        if (!slug) continue;

        if (/(?:^|-)(?:hk|hoc-ky)-?(?:he|summer)(?:-|$)/.test(slug)) {
            return 'hk-he';
        }

        const numMatch = slug.match(/(?:^|-)(?:hk|hoc-ky)-?([1-9]\d?)(?:-|$)/);
        if (numMatch) {
            return `hk${numMatch[1]}`;
        }
    }

    for (const raw of rawValues) {
        const slug = slugifyVietnamese(raw, { maxLength: 40 });
        if (slug) {
            return slug;
        }
    }

    return DEFAULT_SEMESTER_SLUG;
};

/**
 * Format a Date object as YYYYMMDD-HHmmss (UTC) for deterministic, sortable filenames.
 *
 * @param {Date|string|number} [now]
 * @returns {string}
 */
const formatTimestamp = (now) => {
    const d = now instanceof Date
        ? now
        : (now ? new Date(now) : new Date());
    const validDate = Number.isNaN(d.getTime()) ? new Date() : d;

    const pad = (n) => String(n).padStart(2, '0');
    const year = validDate.getUTCFullYear();
    const month = pad(validDate.getUTCMonth() + 1);
    const day = pad(validDate.getUTCDate());
    const hours = pad(validDate.getUTCHours());
    const minutes = pad(validDate.getUTCMinutes());
    const seconds = pad(validDate.getUTCSeconds());

    return `${year}${month}${day}-${hours}${minutes}${seconds}`;
};

/**
 * Build a standardized academic storage path and filename for Supabase Storage.
 *
 * Structure:
 * {instituteSlug}/{yearSlug}/{semesterSlug}/{catalogSlug}/{studentFolder}/{docTypeSlug}/{fileName}
 *
 * @param {Object} params
 * @param {string} [params.institute]
 * @param {Object|string|number} [params.semester]
 * @param {string} [params.projectCatalogCode]
 * @param {string} [params.studentCode]
 * @param {string} [params.studentName]
 * @param {string|number} [params.ownerUserId]
 * @param {string} [params.documentType]
 * @param {string} [params.extension]
 * @param {Date|string|number} [params.now]
 * @param {string} [params.uniqueSuffix]
 * @returns {{ objectKey: string, fileName: string, folderPath: string }}
 */
const buildAcademicStoragePath = ({
    institute,
    semester,
    projectCatalogCode,
    studentCode,
    studentName,
    ownerUserId,
    documentType,
    extension,
    now,
    uniqueSuffix,
} = {}) => {
    const effectiveNow = now instanceof Date ? now : (now ? new Date(now) : new Date());
    const instituteSlug = slugifyVietnamese(institute, { maxLength: 50 }) || DEFAULT_INSTITUTE_SLUG;
    const yearSlug = extractAcademicYear(semester, effectiveNow);
    const semesterSlug = extractSemesterSlug(semester);
    const catalogSlug = slugifyVietnamese(projectCatalogCode, { maxLength: 30 }) || DEFAULT_CATALOG_SLUG;
    const docTypeSlug = mapDocumentTypeSlug(documentType);

    const studentCodeSlug = slugifyVietnamese(studentCode, { maxLength: 30 });
    const studentNameSlug = slugifyVietnamese(studentName, { maxLength: 60 });
    const ownerSlug = ownerUserId !== null && ownerUserId !== undefined && String(ownerUserId).trim()
        ? `user-${slugifyVietnamese(ownerUserId, { maxLength: 30 }) || 'unknown'}`
        : 'user-unknown';

    let studentFolder;
    let filePrefix;
    if (studentCodeSlug && studentNameSlug) {
        studentFolder = `${studentCodeSlug}-${studentNameSlug}`;
        filePrefix = `${studentCodeSlug}_${studentNameSlug}`;
    } else if (studentCodeSlug) {
        studentFolder = studentCodeSlug;
        filePrefix = studentCodeSlug;
    } else if (studentNameSlug) {
        studentFolder = `${ownerSlug}-${studentNameSlug}`;
        filePrefix = `${ownerSlug}_${studentNameSlug}`;
    } else {
        studentFolder = ownerSlug;
        filePrefix = ownerSlug;
    }

    const timestamp = formatTimestamp(effectiveNow);
    const shortId = uniqueSuffix
        ? (slugifyVietnamese(uniqueSuffix, { maxLength: 20 }) || crypto.randomBytes(3).toString('hex'))
        : crypto.randomBytes(3).toString('hex');

    const cleanExt = String(extension || 'bin')
        .trim()
        .replace(/^\.+/, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '') || 'bin';

    const fileName = `${filePrefix}_${docTypeSlug}_${timestamp}_${shortId}.${cleanExt}`;
    const folderPath = `${instituteSlug}/${yearSlug}/${semesterSlug}/${catalogSlug}/${studentFolder}/${docTypeSlug}`;
    const objectKey = `${folderPath}/${fileName}`;

    return {
        objectKey,
        fileName,
        folderPath,
    };
};

module.exports = {
    slugifyVietnamese,
    mapDocumentTypeSlug,
    extractAcademicYear,
    extractSemesterSlug,
    buildAcademicStoragePath,
    DOCUMENT_TYPE_SLUG_MAP,
};

