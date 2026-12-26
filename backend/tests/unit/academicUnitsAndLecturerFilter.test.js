const {
    LECTURER_DEPARTMENTS,
    STUDENT_MAJORS,
    DEPARTMENT_MAJORS_MAP,
    resolveDepartmentForMajor,
} = require('../../src/constants/academicUnits');
const {
    EXCLUDE_SECRETARY_WHERE,
    buildAcademicLecturerWhere,
} = require('../../src/auth/lecturerFilter');

describe('academicUnits & lecturerFilter', () => {
    describe('resolveDepartmentForMajor', () => {
        test('maps 4 student majors into 2 canonical lecturer departments', () => {
            expect(resolveDepartmentForMajor('Công Nghệ Thông Tin')).toBe('Công Nghệ Thông Tin');
            expect(resolveDepartmentForMajor('Trí Tuệ Nhân Tạo')).toBe('Công Nghệ Thông Tin');
            expect(resolveDepartmentForMajor('Hệ thống Thông tin')).toBe('Hệ thống Thông tin');
            expect(resolveDepartmentForMajor('Kỹ thuật Phần mềm')).toBe('Hệ thống Thông tin');
        });

        test('handles whitespace and casing variants', () => {
            expect(resolveDepartmentForMajor('  trí tuệ nhân tạo  ')).toBe('Công Nghệ Thông Tin');
            expect(resolveDepartmentForMajor('KỸ THUẬT PHẦN MỀM')).toBe('Hệ thống Thông tin');
            expect(resolveDepartmentForMajor('Bộ môn Hệ thống Thông tin')).toBe('Hệ thống Thông tin');
            expect(resolveDepartmentForMajor('Viện Công nghệ Số')).toBeNull();
            expect(resolveDepartmentForMajor('')).toBeNull();
            expect(resolveDepartmentForMajor(null)).toBeNull();
        });

        test('exports consistent department -> majors map', () => {
            expect(LECTURER_DEPARTMENTS).toEqual(['Công Nghệ Thông Tin', 'Hệ thống Thông tin']);
            expect(STUDENT_MAJORS).toHaveLength(4);
            expect(DEPARTMENT_MAJORS_MAP['Công Nghệ Thông Tin']).toEqual([
                'Công Nghệ Thông Tin',
                'Trí Tuệ Nhân Tạo',
            ]);
            expect(DEPARTMENT_MAJORS_MAP['Hệ thống Thông tin']).toEqual([
                'Hệ thống Thông tin',
                'Kỹ thuật Phần mềm',
            ]);
        });
    });

    describe('buildAcademicLecturerWhere', () => {
        test('always enforces LECTURER, isActive, and excludes THU_KY', () => {
            const where = buildAcademicLecturerWhere();
            expect(where).toEqual({
                role: 'LECTURER',
                isActive: true,
                AND: [EXCLUDE_SECRETARY_WHERE],
            });
            expect(EXCLUDE_SECRETARY_WHERE).toEqual({
                NOT: {
                    permissionGroups: {
                        some: {
                            permissionGroup: { code: 'THU_KY' },
                        },
                    },
                },
            });
        });

        test('merges extraWhere and preserves existing AND clauses', () => {
            const where = buildAcademicLecturerWhere({
                id: { in: [1, 2, 3] },
                AND: [{ department: 'Công Nghệ Thông Tin' }],
            });
            expect(where).toEqual({
                role: 'LECTURER',
                isActive: true,
                id: { in: [1, 2, 3] },
                AND: [
                    EXCLUDE_SECRETARY_WHERE,
                    { department: 'Công Nghệ Thông Tin' },
                ],
            });
        });
    });
});

