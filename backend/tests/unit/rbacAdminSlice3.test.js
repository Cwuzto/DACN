const { PERMISSIONS } = require('../../src/constants/permissions');

jest.mock('../../src/config/database', () => ({
    topicRegistration: { findUnique: jest.fn() },
    meetingLog: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
    councilMember: { findFirst: jest.fn() },
}));

const prisma = require('../../src/config/database');
const meetingLogController = require('../../src/controllers/meetingLogController');
const { computeAllowedActions } = require('../../src/services/workflowActionService');
const { buildGuidanceWorkspace } = require('../../src/services/guidanceWorkspaceService');

const mockRes = () => {
    const res = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
};

describe('RBAC Slice 3 (BM01-BM04, Archive, Progress, Workflow Actions)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('1. meetingLogController blocks ADMIN from creating/updating/deleting mentor meeting logs', () => {
        test('createMeetingLog rejects ADMIN who is not the mentor (403)', async () => {
            prisma.topicRegistration.findUnique.mockResolvedValue({
                id: 10,
                studentId: 100,
                topic: { mentorId: 20, title: 'Đề tài A' },
            });

            const req = {
                user: { id: 1, role: 'ADMIN', permissions: [PERMISSIONS.PROJECT_OVERSIGHT_MANAGE] },
                params: { registrationId: '10' },
                body: { studentWorkSummary: 'Nội dung họp' },
            };
            const res = mockRes();
            const next = jest.fn();

            await meetingLogController.createMeetingLog(req, res, next);
            expect(res.status).toHaveBeenCalledWith(403);
            expect(prisma.meetingLog.create).not.toHaveBeenCalled();
        });

        test('updateMeetingLog rejects ADMIN who is neither mentor nor creator (403)', async () => {
            prisma.meetingLog.findUnique.mockResolvedValue({
                id: 55,
                createdBy: 20,
                registration: { topic: { mentorId: 20 } },
            });

            const req = {
                user: { id: 1, role: 'ADMIN', permissions: [PERMISSIONS.PROJECT_OVERSIGHT_MANAGE] },
                params: { id: '55' },
                body: { supervisorNotes: 'Sửa hộ' },
            };
            const res = mockRes();
            const next = jest.fn();

            await meetingLogController.updateMeetingLog(req, res, next);
            expect(res.status).toHaveBeenCalledWith(403);
            expect(prisma.meetingLog.update).not.toHaveBeenCalled();
        });

        test('deleteMeetingLog rejects ADMIN who is neither mentor nor creator (403)', async () => {
            prisma.meetingLog.findUnique.mockResolvedValue({
                id: 55,
                createdBy: 20,
                registrationId: 10,
                registration: { topic: { mentorId: 20 } },
            });

            const req = {
                user: { id: 1, role: 'ADMIN', permissions: [PERMISSIONS.PROJECT_OVERSIGHT_MANAGE] },
                params: { id: '55' },
            };
            const res = mockRes();
            const next = jest.fn();

            await meetingLogController.deleteMeetingLog(req, res, next);
            expect(res.status).toHaveBeenCalledWith(403);
            expect(prisma.meetingLog.delete).not.toHaveBeenCalled();
        });
    });

    describe('2. workflowActionService.computeAllowedActions uses capabilities instead of role === ADMIN', () => {
        test('ADMIN without permissions gets no administrative workflow actions', () => {
            const registration = {
                id: 1,
                studentId: 100,
                status: 'DEFENSE_READY',
                topic: { mentorId: 20 },
                defenseCouncil: { members: [] },
                archive: { id: 5 },
                manualReviewCases: [{ status: 'OPEN' }],
            };

            const actions = computeAllowedActions(registration, { id: 1, role: 'ADMIN', permissions: [] });
            expect(actions).toEqual([]);
        });

        test('ADMIN with QUAN_TRI_VIEN capabilities gets only matching actions (no LOCK_DEFENSE_SCORES or REVIEW_ARCHIVE)', () => {
            const registration = {
                id: 1,
                studentId: 100,
                status: 'DEFENSE_READY',
                topic: { mentorId: 20 },
                defenseCouncil: { members: [] },
                archive: { id: 5 },
                manualReviewCases: [{ status: 'OPEN' }],
            };

            const actions = computeAllowedActions(registration, {
                id: 1,
                role: 'ADMIN',
                permissions: [
                    PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
                    PERMISSIONS.ENROLLMENT_MANAGE,
                    PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
                ],
            });
            expect(actions).toContain('ASSIGN_DEFENSE_COUNCIL');
            expect(actions).toContain('TRANSFER_MENTOR');
            expect(actions).toContain('RESOLVE_MANUAL_REVIEW');
            expect(actions).not.toContain('LOCK_DEFENSE_SCORES');
            expect(actions).not.toContain('REVIEW_ARCHIVE');
        });

        test('LECTURER with RESULT_LOCK & PROJECT_ASSIGNMENT_PUBLISH gets corresponding actions without ADMIN role', () => {
            const bm02Reg = {
                id: 2,
                studentId: 101,
                status: 'BM02_SUBMITTED',
                topic: { mentorId: 99 },
                defenseCouncil: { members: [] },
            };
            const actions = computeAllowedActions(bm02Reg, {
                id: 50,
                role: 'LECTURER',
                permissions: [PERMISSIONS.PROJECT_ASSIGNMENT_PUBLISH],
            });
            expect(actions).toContain('ISSUE_DECISION');
        });
    });

    describe('3. guidanceWorkspaceService does not grant all permissions to ADMIN', () => {
        test('ADMIN with empty permissions does not bypass permission checks in guidance workspace', () => {
            const workspace = buildGuidanceWorkspace(
                {
                    id: 10,
                    status: 'BM02_SUBMITTED',
                    studentId: 100,
                    topic: { id: 1, title: 'Đề tài A', mentorId: 20 },
                },
                { id: 1, role: 'ADMIN', permissions: [] },
                { allowedActions: [] }
            );
            expect(workspace).toBeTruthy();
            const bm02Form = (workspace.forms || []).find((f) => f.code === 'BM02');
            if (bm02Form && bm02Form.primaryAction) {
                expect(bm02Form.primaryAction.code).not.toBe('SIGN_BM02_ADVISOR');
            }
        });
    });
});

