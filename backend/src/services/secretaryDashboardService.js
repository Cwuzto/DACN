const prisma = require('../config/database');
const { normalizeLecturerDepartment } = require('../constants/academicUnits');
const { auditLog } = require('./auditLogService');
const { safeNotifyMany } = require('./notificationService');

const ACTIVE_SEMESTER_STATUSES = ['REGISTRATION', 'ONGOING', 'DEFENSE'];

const EXCLUDED_DEFENSE_ELIGIBLE_STATUSES = [
    'DEFENDED',
    'DEFENSE_PASSED',
    'COMPLETED',
    'DROPPED',
    'WITHDRAWN',
    'REJECTED',
    'AUTO_TERMINATED',
    'TERMINATED_FAILED_PROGRESS',
    'TERMINATED_BM04',
    'NOT_ELIGIBLE_FOR_DEFENSE',
    'AUTO_NOT_ELIGIBLE',
    'DEFENSE_FAILED',
];

const HANDOFF_MILESTONES = Object.freeze({
    TOPIC_ASSIGNMENT: {
        code: 'TOPIC_ASSIGNMENT',
        label: 'giao đề tài (BM02)',
        getLink: (semesterId) => `/admin/project-periods/${semesterId}`,
    },
    DEFENSE_ELIGIBILITY: {
        code: 'DEFENSE_ELIGIBILITY',
        label: 'đủ điều kiện bảo vệ',
        getLink: (semesterId) => `/admin/oversight?semesterId=${semesterId}&tab=decisions`,
    },
    GRADUATION_RECOGNITION: {
        code: 'GRADUATION_RECOGNITION',
        label: 'công nhận kết quả tốt nghiệp',
        getLink: (semesterId) => `/admin/oversight?semesterId=${semesterId}&tab=decisions`,
    },
});

const VALID_HANDOFF_MILESTONES = Object.keys(HANDOFF_MILESTONES);

const createHttpError = (status, code, message) => {
    const error = new Error(message);
    error.status = status;
    error.code = code;
    return error;
};

const buildBm02ReadyForDecisionWhere = (semesterId) => ({
    semesterId,
    status: { in: ['BM02_SUBMITTED', 'BM02_RESUBMITTED', 'BM02_APPROVED'] },
    currentBM02Submission: { outcome: 'APPROVED' },
    topicAssignmentDecisionItem: null,
});

const buildEligibleDefenseWhere = (semesterId) => ({
    semesterId,
    status: { notIn: EXCLUDED_DEFENSE_ELIGIBLE_STATUSES },
    OR: [
        { status: 'DEFENSE_READY' },
        { status: 'DEFENSE_ELIGIBLE' },
        { status: 'ELIGIBLE_BY_INSTITUTE' },
        {
            bm04Evaluation: {
                isLocked: true,
                conclusion: 'AGREED_FOR_DEFENSE',
            },
        },
    ],
});

const buildGraduationReadyWhere = (semesterId) => ({
    semesterId,
    status: { in: ['DEFENSE_PASSED', 'COMPLETED', 'PENDING_INSTITUTE_SIGNATURE'] },
});

const normalizeDeptKey = (value) => {
    if (typeof value !== 'string') return null;
    const canonical = normalizeLecturerDepartment(value);
    if (canonical) return canonical.toLocaleLowerCase('vi-VN');
    const cleaned = value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi-VN');
    return cleaned || null;
};

const resolveRegistrationDepartmentKey = (reg) => {
    const candidates = [
        reg?.topic?.mentor?.department,
        reg?.topic?.proposedBy?.department,
        reg?.student?.department,
        reg?.student?.studentProfile?.major,
    ];
    for (const candidate of candidates) {
        const key = normalizeDeptKey(candidate);
        if (key) return key;
    }
    return null;
};

const resolveSecretarySemester = async (semesterIdParam, db = prisma) => {
    const select = { id: true, code: true, name: true, status: true };

    if (semesterIdParam !== undefined && semesterIdParam !== null && String(semesterIdParam).trim() !== '') {
        const parsed = Number(semesterIdParam);
        if (!Number.isInteger(parsed) || parsed <= 0) {
            throw createHttpError(400, 'INVALID_SEMESTER_ID', 'semesterId không hợp lệ.');
        }
        return db.semester.findUnique({
            where: { id: parsed },
            select,
        });
    }

    const activeSemester = await db.semester.findFirst({
        where: { status: { in: ACTIVE_SEMESTER_STATUSES } },
        orderBy: { id: 'desc' },
        select,
    });
    if (activeSemester) return activeSemester;

    return db.semester.findFirst({
        orderBy: { id: 'desc' },
        select,
    });
};

const buildEmptySecretaryQueue = () => ({
    semester: null,
    kpis: {
        bm02ReadyForDecisionCount: 0,
        decisionsMissingScanCount: 0,
        eligibleDefensePendingDecisionCount: 0,
        hasDefenseEligibilityDecision: false,
        archivesPendingSecretaryCount: 0,
        pendingExtensionsCount: 0,
        pendingAbsencesCount: 0,
    },
    missingScanDecisions: [],
    recentHandoffs: [],
});

const getSecretaryQueueData = async ({ semesterId, db = prisma } = {}) => {
    const semester = await resolveSecretarySemester(semesterId, db);
    if (!semester) {
        return buildEmptySecretaryQueue();
    }

    const semId = semester.id;
    const missingTopicWhere = {
        semesterId: semId,
        status: 'PUBLISHED',
        assetId: null,
        fileUrl: null,
    };
    const missingAdminWhere = {
        semesterId: semId,
        status: 'ISSUED',
        signedPdfAssetId: null,
    };

    const [
        bm02ReadyForDecisionCount,
        missingTopicDecisionsCount,
        missingAdminDecisionsCount,
        missingTopicDecisions,
        missingAdminDecisions,
        existingDefenseEligibilityDecision,
        eligibleDefenseCount,
        archivesPendingSecretaryCount,
        pendingExtensionsCount,
        pendingAbsencesCount,
        handoffLogs,
    ] = await Promise.all([
        db.topicRegistration.count({
            where: buildBm02ReadyForDecisionWhere(semId),
        }),
        db.topicAssignmentDecision.count({
            where: missingTopicWhere,
        }),
        db.administrativeDecision.count({
            where: missingAdminWhere,
        }),
        db.topicAssignmentDecision.findMany({
            where: missingTopicWhere,
            select: {
                id: true,
                decisionNumber: true,
                decisionDate: true,
                decisionPublishedAt: true,
                createdAt: true,
            },
            orderBy: [{ decisionPublishedAt: 'desc' }, { createdAt: 'desc' }],
            take: 10,
        }),
        db.administrativeDecision.findMany({
            where: missingAdminWhere,
            select: {
                id: true,
                decisionNumber: true,
                title: true,
                decisionType: true,
                signedDate: true,
                createdAt: true,
            },
            orderBy: [{ signedDate: 'desc' }, { createdAt: 'desc' }],
            take: 10,
        }),
        db.administrativeDecision.findFirst({
            where: {
                semesterId: semId,
                decisionType: 'DEFENSE_ELIGIBILITY',
                status: 'ISSUED',
            },
            select: { id: true },
        }),
        db.topicRegistration.count({
            where: buildEligibleDefenseWhere(semId),
        }),
        db.projectArchive.count({
            where: {
                registration: { semesterId: semId },
                mentorReviewStatus: 'APPROVED',
                academicAffairsReviewStatus: 'PENDING',
            },
        }),
        db.individualDeadlineExtension.count({
            where: {
                semesterId: semId,
                status: 'PENDING',
            },
        }),
        db.defenseAbsenceRequest.count({
            where: {
                semesterId: semId,
                status: 'PENDING',
            },
        }),
        db.auditLog.findMany({
            where: {
                action: 'DEPARTMENT_HANDOFF_TO_SECRETARY',
                entityType: 'Semester',
                entityId: String(semId),
            },
            include: {
                user: {
                    select: {
                        id: true,
                        fullName: true,
                        department: true,
                    },
                },
            },
            orderBy: { createdAt: 'desc' },
            take: 10,
        }),
    ]);

    const hasDefenseEligibilityDecision = Boolean(existingDefenseEligibilityDecision);
    const eligibleDefensePendingDecisionCount = hasDefenseEligibilityDecision
        ? 0
        : (eligibleDefenseCount ?? 0);

    const missingScanDecisions = [
        ...(missingTopicDecisions || []).map((d) => ({
            kind: 'TOPIC_ASSIGNMENT',
            id: d.id,
            decisionNumber: d.decisionNumber,
            title: `Quyết định giao đề tài số ${d.decisionNumber}`,
            decisionType: 'TOPIC_ASSIGNMENT',
            issuedAt: d.decisionPublishedAt || d.decisionDate || d.createdAt,
        })),
        ...(missingAdminDecisions || []).map((d) => ({
            kind: 'ADMINISTRATIVE',
            id: d.id,
            decisionNumber: d.decisionNumber,
            title: d.title,
            decisionType: d.decisionType,
            issuedAt: d.signedDate || d.createdAt,
        })),
    ]
        .sort((a, b) => new Date(b.issuedAt || 0).getTime() - new Date(a.issuedAt || 0).getTime())
        .slice(0, 10);

    const recentHandoffs = (handoffLogs || []).map((log) => {
        const details = (log.details && typeof log.details === 'object') ? log.details : {};
        return {
            id: log.id,
            department: details.department || log.user?.department || null,
            milestone: details.milestone || null,
            readyCount: Number.isFinite(Number(details.readyCount)) ? Number(details.readyCount) : 0,
            note: details.note ?? null,
            directorName: details.directorName || log.user?.fullName || null,
            createdAt: log.createdAt,
        };
    });

    return {
        semester: {
            id: semester.id,
            code: semester.code,
            name: semester.name,
            status: semester.status,
        },
        kpis: {
            bm02ReadyForDecisionCount: bm02ReadyForDecisionCount ?? 0,
            decisionsMissingScanCount: (missingTopicDecisionsCount ?? 0) + (missingAdminDecisionsCount ?? 0),
            eligibleDefensePendingDecisionCount,
            hasDefenseEligibilityDecision,
            archivesPendingSecretaryCount: archivesPendingSecretaryCount ?? 0,
            pendingExtensionsCount: pendingExtensionsCount ?? 0,
            pendingAbsencesCount: pendingAbsencesCount ?? 0,
        },
        missingScanDecisions,
        recentHandoffs,
    };
};

const createDepartmentHandoff = async ({
    actor,
    semesterId,
    milestone,
    note,
    ipAddress = null,
    db = prisma,
} = {}) => {
    const groupCodes = Array.isArray(actor?.permissionGroups) ? actor.permissionGroups : [];
    if (!groupCodes.includes('GIAM_DOC_CHUONG_TRINH')) {
        throw createHttpError(
            403,
            'PROGRAM_DIRECTOR_REQUIRED',
            'Chỉ Giám đốc chương trình mới có quyền thực hiện bàn giao danh sách cho Thư ký.',
        );
    }

    const rawDepartment = typeof actor?.department === 'string' ? actor.department.trim() : '';
    if (!rawDepartment) {
        throw createHttpError(
            400,
            'DEPARTMENT_REQUIRED',
            'Tài khoản Giám đốc chương trình chưa được gán ngành/bộ môn.',
        );
    }

    const parsedSemesterId = Number(semesterId);
    if (!Number.isInteger(parsedSemesterId) || parsedSemesterId <= 0) {
        throw createHttpError(400, 'INVALID_SEMESTER_ID', 'semesterId không hợp lệ.');
    }

    const milestoneKey = typeof milestone === 'string' ? milestone.trim() : '';
    const milestoneMeta = HANDOFF_MILESTONES[milestoneKey];
    if (!milestoneMeta) {
        throw createHttpError(
            400,
            'INVALID_MILESTONE',
            `milestone không hợp lệ. Chỉ chấp nhận: ${VALID_HANDOFF_MILESTONES.join(', ')}.`,
        );
    }

    let cleanNote = null;
    if (note !== undefined && note !== null) {
        const trimmedNote = String(note).trim();
        if (trimmedNote.length > 500) {
            throw createHttpError(400, 'NOTE_TOO_LONG', 'Ghi chú bàn giao không được vượt quá 500 ký tự.');
        }
        cleanNote = trimmedNote.length > 0 ? trimmedNote : null;
    }

    const semester = await db.semester.findUnique({
        where: { id: parsedSemesterId },
        select: { id: true, code: true, name: true, status: true },
    });
    if (!semester) {
        throw createHttpError(404, 'SEMESTER_NOT_FOUND', 'Không tìm thấy học kỳ.');
    }

    const canonicalDepartment = normalizeLecturerDepartment(rawDepartment) || rawDepartment;
    const targetDeptKey = normalizeDeptKey(canonicalDepartment);
    const isInstituteWideDirector = ['vien cong nghe so', 'vien cong nghe thong tin', 'vien cntt'].includes(targetDeptKey);

    let whereMilestone;
    if (milestoneKey === 'TOPIC_ASSIGNMENT') {
        whereMilestone = buildBm02ReadyForDecisionWhere(semester.id);
    } else if (milestoneKey === 'DEFENSE_ELIGIBILITY') {
        whereMilestone = buildEligibleDefenseWhere(semester.id);
    } else {
        whereMilestone = buildGraduationReadyWhere(semester.id);
    }

    const candidates = await db.topicRegistration.findMany({
        where: whereMilestone,
        select: {
            id: true,
            student: {
                select: {
                    department: true,
                    studentProfile: { select: { major: true } },
                },
            },
            topic: {
                select: {
                    mentor: { select: { department: true } },
                    proposedBy: { select: { department: true } },
                },
            },
        },
    });

    const readyCount = isInstituteWideDirector
        ? (candidates || []).length
        : (candidates || []).filter(
            (reg) => resolveRegistrationDepartmentKey(reg) === targetDeptKey,
        ).length;

    const createdAt = new Date();
    const directorName = actor.fullName || 'Giám đốc chương trình';

    await auditLog(
        actor.id,
        'DEPARTMENT_HANDOFF_TO_SECRETARY',
        'Semester',
        semester.id,
        {
            department: canonicalDepartment,
            milestone: milestoneKey,
            readyCount,
            note: cleanNote,
            directorName,
        },
        ipAddress || null,
    );

    const secretaries = await db.user.findMany({
        where: {
            isActive: true,
            permissionGroups: {
                some: {
                    permissionGroup: { code: 'THU_KY' },
                },
            },
        },
        select: { id: true },
    });

    const secretaryIds = (secretaries || []).map((s) => s.id).filter(Boolean);
    let notifiedSecretariesCount = 0;

    if (secretaryIds.length > 0) {
        const title = `[Ngành ${canonicalDepartment}] Giám đốc chương trình đã chốt danh sách ${milestoneMeta.label}`;
        const contentParts = [
            `${directorName} đã chốt bàn giao ${readyCount} sinh viên sẵn sàng cho mốc ${milestoneMeta.label} (${semester.name || semester.code}).`,
        ];
        if (cleanNote) {
            contentParts.push(`Ghi chú: ${cleanNote}`);
        }
        const referenceUrl = milestoneMeta.getLink(semester.id);

        const notifyResult = await safeNotifyMany(
            secretaryIds.map((userId) => ({
                userId,
                title,
                content: contentParts.join(' '),
                type: 'APPROVAL',
                referenceUrl,
            })),
            'departmentHandoffToSecretary',
        );

        notifiedSecretariesCount = notifyResult?.ok
            ? (notifyResult.count || secretaryIds.length)
            : 0;
    }

    return {
        semesterId: semester.id,
        department: canonicalDepartment,
        milestone: milestoneKey,
        readyCount,
        notifiedSecretariesCount,
        note: cleanNote,
        createdAt: createdAt.toISOString(),
    };
};

module.exports = {
    HANDOFF_MILESTONES,
    VALID_HANDOFF_MILESTONES,
    buildBm02ReadyForDecisionWhere,
    buildEligibleDefenseWhere,
    buildGraduationReadyWhere,
    resolveSecretarySemester,
    getSecretaryQueueData,
    createDepartmentHandoff,
};
