const LECTURER_DEPARTMENTS = Object.freeze([
    'Công Nghệ Thông Tin',
    'Hệ thống Thông tin',
]);

const STUDENT_MAJORS = Object.freeze([
    'Công Nghệ Thông Tin',
    'Kỹ thuật Phần mềm',
    'Hệ thống Thông tin',
    'Trí Tuệ Nhân Tạo',
]);

const STUDENT_MAJOR_TO_DEPARTMENT = Object.freeze({
    'Công Nghệ Thông Tin': 'Công Nghệ Thông Tin',
    'Trí Tuệ Nhân Tạo': 'Công Nghệ Thông Tin',
    'Hệ thống Thông tin': 'Hệ thống Thông tin',
    'Kỹ thuật Phần mềm': 'Hệ thống Thông tin',
});

const DEPARTMENT_MAJORS_MAP = Object.freeze({
    'Công Nghệ Thông Tin': Object.freeze(['Công Nghệ Thông Tin', 'Trí Tuệ Nhân Tạo']),
    'Hệ thống Thông tin': Object.freeze(['Hệ thống Thông tin', 'Kỹ thuật Phần mềm']),
});

const collapseSpaces = (value) => String(value).trim().replace(/\s+/g, ' ');

const normalizeLecturerDepartment = (value) => {
    if (typeof value !== 'string') return null;
    const cleaned = collapseSpaces(value)
        .toLocaleLowerCase('vi-VN')
        .replace(/^bộ\s*môn\s+/, '')
        .trim();
    if (!cleaned) return null;

    return (
        LECTURER_DEPARTMENTS.find(
            (department) => department.toLocaleLowerCase('vi-VN') === cleaned
        ) || null
    );
};

const normalizeStudentMajor = (value) => {
    if (typeof value !== 'string') return null;
    const cleaned = collapseSpaces(value).toLocaleLowerCase('vi-VN');
    if (!cleaned) return null;

    return (
        STUDENT_MAJORS.find(
            (major) => major.toLocaleLowerCase('vi-VN') === cleaned
        ) || null
    );
};

const resolveDepartmentForMajor = (value) => {
    const canonicalMajor = normalizeStudentMajor(value);
    if (canonicalMajor && STUDENT_MAJOR_TO_DEPARTMENT[canonicalMajor]) {
        return STUDENT_MAJOR_TO_DEPARTMENT[canonicalMajor];
    }
    return normalizeLecturerDepartment(value);
};

module.exports = {
    LECTURER_DEPARTMENTS,
    STUDENT_MAJORS,
    STUDENT_MAJOR_TO_DEPARTMENT,
    DEPARTMENT_MAJORS_MAP,
    normalizeLecturerDepartment,
    normalizeStudentMajor,
    resolveDepartmentForMajor,
};
