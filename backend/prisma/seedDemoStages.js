require('dotenv').config();

process.env.DB_POOL_MAX = '5';
process.env.DB_POOL_CONNECTION_TIMEOUT_MS = '60000';
process.env.DB_POOL_IDLE_TIMEOUT_MS = '60000';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const prisma = require('../src/config/database');
const { DEFAULT_POLICY } = require('../src/services/workflowPolicyService');
const { computeCanonicalPayloadHash } = require('../src/services/electronicSignatureService');

const LEGACY_DEMO_CODES = [
  'DEMO-GD1-DANG-KY',
  'DEMO-GD2-DE-CUONG-BM01',
  'DEMO-GD3-QD-GIAO-DE-TAI',
  'DEMO-GD4-DU-DK-BAO-VE',
];

const STAGE_SEMESTER_CODES = [
  'DATN-HK2-2026-27',
  'DATN-HK1-2027-28',
  'DATN-HK2-2027-28',
  'DATN-HK1-2028-29',
];

function vnDate(isoLocal) {
  return new Date(`${isoLocal}+07:00`);
}

function addDays(baseDate, days) {
  return new Date(baseDate.getTime() + days * 86400000);
}

function checksum(payload) {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

async function cleanupDemoSemester(semesterId) {
  const regs = await prisma.topicRegistration.findMany({
    where: { semesterId },
    select: { id: true },
  });
  const regIds = regs.map((r) => r.id);

  if (regIds.length > 0) {
    await prisma.topicRegistration.updateMany({
      where: { id: { in: regIds } },
      data: { currentBM02SubmissionId: null },
    });
    await prisma.electronicSignatureEvent.deleteMany({
      where: { registrationId: { in: regIds } },
    });
    await prisma.bM04Evaluation.deleteMany({
      where: { registrationId: { in: regIds } },
    });
    await prisma.bM03MeetingEntry.deleteMany({
      where: { registrationId: { in: regIds } },
    });
    await prisma.bM03ProgressRecord.deleteMany({
      where: { registrationId: { in: regIds } },
    });
    await prisma.assignmentDecision.deleteMany({
      where: { registrationId: { in: regIds } },
    });
    await prisma.topicAssignmentDecisionItem.deleteMany({
      where: { registrationId: { in: regIds } },
    });
    await prisma.submission.deleteMany({
      where: { registrationId: { in: regIds } },
    });
    await prisma.task.deleteMany({
      where: { registrationId: { in: regIds } },
    });
    await prisma.bM02Submission.deleteMany({
      where: { registrationId: { in: regIds } },
    });
    await prisma.topicRegistration.deleteMany({
      where: { id: { in: regIds } },
    });
  }

  await prisma.administrativeDecision.deleteMany({ where: { semesterId } });
  await prisma.topicAssignmentDecision.deleteMany({ where: { semesterId } });
  await prisma.topic.deleteMany({ where: { semesterId } });
  await prisma.studentProjectEnrollment.deleteMany({ where: { semesterId } });
  await prisma.lecturerProjectAssignment.deleteMany({ where: { semesterId } });
  await prisma.semester.update({
    where: { id: semesterId },
    data: { lockedPolicyVersionId: null, lockedDefenseRubricVersionId: null },
  });
  await prisma.periodWorkflowPolicyVersion.deleteMany({ where: { semesterId } });
  await prisma.semester.delete({ where: { id: semesterId } });
}

async function cleanupLegacyDemoSemesters() {
  const legacySems = await prisma.semester.findMany({
    where: { code: { in: LEGACY_DEMO_CODES } },
    select: { id: true, code: true },
  });
  for (const sem of legacySems) {
    console.log(`[seed:demo-stages] Dọn dẹp đợt mẫu cũ ${sem.code} (id=${sem.id})...`);
    await cleanupDemoSemester(sem.id);
  }
}

async function resolveSharedActors() {
  let adminUser = await prisma.user.findUnique({ where: { email: 'admin@tdmu.edu.vn' } });
  if (!adminUser) {
    adminUser = await prisma.user.findFirst({ where: { role: 'ADMIN' }, orderBy: { id: 'asc' } });
  }
  if (!adminUser) throw new Error('Không tìm thấy tài khoản ADMIN trong DB.');

  let secretaryUser = await prisma.user.findUnique({ where: { email: 'thuky@tdmu.edu.vn' } });
  if (!secretaryUser) {
    secretaryUser = await prisma.user.findFirst({
      where: {
        role: 'LECTURER',
        permissionGroups: { some: { permissionGroup: { code: 'THU_KY' } } },
      },
      orderBy: { id: 'asc' },
    });
  }
  if (!secretaryUser) throw new Error('Không tìm thấy tài khoản Thư ký (THU_KY) trong DB.');

  let directorUser = await prisma.user.findUnique({ where: { email: 'luanhnt@tdmu.edu.vn' } });
  if (!directorUser) {
    directorUser = await prisma.user.findFirst({
      where: {
        role: 'LECTURER',
        permissionGroups: { some: { permissionGroup: { code: 'GIAM_DOC_CHUONG_TRINH' } } },
      },
      orderBy: { id: 'asc' },
    });
  }
  if (!directorUser) directorUser = adminUser;

  let catalog = await prisma.projectCatalog.findUnique({ where: { code: 'DATN' } });
  if (!catalog) {
    catalog = await prisma.projectCatalog.findFirst({ orderBy: { id: 'asc' } });
  }
  if (!catalog) throw new Error('Không tìm thấy ProjectCatalog trong DB.');

  const activeRubric = await prisma.rubricVersion.findFirst({
    where: { isActive: true },
    orderBy: { id: 'desc' },
  });

  const gvhdGroup = await prisma.permissionGroup.findUnique({
    where: { code: 'GVHD' },
    select: { id: true },
  });
  if (!gvhdGroup) throw new Error('Không tìm thấy nhóm quyền GVHD trong DB.');

  return {
    adminUser,
    secretaryUser,
    directorUser,
    catalog,
    activeRubric,
    gvhdGroupId: gvhdGroup.id,
  };
}

async function ensureStagePair(stageConfig, passwordHash, gvhdGroupId) {
  const { lecturer, student } = stageConfig;

  const mentorUser = await prisma.user.upsert({
    where: { email: lecturer.email },
    update: {
      fullName: lecturer.fullName,
      code: lecturer.code,
      role: 'LECTURER',
      department: lecturer.department,
      academicTitle: lecturer.academicTitle,
      expertiseAreas: lecturer.expertiseAreas,
      isActive: true,
    },
    create: {
      email: lecturer.email,
      passwordHash,
      fullName: lecturer.fullName,
      code: lecturer.code,
      role: 'LECTURER',
      department: lecturer.department,
      academicTitle: lecturer.academicTitle,
      expertiseAreas: lecturer.expertiseAreas,
      phone: lecturer.phone,
      isActive: true,
    },
  });

  await prisma.userPermissionGroup.createMany({
    data: [{ userId: mentorUser.id, permissionGroupId: gvhdGroupId }],
    skipDuplicates: true,
  });

  const studentUserRaw = await prisma.user.upsert({
    where: { email: student.email },
    update: {
      fullName: student.fullName,
      code: student.code,
      role: 'STUDENT',
      department: student.major,
      isActive: true,
    },
    create: {
      email: student.email,
      passwordHash,
      fullName: student.fullName,
      code: student.code,
      role: 'STUDENT',
      department: student.major,
      phone: student.phone,
      isActive: true,
    },
  });

  await prisma.studentProfile.upsert({
    where: { studentId: studentUserRaw.id },
    update: {
      gender: student.gender,
      dateOfBirth: new Date(student.dateOfBirth),
      className: student.className,
      major: student.major,
      academicYear: student.academicYear,
      placeOfBirth: 'Bình Dương',
    },
    create: {
      studentId: studentUserRaw.id,
      gender: student.gender,
      dateOfBirth: new Date(student.dateOfBirth),
      className: student.className,
      major: student.major,
      academicYear: student.academicYear,
      placeOfBirth: 'Bình Dương',
    },
  });

  const studentUser = await prisma.user.findUnique({
    where: { id: studentUserRaw.id },
    include: { studentProfile: true },
  });

  return { mentorUser, studentUser };
}

async function createBaseSemesterWithAssignments({
  semesterData,
  sharedActors,
  mentorUser,
  studentUser,
}) {
  const { adminUser, catalog, activeRubric } = sharedActors;

  const semester = await prisma.semester.create({
    data: semesterData,
  });

  const semPolicy = {
    ...DEFAULT_POLICY,
    bm03MidtermEvaluationOpenAt: semester.bm03MidtermEvaluationOpenAt?.toISOString() || null,
    bm03FinalizationOpenAt: semester.bm03FinalizationOpenAt?.toISOString() || null,
  };

  const policy = await prisma.periodWorkflowPolicyVersion.create({
    data: {
      semesterId: semester.id,
      version: 1,
      policy: semPolicy,
      checksum: checksum(semPolicy),
      isActive: true,
      createdById: adminUser.id,
    },
  });

  await prisma.semester.update({
    where: { id: semester.id },
    data: {
      lockedPolicyVersionId: policy.id,
      lockedDefenseRubricVersionId: activeRubric ? activeRubric.id : null,
    },
  });

  await prisma.lecturerProjectAssignment.create({
    data: {
      lecturerId: mentorUser.id,
      semesterId: semester.id,
      projectCatalogId: catalog.id,
      plannedQuota: 10,
      status: 'ACTIVE',
      assignedById: adminUser.id,
    },
  });

  await prisma.studentProjectEnrollment.create({
    data: {
      studentId: studentUser.id,
      semesterId: semester.id,
      projectCatalogId: catalog.id,
      status: 'ACTIVE',
      source: 'SEED',
    },
  });

  return { semester, policy };
}

function buildStudentSnapshot(studentUser, cohort) {
  return {
    id: studentUser.id,
    code: studentUser.code,
    fullName: studentUser.fullName,
    email: studentUser.email,
    className: studentUser.studentProfile?.className || 'D23CNTT01',
    major: studentUser.studentProfile?.major || studentUser.department || 'Công nghệ thông tin',
    academicYear: studentUser.studentProfile?.academicYear || cohort,
  };
}

function buildMentorSnapshot(mentorUser) {
  return {
    id: mentorUser.id,
    fullName: mentorUser.fullName,
    email: mentorUser.email,
    code: mentorUser.code,
  };
}

const STAGE_CONFIGS = [
  {
    code: STAGE_SEMESTER_CODES[0],
    name: 'Đồ án Tốt nghiệp - HK2 2026-2027 (GĐ Đăng ký đề tài)',
    lecturer: {
      email: 'gv.hk22627@tdmu.edu.vn',
      code: 'GVDEMO01',
      fullName: 'Trần Quốc Minh',
      academicTitle: 'TIEN_SI',
      department: 'Công Nghệ Thông Tin',
      expertiseAreas: ['Trí tuệ nhân tạo', 'Công nghệ phần mềm'],
      phone: '0909100001',
    },
    student: {
      email: '2324802010001@student.tdmu.edu.vn',
      code: '2324802010001',
      fullName: 'Phạm Minh Anh',
      gender: 'FEMALE',
      dateOfBirth: '2005-03-15T00:00:00.000Z',
      className: 'D23CNTT01',
      major: 'Công nghệ thông tin',
      academicYear: '2023-2027',
      phone: '0919100001',
    },
  },
  {
    code: STAGE_SEMESTER_CODES[1],
    name: 'Đồ án Tốt nghiệp - HK1 2027-2028 (GĐ Nộp & duyệt Đề cương BM01)',
    lecturer: {
      email: 'gv.hk12728@tdmu.edu.vn',
      code: 'GVDEMO02',
      fullName: 'Lê Hoàng Phúc',
      academicTitle: 'THAC_SI',
      department: 'Hệ thống Thông tin',
      expertiseAreas: ['Thị giác máy tính', 'Hệ thống thông tin'],
      phone: '0909100002',
    },
    student: {
      email: '2324801030002@student.tdmu.edu.vn',
      code: '2324801030002',
      fullName: 'Nguyễn Gia Huy',
      gender: 'MALE',
      dateOfBirth: '2005-07-20T00:00:00.000Z',
      className: 'D23KTPM01',
      major: 'Kỹ thuật phần mềm',
      academicYear: '2023-2027',
      phone: '0919100002',
    },
  },
  {
    code: STAGE_SEMESTER_CODES[2],
    name: 'Đồ án Tốt nghiệp - HK2 2027-2028 (GĐ Thư ký xuất DS & tải lên QĐ giao đề tài)',
    lecturer: {
      email: 'gv.hk22728@tdmu.edu.vn',
      code: 'GVDEMO03',
      fullName: 'Nguyễn Thị Lan Anh',
      academicTitle: 'TIEN_SI',
      department: 'Công Nghệ Thông Tin',
      expertiseAreas: ['Đồ thị tri thức', 'Khoa học dữ liệu'],
      phone: '0909100003',
    },
    student: {
      email: '2424802010003@student.tdmu.edu.vn',
      code: '2424802010003',
      fullName: 'Trần Ngọc Bảo Hân',
      gender: 'FEMALE',
      dateOfBirth: '2006-02-11T00:00:00.000Z',
      className: 'D24CNTT01',
      major: 'Công nghệ thông tin',
      academicYear: '2024-2028',
      phone: '0919100003',
    },
  },
  {
    code: STAGE_SEMESTER_CODES[3],
    name: 'Đồ án Tốt nghiệp - HK1 2028-2029 (GĐ Thư ký xuất DS đủ ĐK bảo vệ & QĐ hành chính)',
    lecturer: {
      email: 'gv.hk12829@tdmu.edu.vn',
      code: 'GVDEMO04',
      fullName: 'Võ Thanh Tùng',
      academicTitle: 'THAC_SI',
      department: 'Hệ thống Thông tin',
      expertiseAreas: ['Cơ sở dữ liệu phân tán', 'Điện toán đám mây'],
      phone: '0909100004',
    },
    student: {
      email: '2424801030004@student.tdmu.edu.vn',
      code: '2424801030004',
      fullName: 'Đặng Hữu Khang',
      gender: 'MALE',
      dateOfBirth: '2006-09-05T00:00:00.000Z',
      className: 'D24KTPM01',
      major: 'Kỹ thuật phần mềm',
      academicYear: '2024-2028',
      phone: '0919100004',
    },
  },
];

async function seedStage1(config, sharedActors, pair, force) {
  const { code, name } = config;
  const existing = await prisma.semester.findUnique({ where: { code } });
  if (existing) {
    if (!force) {
      console.log(`[seed:demo-stages] Đợt ${code} đã tồn tại, bỏ qua (dùng --force để tạo lại).`);
      return;
    }
    console.log(`[seed:demo-stages] Xóa dữ liệu cũ của đợt ${code} (--force)...`);
    await cleanupDemoSemester(existing.id);
  }

  const { mentorUser, studentUser } = pair;
  const { semester } = await createBaseSemesterWithAssignments({
    sharedActors,
    mentorUser,
    studentUser,
    semesterData: {
      code,
      name,
      status: 'REGISTRATION',
      registrationOpen: true,
      startDate: vnDate('2026-12-25T00:00:00'),
      registrationDeadline: vnDate('2027-01-18T23:59:00'),
      outlineSubmissionOpenAt: vnDate('2027-01-20T00:00:00'),
      outlineSubmissionDeadline: vnDate('2027-02-15T23:59:00'),
      bm03MidtermEvaluationOpenAt: vnDate('2027-03-15T00:00:00'),
      midtermReportDate: vnDate('2027-04-05T23:59:00'),
      bm03FinalizationOpenAt: vnDate('2027-05-05T00:00:00'),
      defenseDate: vnDate('2027-05-28T08:00:00'),
      endDate: vnDate('2027-06-15T23:59:00'),
    },
  });

  await prisma.topic.createMany({
    data: [
      {
        semesterId: semester.id,
        projectCatalogId: sharedActors.catalog.id,
        mentorId: mentorUser.id,
        proposedById: mentorUser.id,
        maxStudents: 1,
        title: 'Xây dựng hệ thống trợ lý AI hỗ trợ quản lý đồ án tốt nghiệp',
        description: 'Đề tài HK2 2026-2027 mở cho sinh viên chọn đăng ký trực tiếp hoặc đề xuất đề tài mới.',
        status: 'APPROVED',
      },
      {
        semesterId: semester.id,
        projectCatalogId: sharedActors.catalog.id,
        mentorId: mentorUser.id,
        proposedById: mentorUser.id,
        maxStudents: 1,
        title: 'Phát triển nền tảng phân tích dữ liệu học tập sinh viên thời gian thực',
        description: 'Đề tài HK2 2026-2027 sử dụng kiến trúc dữ liệu thời gian thực và trực quan hóa.',
        status: 'APPROVED',
      },
    ],
  });

  console.log(`[seed:demo-stages] Đã tạo đợt ${code} (id=${semester.id}) | GVHD: ${mentorUser.code} | SV: ${studentUser.code} (chưa đăng ký).`);
}

async function seedStage2(config, sharedActors, pair, force) {
  const { code, name } = config;
  const existing = await prisma.semester.findUnique({ where: { code } });
  if (existing) {
    if (!force) {
      console.log(`[seed:demo-stages] Đợt ${code} đã tồn tại, bỏ qua (dùng --force để tạo lại).`);
      return;
    }
    console.log(`[seed:demo-stages] Xóa dữ liệu cũ của đợt ${code} (--force)...`);
    await cleanupDemoSemester(existing.id);
  }

  const { mentorUser, studentUser } = pair;
  const { semester, policy } = await createBaseSemesterWithAssignments({
    sharedActors,
    mentorUser,
    studentUser,
    semesterData: {
      code,
      name,
      status: 'ONGOING',
      registrationOpen: false,
      startDate: vnDate('2026-12-01T00:00:00'),
      registrationDeadline: vnDate('2026-12-18T23:59:00'),
      outlineSubmissionOpenAt: vnDate('2026-12-20T00:00:00'),
      outlineSubmissionDeadline: vnDate('2027-01-15T23:59:00'),
      bm03MidtermEvaluationOpenAt: vnDate('2027-02-20T00:00:00'),
      midtermReportDate: vnDate('2027-03-10T23:59:00'),
      bm03FinalizationOpenAt: vnDate('2027-04-15T00:00:00'),
      defenseDate: vnDate('2027-05-10T08:00:00'),
      endDate: vnDate('2027-05-30T23:59:00'),
    },
  });

  const topic = await prisma.topic.create({
    data: {
      semesterId: semester.id,
      projectCatalogId: sharedActors.catalog.id,
      mentorId: mentorUser.id,
      proposedById: mentorUser.id,
      maxStudents: 1,
      title: 'Ứng dụng thị giác máy tính nhận diện điểm danh thông minh',
      description: 'Đề tài HK1 2027-2028 đang trong giai đoạn nộp và thẩm định đề cương BM01.',
      status: 'APPROVED',
    },
  });

  const registration = await prisma.topicRegistration.create({
    data: {
      studentId: studentUser.id,
      semesterId: semester.id,
      topicId: topic.id,
      periodPolicyVersionId: policy.id,
      status: 'APPROVED',
      outlineReviewStatus: 'PENDING',
      stateVersion: 1,
    },
  });

  await prisma.task.create({
    data: {
      registrationId: registration.id,
      title: 'BM01 - Đề cương chi tiết đồ án',
      taskType: 'BM01',
      status: 'OPEN',
    },
  });

  console.log(`[seed:demo-stages] Đã tạo đợt ${code} (id=${semester.id}) | GVHD: ${mentorUser.code} | SV: ${studentUser.code} (APPROVED, chờ BM01).`);
}

async function seedStage3(config, sharedActors, pair, force) {
  const { code, name } = config;
  const existing = await prisma.semester.findUnique({ where: { code } });
  if (existing) {
    if (!force) {
      console.log(`[seed:demo-stages] Đợt ${code} đã tồn tại, bỏ qua (dùng --force để tạo lại).`);
      return;
    }
    console.log(`[seed:demo-stages] Xóa dữ liệu cũ của đợt ${code} (--force)...`);
    await cleanupDemoSemester(existing.id);
  }

  const { mentorUser, studentUser } = pair;
  const { semester, policy } = await createBaseSemesterWithAssignments({
    sharedActors,
    mentorUser,
    studentUser,
    semesterData: {
      code,
      name,
      status: 'ONGOING',
      registrationOpen: false,
      startDate: vnDate('2026-11-05T00:00:00'),
      registrationDeadline: vnDate('2026-11-20T23:59:00'),
      outlineSubmissionOpenAt: vnDate('2026-11-22T00:00:00'),
      outlineSubmissionDeadline: vnDate('2026-12-12T23:59:00'),
      bm03MidtermEvaluationOpenAt: vnDate('2027-01-25T00:00:00'),
      midtermReportDate: vnDate('2027-02-12T23:59:00'),
      bm03FinalizationOpenAt: vnDate('2027-03-15T00:00:00'),
      defenseDate: vnDate('2027-04-08T08:00:00'),
      endDate: vnDate('2027-04-28T23:59:00'),
    },
  });

  const topic = await prisma.topic.create({
    data: {
      semesterId: semester.id,
      projectCatalogId: sharedActors.catalog.id,
      mentorId: mentorUser.id,
      proposedById: mentorUser.id,
      maxStudents: 1,
      title: 'Hệ thống gợi ý lộ trình học tập cá nhân hóa dựa trên đồ thị tri thức',
      description: 'Đề tài HK2 2027-2028 đã duyệt BM02, sẵn sàng để Thư ký lập & xuất QĐ giao đề tài.',
      status: 'APPROVED',
    },
  });

  const registration = await prisma.topicRegistration.create({
    data: {
      studentId: studentUser.id,
      semesterId: semester.id,
      topicId: topic.id,
      periodPolicyVersionId: policy.id,
      status: 'BM02_APPROVED',
      outlineReviewStatus: 'PASSED',
      bm01ApprovedTitleSnapshot: topic.title,
      decisionNumber: null,
      decisionDate: null,
      decisionPublishedAt: null,
      stateVersion: 3,
    },
  });

  const bm02 = await prisma.bM02Submission.create({
    data: {
      registrationId: registration.id,
      versionNo: 1,
      attemptNo: 1,
      outcome: 'APPROVED',
      content: `Đơn đăng ký đề tài chính thức BM02 của sinh viên ${studentUser.fullName} (${studentUser.code}).`,
      bm01ApprovedTitle: topic.title,
      bm02ProposedTitle: topic.title,
      studentSnapshot: buildStudentSnapshot(studentUser, 'D24'),
      mentorSnapshot: buildMentorSnapshot(mentorUser),
      fileUrl: `/uploads/bm02/BM02_${code}_${studentUser.code}.pdf`,
      fileName: `BM02_${code}_${studentUser.code}.pdf`,
      submittedById: studentUser.id,
      submittedAt: vnDate('2026-12-18T10:00:00'),
      reviewedById: sharedActors.directorUser.id,
      reviewedAt: vnDate('2026-12-26T15:00:00'),
      notifiedAt: vnDate('2026-12-26T15:05:00'),
      policyVersionId: policy.id,
    },
  });

  await Promise.all([
    prisma.topicRegistration.update({
      where: { id: registration.id },
      data: { currentBM02SubmissionId: bm02.id },
    }),
    prisma.task.createMany({
      data: [
        { registrationId: registration.id, title: 'BM01 - Đề cương chi tiết đồ án', taskType: 'BM01', status: 'COMPLETED' },
        { registrationId: registration.id, title: 'Nộp đơn đăng ký đề tài chính thức (BM02)', taskType: 'BM02', status: 'COMPLETED' },
      ],
    }),
  ]);

  console.log(`[seed:demo-stages] Đã tạo đợt ${code} (id=${semester.id}) | GVHD: ${mentorUser.code} | SV: ${studentUser.code} (BM02_APPROVED, chờ QĐ giao đề tài).`);
}

async function seedStage4(config, sharedActors, pair, force) {
  const { code, name } = config;
  const existing = await prisma.semester.findUnique({ where: { code } });
  if (existing) {
    if (!force) {
      console.log(`[seed:demo-stages] Đợt ${code} đã tồn tại, bỏ qua (dùng --force để tạo lại).`);
      return;
    }
    console.log(`[seed:demo-stages] Xóa dữ liệu cũ của đợt ${code} (--force)...`);
    await cleanupDemoSemester(existing.id);
  }

  const { mentorUser, studentUser } = pair;
  const { semester, policy } = await createBaseSemesterWithAssignments({
    sharedActors,
    mentorUser,
    studentUser,
    semesterData: {
      code,
      name,
      status: 'DEFENSE',
      registrationOpen: false,
      startDate: vnDate('2026-08-15T00:00:00'),
      registrationDeadline: vnDate('2026-08-30T23:59:00'),
      outlineSubmissionOpenAt: vnDate('2026-09-02T00:00:00'),
      outlineSubmissionDeadline: vnDate('2026-09-25T23:59:00'),
      bm03MidtermEvaluationOpenAt: vnDate('2026-11-01T00:00:00'),
      midtermReportDate: vnDate('2026-11-15T23:59:00'),
      bm03FinalizationOpenAt: vnDate('2026-12-10T00:00:00'),
      defenseDate: vnDate('2027-01-12T08:00:00'),
      endDate: vnDate('2027-01-28T23:59:00'),
      defenseEligibleListPublishedAt: null,
    },
  });

  const topic = await prisma.topic.create({
    data: {
      semesterId: semester.id,
      projectCatalogId: sharedActors.catalog.id,
      mentorId: mentorUser.id,
      proposedById: mentorUser.id,
      maxStudents: 1,
      title: 'Tối ưu hóa hiệu năng truy vấn trên hệ quản trị cơ sở dữ liệu phân tán',
      description: 'Đề tài HK1 2028-2029 đã hoàn tất BM04, sẵn sàng cho Thư ký xuất DS đủ ĐK bảo vệ & lập QĐ hành chính.',
      status: 'APPROVED',
    },
  });

  const decisionDate = vnDate('2026-10-08T09:00:00');
  const decisionNumber = 'QĐ-DATN-HK1-2829-01/QĐ-VCNT';
  const assignmentDecisionBatch = await prisma.topicAssignmentDecision.create({
    data: {
      semesterId: semester.id,
      decisionNumber,
      decisionDate,
      decisionPublishedAt: decisionDate,
      signerName: 'TS. Huỳnh Nguyễn Thành Luân',
      signerTitle: 'KT. HIỆU TRƯỞNG - PHÓ HIỆU TRƯỞNG',
      issuedById: sharedActors.directorUser.id,
      policyVersionId: policy.id,
      status: 'PUBLISHED',
      idempotencyKey: `demo-hk1-2829-decision-${semester.id}`,
    },
  });

  const registration = await prisma.topicRegistration.create({
    data: {
      studentId: studentUser.id,
      semesterId: semester.id,
      topicId: topic.id,
      periodPolicyVersionId: policy.id,
      status: 'DEFENSE_ELIGIBLE',
      outlineReviewStatus: 'PASSED',
      bm01ApprovedTitleSnapshot: topic.title,
      decisionNumber,
      decisionDate,
      decisionPublishedAt: decisionDate,
      defenseCouncilId: null,
      stateVersion: 5,
    },
  });

  const bm02 = await prisma.bM02Submission.create({
    data: {
      registrationId: registration.id,
      versionNo: 1,
      attemptNo: 1,
      outcome: 'APPROVED',
      content: `Đơn đăng ký đề tài chính thức BM02 của sinh viên ${studentUser.fullName} (${studentUser.code}).`,
      bm01ApprovedTitle: topic.title,
      bm02ProposedTitle: topic.title,
      studentSnapshot: buildStudentSnapshot(studentUser, 'D24'),
      mentorSnapshot: buildMentorSnapshot(mentorUser),
      fileUrl: `/uploads/bm02/BM02_${code}_${studentUser.code}.pdf`,
      fileName: `BM02_${code}_${studentUser.code}.pdf`,
      submittedById: studentUser.id,
      submittedAt: vnDate('2026-09-28T10:00:00'),
      reviewedById: sharedActors.directorUser.id,
      reviewedAt: vnDate('2026-10-03T15:00:00'),
      notifiedAt: vnDate('2026-10-03T15:05:00'),
      policyVersionId: policy.id,
    },
  });

  await Promise.all([
    prisma.topicRegistration.update({
      where: { id: registration.id },
      data: { currentBM02SubmissionId: bm02.id },
    }),
    prisma.topicAssignmentDecisionItem.create({
      data: {
        decisionId: assignmentDecisionBatch.id,
        registrationId: registration.id,
        bm02SubmissionId: bm02.id,
        approvedTitleSnapshot: topic.title,
        studentCodeSnapshot: studentUser.code || '',
        studentNameSnapshot: studentUser.fullName,
        mentorNameSnapshot: mentorUser.fullName,
      },
    }),
    prisma.assignmentDecision.create({
      data: {
        registrationId: registration.id,
        bm02SubmissionId: bm02.id,
        decisionNumber,
        issuedAt: decisionDate,
        effectiveAt: decisionDate,
        issuedById: sharedActors.directorUser.id,
        policyVersionId: policy.id,
        idempotencyKey: `demo-hk1-2829-item-${studentUser.code}`,
      },
    }),
    prisma.task.createMany({
      data: [
        { registrationId: registration.id, title: 'BM01 - Đề cương chi tiết đồ án', taskType: 'BM01', status: 'COMPLETED' },
        { registrationId: registration.id, title: 'Nộp đơn đăng ký đề tài chính thức (BM02)', taskType: 'BM02', status: 'COMPLETED' },
        { registrationId: registration.id, title: 'Phiếu nhận xét của GVHD (BM04)', taskType: 'BM04', status: 'COMPLETED' },
      ],
    }),
  ]);

  const bm03Record = await prisma.bM03ProgressRecord.create({
    data: {
      registrationId: registration.id,
      effectiveTitleSnapshot: topic.title,
      finalConclusion: 'CONTINUE_TO_BM04',
      isClosedEarly: false,
    },
  });

  const meetingDate = vnDate('2026-12-16T09:00:00');
  const meetingEntry = await prisma.bM03MeetingEntry.create({
    data: {
      bm03RecordId: bm03Record.id,
      registrationId: registration.id,
      versionNumber: 1,
      meetingDate,
      meetingMode: 'IN_PERSON',
      locationOrLink: 'Văn phòng Viện Công nghệ Số',
      discussionContent: 'Nghiệm thu sản phẩm và rà soát toàn văn báo cáo tốt nghiệp trước khi lập BM04.',
      studentCompletedWork: 'Hoàn thành 100% sản phẩm, kiểm thử ổn định và hoàn thiện báo cáo.',
      remainingIssues: 'Không có vướng mắc lớn.',
      nextTasks: 'Hoàn tất thủ tục BM04 và chuẩn bị bảo vệ.',
      expectedDeadline: addDays(meetingDate, 14),
      progressRating: 'ON_TRACK',
      isLocked: true,
      advisorSignedById: mentorUser.id,
      advisorSignedAt: meetingDate,
    },
  });

  const meetingHash = computeCanonicalPayloadHash({
    meetingId: meetingEntry.id,
    registrationId: registration.id,
    meetingDate,
  });
  await prisma.electronicSignatureEvent.create({
    data: {
      registrationId: registration.id,
      entityType: 'BM03_MEETING',
      entityId: meetingEntry.id,
      versionNumber: 1,
      signerId: mentorUser.id,
      signerRole: 'ADVISOR',
      action: 'SIGN',
      signedAt: meetingDate,
      payloadHash: meetingHash,
    },
  });

  const bm04SignedAt = vnDate('2026-12-24T14:00:00');
  const bm04Payload = {
    registrationId: registration.id,
    thesisFormatScore: 'Đạt chuẩn trình bày báo cáo tốt nghiệp của Viện.',
    researchContentScore: 'Nội dung nghiên cứu đầy đủ, phân tích rõ ràng.',
    applicabilityScore: 'Sản phẩm chạy ổn định, có tính ứng dụng thực tế.',
    attitudeScore: 'Sinh viên chủ động, nghiêm túc trong suốt quá trình thực hiện.',
    generalNotes: 'Đề nghị cho sinh viên bảo vệ trước Hội đồng.',
    advisorId: mentorUser.id,
  };
  const bm04Hash = computeCanonicalPayloadHash(bm04Payload);

  const bm04Eval = await prisma.bM04Evaluation.create({
    data: {
      registrationId: registration.id,
      semesterId: semester.id,
      studentId: studentUser.id,
      lecturerId: mentorUser.id,
      thesisFormatScore: bm04Payload.thesisFormatScore,
      researchContentScore: bm04Payload.researchContentScore,
      applicabilityScore: bm04Payload.applicabilityScore,
      attitudeScore: bm04Payload.attitudeScore,
      advisorScore: 8.5,
      advisorScoreUpdatedAt: bm04SignedAt,
      advisorScoreUpdatedById: mentorUser.id,
      conclusion: 'AGREED_FOR_DEFENSE',
      programOutcome: 'MEETS_PROGRAM_OUTCOMES',
      defenseRecommendation: 'APPROVE_FOR_DEFENSE',
      generalNotes: bm04Payload.generalNotes,
      lecturerSignature: mentorUser.fullName,
      payloadHash: bm04Hash,
      finalPdfFileUrl: `/uploads/academic-pdfs/BM04_${code}_${studentUser.code}.pdf`,
      signedAt: bm04SignedAt,
      status: 'SIGNED_APPROVED',
      isLocked: true,
      effectiveTitleSnapshot: topic.title,
      studentClassSnapshot: studentUser.studentProfile?.className || 'D24KTPM01',
      policyVersionId: policy.id,
    },
  });

  await prisma.electronicSignatureEvent.create({
    data: {
      registrationId: registration.id,
      entityType: 'BM04_EVALUATION',
      entityId: bm04Eval.id,
      versionNumber: 1,
      signerId: mentorUser.id,
      signerRole: 'ADVISOR',
      action: 'SIGN',
      signedAt: bm04SignedAt,
      payloadHash: bm04Hash,
    },
  });

  console.log(`[seed:demo-stages] Đã tạo đợt ${code} (id=${semester.id}) | GVHD: ${mentorUser.code} | SV: ${studentUser.code} (DEFENSE_ELIGIBLE, chưa công bố DS ĐK bảo vệ).`);
}

async function main() {
  const force = process.argv.includes('--force');

  console.log('[seed:demo-stages] Bắt đầu cập nhật 4 đợt đồ án theo từng giai đoạn riêng (nối tiếp từ HK2 2026-2027, tách riêng GV & SV)...');
  await cleanupLegacyDemoSemesters();

  const sharedActors = await resolveSharedActors();
  const passwordHash = await bcrypt.hash('123456', 10);

  const pairs = [];
  for (const cfg of STAGE_CONFIGS) {
    const pair = await ensureStagePair(cfg, passwordHash, sharedActors.gvhdGroupId);
    pairs.push(pair);
  }

  await seedStage1(STAGE_CONFIGS[0], sharedActors, pairs[0], force);
  await seedStage2(STAGE_CONFIGS[1], sharedActors, pairs[1], force);
  await seedStage3(STAGE_CONFIGS[2], sharedActors, pairs[2], force);
  await seedStage4(STAGE_CONFIGS[3], sharedActors, pairs[3], force);

  console.log('\n=== TÀI KHOẢN QUẢN TRỊ / THƯ KÝ (DÙNG CHUNG) ===');
  console.table([
    { VaiTro: 'Admin', Email: sharedActors.adminUser.email, MatKhau: 'admin123', Ma: sharedActors.adminUser.code },
    { VaiTro: 'Thư ký (THU_KY)', Email: sharedActors.secretaryUser.email, MatKhau: '123456', Ma: sharedActors.secretaryUser.code },
  ]);

  console.log('=== TÀI KHOẢN GVHD & SV RIÊNG CHO TỪNG ĐỢT (Mật khẩu chung: 123456) ===');
  console.table(
    STAGE_CONFIGS.map((cfg) => ({
      DotDoAn: cfg.code,
      GVHD_Email: cfg.lecturer.email,
      GVHD_Ma: cfg.lecturer.code,
      SV_Email: cfg.student.email,
      SV_Ma: cfg.student.code,
    })),
  );
}

main()
  .catch((err) => {
    console.error('[seed:demo-stages] Lỗi:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(process.exitCode || 0);
  });
