process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-program-director-secret';

const mockPrisma = {
    user: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        count: jest.fn(),
    },
    permissionGroup: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
    },
    userPermissionGroup: {
        findMany: jest.fn(),
        deleteMany: jest.fn(),
        createMany: jest.fn(),
    },
    semester: {
        findUnique: jest.fn(),
    },
    topicRegistration: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
    },
    administrativeDecision: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
    },
    topicAssignmentDecision: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
    },
    topicAssignmentDecisionItem: {
        findUnique: jest.fn(),
        create: jest.fn(),
    },
    storedAsset: {
        findUnique: jest.fn(),
    },
    auditLog: {
        create: jest.fn().mockResolvedValue({ id: 1 }),
    },
    academicDelegation: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
    },
    councilMember: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
    $transaction: jest.fn((cb) => cb(mockPrisma)),
};

const mockAuditLog = jest.fn().mockResolvedValue(undefined);

jest.mock('../../src/config/database', () => mockPrisma);
jest.mock('../../src/services/auditLogService', () => ({
    auditLog: mockAuditLog,
}));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../../src/app');
const { DEFAULT_GROUPS } = require('../../src/constants/permissions');
const { validateAcademicScope } = require('../../src/services/academicScopeService');
const { storedAssetService } = require('../../src/services/storedAssetService');

const buildGroupRecord = (id, code) => {
    const def = DEFAULT_GROUPS.find((g) => g.code === code);
    return {
        id,
        code,
        name: def?.name || code,
        description: def?.description || code,
        isSystem: true,
        permissions: (def?.permissions || []).map((permCode) => ({
            permission: { code: permCode },
        })),
    };
};

const GROUPS = {
    GVHD: buildGroupRecord(1, 'GVHD'),
    GIAM_DOC_CHUONG_TRINH: buildGroupRecord(2, 'GIAM_DOC_CHUONG_TRINH'),
    THU_KY: buildGroupRecord(3, 'THU_KY'),
    QUAN_TRI_VIEN: buildGroupRecord(4, 'QUAN_TRI_VIEN'),
};

const makeUser = ({ id, role = 'LECTURER', code, fullName, department, groupCodes = [] }) => ({
    id,
    role,
    code,
    fullName,
    email: `${code.toLowerCase()}@tdmu.edu.vn`,
    department,
    isActive: true,
    permissionVersion: 1,
    councilMembers: [],
    permissionGroups: groupCodes.map((gc) => ({ permissionGroup: GROUPS[gc] })),
});

const makeToken = (user) => jwt.sign(
    { userId: user.id, role: user.role, email: user.email, permissionVersion: 1 },
    process.env.JWT_SECRET,
    { expiresIn: '1h' },
);

describe('Program Director (2 GĐCT equal authority, unique per department) & Secretary separation', () => {
    let directorCntt;
    let candidateHttt;
    let candidateCntt2;
    let candidateNoDept;
    let secretaryUser;
    let usersById;

    beforeEach(() => {
        jest.clearAllMocks();
        mockPrisma.$transaction.mockImplementation((cb) => cb(mockPrisma));

        directorCntt = makeUser({
            id: 101,
            code: 'GV_GDCT_CNTT',
            fullName: 'TS. Trần Minh CNTT',
            department: 'Công Nghệ Thông Tin',
            groupCodes: ['GIAM_DOC_CHUONG_TRINH'],
        });
        candidateHttt = makeUser({
            id: 102,
            code: 'GV_GDCT_HTTT',
            fullName: 'TS. Nguyễn Văn HTTT',
            department: 'Hệ thống Thông tin',
            groupCodes: ['GVHD'],
        });
        candidateCntt2 = makeUser({
            id: 103,
            code: 'GV_CNTT_02',
            fullName: 'ThS. Lê Thị CNTT',
            department: 'Công Nghệ Thông Tin',
            groupCodes: ['GVHD'],
        });
        candidateNoDept = makeUser({
            id: 104,
            code: 'GV_NODEPT',
            fullName: 'ThS. Chưa Có Ngành',
            department: null,
            groupCodes: ['GVHD'],
        });
        secretaryUser = makeUser({
            id: 105,
            code: 'TK_VIEN_01',
            fullName: 'Nguyễn Thị Thư Ký',
            department: 'Công Nghệ Thông Tin',
            groupCodes: ['THU_KY'],
        });

        usersById = {
            101: directorCntt,
            102: candidateHttt,
            103: candidateCntt2,
            104: candidateNoDept,
            105: secretaryUser,
        };

        mockPrisma.user.findUnique.mockImplementation(async ({ where }) => usersById[where.id] || null);
        mockPrisma.user.count.mockResolvedValue(1);
        mockPrisma.user.updateMany.mockResolvedValue({ count: 1 });
        mockPrisma.userPermissionGroup.deleteMany.mockResolvedValue({ count: 1 });
        mockPrisma.userPermissionGroup.createMany.mockResolvedValue({ count: 1 });
        mockPrisma.permissionGroup.findMany.mockImplementation(async ({ where } = {}) => {
            const all = Object.values(GROUPS);
            if (where?.id?.in) return all.filter((g) => where.id.in.includes(g.id));
            return all;
        });
    });

    describe('1. Unique Program Director per department & equal authority', () => {
        test('allows assigning a 2nd Program Director for a different department and writes detailed AuditLog', async () => {
            mockPrisma.user.findMany.mockResolvedValue([directorCntt]);

            const res = await request(app)
                .post(`/api/users/${candidateHttt.id}/permission-groups`)
                .set('Authorization', `Bearer ${makeToken(directorCntt)}`)
                .send({ groupIds: [GROUPS.GIAM_DOC_CHUONG_TRINH.id] });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(mockAuditLog).toHaveBeenCalledWith(
                directorCntt.id,
                'SET_USER_PERMISSION_GROUPS',
                'User',
                candidateHttt.id,
                expect.objectContaining({
                    addedGroupCodes: ['GIAM_DOC_CHUONG_TRINH'],
                    removedGroupCodes: ['GVHD'],
                    department: 'Hệ thống Thông tin',
                }),
                null,
            );
        });

        test('isolates Program Directors across departments (blocks cross-department scope) while granting DIRECT_DEPARTMENT to own department', async () => {
            const directorHttt = makeUser({
                id: 102,
                code: 'GV_GDCT_HTTT',
                fullName: 'TS. Nguyễn Văn HTTT',
                department: 'Hệ thống Thông tin',
                groupCodes: ['GIAM_DOC_CHUONG_TRINH'],
            });
            const fakeTx = {
                user: {
                    findUnique: jest.fn(async ({ where }) => {
                        if (where.id === 101) return directorCntt;
                        if (where.id === 102) return directorHttt;
                        if (where.id === 105) return secretaryUser;
                        return null;
                    }),
                },
                topicRegistration: {
                    findUnique: jest.fn().mockResolvedValue({
                        id: 500,
                        semesterId: 1,
                        topic: { mentor: { department: 'Công Nghệ Thông Tin' } },
                    }),
                },
                academicDelegation: {
                    findFirst: jest.fn().mockResolvedValue(null),
                },
            };

            const scopeCntt = await validateAcademicScope(fakeTx, {
                actorId: 101,
                registrationId: 500,
                capabilityCode: 'TOPIC_REVIEW',
            });
            expect(scopeCntt.grantedVia).toBe('DIRECT_DEPARTMENT');

            await expect(
                validateAcademicScope(fakeTx, {
                    actorId: 102,
                    registrationId: 500,
                    capabilityCode: 'TOPIC_REVIEW',
                }),
            ).rejects.toMatchObject({ statusCode: 403, code: 'DELEGATION_SCOPE_MISMATCH' });

            const scopeSecretary = await validateAcademicScope(fakeTx, {
                actorId: 105,
                registrationId: 500,
                capabilityCode: 'BM02_REVIEW',
            });
            expect(scopeSecretary.grantedVia).toBe('DIRECT_DEPARTMENT');
        });

        test('blocks Program Director from assigning academic group to an ADMIN account (400)', async () => {
            const adminUser = makeUser({
                id: 190,
                role: 'ADMIN',
                code: 'AD_001',
                fullName: 'Quản trị viên Hệ thống',
                department: 'Công Nghệ Thông Tin',
                groupCodes: ['QUAN_TRI_VIEN'],
            });
            usersById[190] = adminUser;

            const res = await request(app)
                .post(`/api/users/${adminUser.id}/permission-groups`)
                .set('Authorization', `Bearer ${makeToken(directorCntt)}`)
                .send({ groupIds: [GROUPS.QUAN_TRI_VIEN.id, GROUPS.GVHD.id] });

            expect(res.status).toBe(400);
            expect(res.body.error || res.body.code).toBe('ACADEMIC_GROUP_REQUIRES_LECTURER_ROLE');
        });

        test('blocks Program Director of CNTT from modifying or revoking groups of Program Director of HTTT (403)', async () => {
            const directorHttt = makeUser({
                id: 102,
                code: 'GV_GDCT_HTTT',
                fullName: 'TS. Nguyễn Văn HTTT',
                department: 'Hệ thống Thông tin',
                groupCodes: ['GIAM_DOC_CHUONG_TRINH'],
            });
            usersById[102] = directorHttt;

            const res = await request(app)
                .post(`/api/users/${directorHttt.id}/permission-groups`)
                .set('Authorization', `Bearer ${makeToken(directorCntt)}`)
                .send({ groupIds: [GROUPS.GVHD.id] });

            expect(res.status).toBe(403);
            expect(res.body.error || res.body.code).toBe('CANNOT_MODIFY_PEER_PROGRAM_DIRECTOR');
        });

        test('blocks assigning a 2nd Program Director for the same department with 409', async () => {
            mockPrisma.user.findMany.mockResolvedValue([directorCntt]);

            const res = await request(app)
                .post(`/api/users/${candidateCntt2.id}/permission-groups`)
                .set('Authorization', `Bearer ${makeToken(directorCntt)}`)
                .send({ groupIds: [GROUPS.GIAM_DOC_CHUONG_TRINH.id] });

            expect(res.status).toBe(409);
            expect(res.body.error || res.body.code).toBe('DUPLICATE_PROGRAM_DIRECTOR_FOR_DEPARTMENT');
            expect(res.body.message).toContain(directorCntt.fullName);
        });

        test('blocks assigning Program Director when target user has no department (400)', async () => {
            mockPrisma.user.findMany.mockResolvedValue([directorCntt]);

            const res = await request(app)
                .post(`/api/users/${candidateNoDept.id}/permission-groups`)
                .set('Authorization', `Bearer ${makeToken(directorCntt)}`)
                .send({ groupIds: [GROUPS.GIAM_DOC_CHUONG_TRINH.id] });

            expect(res.status).toBe(400);
            expect(res.body.error || res.body.code).toBe('PROGRAM_DIRECTOR_DEPARTMENT_REQUIRED');
        });

        test('blocks changing an existing Program Director department via PUT /api/users/:id if it conflicts (409)', async () => {
            const directorHttt = makeUser({
                id: 102,
                code: 'GV_GDCT_HTTT',
                fullName: 'TS. Nguyễn Văn HTTT',
                department: 'Hệ thống Thông tin',
                groupCodes: ['GIAM_DOC_CHUONG_TRINH'],
            });
            usersById[102] = directorHttt;
            // Give directorCntt USER_MANAGE + PERMISSION_ASSIGN_ACADEMIC for updateUser route check
            const superDirector = makeUser({
                id: 199,
                code: 'GV_SUPER',
                fullName: 'Super GĐCT',
                department: 'Khoa học máy tính',
                groupCodes: ['GIAM_DOC_CHUONG_TRINH', 'QUAN_TRI_VIEN'],
            });
            usersById[199] = superDirector;
            mockPrisma.user.findMany.mockResolvedValue([directorCntt]);

            const res = await request(app)
                .put(`/api/users/${directorHttt.id}`)
                .set('Authorization', `Bearer ${makeToken(superDirector)}`)
                .send({ department: 'Công Nghệ Thông Tin' });

            expect(res.status).toBe(409);
            expect(res.body.error || res.body.code).toBe('DUPLICATE_PROGRAM_DIRECTOR_FOR_DEPARTMENT');
        });
    });

    describe('2. Secretary (THU_KY) separation from GVHD / GIAM_DOC_CHUONG_TRINH', () => {
        test('blocks combining THU_KY with GVHD (400)', async () => {
            const res = await request(app)
                .post(`/api/users/${candidateCntt2.id}/permission-groups`)
                .set('Authorization', `Bearer ${makeToken(directorCntt)}`)
                .send({ groupIds: [GROUPS.THU_KY.id, GROUPS.GVHD.id] });

            expect(res.status).toBe(400);
            expect(res.body.error || res.body.code).toBe('SECRETARY_CANNOT_BE_MENTOR_OR_DIRECTOR');
        });

        test('blocks combining THU_KY with GIAM_DOC_CHUONG_TRINH (400)', async () => {
            const res = await request(app)
                .post(`/api/users/${candidateHttt.id}/permission-groups`)
                .set('Authorization', `Bearer ${makeToken(directorCntt)}`)
                .send({ groupIds: [GROUPS.THU_KY.id, GROUPS.GIAM_DOC_CHUONG_TRINH.id] });

            expect(res.status).toBe(400);
            expect(res.body.error || res.body.code).toBe('SECRETARY_CANNOT_BE_MENTOR_OR_DIRECTOR');
        });
    });

    describe('3. School-level decisions & PDF scan authority belong ONLY to Secretary (THU_KY)', () => {
        test('blocks Program Director (403) from issuing administrative decisions and uploading ASSIGNMENT_DECISION scan', async () => {
            const res = await request(app)
                .post('/api/administrative-decisions')
                .set('Authorization', `Bearer ${makeToken(directorCntt)}`)
                .send({
                    semesterId: 1,
                    decisionType: 'DEFENSE_ELIGIBILITY',
                    title: 'Quyết định danh sách sinh viên đủ điều kiện bảo vệ HK1',
                    signerName: 'TS. Nguyễn Văn Hiệu Trưởng',
                });

            expect(res.status).toBe(403);

            await expect(
                storedAssetService._assertIngestAuthorization({
                    documentType: 'ASSIGNMENT_DECISION',
                    resourceContext: {},
                    actor: {
                        id: directorCntt.id,
                        role: directorCntt.role,
                        permissions: GROUPS.GIAM_DOC_CHUONG_TRINH.permissions.map((p) => p.permission.code),
                    },
                }),
            ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
        });

        test('allows Secretary to upload ASSIGNMENT_DECISION scan and requires signerName for DEFENSE_ELIGIBILITY', async () => {
            await expect(
                storedAssetService._assertIngestAuthorization({
                    documentType: 'ASSIGNMENT_DECISION',
                    resourceContext: {},
                    actor: {
                        id: secretaryUser.id,
                        role: secretaryUser.role,
                        permissions: GROUPS.THU_KY.permissions.map((p) => p.permission.code),
                    },
                }),
            ).resolves.toBeUndefined();

            mockPrisma.administrativeDecision.findMany.mockResolvedValue([]);
            mockPrisma.administrativeDecision.findUnique.mockResolvedValue(null);
            mockPrisma.semester.findUnique.mockResolvedValue({ id: 1, code: 'HK1-2627', name: 'HK1 2026-2027' });

            // Missing signerName -> 400
            const missingSignerRes = await request(app)
                .post('/api/administrative-decisions')
                .set('Authorization', `Bearer ${makeToken(secretaryUser)}`)
                .send({
                    semesterId: 1,
                    decisionType: 'DEFENSE_ELIGIBILITY',
                    title: 'Quyết định danh sách sinh viên đủ điều kiện bảo vệ HK1',
                });
            expect(missingSignerRes.status).toBe(400);

            // With signerName -> 201 + DEFENSE_ELIGIBILITY snapshot + QĐ-ĐKBV number
            mockPrisma.topicRegistration.findMany.mockResolvedValue([
                {
                    id: 901,
                    status: 'DEFENSE_ELIGIBLE',
                    adjustedTitle: null,
                    student: {
                        id: 2001,
                        code: '2224802010001',
                        fullName: 'Nguyễn Văn A',
                        department: 'Công Nghệ Thông Tin',
                        studentProfile: { className: 'D22CNTT01', major: 'Công Nghệ Thông Tin' },
                    },
                    topic: {
                        id: 301,
                        title: 'Hệ thống quản lý đồ án',
                        mentor: { fullName: 'TS. Trần Minh CNTT', department: 'Công Nghệ Thông Tin' },
                    },
                    bm04Evaluation: { conclusion: 'AGREED_FOR_DEFENSE', isLocked: true },
                },
            ]);
            mockPrisma.administrativeDecision.create.mockImplementation(async ({ data }) => ({
                id: 77,
                ...data,
                semester: { id: 1, code: 'HK1-2627', name: 'HK1 2026-2027' },
                council: null,
                issuedBy: { id: secretaryUser.id, fullName: secretaryUser.fullName, code: secretaryUser.code },
                revokedBy: null,
                signedPdfAsset: null,
            }));

            const okRes = await request(app)
                .post('/api/administrative-decisions')
                .set('Authorization', `Bearer ${makeToken(secretaryUser)}`)
                .send({
                    semesterId: 1,
                    decisionType: 'DEFENSE_ELIGIBILITY',
                    title: 'Quyết định danh sách sinh viên đủ điều kiện bảo vệ HK1',
                    signerName: 'TS. Nguyễn Văn Hiệu Trưởng',
                    signerTitle: 'KT. HIỆU TRƯỞNG - PHÓ HIỆU TRƯỞNG',
                    signedDate: '2026-12-20T00:00:00.000Z',
                });

            expect(okRes.status).toBe(201);
            expect(okRes.body.data.decisionNumber).toBe('001/QĐ-ĐKBV-2026');
            expect(okRes.body.data.signerTitle).toBe('KT. HIỆU TRƯỞNG - PHÓ HIỆU TRƯỞNG');
            expect(okRes.body.data.signerName).toBe('TS. Nguyễn Văn Hiệu Trưởng');
            expect(okRes.body.data.bodySnapshot).toMatchObject({
                kind: 'DEFENSE_ELIGIBILITY',
                semesterCode: 'HK1-2627',
                totalStudents: 1,
            });
            expect(okRes.body.data.bodySnapshot.students[0]).toMatchObject({
                studentCode: '2224802010001',
                fullName: 'Nguyễn Văn A',
                className: 'D22CNTT01',
                department: 'Công Nghệ Thông Tin',
                bm04Decision: 'AGREED_FOR_DEFENSE',
            });
        });

        test('allows Secretary (and blocks GĐCT) on /api/topic-decisions with signerName, signerTitle, and items[].department', async () => {
            const blockedRes = await request(app)
                .post('/api/topic-decisions')
                .set('Authorization', `Bearer ${makeToken(directorCntt)}`)
                .send({
                    semesterId: 1,
                    decisionNumber: '01/QĐ-ĐHTDM',
                    registrationIds: [901],
                });
            expect(blockedRes.status).toBe(403);

            mockPrisma.topicAssignmentDecision.findUnique.mockResolvedValue({
                id: 55,
                semesterId: 1,
                decisionNumber: '01/QĐ-ĐHTDM',
                status: 'PUBLISHED',
                signerName: 'TS. Nguyễn Văn Hiệu Trưởng',
                signerTitle: 'HIỆU TRƯỞNG',
                assetId: 'asset-qd-01',
                fileUrl: '/uploads/qd-01.pdf',
                fileName: 'qd-01.pdf',
                decisionPublishedAt: new Date('2026-12-20T00:00:00.000Z'),
                semester: { id: 1, code: 'HK1-2627', name: 'HK1' },
                issuedBy: { id: secretaryUser.id, fullName: secretaryUser.fullName, code: secretaryUser.code },
                items: [
                    {
                        id: 1,
                        registrationId: 901,
                        studentCodeSnapshot: '2224802010001',
                        studentNameSnapshot: 'Nguyễn Văn A',
                        approvedTitleSnapshot: 'Đề tài A',
                        mentorNameSnapshot: 'TS. Trần Minh CNTT',
                        registration: {
                            id: 901,
                            studentId: 2001,
                            status: 'DECISION_ISSUED',
                            student: {
                                id: 2001,
                                fullName: 'Nguyễn Văn A',
                                code: '2224802010001',
                                department: 'Công Nghệ Thông Tin',
                                studentProfile: { className: 'D22CNTT01', major: 'Công Nghệ Thông Tin' },
                            },
                            topic: {
                                id: 301,
                                title: 'Đề tài A',
                                mentorId: 101,
                                mentor: { id: 101, fullName: 'TS. Trần Minh CNTT', department: 'Công Nghệ Thông Tin' },
                            },
                        },
                    },
                ],
                appendices: [],
            });

            const detailRes = await request(app)
                .get('/api/topic-decisions/55')
                .set('Authorization', `Bearer ${makeToken(secretaryUser)}`);

            expect(detailRes.status).toBe(200);
            expect(detailRes.body.data.signerName).toBe('TS. Nguyễn Văn Hiệu Trưởng');
            expect(detailRes.body.data.signerTitle).toBe('HIỆU TRƯỞNG');
            expect(detailRes.body.data.items[0].department).toBe('Công Nghệ Thông Tin');
        });

        test('allows student/mentor in PUBLISHED TopicAssignmentDecision to download ASSIGNMENT_DECISION PDF, blocks outsiders', async () => {
            const origStorage = storedAssetService.storageAdapter;
            storedAssetService.storageAdapter = {
                createSignedUrl: jest.fn().mockResolvedValue({ signedUrl: 'https://storage.local/signed-qd.pdf' }),
            };
            try {
                mockPrisma.storedAsset.findUnique.mockResolvedValue({
                    id: 'asset-qd-pub-1',
                    bucket: 'HO_SO',
                    objectKey: 'decisions/qd-pub-1.pdf',
                    status: 'ACTIVE',
                    visibility: 'PRIVATE',
                    documentType: 'ASSIGNMENT_DECISION',
                    originalName: 'qd-pub-1.pdf',
                    detectedMime: 'application/pdf',
                    ownerUserId: secretaryUser.id,
                    uploadedById: secretaryUser.id,
                    registrationId: null,
                });

                // Student inside PUBLISHED decision -> allowed
                mockPrisma.topicAssignmentDecision.findFirst.mockResolvedValueOnce({ id: 55 });
                const studentDownload = await storedAssetService.getAssetDownload({
                    assetId: 'asset-qd-pub-1',
                    actor: { id: 2001, role: 'STUDENT', permissions: [] },
                });
                expect(studentDownload.url).toBe('https://storage.local/signed-qd.pdf');

                // Mentor inside PUBLISHED decision -> allowed
                mockPrisma.topicAssignmentDecision.findFirst.mockResolvedValueOnce({ id: 55 });
                const mentorDownload = await storedAssetService.getAssetDownload({
                    assetId: 'asset-qd-pub-1',
                    actor: { id: 103, role: 'LECTURER', permissions: [] },
                });
                expect(mentorDownload.url).toBe('https://storage.local/signed-qd.pdf');

                // Outsider NOT in PUBLISHED decision -> 403
                mockPrisma.topicAssignmentDecision.findFirst.mockResolvedValueOnce(null);
                await expect(
                    storedAssetService.getAssetDownload({
                        assetId: 'asset-qd-pub-1',
                        actor: { id: 9999, role: 'STUDENT', permissions: [] },
                    }),
                ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
            } finally {
                storedAssetService.storageAdapter = origStorage;
            }
        });

        test('allows Secretary to attach signed PDF on PUBLISHED TopicAssignmentDecision via POST /api/topic-decisions/:decisionId/signed-pdf', async () => {
            mockPrisma.topicAssignmentDecision.findUnique.mockResolvedValue({
                id: 55,
                status: 'PUBLISHED',
                assetId: null,
                fileUrl: null,
                fileName: null,
            });
            mockPrisma.storedAsset.findUnique.mockResolvedValue({
                id: 'asset-qd-scan-55',
                status: 'ACTIVE',
                documentType: 'ASSIGNMENT_DECISION',
                ownerUserId: secretaryUser.id,
                uploadedById: secretaryUser.id,
            });
            mockPrisma.topicAssignmentDecision.update.mockResolvedValue({
                id: 55,
                status: 'PUBLISHED',
                assetId: 'asset-qd-scan-55',
                fileUrl: '/api/assets/asset-qd-scan-55/download',
                fileName: 'QD_55_signed.pdf',
            });

            const res = await request(app)
                .post('/api/topic-decisions/55/signed-pdf')
                .set('Authorization', `Bearer ${makeToken(secretaryUser)}`)
                .send({ assetId: 'asset-qd-scan-55', fileName: 'QD_55_signed.pdf' });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.data.assetId).toBe('asset-qd-scan-55');
        });
    });
});
