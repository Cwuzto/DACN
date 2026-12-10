jest.mock('../../src/config/database', () => ({
    resultPublicationItem: {
        findFirst: jest.fn(),
    },
    councilMember: {
        findFirst: jest.fn(),
    },
}));

jest.mock('../../src/services/bm04WorkflowService', () => ({
    getBM04Record: jest.fn(),
    saveBM04Draft: jest.fn(),
    signAndSubmitBM04: jest.fn(),
    supplementBM04AdvisorScore: jest.fn(),
    requestMoreInfoForDefenseReview: jest.fn(),
    decideDefenseReview: jest.fn(),
    listDefenseReviews: jest.fn(),
    BM04WorkflowError: class BM04WorkflowError extends Error {},
}));

jest.mock('../../src/services/bm02ToBm04SweepService', () => ({
    runBm02ToBm04SweepJobs: jest.fn(),
}));

const prisma = require('../../src/config/database');
const { getBM04Record } = require('../../src/services/bm04WorkflowService');
const { getBM04RecordController } = require('../../src/controllers/bm04Controller');

describe('SEC-12: BM04 advisorScore masking for students before official publication', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    const sampleRecord = {
        id: 10,
        registrationId: 200,
        advisorScore: 8.75,
        advisorScoreUpdatedAt: new Date(),
        advisorScoreUpdatedById: 5,
        thesisFormatScore: 'Tốt',
        defenseRecommendation: 'APPROVE_FOR_DEFENSE',
        registration: {
            id: 200,
            studentId: 77,
            topic: { mentorId: 5 },
        },
    };

    const createRes = () => {
        const res = {
            statusCode: 200,
            body: null,
            status: jest.fn(function status(code) { this.statusCode = code; return this; }),
            json: jest.fn(function json(payload) { this.body = payload; return this; }),
        };
        return res;
    };

    test('masks advisorScore when STUDENT queries BM04 before ResultPublication', async () => {
        getBM04Record.mockResolvedValue(sampleRecord);
        prisma.resultPublicationItem.findFirst.mockResolvedValue(null);

        const req = {
            params: { registrationId: '200' },
            user: { id: 77, role: 'STUDENT', permissions: ['VIEW_MY_REGISTRATION'] },
        };
        const res = createRes();

        await getBM04RecordController(req, res, jest.fn());

        expect(res.statusCode).toBe(200);
        expect(res.body.data.advisorScore).toBeNull();
        expect(res.body.data.thesisFormatScore).toBe('Tốt');
    });

    test('exposes advisorScore to STUDENT after ResultPublication exists', async () => {
        getBM04Record.mockResolvedValue(sampleRecord);
        prisma.resultPublicationItem.findFirst.mockResolvedValue({ id: 999 });

        const req = {
            params: { registrationId: '200' },
            user: { id: 77, role: 'STUDENT', permissions: ['VIEW_MY_REGISTRATION'] },
        };
        const res = createRes();

        await getBM04RecordController(req, res, jest.fn());

        expect(res.statusCode).toBe(200);
        expect(res.body.data.advisorScore).toBe(8.75);
    });

    test('exposes advisorScore to topic mentor immediately', async () => {
        getBM04Record.mockResolvedValue(sampleRecord);

        const req = {
            params: { registrationId: '200' },
            user: { id: 5, role: 'LECTURER', permissions: ['BM04_CREATE_AND_SIGN'] },
        };
        const res = createRes();

        await getBM04RecordController(req, res, jest.fn());

        expect(res.statusCode).toBe(200);
        expect(res.body.data.advisorScore).toBe(8.75);
    });
});
