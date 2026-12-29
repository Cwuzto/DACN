/**
 * Live Database Context Service for Academic AI
 *
 * Grounding AI prompts in dynamic, real-time database state:
 * - Active Semester dates and deadlines (with fallback to latest semester)
 * - Institute Leadership (Giám đốc chương trình)
 * - Active Lecturers list (capped at 20)
 * - Caller's personalized state (Topic & Advisor for Student, Advised Students for Lecturer)
 * - In-memory TTL caching (5 minutes) for institutional context
 */

const prisma = require('../../config/database');
const { buildAcademicLecturerWhere } = require('../../auth/lecturerFilter');

const INSTITUTIONAL_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const PERSONAL_CACHE_TTL_MS = 45 * 1000; // 45 seconds
const PERSONAL_CACHE_MAX_ENTRIES = 500;

let institutionalCache = null;
const personalContextCache = new Map();

/**
 * Format academic title to Vietnamese standard abbreviation
 * @param {string} [title]
 * @returns {string}
 */
function formatAcademicTitle(title) {
  if (!title) return '';
  switch (title) {
    case 'THAC_SI':
    case 'ThS':
      return 'ThS.';
    case 'TIEN_SI':
    case 'TS':
      return 'TS.';
    case 'PHO_GIAO_SU':
    case 'PGS_TS':
    case 'PGS':
      return 'PGS.TS.';
    case 'GIAO_SU':
    case 'GS':
      return 'GS.TS.';
    default:
      return title;
  }
}

/**
 * Combine academic title and full name
 * @param {string} [title]
 * @param {string} fullName
 * @returns {string}
 */
function formatFullNameWithTitle(title, fullName) {
  if (!fullName) return '';
  const prefix = formatAcademicTitle(title);
  return prefix ? `${prefix} ${fullName}` : fullName;
}

/**
 * Format Date to DD/MM/YYYY
 * @param {Date|string|null} date
 * @returns {string}
 */
function formatDate(date) {
  if (!date) return 'Chưa công bố';
  const d = new Date(date);
  if (isNaN(d.getTime())) return String(date);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

/**
 * Canonical mapping from database status enums to natural Vietnamese phrases
 */
const ACADEMIC_STATUS_MAP = {
  ACTIVE: 'Đang diễn ra',
  ONGOING: 'Đang diễn ra',
  UPCOMING: 'Sắp diễn ra',
  REGISTRATION: 'Đang mở đăng ký',
  DEFENSE: 'Giai đoạn bảo vệ',
  DEFENSE_READY: 'Đủ điều kiện sẵn sàng bảo vệ',
  READY_FOR_DEFENSE: 'Đủ điều kiện sẵn sàng bảo vệ',
  PASSED: 'Hoàn tất (Đạt yêu cầu)',
  FAILED: 'Chưa đạt',
  IN_PROGRESS: 'Đang diễn ra',
  IN_PROGRESS_BM03: 'Đang thực hiện đồ án',
  SUBMITTED: 'Đã nộp',
  DEFENDED: 'Đã bảo vệ xong',
  DEFENSE_PASSED: 'Bảo vệ đạt yêu cầu',
  DEFENSE_FAILED: 'Bảo vệ chưa đạt',
  AWAITING_SCORES: 'Đang chờ đủ phiếu chấm',
  AWAITING_FINAL_APPROVAL: 'Đang chờ phê duyệt kết quả',
  PENDING_INSTITUTE_SIGNATURE: 'Chờ Giám đốc chương trình ký hoàn thành',
  ARCHIVE_INCOMPLETE: 'Hồ sơ lưu chiểu chưa hoàn tất',
  ARCHIVE_REJECTED: 'Hồ sơ lưu chiểu không đạt',
  ELIGIBLE_BY_INSTITUTE: 'Đủ điều kiện bảo vệ',
  COMPLETED: 'Hoàn tất',
  DROPPED: 'Đã dừng đồ án',
  WITHDRAWN: 'Đã rút đồ án',
  OPEN: 'Chưa nộp',
  REVISION: 'Cần chỉnh sửa bổ sung',
  OVERDUE: 'Quá hạn',
  APPROVED: 'Đã được duyệt',
  PENDING: 'Đang chờ duyệt',
  REJECTED: 'Bị từ chối',
  DECISION_ISSUED: 'Đã ban hành quyết định giao đề tài',
  REGISTERED: 'Đã đăng ký đề tài',
  BM01_SUBMITTED: 'Đang chờ duyệt đề cương',
  BM01_NEEDS_REVISION: 'Đề cương cần chỉnh sửa',
  BM01_PASSED: 'Đề cương đạt yêu cầu',
  BM02_SUBMITTED: 'Đang chờ duyệt nhiệm vụ',
  BM02_NEEDS_REVISION: 'Nhiệm vụ cần chỉnh sửa',
  BM02_RESUBMITTED: 'Nhiệm vụ đã nộp lại',
  BM02_EXCEPTION_REVIEW: 'Nhiệm vụ đang xét ngoại lệ',
  BM03_SIGNATURE_PENDING: 'Chờ ký biên bản tiến độ',
  BM03_PASSED: 'Đạt đánh giá tiến độ',
  BM04_REVIEW: 'Đang thẩm định phiếu nhận xét',
  TERMINATED_BM01: 'Dừng tại bước đề cương',
  TERMINATED_BM02: 'Dừng tại bước giao nhiệm vụ',
  TERMINATED_FAILED_PROGRESS: 'Dừng đề tài do không đạt tiến độ',
  TERMINATED_BM04: 'Dừng đề tài do phiếu nhận xét chưa đạt',
};

/**
 * Format academic / registration status into natural Vietnamese
 * @param {string} status
 * @returns {string}
 */
function formatAcademicStatus(status) {
  if (!status) return 'Chưa cập nhật';
  return ACADEMIC_STATUS_MAP[status] || status;
}

/**
 * Format semester status into Vietnamese human-readable string
 * @param {string} status
 * @returns {string}
 */
function formatSemesterStatus(status) {
  switch (status) {
    case 'ACTIVE':
    case 'ONGOING':
      return 'Đang diễn ra';
    case 'UPCOMING':
    case 'REGISTRATION':
      return 'Sắp diễn ra';
    case 'DEFENSE':
      return 'Giai đoạn bảo vệ';
    case 'COMPLETED':
      return 'Đã kết thúc';
    default:
      return status ? (ACADEMIC_STATUS_MAP[status] || status) : 'Chưa xác định';
  }
}

/**
 * Format user role label
 * @param {string} role
 * @returns {string}
 */
function formatRole(role) {
  switch (role) {
    case 'STUDENT':
      return 'Sinh viên';
    case 'LECTURER':
      return 'Giảng viên';
    case 'ADMIN':
      return 'Quản trị viên';
    default:
      return role || 'Người dùng';
  }
}

function formatCouncilRole(role) {
  switch (role) {
    case 'CHAIRMAN':
      return 'Chủ tịch Hội đồng';
    case 'SECRETARY':
      return 'Thư ký Hội đồng';
    case 'REVIEWER':
      return 'Phản biện viên';
    case 'MEMBER':
      return 'Thành viên Hội đồng';
    default:
      return role || 'Thành viên Hội đồng';
  }
}

function formatCouncilType(type) {
  switch (type) {
    case 'DEFENSE_COUNCIL':
      return 'Hội đồng bảo vệ';
    case 'OUTLINE_COUNCIL':
    case 'OUTLINE_REVIEW':
      return 'Hội đồng xét duyệt đề cương';
    default:
      return type || 'Hội đồng';
  }
}

function formatDefenseShift(shift) {
  switch (shift) {
    case 'MORNING':
      return 'Ca Sáng';
    case 'AFTERNOON':
      return 'Ca Chiều';
    default:
      return shift || null;
  }
}

/**
 * Clear the in-memory institutional cache
 */
function clearInstitutionalCache() {
  institutionalCache = null;
  personalContextCache.clear();
}

/**
 * Fetch the active semester or fall back to the latest semester
 * @returns {Promise<object|null>}
 */
async function fetchActiveSemester() {
  try {
    const active = await prisma.semester.findFirst({
      where: {
        status: { in: ['ONGOING', 'REGISTRATION', 'DEFENSE'] },
      },
      orderBy: { startDate: 'desc' },
    });
    if (active) {
      return {
        id: active.id,
        code: active.code,
        name: active.name,
        startDate: active.startDate,
        endDate: active.endDate,
        outlineSubmissionDeadline: active.outlineSubmissionDeadline,
        defenseDate: active.defenseDate,
        status: active.status,
      };
    }
  } catch (err) {
    // If status filter fails, continue to date-based or latest fallback
  }

  // Try date-based active semester (current date between start and end)
  try {
    const now = new Date();
    const dateActive = await prisma.semester.findFirst({
      where: {
        startDate: { lte: now },
        endDate: { gte: now },
      },
      orderBy: { startDate: 'desc' },
    });
    if (dateActive) {
      return {
        id: dateActive.id,
        code: dateActive.code,
        name: dateActive.name,
        startDate: dateActive.startDate,
        endDate: dateActive.endDate,
        outlineSubmissionDeadline: dateActive.outlineSubmissionDeadline,
        defenseDate: dateActive.defenseDate,
        status: dateActive.status,
      };
    }
  } catch (_) {
    // ignore
  }

  // Fallback to latest semester
  try {
    const latest = await prisma.semester.findFirst({
      orderBy: { startDate: 'desc' },
    });
    if (latest) {
      return {
        id: latest.id,
        code: latest.code,
        name: latest.name,
        startDate: latest.startDate,
        endDate: latest.endDate,
        outlineSubmissionDeadline: latest.outlineSubmissionDeadline,
        defenseDate: latest.defenseDate,
        status: latest.status,
      };
    }
  } catch (err) {
    console.error('[liveContextService] Error fetching latest semester:', err.message);
  }

  return null;
}

/**
 * Fetch the Dean (Giám đốc chương trình)
 * @returns {Promise<object|null>}
 */
async function fetchDean() {
  try {
    if (prisma.userPermissionGroup && typeof prisma.userPermissionGroup.findFirst === 'function') {
      const upg = await prisma.userPermissionGroup.findFirst({
        where: {
          permissionGroup: { code: 'GIAM_DOC_CHUONG_TRINH' },
        },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              academicTitle: true,
              email: true,
              department: true,
            },
          },
        },
      });

      if (upg && upg.user) {
        return {
          id: upg.user.id,
          fullName: upg.user.fullName,
          academicTitle: upg.user.academicTitle,
          email: upg.user.email,
          department: upg.user.department,
        };
      }
    }
  } catch (_) {
    // ignore and try fallback
  }

  try {
    if (prisma.user && typeof prisma.user.findFirst === 'function') {
      const u = await prisma.user.findFirst({
        where: {
          permissionGroups: {
            some: {
              permissionGroup: { code: 'GIAM_DOC_CHUONG_TRINH' },
            },
          },
        },
        select: {
          id: true,
          fullName: true,
          academicTitle: true,
          email: true,
          department: true,
        },
      });

      if (u) {
        return {
          id: u.id,
          fullName: u.fullName,
          academicTitle: u.academicTitle,
          email: u.email,
          department: u.department,
        };
      }
    }
  } catch (err) {
    console.error('[liveContextService] Error fetching dean:', err.message);
  }

  return null;
}

/**
 * Fetch lecturers for current semester or active pool (max 20)
 * @param {object|null} activeSemester
 * @returns {Promise<Array<object>>}
 */
async function fetchLecturers(activeSemester) {
  try {
    if (activeSemester?.id) {
      const semesterLecturers = await prisma.user.findMany({
        where: buildAcademicLecturerWhere({
          OR: [
            { mentoredTopics: { some: { semesterId: activeSemester.id } } },
            { proposedTopics: { some: { semesterId: activeSemester.id } } },
          ],
        }),
        select: {
          id: true,
          fullName: true,
          academicTitle: true,
          department: true,
          email: true,
        },
        take: 20,
        orderBy: { fullName: 'asc' },
      });

      if (semesterLecturers && semesterLecturers.length > 0) {
        return semesterLecturers;
      }
    }

    const activeLecturers = await prisma.user.findMany({
      where: buildAcademicLecturerWhere(),
      select: {
        id: true,
        fullName: true,
        academicTitle: true,
        department: true,
        email: true,
      },
      take: 20,
      orderBy: { fullName: 'asc' },
    });

    return activeLecturers || [];
  } catch (err) {
    console.error('[liveContextService] Error fetching lecturers:', err.message);
    return [];
  }
}

/**
 * Get shared institutional context with 5-minute TTL caching
 * @param {boolean} [forceRefresh=false]
 * @returns {Promise<{ activeSemester: object|null, dean: object|null, lecturers: Array<object> }>}
 */
async function getCachedInstitutionalContext(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && institutionalCache && institutionalCache.expiresAt > now) {
    return institutionalCache.data;
  }

  const activeSemester = await fetchActiveSemester();
  const dean = await fetchDean();
  const lecturers = await fetchLecturers(activeSemester);

  const data = {
    activeSemester,
    dean,
    lecturers,
  };

  institutionalCache = {
    data,
    expiresAt: now + INSTITUTIONAL_CACHE_TTL_MS,
  };

  return data;
}

/**
 * Fetch personalized context for the calling user
 * @param {object|null} user
 * @param {object|null} activeSemester
 * @returns {Promise<object|null>}
 */
async function fetchPersonalContext(user, activeSemester) {
  if (!user || !user.id) {
    return null;
  }

  const numericUserId = Number.isInteger(user.id) ? user.id : Number.parseInt(user.id, 10);
  if (!Number.isFinite(numericUserId)) {
    return null;
  }

  if (user.role === 'STUDENT') {
    const studentInclude = {
      topic: {
        include: {
          mentor: {
            select: {
              id: true,
              fullName: true,
              academicTitle: true,
              email: true,
              department: true,
            },
          },
        },
      },
      defenseCouncil: {
        select: { id: true, name: true, location: true, defenseDate: true },
      },
      council: {
        select: { id: true, name: true, location: true, defenseDate: true },
      },
      defenseResult: {
        select: {
          finalScore: true,
          roundedFinalScore: true,
          scoreLocked: true,
          defenseMinutes: true,
        },
      },
    };

    let registration = null;

    if (activeSemester?.id) {
      registration = await prisma.topicRegistration.findFirst({
        where: {
          studentId: numericUserId,
          semesterId: activeSemester.id,
        },
        orderBy: { createdAt: 'desc' },
        include: studentInclude,
      });
    }

    if (!registration) {
      registration = await prisma.topicRegistration.findFirst({
        where: {
          studentId: numericUserId,
        },
        orderBy: { createdAt: 'desc' },
        include: studentInclude,
      });
    }

    if (registration) {
      const topicTitle =
        registration.adjustedTitle ||
        registration.bm01ApprovedTitleSnapshot ||
        registration.topic?.title ||
        null;
      const effectiveDefenseCouncil = registration.defenseCouncil || registration.council || null;
      const defenseMinutes = registration.defenseResult?.defenseMinutes && typeof registration.defenseResult.defenseMinutes === 'object'
        ? registration.defenseResult.defenseMinutes
        : null;
      const revisionText = String(defenseMinutes?.revisionRequirements || '').trim();

      return {
        role: 'STUDENT',
        hasTopic: true,
        registrationId: registration.id,
        topicTitle,
        status: registration.status,
        outlineReviewStatus: registration.outlineReviewStatus,
        assignmentStatus: registration.assignmentStatus,
        mentor: registration.topic?.mentor
          ? {
              id: registration.topic.mentor.id,
              fullName: registration.topic.mentor.fullName,
              academicTitle: registration.topic.mentor.academicTitle,
              email: registration.topic.mentor.email,
              department: registration.topic.mentor.department,
            }
          : null,
        defenseCouncil: effectiveDefenseCouncil
          ? {
              id: effectiveDefenseCouncil.id,
              name: effectiveDefenseCouncil.name,
              location: effectiveDefenseCouncil.location || null,
              defenseDate: effectiveDefenseCouncil.defenseDate || null,
              shift: registration.defenseSessionShift || null,
              orderInShift: registration.defenseOrderInShift || null,
            }
          : null,
        postDefenseRevision: revisionText
          ? {
              requirement: revisionText,
              start: defenseMinutes?.revisionWindowStart || null,
              end: defenseMinutes?.revisionWindowEnd || null,
            }
          : null,
      };
    }

    return {
      role: 'STUDENT',
      hasTopic: false,
      topicTitle: null,
      mentor: null,
      defenseCouncil: null,
      postDefenseRevision: null,
      status: null,
      message: 'Sinh viên chưa đăng ký hoặc chưa có đề tài trong hệ thống.',
    };
  }

  if (user.role === 'LECTURER') {
    let registrations = [];

    if (activeSemester?.id) {
      registrations = await prisma.topicRegistration.findMany({
        where: {
          topic: { mentorId: numericUserId },
          semesterId: activeSemester.id,
        },
        include: {
          student: {
            select: {
              id: true,
              code: true,
              fullName: true,
              email: true,
            },
          },
          topic: {
            select: {
              id: true,
              title: true,
            },
          },
        },
        take: 20,
        orderBy: { createdAt: 'desc' },
      });
    }

    if (!registrations || registrations.length === 0) {
      registrations = await prisma.topicRegistration.findMany({
        where: {
          topic: { mentorId: numericUserId },
        },
        include: {
          student: {
            select: {
              id: true,
              code: true,
              fullName: true,
              email: true,
            },
          },
          topic: {
            select: {
              id: true,
              title: true,
            },
          },
        },
        take: 20,
        orderBy: { createdAt: 'desc' },
      });
    }

    let councilMemberships = [];
    if (prisma.councilMember?.findMany) {
      try {
        if (activeSemester?.id) {
          councilMemberships = await prisma.councilMember.findMany({
            where: {
              lecturerId: numericUserId,
              isActive: true,
              council: { semesterId: activeSemester.id },
            },
            include: {
              council: {
                select: {
                  id: true,
                  name: true,
                  councilType: true,
                  location: true,
                  defenseDate: true,
                  scoreBookLocked: true,
                },
              },
            },
            orderBy: { id: 'asc' },
          });
        }
        if (!councilMemberships || councilMemberships.length === 0) {
          councilMemberships = await prisma.councilMember.findMany({
            where: {
              lecturerId: numericUserId,
              isActive: true,
            },
            include: {
              council: {
                select: {
                  id: true,
                  name: true,
                  councilType: true,
                  location: true,
                  defenseDate: true,
                  scoreBookLocked: true,
                },
              },
            },
            orderBy: { id: 'asc' },
          });
        }
      } catch (err) {
        console.warn('[liveContextService] Error fetching lecturer council memberships:', err.message);
        councilMemberships = [];
      }
    }

    const councils = [];
    for (const cm of councilMemberships || []) {
      const c = cm?.council;
      if (!c) continue;
      let totalStudents = null;
      let lockedByMe = null;
      let students = [];
      let pendingStudents = [];

      if (c.councilType === 'DEFENSE_COUNCIL' && prisma.topicRegistration?.findMany) {
        try {
          const councilRegs = await prisma.topicRegistration.findMany({
            where: {
              OR: [{ defenseCouncilId: c.id }, { councilId: c.id }],
            },
            select: {
              id: true,
              defenseSessionShift: true,
              defenseOrderInShift: true,
              defenseSequenceNo: true,
              student: { select: { code: true, fullName: true } },
              memberScores: {
                where: { evaluatorId: numericUserId, isEffective: true },
                select: { scoreLocked: true, finalScore: true },
              },
            },
            orderBy: [
              { defenseSessionShift: 'asc' },
              { defenseOrderInShift: 'asc' },
              { defenseSequenceNo: 'asc' },
              { id: 'asc' },
            ],
            take: 40,
          });

          if (Array.isArray(councilRegs)) {
            totalStudents = councilRegs.length;
            students = councilRegs.map((reg, idx) => {
              const ms = Array.isArray(reg.memberScores) ? reg.memberScores[0] : null;
              const locked = Boolean(ms?.scoreLocked);
              return {
                code: reg.student?.code || '',
                fullName: reg.student?.fullName || `SV #${reg.id}`,
                shift: reg.defenseSessionShift || null,
                orderInShift: reg.defenseOrderInShift || (idx + 1),
                locked,
              };
            });
            pendingStudents = students.filter((s) => !s.locked);
            lockedByMe = students.length - pendingStudents.length;
          }
        } catch (_) {
          // Non-fatal
        }
      }
      councils.push({
        councilId: c.id,
        name: c.name,
        councilType: c.councilType,
        roleInCouncil: cm.roleInCouncil,
        location: c.location || null,
        defenseDate: c.defenseDate || null,
        scoreBookLocked: Boolean(c.scoreBookLocked),
        totalStudents,
        lockedByMe,
        pendingStudents,
        students,
      });
    }

    const advisedStudents = (registrations || []).map((r) => ({
      studentId: r.student?.id,
      studentCode: r.student?.code,
      studentName: r.student?.fullName,
      topicTitle: r.adjustedTitle || r.bm01ApprovedTitleSnapshot || r.topic?.title,
      status: r.status,
    }));

    return {
      role: 'LECTURER',
      councils,
      advisedCount: advisedStudents.length,
      advisedStudents,
    };
  }

  return {
    role: user.role,
    userId: user.id,
    fullName: user.fullName,
  };
}

/**
 * Format live database context into a concise prompt text section (< 500 tokens)
 * @param {object} params
 * @param {object|null} params.activeSemester
 * @param {object|null} params.dean
 * @param {Array<object>} params.lecturers
 * @param {object|null} params.personalContext
 * @param {object|null} params.user
 * @returns {string}
 */
function formatLiveContextString({ activeSemester, dean, lecturers, personalContext, user }) {
  const parts = [];

  parts.push('=== THÔNG TIN THỰC TẾ HỌC KỲ HIỆN TẠI ===');

  if (activeSemester) {
    parts.push(
      `- Học kỳ: ${activeSemester.name} (${activeSemester.code}) - Trạng thái: ${formatSemesterStatus(activeSemester.status)}`
    );
    parts.push(
      `- Thời gian học kỳ: ${formatDate(activeSemester.startDate)} đến ${formatDate(activeSemester.endDate)}`
    );
    parts.push(
      `- Hạn nộp đề cương BM01: ${formatDate(activeSemester.outlineSubmissionDeadline)} | Ngày bảo vệ dự kiến: ${formatDate(activeSemester.defenseDate)}`
    );
  } else {
    parts.push('- Học kỳ: Chưa có thông tin học kỳ hoạt động trong hệ thống.');
  }

  if (dean) {
    const deanName = formatFullNameWithTitle(dean.academicTitle, dean.fullName);
    const deanEmail = dean.email ? ` (Email: ${dean.email})` : '';
    parts.push(`- Giám đốc chương trình Viện Công nghệ Số: ${deanName}${deanEmail}`);
  } else {
    parts.push('- Giám đốc chương trình Viện Công nghệ Số: Chưa cập nhật trên hệ thống phân quyền.');
  }

  parts.push('- Danh sách Giảng viên hướng dẫn đợt này:');
  if (lecturers && lecturers.length > 0) {
    lecturers.slice(0, 20).forEach((l) => {
      const lecturerName = formatFullNameWithTitle(l.academicTitle, l.fullName);
      const dept = l.department ? ` (${l.department})` : '';
      const email = l.email ? ` - ${l.email}` : '';
      parts.push(`  - ${lecturerName}${dept}${email}`);
    });
  } else {
    parts.push('  - Chưa có thông tin giảng viên hướng dẫn đợt này.');
  }

  if (user) {
    parts.push('');
    parts.push('=== THÔNG TIN CÁ NHÂN CỦA BẠN (NGƯỜI ĐANG HỎI) ===');
    const userCode = user.code ? ` (Mã: ${user.code})` : '';
    parts.push(`- Họ tên: ${user.fullName || 'N/A'}${userCode} - Vai trò: ${formatRole(user.role)}`);

    if (user.role === 'STUDENT') {
      if (personalContext && personalContext.hasTopic) {
        parts.push(`- Đề tài hiện tại: "${personalContext.topicTitle || 'Chưa đặt tên'}"`);
        const mentorText = personalContext.mentor
          ? `${formatFullNameWithTitle(personalContext.mentor.academicTitle, personalContext.mentor.fullName)}${personalContext.mentor.email ? ` (${personalContext.mentor.email})` : ''}`
          : 'Chưa phân công';
        parts.push(`- Giảng viên hướng dẫn: ${mentorText}`);
        const statusDesc = formatAcademicStatus(personalContext.status);
        parts.push(`- Trạng thái đồ án hiện tại: ${statusDesc}`);
        if (personalContext.defenseCouncil) {
          const dc = personalContext.defenseCouncil;
          const shiftText = formatDefenseShift(dc.shift);
          const orderText = dc.orderInShift ? `STT #${dc.orderInShift}` : null;
          const detailBits = [
            dc.location ? `Phòng: ${dc.location}` : null,
            dc.defenseDate ? `Ngày bảo vệ: ${formatDate(dc.defenseDate)}` : null,
            shiftText,
            orderText,
          ].filter(Boolean).join(', ');
          parts.push(`- Hội đồng bảo vệ của bạn: ${dc.name}${detailBits ? ` (${detailBits})` : ''}`);
        }
        if (personalContext.postDefenseRevision?.requirement) {
          const rev = personalContext.postDefenseRevision;
          const windowText = rev.start && rev.end
            ? ` (Thời hạn 7 ngày: từ ${formatDate(rev.start)} đến ${formatDate(rev.end)})`
            : '';
          parts.push(`- Yêu cầu chỉnh sửa sau bảo vệ${windowText}: ${rev.requirement}`);
        }
      } else {
        parts.push('- Tình trạng đồ án: Chưa đăng ký đề tài hoặc chưa có đề tài được ghi nhận trong đợt này.');
      }
    } else if (user.role === 'LECTURER') {
      const councils = Array.isArray(personalContext?.councils) ? personalContext.councils : [];
      parts.push('- Hội đồng bạn tham gia chấm đợt này:');
      if (councils.length > 0) {
        councils.forEach((c) => {
          const progressText = c.totalStudents !== null && c.lockedByMe !== null
            ? ` - Tiến độ chấm của bạn: ${c.lockedByMe}/${c.totalStudents} sinh viên đã khóa phiếu`
            : '';
          parts.push(
            `  - ${c.name} (${formatCouncilType(c.councilType)}) - Vai trò của bạn: ${formatCouncilRole(c.roleInCouncil)} - Phòng: ${c.location || 'Chưa cập nhật'} - Ngày báo cáo: ${formatDate(c.defenseDate)}${progressText}`,
          );
          if (c.councilType === 'DEFENSE_COUNCIL' && Array.isArray(c.students) && c.students.length > 0) {
            if (Array.isArray(c.pendingStudents) && c.pendingStudents.length > 0) {
              const pendingText = c.pendingStudents
                .map((s) => `${s.fullName} [${s.code}] (${formatDefenseShift(s.shift) || 'Chưa xếp ca'}, STT #${s.orderInShift})`)
                .join('; ');
              parts.push(`    * Sinh viên bạn CHƯA chấm/khóa phiếu (${c.pendingStudents.length}): ${pendingText}`);
            } else {
              parts.push(`    * Bạn đã chấm và khóa đủ ${c.totalStudents}/${c.totalStudents} phiếu.`);
            }

            const morningList = c.students.filter((s) => s.shift === 'MORNING');
            const afternoonList = c.students.filter((s) => s.shift === 'AFTERNOON');
            const otherList = c.students.filter((s) => s.shift !== 'MORNING' && s.shift !== 'AFTERNOON');
            const formatCompactRow = (s) => `#${s.orderInShift} ${s.fullName} [${s.code}] (${s.locked ? 'Đã khóa' : 'Chưa chấm'})`;

            if (morningList.length > 0) {
              parts.push(`    * Danh sách SV Ca Sáng (${morningList.length}): ${morningList.map(formatCompactRow).join(', ')}`);
            }
            if (afternoonList.length > 0) {
              parts.push(`    * Danh sách SV Ca Chiều (${afternoonList.length}): ${afternoonList.map(formatCompactRow).join(', ')}`);
            }
            if (otherList.length > 0) {
              parts.push(`    * Danh sách SV khác (${otherList.length}): ${otherList.map(formatCompactRow).join(', ')}`);
            }
          }
        });
      } else {
        parts.push('  - Bạn chưa được phân công tham gia hội đồng chấm nào trong đợt này.');
      }

      const count = personalContext?.advisedCount || 0;
      parts.push(`- Số sinh viên bạn đang HƯỚNG DẪN (GVHD — KHÔNG phải hội đồng bạn chấm): ${count}`);
      if (personalContext?.advisedStudents && personalContext.advisedStudents.length > 0) {
        personalContext.advisedStudents.forEach((s) => {
          const code = s.studentCode ? `[${s.studentCode}] ` : '';
          const sStatusDesc = formatAcademicStatus(s.status);
          parts.push(`  - ${code}${s.studentName || 'Sinh viên'} - Đề tài: "${s.topicTitle || 'Chưa đặt tên'}" - Trạng thái: ${sStatusDesc}`);
        });
      }
    } else if (user.role === 'ADMIN') {
      parts.push('- Quyền hạn: Quản trị viên / Cán bộ quản lý hệ thống.');
    }
  }

  return parts.join('\n');
}

/**
 * Retrieve comprehensive live database context and formatted projection
 * @param {object|null} user Calling user object (from req.user)
 * @returns {Promise<{ activeSemester: object|null, dean: object|null, lecturers: Array<object>, personalContext: object|null, formattedText: string }>}
 */
async function getLiveContext(user = null) {
  const institutional = await getCachedInstitutionalContext();
  const usePersonalCache = process.env.NODE_ENV !== 'test' && user && user.id;
  const personalCacheKey = usePersonalCache
    ? `${user.id}:${user.role || ''}:${institutional.activeSemester?.id || 'none'}`
    : null;

  let personalContext = null;
  if (personalCacheKey) {
    const cached = personalContextCache.get(personalCacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      personalContext = cached.value;
    } else {
      personalContextCache.delete(personalCacheKey);
      personalContext = await fetchPersonalContext(user, institutional.activeSemester);
      if (personalContextCache.size >= PERSONAL_CACHE_MAX_ENTRIES) {
        const oldestKey = personalContextCache.keys().next().value;
        if (oldestKey !== undefined) personalContextCache.delete(oldestKey);
      }
      personalContextCache.set(personalCacheKey, {
        value: personalContext,
        expiresAt: Date.now() + PERSONAL_CACHE_TTL_MS,
      });
    }
  } else {
    personalContext = await fetchPersonalContext(user, institutional.activeSemester);
  }

  const formattedText = formatLiveContextString({
    activeSemester: institutional.activeSemester,
    dean: institutional.dean,
    lecturers: institutional.lecturers,
    personalContext,
    user,
  });

  return {
    activeSemester: institutional.activeSemester,
    dean: institutional.dean,
    lecturers: institutional.lecturers,
    personalContext,
    formattedText,
  };
}

module.exports = {
  getLiveContext,
  getCachedInstitutionalContext,
  formatLiveContextString,
  clearInstitutionalCache,
};
