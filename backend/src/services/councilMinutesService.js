const prisma = require('../config/database');
const {
    BadRequestError,
    ConflictError,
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
            semester: { select: { id: true, code: true, name: true, status: true } },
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
                    topic: { select: { id: true, title: true } },
                },
            },
            defenseRegistrations: {
                include: {
                    student: { select: { id: true, fullName: true, code: true } },
                    topic: { select: { id: true, title: true } },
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

function requiredManagePermissionForCouncil(council) {
    return council.councilType === 'OUTLINE_REVIEW'
        ? PERMISSIONS.OUTLINE_COUNCIL_MANAGE
        : PERMISSIONS.DEFENSE_COUNCIL_MANAGE;
}

function resolveMinutesPermissions(council, actor) {
    const activeMember = (council.members || []).find(
        (m) => m.lecturerId === actor.id && m.isActive !== false
    );
    const managePerm = requiredManagePermissionForCouncil(council);
    const isSemesterCompleted = council.semester?.status === 'COMPLETED';
    const isMember = Boolean(activeMember);
    const isOfficer = Boolean(
        activeMember && ['SECRETARY', 'CHAIRMAN'].includes(activeMember.roleInCouncil)
    );
    const isChair = Boolean(activeMember && activeMember.roleInCouncil === 'CHAIRMAN');

    const canView = isMember || hasAnyCapability(actor, [
        managePerm,
        PERMISSIONS.VIEW_COUNCIL_ASSIGNMENTS,
        PERMISSIONS.VIEW_DEFENSE_ASSIGNMENTS,
        PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
        PERMISSIONS.VIEW_ALL_TOPICS,
        PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
    ]);
    const hasEditAuth = isOfficer || hasAnyCapability(actor, [
        managePerm,
        PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
    ]);
    const hasApproveAuth = isChair || hasAnyCapability(actor, [
        managePerm,
        PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
    ]);

    return {
        canView,
        canEdit: !isSemesterCompleted && hasEditAuth,
        canApprove: !isSemesterCompleted && hasApproveAuth,
        canConfirmRevision: !isSemesterCompleted && hasEditAuth,
        isSemesterCompleted,
        myRoleInCouncil: activeMember?.roleInCouncil || null,
    };
}

function assertCanViewMinutes(council, actor) {
    if (!resolveMinutesPermissions(council, actor).canView) {
        throw new ForbiddenError('Bạn không có quyền xem biên bản họp Hội đồng này.');
    }
}

function assertCanEditMinutes(council, actor) {
    const activeMember = (council.members || []).find(
        (m) => m.lecturerId === actor.id && m.isActive !== false
    );
    const isOfficer = Boolean(
        activeMember && ['SECRETARY', 'CHAIRMAN'].includes(activeMember.roleInCouncil)
    );
    const managePerm = requiredManagePermissionForCouncil(council);
    const hasCap = hasAnyCapability(actor, [
        managePerm,
        PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
    ]);
    if (!isOfficer && !hasCap) {
        throw new ForbiddenError('Chỉ Thư ký, Chủ tịch Hội đồng hoặc Ban Đào tạo mới được cập nhật biên bản.');
    }
}

function assertSemesterNotCompleted(council) {
    if (council.semester?.status === 'COMPLETED') {
        throw new ConflictError('Học kỳ đã đóng (COMPLETED), không thể chỉnh sửa hoặc ký duyệt biên bản họp Hội đồng.');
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
        permissions: resolveMinutesPermissions(council, actor),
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
    assertSemesterNotCompleted(council);

    if (council.meetingMinutes?.chairApprovedAt) {
        throw new ConflictError('Biên bản họp Hội đồng đã được Chủ tịch ký duyệt, không thể chỉnh sửa.');
    }

    const trimmedSummary = String(summaryText || '').trim();
    if (trimmedSummary.length < 10) {
        throw new BadRequestError('Nội dung diễn biến cuộc họp phải chi tiết ít nhất 10 ký tự.');
    }

    const parsedDate = meetingDate ? new Date(meetingDate) : (council.defenseDate || now);
    if (Number.isNaN(parsedDate.getTime())) {
        throw new BadRequestError('Ngày họp hội đồng không hợp lệ.');
    }

    const existingRevisionsMap = new Map(
        (Array.isArray(council.meetingMinutes?.postDefenseRevisions)
            ? council.meetingMinutes.postDefenseRevisions
            : []
        ).map((rev) => [Number(rev.registrationId), rev])
    );

    const councilRegistrations = council.councilType === 'OUTLINE_REVIEW'
        ? (council.outlineRegistrations || [])
        : (council.defenseRegistrations || []);
    const regMap = new Map(councilRegistrations.map((r) => [Number(r.id), r]));

    let normalizedRevisions;
    if (Array.isArray(postDefenseRevisions)) {
        const dedupedByRegId = new Map();
        for (const item of postDefenseRevisions) {
            const regKey = Number(item?.registrationId);
            if (!Number.isInteger(regKey) || regKey <= 0) {
                throw new BadRequestError('registrationId trong danh sách chỉnh sửa không hợp lệ.');
            }
            const regRecord = regMap.get(regKey);
            if (!regRecord) {
                throw new ForbiddenError('Sinh viên trong danh sách yêu cầu chỉnh sửa không thuộc Hội đồng này.');
            }
            const requirement = String(item?.requirement || '').trim();
            if (!requirement) {
                throw new BadRequestError('Nội dung yêu cầu chỉnh sửa sau bảo vệ không được để trống.');
            }
            const prev = existingRevisionsMap.get(regKey);
            dedupedByRegId.set(regKey, {
                registrationId: regKey,
                studentName: regRecord.student?.fullName || '',
                studentCode: regRecord.student?.code || '',
                topicTitle: regRecord.topic?.title || '',
                requirement,
                deadline: item?.deadline || null,
                confirmed: Boolean(prev?.confirmed),
                confirmedAt: prev?.confirmedAt || null,
                confirmedById: prev?.confirmedById || null,
                confirmedByName: prev?.confirmedByName || null,
                confirmNote: prev?.confirmNote || null,
            });
        }
        normalizedRevisions = Array.from(dedupedByRegId.values());
    } else {
        normalizedRevisions = council.meetingMinutes?.postDefenseRevisions || [];
    }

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

    const member = (council.members || []).find((m) => m.lecturerId === actor.id && m.isActive !== false);
    const isChair = member && member.roleInCouncil === 'CHAIRMAN';
    const managePerm = requiredManagePermissionForCouncil(council);
    const hasDeanCap = hasAnyCapability(actor, [
        managePerm,
        PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
    ]);
    if (!isChair && !hasDeanCap) {
        throw new ForbiddenError('Chỉ Chủ tịch Hội đồng hoặc Ban Đào tạo mới được ký duyệt biên bản.');
    }

    assertSemesterNotCompleted(council);

    if (!council.meetingMinutes) {
        throw new NotFoundError('Biên bản họp Hội đồng chưa được lập.');
    }

    if (council.meetingMinutes.chairApprovedAt) {
        throw new ConflictError('Biên bản họp Hội đồng đã được ký duyệt trước đó.');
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
    assertSemesterNotCompleted(council);

    if (!council.meetingMinutes) {
        throw new NotFoundError('Vui lòng lưu Biên bản họp Hội đồng trước khi xác nhận chỉnh sửa sau bảo vệ.');
    }

    if (typeof db.topicRegistration?.findFirst === 'function') {
        const belongsToCouncil = await db.topicRegistration.findFirst({
            where: {
                id: regId,
                OR: [
                    { defenseCouncilId: council.id },
                    { councilId: council.id },
                ],
            },
            select: { id: true },
        });
        if (!belongsToCouncil) {
            throw new ForbiddenError('Sinh viên không thuộc danh sách của Hội đồng bảo vệ này.');
        }
    }

    const currentRevisions = Array.isArray(council.meetingMinutes.postDefenseRevisions)
        ? [...council.meetingMinutes.postDefenseRevisions]
        : [];
    const idx = currentRevisions.findIndex((item) => Number(item.registrationId) === regId);
    if (idx >= 0 && currentRevisions[idx].confirmed) {
        throw new ConflictError('Yêu cầu chỉnh sửa của sinh viên này đã được xác nhận hoàn tất trước đó.');
    }
    const councilRegistrations = council.councilType === 'OUTLINE_REVIEW'
        ? (council.outlineRegistrations || [])
        : (council.defenseRegistrations || []);
    const matchedReg = councilRegistrations.find((r) => Number(r.id) === regId) || null;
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
            studentName: matchedReg?.student?.fullName || '',
            studentCode: matchedReg?.student?.code || '',
            topicTitle: matchedReg?.topic?.title || '',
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

