const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

export function sanitizeExcelCell(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    const str = String(value);
    if (!str) return '';
    return FORMULA_PREFIX_REGEX.test(str) ? `'${str}` : str;
}

export function sanitizeExcelRow(row) {
    if (!row || typeof row !== 'object') return row;
    const sanitized = {};
    for (const [key, val] of Object.entries(row)) {
        sanitized[key] = sanitizeExcelCell(val);
    }
    return sanitized;
}
