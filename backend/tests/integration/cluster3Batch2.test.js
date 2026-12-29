process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key';
const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../../src/config/database', () => ({
    user: { findUnique: jest.fn() },
    semester: { findUnique: jest.fn() },
    council: { findUnique: jest.fn() },
    topicRegistration: { findMany: jest.fn() },
    councilMeetingMinutes: {
        upsert: jest.fn(),
        update: jest.fn(),
    },
    administrativeDecision: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
    },
    auditLog: { create: jest.fn().mockResolvedValue({ id: 1 }) },
    academicDelegation: { findMany: jest.fn().mockResolvedValue([]) },
    councilMember: { findMany: jest.fn().mockResolvedValue([]) },
    $queryRaw: jest.fn().mockResolvedValue([]),
}));

const prisma = require('../../src/config/database');
const app = require('../../src/app');
const { DEFAULT_GROUPS } = require('../../src/constants/permissions');

const makeToken = (user) => jwt.sign(
    { userId: user.id, role: user.role, email: user.email, permissionVersion: 1 },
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
                permissions: (permissions || []).map((code) => ({ permission: { code } })),
            },
        },
    ],
});

const groupPerms = (code) => DEFAULT_GROUPS.find((g) => g.code === code)?.permissions || [];

const ADMIN_USER = buildUser({ id: 1, role: 'ADMIN', groupCode: 'QUAN_TRI_VIEN', permissions: groupPerms('QUAN_TRI_VIEN') });
const DEAN_USER = buildUser({ id: 2, role: 'LECTURER', groupCode: 'GIAM_DOC_CHUONG_TRINH', permissions: groupPerms('GIAM_DOC_CHUONG_TRINH') });
const THU_KY_USER = buildUser({ id: 3, role: 'LECTURER', groupCode: 'THU_KY', permissions: groupPerms('THU_KY') });
const SECRETARY_USER = buildUser({ id: 4, role: 'LECTURER', groupCode: 'LECTURER_BASE', permissions: [] });
const STUDENT_USER = buildUser({ id: 5, role: 'STUDENT', groupCode: 'SYSTEM_STUDENT_BASE', permissions: groupPerms('SYSTEM_STUDENT_BASE') });
const REVIEWER_USER = buildUser({ id: 6, role: 'LECTURER', groupCode: 'LECTURER_BASE', permissions: [] });
const OUTLINE_MANAGER_USER = buildUser({ id: 7, role: 'LECTURER', groupCode: 'OUTLINE_MANAGER', permissions: ['OUTLINE_COUNCIL_MANAGE'] });

const USERS_BY_ID = {
    1: ADMIN_USER,
    2: DEAN_USER,
    3: THU_KY_USER,
    4: SECRETARY_USER,
    5: STUDENT_USER,
    6: REVIEWER_USER,
    7: OUTLINE_MANAGER_USER,
};

beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findUnique.mockImplementation(({ where }) => Promise.resolve(USERS_BY_ID[where.id] || null));
    prisma.academicDelegation.findMany.mockResolvedValue([]);
});

describe('Cluster 3 Batch 2: 3C Council Meeting Minutes & 3D Administrative Decisions', () => {
    test('3C: Secretary saves minutes, confirms post-defense revision, Chair/Dean approves; Student gets 403', async () => {
        const councilPayload = {
            id: 12,
            name: 'HĐ Bảo vệ CNTT-01',
            councilType: 'DEFENSE_COUNCIL',
            location: 'B204',
            defenseDate: new Date('2026-12-20T08:00:00Z'),
            semester: { id: 2, code: 'HK1-2026', name: 'HK1 2026' },
            members: [
                { id: 1, lecturerId: 4, roleInCouncil: 'SECRETARY', isActive: true, lecturer: { id: 4, fullName: 'Thư ký' } },
                { id: 2, lecturerId: 2, roleInCouncil: 'CHAIRMAN', isActive: true, lecturer: { id: 2, fullName: 'Chủ tịch' } },
            ],
            outlineRegistrations: [],
            defenseRegistrations: [
                { id: 101, student: { id: 5, fullName: 'SV An', code: 'SV001' }, topic: { id: 11, title: 'Đề tài AI' } },
            ],
            meetingMinutes: null,
        };

        prisma.council.findUnique.mockResolvedValue(councilPayload);

        // Student cannot view council minutes
        const stuRes = await request(app)
            .get('/api/councils/12/minutes')
            .set('Authorization', `Bearer ${makeToken(STUDENT_USER)}`);
        expect(stuRes.status).toBe(403);

        // Secretary views & saves minutes
        const getRes = await request(app)
            .get('/api/councils/12/minutes')
            .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`);
        expect(getRes.status).toBe(200);
        expect(getRes.body.data.council.name).toBe('HĐ Bảo vệ CNTT-01');

        prisma.councilMeetingMinutes.upsert.mockResolvedValue({
            id: 51,
            councilId: 12,
            summaryText: 'Hội đồng đã tiến hành đánh giá 01 sinh viên đúng quy chế.',
            postDefenseRevisions: [
                { registrationId: 101, studentName: 'SV An', requirement: 'Bổ sung biểu đồ thực nghiệm', confirmed: false },
            ],
        });

        const putRes = await request(app)
            .put('/api/councils/12/minutes')
            .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
            .send({
                location: 'Phòng B204',
                summaryText: 'Hội đồng đã tiến hành đánh giá 01 sinh viên đúng quy chế.',
                conclusionsText: 'Đề nghị công nhận đạt sau khi chỉnh sửa.',
                postDefenseRevisions: [
                    { registrationId: 101, studentName: 'SV An', requirement: 'Bổ sung biểu đồ thực nghiệm', confirmed: false },
                ],
            });
        expect(putRes.status).toBe(200);
        expect(putRes.body.data.id).toBe(51);

        // Confirm post-defense revision
        prisma.council.findUnique.mockResolvedValue({
            ...councilPayload,
            meetingMinutes: {
                id: 51,
                councilId: 12,
                postDefenseRevisions: [
                    { registrationId: 101, studentName: 'SV An', requirement: 'Bổ sung biểu đồ thực nghiệm', confirmed: false },
                ],
            },
        });
        prisma.councilMeetingMinutes.update.mockResolvedValue({
            id: 51,
            councilId: 12,
            postDefenseRevisions: [
                { registrationId: 101, studentName: 'SV An', requirement: 'Bổ sung biểu đồ thực nghiệm', confirmed: true },
            ],
        });

        const revRes = await request(app)
            .post('/api/councils/12/minutes/revisions/101/confirm')
            .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
            .send({ note: 'Đã kiểm tra bản sửa.' });
        expect(revRes.status).toBe(200);
        expect(revRes.body.data.postDefenseRevisions[0].confirmed).toBe(true);

        // Chairman approves minutes
        prisma.councilMeetingMinutes.update.mockResolvedValue({
            id: 51,
            councilId: 12,
            chairApprovedAt: new Date(),
            chairApprovedById: 2,
        });
        const approveRes = await request(app)
            .post('/api/councils/12/minutes/approve')
            .set('Authorization', `Bearer ${makeToken(DEAN_USER)}`);
        expect(approveRes.status).toBe(200);
        expect(approveRes.body.data.chairApprovedById).toBe(2);
    });

    test('3C-Security: permissions per role, cross-type RBAC 403, approved 409, foreign registrationId 403, completed semester 409', async () => {
        const baseCouncil = {
            id: 12,
            name: 'HĐ Bảo vệ CNTT-01',
            councilType: 'DEFENSE_COUNCIL',
            location: 'B204',
            defenseDate: new Date('2026-12-20T08:00:00Z'),
            semester: { id: 2, code: 'HK1-2026', name: 'HK1 2026', status: 'IN_PROGRESS' },
            members: [
                { id: 1, lecturerId: 4, roleInCouncil: 'SECRETARY', isActive: true, lecturer: { id: 4, fullName: 'Thư ký' } },
                { id: 2, lecturerId: 2, roleInCouncil: 'CHAIRMAN', isActive: true, lecturer: { id: 2, fullName: 'Chủ tịch' } },
                { id: 3, lecturerId: 6, roleInCouncil: 'REVIEWER', isActive: true, lecturer: { id: 6, fullName: 'Phản biện' } },
            ],
            outlineRegistrations: [],
            defenseRegistrations: [
                { id: 101, student: { id: 5, fullName: 'SV An', code: 'SV001' }, topic: { id: 11, title: 'Đề tài AI' } },
            ],
            meetingMinutes: null,
        };

        prisma.council.findUnique.mockResolvedValue(baseCouncil);

        // 1. Permissions by role
        const secGet = await request(app)
            .get('/api/councils/12/minutes')
            .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`);
        expect(secGet.status).toBe(200);
        expect(secGet.body.data.permissions).toMatchObject({
            canView: true,
            canEdit: true,
            canApprove: false,
            myRoleInCouncil: 'SECRETARY',
        });

        const chairGet = await request(app)
            .get('/api/councils/12/minutes')
            .set('Authorization', `Bearer ${makeToken(DEAN_USER)}`);
        expect(chairGet.status).toBe(200);
        expect(chairGet.body.data.permissions).toMatchObject({
            canView: true,
            canEdit: true,
            canApprove: true,
            myRoleInCouncil: 'CHAIRMAN',
        });

        const revGet = await request(app)
            .get('/api/councils/12/minutes')
            .set('Authorization', `Bearer ${makeToken(REVIEWER_USER)}`);
        expect(revGet.status).toBe(200);
        expect(revGet.body.data.permissions).toMatchObject({
            canView: true,
            canEdit: false,
            canApprove: false,
            myRoleInCouncil: 'REVIEWER',
        });

        // 2. Cross-council-type RBAC: OUTLINE_COUNCIL_MANAGE cannot edit DEFENSE_COUNCIL minutes
        const crossTypePut = await request(app)
            .put('/api/councils/12/minutes')
            .set('Authorization', `Bearer ${makeToken(OUTLINE_MANAGER_USER)}`)
            .send({ summaryText: 'Nội dung biên bản thử nghiệm vượt quyền.' });
        expect(crossTypePut.status).toBe(403);

        // 3. Foreign registrationId in postDefenseRevisions -> 403
        const foreignRevPut = await request(app)
            .put('/api/councils/12/minutes')
            .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
            .send({
                summaryText: 'Hội đồng đã tiến hành đánh giá 01 sinh viên đúng quy chế.',
                postDefenseRevisions: [
                    { registrationId: 999, studentName: 'Fake', requirement: 'Sửa nội dung' },
                ],
            });
        expect(foreignRevPut.status).toBe(403);

        // 4. Server-authoritative studentName/studentCode/topicTitle (ignore client-spoofed values)
        prisma.councilMeetingMinutes.upsert.mockImplementation(async ({ create }) => ({ id: 52, ...create }));
        const validRevPut = await request(app)
            .put('/api/councils/12/minutes')
            .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
            .send({
                summaryText: 'Hội đồng đã tiến hành đánh giá 01 sinh viên đúng quy chế.',
                postDefenseRevisions: [
                    {
                        registrationId: 101,
                        studentName: 'SPOOFED NAME',
                        studentCode: 'SPOOFED_CODE',
                        topicTitle: 'SPOOFED TOPIC',
                        requirement: 'Cập nhật phụ lục kiểm thử',
                    },
                ],
            });
        expect(validRevPut.status).toBe(200);
        expect(validRevPut.body.data.postDefenseRevisions[0]).toMatchObject({
            registrationId: 101,
            studentName: 'SV An',
            studentCode: 'SV001',
            topicTitle: 'Đề tài AI',
            requirement: 'Cập nhật phụ lục kiểm thử',
        });

        // 5. Already chair-approved -> PUT returns 409 and POST approve returns 409
        prisma.council.findUnique.mockResolvedValue({
            ...baseCouncil,
            meetingMinutes: {
                id: 52,
                councilId: 12,
                chairApprovedAt: new Date('2026-12-20T10:00:00Z'),
                chairApprovedById: 2,
                postDefenseRevisions: [],
            },
        });
        const approvedPut = await request(app)
            .put('/api/councils/12/minutes')
            .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
            .send({ summaryText: 'Thử sửa lại biên bản đã được Chủ tịch ký duyệt.' });
        expect(approvedPut.status).toBe(409);

        const approvedAgain = await request(app)
            .post('/api/councils/12/minutes/approve')
            .set('Authorization', `Bearer ${makeToken(DEAN_USER)}`);
        expect(approvedAgain.status).toBe(409);

        // 6. Completed semester -> 409
        prisma.council.findUnique.mockResolvedValue({
            ...baseCouncil,
            semester: { id: 2, code: 'HK1-2026', name: 'HK1 2026', status: 'COMPLETED' },
            meetingMinutes: { id: 52, councilId: 12, chairApprovedAt: null, postDefenseRevisions: [] },
        });
        const completedPut = await request(app)
            .put('/api/councils/12/minutes')
            .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
            .send({ summaryText: 'Thử sửa biên bản khi học kỳ đã đóng COMPLETED.' });
        expect(completedPut.status).toBe(409);
    });

    test('3D: THU_KY (Thư ký) issues & revokes AdministrativeDecision; GIAM_DOC_CHUONG_TRINH & QUAN_TRI_VIEN get 403', async () => {
        const payload = {
            semesterId: 2,
            councilId: 12,
            decisionType: 'COUNCIL_ESTABLISHMENT',
            decisionNumber: '156/QĐ-VCN',
            title: 'Về việc thành lập Hội đồng bảo vệ ĐATN đợt HK1 2026',
            signerName: 'TS. Nguyễn Văn Hiệu Trưởng',
            signerTitle: 'HIỆU TRƯỞNG',
        };

        // GIAM_DOC_CHUONG_TRINH & QUAN_TRI_VIEN blocked (403)
        const deanBlockedRes = await request(app)
            .post('/api/administrative-decisions')
            .set('Authorization', `Bearer ${makeToken(DEAN_USER)}`)
            .send(payload);
        expect(deanBlockedRes.status).toBe(403);

        const adminRes = await request(app)
            .post('/api/administrative-decisions')
            .set('Authorization', `Bearer ${makeToken(ADMIN_USER)}`)
            .send(payload);
        expect(adminRes.status).toBe(403);

        // THU_KY issues COUNCIL_ESTABLISHMENT
        prisma.administrativeDecision.findUnique.mockResolvedValueOnce(null);
        prisma.semester.findUnique.mockResolvedValue({ id: 2, code: 'HK1-2026', name: 'HK1 2026' });
        prisma.council.findUnique.mockResolvedValue({
            id: 12,
            name: 'HĐ Bảo vệ CNTT-01',
            councilType: 'DEFENSE_COUNCIL',
            location: 'B204',
            defenseDate: new Date('2026-12-20T08:00:00Z'),
            members: [
                { lecturerId: 2, roleInCouncil: 'CHAIRMAN', lecturer: { fullName: 'PGS.TS Nguyễn Văn A', code: 'GV01', department: 'CNTT' } },
            ],
            outlineRegistrations: [],
            defenseRegistrations: [
                { id: 101, student: { code: 'SV001', fullName: 'Trần Văn An' }, topic: { title: 'Đề tài AI' } },
            ],
        });
        prisma.administrativeDecision.create.mockResolvedValue({
            id: 801,
            decisionNumber: '156/QĐ-VCN',
            decisionType: 'COUNCIL_ESTABLISHMENT',
            status: 'ISSUED',
            bodySnapshot: { kind: 'COUNCIL_ESTABLISHMENT', councilName: 'HĐ Bảo vệ CNTT-01', studentCount: 1 },
        });

        const secretaryIssue1 = await request(app)
            .post('/api/administrative-decisions')
            .set('Authorization', `Bearer ${makeToken(THU_KY_USER)}`)
            .send(payload);
        expect(secretaryIssue1.status).toBe(201);
        expect(secretaryIssue1.body.data.decisionNumber).toBe('156/QĐ-VCN');

        // THU_KY issues GRADUATION_RESULT_RECOGNITION
        prisma.administrativeDecision.findUnique.mockResolvedValueOnce(null);
        prisma.topicRegistration.findMany.mockResolvedValue([
            {
                id: 101,
                student: { code: 'SV001', fullName: 'Trần Văn An' },
                topic: { title: 'Đề tài AI', mentor: { fullName: 'TS. Bình' } },
                defenseCouncil: { name: 'HĐ Bảo vệ CNTT-01' },
                defenseResult: { finalScore: 8.8, roundedFinalScore: 8.8 },
            },
        ]);
        prisma.administrativeDecision.create.mockResolvedValue({
            id: 802,
            decisionNumber: '157/QĐ-VCN',
            decisionType: 'GRADUATION_RESULT_RECOGNITION',
            status: 'ISSUED',
            bodySnapshot: { kind: 'GRADUATION_RESULT_RECOGNITION', passedCount: 1 },
        });

        const secretaryIssue2 = await request(app)
            .post('/api/administrative-decisions')
            .set('Authorization', `Bearer ${makeToken(THU_KY_USER)}`)
            .send({
                semesterId: 2,
                decisionType: 'GRADUATION_RESULT_RECOGNITION',
                decisionNumber: '157/QĐ-VCN',
                title: 'Về việc công nhận kết quả bảo vệ ĐATN đợt HK1 2026',
                signerName: 'TS. Nguyễn Văn Hiệu Trưởng',
                signerTitle: 'HIỆU TRƯỞNG',
            });
        expect(secretaryIssue2.status).toBe(201);
        expect(secretaryIssue2.body.data.decisionType).toBe('GRADUATION_RESULT_RECOGNITION');

        // THU_KY revokes decision
        prisma.administrativeDecision.findUnique.mockResolvedValueOnce({ id: 801, status: 'ISSUED' });
        prisma.administrativeDecision.update.mockResolvedValue({
            id: 801,
            status: 'REVOKED',
            revokeReason: 'Điều chỉnh danh sách thành viên hội đồng',
        });

        const revokeRes = await request(app)
            .post('/api/administrative-decisions/801/revoke')
            .set('Authorization', `Bearer ${makeToken(THU_KY_USER)}`)
            .send({ revokeReason: 'Điều chỉnh danh sách thành viên hội đồng' });
        expect(revokeRes.status).toBe(200);
        expect(revokeRes.body.data.status).toBe('REVOKED');
    });
});

