const prisma = require('../config/database');
const { validateAcademicScope } = require('./academicScopeService');
const { computePriority } = require('./lecturerOverviewService');
const { hasAnyCapability } = require('../auth/capabilityResolver');
const { PERMISSIONS } = require('../constants/permissions');

const PRIORITY_RANK = {
    URGENT: 0,
    OVERDUE: 0,
    HIGH: 1,
    DUE_SOON: 1,
    NORMAL: 2,
    INFO: 3,
};

const INSTITUTE_BM02_CAPS = ['BM02_REVIEW', 'BM02A_FINAL_APPROVE', 'PROJECT_ASSIGNMENT_PUBLISH'];
const INSTITUTE_COUNCIL_CAPS = ['DEFENSE_COUNCIL_MANAGE', 'OUTLINE_COUNCIL_MANAGE', 'DEFENSE_SCHEDULE_PUBLISH'];
const INSTITUTE_PUBLICATION_CAPS = ['DEFENSE_RESULT_APPROVE', 'RESULT_PUBLICATION_PUBLISH'];

const hasAnyCap = (actor, caps) => {
    if (!actor) return false;
    return hasAnyCapability(actor, caps);
};

const checkRegistrationScope = async (db, { actor, registrationId, capabilityCode, now }) => {
    if (hasAnyCapability(actor, [PERMISSIONS.PROJECT_OVERSIGHT_MANAGE])) {
        return true;
    }
    try {
        await validateAcademicScope(db, {
            actorId: actor.id,
            registrationId,
            capabilityCode,
            now,
        });
        return true;
    } catch {
        return false;
    }
};

/**
 * Sắp xếp và khử trùng lặp hàng đợi theo kind + resourceId + allowedAction.
 */
function sortAndDedupeAttentionItems(items = []) {
    const seen = new Set();
    const unique = [];

    for (const item of items) {
        if (!item) continue;
        const key = `${item.kind || ''}::${item.resourceId ?? item.registrationId ?? item.id}::${item.allowedAction || ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push(item);
    }

    return unique.sort((a, b) => {
        const rankA = PRIORITY_RANK[a.priority] ?? 99;
        const rankB = PRIORITY_RANK[b.priority] ?? 99;
        if (rankA !== rankB) return rankA - rankB;

        const timeA = a.dueAt ? new Date(a.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
        const timeB = b.dueAt ? new Date(b.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
        if (timeA !== timeB) return timeA - timeB;

        return String(a.id || '').localeCompare(String(b.id || ''));
    });
}

/**
 * Tổng hợp các đầu việc cần xử lý thuộc thẩm quyền Giám đốc chương trình (có kiểm tra capability + scope).
 */
async function buildInstituteAttention({ actor, semesterId, now = new Date(), db = prisma }) {
    if (!actor || !actor.id) return [];

    const items = [];
    const canBm02 = Boolean(semesterId) && hasAnyCap(actor, INSTITUTE_BM02_CAPS);
    const canCouncil = Boolean(semesterId) && hasAnyCap(actor, INSTITUTE_COUNCIL_CAPS);
    const canPublish = Boolean(semesterId) && hasAnyCap(actor, INSTITUTE_PUBLICATION_CAPS);

    // 1. BM02 chờ thẩm định / ban hành quyết định
    if (canBm02 && typeof db.topicRegistration?.findMany === 'function') {
        const bm02Regs = await db.topicRegistration.findMany({
            where: {
                semesterId,
                OR: [
                    { status: 'BM02_APPROVED' },
                    {
                        status: { in: ['BM02_SUBMITTED', 'BM02_RESUBMITTED', 'BM02_EXCEPTION_REVIEW'] },
                        currentBM02Submission: { advisorSignatureEventId: { not: null } },
                    },
                ],
            },
            include: {
                student: { select: { fullName: true, code: true } },
                topic: { select: { title: true } },
                currentBM02Submission: { select: { advisorSignatureEventId: true } },
            },
            orderBy: { updatedAt: 'asc' },
            take: 10,
        });

        for (const reg of bm02Regs || []) {
            const isApproved = reg.status === 'BM02_APPROVED';
            if (!isApproved && reg.currentBM02Submission && !reg.currentBM02Submission.advisorSignatureEventId) {
                continue;
            }
            const cap = isApproved ? 'PROJECT_ASSIGNMENT_PUBLISH' : 'BM02_REVIEW';
            const inScope = await checkRegistrationScope(db, {
                actor,
                registrationId: reg.id,
                capabilityCode: cap,
                now,
            });
            if (!inScope) continue;

            const studentLabel = reg.student?.fullName || reg.student?.code || `SV-${reg.id}`;
            items.push({
                id: `institute-bm02-${reg.id}`,
                source: 'INSTITUTE_DIRECTOR',
                kind: isApproved ? 'DECISION_ISSUE_PENDING' : 'BM02_REVIEW_PENDING',
                resourceId: reg.id,
                title: isApproved
                    ? `Ban hành QĐ giao đề tài: ${studentLabel}`
                    : `Thẩm định BM02: ${studentLabel}`,
                description: reg.topic?.title || 'Hồ sơ đăng ký đề tài',
                semesterId,
                registrationId: reg.id,
                dueAt: null,
                priority: 'NORMAL',
                isActionable: true,
                target: '/lecturer/institute',
                allowedAction: isApproved ? 'ISSUE_DECISION' : 'REVIEW_BM02',
            });
        }
    }

    // 2. Hội đồng chưa công bố lịch
    if (canCouncil && typeof db.council?.findMany === 'function') {
        const councils = await db.council.findMany({
            where: {
                semesterId,
                schedulePublishedAt: null,
            },
            orderBy: { defenseDate: 'asc' },
            take: 10,
        });

        for (const council of councils || []) {
            const isOutline = council.councilType === 'OUTLINE_REVIEW';
            const requiredCap = isOutline ? 'OUTLINE_COUNCIL_MANAGE' : 'DEFENSE_COUNCIL_MANAGE';
            if (!hasAnyCap(actor, [requiredCap, 'DEFENSE_SCHEDULE_PUBLISH'])) continue;

            items.push({
                id: `institute-council-${council.id}`,
                source: 'INSTITUTE_DIRECTOR',
                kind: 'COUNCIL_SCHEDULE_PENDING',
                resourceId: council.id,
                title: `Công bố lịch ${isOutline ? 'HĐ xét duyệt đề cương' : 'HĐ bảo vệ'}: ${council.name}`,
                description: council.defenseDate ? 'Đã ấn định ngày họp, chờ công bố lịch' : 'Chờ xếp lịch hội đồng',
                semesterId,
                dueAt: council.defenseDate || null,
                priority: computePriority(council.defenseDate, now),
                isActionable: true,
                target: isOutline ? '/admin/outline-councils' : '/admin/defense-councils',
                allowedAction: 'PUBLISH_SCHEDULE',
            });
        }
    }

    // 3. Kết quả bảo vệ chờ phê duyệt / công bố (tuyệt đối không select điểm BM05 chưa công bố)
    if (canPublish && typeof db.topicRegistration?.findMany === 'function') {
        const awaitingRegs = await db.topicRegistration.findMany({
            where: {
                semesterId,
                status: 'AWAITING_FINAL_APPROVAL',
            },
            select: {
                id: true,
                semesterId: true,
                status: true,
                updatedAt: true,
                student: { select: { fullName: true, code: true } },
                topic: { select: { title: true } },
            },
            orderBy: { updatedAt: 'asc' },
            take: 10,
        });

        for (const reg of awaitingRegs || []) {
            const inScope = await checkRegistrationScope(db, {
                actor,
                registrationId: reg.id,
                capabilityCode: 'DEFENSE_RESULT_APPROVE',
                now,
            });
            if (!inScope) continue;

            const studentLabel = reg.student?.fullName || reg.student?.code || `SV-${reg.id}`;
            items.push({
                id: `institute-approval-${reg.id}`,
                source: 'INSTITUTE_DIRECTOR',
                kind: 'DEFENSE_RESULT_APPROVAL_PENDING',
                resourceId: reg.id,
                title: `Phê duyệt công bố kết quả: ${studentLabel}`,
                description: reg.topic?.title || 'Hồ sơ chờ phê duyệt kết quả bảo vệ',
                semesterId,
                registrationId: reg.id,
                dueAt: null,
                priority: 'NORMAL',
                isActionable: true,
                target: '/admin/grading',
                allowedAction: 'APPROVE_DEFENSE_RESULT',
            });
        }
    }

    return sortAndDedupeAttentionItems(items);
}

module.exports = {
    buildInstituteAttention,
    sortAndDedupeAttentionItems,
};

