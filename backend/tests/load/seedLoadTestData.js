const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

// Prefer DIRECT_URL during bulk seeding to avoid pooler saturation
if (process.env.DIRECT_URL) {
  process.env.DATABASE_URL = process.env.DIRECT_URL;
}

const prisma = require('../../src/config/database');
const { seedPermissionCatalog } = require('../../src/services/permissionService');
const { DEFAULT_POLICY } = require('../../src/services/workflowPolicyService');
const { DEFAULT_REFERENCE_RUBRIC_4_GROUPS_14_ITEMS } = require('../../src/services/rubricService');
const { cleanupLoadTestData, MANIFEST_PATH } = require('./cleanupLoadTestData');

const TEST_PASSWORD = process.env.LOADTEST_PASSWORD || 'LoadTest@123';
const COUNCIL_COUNT = 20;
const STUDENTS_PER_COUNCIL = 5; // 20 * 5 = 100 registrations
const CONTESTED_STUDENT_COUNT = 30;
const QUOTA_STUDENT_COUNT = 12;
const THROUGHPUT_STUDENT_COUNT = 38;

function checksum(payload) {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

async function seedLoadTestData() {
  const startedAt = Date.now();
  console.log('[load:seed] Cleaning previous LOADTEST_* data (non-destructive to demo/prod rows)...');
  await cleanupLoadTestData({ silent: true, disconnect: false });

  console.log('[load:seed] Ensuring permission catalog...');
  await seedPermissionCatalog(prisma);

  const groups = await prisma.permissionGroup.findMany({
    where: { code: { in: ['QUAN_TRI_VIEN', 'GVHD', 'SYSTEM_STUDENT_BASE'] } },
  });
  const groupByCode = new Map(groups.map((g) => [g.code, g.id]));
  if (!groupByCode.get('GVHD') || !groupByCode.get('SYSTEM_STUDENT_BASE')) {
    throw new Error('Missing required permission groups (GVHD / SYSTEM_STUDENT_BASE).');
  }

  const passwordHash = await bcrypt.hash(TEST_PASSWORD, 8);
  const now = new Date();
  const days = (n) => new Date(now.getTime() + n * 86400000);

  // 1. Admin actor for loadtest metadata
  const adminUser = await prisma.user.create({
    data: {
      email: 'loadtest.admin@university.edu.vn',
      passwordHash,
      fullName: 'LOADTEST Admin',
      code: 'LT_ADMIN_01',
      role: 'ADMIN',
      department: 'Viện Công nghệ Số',
      isActive: true,
    },
  });
  if (groupByCode.get('QUAN_TRI_VIEN')) {
    await prisma.userPermissionGroup.create({
      data: { userId: adminUser.id, permissionGroupId: groupByCode.get('QUAN_TRI_VIEN') },
    });
  }

  // 2. Shared ProjectCatalog
  const catalog = await prisma.projectCatalog.create({
    data: {
      code: 'LOADTEST_CATALOG',
      name: 'LOADTEST Đồ án tốt nghiệp',
      isActive: true,
    },
  });

  // =========================================================================
  // PART A: TOPIC REGISTRATION LOAD TEST (80 students, 10 mentors, 51 topics)
  // =========================================================================
  console.log('[load:seed] Creating Registration Load Test semester, mentors, students, and topics...');
  const regSemester = await prisma.semester.create({
    data: {
      code: 'LOADTEST_REG_2026',
      name: 'LOADTEST Đợt Đăng Ký Đề Tài K6',
      status: 'ONGOING',
      startDate: days(-5),
      endDate: days(90),
      registrationDeadline: days(10),
      assignedTopicRegistrationDays: 5,
      registrationOpen: true,
    },
  });

  const regPolicy = await prisma.periodWorkflowPolicyVersion.create({
    data: {
      semesterId: regSemester.id,
      version: 1,
      policy: DEFAULT_POLICY,
      checksum: checksum(DEFAULT_POLICY),
      isActive: true,
      createdById: adminUser.id,
    },
  });
  await prisma.semester.update({
    where: { id: regSemester.id },
    data: { lockedPolicyVersionId: regPolicy.id },
  });

  // 10 Mentors for registration flow
  const regMentors = [];
  for (let i = 1; i <= 10; i += 1) {
    const idx = String(i).padStart(2, '0');
    const mentor = await prisma.user.create({
      data: {
        email: `loadtest.reg.gv${idx}@university.edu.vn`,
        passwordHash,
        fullName: `LOADTEST GVHD Reg ${idx}`,
        code: `LT_REG_GV${idx}`,
        role: 'LECTURER',
        department: 'Viện Công nghệ Số',
        academicTitle: 'THAC_SI',
        isActive: true,
      },
    });
    regMentors.push(mentor);
  }

  await prisma.userPermissionGroup.createMany({
    data: regMentors.map((m) => ({
      userId: m.id,
      permissionGroupId: groupByCode.get('GVHD'),
    })),
    skipDuplicates: true,
  });

  await prisma.lecturerProjectAssignment.createMany({
    data: regMentors.map((m) => ({
      lecturerId: m.id,
      semesterId: regSemester.id,
      projectCatalogId: catalog.id,
      plannedQuota: 10,
      status: 'ACTIVE',
      assignedById: adminUser.id,
    })),
  });

  // 80 Students for registration flow
  const totalRegStudents = CONTESTED_STUDENT_COUNT + QUOTA_STUDENT_COUNT + THROUGHPUT_STUDENT_COUNT;
  const regStudents = [];
  for (let i = 1; i <= totalRegStudents; i += 1) {
    const idx = String(i).padStart(3, '0');
    const student = await prisma.user.create({
      data: {
        email: `loadtest.reg.sv${idx}@student.tdmu.edu.vn`,
        passwordHash,
        fullName: `LOADTEST SV Reg ${idx}`,
        code: `LT_REG_SV${idx}`,
        role: 'STUDENT',
        department: 'Công nghệ thông tin',
        isActive: true,
      },
    });
    regStudents.push(student);
  }

  await prisma.userPermissionGroup.createMany({
    data: regStudents.map((s) => ({
      userId: s.id,
      permissionGroupId: groupByCode.get('SYSTEM_STUDENT_BASE'),
    })),
    skipDuplicates: true,
  });

  await prisma.studentProjectEnrollment.createMany({
    data: regStudents.map((s) => ({
      studentId: s.id,
      semesterId: regSemester.id,
      projectCatalogId: catalog.id,
      status: 'ACTIVE',
      source: 'SEED',
    })),
  });

  // Topics:
  // - 1 contested topic (Mentor 0)
  // - 12 quota-boundary topics (Mentor 1)
  // - 38 throughput topics (Mentors 2..9, max 5 each)
  const contestedTopic = await prisma.topic.create({
    data: {
      semesterId: regSemester.id,
      projectCatalogId: catalog.id,
      mentorId: regMentors[0].id,
      proposedById: regMentors[0].id,
      maxStudents: 1,
      title: 'LOADTEST Đề tài tranh chấp đơn (Contested Single Topic)',
      description: 'Dùng để kiểm thử 30 sinh viên đăng ký đồng thời cùng 1 đề tài.',
      status: 'APPROVED',
    },
  });

  const quotaMentorTopics = [];
  for (let i = 1; i <= QUOTA_STUDENT_COUNT; i += 1) {
    const t = await prisma.topic.create({
      data: {
        semesterId: regSemester.id,
        projectCatalogId: catalog.id,
        mentorId: regMentors[1].id,
        proposedById: regMentors[1].id,
        maxStudents: 1,
        title: `LOADTEST Quota Mentor Topic ${String(i).padStart(2, '0')}`,
        description: 'Dùng để kiểm thử giới hạn tối đa 10 SV/GVHD dưới tải đồng thời.',
        status: 'APPROVED',
      },
    });
    quotaMentorTopics.push(t);
  }

  const throughputTopics = [];
  for (let i = 0; i < THROUGHPUT_STUDENT_COUNT; i += 1) {
    const mentor = regMentors[2 + (i % 8)]; // 8 mentors, max 5 topics each (< 10)
    const t = await prisma.topic.create({
      data: {
        semesterId: regSemester.id,
        projectCatalogId: catalog.id,
        mentorId: mentor.id,
        proposedById: mentor.id,
        maxStudents: 1,
        title: `LOADTEST Throughput Topic ${String(i + 1).padStart(2, '0')}`,
        description: 'Dùng để kiểm thử thông lượng đăng ký đề tài phân tán.',
        status: 'APPROVED',
      },
    });
    throughputTopics.push(t);
  }

  // =========================================================================
  // PART B: 20 CONCURRENT DEFENSE COUNCILS (60 scorers, 10 mentors, 100 regs)
  // =========================================================================
  console.log('[load:seed] Creating 20 Defense Councils (60 scorers, 100 students AWAITING_SCORES)...');
  const defSemester = await prisma.semester.create({
    data: {
      code: 'LOADTEST_DEF_2026',
      name: 'LOADTEST Đợt Bảo Vệ 20 Hội Đồng K6',
      status: 'ONGOING',
      startDate: days(-120),
      endDate: days(30),
      registrationDeadline: days(-100),
      defenseDate: now,
      registrationOpen: false,
      defenseCouncilTargetSize: 20,
    },
  });

  const defPolicy = await prisma.periodWorkflowPolicyVersion.create({
    data: {
      semesterId: defSemester.id,
      version: 1,
      policy: DEFAULT_POLICY,
      checksum: checksum(DEFAULT_POLICY),
      isActive: true,
      createdById: adminUser.id,
    },
  });

  const rubric = await prisma.rubricVersion.create({
    data: {
      semesterId: defSemester.id,
      version: 'LOADTEST_RUBRIC_V1',
      title: 'LOADTEST Rubric v1 (4 nhóm - 14 tiêu chí)',
      description: DEFAULT_REFERENCE_RUBRIC_4_GROUPS_14_ITEMS.description,
      totalMaxScore: 10.0,
      status: 'ACTIVE',
      isActive: false,
      lockedAt: days(-10),
      lockedById: adminUser.id,
      publishedAt: days(-10),
      createdById: adminUser.id,
      categories: {
        create: DEFAULT_REFERENCE_RUBRIC_4_GROUPS_14_ITEMS.categories.map((cat, cIdx) => ({
          code: cat.code,
          name: cat.name,
          description: cat.description,
          maxScore: cat.maxScore,
          orderIndex: cat.orderIndex || cIdx + 1,
          criteria: {
            create: cat.criteria.map((crit, crIdx) => ({
              code: crit.code,
              label: crit.label,
              description: crit.description,
              maxScore: crit.maxScore,
              orderIndex: crit.orderIndex || crIdx + 1,
              cloCode: crit.cloCode,
              levelGoodDesc: crit.levelGoodDesc,
              levelFairDesc: crit.levelFairDesc,
              levelAverageDesc: crit.levelAverageDesc,
              levelPoorDesc: crit.levelPoorDesc,
            })),
          },
        })),
      },
    },
  });

  await prisma.semester.update({
    where: { id: defSemester.id },
    data: {
      lockedPolicyVersionId: defPolicy.id,
      lockedDefenseRubricVersionId: rubric.id,
    },
  });

  // 60 Council lecturers (disjoint from defense mentors to guarantee INV-11 = 0)
  const councilLecturers = [];
  for (let i = 1; i <= COUNCIL_COUNT * 3; i += 1) {
    const idx = String(i).padStart(3, '0');
    const lect = await prisma.user.create({
      data: {
        email: `loadtest.hd.gv${idx}@university.edu.vn`,
        passwordHash,
        fullName: `LOADTEST GV Hội Đồng ${idx}`,
        code: `LT_HD_GV${idx}`,
        role: 'LECTURER',
        department: 'Viện Công nghệ Số',
        academicTitle: i % 3 === 1 ? 'TIEN_SI' : 'THAC_SI',
        isActive: true,
      },
    });
    councilLecturers.push(lect);
  }

  // 10 Disjoint defense mentors (10 students each = 100)
  const defMentors = [];
  for (let i = 1; i <= 10; i += 1) {
    const idx = String(i).padStart(2, '0');
    const mentor = await prisma.user.create({
      data: {
        email: `loadtest.def.mn${idx}@university.edu.vn`,
        passwordHash,
        fullName: `LOADTEST GVHD Def ${idx}`,
        code: `LT_DEF_MN${idx}`,
        role: 'LECTURER',
        department: 'Viện Công nghệ Số',
        academicTitle: 'THAC_SI',
        isActive: true,
      },
    });
    defMentors.push(mentor);
  }

  await prisma.userPermissionGroup.createMany({
    data: [...councilLecturers, ...defMentors].map((u) => ({
      userId: u.id,
      permissionGroupId: groupByCode.get('GVHD'),
    })),
    skipDuplicates: true,
  });

  await prisma.lecturerProjectAssignment.createMany({
    data: defMentors.map((m) => ({
      lecturerId: m.id,
      semesterId: defSemester.id,
      projectCatalogId: catalog.id,
      plannedQuota: 10,
      status: 'ACTIVE',
      assignedById: adminUser.id,
    })),
  });

  // Create 20 Defense Councils
  const councils = [];
  for (let c = 0; c < COUNCIL_COUNT; c += 1) {
    const cNum = String(c + 1).padStart(2, '0');
    const council = await prisma.council.create({
      data: {
        semesterId: defSemester.id,
        name: `LOADTEST Hội đồng bảo vệ ${cNum}`,
        councilType: 'DEFENSE_COUNCIL',
        location: `Phòng LT.${cNum}`,
        defenseDate: now,
        meetingMode: 'IN_PERSON',
        assignmentConfirmedAt: days(-5),
        assignmentConfirmedById: adminUser.id,
        schedulePublishedAt: days(-4),
        schedulePublishedById: adminUser.id,
        scheduleConfirmedAt: days(-3),
        scheduleConfirmedById: adminUser.id,
        rubricVersionId: rubric.id,
        scoreBookLocked: false,
        isActive: true,
      },
    });

    const roles = ['CHAIRMAN', 'SECRETARY', 'REVIEWER'];
    const membersData = roles.map((roleInCouncil, rIdx) => ({
      councilId: council.id,
      lecturerId: councilLecturers[c * 3 + rIdx].id,
      roleInCouncil,
      isScoringMember: true,
      isActive: true,
      assignedById: adminUser.id,
    }));

    await prisma.councilMember.createMany({ data: membersData });

    councils.push({
      councilId: council.id,
      name: council.name,
      members: roles.map((roleInCouncil, rIdx) => ({
        userId: councilLecturers[c * 3 + rIdx].id,
        email: councilLecturers[c * 3 + rIdx].email,
        roleInCouncil,
      })),
      registrationIds: [],
    });
  }

  // Create 100 Defense Students + Topics + Registrations + BM04
  const defStudents = [];
  for (let i = 0; i < COUNCIL_COUNT * STUDENTS_PER_COUNCIL; i += 1) {
    const idx = String(i + 1).padStart(3, '0');
    const councilIndex = Math.floor(i / STUDENTS_PER_COUNCIL);
    const orderInCouncil = (i % STUDENTS_PER_COUNCIL) + 1;
    const mentor = defMentors[i % defMentors.length];

    const studentUser = await prisma.user.create({
      data: {
        email: `loadtest.def.sv${idx}@student.tdmu.edu.vn`,
        passwordHash,
        fullName: `LOADTEST SV Bảo Vệ ${idx}`,
        code: `LT_DEF_SV${idx}`,
        role: 'STUDENT',
        department: 'Công nghệ thông tin',
        isActive: true,
      },
    });
    defStudents.push(studentUser);

    await prisma.userPermissionGroup.create({
      data: {
        userId: studentUser.id,
        permissionGroupId: groupByCode.get('SYSTEM_STUDENT_BASE'),
      },
    });

    await prisma.studentProfile.create({
      data: {
        studentId: studentUser.id,
        gender: i % 2 === 0 ? 'MALE' : 'FEMALE',
        dateOfBirth: new Date('2004-05-15T00:00:00.000Z'),
        className: 'D22CNTT01',
        major: 'Công nghệ thông tin',
        academicYear: '2022 - 2026',
        placeOfBirth: 'Bình Dương',
      },
    });

    await prisma.studentProjectEnrollment.create({
      data: {
        studentId: studentUser.id,
        semesterId: defSemester.id,
        projectCatalogId: catalog.id,
        status: 'ACTIVE',
        source: 'SEED',
      },
    });

    const topic = await prisma.topic.create({
      data: {
        semesterId: defSemester.id,
        projectCatalogId: catalog.id,
        mentorId: mentor.id,
        proposedById: mentor.id,
        maxStudents: 1,
        title: `LOADTEST Đề tài bảo vệ ${idx} (HĐ ${String(councilIndex + 1).padStart(2, '0')})`,
        description: 'Đề tài phục vụ kiểm thử tải 20 hội đồng bảo vệ đồng thời.',
        status: 'APPROVED',
      },
    });

    const registration = await prisma.topicRegistration.create({
      data: {
        studentId: studentUser.id,
        semesterId: defSemester.id,
        topicId: topic.id,
        periodPolicyVersionId: defPolicy.id,
        status: 'AWAITING_SCORES',
        outlineReviewStatus: 'PASSED',
        bm01ApprovedTitleSnapshot: topic.title,
        decisionNumber: 'LOADTEST-QD-2026',
        decisionDate: days(-90),
        decisionPublishedAt: days(-90),
        defenseCouncilId: councils[councilIndex].councilId,
        defenseSessionShift: orderInCouncil <= 3 ? 'MORNING' : 'AFTERNOON',
        defenseOrderInShift: orderInCouncil <= 3 ? orderInCouncil : orderInCouncil - 3,
        defenseSequenceNo: orderInCouncil,
        stateVersion: 5,
      },
    });

    await prisma.bM04Evaluation.create({
      data: {
        registrationId: registration.id,
        semesterId: defSemester.id,
        studentId: studentUser.id,
        lecturerId: mentor.id,
        thesisFormatScore: 'Đạt chuẩn trình bày.',
        researchContentScore: 'Nội dung đầy đủ theo đề cương.',
        applicabilityScore: 'Có tính ứng dụng cao.',
        attitudeScore: 'Nghiêm túc, đúng tiến độ.',
        advisorScore: 8.5,
        advisorScoreUpdatedAt: days(-7),
        advisorScoreUpdatedById: mentor.id,
        conclusion: 'AGREED_FOR_DEFENSE',
        programOutcome: 'MEETS_PROGRAM_OUTCOMES',
        defenseRecommendation: 'APPROVE_FOR_DEFENSE',
        generalNotes: 'Đủ điều kiện bảo vệ (LOADTEST).',
        lecturerSignature: mentor.fullName,
        signedAt: days(-7),
        status: 'SIGNED_APPROVED',
        isLocked: true,
        effectiveTitleSnapshot: topic.title,
        studentClassSnapshot: 'D22CNTT01',
        policyVersionId: defPolicy.id,
      },
    });

    councils[councilIndex].registrationIds.push(registration.id);
  }

  // Build rubric criteria list for k6 payload generation
  const rubricCriteria = DEFAULT_REFERENCE_RUBRIC_4_GROUPS_14_ITEMS.categories.flatMap((cat) =>
    cat.criteria.map((c) => ({
      code: c.code,
      maxScore: c.maxScore,
    }))
  );

  // Build manifest
  const manifest = {
    generatedAt: new Date().toISOString(),
    password: TEST_PASSWORD,
    registrationTest: {
      semesterId: regSemester.id,
      contestedTopicId: contestedTopic.id,
      contestedStudents: regStudents.slice(0, CONTESTED_STUDENT_COUNT).map((s) => ({
        id: s.id,
        email: s.email,
      })),
      quotaTopicIds: quotaMentorTopics.map((t) => t.id),
      quotaStudents: regStudents
        .slice(CONTESTED_STUDENT_COUNT, CONTESTED_STUDENT_COUNT + QUOTA_STUDENT_COUNT)
        .map((s) => ({ id: s.id, email: s.email })),
      throughputTopicIds: throughputTopics.map((t) => t.id),
      throughputStudents: regStudents
        .slice(CONTESTED_STUDENT_COUNT + QUOTA_STUDENT_COUNT)
        .map((s) => ({ id: s.id, email: s.email })),
    },
    defenseTest: {
      semesterId: defSemester.id,
      rubricVersion: rubric.version,
      rubricCriteria,
      councils,
      students: defStudents.map((s) => ({ id: s.id, email: s.email })),
    },
  };

  fs.mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(2);
  console.log(`[load:seed] Done in ${elapsedSec}s! Manifest written to ${MANIFEST_PATH}`);
  console.table({
    RegSemesterId: regSemester.id,
    RegStudents: regStudents.length,
    RegTopics: 1 + quotaMentorTopics.length + throughputTopics.length,
    DefSemesterId: defSemester.id,
    DefenseCouncils: councils.length,
    DefenseScorers: councilLecturers.length,
    DefenseStudents: defStudents.length,
  });
}

if (require.main === module) {
  seedLoadTestData()
    .then(async () => {
      await prisma.$disconnect();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[load:seed] Failed:', err);
      await prisma.$disconnect();
      process.exit(1);
    });
}

module.exports = { seedLoadTestData };

