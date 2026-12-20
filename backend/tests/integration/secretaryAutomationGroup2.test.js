process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key';

const fs = require('fs');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const ExcelJS = require('exceljs');
const yauzl = require('yauzl');

jest.mock('../../src/config/database', () => {
    const mockDb = {
        user: {
            findUnique: jest.fn(),
            findMany: jest.fn(),
        },
        semester: {
            findFirst: jest.fn(),
            findUnique: jest.fn(),
            findMany: jest.fn(),
        },
        projectCatalog: {
            findUnique: jest.fn(),
            findMany: jest.fn(),
        },
        studentProjectEnrollment: {
            findMany: jest.fn(),
            findUnique: jest.fn(),
            create: jest.fn(),
            update: jest.fn(),
        },
        topicRegistration: {
            findMany: jest.fn(),
            count: jest.fn(),
        },
        topicAssignmentDecision: {
            findUnique: jest.fn(),
            findMany: jest.fn(),
            count: jest.fn(),
        },
        administrativeDecision: {
            findUnique: jest.fn(),
            findMany: jest.fn(),
            findFirst: jest.fn(),
            count: jest.fn(),
        },
        council: {
            findUnique: jest.fn(),
            findMany: jest.fn(),
        },
        councilMember: {
            findMany: jest.fn().mockResolvedValue([]),
            findFirst: jest.fn(),
        },
        rubricVersion: {
            findUnique: jest.fn(),
        },
        auditLog: {
            findMany: jest.fn(),
            findFirst: jest.fn(),
            create: jest.fn(),
        },
        notification: {
            createMany: jest.fn(),
        },
        academicDelegation: {
            findMany: jest.fn().mockResolvedValue([]),
        },
        $queryRaw: jest.fn().mockResolvedValue([]),
    };
    mockDb.$transaction = jest.fn(async (callback) => callback(mockDb));
    return mockDb;
});

const prisma = require('../../src/config/database');
const app = require('../../src/app');
const { DEFAULT_GROUPS } = require('../../src/constants/permissions');
const { getTempUploadDir } = require('../../src/storage/tempFileManager');

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const makeToken = (user) => jwt.sign(
    { userId: user.id, role: user.role, email: user.email, permissionVersion: 1 },
    process.env.JWT_SECRET || 'test-secret-key',
    { expiresIn: '1h' },
);

const groupPerms = (code) => DEFAULT_GROUPS.find((g) => g.code === code)?.permissions || [];

const buildUser = ({ id, role, groupCode, permissions, department = 'Công Nghệ Thông Tin', fullName }) => ({
    id,
    code: `${groupCode}_${id}`,
    fullName: fullName || `${groupCode} User`,
    email: `${groupCode.toLowerCase()}_${id}@tdmu.edu.vn`,
    role,
    isActive: true,
    department,
    permissionVersion: 1,
    councilMembers: [],
    permissionGroups: groupCode
        ? [
            {
                permissionGroup: {
                    id: id * 10,
                    code: groupCode,
                    name: groupCode,
                    permissions: (permissions || []).map((code) => ({ permission: { code } })),
                },
            },
        ]
        : [],
});

const SECRETARY_USER = buildUser({
    id: 201,
    role: 'LECTURER',
    groupCode: 'THU_KY',
    permissions: groupPerms('THU_KY'),
    fullName: 'Nguyễn Thị Thư Ký',
});

const STUDENT_USER = buildUser({
    id: 205,
    role: 'STUDENT',
    groupCode: 'SYSTEM_STUDENT_BASE',
    permissions: groupPerms('SYSTEM_STUDENT_BASE'),
    fullName: 'Lê Văn Sinh Viên',
});

const USERS_BY_ID = {
    [SECRETARY_USER.id]: SECRETARY_USER,
    [STUDENT_USER.id]: STUDENT_USER,
};

const binaryParser = (res, callback) => {
    const chunks = [];
    res.on('data', (chunk) => chunks.push(chunk));
    res.on('end', () => callback(null, Buffer.concat(chunks)));
};

const listZipEntries = (zipBuffer) => new Promise((resolve, reject) => {
    yauzl.fromBuffer(zipBuffer, { lazyEntries: true }, (err, zipfile) => {
        if (err) return reject(err);
        const entries = [];
        zipfile.readEntry();
        zipfile.on('entry', (entry) => {
            entries.push({
                fileName: entry.fileName,
                uncompressedSize: entry.uncompressedSize,
            });
            zipfile.readEntry();
        });
        zipfile.on('end', () => resolve(entries));
        zipfile.on('error', reject);
    });
});

const buildExcelBuffer = async (rows) => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('DanhSachSV');
    sheet.addRow(['MSSV', 'Họ và tên', 'Mã học kỳ', 'Mã đồ án']);
    for (const row of rows) {
        sheet.addRow([row.studentCode, row.fullName, row.semesterCode, row.projectCatalogCode]);
    }
    const raw = await workbook.xlsx.writeBuffer();
    return Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
};

describe('Integration - Secretary Automation Group 2', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        prisma.user.findUnique.mockImplementation(({ where }) => Promise.resolve(USERS_BY_ID[where?.id] || null));
        prisma.academicDelegation.findMany.mockResolvedValue([]);
        prisma.councilMember.findMany.mockResolvedValue([]);
        prisma.$transaction.mockImplementation(async (callback) => callback(prisma));
    });

    describe('1. Export Word (.docx) for 4 Decision Types', () => {
        describe('GET /api/topic-decisions/:id/export-docx', () => {
            const mockTopicDecision = {
                id: 10,
                decisionNumber: '012/QĐ-GĐT-2026',
                decisionDate: new Date('2026-10-01T00:00:00.000Z'),
                decisionPublishedAt: new Date('2026-10-02T08:00:00.000Z'),
                status: 'DRAFT',
                signerTitle: 'HIỆU TRƯỞNG',
                signerName: 'TS. Đoàn Ngọc Xuân',
                semester: {
                    id: 12,
                    code: 'HK1-2627',
                    name: 'Học kỳ 1 năm học 2026-2027',
                    startDate: new Date('2026-09-01T00:00:00.000Z'),
                    endDate: new Date('2027-01-15T00:00:00.000Z'),
                },
                issuedBy: {
                    id: SECRETARY_USER.id,
                    fullName: SECRETARY_USER.fullName,
                    email: SECRETARY_USER.email,
                    code: SECRETARY_USER.code,
                    academicTitle: null,
                },
                items: [
                    {
                        id: 1,
                        studentCodeSnapshot: '2224802010001',
                        studentNameSnapshot: 'Nguyễn Văn An',
                        studentClassSnapshot: 'D22CNTT01',
                        approvedTitleSnapshot: 'Xây dựng hệ thống quản lý đồ án tốt nghiệp',
                        mentorNameSnapshot: 'TS. Trần Minh Quân',
                        registration: {
                            id: 501,
                            studentId: 999,
                            status: 'TOPIC_ASSIGNED',
                            adjustedTitle: null,
                            student: {
                                id: 999,
                                fullName: 'Nguyễn Văn An',
                                code: '2224802010001',
                                email: 'an@student.tdmu.edu.vn',
                                department: 'Công Nghệ Thông Tin',
                                studentProfile: {
                                    className: 'D22CNTT01',
                                    major: 'Công Nghệ Thông Tin',
                                },
                            },
                            topic: {
                                id: 301,
                                title: 'Xây dựng hệ thống quản lý đồ án tốt nghiệp',
                                mentorId: 888,
                                mentor: {
                                    id: 888,
                                    fullName: 'Trần Minh Quân',
                                    code: 'GV001',
                                    email: 'quan@tdmu.edu.vn',
                                    academicTitle: 'TIEN_SI',
                                    department: 'Công Nghệ Thông Tin',
                                },
                            },
                        },
                    },
                ],
                appendices: [],
            };

            it('returns 200 with valid DOCX buffer (PK header) for THU_KY', async () => {
                prisma.topicAssignmentDecision.findUnique.mockResolvedValue(mockTopicDecision);

                const res = await request(app)
                    .get('/api/topic-decisions/10/export-docx')
                    .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
                    .buffer(true)
                    .parse(binaryParser);

                expect(res.status).toBe(200);
                expect(res.headers['content-type']).toContain(DOCX_MIME);
                expect(res.headers['content-disposition']).toContain('.docx');
                expect(Buffer.isBuffer(res.body)).toBe(true);
                expect(res.body.length).toBeGreaterThan(100);
                expect(res.body.subarray(0, 2).toString('ascii')).toBe('PK');
            });

            it('returns 403 for STUDENT without membership/published access', async () => {
                prisma.topicAssignmentDecision.findUnique.mockResolvedValue(mockTopicDecision);

                const res = await request(app)
                    .get('/api/topic-decisions/10/export-docx')
                    .set('Authorization', `Bearer ${makeToken(STUDENT_USER)}`);

                expect(res.status).toBe(403);
            });
        });

        describe('GET /api/administrative-decisions/:id/export-docx', () => {
            const adminDecisionCases = [
                {
                    id: 21,
                    decisionType: 'DEFENSE_ELIGIBILITY',
                    decisionNumber: '021/QĐ-ĐKBV-2026',
                    title: 'Về việc công nhận danh sách sinh viên đủ điều kiện bảo vệ ĐATN',
                    bodySnapshot: {
                        kind: 'DEFENSE_ELIGIBILITY',
                        semesterName: 'Học kỳ 1 2026-2027',
                        totalStudents: 1,
                        students: [
                            {
                                stt: 1,
                                studentCode: '2224802010001',
                                fullName: 'Nguyễn Văn An',
                                className: 'D22CNTT01',
                                department: 'Công Nghệ Thông Tin',
                                topicTitle: 'Hệ thống quản lý ĐATN',
                                mentorName: 'TS. Trần Minh Quân',
                                bm04Decision: 'AGREED_FOR_DEFENSE',
                            },
                        ],
                    },
                },
                {
                    id: 22,
                    decisionType: 'COUNCIL_ESTABLISHMENT',
                    decisionNumber: '022/QĐ-VCN-2026',
                    title: 'Về việc thành lập Hội đồng bảo vệ ĐATN số 1',
                    bodySnapshot: {
                        kind: 'COUNCIL_ESTABLISHMENT',
                        semesterName: 'Học kỳ 1 2026-2027',
                        councilName: 'Hội đồng Bảo vệ 01',
                        studentCount: 1,
                        members: [
                            { stt: 1, fullName: 'PGS.TS. Nguyễn Chủ Tịch', roleInCouncil: 'CHAIRMAN', isScoringMember: true },
                            { stt: 2, fullName: 'ThS. Lê Thư Ký', roleInCouncil: 'SECRETARY', isScoringMember: true },
                        ],
                        students: [
                            {
                                stt: 1,
                                studentCode: '2224802010001',
                                studentName: 'Nguyễn Văn An',
                                topicTitle: 'Hệ thống quản lý ĐATN',
                                mentorName: 'TS. Trần Minh Quân',
                            },
                        ],
                    },
                },
                {
                    id: 23,
                    decisionType: 'GRADUATION_RESULT_RECOGNITION',
                    decisionNumber: '023/QĐ-VCN-2026',
                    title: 'Về việc công nhận kết quả bảo vệ ĐATN Học kỳ 1 2026-2027',
                    bodySnapshot: {
                        kind: 'GRADUATION_RESULT_RECOGNITION',
                        semesterName: 'Học kỳ 1 2026-2027',
                        passedCount: 1,
                        students: [
                            {
                                stt: 1,
                                studentCode: '2224802010001',
                                studentName: 'Nguyễn Văn An',
                                topicTitle: 'Hệ thống quản lý ĐATN',
                                mentorName: 'TS. Trần Minh Quân',
                                councilName: 'Hội đồng Bảo vệ 01',
                                finalScore: 8.7,
                            },
                        ],
                    },
                },
            ];

            it.each(adminDecisionCases)(
                'returns 200 with valid DOCX buffer (PK header) for $decisionType',
                async (testCase) => {
                    prisma.administrativeDecision.findUnique.mockResolvedValue({
                        id: testCase.id,
                        decisionType: testCase.decisionType,
                        decisionNumber: testCase.decisionNumber,
                        title: testCase.title,
                        signedDate: new Date('2026-11-15T00:00:00.000Z'),
                        signerTitle: 'HIỆU TRƯỞNG',
                        signerName: 'TS. Đoàn Ngọc Xuân',
                        preambleText: null,
                        status: 'ISSUED',
                        semester: { id: 12, code: 'HK1-2627', name: 'Học kỳ 1 2026-2027' },
                        council: testCase.decisionType === 'COUNCIL_ESTABLISHMENT'
                            ? { id: 5, name: 'Hội đồng Bảo vệ 01', councilType: 'DEFENSE_COUNCIL', location: 'Phòng E2-301', defenseDate: new Date('2026-12-01T01:00:00.000Z') }
                            : null,
                        issuedBy: { id: SECRETARY_USER.id, fullName: SECRETARY_USER.fullName, code: SECRETARY_USER.code },
                        revokedBy: null,
                        signedPdfAsset: null,
                        bodySnapshot: testCase.bodySnapshot,
                    });

                    const res = await request(app)
                        .get(`/api/administrative-decisions/${testCase.id}/export-docx`)
                        .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
                        .buffer(true)
                        .parse(binaryParser);

                    expect(res.status).toBe(200);
                    expect(res.headers['content-type']).toContain(DOCX_MIME);
                    expect(Buffer.isBuffer(res.body)).toBe(true);
                    expect(res.body.length).toBeGreaterThan(100);
                    expect(res.body.subarray(0, 2).toString('ascii')).toBe('PK');
                },
            );
        });
    });

    describe('2. Council Defense Packet ZIP (GET /api/councils/:id/defense-packet)', () => {
        const mockCouncil = {
            id: 55,
            name: 'Hội đồng Bảo vệ CNTT 01',
            councilType: 'DEFENSE_COUNCIL',
            location: 'Phòng E2-301',
            defenseDate: new Date('2026-12-10T01:00:00.000Z'),
            semester: {
                id: 12,
                code: 'HK1-2627',
                name: 'Học kỳ 1 2026-2027',
                lockedDefenseRubricVersionId: null,
            },
            rubricVersion: {
                id: 7,
                name: 'Rubric ĐATN 2026',
                categories: [
                    {
                        id: 1,
                        name: 'Nội dung chuyên môn',
                        orderIndex: 1,
                        criteria: [
                            { id: 11, name: 'Tính thực tiễn và khoa học', maxScore: 4, orderIndex: 1 },
                            { id: 12, name: 'Mức độ hoàn thiện sản phẩm', maxScore: 6, orderIndex: 2 },
                        ],
                    },
                ],
            },
            members: [
                {
                    id: 1,
                    lecturerId: 301,
                    roleInCouncil: 'CHAIRMAN',
                    isActive: true,
                    isScoringMember: true,
                    lecturer: {
                        id: 301,
                        fullName: 'Nguyễn Văn Chủ Tịch',
                        email: 'chutich@tdmu.edu.vn',
                        code: 'GV101',
                        department: 'Công Nghệ Thông Tin',
                        academicTitle: 'PHO_GIAO_SU',
                    },
                },
                {
                    id: 2,
                    lecturerId: 302,
                    roleInCouncil: 'SECRETARY',
                    isActive: true,
                    isScoringMember: true,
                    lecturer: {
                        id: 302,
                        fullName: 'Trần Thị Thư Ký HĐ',
                        email: 'thukyhd@tdmu.edu.vn',
                        code: 'GV102',
                        department: 'Công Nghệ Thông Tin',
                        academicTitle: 'THAC_SI',
                    },
                },
            ],
            outlineRegistrations: [],
            defenseRegistrations: [
                {
                    id: 701,
                    student: {
                        id: 901,
                        fullName: 'Phạm Minh Tuấn',
                        code: '2224802010010',
                        email: 'tuan@student.tdmu.edu.vn',
                        department: 'Công Nghệ Thông Tin',
                        studentProfile: {
                            className: 'D22CNTT02',
                            major: 'Công Nghệ Thông Tin',
                        },
                    },
                    topic: {
                        id: 401,
                        title: 'Ứng dụng AI hỗ trợ phân loại văn bản hành chính',
                        mentor: {
                            id: 305,
                            fullName: 'Lê Hoàng Nam',
                            academicTitle: 'TIEN_SI',
                            department: 'Công Nghệ Thông Tin',
                        },
                    },
                    defenseResult: null,
                },
            ],
            registrations: [],
            meetingMinutes: null,
        };

        it('returns 200 application/zip containing all 4 expected .docx files for THU_KY', async () => {
            prisma.council.findUnique.mockResolvedValue(mockCouncil);

            const res = await request(app)
                .get('/api/councils/55/defense-packet')
                .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
                .buffer(true)
                .parse(binaryParser);

            expect(res.status).toBe(200);
            expect(res.headers['content-type']).toContain('application/zip');
            expect(Buffer.isBuffer(res.body)).toBe(true);
            expect(res.body.subarray(0, 2).toString('ascii')).toBe('PK');

            const entries = await listZipEntries(res.body);
            const fileNames = entries.map((e) => e.fileName).sort();
            expect(fileNames).toEqual([
                '01_Danh_sach_SV_bao_ve.docx',
                '02_Phieu_cham_Rubric_trong.docx',
                '03_Bien_ban_hop_Hoi_dong.docx',
                '04_Danh_sach_ky_nhan_Hoi_dong.docx',
            ]);
            for (const entry of entries) {
                expect(entry.uncompressedSize).toBeGreaterThan(100);
            }
        });

        it('returns 404 when council does not exist', async () => {
            prisma.council.findUnique.mockResolvedValue(null);

            const res = await request(app)
                .get('/api/councils/9999/defense-packet')
                .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`);

            expect(res.status).toBe(404);
        });
    });

    describe('3. Milestone Bulk Reminders (5 Pre-Archive Milestones)', () => {
        const mockSemester = {
            id: 12,
            code: 'HK1-2627',
            name: 'Học kỳ 1 2026-2027',
            status: 'ONGOING',
        };

        describe('GET /api/dashboard/milestone-reminders/preview', () => {
            it('returns 200 with all 5 milestones and accurate recipient counts for THU_KY', async () => {
                prisma.semester.findFirst.mockResolvedValue(mockSemester);
                prisma.studentProjectEnrollment.findMany.mockResolvedValue([
                    {
                        studentId: 501,
                        student: { id: 501, fullName: 'SV Chưa Chọn Đề Tài', code: '2224802010101' },
                        projectCatalog: { code: 'DATN', name: 'Đồ án tốt nghiệp' },
                    },
                ]);
                // topicRegistration.findMany is called 5 times in getMilestoneReminderPreview:
                // 1) NO_TOPIC_SELECTED activeRegistrations
                // 2) BM01_MISSING
                // 3) BM02_UNSUBMITTED
                // 4) MENTOR_PENDING_BM02_BM04 (pendingBm02Regs)
                // 5) MENTOR_PENDING_BM02_BM04 (pendingBm04Regs)
                prisma.topicRegistration.findMany
                    .mockResolvedValueOnce([]) // no active reg for student 501
                    .mockResolvedValueOnce([
                        {
                            status: 'APPROVED',
                            student: { id: 502, fullName: 'SV Thiếu BM01', code: '2224802010102' },
                            topic: { title: 'Đề tài BM01' },
                        },
                    ])
                    .mockResolvedValueOnce([
                        {
                            status: 'BM01_PASSED',
                            currentBM02Submission: null,
                            student: { id: 503, fullName: 'SV Chưa Nộp BM02', code: '2224802010103' },
                            topic: { title: 'Đề tài BM02' },
                        },
                    ])
                    .mockResolvedValueOnce([
                        {
                            topic: {
                                mentor: { id: 601, fullName: 'TS. GVHD Chờ Ký', code: 'GV601' },
                            },
                        },
                    ])
                    .mockResolvedValueOnce([]);
                prisma.council.findMany.mockResolvedValue([
                    {
                        id: 70,
                        name: 'Hội đồng BV 01',
                        members: [
                            {
                                roleInCouncil: 'CHAIRMAN',
                                lecturer: { id: 602, fullName: 'PGS.TS. Chủ Tịch HĐ', code: 'GV602' },
                            },
                        ],
                    },
                ]);
                prisma.auditLog.findMany.mockResolvedValue([]);

                const res = await request(app)
                    .get('/api/dashboard/milestone-reminders/preview')
                    .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`);

                expect(res.status).toBe(200);
                expect(res.body.success).toBe(true);
                expect(res.body.data.semesterId).toBe(12);
                expect(res.body.data.milestones).toHaveLength(5);

                const types = res.body.data.milestones.map((m) => m.milestoneType);
                expect(types).toEqual([
                    'NO_TOPIC_SELECTED',
                    'BM01_MISSING',
                    'BM02_UNSUBMITTED',
                    'MENTOR_PENDING_BM02_BM04',
                    'COUNCIL_SCORE_UNLOCKED',
                ]);
                for (const m of res.body.data.milestones) {
                    expect(m.recipientCount).toBe(1);
                    expect(m.sampleRecipients).toHaveLength(1);
                }
            });
        });

        describe('POST /api/dashboard/milestone-reminders/send', () => {
            it('sends bulk notifications and writes auditLog on 200', async () => {
                prisma.semester.findUnique.mockResolvedValue(mockSemester);
                prisma.auditLog.findFirst.mockResolvedValue(null);
                prisma.topicRegistration.findMany.mockResolvedValue([
                    {
                        status: 'APPROVED',
                        student: { id: 502, fullName: 'SV Thiếu BM01', code: '2224802010102' },
                        topic: { title: 'Đề tài BM01' },
                    },
                    {
                        status: 'BM01_NEEDS_REVISION',
                        student: { id: 503, fullName: 'SV Sửa BM01', code: '2224802010103' },
                        topic: { title: 'Đề tài BM01 B' },
                    },
                ]);
                prisma.notification.createMany.mockResolvedValue({ count: 2 });
                prisma.auditLog.create.mockResolvedValue({ id: 9901 });

                const res = await request(app)
                    .post('/api/dashboard/milestone-reminders/send')
                    .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
                    .send({
                        semesterId: 12,
                        milestoneType: 'BM01_MISSING',
                        customMessage: 'Vui lòng nộp BM01 trước 17h thứ Sáu.',
                    });

                expect(res.status).toBe(200);
                expect(res.body.success).toBe(true);
                expect(res.body.data.remindedCount).toBe(2);
                expect(res.body.data.targetUserIds).toEqual([502, 503]);
                expect(prisma.notification.createMany).toHaveBeenCalledTimes(1);
                expect(prisma.auditLog.create).toHaveBeenCalledWith(
                    expect.objectContaining({
                        data: expect.objectContaining({
                            userId: SECRETARY_USER.id,
                            action: 'MILESTONE_BULK_REMIND',
                            entityType: 'Semester',
                            entityId: '12',
                        }),
                    }),
                );
            });

            it('returns 429 when an AuditLog for the same milestone exists within 10 minutes', async () => {
                prisma.semester.findUnique.mockResolvedValue(mockSemester);
                prisma.auditLog.findFirst.mockResolvedValue({
                    id: 9901,
                    createdAt: new Date(Date.now() - 2 * 60 * 1000), // 2 minutes ago
                });

                const res = await request(app)
                    .post('/api/dashboard/milestone-reminders/send')
                    .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
                    .send({
                        semesterId: 12,
                        milestoneType: 'BM01_MISSING',
                    });

                expect(res.status).toBe(429);
                expect(res.body.success).toBe(false);
                expect(res.body.error).toBe('MILESTONE_REMINDER_COOLDOWN');
                expect(prisma.notification.createMany).not.toHaveBeenCalled();
            });

            it('returns 403 for STUDENT', async () => {
                const res = await request(app)
                    .post('/api/dashboard/milestone-reminders/send')
                    .set('Authorization', `Bearer ${makeToken(STUDENT_USER)}`)
                    .send({
                        semesterId: 12,
                        milestoneType: 'BM01_MISSING',
                    });

                expect(res.status).toBe(403);
            });
        });
    });

    describe('4. Import Excel Enrollments (POST /api/project-enrollments/import-excel-file)', () => {
        const mockSemester = {
            id: 12,
            code: 'HK1-2627',
            name: 'Học kỳ 1 2026-2027',
            status: 'ONGOING',
        };
        const mockCatalog = {
            id: 3,
            code: 'DATN',
            name: 'Đồ án tốt nghiệp',
            isActive: true,
        };
        const validStudent = {
            id: 801,
            code: '2224802010501',
            fullName: 'Nguyễn Thị Hợp Lệ',
            isActive: true,
        };

        const setupImportMocks = () => {
            prisma.semester.findUnique.mockResolvedValue(mockSemester);
            prisma.projectCatalog.findUnique.mockResolvedValue(mockCatalog);
            prisma.semester.findMany.mockResolvedValue([mockSemester]);
            prisma.projectCatalog.findMany.mockResolvedValue([mockCatalog]);
            prisma.user.findMany.mockResolvedValue([validStudent]);
            prisma.topicRegistration.findMany.mockResolvedValue([]);
            prisma.studentProjectEnrollment.findMany.mockResolvedValue([]);
        };

        it('dryRun=true returns 200 distinguishing valid and invalid rows without writing to DB', async () => {
            setupImportMocks();
            const excelBuf = await buildExcelBuffer([
                {
                    studentCode: '2224802010501',
                    fullName: 'Nguyễn Thị Hợp Lệ',
                    semesterCode: 'HK1-2627',
                    projectCatalogCode: 'DATN',
                },
                {
                    studentCode: '2224802019999',
                    fullName: 'SV Không Tồn Tại',
                    semesterCode: 'HK1-2627',
                    projectCatalogCode: 'DATN',
                },
            ]);

            const res = await request(app)
                .post('/api/project-enrollments/import-excel-file')
                .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
                .field('semesterId', '12')
                .field('projectCatalogId', '3')
                .field('dryRun', 'true')
                .attach('file', excelBuf, { filename: 'ds-sv.xlsx', contentType: XLSX_MIME });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.data.dryRun).toBe(true);
            expect(res.body.data.totalRows).toBe(2);
            expect(res.body.data.validCount).toBe(1);
            expect(res.body.data.invalidCount).toBe(1);
            expect(res.body.data.rows[0]).toMatchObject({
                studentCode: '2224802010501',
                valid: true,
                errors: [],
            });
            expect(res.body.data.rows[1].valid).toBe(false);
            expect(res.body.data.rows[1].errors.length).toBeGreaterThan(0);

            expect(prisma.studentProjectEnrollment.create).not.toHaveBeenCalled();
            expect(prisma.studentProjectEnrollment.update).not.toHaveBeenCalled();
            expect(prisma.$transaction).not.toHaveBeenCalled();
        });

        it('dryRun=false writes studentProjectEnrollment and cleans up uploaded temp file', async () => {
            setupImportMocks();
            prisma.studentProjectEnrollment.findUnique.mockResolvedValue(null);
            prisma.studentProjectEnrollment.create.mockResolvedValue({
                id: 1001,
                studentId: validStudent.id,
                semesterId: mockSemester.id,
                projectCatalogId: mockCatalog.id,
                status: 'ACTIVE',
                source: 'EXCEL',
            });
            prisma.notification.createMany.mockResolvedValue({ count: 1 });

            const tempDir = getTempUploadDir();
            const beforeFiles = new Set(fs.existsSync(tempDir) ? fs.readdirSync(tempDir) : []);

            const excelBuf = await buildExcelBuffer([
                {
                    studentCode: '2224802010501',
                    fullName: 'Nguyễn Thị Hợp Lệ',
                    semesterCode: 'HK1-2627',
                    projectCatalogCode: 'DATN',
                },
            ]);

            const res = await request(app)
                .post('/api/project-enrollments/import-excel-file')
                .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
                .field('semesterId', '12')
                .field('projectCatalogId', '3')
                .field('dryRun', 'false')
                .attach('file', excelBuf, { filename: 'ds-sv.xlsx', contentType: XLSX_MIME });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.data.dryRun).toBe(false);
            expect(res.body.data.createdCount).toBe(1);
            expect(res.body.data.updatedCount).toBe(0);
            expect(res.body.data.invalidCount).toBe(0);
            expect(prisma.studentProjectEnrollment.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        studentId: validStudent.id,
                        semesterId: mockSemester.id,
                        projectCatalogId: mockCatalog.id,
                        status: 'ACTIVE',
                        source: 'EXCEL',
                    }),
                }),
            );

            // Verify temp file was cleaned up
            const afterFiles = fs.existsSync(tempDir) ? fs.readdirSync(tempDir) : [];
            const leakedFiles = afterFiles.filter((f) => !beforeFiles.has(f));
            expect(leakedFiles).toEqual([]);
        });
    });
});
