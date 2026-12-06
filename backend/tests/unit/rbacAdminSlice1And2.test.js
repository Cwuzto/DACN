const { hasAnyCapability } = require('../../src/auth/capabilityResolver');
const { requireCouncilRoleOrPermission } = require('../../src/middlewares/auth');
const { PERMISSIONS } = require('../../src/constants/permissions');

jest.mock('../../src/config/database', () => ({
    councilMember: { findFirst: jest.fn() },
    council: { findUnique: jest.fn() },
    semester: { findUnique: jest.fn() },
    topicRegistration: { findUnique: jest.fn() },
    bM04Evaluation: { findFirst: jest.fn() },
    user: { findUnique: jest.fn() },
    $transaction: jest.fn(),
}));

const prisma = require('../../src/config/database');
const { confirmDefenseCouncilPlan } = require('../../src/services/defenseCouncilConfirmationService');
const councilController = require('../../src/controllers/councilController');
const evaluationController = require('../../src/controllers/evaluationController');
const { updateGroup } = require('../../src/services/permissionService');

const mockRes = () => {
    const res = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
};

describe('RBAC Slice 1 & Slice 2 (No hardcoded ADMIN bypass)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('1. hasAnyCapability helper', () => {
        test('rejects ADMIN with empty permissions', () => {
            expect(hasAnyCapability({ id: 1, role: 'ADMIN', permissions: [] }, [PERMISSIONS.DEFENSE_COUNCIL_MANAGE])).toBe(false);
        });

        test('matches canonical code and alias normalization', () => {
            expect(
                hasAnyCapability(
                    { id: 2, role: 'LECTURER', permissions: ['VIEW_COUNCIL_ASSIGNMENTS'] },
                    [PERMISSIONS.VIEW_DEFENSE_ASSIGNMENTS]
                )
            ).toBe(true);
        });

        test('evaluates scoped delegation when scope is provided', () => {
            const identity = {
                id: 3,
                role: 'LECTURER',
                basePermissions: [],
                permissions: ['DEFENSE_COUNCIL_MANAGE'],
                activeDelegations: [
                    { capabilityCode: 'DEFENSE_COUNCIL_MANAGE', semesterId: 10, department: 'CNTT' },
                ],
            };
            expect(hasAnyCapability(identity, ['DEFENSE_COUNCIL_MANAGE'], { semesterId: 10, department: 'CNTT' })).toBe(true);
            expect(hasAnyCapability(identity, ['DEFENSE_COUNCIL_MANAGE'], { semesterId: 11, department: 'CNTT' })).toBe(false);
        });
    });

    describe('2. requireCouncilRoleOrPermission middleware', () => {
        test('allows LECTURER with OUTLINE_COUNCIL_MANAGE without council membership', async () => {
            const mw = requireCouncilRoleOrPermission(['CHAIRMAN'], [PERMISSIONS.OUTLINE_COUNCIL_MANAGE]);
            const req = {
                user: { id: 20, role: 'LECTURER', permissions: [PERMISSIONS.OUTLINE_COUNCIL_MANAGE] },
                params: { id: '5' },
            };
            const res = mockRes();
            const next = jest.fn();

            await mw(req, res, next);
            expect(next).toHaveBeenCalledTimes(1);
            expect(prisma.councilMember.findFirst).not.toHaveBeenCalled();
        });

        test('rejects ADMIN without OUTLINE_COUNCIL_MANAGE and not a council member', async () => {
            prisma.councilMember.findFirst.mockResolvedValue(null);
            const mw = requireCouncilRoleOrPermission(['CHAIRMAN'], [PERMISSIONS.OUTLINE_COUNCIL_MANAGE]);
            const req = {
                user: { id: 1, role: 'ADMIN', permissions: [] },
                params: { id: '5' },
            };
            const res = mockRes();
            const next = jest.fn();

            await mw(req, res, next);
            expect(next).not.toHaveBeenCalled();
            expect(res.status).toHaveBeenCalledWith(403);
        });

        test('allows council CHAIRMAN without OUTLINE_COUNCIL_MANAGE', async () => {
            prisma.councilMember.findFirst.mockResolvedValue({ id: 9, lecturerId: 25, roleInCouncil: 'CHAIRMAN' });
            const mw = requireCouncilRoleOrPermission(['CHAIRMAN'], [PERMISSIONS.OUTLINE_COUNCIL_MANAGE]);
            const req = {
                user: { id: 25, role: 'LECTURER', permissions: [] },
                params: { id: '5' },
            };
            const res = mockRes();
            const next = jest.fn();

            await mw(req, res, next);
            expect(next).toHaveBeenCalledTimes(1);
        });
    });

    describe('3. confirmDefenseCouncilPlan RBAC check', () => {
        test('rejects ADMIN without DEFENSE_COUNCIL_MANAGE permission', async () => {
            const mockDb = {
                user: {
                    findUnique: jest.fn().mockResolvedValue({ id: 1, role: 'ADMIN', isActive: true }),
                },
            };

            await expect(
                confirmDefenseCouncilPlan(
                    { semesterId: 1, fingerprint: 'abc', councils: [{}] },
                    { db: mockDb, actorId: 1, actorPermissions: [] }
                )
            ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
        });

        test('allows LECTURER with DEFENSE_COUNCIL_MANAGE past auth check to input validation', async () => {
            const mockDb = {
                user: {
                    findUnique: jest.fn().mockResolvedValue({ id: 2, role: 'LECTURER', isActive: true }),
                },
            };

            await expect(
                confirmDefenseCouncilPlan(
                    { semesterId: 0, fingerprint: 'abc', councils: [{}] },
                    { db: mockDb, actorId: 2, actorPermissions: [PERMISSIONS.DEFENSE_COUNCIL_MANAGE] }
                )
            ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_SEMESTER_ID' });
        });
    });

    describe('4. evaluationController & councilController reject ADMIN without capabilities', () => {
        test('saveScoreSheet blocks ADMIN from editing another evaluator score sheet', async () => {
            const req = {
                user: { id: 1, role: 'ADMIN', permissions: [PERMISSIONS.DEFENSE_COUNCIL_MANAGE] },
                params: { registrationId: '10' },
                body: { evaluatorId: 99, scores: {} },
            };
            const res = mockRes();
            const next = jest.fn();

            await evaluationController.saveScoreSheet(req, res, next);
            expect(res.status).toHaveBeenCalledWith(403);
            expect(res.json).toHaveBeenCalledWith(
                expect.objectContaining({ code: 'CANNOT_EDIT_OTHER_EVALUATOR_SCORE' })
            );
        });

        test('getCouncilById rejects ADMIN without council/oversight permissions', async () => {
            prisma.council.findUnique.mockResolvedValue({
                id: 12,
                councilType: 'DEFENSE_COUNCIL',
                members: [],
                defenseRegistrations: [],
                registrations: [],
            });
            const req = {
                user: { id: 1, role: 'ADMIN', permissions: [] },
                params: { id: '12' },
            };
            const res = mockRes();
            const next = jest.fn();

            await councilController.getCouncilById(req, res, next);
            expect(res.status).toHaveBeenCalledWith(403);
        });

        test('getDefenseEligibleList rejects ADMIN without preview capability when unpublished', async () => {
            prisma.semester.findUnique.mockResolvedValue({
                id: 5,
                name: 'HK1',
                defenseEligibleListPublishedAt: null,
            });
            const req = {
                user: { id: 1, role: 'ADMIN', permissions: [] },
                params: { semesterId: '5' },
            };
            const res = mockRes();
            const next = jest.fn();

            await councilController.getDefenseEligibleList(req, res, next);
            expect(res.status).toHaveBeenCalledWith(403);
        });

        test('getScoreBookReturnLogs rejects ADMIN without council/lock view permissions', async () => {
            prisma.council.findUnique.mockResolvedValue({ id: 12, members: [] });
            const req = {
                user: { id: 1, role: 'ADMIN', permissions: [] },
                params: { id: '12' },
            };
            const res = mockRes();
            const next = jest.fn();

            await evaluationController.getScoreBookReturnLogs(req, res, next);
            expect(res.status).toHaveBeenCalledWith(403);
        });
    });

    describe('5. permissionService.updateGroup anti-lockout guard', () => {
        test('blocks removing PERMISSION_GROUP_MANAGE from the last group holding it', async () => {
            const tx = {
                permissionGroup: {
                    findUnique: jest.fn().mockResolvedValue({
                        id: 1,
                        code: 'QUAN_TRI_VIEN',
                        isSystem: true,
                        permissions: [{ permission: { code: 'PERMISSION_GROUP_MANAGE' } }],
                    }),
                },
                permissionGroupPermission: {
                    count: jest.fn().mockResolvedValue(0),
                },
            };
            prisma.$transaction.mockImplementation(async (cb) => cb(tx));

            await expect(
                updateGroup(
                    1,
                    { permissionCodes: [] },
                    { id: 1, role: 'ADMIN', permissions: ['PERMISSION_GROUP_MANAGE'] }
                )
            ).rejects.toMatchObject({
                statusCode: 409,
                code: 'CANNOT_REMOVE_LAST_PERMISSION_GROUP_MANAGER',
            });
        });
    });
});
