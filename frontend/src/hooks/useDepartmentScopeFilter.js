import { useCallback, useEffect, useMemo, useState } from 'react';

const DEPARTMENT_ALIASES = {
    cntt: 'cong nghe thong tin',
    it: 'cong nghe thong tin',
    'cong nghe thong tin': 'cong nghe thong tin',
    httt: 'he thong thong tin',
    is: 'he thong thong tin',
    'he thong thong tin': 'he thong thong tin',
    'he thong thong tin quan ly': 'he thong thong tin',
    ktpm: 'ky thuat phan mem',
    cnpm: 'ky thuat phan mem',
    se: 'ky thuat phan mem',
    'ky thuat phan mem': 'ky thuat phan mem',
    'cong nghe phan mem': 'ky thuat phan mem',
    khmt: 'khoa hoc may tinh',
    cs: 'khoa hoc may tinh',
    'khoa hoc may tinh': 'khoa hoc may tinh',
    khdl: 'khoa hoc du lieu',
    ds: 'khoa hoc du lieu',
    'khoa hoc du lieu': 'khoa hoc du lieu',
    attt: 'an toan thong tin',
    'an toan thong tin': 'an toan thong tin',
    'an ninh mang': 'an toan thong tin',
    ttnt: 'tri tue nhan tao',
    ai: 'tri tue nhan tao',
    'tri tue nhan tao': 'tri tue nhan tao',
    mmt: 'mang may tinh',
    'mang may tinh': 'mang may tinh',
    'mang may tinh va truyen thong du lieu': 'mang may tinh',
};

const DEPARTMENT_PREFIX_RE = /^(?:chuyen\s+nganh|bo\s+mon|nganh|khoa)\s+/;

export function normalizeDepartmentName(value) {
    if (value === null || value === undefined) return '';
    const raw = String(value).trim();
    if (!raw) return '';

    const ascii = raw
        .replace(/[đĐ]/g, 'd')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[-_/(),.:;]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    if (!ascii) return '';
    if (DEPARTMENT_ALIASES[ascii]) {
        return DEPARTMENT_ALIASES[ascii];
    }

    const stripped = ascii.replace(DEPARTMENT_PREFIX_RE, '').trim();
    if (stripped && DEPARTMENT_ALIASES[stripped]) {
        return DEPARTMENT_ALIASES[stripped];
    }

    return stripped || ascii;
}

export function extractItemDepartment(item) {
    if (!item || typeof item !== 'object') return '';
    return (
        item.department ||
        item.mentor?.department ||
        item.topic?.department ||
        item.topic?.mentor?.department ||
        item.registration?.topic?.department ||
        item.registration?.topic?.mentor?.department ||
        item.registration?.student?.department ||
        item.registration?.student?.studentProfile?.major ||
        item.student?.department ||
        item.student?.studentProfile?.major ||
        item.registrationEvents?.[0]?.student?.studentProfile?.major ||
        item.registrationEvents?.[0]?.student?.department ||
        ''
    );
}

export function isProgramDirectorUser(user) {
    const groups = (user?.permissionGroups || []).map((g) => (typeof g === 'string' ? g : g?.code));
    return groups.includes('GIAM_DOC_CHUONG_TRINH') && Boolean(user?.department && String(user.department).trim());
}

const STUDENT_MAJOR_TO_DEPARTMENT_KEY = {
    'tri tue nhan tao': 'cong nghe thong tin',
    'cong nghe thong tin': 'cong nghe thong tin',
    'ky thuat phan mem': 'he thong thong tin',
    'he thong thong tin': 'he thong thong tin',
};

const resolveDepartmentScopeKey = (value) => {
    const normalized = normalizeDepartmentName(value);
    if (!normalized) return '';
    return STUDENT_MAJOR_TO_DEPARTMENT_KEY[normalized] || normalized;
};

export function doesDepartmentMatchScope({ itemDepartment, myDepartment, scopeMode }) {
    if (scopeMode !== 'MY_DEPARTMENT') return true;
    const normalizedMine = resolveDepartmentScopeKey(myDepartment);
    if (!normalizedMine) return true;

    const normalizedItem = resolveDepartmentScopeKey(itemDepartment);
    if (!normalizedItem) return true;

    return normalizedItem === normalizedMine;
}

export function isDepartmentCrossScopeReadOnly({ itemDepartment, myDepartment, isProgramDirector }) {
    if (!isProgramDirector) return false;
    const normalizedMine = resolveDepartmentScopeKey(myDepartment);
    if (!normalizedMine) return false;

    const normalizedItem = resolveDepartmentScopeKey(itemDepartment);
    if (!normalizedItem) return false;

    return normalizedItem !== normalizedMine;
}

export function useDepartmentScopeFilter(user) {
    const isProgramDirector = useMemo(() => isProgramDirectorUser(user), [user]);
    const myDepartment = useMemo(
        () => (user?.department && String(user.department).trim() ? String(user.department).trim() : null),
        [user?.department]
    );

    const [scopeMode, setScopeMode] = useState(() => (isProgramDirector ? 'MY_DEPARTMENT' : 'ALL'));

    useEffect(() => {
        setScopeMode(isProgramDirector ? 'MY_DEPARTMENT' : 'ALL');
    }, [isProgramDirector, myDepartment]);

    const matchesScope = useCallback(
        (itemDepartment) =>
            doesDepartmentMatchScope({
                itemDepartment,
                myDepartment,
                scopeMode,
            }),
        [myDepartment, scopeMode]
    );

    const isCrossDepartmentReadOnly = useCallback(
        (itemDepartment) =>
            isDepartmentCrossScopeReadOnly({
                itemDepartment,
                myDepartment,
                isProgramDirector,
            }),
        [myDepartment, isProgramDirector]
    );

    return {
        isProgramDirector,
        myDepartment,
        scopeMode,
        setScopeMode,
        matchesScope,
        isCrossDepartmentReadOnly,
    };
}

export default useDepartmentScopeFilter;
