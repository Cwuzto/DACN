process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key';
const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../../src/config/database', () => ({
    user: { findUnique: jest.fn() },
    semester: { findUnique: jest.fn() },
    council: { findUnique: jest.fn(), findMany: jest.fn() },
    topicRegistration: { findMany: jest.fn() },
    storedAsset: { findUnique: jest.fn() },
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
const { findScheduleWarnings } = require('../../src/controllers/councilController');
const { computeScoreDiscrepancy } = require('../../src/controllers/evaluationController');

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

const DEAN_USER = buildUser({ id: 2, role: 'LECTURER', groupCode: 'GIAM_DOC_CHUONG_TRINH', permissions: groupPerms('GIAM_DOC_CHUONG_TRINH') });
const SECRETARY_USER = buildUser({ id: 3, role: 'LECTURER', groupCode: 'THU_KY', permissions: groupPerms('THU_KY') });

describe('Batch C — Auto decision number, Signed PDF, Room/Slot conflict, Score discrepancy & RBAC', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        prisma.user.findUnique.mockImplementation(({ where }) => {
            if (where?.id === DEAN_USER.id) return Promise.resolve(DEAN_USER);
            if (where?.id === SECRETARY_USER.id) return Promise.resolve(SECRETARY_USER);
            return Promise.resolve(null);
        });
    });

    it('GET /api/administrative-decisions/next-number suggests next sequence number for the year', async () => {
        prisma.administrativeDecision.findMany.mockResolvedValue([
            { decisionNumber: '001/QĐ-VCN-2026' },
            { decisionNumber: '002/QĐ-VCN-2026' },
        ]);

        const res = await request(app)
            .get('/api/administrative-decisions/next-number')
            .query({ semesterId: 1, decisionType: 'COUNCIL_ESTABLISHMENT', signedDate: '2026-12-19T00:00:00.000Z' })
            .set('Authorization', `Bearer ${makeToken(DEAN_USER)}`);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.decisionNumber).toBe('003/QĐ-VCN-2026');
        expect(res.body.data.sequence).toBe(3);
    });

    it('POST /api/administrative-decisions auto-generates decisionNumber when omitted', async () => {
        prisma.administrativeDecision.findMany.mockResolvedValue([
            { decisionNumber: '004/QĐ-VCN-2026' },
        ]);
        prisma.administrativeDecision.findUnique.mockResolvedValue(null);
        prisma.semester.findUnique.mockResolvedValue({ id: 1, code: 'HK1-2627', name: 'HK1 2026-2027' });
        prisma.topicRegistration.findMany.mockResolvedValue([]);
        prisma.administrativeDecision.create.mockImplementation(({ data }) => Promise.resolve({
            id: 99,
            ...data,
            semester: { id: 1, code: 'HK1-2627', name: 'HK1 2026-2027' },
            council: null,
            issuedBy: { id: SECRETARY_USER.id, fullName: SECRETARY_USER.fullName, code: SECRETARY_USER.code },
            revokedBy: null,
            signedPdfAsset: null,
        }));

        const res = await request(app)
            .post('/api/administrative-decisions')
            .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
            .send({
                semesterId: 1,
                decisionType: 'GRADUATION_RESULT_RECOGNITION',
                title: 'Về việc công nhận kết quả tốt nghiệp đợt HK1',
                signedDate: '2026-12-19T00:00:00.000Z',
                signerName: 'TS. Nguyễn Văn Hiệu Trưởng',
                signerTitle: 'HIỆU TRƯỞNG',
            });

        expect(res.status).toBe(201);
        expect(res.body.data.decisionNumber).toBe('005/QĐ-VCN-2026');
    });

    it('POST /api/administrative-decisions/:id/signed-pdf attaches PDF asset and serializes BigInt sizeBytes', async () => {
        prisma.administrativeDecision.findUnique.mockResolvedValue({
            id: 50,
            status: 'ISSUED',
            signedPdfAssetId: null,
        });
        prisma.storedAsset.findUnique.mockResolvedValue({
            id: 'asset-pdf-1',
            status: 'ACTIVE',
            bucket: 'HOC_VU',
            ownerUserId: SECRETARY_USER.id,
            uploadedById: SECRETARY_USER.id,
            documentType: 'ASSIGNMENT_DECISION',
        });
        prisma.administrativeDecision.update.mockResolvedValue({
            id: 50,
            decisionNumber: '005/QĐ-VCN-2026',
            signedPdfAssetId: 'asset-pdf-1',
            signedPdfAsset: {
                id: 'asset-pdf-1',
                originalName: 'qd-signed.pdf',
                sizeBytes: BigInt(1048576),
                sha256: 'abc123',
                createdAt: new Date('2026-12-19T01:00:00.000Z'),
            },
        });

        const res = await request(app)
            .post('/api/administrative-decisions/50/signed-pdf')
            .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
            .send({ assetId: 'asset-pdf-1' });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.signedPdfAssetId).toBe('asset-pdf-1');
        expect(res.body.data.signedPdfAsset.sizeBytes).toBe(1048576);
    });

    it('findScheduleWarnings detects IN_PERSON room overlap and skips MICROSOFT_TEAMS room conflict', async () => {
        const fakeTx = {
            councilMember: { findMany: jest.fn().mockResolvedValue([]) },
            council: {
                findMany: jest.fn().mockResolvedValue([
                    { id: 12, name: 'Hội đồng BV 02', location: 'I3.01' },
                ]),
            },
        };

        const warnings = await findScheduleWarnings(fakeTx, {
            semesterId: 1,
            councilId: 15,
            defenseDate: new Date('2026-12-20T08:00:00.000Z'),
            location: 'I3.01',
            meetingMode: 'IN_PERSON',
            lecturerIds: [],
        });

        expect(warnings.some((w) => w.includes('Cảnh báo trùng phòng/ca') && w.includes('I3.01'))).toBe(true);

        const onlineWarnings = await findScheduleWarnings(fakeTx, {
            semesterId: 1,
            councilId: 15,
            defenseDate: new Date('2026-12-20T08:00:00.000Z'),
            location: 'I3.01',
            meetingMode: 'MICROSOFT_TEAMS',
            lecturerIds: [],
        });

        expect(onlineWarnings).toHaveLength(0);
    });

    it('computeScoreDiscrepancy flags >= 1.5 spread and ignores < 1.5 or single scores', () => {
        expect(computeScoreDiscrepancy([{ finalScore: 8.0 }, { finalScore: 6.5 }])).toEqual({
            delta: 1.5,
            minScore: 6.5,
            maxScore: 8.0,
            threshold: 1.5,
            hasWarning: true,
        });
        expect(computeScoreDiscrepancy([{ finalScore: 8.0 }, { finalScore: 7.0 }]).hasWarning).toBe(false);
        expect(computeScoreDiscrepancy([{ finalScore: 8.0 }]).hasWarning).toBe(false);
    });

    it('POST /api/administrative-decisions/:id/signed-pdf rejects REVOKED decisions with 409', async () => {
        prisma.administrativeDecision.findUnique.mockResolvedValue({
            id: 51,
            status: 'REVOKED',
            signedPdfAssetId: null,
        });

        const res = await request(app)
            .post('/api/administrative-decisions/51/signed-pdf')
            .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
            .send({ assetId: 'asset-pdf-1' });

        expect(res.status).toBe(409);
        expect(res.body.success).toBe(false);
    });

    it('storedAssetService._assertIngestAuthorization blocks STUDENT from uploading ASSIGNMENT_DECISION', async () => {
        const { storedAssetService } = require('../../src/services/storedAssetService');
        const studentActor = buildUser({ id: 99, role: 'STUDENT', groupCode: 'SYSTEM_STUDENT_BASE', permissions: groupPerms('SYSTEM_STUDENT_BASE') });

        await expect(
            storedAssetService._assertIngestAuthorization({
                documentType: 'ASSIGNMENT_DECISION',
                resourceContext: {},
                actor: studentActor,
            }),
        ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    });

    it('RBAC alignment: THU_KY has oversight/directory/defense view without final GIAM_DOC_CHUONG_TRINH approvals', () => {
        const secretaryPerms = groupPerms('THU_KY');
        const deanPerms = groupPerms('GIAM_DOC_CHUONG_TRINH');

        expect(secretaryPerms).toEqual(expect.arrayContaining([
            'VIEW_PROJECT_OVERSIGHT',
            'LECTURER_DIRECTORY_VIEW',
            'DEFENSE_SCORE_VIEW',
            'ADMINISTRATIVE_DECISION_ISSUE',
            'PROJECT_ASSIGNMENT_PUBLISH',
        ]));
        expect(secretaryPerms).not.toContain('GRADE_APPEAL_DECIDE');
        expect(secretaryPerms).not.toContain('POST_DECISION_WITHDRAWAL_APPROVE');
        expect(deanPerms).toContain('VIEW_PROJECT_OVERSIGHT');
        expect(deanPerms).not.toContain('ADMINISTRATIVE_DECISION_ISSUE');
        expect(deanPerms).not.toContain('PROJECT_ASSIGNMENT_PUBLISH');
    });
});

