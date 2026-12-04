const { safeNotify, safeNotifyMany } = require('./notificationService');

const COUNCIL_ROLE_LABELS = Object.freeze({
    CHAIRMAN: 'Chủ tịch Hội đồng',
    SECRETARY: 'Thư ký Hội đồng',
    REVIEWER: 'Phản biện viên',
    MEMBER: 'Phản biện viên',
});

const getCouncilRoleLabel = (roleInCouncil) => {
    if (!roleInCouncil) return 'Thành viên Hội đồng';
    return COUNCIL_ROLE_LABELS[roleInCouncil] || String(roleInCouncil);
};

const getCouncilTypeLabel = (councilType) => (
    councilType === 'OUTLINE_REVIEW'
        ? 'Hội đồng Xét duyệt Đề cương'
        : 'Hội đồng Bảo vệ'
);

const getCouncilReferenceUrl = (councilType) => (
    councilType === 'OUTLINE_REVIEW'
        ? '/lecturer/outline-evaluations'
        : '/lecturer/grading'
);

const formatDefenseDateVi = (dateValue) => {
    if (!dateValue) return null;
    const d = new Date(dateValue);
    if (Number.isNaN(d.getTime())) return null;
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    if (hh === '00' && min === '00') {
        return `${dd}/${mm}/${yyyy}`;
    }
    return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
};

const buildScheduleDetails = (council) => {
    const parts = [];
    const dateStr = formatDefenseDateVi(council?.defenseDate);
    if (dateStr) {
        parts.push(`Thời gian: ${dateStr}`);
    }
    if (council?.location && String(council.location).trim()) {
        parts.push(`Địa điểm: ${String(council.location).trim()}`);
    } else if (council?.meetingMode === 'MICROSOFT_TEAMS' && council?.meetingUrl) {
        parts.push(`Hình thức: Trực tuyến (Microsoft Teams)`);
    }
    return parts.join('. ');
};

const dedupeMembersByLecturerId = (members = []) => {
    if (!Array.isArray(members)) return [];
    const byLecturer = new Map();
    for (const member of members) {
        const lecturerId = Number(member?.lecturerId ?? member?.userId ?? member?.id);
        if (!Number.isInteger(lecturerId) || lecturerId <= 0) continue;
        if (!byLecturer.has(lecturerId)) {
            byLecturer.set(lecturerId, {
                lecturerId,
                roleInCouncil: member?.roleInCouncil || member?.role || null,
            });
        }
    }
    return Array.from(byLecturer.values());
};

/**
 * Gửi thông báo cho các giảng viên được phân công vào hội đồng (Đề cương / Bảo vệ).
 */
async function notifyCouncilMembersAssigned({ council, members = [], actionText = '' } = {}) {
    try {
        if (!council || !council.name) {
            return { ok: false, notifiedCount: 0, reason: 'missing_council' };
        }

        const uniqueMembers = dedupeMembersByLecturerId(members);
        if (uniqueMembers.length === 0) {
            return { ok: true, notifiedCount: 0 };
        }

        const councilTypeLabel = getCouncilTypeLabel(council.councilType);
        const referenceUrl = getCouncilReferenceUrl(council.councilType);
        const scheduleDetails = buildScheduleDetails(council);
        const title = `Bạn được phân công tham gia ${councilTypeLabel}: ${council.name}`;

        const rows = uniqueMembers.map((member) => {
            const roleLabel = getCouncilRoleLabel(member.roleInCouncil);
            const contentParts = [
                actionText && String(actionText).trim()
                    ? String(actionText).trim()
                    : `Bạn đã được phân công tham gia ${councilTypeLabel} "${council.name}".`,
                `Vai trò: ${roleLabel}.`,
            ];
            if (scheduleDetails) {
                contentParts.push(`${scheduleDetails}.`);
            }
            return {
                userId: member.lecturerId,
                title,
                content: contentParts.join(' '),
                type: 'DEFENSE',
                referenceUrl,
            };
        });

        const res = await safeNotifyMany(rows, 'councilNotificationHelper:assigned');
        return { ok: Boolean(res?.ok), notifiedCount: res?.count || 0 };
    } catch (error) {
        console.error('[councilNotificationHelper] notifyCouncilMembersAssigned failed:', error?.message || error);
        return { ok: false, notifiedCount: 0, error: error?.message || 'unknown_error' };
    }
}

/**
 * Gửi thông báo cho giảng viên cũ khi bị thay thế khỏi hội đồng.
 */
async function notifyCouncilMemberRemoved({ council, lecturerId, roleInCouncil = null, reason = '' } = {}) {
    try {
        const parsedLecturerId = Number(lecturerId);
        if (!council || !council.name || !Number.isInteger(parsedLecturerId) || parsedLecturerId <= 0) {
            return { ok: false, skipped: true, reason: 'invalid_payload' };
        }

        const councilTypeLabel = getCouncilTypeLabel(council.councilType);
        const referenceUrl = getCouncilReferenceUrl(council.councilType);
        const rolePart = roleInCouncil ? ` (Vai trò trước đó: ${getCouncilRoleLabel(roleInCouncil)})` : '';
        const reasonPart = reason && String(reason).trim() ? ` Lý do: ${String(reason).trim()}.` : '';

        return await safeNotify(
            {
                userId: parsedLecturerId,
                title: `Thay đổi phân công ${councilTypeLabel}: ${council.name}`,
                content: `Bạn đã được thay thế khỏi ${councilTypeLabel} "${council.name}"${rolePart}.${reasonPart}`,
                type: 'DEFENSE',
                referenceUrl,
            },
            'councilNotificationHelper:removed'
        );
    } catch (error) {
        console.error('[councilNotificationHelper] notifyCouncilMemberRemoved failed:', error?.message || error);
        return { ok: false, error: error?.message || 'unknown_error' };
    }
}

/**
 * Gửi thông báo cho các thành viên Hội đồng Đề cương khi công bố lịch họp.
 */
async function notifyOutlineSchedulePublished({ council, members = [] } = {}) {
    try {
        if (!council || !council.name) {
            return { ok: false, notifiedCount: 0, reason: 'missing_council' };
        }

        const uniqueMembers = dedupeMembersByLecturerId(members);
        if (uniqueMembers.length === 0) {
            return { ok: true, notifiedCount: 0 };
        }

        const councilTypeLabel = getCouncilTypeLabel('OUTLINE_REVIEW');
        const scheduleDetails = buildScheduleDetails(council);
        const title = `Công bố lịch ${councilTypeLabel}: ${council.name}`;

        const rows = uniqueMembers.map((member) => {
            const roleLabel = getCouncilRoleLabel(member.roleInCouncil);
            const contentParts = [
                `Lịch họp ${councilTypeLabel} "${council.name}" đã được công bố.`,
                `Vai trò: ${roleLabel}.`,
            ];
            if (scheduleDetails) {
                contentParts.push(`${scheduleDetails}.`);
            }
            return {
                userId: member.lecturerId,
                title,
                content: contentParts.join(' '),
                type: 'DEFENSE',
                referenceUrl: '/lecturer/outline-evaluations',
            };
        });

        const res = await safeNotifyMany(rows, 'councilNotificationHelper:outlineSchedulePublished');
        return { ok: Boolean(res?.ok), notifiedCount: res?.count || 0 };
    } catch (error) {
        console.error('[councilNotificationHelper] notifyOutlineSchedulePublished failed:', error?.message || error);
        return { ok: false, notifiedCount: 0, error: error?.message || 'unknown_error' };
    }
}

/**
 * Gửi thông báo cho sinh viên khi công bố lịch Hội đồng Xét duyệt Đề cương.
 */
async function notifyOutlineSchedulePublishedToStudents({ council, registrations = [] } = {}) {
    try {
        if (!council || !council.name || !Array.isArray(registrations) || registrations.length === 0) {
            return { ok: true, notifiedCount: 0 };
        }
        const scheduleDetails = buildScheduleDetails(council);
        const uniqueStudentIds = Array.from(new Set(registrations.map((r) => Number(r?.studentId)).filter((id) => Number.isInteger(id) && id > 0)));
        if (uniqueStudentIds.length === 0) {
            return { ok: true, notifiedCount: 0 };
        }
        const rows = uniqueStudentIds.map((studentId) => ({
            userId: studentId,
            title: `Lịch xét duyệt Đề cương (BM01): ${council.name}`,
            content: `Lịch họp Hội đồng Xét duyệt Đề cương "${council.name}" đã được công bố.${scheduleDetails ? ` ${scheduleDetails}.` : ''}`,
            type: 'DEFENSE',
            referenceUrl: '/student/submissions?work=BM01',
        }));
        const res = await safeNotifyMany(rows, 'councilNotificationHelper:outlineScheduleStudents');
        return { ok: Boolean(res?.ok), notifiedCount: res?.count || 0 };
    } catch (error) {
        console.error('[councilNotificationHelper] notifyOutlineSchedulePublishedToStudents failed:', error?.message || error);
        return { ok: false, notifiedCount: 0, error: error?.message || 'unknown_error' };
    }
}

module.exports = {
    COUNCIL_ROLE_LABELS,
    getCouncilRoleLabel,
    getCouncilTypeLabel,
    getCouncilReferenceUrl,
    formatDefenseDateVi,
    notifyCouncilMembersAssigned,
    notifyCouncilMemberRemoved,
    notifyOutlineSchedulePublished,
    notifyOutlineSchedulePublishedToStudents,
};
