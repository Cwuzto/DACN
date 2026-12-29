require('dotenv').config();

if (process.env.DIRECT_URL) {
  process.env.DATABASE_URL = process.env.DIRECT_URL;
}

process.env.DB_POOL_MAX = '4';
process.env.DB_POOL_CONNECTION_TIMEOUT_MS = '60000';
process.env.DB_POOL_IDLE_TIMEOUT_MS = '60000';

const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const XLSX = require('xlsx');
const prisma = require('../src/config/database');
const { seedPermissionCatalog } = require('../src/services/permissionService');
const { resetApplicationData, describeDatabaseTarget, RESET_CONFIRMATION } = require('../scripts/seed/resetApplicationData');
const { DEFAULT_POLICY } = require('../src/services/workflowPolicyService');
const { DEFAULT_INSTITUTE_RUBRIC_4_GROUPS_16_ITEMS } = require('../src/services/rubricService');
const { computeCanonicalPayloadHash } = require('../src/services/electronicSignatureService');

const EXCEL_PATH = path.resolve(__dirname, '../../filebaocao/[VCNS] THÀNH LẬP HĐC BCTN.xlsm');
const LECTURER_DEPT_EXCEL_PATH = path.resolve(__dirname, '../../filebaocao/DanhSach_GiangVien_2HoiDong.xlsx');

function loadLecturerMetaByName() {
  const map = new Map();
  try {
    const wb = XLSX.readFile(LECTURER_DEPT_EXCEL_PATH);
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
    for (const row of rows) {
      const name = stripAcademicPrefix(row['Họ và tên (*)'] || '').toLowerCase();
      if (!name) continue;
      const department = normalizeVietnamese(row['Bộ môn / Khoa'] || '') || 'Công Nghệ Thông Tin';
      const expertiseAreas = String(row['Chuyên môn'] || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      map.set(name, { department, expertiseAreas });
    }
  } catch (err) {
    console.warn('[seed:defense12] Could not read DanhSach_GiangVien_2HoiDong.xlsx, using alternating 2-department fallback:', err.message);
  }
  return map;
}

// 2 SV khóa D21 trong Excel thuộc HĐ 02 nhưng có GVHD là ThS. Nguyễn Kim Duy (Ủy viên-PB HĐ 02),
// vi phạm INV-11 (GVHD không được chấm hội đồng SV của mình) -> loại bỏ các ngoại lệ này, giữ nguyên HĐ 01 (24 SV) và phần hợp lệ của HĐ 02 (21 SV).
const EXCLUDED_EXCEPTION_MSSVS = new Set(['2124802010104', '2124801030166']);

// Mốc thời gian theo giờ Việt Nam (UTC+7)
function vnDate(isoLocal) {
  return new Date(`${isoLocal}+07:00`);
}

function checksum(payload) {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function normalizeVietnamese(str) {
  return String(str || '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripAcademicPrefix(fullName) {
  return normalizeVietnamese(fullName)
    .replace(/^(PGS\.?\s*TS\.?|GS\.?\s*TS\.?|TS\.?|ThS\.?|NCS\.?|KS\.?|CN\.?)\s*/i, '')
    .trim();
}

function extractAcademicTitleEnum(rawWithTitle) {
  const s = normalizeVietnamese(rawWithTitle);
  if (/^GS\.?\s*TS\.?/i.test(s)) return 'PHO_GIAO_SU';
  if (/^PGS\.?\s*TS\.?/i.test(s)) return 'PHO_GIAO_SU';
  if (/^TS\.?/i.test(s)) return 'TIEN_SI';
  if (/^(ThS\.?|NCS\.?)/i.test(s)) return 'THAC_SI';
  return 'THAC_SI';
}

function extractTitlePrefix(rawWithTitle) {
  const s = normalizeVietnamese(rawWithTitle);
  const m = s.match(/^(PGS\.?\s*TS\.?|GS\.?\s*TS\.?|TS\.?|ThS\.?|NCS\.?)/i);
  return m ? m[1] : null;
}

function toTdmuEmailLocalPart(name) {
  const ascii = stripAcademicPrefix(name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = ascii.split(' ').filter(Boolean);
  if (parts.length === 0) return 'gv';
  if (parts.length === 1) return parts[0];
  const givenName = parts[parts.length - 1];
  const initials = parts.slice(0, -1).map((p) => p[0]).join('');
  return `${givenName}${initials}`;
}

function inferGenderFromName(fullName) {
  const lower = normalizeVietnamese(fullName).toLowerCase();
  if (/\bthị\b|\bnhi\b|\btrúc\b|\bthư\b|\bnhư\b|\bthu\b|\bhương\b|\bhồng\b|\bchi\b|\bthủy\b|\blinh\b|\bngọc\b|\bvy\b|\btrang\b|\bmy\b/.test(lower)) {
    return 'FEMALE';
  }
  return 'MALE';
}

function inferAcademicYear(className) {
  const m = String(className || '').match(/D(\d{2})/i);
  if (!m) return '2022 - 2026';
  const startYear = 2000 + Number(m[1]);
  return `${startYear} - ${startYear + 4}`;
}

function parseExcelData() {
  const wb = XLSX.readFile(EXCEL_PATH);

  // 1. Map học vị từ sheet DS GV
  const titleByCleanName = new Map();
  const dsGvRows = XLSX.utils.sheet_to_json(wb.Sheets['DS GV'], { header: 1, defval: '' });
  for (const row of dsGvRows.slice(1)) {
    const raw = normalizeVietnamese(row[1]);
    if (!raw) continue;
    const clean = stripAcademicPrefix(raw).toLowerCase();
    if (!titleByCleanName.has(clean)) {
      titleByCleanName.set(clean, {
        displayName: raw,
        cleanName: stripAcademicPrefix(raw),
        academicTitle: extractAcademicTitleEnum(raw),
      });
    }
  }

  // 2. Đọc danh sách phân công HĐ 01 & HĐ 02
  const pcRows = XLSX.utils.sheet_to_json(wb.Sheets['dsphancong'], { header: 1, defval: '' });
  const students = [];

  for (const row of pcRows.slice(10)) {
    const hdRaw = normalizeVietnamese(row[11]);
    if (!/^HĐ\s*0?[12]$/i.test(hdRaw)) continue;

    const mssv = normalizeVietnamese(row[2]);
    if (!mssv || EXCLUDED_EXCEPTION_MSSVS.has(mssv)) continue;

    const councilCode = /1$/.test(hdRaw) ? 'HD01' : 'HD02';

    const studentName = normalizeVietnamese(row[1]);
    const className = normalizeVietnamese(row[3]);
    const topicTitle = normalizeVietnamese(row[4]);
    const secretaryRaw = normalizeVietnamese(row[5]);
    const reviewerRaw = normalizeVietnamese(row[6]);
    const chairmanRaw = normalizeVietnamese(row[7]);
    const timeRaw = normalizeVietnamese(row[9]);
    const roomRaw = normalizeVietnamese(row[10]);
    const majorRaw = normalizeVietnamese(row[13]) || 'Công nghệ thông tin';
    const mentorRaw = normalizeVietnamese(row[14]);

    // Cập nhật thêm học vị nếu có trong các cột hội đồng
    for (const rawLect of [chairmanRaw, reviewerRaw, secretaryRaw, mentorRaw]) {
      if (!rawLect) continue;
      const clean = stripAcademicPrefix(rawLect).toLowerCase();
      if (!titleByCleanName.has(clean) || (!extractTitlePrefix(titleByCleanName.get(clean).displayName) && extractTitlePrefix(rawLect))) {
        titleByCleanName.set(clean, {
          displayName: extractTitlePrefix(rawLect) ? rawLect : `ThS. ${stripAcademicPrefix(rawLect)}`,
          cleanName: stripAcademicPrefix(rawLect),
          academicTitle: extractAcademicTitleEnum(rawLect),
        });
      }
    }

    students.push({
      excelStt: Number(row[0]) || students.length + 1,
      mssv,
      fullName: studentName,
      className,
      major: majorRaw,
      topicTitle,
      mentorKey: stripAcademicPrefix(mentorRaw).toLowerCase(),
      mentorRaw,
      councilCode,
      shift: /chiều/i.test(timeRaw) ? 'AFTERNOON' : 'MORNING',
      room: roomRaw || (councilCode === 'HD01' ? 'K.101' : 'K.102'),
    });
  }

  // Thành viên cố định của 2 Hội đồng bảo vệ (theo file Excel)
  const councilDefinitions = [
    {
      code: 'HD01',
      name: 'Hội đồng bảo vệ 01',
      location: 'Phòng K.101',
      members: [
        { key: stripAcademicPrefix('TS. Huỳnh Nguyễn Thành Luân').toLowerCase(), roleInCouncil: 'CHAIRMAN' },
        { key: stripAcademicPrefix('NCS. Trần Thị Nhi').toLowerCase(), roleInCouncil: 'SECRETARY' },
        { key: stripAcademicPrefix('ThS. Võ Văn Lên').toLowerCase(), roleInCouncil: 'REVIEWER' },
      ],
    },
    {
      code: 'HD02',
      name: 'Hội đồng bảo vệ 02',
      location: 'Phòng K.102',
      members: [
        { key: stripAcademicPrefix('TS. Nguyễn Thị Hồng').toLowerCase(), roleInCouncil: 'CHAIRMAN' },
        { key: stripAcademicPrefix('ThS. Trần Phước Đức').toLowerCase(), roleInCouncil: 'SECRETARY' },
        { key: stripAcademicPrefix('ThS. Nguyễn Kim Duy').toLowerCase(), roleInCouncil: 'REVIEWER' },
      ],
    },
  ];

  // Gom toàn bộ giảng viên cần tạo (thành viên 2 HĐ + toàn bộ GVHD của danh sách SV)
  const neededLecturerKeys = new Set();
  for (const c of councilDefinitions) {
    for (const m of c.members) neededLecturerKeys.add(m.key);
  }
  for (const s of students) {
    neededLecturerKeys.add(s.mentorKey);
  }

  const usedEmails = new Set();
  const lecturers = [...neededLecturerKeys]
    .sort()
    .map((key) => {
      const info = titleByCleanName.get(key) || {
        displayName: `ThS. ${key}`,
        cleanName: key,
        academicTitle: 'THAC_SI',
      };
      const baseLocal = toTdmuEmailLocalPart(info.cleanName);
      let candidate = `${baseLocal}@tdmu.edu.vn`;
      let suffix = 2;
      while (usedEmails.has(candidate)) {
        candidate = `${baseLocal}${suffix}@tdmu.edu.vn`;
        suffix += 1;
      }
      usedEmails.add(candidate);
      return {
        key,
        fullName: info.cleanName,
        cleanName: info.cleanName,
        academicTitle: info.academicTitle,
        email: candidate,
      };
    });

  return { students, lecturers, councilDefinitions };
}

async function runSeedDefenseCouncils12() {
  console.log('[seed:defense12] Target:', describeDatabaseTarget(process.env.DATABASE_URL));
  console.log('[seed:defense12] Reading Excel:', EXCEL_PATH);

  const { students, lecturers, councilDefinitions } = parseExcelData();
  console.log(`[seed:defense12] Parsed ${students.length} students, ${lecturers.length} lecturers, ${councilDefinitions.length} councils.`);

  // Đảm bảo cho phép reset DB
  const resetEnv = { ...process.env, SEED_RESET_CONFIRM: process.env.SEED_RESET_CONFIRM || RESET_CONFIRMATION };
  console.log('[seed:defense12] Resetting application tables...');
  await resetApplicationData(prisma, resetEnv);

  console.log('[seed:defense12] Seeding permission catalog...');
  await seedPermissionCatalog(prisma);

  // Hash mật khẩu mặc định
  const [adminHash, secretaryHash, lecturerHash, studentHash] = await Promise.all([
    bcrypt.hash('admin123', 10),
    bcrypt.hash('123456', 10),
    bcrypt.hash('123456', 10),
    bcrypt.hash('123456', 10),
  ]);

  // 1. Tạo tài khoản Admin, Thư ký Viện (THU_KY thuần), Giảng viên (2 Bộ môn), Sinh viên
  console.log('[seed:defense12] Creating user accounts...');
  const adminUser = await prisma.user.create({
    data: {
      email: 'admin@tdmu.edu.vn',
      passwordHash: adminHash,
      fullName: 'Quản trị Hệ thống - Viện Công nghệ Số',
      code: 'ADMIN001',
      role: 'ADMIN',
      department: 'Viện Công nghệ Số',
      phone: '0900000001',
      isActive: true,
    },
  });

  const secretaryUser = await prisma.user.create({
    data: {
      email: 'thuky@tdmu.edu.vn',
      passwordHash: secretaryHash,
      fullName: 'Thư ký Viện',
      code: 'TK001',
      role: 'LECTURER',
      department: 'Viện Công nghệ Số',
      academicTitle: null,
      phone: '0900000002',
      isActive: true,
    },
  });

  const lecturerMetaByName = loadLecturerMetaByName();

  // Đảm bảo email không trùng nếu có 2 GV trùng tên không dấu
  const usedEmails = new Set([adminUser.email, secretaryUser.email]);
  const lecturerUsersByKey = new Map();
  let gvIdx = 1;
  for (const lect of lecturers) {
    let email = lect.email;
    let suffix = 2;
    while (usedEmails.has(email)) {
      email = lect.email.replace('@', `${suffix}@`);
      suffix += 1;
    }
    usedEmails.add(email);

    const meta = lecturerMetaByName.get(lect.key);
    const resolvedDepartment =
      meta?.department || (gvIdx % 2 === 1 ? 'Công Nghệ Thông Tin' : 'Hệ thống Thông tin');
    const resolvedExpertise =
      meta?.expertiseAreas?.length
        ? meta.expertiseAreas
        : resolvedDepartment === 'Công Nghệ Thông Tin'
          ? ['Công nghệ phần mềm', 'Trí tuệ nhân tạo']
          : ['Hệ thống thông tin', 'Cơ sở dữ liệu'];

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: lecturerHash,
        fullName: lect.fullName,
        code: `GV${String(gvIdx).padStart(3, '0')}`,
        role: 'LECTURER',
        department: resolvedDepartment,
        academicTitle: lect.academicTitle,
        expertiseAreas: resolvedExpertise,
        phone: `0901${String(gvIdx).padStart(6, '0')}`,
        isActive: true,
      },
    });
    lecturerUsersByKey.set(lect.key, user);
    gvIdx += 1;
  }

  const studentUsersByMssv = new Map();
  let svIdx = 1;
  for (const sv of students) {
    const email = `${sv.mssv}@student.tdmu.edu.vn`;
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: studentHash,
        fullName: sv.fullName,
        code: sv.mssv,
        role: 'STUDENT',
        department: sv.major,
        phone: `0912${String(svIdx).padStart(6, '0')}`,
        isActive: true,
      },
    });
    studentUsersByMssv.set(sv.mssv, user);
    svIdx += 1;
  }

  // 2. Gán nhóm quyền RBAC (chuẩn 2 Bộ môn - 2 GĐCT + 1 Thư ký THU_KY thuần)
  const groups = await prisma.permissionGroup.findMany({
    where: { code: { in: ['QUAN_TRI_VIEN', 'GIAM_DOC_CHUONG_TRINH', 'THU_KY', 'GVHD', 'SYSTEM_STUDENT_BASE'] } },
  });
  const groupByCode = new Map(groups.map((g) => [g.code, g.id]));

  const directorHtttKey = stripAcademicPrefix('TS. Huỳnh Nguyễn Thành Luân').toLowerCase();
  const directorCnttKey = stripAcademicPrefix('TS. Nguyễn Thị Hồng').toLowerCase();
  const directorUser = lecturerUsersByKey.get(directorHtttKey) || [...lecturerUsersByKey.values()][0];
  const directorCnttUser = lecturerUsersByKey.get(directorCnttKey) || null;

  const permAssignments = [
    { userId: adminUser.id, permissionGroupId: groupByCode.get('QUAN_TRI_VIEN') },
    { userId: directorUser.id, permissionGroupId: groupByCode.get('GIAM_DOC_CHUONG_TRINH') },
  ];
  if (directorCnttUser) {
    permAssignments.push({ userId: directorCnttUser.id, permissionGroupId: groupByCode.get('GIAM_DOC_CHUONG_TRINH') });
  }
  if (groupByCode.get('THU_KY')) {
    permAssignments.push({ userId: secretaryUser.id, permissionGroupId: groupByCode.get('THU_KY') });
  }
  for (const user of lecturerUsersByKey.values()) {
    permAssignments.push({ userId: user.id, permissionGroupId: groupByCode.get('GVHD') });
  }
  for (const user of studentUsersByMssv.values()) {
    if (groupByCode.get('SYSTEM_STUDENT_BASE')) {
      permAssignments.push({ userId: user.id, permissionGroupId: groupByCode.get('SYSTEM_STUDENT_BASE') });
    }
  }
  await prisma.userPermissionGroup.createMany({ data: permAssignments, skipDuplicates: true });

  // 3. Tạo StudentProfile cho toàn bộ SV
  await prisma.studentProfile.createMany({
    data: students.map((sv, idx) => {
      const user = studentUsersByMssv.get(sv.mssv);
      const isD21 = /^D21/i.test(sv.className);
      const birthYear = isD21 ? 2003 : 2004;
      const month = String((idx % 12) + 1).padStart(2, '0');
      const day = String(((idx * 3) % 27) + 1).padStart(2, '0');
      return {
        studentId: user.id,
        gender: inferGenderFromName(sv.fullName),
        dateOfBirth: new Date(`${birthYear}-${month}-${day}T00:00:00.000Z`),
        className: sv.className,
        major: sv.major,
        academicYear: inferAcademicYear(sv.className),
        placeOfBirth: 'Bình Dương',
      };
    }),
  });

  // 4. Tạo Đợt đồ án (Semester) với các mốc ngày theo yêu cầu:
  // - Bắt đầu đăng ký: 08/07/2026
  // - Kết thúc đăng ký: 15/07/2026 23:59
  // - Giao quyết định đề tài: 10/09/2026
  // - Ngày chấm bảo vệ: 30/12/2026
  const startDate = vnDate('2026-07-08T00:00:00');
  const registrationDeadline = vnDate('2026-07-15T23:59:00');
  const outlineSubmissionOpenAt = vnDate('2026-07-20T00:00:00');
  const outlineSubmissionDeadline = vnDate('2026-08-10T23:59:00');
  const decisionDate = vnDate('2026-09-10T09:00:00');
  const midtermReportDate = vnDate('2026-10-25T23:59:00');
  const bm03MidtermOpenAt = vnDate('2026-10-15T00:00:00');
  const bm03FinalizationOpenAt = vnDate('2026-12-01T00:00:00');
  const defenseEligiblePublishedAt = vnDate('2026-12-22T16:00:00');
  const defenseDate = vnDate('2026-12-30T07:00:00');
  const endDate = vnDate('2027-01-15T23:59:00');

  const semester = await prisma.semester.create({
    data: {
      code: 'DATN-HK1-2026-27',
      name: 'Đồ án Tốt nghiệp - HK1 2026-2027',
      status: 'ONGOING',
      startDate,
      endDate,
      registrationDeadline,
      assignedTopicRegistrationDays: 5,
      registrationOpen: false,
      outlineSubmissionOpenAt,
      outlineSubmissionDeadline,
      midtermReportDate,
      bm03MidtermEvaluationOpenAt: bm03MidtermOpenAt,
      bm03FinalizationOpenAt,
      defenseEligibleListPublishedAt: defenseEligiblePublishedAt,
      defenseEligibleListPublishedById: directorUser.id,
      defenseDate,
      defenseCouncilTargetSize: 25,
    },
  });

  // 5. Workflow Policy Version & Rubric v1 (4 nhóm / 14 tiêu chí / 10.0 điểm)
  const policy = await prisma.periodWorkflowPolicyVersion.create({
    data: {
      semesterId: semester.id,
      version: 1,
      policy: DEFAULT_POLICY,
      checksum: checksum(DEFAULT_POLICY),
      createdById: adminUser.id,
    },
  });

  const rubric = await prisma.rubricVersion.create({
    data: {
      semesterId: semester.id,
      version: DEFAULT_INSTITUTE_RUBRIC_4_GROUPS_16_ITEMS.version,
      title: DEFAULT_INSTITUTE_RUBRIC_4_GROUPS_16_ITEMS.title,
      description: DEFAULT_INSTITUTE_RUBRIC_4_GROUPS_16_ITEMS.description,
      totalMaxScore: 10.0,
      status: 'ACTIVE',
      isActive: true,
      lockedAt: vnDate('2026-12-20T09:00:00'),
      lockedById: adminUser.id,
      publishedAt: vnDate('2026-12-20T09:00:00'),
      createdById: adminUser.id,
      categories: {
        create: DEFAULT_INSTITUTE_RUBRIC_4_GROUPS_16_ITEMS.categories.map((cat, cIdx) => ({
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
    where: { id: semester.id },
    data: {
      lockedPolicyVersionId: policy.id,
      lockedDefenseRubricVersionId: rubric.id,
    },
  });

  // 6. Project Catalog & Lecturer Assignments
  const catalog = await prisma.projectCatalog.create({
    data: {
      code: 'DATN',
      name: 'Đồ án tốt nghiệp',
      isActive: true,
    },
  });

  await prisma.lecturerProjectAssignment.createMany({
    data: [...lecturerUsersByKey.values()].map((lect) => ({
      lecturerId: lect.id,
      semesterId: semester.id,
      projectCatalogId: catalog.id,
      plannedQuota: 10,
      status: 'ACTIVE',
      assignedById: adminUser.id,
    })),
  });

  // 7. Quyết định giao đề tài ngày 10/09/2026
  const assignmentDecisionBatch = await prisma.topicAssignmentDecision.create({
    data: {
      semesterId: semester.id,
      decisionNumber: 'QĐ-2026/DATN-HK1',
      decisionDate,
      decisionPublishedAt: decisionDate,
      fileUrl: '/uploads/decisions/QD-2026-DATN-HK1.pdf',
      fileName: 'QD-2026-DATN-HK1.pdf',
      issuedById: directorUser.id,
      policyVersionId: policy.id,
      status: 'PUBLISHED',
      idempotencyKey: 'defense12-decision-2026-09-10',
    },
  });

  // 8. Tạo 2 Hội đồng bảo vệ (HĐ 01 và HĐ 02) cho ngày 30/12/2026
  const councilsByCode = new Map();
  for (const cDef of councilDefinitions) {
    const council = await prisma.council.create({
      data: {
        semesterId: semester.id,
        name: cDef.name,
        councilType: 'DEFENSE_COUNCIL',
        location: cDef.location,
        defenseDate,
        meetingMode: 'IN_PERSON',
        assignmentConfirmedAt: vnDate('2026-12-24T10:00:00'),
        assignmentConfirmedById: directorUser.id,
        schedulePublishedAt: vnDate('2026-12-24T15:00:00'),
        schedulePublishedById: directorUser.id,
        scheduleConfirmedAt: vnDate('2026-12-25T09:00:00'),
        scheduleConfirmedById: directorUser.id,
        rubricVersionId: rubric.id,
        scoreBookLocked: false,
        isActive: true,
      },
    });

    await prisma.councilMember.createMany({
      data: cDef.members.map((m) => ({
        councilId: council.id,
        lecturerId: lecturerUsersByKey.get(m.key).id,
        roleInCouncil: m.roleInCouncil,
        isScoringMember: true,
        isActive: true,
        assignedById: adminUser.id,
      })),
    });

    councilsByCode.set(cDef.code, {
      ...council,
      memberIds: cDef.members.map((m) => lecturerUsersByKey.get(m.key).id),
    });
  }

  // 9. Tạo hồ sơ học vụ đầy đủ cho toàn bộ SV tới trạng thái AWAITING_SCORES (sẵn sàng chấm bảo vệ 30/12)
  console.log(`[seed:defense12] Seeding ${students.length} student registrations, BM02, Decision 10/09, BM03, BM04...`);
  const shiftCounters = {
    HD01: { MORNING: 0, AFTERNOON: 0, total: 0 },
    HD02: { MORNING: 0, AFTERNOON: 0, total: 0 },
  };

  // Điểm GVHD BM04 mẫu hợp lệ (thang 10, bước 0.5) để công thức trung bình cộng (3 thành viên HĐ + 1 GVHD) chạy ngay khi chấm bảo vệ
  const sampleAdvisorScores = [8.5, 9.0, 8.0, 8.5, 9.0, 8.5, 9.5, 8.0];

  for (let i = 0; i < students.length; i += 1) {
    const sv = students[i];
    const studentUser = studentUsersByMssv.get(sv.mssv);
    const mentorUser = lecturerUsersByKey.get(sv.mentorKey);
    const council = councilsByCode.get(sv.councilCode);

    shiftCounters[sv.councilCode][sv.shift] += 1;
    shiftCounters[sv.councilCode].total += 1;
    const orderInShift = shiftCounters[sv.councilCode][sv.shift];
    const sequenceNo = shiftCounters[sv.councilCode].total;

    const studentSnapshot = {
      id: studentUser.id,
      code: sv.mssv,
      fullName: sv.fullName,
      email: studentUser.email,
      className: sv.className,
      major: sv.major,
      academicYear: inferAcademicYear(sv.className),
    };

    const [, topic] = await Promise.all([
      prisma.studentProjectEnrollment.create({
        data: {
          studentId: studentUser.id,
          semesterId: semester.id,
          projectCatalogId: catalog.id,
          status: 'ACTIVE',
          source: 'SEED',
        },
      }),
      prisma.topic.create({
        data: {
          semesterId: semester.id,
          projectCatalogId: catalog.id,
          mentorId: mentorUser.id,
          proposedById: mentorUser.id,
          maxStudents: 1,
          title: sv.topicTitle,
          description: `Đề tài tốt nghiệp ngành ${sv.major} - Sinh viên ${sv.fullName} (${sv.mssv}).`,
          status: 'APPROVED',
        },
      }),
    ]);

    const registration = await prisma.topicRegistration.create({
      data: {
        studentId: studentUser.id,
        semesterId: semester.id,
        topicId: topic.id,
        periodPolicyVersionId: policy.id,
        status: 'AWAITING_SCORES',
        outlineReviewStatus: 'PASSED',
        bm01ApprovedTitleSnapshot: sv.topicTitle,
        decisionNumber: assignmentDecisionBatch.decisionNumber,
        decisionDate,
        decisionPublishedAt: decisionDate,
        defenseCouncilId: council.id,
        defenseSessionShift: sv.shift,
        defenseOrderInShift: orderInShift,
        defenseSequenceNo: sequenceNo,
        stateVersion: 5,
      },
    });

    // BM02 đã duyệt + Quyết định giao đề tài ngày 10/09/2026
    const bm02 = await prisma.bM02Submission.create({
      data: {
        registrationId: registration.id,
        versionNo: 1,
        attemptNo: 1,
        outcome: 'APPROVED',
        content: `Đơn đăng ký đề tài chính thức BM02 của sinh viên ${sv.fullName} (${sv.mssv}).`,
        bm01ApprovedTitle: sv.topicTitle,
        bm02ProposedTitle: sv.topicTitle,
        studentSnapshot,
        mentorSnapshot: {
          id: mentorUser.id,
          fullName: mentorUser.fullName,
          email: mentorUser.email,
          code: mentorUser.code,
        },
        fileUrl: `/uploads/bm02/BM02_${sv.mssv}.pdf`,
        fileName: `BM02_${sv.mssv}.pdf`,
        submittedById: studentUser.id,
        submittedAt: vnDate('2026-08-25T10:00:00'),
        reviewedById: directorUser.id,
        reviewedAt: vnDate('2026-09-05T15:00:00'),
        notifiedAt: vnDate('2026-09-05T15:05:00'),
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
          approvedTitleSnapshot: sv.topicTitle,
          studentCodeSnapshot: sv.mssv,
          studentNameSnapshot: sv.fullName,
          mentorNameSnapshot: mentorUser.fullName,
        },
      }),
      prisma.assignmentDecision.create({
        data: {
          registrationId: registration.id,
          bm02SubmissionId: bm02.id,
          decisionNumber: assignmentDecisionBatch.decisionNumber,
          issuedAt: decisionDate,
          effectiveAt: decisionDate,
          issuedById: directorUser.id,
          policyVersionId: policy.id,
          idempotencyKey: `defense12-decision-item-${sv.mssv}`,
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

    // BM03 hoàn tất & đã xác nhận
    const bm03Record = await prisma.bM03ProgressRecord.create({
      data: {
        registrationId: registration.id,
        effectiveTitleSnapshot: sv.topicTitle,
        finalConclusion: 'CONTINUE_TO_BM04',
        isClosedEarly: false,
      },
    });

    const meetings = [
      {
        date: vnDate('2026-09-25T09:00:00'),
        discuss: 'Định hướng kiến trúc hệ thống và kế hoạch thực hiện sau khi nhận Quyết định giao đề tài 10/09.',
        work: 'Hoàn thành khảo sát yêu cầu, thiết kế CSDL và đặc tả chức năng.',
        next: 'Triển khai các module nghiệp vụ cốt lõi và chuẩn bị đánh giá giữa kỳ.',
      },
      {
        date: vnDate('2026-10-22T09:00:00'),
        discuss: 'Kiểm tra tiến độ giữa kỳ, đánh giá API và giao diện thử nghiệm.',
        work: 'Hoàn thành 65% khối lượng sản phẩm, chạy thử các luồng chính ổn định.',
        next: 'Hoàn thiện toàn bộ chức năng còn lại, kiểm thử tích hợp và viết báo cáo.',
      },
      {
        date: vnDate('2026-12-05T09:00:00'),
        discuss: 'Nghiệm thu sản phẩm và rà soát toàn văn báo cáo tốt nghiệp trước khi lập BM04.',
        work: 'Hoàn thành 100% sản phẩm, kiểm thử và hoàn thiện cuốn báo cáo theo chuẩn Viện.',
        next: 'Hoàn tất thủ tục BM04 và chuẩn bị slide thuyết trình bảo vệ ngày 30/12.',
      },
    ];

    for (const m of meetings) {
      const mEntry = await prisma.bM03MeetingEntry.create({
        data: {
          bm03RecordId: bm03Record.id,
          registrationId: registration.id,
          versionNumber: 1,
          meetingDate: m.date,
          meetingMode: 'IN_PERSON',
          locationOrLink: 'Văn phòng Viện Công nghệ Số',
          discussionContent: m.discuss,
          studentCompletedWork: m.work,
          remainingIssues: 'Không có vướng mắc lớn.',
          nextTasks: m.next,
          expectedDeadline: new Date(m.date.getTime() + 14 * 86400000),
          progressRating: 'ON_TRACK',
          isLocked: true,
          advisorSignedById: mentorUser.id,
          advisorSignedAt: m.date,
        },
      });
      const mHash = computeCanonicalPayloadHash({ meetingId: mEntry.id, registrationId: registration.id, meetingDate: m.date });
      const mSig = await prisma.electronicSignatureEvent.create({
        data: {
          registrationId: registration.id,
          entityType: 'BM03_MEETING',
          entityId: mEntry.id,
          versionNumber: 1,
          signerId: mentorUser.id,
          signerRole: 'ADVISOR',
          action: 'SIGN',
          signedAt: m.date,
          payloadHash: mHash,
        },
      });
      await prisma.bM03MeetingEntry.update({
        where: { id: mEntry.id },
        data: { payloadHash: mHash, signatureEventId: mSig.id },
      });
    }

    const [midEval, finEval] = await Promise.all([
      prisma.bM03StageEvaluation.create({
        data: {
          bm03RecordId: bm03Record.id,
          registrationId: registration.id,
          stage: 'MIDTERM',
          comments: 'Sinh viên thực hiện đúng tiến độ giữa kỳ, tiếp tục triển khai giai đoạn hoàn thiện.',
          decision: 'CONTINUE',
          evaluatedById: mentorUser.id,
          evaluatedAt: vnDate('2026-10-25T16:00:00'),
          payloadHash: computeCanonicalPayloadHash({ registrationId: registration.id, stage: 'MIDTERM', decision: 'CONTINUE' }),
        },
      }),
      prisma.bM03StageEvaluation.create({
        data: {
          bm03RecordId: bm03Record.id,
          registrationId: registration.id,
          stage: 'FINAL',
          comments: 'Đạt đầy đủ yêu cầu khối lượng và chất lượng, đủ điều kiện chuyển sang đánh giá BM04.',
          decision: 'CONTINUE_TO_BM04',
          evaluatedById: mentorUser.id,
          evaluatedAt: vnDate('2026-12-10T16:00:00'),
          payloadHash: computeCanonicalPayloadHash({ registrationId: registration.id, stage: 'FINAL', decision: 'CONTINUE_TO_BM04' }),
        },
      }),
    ]);

    const bm03RecordHash = computeCanonicalPayloadHash({
      bm03RecordId: bm03Record.id,
      registrationId: registration.id,
      effectiveTitleSnapshot: sv.topicTitle,
      finalConclusion: 'CONTINUE_TO_BM04',
    });
    const bm03AdvisorSig = await prisma.electronicSignatureEvent.create({
      data: {
        registrationId: registration.id,
        entityType: 'BM03_RECORD',
        entityId: bm03Record.id,
        versionNumber: 1,
        signerId: mentorUser.id,
        signerRole: 'ADVISOR',
        action: 'SIGN',
        signedAt: vnDate('2026-12-11T10:00:00'),
        payloadHash: bm03RecordHash,
      },
    });
    const bm03StudentSig = await prisma.electronicSignatureEvent.create({
      data: {
        registrationId: registration.id,
        entityType: 'BM03_RECORD',
        entityId: bm03Record.id,
        versionNumber: 1,
        signerId: studentUser.id,
        signerRole: 'STUDENT',
        action: 'ACKNOWLEDGE',
        signedAt: vnDate('2026-12-12T10:00:00'),
        payloadHash: bm03RecordHash,
      },
    });

    await prisma.bM03ProgressRecord.update({
      where: { id: bm03Record.id },
      data: {
        midtermStageEvaluationId: midEval.id,
        finalStageEvaluationId: finEval.id,
        advisorSignedById: mentorUser.id,
        advisorSignedAt: vnDate('2026-12-11T10:00:00'),
        advisorPayloadHash: bm03RecordHash,
        advisorSignatureEventId: bm03AdvisorSig.id,
        studentAckStatus: 'ACKNOWLEDGED',
        studentAckAt: vnDate('2026-12-12T10:00:00'),
        studentAckDeadlineAt: vnDate('2026-12-13T10:00:00'),
        studentComment: 'Em xác nhận đầy đủ nội dung nhật ký hướng dẫn BM03.',
        studentSignatureEventId: bm03StudentSig.id,
        finalPdfFileUrl: `/uploads/academic-pdfs/BM03_${sv.mssv}.pdf`,
      },
    });

    // BM04 đã ký duyệt & có sẵn điểm GVHD (advisorScore) cho công thức trung bình cộng (3 thành viên HĐ + 1 GVHD)
    const advisorScore = sampleAdvisorScores[i % sampleAdvisorScores.length];
    const bm04SignedAt = vnDate('2026-12-18T14:00:00');
    const bm04Payload = {
      registrationId: registration.id,
      effectiveTitleSnapshot: sv.topicTitle,
      advisorScore,
      thesisFormatScore: 'Báo cáo trình bày đúng quy chuẩn Viện Công nghệ Số, bố cục hợp lý, trích dẫn tài liệu tham khảo rõ ràng.',
      researchContentScore: 'Nội dung bám sát đề cương đã duyệt, giải quyết trọn vẹn các mục tiêu đặt ra của đề tài.',
      applicabilityScore: 'Sản phẩm hoạt động ổn định, có tính ứng dụng thực tiễn cao và khả năng mở rộng tốt.',
      attitudeScore: 'Sinh viên làm việc nghiêm túc, chủ động trao đổi chuyên môn và hoàn thành đúng tiến độ.',
      programOutcome: 'MEETS_PROGRAM_OUTCOMES',
      defenseRecommendation: 'APPROVE_FOR_DEFENSE',
      generalNotes: 'Đồng ý cho sinh viên bảo vệ trước Hội đồng chấm báo cáo tốt nghiệp ngày 30/12/2026.',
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
        advisorScore,
        advisorScoreUpdatedAt: bm04SignedAt,
        advisorScoreUpdatedById: mentorUser.id,
        conclusion: 'AGREED_FOR_DEFENSE',
        programOutcome: 'MEETS_PROGRAM_OUTCOMES',
        defenseRecommendation: 'APPROVE_FOR_DEFENSE',
        generalNotes: bm04Payload.generalNotes,
        lecturerSignature: mentorUser.fullName,
        payloadHash: bm04Hash,
        finalPdfFileUrl: `/uploads/academic-pdfs/BM04_${sv.mssv}.pdf`,
        signedAt: bm04SignedAt,
        status: 'SIGNED_APPROVED',
        isLocked: true,
        effectiveTitleSnapshot: sv.topicTitle,
        studentClassSnapshot: sv.className,
        policyVersionId: policy.id,
      },
    });

    const bm04Sig = await prisma.electronicSignatureEvent.create({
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

    await prisma.bM04Evaluation.update({
      where: { id: bm04Eval.id },
      data: { signatureEventId: bm04Sig.id },
    });

    await prisma.registrationStateHistory.create({
      data: {
        registrationId: registration.id,
        fromStatus: 'DEFENSE_READY',
        toStatus: 'AWAITING_SCORES',
        fromStateVersion: 4,
        toStateVersion: 5,
        actorId: adminUser.id,
        reason: `Xếp lịch bảo vệ ngày 30/12/2026 tại ${council.name} (${council.location}, ca ${sv.shift === 'MORNING' ? 'Sáng' : 'Chiều'})`,
        idempotencyKey: `defense12-history-${sv.mssv}`,
      },
    });
  }

  // 10. Tự kiểm tra tính toàn vẹn
  const allRegs = await prisma.topicRegistration.findMany({
    include: {
      topic: { select: { mentorId: true } },
      bm04Evaluation: { select: { advisorScore: true, status: true } },
      defenseCouncil: { include: { members: { select: { lecturerId: true, roleInCouncil: true } } } },
    },
  });

  let inv11Conflicts = 0;
  let missingAdvisorScore = 0;
  const councilCounts = new Map();
  for (const r of allRegs) {
    if (r.defenseCouncil?.members?.some((m) => m.lecturerId === r.topic?.mentorId)) {
      inv11Conflicts += 1;
    }
    if (r.bm04Evaluation?.advisorScore == null) {
      missingAdvisorScore += 1;
    }
    const cName = r.defenseCouncil?.name || 'UNASSIGNED';
    councilCounts.set(cName, (councilCounts.get(cName) || 0) + 1);
  }

  if (inv11Conflicts > 0) {
    throw new Error(`INV-11 validation failed: found ${inv11Conflicts} mentor-in-council conflicts!`);
  }
  if (missingAdvisorScore > 0) {
    throw new Error(`BM04 validation failed: ${missingAdvisorScore} registrations missing advisorScore!`);
  }

  console.log('\n[seed:defense12] === HOÀN TẤT NẠP DỮ LIỆU ĐỢT BẢO VỆ 30/12/2026 ===');
  console.table({
    HocKy: `${semester.code} (${semester.name})`,
    DangKy: '08/07/2026 -> 15/07/2026 23:59',
    QuyetDinhGiaoDeTai: '10/09/2026 (QĐ-2026/DATN-HK1)',
    NgayChamBaoVe: '30/12/2026',
    TongSinhVien: allRegs.length,
    TongGiangVien: lecturerUsersByKey.size,
    HD01_K101: `${councilCounts.get('Hội đồng bảo vệ 01') || 0} SV (Sáng: ${shiftCounters.HD01.MORNING}, Chiều: ${shiftCounters.HD01.AFTERNOON})`,
    HD02_K102: `${councilCounts.get('Hội đồng bảo vệ 02') || 0} SV (Sáng: ${shiftCounters.HD02.MORNING}, Chiều: ${shiftCounters.HD02.AFTERNOON})`,
    XungDot_INV11: inv11Conflicts,
    ThieuDiemGVHD_BM04: missingAdvisorScore,
  });

  console.log('\n[seed:defense12] === TÀI KHOẢN QUẢN TRỊ & THÀNH VIÊN 2 HỘI ĐỒNG ===');
  const keyAccounts = [
    { VaiTro: 'Quản trị hệ thống (ADMIN)', HoTen: adminUser.fullName, Email: adminUser.email, MatKhau: 'admin123' },
  ];
  for (const cDef of councilDefinitions) {
    for (const m of cDef.members) {
      const u = lecturerUsersByKey.get(m.key);
      keyAccounts.push({
        VaiTro: `${cDef.name} - ${m.roleInCouncil}${u.id === directorUser.id ? ' (+ GIAM_DOC_CHUONG_TRINH)' : ''}`,
        HoTen: u.fullName,
        Email: u.email,
        MatKhau: '123456',
      });
    }
  }
  console.table(keyAccounts);

  console.log('\n[seed:defense12] === DANH SÁCH TOÀN BỘ GIẢNG VIÊN KHÁC (Mật khẩu: 123456) ===');
  const councilMemberIds = new Set(councilDefinitions.flatMap((c) => c.members.map((m) => lecturerUsersByKey.get(m.key).id)));
  const otherLecturers = [...lecturerUsersByKey.values()]
    .filter((u) => !councilMemberIds.has(u.id))
    .map((u) => ({ MaGV: u.code, HoTen: u.fullName, Email: u.email }));
  console.table(otherLecturers);

  console.log(`\n[seed:defense12] === MẪU TÀI KHOẢN SINH VIÊN (Tất cả ${students.length} SV: <MSSV>@student.tdmu.edu.vn / 123456) ===`);
  console.table(
    students.slice(0, 6).map((sv) => ({
      MSSV: sv.mssv,
      HoTen: sv.fullName,
      Lop: sv.className,
      HoiDong: sv.councilCode,
      Ca: sv.shift,
      Email: `${sv.mssv}@student.tdmu.edu.vn`,
    }))
  );
  // 11. Bổ sung dữ liệu sẵn sàng demo (BM01, điểm bảo vệ 44/45 SV trước Tạ Gia Bảo, Portal, Thông báo)
  const { runDemoReadinessSupplement } = require('./seedDemoReadinessSupplement');
  await runDemoReadinessSupplement();
}

if (require.main === module) {
  runSeedDefenseCouncils12()
    .then(async () => {
      await prisma.$disconnect();
      process.exit(0);
    })
    .catch(async (error) => {
      console.error('[seed:defense12] Failed:', error);
      await prisma.$disconnect();
      process.exit(1);
    });
}

module.exports = { runSeedDefenseCouncils12, parseExcelData };
