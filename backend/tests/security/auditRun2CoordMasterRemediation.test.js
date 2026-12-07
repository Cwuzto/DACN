const mockUser = {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    updateMany: jest.fn(),
    count: jest.fn(),
};

const mockAcademicUnit = {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    createMany: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    count: jest.fn(),
};

const mockProjectCatalog = {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    upsert: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    count: jest.fn(),
};

const mockAcademicDelegation = {
    findMany: jest.fn(),
    updateMany: jest.fn(),
};

const mockStudentProfile = {
    updateMany: jest.fn(),
    groupBy: jest.fn(),
    count: jest.fn(),
};

const mockSemester = {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
};

const mockLecturerProjectAssignment = {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    upsert: jest.fn(),
    delete: jest.fn(),
};

const mockStudentProjectEnrollment = {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    count: jest.fn(),
};

const mockTopicRegistration = {
    findMany: jest.fn(),
    count: jest.fn(),
};

const mockAuditLog = {
    create: jest.fn(),
};

const mockPrisma = {
    user: mockUser,
    academicUnit: mockAcademicUnit,
    projectCatalog: mockProjectCatalog,
    academicDelegation: mockAcademicDelegation,
    studentProfile: mockStudentProfile,
    semester: mockSemester,
    lecturerProjectAssignment: mockLecturerProjectAssignment,
    studentProjectEnrollment: mockStudentProjectEnrollment,
    topicRegistration: mockTopicRegistration,
    auditLog: mockAuditLog,
    $transaction: jest.fn((callback) => callback(mockPrisma)),
};

jest.mock('../../src/config/database', () => mockPrisma);
jest.mock('../../src/services/auditLogService', () => ({
    auditLog: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('jsonwebtoken', () => ({
    verify: jest.fn(),
}));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../../src/app');
const { validatePlannedQuotaSweep } = require('../../src/utils/workloadSweep');
const capabilityResolver = require('../../src/auth/capabilityResolver');
const masterDataController = require('../../src/controllers/masterDataController');

function buildUser({ id, role, department = 'CNTT', permissions = [], permissionVersion = 1, isActive = true }) {
    return {
        id,
        role,
        department,
        email: `${role.toLowerCase()}${id}@test.vn`,
        fullName: `User ${role} ${id}`,
        code: `${role}-${id}`,
        isActive,
        permissionVersion,
        permissionGroups: permissions.length === 0 ? [] : [{
            permissionGroup: {
                code: `GROUP_${role}`,
                permissions: permissions.map((code) => ({ permission: { code } })),
            },
        }],
        councilMembers: [],
    };
}

describe('Audit Run 2 - Coordination, Enrollments & Master Data Remediations', () => {
    const adminToken = 'coord-admin-token';
    const studentToken = 'student-token';
    const directoryLecturerToken = 'directory-lecturer-token';

    const coordAdmin = buildUser({
        id: 1,
        role: 'ADMIN',
        permissions: [
            'PROJECT_CATALOG_MANAGE',
            'SEMESTER_MANAGE',
            'PERMISSION_ASSIGN_ACADEMIC',
            'MENTOR_ASSIGN',
            'ENROLLMENT_MANAGE',
            'PROJECT_ASSIGNMENT_PUBLISH',
            'VIEW_PROJECT_ENROLLMENTS',
        ],
    });

    const regularStudent = buildUser({
        id: 2,
        role: 'STUDENT',
        permissions: ['VIEW_MY_REGISTRATION'],
    });

    const directoryOnlyLecturer = buildUser({
        id: 3,
        role: 'LECTURER',
        permissions: ['LECTURER_DIRECTORY_VIEW', 'VIEW_MY_TOPICS'],
    });

    const activeLecturer = {
        id: 10,
        fullName: 'TS. Nguyễn Văn A',
        code: 'GV010',
        email: 'gv10@test.vn',
        department: 'CNTT',
        role: 'LECTURER',
        isActive: true,
    };

    const sem1 = {
        id: 1,
        name: 'ĐATN 2026.1',
        status: 'ONGOING',
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2026-06-30T23:59:59.000Z'),
    };

    const sem2 = {
        id: 2,
        name: 'ĐATN Hè 2026',
        status: 'REGISTRATION',
        startDate: new Date('2026-05-01T00:00:00.000Z'),
        endDate: new Date('2026-08-31T23:59:59.000Z'),
    };

    const activeCatalog1 = { id: 1, code: 'DATN', name: 'Đồ án tốt nghiệp', isActive: true };
    const activeCatalog2 = { id: 2, code: 'DACN', name: 'Đồ án chuyên ngành', isActive: true };

    beforeEach(() => {
        jest.clearAllMocks();
        capabilityResolver.clearAuthCache();
        process.env.JWT_SECRET = 'audit-run2-coord-secret';

        jwt.verify.mockImplementation((token) => {
            if (token === adminToken) return { userId: coordAdmin.id, role: coordAdmin.role, permissionVersion: coordAdmin.permissionVersion };
            if (token === studentToken) return { userId: regularStudent.id, role: regularStudent.role, permissionVersion: regularStudent.permissionVersion };
            if (token === directoryLecturerToken) return { userId: directoryOnlyLecturer.id, role: directoryOnlyLecturer.role, permissionVersion: directoryOnlyLecturer.permissionVersion };
            throw new Error('Invalid token');
        });

        mockUser.findUnique.mockImplementation(async ({ where }) => {
            if (where?.id === coordAdmin.id) return coordAdmin;
            if (where?.id === regularStudent.id) return regularStudent;
            if (where?.id === directoryOnlyLecturer.id) return directoryOnlyLecturer;
            if (where?.id === activeLecturer.id) return activeLecturer;
            return null;
        });

        mockAcademicDelegation.findMany.mockResolvedValue([]);
    });

    describe('1. coord/academic-unit-rename-omits-delegation-cascade', () => {
        test('renaming a DEPARTMENT unit cascades to User and AcademicDelegation and clears auth cache', async () => {
            const clearCacheSpy = jest.spyOn(capabilityResolver, 'clearAuthCache');
            mockAcademicUnit.findUnique
                .mockResolvedValueOnce({ id: 5, type: 'DEPARTMENT', code: 'DEPT_CNTT', name: 'Công Nghệ Thông Tin', sortOrder: 1, isActive: true })
                .mockResolvedValueOnce(null);
            mockAcademicUnit.update.mockResolvedValue({
                id: 5,
                type: 'DEPARTMENT',
                code: 'DEPT_CNTT',
                name: 'Khoa CNTT Mới',
                sortOrder: 1,
                isActive: true,
            });
            mockUser.updateMany.mockResolvedValue({ count: 3 });
            mockAcademicDelegation.updateMany.mockResolvedValue({ count: 2 });
            mockUser.count.mockResolvedValue(3);

            const res = await request(app)
                .put('/api/master-data/academic-units/5')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ name: 'Khoa CNTT Mới' });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(mockUser.updateMany).toHaveBeenCalledWith({
                where: { department: 'Công Nghệ Thông Tin' },
                data: { department: 'Khoa CNTT Mới' },
            });
            expect(mockAcademicDelegation.updateMany).toHaveBeenCalledWith({
                where: { department: 'Công Nghệ Thông Tin' },
                data: { department: 'Khoa CNTT Mới' },
            });
            expect(clearCacheSpy).toHaveBeenCalled();
            clearCacheSpy.mockRestore();
        });
    });

    describe('2. coord/master-data-get-autoseed-writes', () => {
        test('unprivileged GET /api/master-data/project-catalogs and /academic-units perform no DB writes when empty', async () => {
            mockProjectCatalog.findMany.mockResolvedValue([]);
            mockAcademicUnit.findMany.mockResolvedValue([]);

            const catRes = await request(app)
                .get('/api/master-data/project-catalogs')
                .set('Authorization', `Bearer ${studentToken}`);

            expect(catRes.status).toBe(200);
            expect(catRes.body.data).toEqual([]);
            expect(mockProjectCatalog.upsert).not.toHaveBeenCalled();
            expect(mockProjectCatalog.create).not.toHaveBeenCalled();

            const unitRes = await request(app)
                .get('/api/master-data/academic-units')
                .set('Authorization', `Bearer ${studentToken}`);

            expect(unitRes.status).toBe(200);
            expect(unitRes.body.data).toEqual([]);
            expect(mockAcademicUnit.createMany).not.toHaveBeenCalled();
            expect(mockAcademicUnit.create).not.toHaveBeenCalled();

            expect(typeof masterDataController.ensureDefaultProjectCatalog).toBe('function');
            expect(typeof masterDataController.ensureDefaultAcademicUnits).toBe('function');
        });
    });

    describe('3. coord/lecturer-assignment-role-active-and-sweep-cap-bypass', () => {
        test('rejects plannedQuota > 10 on POST / and PUT /:id even when status is CLOSED', async () => {
            const postRes = await request(app)
                .post('/api/lecturer-assignments')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ lecturerId: 10, semesterId: 1, projectCatalogId: 1, plannedQuota: 500, status: 'CLOSED' });

            expect(postRes.status).toBe(400);
            expect(mockLecturerProjectAssignment.upsert).not.toHaveBeenCalled();

            const putRes = await request(app)
                .put('/api/lecturer-assignments/101')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ plannedQuota: 25, status: 'CLOSED' });

            expect(putRes.status).toBe(400);
            expect(mockLecturerProjectAssignment.update).not.toHaveBeenCalled();
        });

        test('rejects assigning non-LECTURER or inactive user on POST /api/lecturer-assignments', async () => {
            mockSemester.findUnique.mockResolvedValue(sem1);
            mockProjectCatalog.findUnique.mockResolvedValue(activeCatalog1);
            mockUser.findUnique.mockImplementation(async ({ where }) => {
                if (where?.id === coordAdmin.id) return coordAdmin;
                if (where?.id === 2) return regularStudent;
                if (where?.id === 99) return { ...activeLecturer, id: 99, isActive: false };
                return null;
            });

            const studentRes = await request(app)
                .post('/api/lecturer-assignments')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ lecturerId: 2, semesterId: 1, projectCatalogId: 1, plannedQuota: 5, status: 'ACTIVE' });

            expect(studentRes.status).toBe(400);
            expect(mockLecturerProjectAssignment.upsert).not.toHaveBeenCalled();

            const inactiveRes = await request(app)
                .post('/api/lecturer-assignments')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ lecturerId: 99, semesterId: 1, projectCatalogId: 1, plannedQuota: 5, status: 'ACTIVE' });

            expect(inactiveRes.status).toBe(400);
            expect(mockLecturerProjectAssignment.upsert).not.toHaveBeenCalled();
        });

        test('validatePlannedQuotaSweep fails closed on out-of-range quota or invalid/inverted semester dates', () => {
            const badQuota = validatePlannedQuotaSweep({
                existingAssignments: [],
                newAssignment: { plannedQuota: 500, status: 'CLOSED', semester: sem1 },
            });
            expect(badQuota.valid).toBe(false);

            const invertedDates = validatePlannedQuotaSweep({
                existingAssignments: [],
                newAssignment: {
                    plannedQuota: 5,
                    status: 'ACTIVE',
                    semester: { name: 'Bad', startDate: new Date('2026-06-01'), endDate: new Date('2026-05-01') },
                },
            });
            expect(invertedDates.valid).toBe(false);

            const missingDates = validatePlannedQuotaSweep({
                existingAssignments: [],
                newAssignment: {
                    plannedQuota: 5,
                    status: 'ACTIVE',
                    semester: { name: 'Missing' },
                },
            });
            expect(missingDates.valid).toBe(false);
        });
    });

    describe('4. coord/lecturer-bulk-upsert-quota-bypass', () => {
        test('rejects cumulative overlapping plannedQuota > 10 within a single bulk-upsert request', async () => {
            mockSemester.findMany.mockResolvedValue([sem1, sem2]);
            mockProjectCatalog.findMany.mockResolvedValue([activeCatalog1, activeCatalog2]);
            mockUser.findMany.mockResolvedValue([activeLecturer]);
            mockLecturerProjectAssignment.findMany.mockResolvedValue([]);

            const res = await request(app)
                .post('/api/lecturer-assignments/bulk-upsert')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({
                    items: [
                        { lecturerId: 10, semesterId: 1, projectCatalogId: 1, plannedQuota: 8, status: 'ACTIVE' },
                        { lecturerId: 10, semesterId: 2, projectCatalogId: 1, plannedQuota: 8, status: 'ACTIVE' },
                    ],
                });

            expect(res.status).toBe(400);
            expect(res.body.success).toBe(false);
            expect(res.body.data.peakQuota).toBe(16);
            expect(mockLecturerProjectAssignment.create).not.toHaveBeenCalled();
            expect(mockLecturerProjectAssignment.update).not.toHaveBeenCalled();
        });

        test('rejects bulk-upsert when lecturer is inactive or not LECTURER', async () => {
            mockSemester.findMany.mockResolvedValue([sem1]);
            mockProjectCatalog.findMany.mockResolvedValue([activeCatalog1]);
            mockUser.findMany.mockResolvedValue([regularStudent]);

            const res = await request(app)
                .post('/api/lecturer-assignments/bulk-upsert')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({
                    items: [
                        { lecturerId: 2, semesterId: 1, projectCatalogId: 1, plannedQuota: 5, status: 'ACTIVE' },
                    ],
                });

            expect(res.status).toBe(400);
            expect(mockLecturerProjectAssignment.create).not.toHaveBeenCalled();
        });
    });

    describe('5. coord/lecturer-assignment-publish-skips-validation', () => {
        test('rejects publishing DRAFT assignments that violate quota sweep or lecturer/catalog/semester eligibility', async () => {
            // Case A: DRAFT + existing ACTIVE exceeds 10
            const draftRow = {
                id: 501,
                lecturerId: 10,
                semesterId: 2,
                projectCatalogId: 1,
                plannedQuota: 6,
                status: 'DRAFT',
                lecturer: activeLecturer,
                semester: sem2,
                projectCatalog: activeCatalog1,
            };
            const existingActiveRow = {
                id: 500,
                lecturerId: 10,
                semesterId: 1,
                projectCatalogId: 1,
                plannedQuota: 6,
                status: 'ACTIVE',
                semester: sem1,
            };

            mockLecturerProjectAssignment.findMany
                .mockResolvedValueOnce([draftRow])
                .mockResolvedValueOnce([existingActiveRow, draftRow]);

            const overloadRes = await request(app)
                .post('/api/lecturer-assignments/publish')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ semesterId: 2 });

            expect(overloadRes.status).toBe(400);
            expect(overloadRes.body.data.peakQuota).toBe(12);
            expect(mockLecturerProjectAssignment.updateMany).not.toHaveBeenCalled();

            // Case B: DRAFT lecturer was deactivated
            mockLecturerProjectAssignment.findMany.mockResolvedValueOnce([
                {
                    ...draftRow,
                    lecturer: { ...activeLecturer, isActive: false },
                },
            ]);

            const inactiveRes = await request(app)
                .post('/api/lecturer-assignments/publish')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ semesterId: 2 });

            expect(inactiveRes.status).toBe(400);
            expect(mockLecturerProjectAssignment.updateMany).not.toHaveBeenCalled();
        });
    });

    describe('6. coord/lecturer-directory-view-overbroad-assignments', () => {
        test('denies standard lecturer with only LECTURER_DIRECTORY_VIEW on /, /overview, and /available-lecturers', async () => {
            const listRes = await request(app)
                .get('/api/lecturer-assignments?semesterId=1')
                .set('Authorization', `Bearer ${directoryLecturerToken}`);
            expect(listRes.status).toBe(403);

            const overviewRes = await request(app)
                .get('/api/lecturer-assignments/overview?semesterId=1')
                .set('Authorization', `Bearer ${directoryLecturerToken}`);
            expect(overviewRes.status).toBe(403);

            const availRes = await request(app)
                .get('/api/lecturer-assignments/available-lecturers?semesterId=1')
                .set('Authorization', `Bearer ${directoryLecturerToken}`);
            expect(availRes.status).toBe(403);
        });
    });

    describe('7. coord/enrollment-bulk-upsert-missing-role-active-and-lifecycle-checks', () => {
        test('bulk-upsert rejects non-STUDENT, inactive student, defended student, inactive catalog, and COMPLETED semester', async () => {
            // 1. Non-STUDENT user (LECTURER)
            mockSemester.findMany.mockResolvedValue([sem1]);
            mockProjectCatalog.findMany.mockResolvedValue([activeCatalog1]);
            mockUser.findMany.mockResolvedValue([activeLecturer]);
            mockTopicRegistration.findMany.mockResolvedValue([]);

            const nonStudentRes = await request(app)
                .post('/api/project-enrollments/bulk-upsert')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ items: [{ studentId: 10, semesterId: 1, projectCatalogId: 1, status: 'ACTIVE' }] });
            expect(nonStudentRes.status).toBe(400);
            expect(mockStudentProjectEnrollment.create).not.toHaveBeenCalled();

            // 2. Inactive student
            mockUser.findMany.mockResolvedValue([{ ...regularStudent, isActive: false }]);
            const inactiveStudentRes = await request(app)
                .post('/api/project-enrollments/bulk-upsert')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ items: [{ studentId: 2, semesterId: 1, projectCatalogId: 1, status: 'ACTIVE' }] });
            expect(inactiveStudentRes.status).toBe(400);
            expect(mockStudentProjectEnrollment.create).not.toHaveBeenCalled();

            // 3. Defended/completed student
            mockUser.findMany.mockResolvedValue([regularStudent]);
            mockTopicRegistration.findMany.mockResolvedValue([{ studentId: 2 }]);
            const defendedRes = await request(app)
                .post('/api/project-enrollments/bulk-upsert')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ items: [{ studentId: 2, semesterId: 1, projectCatalogId: 1, status: 'ACTIVE' }] });
            expect(defendedRes.status).toBe(400);
            expect(mockStudentProjectEnrollment.create).not.toHaveBeenCalled();

            // 4. Inactive projectCatalog
            mockTopicRegistration.findMany.mockResolvedValue([]);
            mockProjectCatalog.findMany.mockResolvedValue([{ ...activeCatalog1, isActive: false }]);
            const inactiveCatRes = await request(app)
                .post('/api/project-enrollments/bulk-upsert')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ items: [{ studentId: 2, semesterId: 1, projectCatalogId: 1, status: 'ACTIVE' }] });
            expect(inactiveCatRes.status).toBe(400);
            expect(mockStudentProjectEnrollment.create).not.toHaveBeenCalled();

            // 5. COMPLETED semester
            mockProjectCatalog.findMany.mockResolvedValue([activeCatalog1]);
            mockSemester.findMany.mockResolvedValue([{ ...sem1, status: 'COMPLETED' }]);
            const completedSemRes = await request(app)
                .post('/api/project-enrollments/bulk-upsert')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ items: [{ studentId: 2, semesterId: 1, projectCatalogId: 1, status: 'ACTIVE' }] });
            expect(completedSemRes.status).toBe(400);
            expect(mockStudentProjectEnrollment.create).not.toHaveBeenCalled();
        });

        test('import-excel rejects COMPLETED semester / inactive catalog and skips graduated students', async () => {
            mockSemester.findUnique.mockResolvedValue({ ...sem1, status: 'COMPLETED' });
            mockProjectCatalog.findUnique.mockResolvedValue(activeCatalog1);

            const closedSemRes = await request(app)
                .post('/api/project-enrollments/import-excel')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ semesterId: 1, projectCatalogId: 1, items: [{ studentCode: 'SV001' }] });
            expect(closedSemRes.status).toBe(400);

            mockSemester.findUnique.mockResolvedValue(sem1);
            mockProjectCatalog.findUnique.mockResolvedValue({ ...activeCatalog1, isActive: false });
            const inactiveCatRes = await request(app)
                .post('/api/project-enrollments/import-excel')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ semesterId: 1, projectCatalogId: 1, items: [{ studentCode: 'SV001' }] });
            expect(inactiveCatRes.status).toBe(400);

            mockProjectCatalog.findUnique.mockResolvedValue(activeCatalog1);
            mockUser.findMany.mockResolvedValue([
                { id: 201, code: 'SV001', fullName: 'SV Hợp lệ', isActive: true },
                { id: 202, code: 'SV002', fullName: 'SV Đã Bảo Vệ', isActive: true },
            ]);
            mockTopicRegistration.findMany.mockResolvedValue([{ studentId: 202 }]);
            mockStudentProjectEnrollment.findUnique.mockResolvedValue(null);
            mockStudentProjectEnrollment.create.mockResolvedValue({ id: 901 });

            const importRes = await request(app)
                .post('/api/project-enrollments/import-excel')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({
                    semesterId: 1,
                    projectCatalogId: 1,
                    items: [{ studentCode: 'SV001' }, { studentCode: 'SV002' }],
                });

            expect(importRes.status).toBe(200);
            expect(importRes.body.data.createdCount).toBe(1);
            expect(importRes.body.data.errors).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({ code: 'SV002' }),
                ])
            );
        });
    });
});
