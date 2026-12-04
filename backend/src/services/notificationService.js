const prisma = require('../config/database');
const { emitNotificationToUser, emitNotificationToUsers } = require('./realtimeNotificationHub');

const VALID_NOTIFICATION_TYPES = new Set([
    'SYSTEM',
    'TASK_REMINDER',
    'APPROVAL',
    'REGISTRATION',
    'SUBMISSION',
    'DEFENSE',
    'DEFENSE_SCHEDULE_PUBLISHED',
    'DEFENSE_SCHEDULE_ADJUSTED',
]);

const isStudentRecipient = async (userId) => {
    if (!userId || !prisma.user?.findUnique) return false;
    try {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { role: true },
        });
        return user?.role === 'STUDENT';
    } catch (_) {
        return false;
    }
};

const containsUnpromulgatedDefenseScore = (data) => {
    if (data?.isPromulgated) return false;
    if (data?.type === 'DEFENSE') {
        const text = `${data.title || ''} ${data.content || ''}`;
        if (/(?:điểm|diem|score|\b\d+[.,]\d+\b)/i.test(text)) {
            return true;
        }
    }
    return false;
};

const sanitizeInternalReferenceUrl = (referenceUrl) => {
    if (typeof referenceUrl !== 'string') return null;
    const trimmed = referenceUrl.trim();
    if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
        return null;
    }
    return trimmed;
};

const sanitizeNotificationData = (data) => {
    const { userId, title, content, type = 'SYSTEM', referenceUrl, dedupeKey } = data || {};
    const normalizedType = VALID_NOTIFICATION_TYPES.has(type) ? type : 'SYSTEM';
    if (type !== undefined && !VALID_NOTIFICATION_TYPES.has(type)) {
        console.warn(`[notify] Invalid NotificationType "${type}", normalized to "SYSTEM".`);
    }
    const sanitized = {
        userId: Number(userId),
        title: String(title),
        content: String(content),
        type: normalizedType,
    };
    if (referenceUrl !== undefined) {
        sanitized.referenceUrl = sanitizeInternalReferenceUrl(referenceUrl);
    }
    if (dedupeKey !== undefined && dedupeKey !== null) {
        const normalizedKey = String(dedupeKey).trim();
        if (normalizedKey) {
            sanitized.dedupeKey = normalizedKey;
        }
    }
    return sanitized;
};

const safeNotify = async (data, context = 'unknown') => {
    try {
        if (!data?.userId || !data?.title || !data?.content) {
            return { ok: false, skipped: true, reason: 'invalid_payload' };
        }

        // SEC-12: Block leaking unpromulgated defense scores to students via notifications
        if (containsUnpromulgatedDefenseScore(data)) {
            const isStudent = data.isStudent ?? (await isStudentRecipient(data.userId));
            if (isStudent) {
                console.warn(`[SEC-12] Blocked attempt to send unpromulgated defense score notification to student ${data.userId} (${context})`);
                return { ok: false, skipped: true, reason: 'UNPROMULGATED_DEFENSE_SCORE_BLOCKED' };
            }
        }

        const sanitized = sanitizeNotificationData(data);
        const created = await prisma.notification.create({ data: sanitized });
        emitNotificationToUser(created?.userId || sanitized.userId, created || sanitized);
        return { ok: true, created };
    } catch (error) {
        if (error?.code === 'P2002') {
            return { ok: false, skipped: true, reason: 'duplicate' };
        }
        console.error(`[notify] safeNotify failed (${context}):`, error?.message || error);
        return { ok: false, error: error?.message || 'unknown_error' };
    }
};

const safeNotifyMany = async (rows, context = 'unknown') => {
    try {
        if (!Array.isArray(rows) || rows.length === 0) {
            return { ok: true, count: 0 };
        }

        const validRows = [];
        for (const row of rows) {
            if (!row?.userId || !row?.title || !row?.content) continue;

            if (containsUnpromulgatedDefenseScore(row)) {
                const isStudent = row.isStudent ?? (await isStudentRecipient(row.userId));
                if (isStudent) {
                    console.warn(`[SEC-12] Blocked attempt to send unpromulgated defense score notification to student ${row.userId} in batch (${context})`);
                    continue;
                }
            }
            validRows.push(sanitizeNotificationData(row));
        }

        if (validRows.length === 0) {
            return { ok: false, skipped: true, reason: 'all_payloads_skipped_or_invalid' };
        }

        const hasDedupeKey = validRows.some((row) => Boolean(row.dedupeKey));
        const result = await prisma.notification.createMany({
            data: validRows,
            ...(hasDedupeKey ? { skipDuplicates: true } : {}),
        });
        if ((result?.count ?? validRows.length) > 0) {
            const payloadGroups = new Map();
            for (const row of validRows) {
                const payloadKey = `${row.title}\u0000${row.content}\u0000${row.type}\u0000${row.referenceUrl || ''}`;
                if (!payloadGroups.has(payloadKey)) {
                    payloadGroups.set(payloadKey, {
                        userIds: [],
                        payload: {
                            title: row.title,
                            content: row.content,
                            type: row.type,
                            referenceUrl: row.referenceUrl || null,
                        },
                    });
                }
                payloadGroups.get(payloadKey).userIds.push(row.userId);
            }
            for (const { userIds, payload } of payloadGroups.values()) {
                if (userIds.length === 1) {
                    emitNotificationToUser(userIds[0], { userId: userIds[0], ...payload });
                } else {
                    emitNotificationToUsers(userIds, payload);
                }
            }
        }
        return { ok: true, count: result?.count || 0 };
    } catch (error) {
        console.error(`[notify] safeNotifyMany failed (${context}):`, error?.message || error);
        return { ok: false, error: error?.message || 'unknown_error' };
    }
};

module.exports = {
    safeNotify,
    safeNotifyMany,
};
