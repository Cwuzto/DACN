const prisma = require('../config/database');
const {
    BadRequestError,
    ForbiddenError,
    NotFoundError,
} = require('../utils/errors');
const { auditLog } = require('./auditLogService');
const { hasAnyCapability } = require('../auth/capabilityResolver');
const { PERMISSIONS } = require('../constants/permissions');

const MINUTES_INCLUDE = {
    secretaryConfirmedBy: { select: { id: true, fullName: true, code: true, academicTitle: true } },
    chairApprovedBy: { select: { id: true, fullName: true, code: true, academicTitle: true } },
};

async function loadCouncilForMinutes(councilId, db = prisma) {
    const cId = parseInt(councilId, 10);
    if (!Number.isInteger(cId) || cId <= 0) {
        throw new BadRequestError('INVALID_COUNCIL_ID');
    }

    const council = await db.council.findUnique({
        where: { id: cId },
        include: {
            semester: { select: { id: true, code: true, name: true } },
            members: {
                where: { isActive: true },
                include: {
                    lecturer: { select: { id: true, fullName: true, code: true, academicTitle: true, department: true } },
                },
                orderBy: { id: 'asc' },
            },
            outlineRegistrations: {
                include: {
                    student: { select: { id: true, fullName: true, code: true } },
                    topic: { select: { id: true, code: true, title: true } },
                },
            },
            defenseRegistrations: {
                include: {
                    student: { select: { id: true, fullName: true, code: true } },
                    topic: { select: { id: true, code: true, title: true } },
                    defenseResult: {
                        select: { id: true, finalScore: true, roundedFinalScore: true, attendanceStatus: true },
                    },
                },
            },
            meetingMinutes: {
                include: MINUTES_INCLUDE,
            },
        },
    });
    if (!council) {
        throw new NotFoundError('Không tìm thấy Hội đồng.');
    }
    return council;
}

function assertCanViewMinutes(council, actor) {
    const isMember = (council.members || []).some((m) => m.lecturerId === actor.id && m.isActive);
    const hasCap = hasAnyCapability(actor, [
        PERMISSIONS.OUTLINE_COUNCIL_MANAGE,
        PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
        PERMISSIONS.VIEW_COUNCIL_ASSIGNMENTS,
        PERMISSIONS.VIEW_DEFENSE_ASSIGNMENTS,
        PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
        PERMISSIONS.VIEW_ALL_TOPICS,
        PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
    ]);
    if (!isMember && !hasCap) {
        throw new ForbiddenError('Bạn không có quyền xem biên bản họp Hội đồng này.');
    }
}

function assertCanEditMinutes(council, actor) {
    const member = (council.members || []).find((m) => m.lecturerId === actor.id && m.isActive);
    const isOfficer = member && ['SECRETARY', 'CHAIRMAN'].includes(member.roleInCouncil);
    const hasCap = hasAnyCapability(actor, [
        PERMISSIONS.OUTLINE_COUNCIL_MANAGE,
        PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
        PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
    ]);
    if (!isOfficer && !hasCap) {
        throw new ForbiddenError('Chỉ Thư ký, Chủ tịch Hội đồng hoặc Ban Đào tạo mới được cập nhật biên bản.');
    }
}

async function getCouncilMinutes(councilId, actor, options = {}) {
    const db = options.db || prisma;
    const council = await loadCouncilForMinutes(councilId, db);
    assertCanViewMinutes(council, actor);

    const registrations = council.councilType === 'OUTLINE_REVIEW'
        ? (council.outlineRegistrations || [])
        : (council.defenseRegistrations || []);

    return {
        council: {
            id: council.id,
            name: council.name,
            councilType: council.councilType,
            room: council.location || council.room || null,
            location: council.location || null,
            defenseDate: council.defenseDate,
            semester: council.semester,
            members: council.members,
            registrations,
        },
        minutes: council.meetingMinutes || null,
    };
}

async function upsertCouncilMinutes({
    councilId,
    meetingDate,
    location,
    summaryText,
    conclusionsText,
    postDefenseRevisions,
    actor,
    req = null,
}, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const council = await loadCouncilForMinutes(councilId, db);
    assertCanEditMinutes(council, actor);

    const trimmedSummary = String(summaryText || '').trim();
    if (trimmedSummary.length < 10) {
        throw new BadRequestError('Nội dung diễn biến cuộc họp phải chi tiết ít nhất 10 ký tự.');
    }

    const parsedDate = meetingDate ? new Date(meetingDate) : (council.defenseDate || now);
    if (Number.isNaN(parsedDate.getTime())) {
        throw new BadRequestError('Ngày họp hội đồng không hợp lệ.');
    }

    const normalizedRevisions = Array.isArray(postDefenseRevisions)
        ? postDefenseRevisions.map((item) => ({
            registrationId: Number(item.registrationId),
            studentName: item.studentName || '',
            studentCode: item.studentCode || '',
            topicTitle: item.topicTitle || '',
            requirement: String(item.requirement || '').trim(),
            deadline: item.deadline || null,
            confirmed: Boolean(item.confirmed),
            confirmedAt: item.confirmedAt || null,
            confirmedById: item.confirmedById || null,
            confirmedByName: item.confirmedByName || null,
            confirmNote: item.confirmNote || null,
        }))
        : (council.meetingMinutes?.postDefenseRevisions || []);

    const minutes = await db.councilMeetingMinutes.upsert({
        where: { councilId: council.id },
        create: {
            councilId: council.id,
            meetingDate: parsedDate,
            location: String(location || council.location || council.room || '').trim() || null,
            summaryText: trimmedSummary,
            conclusionsText: String(conclusionsText || '').trim() || null,
            postDefenseRevisions: normalizedRevisions,
            secretaryConfirmedAt: now,
            secretaryConfirmedById: actor.id,
        },
        update: {
            meetingDate: parsedDate,
            location: String(location || council.location || council.room || '').trim() || null,
            summaryText: trimmedSummary,
            conclusionsText: String(conclusionsText || '').trim() || null,
            postDefenseRevisions: normalizedRevisions,
            secretaryConfirmedAt: now,
            secretaryConfirmedById: actor.id,
        },
        include: MINUTES_INCLUDE,
    });

    await auditLog(
        actor.id,
        'COUNCIL_MINUTES_UPSERT',
        'CouncilMeetingMinutes',
        minutes.id,
        null,
        { councilId: council.id, revisionCount: normalizedRevisions.length },
        req,
    );

    return minutes;
}

async function approveCouncilMinutes({ councilId, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const council = await loadCouncilForMinutes(councilId, db);

    const member = (council.members || []).find((m) => m.lecturerId === actor.id && m.isActive);
    const isChair = member && member.roleInCouncil === 'CHAIRMAN';
    const hasDeanCap = hasAnyCapability(actor, [
        PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
        PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
    ]);
    if (!isChair && !hasDeanCap) {
        throw new ForbiddenError('Chỉ Chủ tịch Hội đồng hoặc Ban Đào tạo mới được ký duyệt biên bản.');
    }

    if (!council.meetingMinutes) {
        throw new NotFoundError('Biên bản họp Hội đồng chưa được lập.');
    }

    const updated = await db.councilMeetingMinutes.update({
        where: { councilId: council.id },
        data: {
            chairApprovedAt: now,
            chairApprovedById: actor.id,
        },
        include: MINUTES_INCLUDE,
    });

    await auditLog(
        actor.id,
        'COUNCIL_MINUTES_APPROVE',
        'CouncilMeetingMinutes',
        updated.id,
        null,
        { councilId: council.id },
        req,
    );

    return updated;
}

async function confirmPostDefenseRevision({ councilId, registrationId, note, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const regId = parseInt(registrationId, 10);
    if (!Number.isInteger(regId) || regId <= 0) {
        throw new BadRequestError('INVALID_REGISTRATION_ID');
    }

    const council = await loadCouncilForMinutes(councilId, db);
    assertCanEditMinutes(council, actor);

    if (!council.meetingMinutes) {
        throw new NotFoundError('Vui lòng lưu Biên bản họp Hội đồng trước khi xác nhận chỉnh sửa sau bảo vệ.');
    }

    const currentRevisions = Array.isArray(council.meetingMinutes.postDefenseRevisions)
        ? [...council.meetingMinutes.postDefenseRevisions]
        : [];
    const idx = currentRevisions.findIndex((item) => Number(item.registrationId) === regId);
    const confirmPatch = {
        confirmed: true,
        confirmedAt: now.toISOString(),
        confirmedById: actor.id,
        confirmedByName: actor.fullName || '',
        confirmNote: String(note || '').trim() || 'Đã hoàn tất chỉnh sửa theo yêu cầu Hội đồng.',
    };

    if (idx >= 0) {
        currentRevisions[idx] = { ...currentRevisions[idx], ...confirmPatch };
    } else {
        currentRevisions.push({
            registrationId: regId,
            requirement: 'Chỉnh sửa sau bảo vệ theo góp ý Hội đồng',
            ...confirmPatch,
        });
    }

    const updated = await db.councilMeetingMinutes.update({
        where: { councilId: council.id },
        data: { postDefenseRevisions: currentRevisions },
        include: MINUTES_INCLUDE,
    });

    await auditLog(
        actor.id,
        'POST_DEFENSE_REVISION_CONFIRM',
        'CouncilMeetingMinutes',
        updated.id,
        null,
        { councilId: council.id, registrationId: regId, confirmNote: confirmPatch.confirmNote },
        req,
    );

    return updated;
}

module.exports = {
    getCouncilMinutes,
    upsertCouncilMinutes,
    approveCouncilMinutes,
    confirmPostDefenseRevision,
};

