jest.mock('../../src/config/database', () => ({
    semester: {
        findUnique: jest.fn(),
    },
    user: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
    },
    topic: {
        create: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
    },
    topicRegistration: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
    },
    projectCatalog: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
    },
}));

const prisma = require('../../src/config/database');
const topicController = require('../../src/controllers/topicController');
const { createMockReq, createMockRes, createNext } = require('../helpers/http');

describe('topicController.createTopic', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        prisma.semester.findUnique.mockResolvedValue({
            id: 9,
            status: 'REGISTRATION',
            startDate: new Date(Date.now() - 86400000),
            registrationDeadline: new Date(Date.now() + 86400000),
        });
        prisma.projectCatalog.findFirst.mockResolvedValue({ id: 1 });
        prisma.projectCatalog.findUnique.mockResolvedValue({ id: 1, isActive: true });
        prisma.topicRegistration.findFirst.mockResolvedValue(null);
    });

    test('auto-assigns mentorId to lecturer user id', async () => {
        prisma.topic.create.mockImplementation(async ({ data }) => ({
            id: 101,
            ...data,
            proposedBy: { id: data.proposedById, fullName: 'Lecturer', code: 'GV001' },
            mentor: { id: data.mentorId, fullName: 'Lecturer', code: 'GV001' },
            semester: { id: data.semesterId, name: 'HK Active' },
        }));

        const req = createMockReq({
            user: { id: 77, role: 'LECTURER' },
            body: {
                title: 'Do an lecturer tao',
                semesterId: 9,
                mentorId: 9999,
                status: 'APPROVED',
                projectCatalogId: 1,
            },
        });
        const res = createMockRes();
        const next = createNext();

        await topicController.createTopic(req, res, next);

        expect(prisma.topic.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    proposedById: 77,
                    mentorId: 77,
                    projectCatalogId: 1,
                    status: 'APPROVED',
                }),
            })
        );
        expect(res.status).toHaveBeenCalledWith(201);
        expect(next).not.toHaveBeenCalled();
    });

    test('rejects lecturer create when semester is not in registration phase', async () => {
        prisma.semester.findUnique.mockResolvedValue({
            id: 9,
            status: 'ONGOING',
            startDate: new Date(Date.now() - 10 * 86400000),
            registrationDeadline: new Date(Date.now() - 86400000),
        });

        const req = createMockReq({
            user: { id: 77, role: 'LECTURER' },
            body: {
                title: 'Do an ngoai giai doan dang ky',
                semesterId: 9,
                status: 'APPROVED',
                projectCatalogId: 1,
            },
        });
        const res = createMockRes();
        const next = createNext();

        await topicController.createTopic(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                success: false,
                code: 'NOT_IN_REGISTRATION_PHASE',
            })
        );
        expect(prisma.topic.create).not.toHaveBeenCalled();
        expect(next).not.toHaveBeenCalled();
    });

    test('rejects admin create when mentorId is missing', async () => {
        const req = createMockReq({
            user: { id: 1, role: 'ADMIN' },
            body: {
                title: 'Do an admin tao',
                semesterId: 9,
                status: 'APPROVED',
                projectCatalogId: 1,
            },
        });
        const res = createMockRes();
        const next = createNext();

        await topicController.createTopic(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.topic.create).not.toHaveBeenCalled();
        expect(next).not.toHaveBeenCalled();
    });

    test('rejects admin create when mentor is not active lecturer', async () => {
        prisma.user.findUnique.mockResolvedValue({
            id: 999,
            role: 'LECTURER',
            isActive: false,
        });

        const req = createMockReq({
            user: { id: 1, role: 'ADMIN' },
            body: {
                title: 'Do an admin tao',
                semesterId: 9,
                mentorId: 999,
                status: 'APPROVED',
                projectCatalogId: 1,
            },
        });
        const res = createMockRes();
        const next = createNext();

        await topicController.createTopic(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.topic.create).not.toHaveBeenCalled();
        expect(next).not.toHaveBeenCalled();
    });

    test('rejects student create when account is restricted after completion', async () => {
        prisma.topicRegistration.findFirst.mockResolvedValueOnce({ id: 1000 });

        const req = createMockReq({
            user: { id: 20, role: 'STUDENT' },
            body: {
                title: 'De xuat moi',
                semesterId: 9,
                mentorId: 999,
                projectCatalogId: 1,
            },
        });
        const res = createMockRes();
        const next = createNext();

        await topicController.createTopic(req, res, next);

        expect(res.status).toHaveBeenCalledWith(403);
        expect(prisma.topic.create).not.toHaveBeenCalled();
        expect(next).not.toHaveBeenCalled();
    });

    test('rejects student create when student already has active registration in semester', async () => {
        prisma.topicRegistration.findUnique.mockResolvedValueOnce({ id: 10, status: 'PENDING' });

        const req = createMockReq({
            user: { id: 20, role: 'STUDENT' },
            body: {
                title: 'De xuat moi',
                semesterId: 9,
                mentorId: 999,
                projectCatalogId: 1,
            },
        });
        const res = createMockRes();
        const next = createNext();

        await topicController.createTopic(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                success: false,
                message: expect.stringContaining('Bạn đã đăng ký một đề tài trong học kỳ này'),
            })
        );
        expect(prisma.topic.create).not.toHaveBeenCalled();
    });

    test('rejects student create when student already has pending proposal in semester', async () => {
        prisma.topicRegistration.findUnique.mockResolvedValueOnce(null);
        prisma.topic.findFirst.mockResolvedValueOnce({ id: 101, status: 'PENDING' });

        const req = createMockReq({
            user: { id: 20, role: 'STUDENT' },
            body: {
                title: 'De xuat thu hai',
                semesterId: 9,
                mentorId: 999,
                projectCatalogId: 1,
            },
        });
        const res = createMockRes();
        const next = createNext();

        await topicController.createTopic(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                success: false,
                message: expect.stringContaining('Bạn đã có một đề tài tự đề xuất đang chờ giảng viên duyệt'),
            })
        );
        expect(prisma.topic.create).not.toHaveBeenCalled();
    });
});

describe('topicController.deleteTopic', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('allows student to cancel own PENDING proposal and retain it as CANCELLED', async () => {
        prisma.topic.findUnique.mockResolvedValueOnce({
            id: 55,
            proposedById: 20,
            status: 'PENDING',
            _count: { registrations: 0 },
        });
        prisma.topic.update.mockResolvedValueOnce({ id: 55, status: 'CANCELLED' });

        const req = createMockReq({
            user: { id: 20, role: 'STUDENT' },
            params: { id: '55' },
        });
        const res = createMockRes();
        const next = createNext();

        await topicController.deleteTopic(req, res, next);

        expect(prisma.topic.update).toHaveBeenCalledWith({
            where: { id: 55 },
            data: { status: 'CANCELLED' },
        });
        expect(prisma.topic.delete).not.toHaveBeenCalled();
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                success: true,
                message: 'Đã hủy đề xuất đề tài.',
            })
        );
    });

    test('rejects student deleting someone else proposal', async () => {
        prisma.topic.findUnique.mockResolvedValueOnce({
            id: 55,
            proposedById: 99,
            status: 'PENDING',
            _count: { registrations: 0 },
        });

        const req = createMockReq({
            user: { id: 20, role: 'STUDENT' },
            params: { id: '55' },
        });
        const res = createMockRes();
        const next = createNext();

        await topicController.deleteTopic(req, res, next);

        expect(res.status).toHaveBeenCalledWith(403);
        expect(prisma.topic.delete).not.toHaveBeenCalled();
    });

    test('rejects student deleting approved proposal even when registration exists with clear message', async () => {
        prisma.topic.findUnique.mockResolvedValueOnce({
            id: 55,
            proposedById: 20,
            status: 'APPROVED',
            _count: { registrations: 1 },
        });

        const req = createMockReq({
            user: { id: 20, role: 'STUDENT' },
            params: { id: '55' },
        });
        const res = createMockRes();
        const next = createNext();

        await topicController.deleteTopic(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                success: false,
                code: 'TOPIC_ALREADY_APPROVED',
                message: expect.stringContaining('Đề tài đề xuất đã được giảng viên phê duyệt'),
            })
        );
        expect(prisma.topic.delete).not.toHaveBeenCalled();
    });

    test('rejects student deleting non-PENDING topic', async () => {
        prisma.topic.findUnique.mockResolvedValueOnce({
            id: 56,
            proposedById: 20,
            status: 'CANCELLED',
            _count: { registrations: 0 },
        });

        const req = createMockReq({
            user: { id: 20, role: 'STUDENT' },
            params: { id: '56' },
        });
        const res = createMockRes();
        const next = createNext();

        await topicController.deleteTopic(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                success: false,
                code: 'TOPIC_NOT_PENDING',
                message: expect.stringContaining('Sinh viên chỉ có thể hủy đề tài khi đang ở trạng thái chờ duyệt'),
            })
        );
        expect(prisma.topic.delete).not.toHaveBeenCalled();
    });
});

describe('topicController.getAvailableMentors', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('returns mentors with normalized expertiseAreas, contact info, and grouped occupancy capacity', async () => {
        prisma.user.findMany.mockResolvedValueOnce([
            {
                id: 10,
                fullName: 'Nguyễn Văn A',
                code: 'GV001',
                academicTitle: 'TIEN_SI',
                department: 'Kỹ thuật phần mềm',
                email: 'a@uni.edu.vn',
                avatarUrl: 'https://cdn.example.com/a.jpg',
                expertiseAreas: ['AI / Machine Learning', '  ', 'Web Development', null],
                lecturerProjectAssignments: [{ plannedQuota: 8, projectCatalogId: 2 }],
            },
            {
                id: 11,
                fullName: 'Trần Thị B',
                code: 'GV002',
                academicTitle: 'PHO_GIAO_SU',
                department: 'Khoa học dữ liệu',
                email: 'b@uni.edu.vn',
                avatarUrl: null,
                expertiseAreas: null,
                lecturerProjectAssignments: [{ plannedQuota: 15, projectCatalogId: 2 }],
            },
        ]);

        prisma.topicRegistration.findMany.mockResolvedValueOnce([
            { topic: { mentorId: 10 } },
            { topic: { mentorId: 10 } },
            { topic: { mentorId: 10 } },
            { topic: { mentorId: 10 } },
            { topic: { mentorId: 10 } },
            { topic: { mentorId: 10 } },
            { topic: { mentorId: 10 } },
            { topic: { mentorId: 10 } },
            { topic: { mentorId: 11 } },
            { topic: { mentorId: 11 } },
        ]);

        const req = createMockReq({
            query: { semesterId: '5', projectCatalogId: '2' },
        });
        const res = createMockRes();
        const next = createNext();

        await topicController.getAvailableMentors(req, res, next);

        expect(next).not.toHaveBeenCalled();
        expect(prisma.topicRegistration.findMany).toHaveBeenCalledTimes(1);
        expect(res.json).toHaveBeenCalledWith({
            success: true,
            data: [
                {
                    id: 10,
                    fullName: 'Nguyễn Văn A',
                    code: 'GV001',
                    academicTitle: 'TIEN_SI',
                    department: 'Kỹ thuật phần mềm',
                    email: 'a@uni.edu.vn',
                    avatarUrl: 'https://cdn.example.com/a.jpg',
                    expertiseAreas: ['AI / Machine Learning', 'Web Development'],
                    currentStudents: 8,
                    maxStudents: 8,
                    remainingSlots: 0,
                    isFull: true,
                },
                {
                    id: 11,
                    fullName: 'Trần Thị B',
                    code: 'GV002',
                    academicTitle: 'PHO_GIAO_SU',
                    department: 'Khoa học dữ liệu',
                    email: 'b@uni.edu.vn',
                    avatarUrl: null,
                    expertiseAreas: [],
                    currentStudents: 2,
                    maxStudents: 10,
                    remainingSlots: 8,
                    isFull: false,
                },
            ],
        });
    });
});

describe('topicController.changeTopicStatus', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('blocks admin/reviewer from approving or rejecting student-proposed topic assigned to another mentor', async () => {
        prisma.topic.findUnique.mockResolvedValueOnce({
            id: 88,
            status: 'PENDING',
            mentorId: 15,
            proposedById: 99,
            proposedBy: { id: 99, role: 'STUDENT' },
        });

        const req = createMockReq({
            user: { id: 1, role: 'ADMIN', permissions: ['TOPIC_REVIEW', 'MENTOR_REQUEST_REVIEW'] },
            params: { id: '88' },
            body: { status: 'APPROVED' },
        });
        const res = createMockRes();
        const next = createNext();

        await topicController.changeTopicStatus(req, res, next);

        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                success: false,
                code: 'ONLY_ASSIGNED_MENTOR_CAN_REVIEW_STUDENT_PROPOSAL',
            })
        );
        expect(prisma.topic.update).not.toHaveBeenCalled();
    });
});
