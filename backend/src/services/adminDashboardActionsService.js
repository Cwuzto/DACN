const prisma = require('../config/database');
const { getEffectivePermissions } = require('../auth/capabilityResolver');
const { normalizePermissionCode } = require('../auth/permissionCatalog');
const {
    resolveReportReadScope,
    buildTopicDepartmentWhere,
    buildRegistrationDepartmentWhere,
} = require('../auth/reportReadScope');
const { computePriority } = require('./lecturerOverviewService');

const PRIORITY_RANK = {
    OVERDUE: 0,
    DUE_SOON: 1,
    NORMAL: 2,
    INFO: 3,
};

const WORKFLOW_ORDER = {
    TOPIC_REVIEW: 1,
    OUTLINE_COUNCIL_ASSIGN: 2,
    BM02_REVIEW: 3,
    DEFENSE_COUNCIL_ALLOCATION: 4,
    RESULT_LOCK: 5,
    RESULT_APPROVE: 6,
    RESULT_PUBLISH: 7,
};

const normalizeCode = (code) => normalizePermissionCode(code) || code;

const resolveActorActionAccess = ({ actor, semesterId, scope, acceptedPermissions = [] }) => {
    if (!actor || !scope) {
        return { allowed: false, departments: [] };
    }

    const acceptedSet = new Set(acceptedPermissions.map(normalizeCode).filter(Boolean));
    const baseList = Array.isArray(actor.basePermissions)
        ? actor.basePermissions
        : (Array.isArray(actor.permissions) ? actor.permissions : []);

    const hasBasePerm = baseList.some((code) => acceptedSet.has(normalizeCode(code)));
    if (hasBasePerm) {
        return {
            allowed: true,
            departments: scope.global ? null : scope.departments,
        };
    }

    // Check active delegations matching semesterId
    const effectiveNoDept = getEffectivePermissions(actor, { semesterId });
    const hasSemesterWideDelegation = Array.from(acceptedSet).some((code) => effectiveNoDept.has(code));
    if (hasSemesterWideDelegation) {
        return {
            allowed: true,
            departments: scope.global ? null : scope.departments,
        };
    }

    const delegations = Array.isArray(actor.activeDelegations) ? actor.activeDelegations : [];
    const delegatedDepts = new Set();
    for (const delegation of delegations) {
        const canonical = normalizeCode(delegation?.capabilityCode);
        if (!acceptedSet.has(canonical)) continue;
        if (delegation.semesterId !== null && delegation.semesterId !== undefined) {
            if (Number(delegation.semesterId) !== Number(semesterId)) continue;
        }
        const dept = typeof delegation.department === 'string' ? delegation.department.trim() : '';
        if (dept) {
            delegatedDepts.add(dept);
        }
    }

    if (delegatedDepts.size === 0) {
        return { allowed: false, departments: [] };
    }

    if (scope.global) {
        return { allowed: true, departments: Array.from(delegatedDepts) };
    }

    const scopeSet = new Set(scope.departments.map((d) => d.trim().toUpperCase()));
    const intersected = Array.from(delegatedDepts).filter((d) => scopeSet.has(d.trim().toUpperCase()));
    if (intersected.length === 0) {
        return { allowed: false, departments: [] };
    }

    return { allowed: true, departments: intersected };
};

const countUniqueIds = (rows = [], selector = (r) => r?.id) => {
    const ids = new Set();
    for (const row of rows || []) {
        const val = selector(row);
        if (val !== null && val !== undefined) {
            ids.add(val);
        }
    }
    return ids.size;
};

const pickEarliestDueAt = (dates = []) => {
    let earliest = null;
    for (const d of dates) {
        if (!d) continue;
        const parsed = new Date(d);
        if (Number.isNaN(parsed.getTime())) continue;
        if (!earliest || parsed.getTime() < earliest.getTime()) {
            earliest = parsed;
        }
    }
    return earliest ? earliest.toISOString() : null;
};

const buildItem = ({
    kind,
    count,
    title,
    description,
    dueAt = null,
    now,
    target,
    requiredPermission,
    sourceStatus,
}) => ({
    kind,
    count,
    title,
    description,
    dueAt,
    priority: dueAt ? computePriority(dueAt, now) : 'NORMAL',
    target,
    requiredPermission,
    sourceStatus,
});

/**
 * Tổng hợp danh mục việc cần xử lý thuộc thẩm quyền Admin/Viện theo học kỳ và phạm vi quyền của actor.
 */
async function buildAdminDashboardActions({ actor, semesterId, db = prisma, now = new Date(), scope: providedScope = null } = {}) {
    const parsedSemesterId = semesterId !== null && semesterId !== undefined ? Number(semesterId) : null;
    if (!actor || !parsedSemesterId || !Number.isInteger(parsedSemesterId) || parsedSemesterId <= 0) {
        return { semesterId: parsedSemesterId || null, items: [], roadmap: [], checklist: [] };
    }

    const scope = providedScope || await resolveReportReadScope({ actor, db });
    if (!scope) {
        return { semesterId: parsedSemesterId, items: [], roadmap: [], checklist: [] };
    }

    const items = [];

    // 1. TOPIC_REVIEW: Chỉ đếm Topic ở trạng thái PENDING chờ thẩm định (tuyệt đối không đếm TopicRegistration.PENDING chờ GVHD)
    const topicAccess = resolveActorActionAccess({
        actor,
        semesterId: parsedSemesterId,
        scope,
        acceptedPermissions: ['TOPIC_REVIEW'],
    });
    if (topicAccess.allowed && typeof db.topic?.findMany === 'function') {
        const pendingTopics = await db.topic.findMany({
            where: {
                semesterId: parsedSemesterId,
                status: 'PENDING',
                ...(topicAccess.departments ? buildTopicDepartmentWhere(topicAccess.departments) : {}),
            },
            select: { id: true },
        });
        const count = countUniqueIds(pendingTopics);
        if (count > 0) {
            items.push(buildItem({
                kind: 'TOPIC_REVIEW',
                count,
                title: 'Duyệt đề tài chờ thẩm định',
                description: `${count} đề tài đang chờ thẩm định chuyên môn.`,
                dueAt: null,
                now,
                target: `/admin/topics?status=PENDING&semesterId=${parsedSemesterId}`,
                requiredPermission: 'TOPIC_REVIEW',
                sourceStatus: 'PENDING',
            }));
        }
    }

    // 2. OUTLINE_COUNCIL_ASSIGN: Hồ sơ đã nộp BM01 và chưa có hội đồng đề cương
    const outlineAccess = resolveActorActionAccess({
        actor,
        semesterId: parsedSemesterId,
        scope,
        acceptedPermissions: ['OUTLINE_COUNCIL_MANAGE'],
    });
    if (outlineAccess.allowed && typeof db.topicRegistration?.findMany === 'function') {
        const outlineRegs = await db.topicRegistration.findMany({
            where: {
                semesterId: parsedSemesterId,
                status: 'BM01_SUBMITTED',
                outlineCouncilId: null,
                ...(outlineAccess.departments ? buildRegistrationDepartmentWhere(outlineAccess.departments) : {}),
            },
            select: { id: true },
        });
        const count = countUniqueIds(outlineRegs);
        if (count > 0) {
            items.push(buildItem({
                kind: 'OUTLINE_COUNCIL_ASSIGN',
                count,
                title: 'Phân hội đồng đề cương',
                description: `${count} hồ sơ đã nộp BM01 đủ điều kiện phân hội đồng đề cương.`,
                dueAt: null,
                now,
                target: `/admin/outline-councils?semesterId=${parsedSemesterId}`,
                requiredPermission: 'OUTLINE_COUNCIL_MANAGE',
                sourceStatus: 'BM01_SUBMITTED',
            }));
        }
    }

    // 3. BM02_REVIEW: BM01 đã đạt, BM02 đã nộp và đang chờ thẩm định
    const bm02Access = resolveActorActionAccess({
        actor,
        semesterId: parsedSemesterId,
        scope,
        acceptedPermissions: ['BM02_REVIEW'],
    });
    if (bm02Access.allowed && typeof db.topicRegistration?.findMany === 'function') {
        const bm02Regs = await db.topicRegistration.findMany({
            where: {
                semesterId: parsedSemesterId,
                status: { in: ['BM02_SUBMITTED', 'BM02_RESUBMITTED', 'BM02_EXCEPTION_REVIEW'] },
                currentBM02Submission: { advisorSignatureEventId: { not: null } },
                ...(bm02Access.departments ? buildRegistrationDepartmentWhere(bm02Access.departments) : {}),
            },
            select: {
                id: true,
                currentBM02Submission: {
                    select: { outcome: true, revisionDeadlineAt: true, advisorSignatureEventId: true },
                },
            },
        });
        const eligibleBm02 = (bm02Regs || []).filter((reg) => {
            const sub = reg?.currentBM02Submission;
            if (sub && sub.advisorSignatureEventId === null) return false;
            const outcome = sub?.outcome;
            return !outcome || outcome === 'PENDING_REVIEW' || outcome === 'EXCEPTION_REVIEW';
        });
        const count = countUniqueIds(eligibleBm02);
        if (count > 0) {
            const dueAt = pickEarliestDueAt(eligibleBm02.map((r) => r?.currentBM02Submission?.revisionDeadlineAt));
            items.push(buildItem({
                kind: 'BM02_REVIEW',
                count,
                title: 'Thẩm định đơn đăng ký BM02',
                description: `${count} hồ sơ BM02 đã nộp đang chờ thẩm định.`,
                dueAt,
                now,
                target: `/admin/project-enrollments?semesterId=${parsedSemesterId}&status=BM02_SUBMITTED`,
                requiredPermission: 'BM02_REVIEW',
                sourceStatus: 'BM02_SUBMITTED',
            }));
        }
    }

    // 4. DEFENSE_COUNCIL_ALLOCATION: Hồ sơ đủ điều kiện bảo vệ và chưa có hội đồng bảo vệ
    const defenseCouncilAccess = resolveActorActionAccess({
        actor,
        semesterId: parsedSemesterId,
        scope,
        acceptedPermissions: ['DEFENSE_COUNCIL_MANAGE'],
    });
    if (defenseCouncilAccess.allowed && typeof db.topicRegistration?.findMany === 'function') {
        const defenseRegs = await db.topicRegistration.findMany({
            where: {
                semesterId: parsedSemesterId,
                status: { in: ['DEFENSE_READY', 'DEFENSE_ELIGIBLE', 'ELIGIBLE_BY_INSTITUTE'] },
                defenseCouncilId: null,
                councilId: null,
                ...(defenseCouncilAccess.departments ? buildRegistrationDepartmentWhere(defenseCouncilAccess.departments) : {}),
            },
            select: { id: true },
        });
        const count = countUniqueIds(defenseRegs);
        if (count > 0) {
            items.push(buildItem({
                kind: 'DEFENSE_COUNCIL_ALLOCATION',
                count,
                title: 'Phân hội đồng bảo vệ',
                description: `${count} hồ sơ sẵn sàng bảo vệ chưa được phân hội đồng.`,
                dueAt: null,
                now,
                target: `/admin/defense-councils?semesterId=${parsedSemesterId}`,
                requiredPermission: 'DEFENSE_COUNCIL_MANAGE',
                sourceStatus: 'DEFENSE_READY',
            }));
        }
    }

    // 5. RESULT_LOCK: Hồ sơ đã có điểm thành viên nhưng chưa khóa sổ điểm
    const lockAccess = resolveActorActionAccess({
        actor,
        semesterId: parsedSemesterId,
        scope,
        acceptedPermissions: ['RESULT_LOCK'],
    });
    if (lockAccess.allowed && typeof db.topicRegistration?.findMany === 'function') {
        const lockCandidates = await db.topicRegistration.findMany({
            where: {
                semesterId: parsedSemesterId,
                status: { in: ['AWAITING_SCORES', 'DEFENDED'] },
                memberScores: { some: {} },
                ...(lockAccess.departments ? buildRegistrationDepartmentWhere(lockAccess.departments) : {}),
            },
            select: {
                id: true,
                defenseCouncil: { select: { scoreBookLocked: true } },
                council: { select: { scoreBookLocked: true } },
                defenseResult: { select: { scoreLocked: true } },
                resultPublicationItems: { select: { id: true } },
            },
        });
        const unlocked = (lockCandidates || []).filter((reg) => {
            const isPublished = Array.isArray(reg.resultPublicationItems) && reg.resultPublicationItems.length > 0;
            if (isPublished) return false;
            const effectiveCouncil = reg.defenseCouncil || reg.council;
            const councilLocked = Boolean(effectiveCouncil?.scoreBookLocked);
            const resultLocked = Boolean(reg.defenseResult?.scoreLocked);
            return !councilLocked && !resultLocked;
        });
        const count = countUniqueIds(unlocked);
        if (count > 0) {
            items.push(buildItem({
                kind: 'RESULT_LOCK',
                count,
                title: 'Khóa sổ điểm bảo vệ',
                description: `${count} hồ sơ đã có điểm hội đồng chờ khóa sổ điểm.`,
                dueAt: null,
                now,
                target: `/admin/grading?tab=lock&semesterId=${parsedSemesterId}`,
                requiredPermission: 'RESULT_LOCK',
                sourceStatus: 'AWAITING_SCORES',
            }));
        }
    }

    // 6. RESULT_APPROVE: Hồ sơ ở trạng thái AWAITING_FINAL_APPROVAL, đã khóa sổ điểm và chưa công bố
    const approveAccess = resolveActorActionAccess({
        actor,
        semesterId: parsedSemesterId,
        scope,
        acceptedPermissions: ['DEFENSE_RESULT_APPROVE'],
    });
    if (approveAccess.allowed && typeof db.topicRegistration?.findMany === 'function') {
        const approveCandidates = await db.topicRegistration.findMany({
            where: {
                semesterId: parsedSemesterId,
                status: 'AWAITING_FINAL_APPROVAL',
                ...(approveAccess.departments ? buildRegistrationDepartmentWhere(approveAccess.departments) : {}),
            },
            select: {
                id: true,
                defenseCouncil: { select: { scoreBookLocked: true } },
                council: { select: { scoreBookLocked: true } },
                defenseResult: { select: { scoreLocked: true } },
                resultPublicationItems: { select: { id: true } },
            },
        });
        const eligibleApprove = (approveCandidates || []).filter((reg) => {
            const isPublished = Array.isArray(reg.resultPublicationItems) && reg.resultPublicationItems.length > 0;
            if (isPublished) return false;
            const effectiveCouncil = reg.defenseCouncil || reg.council;
            const isScoreBookLocked = effectiveCouncil
                ? Boolean(effectiveCouncil.scoreBookLocked)
                : Boolean(reg.defenseResult?.scoreLocked);
            return isScoreBookLocked;
        });
        const count = countUniqueIds(eligibleApprove);
        if (count > 0) {
            items.push(buildItem({
                kind: 'RESULT_APPROVE',
                count,
                title: 'Phê duyệt kết quả bảo vệ',
                description: `${count} hồ sơ đã khóa sổ điểm chờ phê duyệt kết quả.`,
                dueAt: null,
                now,
                target: `/admin/grading?tab=approve&semesterId=${parsedSemesterId}`,
                requiredPermission: 'DEFENSE_RESULT_APPROVE',
                sourceStatus: 'AWAITING_FINAL_APPROVAL',
            }));
        }
    }

    // 7. RESULT_PUBLISH: Kết quả đã phê duyệt hiệu lực nhưng chưa công bố
    const publishAccess = resolveActorActionAccess({
        actor,
        semesterId: parsedSemesterId,
        scope,
        acceptedPermissions: ['RESULT_PUBLICATION_PUBLISH', 'RESULT_PUBLISH'],
    });
    if (publishAccess.allowed && typeof db.defenseResultApproval?.findMany === 'function') {
        const approvals = await db.defenseResultApproval.findMany({
            where: {
                isEffective: true,
                registration: {
                    semesterId: parsedSemesterId,
                    ...(publishAccess.departments ? buildRegistrationDepartmentWhere(publishAccess.departments) : {}),
                },
            },
            select: {
                id: true,
                registrationId: true,
                publicationItems: { select: { id: true } },
            },
        });
        const unpublished = (approvals || []).filter(
            (approval) => !Array.isArray(approval.publicationItems) || approval.publicationItems.length === 0
        );
        const count = countUniqueIds(unpublished, (a) => a?.registrationId ?? a?.id);
        if (count > 0) {
            items.push(buildItem({
                kind: 'RESULT_PUBLISH',
                count,
                title: 'Công bố kết quả bảo vệ',
                description: `${count} kết quả đã phê duyệt chờ công bố chính thức.`,
                dueAt: null,
                now,
                target: `/admin/grading?tab=publish&semesterId=${parsedSemesterId}`,
                requiredPermission: 'RESULT_PUBLICATION_PUBLISH',
                sourceStatus: 'APPROVED_PENDING_PUBLICATION',
            }));
        }
    }

    items.sort((a, b) => {
        const rankA = PRIORITY_RANK[a.priority] ?? 99;
        const rankB = PRIORITY_RANK[b.priority] ?? 99;
        if (rankA !== rankB) return rankA - rankB;

        const timeA = a.dueAt ? new Date(a.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
        const timeB = b.dueAt ? new Date(b.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
        if (timeA !== timeB) return timeA - timeB;

        const orderA = WORKFLOW_ORDER[a.kind] ?? 99;
        const orderB = WORKFLOW_ORDER[b.kind] ?? 99;
        return orderA - orderB;
    });

    const refNow = now instanceof Date ? now : new Date(now || Date.now());
    const deptFilter = scope && !scope.global && Array.isArray(scope.departments)
        ? buildRegistrationDepartmentWhere(scope.departments)
        : {};

    const semester = typeof db.semester?.findUnique === 'function'
        ? await db.semester.findUnique({
            where: { id: parsedSemesterId },
            select: {
                id: true,
                status: true,
                registrationOpen: true,
                startDate: true,
                endDate: true,
                registrationDeadline: true,
                outlineSubmissionOpenAt: true,
                outlineSubmissionDeadline: true,
                midtermReportDate: true,
                bm03MidtermEvaluationOpenAt: true,
                bm03FinalizationOpenAt: true,
                defenseDate: true,
            },
        })
        : null;

    let statusCounts = new Map();
    if (typeof db.topicRegistration?.groupBy === 'function') {
        const grouped = await db.topicRegistration.groupBy({
            by: ['status'],
            where: {
                semesterId: parsedSemesterId,
                status: { notIn: ['REJECTED', 'DROPPED', 'WITHDRAWN'] },
                ...deptFilter,
            },
            _count: { id: true },
        });
        statusCounts = new Map((grouped || []).map((row) => [row.status, row._count?.id || 0]));
    }

    const roadmap = buildAdminSemesterRoadmap({
        semester,
        semesterId: parsedSemesterId,
        statusCounts,
        now: refNow,
    });

    const checklist = await buildAdminSemesterChecklist({
        semester,
        semesterId: parsedSemesterId,
        db,
        statusCounts,
        now: refNow,
    });

    return {
        semesterId: parsedSemesterId,
        items,
        roadmap,
        checklist,
    };
}

function buildAdminSemesterRoadmap({ semester, semesterId: semId, statusCounts = new Map(), now = new Date() } = {}) {
    const refNow = now instanceof Date ? now : new Date(now || Date.now());
    const nowMs = refNow.getTime();
    const isPast = (d) => Boolean(d && !Number.isNaN(new Date(d).getTime()) && nowMs >= new Date(d).getTime());

    const sumStatuses = (statuses) => statuses.reduce((acc, st) => acc + (statusCounts.get(st) || 0), 0);

    const stage1Count = sumStatuses(['PENDING', 'APPROVED', 'REGISTERED']);
    const stage2Count = sumStatuses(['BM01_SUBMITTED', 'BM01_NEEDS_REVISION', 'BM01_RESUBMITTED', 'BM01_PASSED']);
    const stage3Count = sumStatuses(['BM02_OPEN', 'BM02_SUBMITTED', 'BM02_NEEDS_REVISION', 'BM02_REVISION_REQUIRED', 'BM02_RESUBMITTED', 'BM02_APPROVED', 'BM02_EXCEPTION_REVIEW']);
    const stage4Count = sumStatuses(['DECISION_ISSUED', 'IN_PROGRESS', 'IN_PROGRESS_BM03', 'BM03_SIGNATURE_PENDING', 'CHECKPOINT_SIGNATURE_APPEAL_OPEN', 'CHECKPOINT_SIGNATURE_APPEAL_SUBMITTED', 'CHECKPOINT_SIGNATURE_APPEAL_REVIEW', 'SIGNATURE_APPEAL_RESOLVED', 'BM03_PASSED']);
    const stage5Count = sumStatuses(['BM04_REVIEW', 'DEFENSE_READY', 'DEFENSE_ELIGIBLE', 'ELIGIBLE_BY_INSTITUTE']);
    const stage6Count = sumStatuses(['AWAITING_SCORES', 'AWAITING_FINAL_APPROVAL', 'DEFENDED', 'DEFENSE_PASSED', 'PENDING_INSTITUTE_SIGNATURE', 'ARCHIVE_INCOMPLETE', 'ARCHIVE_REJECTED', 'COMPLETED']);

    let activeStep = 1;
    if (semester?.status === 'COMPLETED' || isPast(semester?.endDate)) {
        activeStep = 7;
    } else if (semester?.status === 'DEFENSE' || isPast(semester?.defenseDate) || stage6Count > 0) {
        activeStep = 6;
    } else if (isPast(semester?.bm03FinalizationOpenAt) || stage5Count > 0) {
        activeStep = 5;
    } else if (isPast(semester?.bm03MidtermEvaluationOpenAt) || isPast(semester?.midtermReportDate) || stage4Count > 0) {
        activeStep = 4;
    } else if (stage3Count > 0) {
        activeStep = 3;
    } else if (
        isPast(semester?.registrationDeadline)
        || isPast(semester?.outlineSubmissionOpenAt)
        || (semester && semester.registrationOpen === false && semester.status !== 'UPCOMING' && semester.status !== 'DRAFT')
        || stage2Count > 0
    ) {
        activeStep = 2;
    } else {
        activeStep = 1;
    }

    const deriveState = (step) => (step < activeStep ? 'COMPLETED' : step === activeStep ? 'ACTIVE' : 'UPCOMING');

    return [
        {
            step: 1,
            key: 'REGISTRATION',
            title: '1. Đăng ký đề tài',
            date: semester?.registrationDeadline || semester?.startDate || null,
            datePrefix: semester?.registrationDeadline ? 'Hạn ĐK' : 'Bắt đầu',
            count: stage1Count,
            state: deriveState(1),
            target: `/admin/project-enrollments?semesterId=${semId}`,
        },
        {
            step: 2,
            key: 'OUTLINE',
            title: '2. Báo cáo đề cương',
            date: semester?.outlineSubmissionDeadline || semester?.outlineSubmissionOpenAt || null,
            datePrefix: semester?.outlineSubmissionDeadline ? 'Hạn nộp' : 'Mở nộp',
            count: stage2Count,
            state: deriveState(2),
            target: `/admin/outline-councils?semesterId=${semId}`,
        },
        {
            step: 3,
            key: 'BM02_DECISION',
            title: '3. Giao đề tài & Quyết định',
            date: semester?.outlineSubmissionDeadline || null,
            datePrefix: 'Sau',
            count: stage3Count,
            state: deriveState(3),
            target: `/admin/project-enrollments?semesterId=${semId}`,
        },
        {
            step: 4,
            key: 'PROGRESS',
            title: '4. Thực hiện & Tiến độ',
            date: semester?.bm03MidtermEvaluationOpenAt || semester?.midtermReportDate || null,
            datePrefix: 'Giữa kỳ',
            count: stage4Count,
            state: deriveState(4),
            target: `/admin/oversight?semesterId=${semId}`,
        },
        {
            step: 5,
            key: 'PRE_DEFENSE',
            title: '5. Đánh giá trước bảo vệ',
            date: semester?.bm03FinalizationOpenAt || null,
            datePrefix: 'Mở từ',
            count: stage5Count,
            state: deriveState(5),
            target: `/admin/defense-councils?semesterId=${semId}`,
        },
        {
            step: 6,
            key: 'DEFENSE_ARCHIVE',
            title: '6. Bảo vệ & Lưu chiểu',
            date: semester?.defenseDate || semester?.endDate || null,
            datePrefix: semester?.defenseDate ? 'Bảo vệ' : 'Kết thúc',
            count: stage6Count,
            state: deriveState(6),
            target: `/admin/grading?semesterId=${semId}`,
        },
    ];
}

async function buildAdminSemesterChecklist({ semester, semesterId: semId, db = prisma, statusCounts = new Map(), now = new Date() } = {}) {
    const refNow = now instanceof Date ? now : new Date(now || Date.now());
    const nowMs = refNow.getTime();
    const isPast = (d) => Boolean(d && !Number.isNaN(new Date(d).getTime()) && nowMs >= new Date(d).getTime());

    const enrollmentDelegate = db?.studentProjectEnrollment || db?.projectEnrollment;
    const lecturerAssignDelegate = db?.lecturerProjectAssignment || db?.lecturerAssignment;

    const safeCount = async (delegate, where) => {
        if (typeof delegate?.count !== 'function') return 0;
        const result = await delegate.count({ where });
        return Number(result) || 0;
    };

    const [
        enrollmentCount,
        lecturerAssignCount,
        outlineCouncilCount,
        publishedOutlineCouncilCount,
        decisionCount,
        defenseCouncilCount,
        publishedDefenseCouncilCount,
        publishedResultCount,
    ] = await Promise.all([
        safeCount(enrollmentDelegate, { semesterId: semId, status: 'ACTIVE' }),
        safeCount(lecturerAssignDelegate, { semesterId: semId, status: { not: 'DRAFT' } }),
        safeCount(db?.council, { semesterId: semId, councilType: 'OUTLINE_REVIEW', isActive: true, deletedAt: null }),
        safeCount(db?.council, {
            semesterId: semId,
            councilType: 'OUTLINE_REVIEW',
            isActive: true,
            deletedAt: null,
            schedulePublishedAt: { not: null },
        }),
        safeCount(db?.topicAssignmentDecision, { semesterId: semId }),
        safeCount(db?.council, { semesterId: semId, councilType: 'DEFENSE_COUNCIL', isActive: true, deletedAt: null }),
        safeCount(db?.council, {
            semesterId: semId,
            councilType: 'DEFENSE_COUNCIL',
            isActive: true,
            deletedAt: null,
            schedulePublishedAt: { not: null },
        }),
        safeCount(db?.resultPublication, { semesterId: semId }),
    ]);

    return [
        {
            key: 'configure_period',
            step: 1,
            stageLabel: '1. Đăng ký đề tài',
            title: 'Thiết lập đợt đồ án & mốc thời gian',
            description: 'Cấu hình đầy đủ ngày bắt đầu, hạn đăng ký đề tài, hạn nộp đề cương và ngày kết thúc đợt.',
            autoCompleted: Boolean(
                semester?.startDate
                && semester?.registrationDeadline
                && semester?.outlineSubmissionDeadline
                && semester?.endDate
            ),
            metric: null,
            target: `/admin/project-periods/${semId}`,
        },
        {
            key: 'enroll_and_assign',
            step: 1,
            stageLabel: '1. Đăng ký đề tài',
            title: 'Điều phối sinh viên & giảng viên hướng dẫn',
            description: 'Nhập danh sách sinh viên tham gia đợt và phân công chỉ tiêu giảng viên hướng dẫn.',
            autoCompleted: enrollmentCount > 0 && lecturerAssignCount > 0,
            metric: `${enrollmentCount} SV · ${lecturerAssignCount} GV`,
            target: `/admin/project-periods/${semId}?tab=enrollment`,
        },
        {
            key: 'close_registration',
            step: 1,
            stageLabel: '1. Đăng ký đề tài',
            title: 'Hoàn tất đăng ký đề tài',
            description: 'Đóng cổng đăng ký đề tài sau hạn và rà soát danh sách sinh viên đã có đề tài.',
            autoCompleted: Boolean(semester?.registrationOpen === false && isPast(semester?.registrationDeadline)),
            metric: null,
            target: '/admin/topics',
        },
        {
            key: 'setup_outline_councils',
            step: 2,
            stageLabel: '2. Báo cáo đề cương',
            title: 'Lập Hội đồng xét duyệt đề cương',
            description: 'Tạo các hội đồng xét duyệt đề cương và phân công sinh viên theo chuyên môn.',
            autoCompleted: outlineCouncilCount > 0,
            metric: `${outlineCouncilCount} HĐ`,
            target: `/admin/outline-councils?semesterId=${semId}`,
        },
        {
            key: 'publish_outline_schedule',
            step: 2,
            stageLabel: '2. Báo cáo đề cương',
            title: 'Công bố lịch báo cáo đề cương',
            description: 'Xác nhận và công bố lịch báo cáo đề cương cho sinh viên và thành viên hội đồng.',
            autoCompleted: publishedOutlineCouncilCount > 0,
            metric: `${publishedOutlineCouncilCount}/${outlineCouncilCount} HĐ đã công bố`,
            target: `/admin/outline-councils?semesterId=${semId}`,
        },
        {
            key: 'issue_assignment_decisions',
            step: 3,
            stageLabel: '3. Giao đề tài & Quyết định',
            title: 'Ban hành Quyết định giao đề tài',
            description: 'Thẩm định hồ sơ BM02 và ban hành Quyết định giao đề tài chính thức cho đợt.',
            autoCompleted: decisionCount > 0,
            metric: `${decisionCount} QĐ`,
            target: `/admin/project-periods/${semId}?tab=decisions`,
        },
        {
            key: 'setup_defense_councils',
            step: 5,
            stageLabel: '5. Đánh giá trước bảo vệ',
            title: 'Lập & công bố Hội đồng bảo vệ',
            description: 'Thành lập hội đồng bảo vệ khóa luận, phân bổ sinh viên và công bố lịch bảo vệ.',
            autoCompleted: publishedDefenseCouncilCount > 0,
            metric: `${defenseCouncilCount} HĐ`,
            target: `/admin/defense-councils?semesterId=${semId}`,
        },
        {
            key: 'publish_results_and_archive',
            step: 6,
            stageLabel: '6. Bảo vệ & Lưu chiểu',
            title: 'Công bố điểm & hoàn tất lưu chiểu',
            description: 'Khóa sổ điểm, phê duyệt kết quả bảo vệ, công bố điểm chính thức và hoàn tất lưu chiểu.',
            autoCompleted: publishedResultCount > 0,
            metric: null,
            target: '/admin/grading',
        },
    ];
}

module.exports = {
    buildAdminDashboardActions,
    buildAdminSemesterRoadmap,
    buildAdminSemesterChecklist,
};
