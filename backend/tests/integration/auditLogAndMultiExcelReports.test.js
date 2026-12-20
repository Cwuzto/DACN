const request = require('supertest');
const ExcelJS = require('exceljs');
const jwt = require('jsonwebtoken');

jest.mock('../../src/config/database', () => ({
    user: { findUnique: jest.fn() },
    auditLog: {
        count: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
    },
    semester: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
    },
    topicRegistration: { findMany: jest.fn() },
    council: { findMany: jest.fn() },
    academicDelegation: { findMany: jest.fn().mockResolvedValue([]) },
    $queryRaw: jest.fn().mockResolvedValue([]),
}));

const prisma = require('../../src/config/database');
const app = require('../../src/app');
const { DEFAULT_GROUPS } = require('../../src/constants/permissions');

const makeToken = (user) => jwt.sign(
    {
        userId: user.id,
        role: user.role,
        email: user.email,
        permissionVersion: 1,
    },
    process.env.JWT_SECRET || 'test-secret-key',
    { expiresIn: '1h' },
);

const buildUser = ({ id, role, groupCode, permissions }) => ({
    id,
    code: `${groupCode}_${id}`,
    fullName: `${groupCode} User`,
    email: `${groupCode.toLowerCase()}_${id}@tdmu.edu.vn`,
    role,
    isActive: true,
    department: 'CNTT',
    permissionVersion: 1,
    councilMembers: [],
    permissionGroups: [
        {
            permissionGroup: {
                id: id * 10,
                code: groupCode,
                name: groupCode,
                permissions: (permissions || []).map((code) => ({
                    permission: { code },
                })),
            },
        },
    ],
});

const groupPerms = (code) => DEFAULT_GROUPS.find((g) => g.code === code)?.permissions || [];

const ADMIN_USER = buildUser({ id: 1, role: 'ADMIN', groupCode: 'QUAN_TRI_VIEN', permissions: groupPerms('QUAN_TRI_VIEN') });
const DEAN_USER = buildUser({ id: 2, role: 'LECTURER', groupCode: 'GIAM_DOC_CHUONG_TRINH', permissions: groupPerms('GIAM_DOC_CHUONG_TRINH') });
const ACADEMIC_AFFAIRS_USER = buildUser({ id: 3, role: 'LECTURER', groupCode: 'THU_KY', permissions: groupPerms('THU_KY') });
const LECTURER_USER = buildUser({ id: 4, role: 'LECTURER', groupCode: 'GIANG_VIEN', permissions: groupPerms('GIANG_VIEN') });
const STUDENT_USER = buildUser({ id: 5, role: 'STUDENT', groupCode: 'SINH_VIEN', permissions: groupPerms('SINH_VIEN') });

const USER_MAP = new Map([
    [1, ADMIN_USER],
    [2, DEAN_USER],
    [3, ACADEMIC_AFFAIRS_USER],
    [4, LECTURER_USER],
    [5, STUDENT_USER],
]);

const binaryParser = (res, callback) => {
    const chunks = [];
    res.on('data', (chunk) => chunks.push(chunk));
    res.on('end', () => callback(null, Buffer.concat(chunks)));
};

describe('Audit Log Center & Multi-Template Excel Reports', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        prisma.user.findUnique.mockImplementation(async ({ where }) => USER_MAP.get(where.id) || null);
        prisma.academicDelegation.findMany.mockResolvedValue([]);
        prisma.semester.findUnique.mockResolvedValue({
            id: 1,
            code: 'DATN-HK1-2026',
            name: 'Đợt HK1 2026',
            status: 'ONGOING',
        });
        prisma.semester.findFirst.mockResolvedValue({
            id: 1,
            code: 'DATN-HK1-2026',
            name: 'Đợt HK1 2026',
            status: 'ONGOING',
        });
    });

    describe('RBAC for /api/audit-logs', () => {
        test('allows QUAN_TRI_VIEN and GIAM_DOC_CHUONG_TRINH, denies THU_KY, LECTURER, and STUDENT', async () => {
            prisma.auditLog.count.mockResolvedValue(1);
            prisma.auditLog.findMany
                .mockResolvedValueOnce([
                    {
                        id: 11,
                        userId: 1,
                        action: 'SEMESTER_UPDATED',
                        entityType: 'Semester',
                        entityId: '1',
                        details: { changed: ['registrationDeadline'] },
                        ipAddress: '127.0.0.1',
                        createdAt: new Date('2026-12-18T10:00:00.000Z'),
                        user: { id: 1, code: 'AD01', fullName: 'Admin Kỹ Thuật', email: 'ad@tdmu.edu.vn', role: 'ADMIN' },
                    },
                ])
                .mockResolvedValueOnce([{ entityType: 'Semester' }])
                .mockResolvedValueOnce([{ action: 'SEMESTER_UPDATED' }])
                .mockResolvedValueOnce([{ userId: 1 }]);
            prisma.auditLog.findFirst.mockResolvedValue({ createdAt: new Date('2026-12-18T10:00:00.000Z') });

            const adminRes = await request(app)
                .get('/api/audit-logs')
                .set('Authorization', `Bearer ${makeToken(ADMIN_USER)}`);
            expect(adminRes.status).toBe(200);
            expect(adminRes.body.data.items).toHaveLength(1);
            expect(adminRes.body.data.facets.entityTypes).toEqual(['Semester']);

            prisma.auditLog.count.mockResolvedValue(0);
            prisma.auditLog.findMany.mockResolvedValue([]);
            prisma.auditLog.findFirst.mockResolvedValue(null);

            const deanRes = await request(app)
                .get('/api/audit-logs')
                .set('Authorization', `Bearer ${makeToken(DEAN_USER)}`);
            expect(deanRes.status).toBe(200);

            for (const deniedUser of [ACADEMIC_AFFAIRS_USER, LECTURER_USER, STUDENT_USER]) {
                const deniedRes = await request(app)
                    .get('/api/audit-logs')
                    .set('Authorization', `Bearer ${makeToken(deniedUser)}`);
                expect(deniedRes.status).toBe(403);
            }
        });

        test('applies search, entityType, action, dateFrom, dateTo filters and exports sanitized Excel', async () => {
            prisma.auditLog.findMany.mockResolvedValue([
                {
                    id: 99,
                    userId: 1,
                    action: '=CMD|calc',
                    entityType: 'TopicRegistration',
                    entityId: '101',
                    details: { reason: '+SUM(A1:A2)' },
                    ipAddress: '10.0.0.1',
                    createdAt: new Date('2026-12-18T08:00:00.000Z'),
                    user: { id: 1, code: 'AD01', fullName: '@EvilUser', email: 'ad@tdmu.edu.vn', role: 'ADMIN' },
                },
            ]);

            const res = await request(app)
                .get('/api/audit-logs/export-excel')
                .query({
                    search: '101',
                    entityType: 'TopicRegistration',
                    dateFrom: '2026-12-01',
                    dateTo: '2026-12-31',
                })
                .set('Authorization', `Bearer ${makeToken(ADMIN_USER)}`)
                .buffer(true)
                .parse(binaryParser);

            expect(res.status).toBe(200);
            expect(res.headers['content-type']).toContain('spreadsheetml.sheet');
            expect(prisma.auditLog.findMany).toHaveBeenCalledWith(expect.objectContaining({
                where: expect.objectContaining({
                    entityType: 'TopicRegistration',
                    createdAt: expect.objectContaining({
                        gte: expect.any(Date),
                        lte: expect.any(Date),
                    }),
                    OR: expect.any(Array),
                }),
            }));

            const wb = new ExcelJS.Workbook();
            await wb.xlsx.load(res.body);
            const sheet = wb.getWorksheet('NhatKyHeThong');
            expect(sheet).toBeDefined();
            const row2 = sheet.getRow(2);
            expect(row2.getCell(4).value).toBe("'@EvilUser");
            expect(row2.getCell(6).value).toBe("'=CMD|calc");
            expect(String(row2.getCell(10).value)).toContain('+SUM(A1:A2)');
        });
    });

    describe('Multi-template Excel exports on /api/reports', () => {
        test('GET /api/reports/export-lecturer-workload-excel exports workload sheet with Formula Injection escaping', async () => {
            prisma.topicRegistration.findMany.mockResolvedValue([
                {
                    id: 1,
                    semesterId: 1,
                    status: 'COMPLETED',
                    topic: {
                        mentor: {
                            id: 21,
                            code: 'GV001',
                            academicTitle: 'TIEN_SI',
                            fullName: '=HYPERLINK("http://evil")',
                            email: 'gv1@tdmu.edu.vn',
                            department: 'CNTT',
                            maxStudents: 10,
                        },
                    },
                    bm04Evaluation: { conclusion: 'AGREED_FOR_DEFENSE' },
                    resultPublicationItems: [
                        {
                            finalScoreSnapshot: 8.6,
                            publication: { id: 1, semesterId: 1, type: 'INITIAL', publishedAt: new Date() },
                        },
                    ],
                },
            ]);

            const res = await request(app)
                .get('/api/reports/export-lecturer-workload-excel?semesterId=1')
                .set('Authorization', `Bearer ${makeToken(ACADEMIC_AFFAIRS_USER)}`)
                .buffer(true)
                .parse(binaryParser);

            expect(res.status).toBe(200);
            const wb = new ExcelJS.Workbook();
            await wb.xlsx.load(res.body);
            const sheet = wb.getWorksheet('TaiGiangVien');
            expect(sheet).toBeDefined();
            expect(sheet.getRow(2).getCell(2).value).toBe('GV001');
            expect(sheet.getRow(2).getCell(3).value).toBe('TS. =HYPERLINK("http://evil")');
            expect(sheet.getRow(2).getCell(5).value).toBe(1);
            expect(sheet.getRow(2).getCell(11).value).toBe(8.6);
        });

        test('GET /api/reports/export-councils-excel exports 2 sheets (DanhSachHoiDong & LichChiTietSinhVien)', async () => {
            prisma.council.findMany.mockResolvedValue([
                {
                    id: 7,
                    name: 'Hội đồng bảo vệ 01',
                    councilType: 'DEFENSE_COUNCIL',
                    location: 'K.101',
                    defenseDate: new Date('2026-12-30T01:00:00.000Z'),
                    schedulePublishedAt: new Date('2026-12-20T01:00:00.000Z'),
                    semester: { id: 1, code: 'DATN-HK1-2026', name: 'HK1 2026' },
                    members: [
                        { roleInCouncil: 'CHAIRMAN', lecturer: { fullName: 'Nguyễn Thị Hồng', academicTitle: 'TIEN_SI' } },
                        { roleInCouncil: 'SECRETARY', lecturer: { fullName: 'Trần Phước Đức', academicTitle: 'THAC_SI' } },
                    ],
                    registrations: [],
                    outlineRegistrations: [],
                    defenseRegistrations: [
                        {
                            id: 101,
                            status: 'AWAITING_SCORES',
                            defenseSessionShift: 'AFTERNOON',
                            defenseOrderInShift: 1,
                            adjustedTitle: '+MaliciousTitle',
                            student: { code: '2224802010927', fullName: 'Tạ Gia Bảo', department: 'D22KTPM01' },
                            topic: { title: 'Đề tài gốc', mentor: { fullName: 'Lê Văn B', academicTitle: 'THAC_SI' } },
                        },
                    ],
                },
            ]);

            const res = await request(app)
                .get('/api/reports/export-councils-excel?semesterId=1&councilType=DEFENSE_COUNCIL')
                .set('Authorization', `Bearer ${makeToken(DEAN_USER)}`)
                .buffer(true)
                .parse(binaryParser);

            expect(res.status).toBe(200);
            const wb = new ExcelJS.Workbook();
            await wb.xlsx.load(res.body);
            const s1 = wb.getWorksheet('DanhSachHoiDong');
            const s2 = wb.getWorksheet('LichChiTietSinhVien');
            expect(s1).toBeDefined();
            expect(s2).toBeDefined();
            expect(s1.getRow(2).getCell(2).value).toBe('Hội đồng bảo vệ 01');
            expect(s1.getRow(2).getCell(7).value).toBe('TS. Nguyễn Thị Hồng');
            expect(s2.getRow(2).getCell(4).value).toBe('2224802010927');
            expect(s2.getRow(2).getCell(7).value).toBe("'+MaliciousTitle");
        });

        test('GET /api/reports/export-defense-scorebook-excel exports scorebook with discrepancy warning (>=1.5)', async () => {
            prisma.topicRegistration.findMany.mockResolvedValue([
                {
                    id: 101,
                    semesterId: 1,
                    defenseSessionShift: 'MORNING',
                    defenseOrderInShift: 2,
                    adjustedTitle: null,
                    bm01ApprovedTitleSnapshot: '@EvilTopic',
                    semester: { id: 1, code: 'DATN-HK1-2026' },
                    student: { code: '2224802010927', fullName: 'Tạ Gia Bảo', department: 'D22KTPM01' },
                    topic: { title: 'Fallback', mentor: { fullName: 'GVHD A', academicTitle: 'THAC_SI' } },
                    defenseCouncil: {
                        id: 7,
                        name: 'Hội đồng bảo vệ 02',
                        scoreBookLocked: true,
                        members: [
                            { lecturerId: 11, roleInCouncil: 'CHAIRMAN' },
                            { lecturerId: 12, roleInCouncil: 'SECRETARY' },
                            { lecturerId: 13, roleInCouncil: 'REVIEWER' },
                        ],
                    },
                    bm04Evaluation: { advisorScore: 8.5 },
                    defenseResult: {
                        advisorScoreSnapshot: 8.5,
                        councilAverageScore: 8.0,
                        finalScore: 8.1,
                        roundedFinalScore: 8.1,
                        scoreLocked: true,
                        approvals: [],
                    },
                    defenseMemberScores: [
                        { evaluatorId: 11, roleInCouncilSnapshot: 'CHAIRMAN', finalScore: 9.0 },
                        { evaluatorId: 12, roleInCouncilSnapshot: 'SECRETARY', finalScore: 8.0 },
                        { evaluatorId: 13, roleInCouncilSnapshot: 'REVIEWER', finalScore: 7.0 },
                    ],
                    resultPublicationItems: [],
                },
            ]);

            const res = await request(app)
                .get('/api/reports/export-defense-scorebook-excel?semesterId=1')
                .set('Authorization', `Bearer ${makeToken(ADMIN_USER)}`)
                .buffer(true)
                .parse(binaryParser);

            expect(res.status).toBe(200);
            const wb = new ExcelJS.Workbook();
            await wb.xlsx.load(res.body);
            const sheet = wb.getWorksheet('SoDiemBaoVe');
            expect(sheet).toBeDefined();
            const row2 = sheet.getRow(2);
            expect(row2.getCell(8).value).toBe("'@EvilTopic");
            expect(row2.getCell(11).value).toBe(9);
            expect(row2.getCell(13).value).toBe(7);
            expect(row2.getCell(16).value).toBe(2);
            expect(row2.getCell(17).value).toBe('Cảnh báo lệch 2');
            expect(row2.getCell(18).value).toBe(8.1);
            expect(row2.getCell(20).value).toBe('Đã khóa sổ điểm');
        });
    });
});
