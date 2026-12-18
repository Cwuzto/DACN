const prisma = require('../config/database');
const { resolveEffectiveTopicTitle } = require('./topicTitleResolverService');
const { computeCanonicalPayloadHash, recordSignatureEvent } = require('./electronicSignatureService');
const { generateImmutableAcademicPdf } = require('./academicPdfService');
const { validateAcademicScope } = require('./academicScopeService');
const { safeNotify, safeNotifyMany } = require('./notificationService');
const { resolveStopReviewRecipients } = require('./notificationRoutingService');

const BLOCKED_BM03_MEETING_STATUSES = new Set([
    'PENDING',
    'APPROVED',
    'MENTOR_APPROVED',
    'REGISTERED',
    'REJECTED',
    'DROPPED',
    'CANCELLED',
    'NOT_ELIGIBLE_FOR_DEFENSE',
    'AUTO_NOT_ELIGIBLE',
    'DEFENSE_FAILED',
    'COMPLETED',
]);

function isBlockedBM03MeetingStatus(status) {
    if (!status || typeof status !== 'string') return false;
    return BLOCKED_BM03_MEETING_STATUSES.has(status)
        || status.startsWith('BM01_')
        || status.startsWith('BM02_')
        || status.startsWith('TERMINATED');
}

async function findInstituteStopReviewerUserIds(db, excludeUserId = null) {
    return resolveStopReviewRecipients({
        excludeUserIds: excludeUserId ? [excludeUserId] : [],
        db,
    });
}

class BM03WorkflowError extends Error {
    constructor(message, code, statusCode = 400) {
        super(message);
        this.name = 'BM03WorkflowError';
        this.code = code;
        this.status = statusCode;
        this.statusCode = statusCode;
    }
}

function resolveBM03StageWindows(registration) {
    const regPolicy = registration?.periodPolicyVersion?.policy || null;
    const lockedPolicy = registration?.semester?.lockedPolicyVersion?.policy || null;
    const semester = registration?.semester || null;

    const rawMidtermOpenAt =
        regPolicy?.bm03MidtermEvaluationOpenAt
        ?? lockedPolicy?.bm03MidtermEvaluationOpenAt
        ?? semester?.bm03MidtermEvaluationOpenAt
        ?? null;

    const rawFinalOpenAt =
        regPolicy?.bm03FinalizationOpenAt
        ?? lockedPolicy?.bm03FinalizationOpenAt
        ?? semester?.bm03FinalizationOpenAt
        ?? null;

    const midtermOpenAt = rawMidtermOpenAt ? new Date(rawMidtermOpenAt) : null;
    const finalOpenAt = rawFinalOpenAt ? new Date(rawFinalOpenAt) : null;

    return {
        midtermOpenAt: midtermOpenAt && !Number.isNaN(midtermOpenAt.getTime()) ? midtermOpenAt : null,
        finalOpenAt: finalOpenAt && !Number.isNaN(finalOpenAt.getTime()) ? finalOpenAt : null,
        hasRawMidterm: Boolean(rawMidtermOpenAt),
        hasRawFinal: Boolean(rawFinalOpenAt),
    };
}

function assertBM03StageWindow({ registration, stage, now = new Date() }) {
    const nowDate = now instanceof Date ? now : new Date(now);
    const windows = resolveBM03StageWindows(registration);

    if (stage === 'MIDTERM') {
        if (windows.midtermOpenAt && nowDate.getTime() < windows.midtermOpenAt.getTime()) {
            throw new BM03WorkflowError(
                `Chưa đến ngày mở đánh giá giữa kỳ Phiếu theo dõi tiến độ (${windows.midtermOpenAt.toISOString().split('T')[0]}).`,
                'BM03_MIDTERM_NOT_OPEN_YET',
                409,
            );
        }
    } else if (stage === 'FINAL') {
        if (windows.finalOpenAt && nowDate.getTime() < windows.finalOpenAt.getTime()) {
            throw new BM03WorkflowError(
                `Chưa đến ngày bắt đầu chốt Phiếu theo dõi tiến độ cuối kỳ (${windows.finalOpenAt.toISOString().split('T')[0]}).`,
                'BM03_FINAL_NOT_OPEN_YET',
                409,
            );
        }
    }

    return windows;
}

async function hasPendingStopReview(tx, registration) {
    if (registration?.status === 'STOP_REVIEW_PENDING') {
        return true;
    }
    if (!tx?.instituteStopReview?.findFirst || !registration?.id) {
        return false;
    }
    const pending = await tx.instituteStopReview.findFirst({
        where: {
            registrationId: registration.id,
            status: { in: ['STOP_REVIEW_PENDING', 'MORE_INFO_REQUIRED'] },
        },
        select: { id: true },
    });
    return Boolean(pending);
}

/**
 * Pure read-only lookup for a BM03ProgressRecord.
 * STRICT INVARIANT: MUST NOT write or mutate DB on GET.
 * If no record exists yet, returns a read-only projection without DB write.
 */
async function getBM03Record(registrationId, options = {}) {
    const db = options.tx || options.prisma || prisma;
    const regId = Number(registrationId);
    const now = options.now ? new Date(options.now) : new Date();

    const record = await db.bM03ProgressRecord.findUnique({
        where: { registrationId: regId },
        include: {
            meetings: {
                orderBy: [{ meetingDate: 'asc' }, { id: 'asc' }],
                include: {
                    advisorSignedBy: { select: { id: true, fullName: true } },
                    supersededBy: { select: { id: true, versionNumber: true } },
                },
            },
            stageEvaluations: {
                orderBy: { id: 'asc' },
                include: { evaluatedBy: { select: { id: true, fullName: true } } },
            },
            stopReviews: {
                orderBy: { id: 'desc' },
                include: { reviewedBy: { select: { id: true, fullName: true } } },
            },
            registration: {
                include: {
                    topic: { include: { mentor: { select: { id: true, fullName: true, department: true } } } },
                    student: { select: { id: true, fullName: true, code: true } },
                },
            },
            advisorSignedBy: { select: { id: true, fullName: true } },
        },
    });

    if (record) {
        return record;
    }

    const registration = await db.topicRegistration.findUnique({
        where: { id: regId },
        include: {
            topic: { include: { mentor: { select: { id: true, fullName: true, department: true } } } },
            student: { select: { id: true, fullName: true, code: true } },
        },
    });

    if (!registration) {
        throw new BM03WorkflowError('Hồ sơ đăng ký đề tài không tồn tại.', 'REGISTRATION_NOT_FOUND', 404);
    }

    let titleInfo;
    try {
        titleInfo = await resolveEffectiveTopicTitle(regId, now, options);
    } catch (e) {
        titleInfo = null;
    }

    const effectiveTitle = titleInfo?.title || registration.topic?.title || '';

    return {
        id: null,
        registrationId: regId,
        effectiveTitleSnapshot: effectiveTitle,
        midtermStageEvaluationId: null,
        finalStageEvaluationId: null,
        finalConclusion: null,
        isClosedEarly: false,
        advisorSignedById: null,
        advisorSignedAt: null,
        advisorPayloadHash: null,
        advisorSignatureEventId: null,
        studentAckStatus: null,
        studentAckDeadlineAt: null,
        studentAckAt: null,
        studentComment: null,
        studentSignatureEventId: null,
        finalPdfFileUrl: null,
        meetings: [],
        stageEvaluations: [],
        stopReviews: [],
        registration,
        advisorSignedBy: null,
        isVirtualProjection: true,
    };
}

/**
 * Ensures a BM03ProgressRecord exists for the given registrationId.
 * Sets effectiveTitleSnapshot from resolveEffectiveTopicTitle.
 * Used exclusively for mutating POST commands.
 */
async function getOrCreateBM03Record(registrationId, options = {}) {
    const db = options.tx || options.prisma || prisma;
    const regId = Number(registrationId);
    const now = options.now ? new Date(options.now) : new Date();

    let record = await db.bM03ProgressRecord.findUnique({
        where: { registrationId: regId },
        include: {
            meetings: {
                orderBy: [{ meetingDate: 'asc' }, { id: 'asc' }],
                include: {
                    advisorSignedBy: { select: { id: true, fullName: true } },
                    supersededBy: { select: { id: true, versionNumber: true } },
                },
            },
            stageEvaluations: {
                orderBy: { id: 'asc' },
                include: { evaluatedBy: { select: { id: true, fullName: true } } },
            },
            stopReviews: {
                orderBy: { id: 'desc' },
                include: { reviewedBy: { select: { id: true, fullName: true } } },
            },
            registration: {
                include: {
                    topic: { include: { mentor: { select: { id: true, fullName: true, department: true } } } },
                    student: { select: { id: true, fullName: true, code: true } },
                },
            },
            advisorSignedBy: { select: { id: true, fullName: true } },
        },
    });

    if (record) {
        return record;
    }

    const registration = await db.topicRegistration.findUnique({
        where: { id: regId },
        include: {
            topic: { include: { mentor: { select: { id: true, fullName: true, department: true } } } },
            student: { select: { id: true, fullName: true, code: true } },
        },
    });

    if (!registration) {
        throw new BM03WorkflowError('Hồ sơ đăng ký đề tài không tồn tại.', 'REGISTRATION_NOT_FOUND', 404);
    }

    let titleInfo;
    try {
        titleInfo = await resolveEffectiveTopicTitle(regId, now, options);
    } catch (e) {
        titleInfo = null;
    }

    const effectiveTitle = titleInfo?.title || registration.topic?.title || '';

    record = await db.bM03ProgressRecord.create({
        data: {
            registrationId: regId,
            effectiveTitleSnapshot: effectiveTitle,
        },
        include: {
            meetings: {
                include: {
                    advisorSignedBy: { select: { id: true, fullName: true } },
                    supersededBy: { select: { id: true, versionNumber: true } },
                },
            },
            stageEvaluations: true,
            stopReviews: true,
            registration: {
                include: {
                    topic: { include: { mentor: { select: { id: true, fullName: true, department: true } } } },
                    student: { select: { id: true, fullName: true, code: true } },
                },
            },
            advisorSignedBy: true,
        },
    });

    return record;
}

/**
 * Creates a BM03 meeting entry.
 * Advisor-only entry, no student signature per meeting.
 * Editing creates v2 superseding v1 (supersedesEntryId).
 */
async function createBM03Meeting(input, options = {}) {
    let notifyContext = null;

    const execute = async (tx) => {
        const {
            registrationId,
            advisorId,
            meetingDate,
            meetingMode = 'IN_PERSON',
            locationOrLink,
            discussionContent,
            studentCompletedWork,
            remainingIssues,
            nextTasks,
            expectedDeadline,
            progressRating,
            evidenceFileUrl,
            evidenceFileName,
            supersedesEntryId,
        } = input || {};

        const regId = Number(registrationId);
        const advId = Number(advisorId);

        const registration = await tx.topicRegistration.findUnique({
            where: { id: regId },
            include: { topic: true },
        });

        if (!registration) {
            throw new BM03WorkflowError('Hồ sơ đăng ký đề tài không tồn tại.', 'REGISTRATION_NOT_FOUND', 404);
        }

        if (registration.topic?.mentorId !== advId) {
            throw new BM03WorkflowError(
                'Chỉ giảng viên hướng dẫn của đề tài mới có quyền ghi nhật ký buổi hướng dẫn.',
                'NOT_ADVISOR_OF_REGISTRATION',
                403,
            );
        }

        if (isBlockedBM03MeetingStatus(registration.status)) {
            throw new BM03WorkflowError(
                'Chỉ được tạo buổi hướng dẫn sau khi đã ban hành Quyết định giao đề tài và đề tài đang thực hiện.',
                'INVALID_REGISTRATION_STATUS_FOR_BM03',
                409,
            );
        }

        const bm03Record = await getOrCreateBM03Record(regId, { ...options, tx });

        if (bm03Record.isClosedEarly) {
            throw new BM03WorkflowError('Hồ sơ Phiếu theo dõi tiến độ đã được đóng sớm do dừng đề tài.', 'BM03_ALREADY_CLOSED', 409);
        }

        if (await hasPendingStopReview(tx, registration)) {
            throw new BM03WorkflowError(
                'Nhật ký Phiếu theo dõi tiến độ đang ở trạng thái chỉ đọc trong thời gian chờ Viện thẩm định đề nghị dừng.',
                'BM03_READONLY_STOP_REVIEW_PENDING',
                409,
            );
        }

        if (bm03Record.advisorSignedAt) {
            throw new BM03WorkflowError(
                'Phiếu theo dõi tiến độ đã được giảng viên hướng dẫn ký toàn phiếu, không thể thêm buổi họp mới.',
                'BM03_ALREADY_SIGNED',
                409,
            );
        }

        if (!meetingDate) {
            throw new BM03WorkflowError('Ngày gặp hướng dẫn là bắt buộc.', 'MISSING_MEETING_DATE', 400);
        }
        if (!discussionContent || !String(discussionContent).trim()) {
            throw new BM03WorkflowError('Nội dung trao đổi là bắt buộc.', 'MISSING_DISCUSSION_CONTENT', 400);
        }
        if (!studentCompletedWork || !String(studentCompletedWork).trim()) {
            throw new BM03WorkflowError('Khối lượng công việc sinh viên đã thực hiện là bắt buộc.', 'MISSING_STUDENT_COMPLETED_WORK', 400);
        }

        const validRatings = ['ON_TRACK', 'AT_RISK', 'BEHIND', 'NO_PROGRESS'];
        if (!progressRating || !validRatings.includes(progressRating)) {
            throw new BM03WorkflowError(`Đánh giá tiến độ không hợp lệ. Phải là một trong: ${validRatings.join(', ')}`, 'INVALID_PROGRESS_RATING', 400);
        }

        let versionNumber = 1;
        let prevId = null;

        if (supersedesEntryId) {
            prevId = Number(supersedesEntryId);
            const prevMeeting = await tx.bM03MeetingEntry.findUnique({
                where: { id: prevId },
                include: { supersededBy: true },
            });

            if (!prevMeeting || prevMeeting.registrationId !== regId) {
                throw new BM03WorkflowError('Buổi họp cần sửa đổi không tồn tại.', 'SUPERSEDED_MEETING_NOT_FOUND', 404);
            }

            if (prevMeeting.supersededBy) {
                throw new BM03WorkflowError('Buổi họp này đã được sửa đổi bởi phiên bản tiếp theo.', 'MEETING_ALREADY_SUPERSEDED', 409);
            }

            versionNumber = (prevMeeting.versionNumber || 1) + 1;
        }

        const created = await tx.bM03MeetingEntry.create({
            data: {
                bm03RecordId: bm03Record.id,
                registrationId: regId,
                versionNumber,
                supersedesEntryId: prevId,
                meetingDate: new Date(meetingDate),
                meetingMode: (meetingMode === 'ONLINE' || meetingMode === 'MICROSOFT_TEAMS') ? 'MICROSOFT_TEAMS' : 'IN_PERSON',
                locationOrLink: String(locationOrLink || '').trim(),
                discussionContent: String(discussionContent).trim(),
                studentCompletedWork: String(studentCompletedWork).trim(),
                remainingIssues: remainingIssues ? String(remainingIssues).trim() : null,
                nextTasks: nextTasks ? String(nextTasks).trim() : '',
                expectedDeadline: expectedDeadline ? new Date(expectedDeadline) : null,
                progressRating,
                evidenceFileUrl: evidenceFileUrl ? String(evidenceFileUrl) : null,
                evidenceFileName: evidenceFileName ? String(evidenceFileName) : null,
                isLocked: false,
            },
        });

        if (registration.status === 'DECISION_ISSUED' && typeof tx.topicRegistration?.update === 'function') {
            await tx.topicRegistration.update({
                where: { id: regId },
                data: { status: 'IN_PROGRESS_BM03' },
            });
        }

        notifyContext = {
            studentId: registration.studentId || null,
            topicTitle: bm03Record.effectiveTitleSnapshot || registration.topic?.title || '',
            meetingDate: new Date(meetingDate),
        };

        return created;
    };

    const result = options.tx ? await execute(options.tx) : await prisma.$transaction(execute);

    if (notifyContext?.studentId) {
        const formattedDate = Number.isNaN(notifyContext.meetingDate.getTime())
            ? ''
            : ` ngày ${notifyContext.meetingDate.toISOString().split('T')[0]}`;
        await safeNotify({
            userId: notifyContext.studentId,
            title: 'GVHD đã ghi nhận buổi hướng dẫn mới',
            content: `GVHD vừa cập nhật nhật ký buổi gặp${formattedDate} trên Phiếu theo dõi tiến độ${notifyContext.topicTitle ? ` cho đề tài "${notifyContext.topicTitle}"` : ''}. Vui lòng kiểm tra nhiệm vụ tiếp theo.`,
            type: 'TASK_REMINDER',
            referenceUrl: '/student/submissions?work=BM03',
        }, 'createBM03Meeting');
    }

    return result;
}

/**
 * Signs a meeting entry by advisor only.
 * Computes payloadHash, records ElectronicSignatureEvent (BM03_MEETING), sets isLocked = true.
 */
async function signBM03Meeting(input, options = {}) {
    const execute = async (tx) => {
        const { meetingId, advisorId, signatureImageId, ipAddress, userAgent } = input || {};

        const id = Number(meetingId);
        const advId = Number(advisorId);

        const meeting = await tx.bM03MeetingEntry.findUnique({
            where: { id },
            include: {
                registration: {
                    include: { topic: true },
                },
            },
        });

        if (!meeting) {
            throw new BM03WorkflowError('Buổi họp hướng dẫn không tồn tại.', 'MEETING_NOT_FOUND', 404);
        }

        if (meeting.registration?.topic?.mentorId !== advId) {
            throw new BM03WorkflowError('Chỉ giảng viên hướng dẫn của đề tài mới có quyền ký buổi hướng dẫn.', 'NOT_ADVISOR_OF_REGISTRATION', 403);
        }

        if (await hasPendingStopReview(tx, meeting.registration)) {
            throw new BM03WorkflowError(
                'Nhật ký BM03 đang ở trạng thái chỉ đọc trong thời gian chờ Viện thẩm định đề nghị dừng.',
                'BM03_READONLY_STOP_REVIEW_PENDING',
                409,
            );
        }

        if (meeting.isLocked) {
            return meeting;
        }

        const payload = {
            meetingId: meeting.id,
            registrationId: meeting.registrationId,
            versionNumber: meeting.versionNumber,
            meetingDate: meeting.meetingDate,
            meetingMode: meeting.meetingMode,
            locationOrLink: meeting.locationOrLink,
            discussionContent: meeting.discussionContent,
            studentCompletedWork: meeting.studentCompletedWork,
            remainingIssues: meeting.remainingIssues,
            nextTasks: meeting.nextTasks,
            expectedDeadline: meeting.expectedDeadline,
            progressRating: meeting.progressRating,
        };

        const payloadHash = computeCanonicalPayloadHash(payload);

        const sigEvent = await recordSignatureEvent({
            registrationId: meeting.registrationId,
            entityType: 'BM03_MEETING',
            entityId: meeting.id,
            versionNumber: meeting.versionNumber,
            signerId: advId,
            signerRole: 'ADVISOR',
            action: 'SIGN',
            expectedPayloadHash: payloadHash,
            signatureImageId,
            ipAddress,
            userAgent,
        }, { ...options, tx });

        const now = options.now ? new Date(options.now) : new Date();

        const updated = await tx.bM03MeetingEntry.update({
            where: { id },
            data: {
                isLocked: true,
                advisorSignedById: advId,
                advisorSignedAt: now,
                payloadHash,
                signatureEventId: sigEvent.id,
            },
        });

        return updated;
    };

    if (options.tx) return execute(options.tx);
    return prisma.$transaction(execute);
}

/**
 * Submits midterm or final stage evaluation.
 * If PROPOSE_STOP, creates InstituteStopReview (168h SLA) and marks registration STOP_REVIEW_PENDING.
 * Wrapped in prisma.$transaction for multi-table atomicity.
 */
async function submitStageEvaluation(input, options = {}) {
    let stopNotifyContext = null;

    const execute = async (tx) => {
        const { registrationId, advisorId, stage, comments, decision, idempotencyKey } = input || {};

        const regId = Number(registrationId);
        const advId = Number(advisorId);
        const now = options.now ? new Date(options.now) : new Date();

        if (!['MIDTERM', 'FINAL'].includes(stage)) {
            throw new BM03WorkflowError('Giai đoạn đánh giá không hợp lệ (phải là MIDTERM hoặc FINAL).', 'INVALID_STAGE', 400);
        }

        if (stage === 'MIDTERM' && !['CONTINUE', 'PROPOSE_STOP'].includes(decision)) {
            throw new BM03WorkflowError('Kết luận đánh giá giữa kỳ phải là CONTINUE hoặc PROPOSE_STOP.', 'INVALID_DECISION', 400);
        }

        if (stage === 'FINAL' && !['CONTINUE_TO_BM04', 'PROPOSE_STOP'].includes(decision)) {
            throw new BM03WorkflowError('Kết luận đánh giá cuối kỳ phải là CONTINUE_TO_BM04 hoặc PROPOSE_STOP.', 'INVALID_DECISION', 400);
        }

        if (!comments || !String(comments).trim()) {
            throw new BM03WorkflowError('Nhận xét đánh giá giai đoạn là bắt buộc.', 'MISSING_COMMENTS', 400);
        }

        const registration = await tx.topicRegistration.findUnique({
            where: { id: regId },
            include: {
                topic: true,
                student: true,
                semester: { include: { lockedPolicyVersion: true } },
                periodPolicyVersion: true,
            },
        });

        if (!registration) {
            throw new BM03WorkflowError('Hồ sơ đăng ký đề tài không tồn tại.', 'REGISTRATION_NOT_FOUND', 404);
        }

        if (registration.topic?.mentorId !== advId) {
            throw new BM03WorkflowError('Chỉ giảng viên hướng dẫn của đề tài mới có quyền thực hiện đánh giá giai đoạn.', 'NOT_ADVISOR_OF_REGISTRATION', 403);
        }

        assertBM03StageWindow({ registration, stage, now });

        const bm03Record = await getOrCreateBM03Record(regId, { ...options, tx });

        if (bm03Record.isClosedEarly) {
            throw new BM03WorkflowError('Hồ sơ BM03 đã được đóng sớm do dừng đề tài.', 'BM03_ALREADY_CLOSED', 409);
        }

        if (stage === 'FINAL') {
            if (!bm03Record.midtermStageEvaluationId) {
                throw new BM03WorkflowError(
                    'Phải hoàn tất đánh giá giữa kỳ (MIDTERM) trước khi đánh giá cuối kỳ (FINAL).',
                    'BM03_MIDTERM_EVALUATION_REQUIRED',
                    409,
                );
            }
            if (await hasPendingStopReview(tx, registration)) {
                throw new BM03WorkflowError(
                    'Đang có đề nghị dừng đề tài chờ Viện thẩm định, chưa thể đánh giá cuối kỳ.',
                    'BM03_STOP_REVIEW_PENDING',
                    409,
                );
            }
        }

        if (stage === 'MIDTERM' && bm03Record.midtermStageEvaluationId) {
            throw new BM03WorkflowError('Đã tồn tại đánh giá giữa giai đoạn cho hồ sơ này.', 'STAGE_EVALUATION_ALREADY_EXISTS', 409);
        }

        if (stage === 'FINAL' && bm03Record.finalStageEvaluationId) {
            throw new BM03WorkflowError('Đã tồn tại đánh giá cuối giai đoạn cho hồ sơ này.', 'STAGE_EVALUATION_ALREADY_EXISTS', 409);
        }

        const payload = {
            registrationId: regId,
            stage,
            comments: String(comments).trim(),
            decision,
        };
        const payloadHash = computeCanonicalPayloadHash(payload);

        const stageEvaluation = await tx.bM03StageEvaluation.create({
            data: {
                bm03RecordId: bm03Record.id,
                registrationId: regId,
                stage,
                comments: String(comments).trim(),
                decision,
                evaluatedById: advId,
                evaluatedAt: now,
                payloadHash,
            },
        });

        const updateData = {};
        if (stage === 'MIDTERM') {
            updateData.midtermStageEvaluationId = stageEvaluation.id;
        } else if (stage === 'FINAL') {
            updateData.finalStageEvaluationId = stageEvaluation.id;
            if (decision === 'CONTINUE_TO_BM04') {
                updateData.finalConclusion = 'CONTINUE_TO_BM04';
            }
        }

        await tx.bM03ProgressRecord.update({
            where: { id: bm03Record.id },
            data: updateData,
        });

        let stopReview = null;
        if (decision === 'PROPOSE_STOP') {
            const deadline168h = new Date(now.getTime() + 168 * 3600 * 1000);
            stopReview = await tx.instituteStopReview.create({
                data: {
                    bm03RecordId: bm03Record.id,
                    stageEvaluationId: stageEvaluation.id,
                    registrationId: regId,
                    stage,
                    status: 'STOP_REVIEW_PENDING',
                    stopProposalSubmittedAt: now,
                    stopReviewDeadline: deadline168h,
                    extensionCount: 0,
                    idempotencyKey: idempotencyKey || null,
                },
            });

            await tx.topicRegistration.update({
                where: { id: regId },
                data: { status: 'STOP_REVIEW_PENDING' },
            });

            stopNotifyContext = {
                advisorId: advId,
                studentName: registration.student?.fullName || '',
                studentCode: registration.student?.code || '',
                topicTitle: bm03Record.effectiveTitleSnapshot || registration.topic?.title || '',
                stageLabel: stage === 'MIDTERM' ? 'giữa kỳ' : 'cuối kỳ',
            };
        }

        return { stageEvaluation, stopReview };
    };

    const result = options.tx ? await execute(options.tx) : await prisma.$transaction(execute);

    if (stopNotifyContext) {
        const reviewerIds = await findInstituteStopReviewerUserIds(options.prisma || prisma, stopNotifyContext.advisorId);
        if (reviewerIds.length > 0) {
            const studentLabel = stopNotifyContext.studentName
                ? `${stopNotifyContext.studentName}${stopNotifyContext.studentCode ? ` (${stopNotifyContext.studentCode})` : ''}`
                : 'sinh viên';
            await safeNotifyMany(
                reviewerIds.map((userId) => ({
                    userId,
                    title: 'Có đề nghị dừng đề tài cần Viện thẩm định',
                    content: `GVHD đã đề nghị dừng đề tài tại đánh giá ${stopNotifyContext.stageLabel} trên Phiếu theo dõi tiến độ đối với ${studentLabel}${stopNotifyContext.topicTitle ? ` (đề tài "${stopNotifyContext.topicTitle}")` : ''}. Vui lòng xem xét thẩm định.`,
                    type: 'APPROVAL',
                    referenceUrl: '/lecturer/institute',
                })),
                'submitStageEvaluation:PROPOSE_STOP',
            );
        }
    }

    return result;
}

/**
 * Institute requests more information on stop proposal.
 * Extends stopReviewDeadline by +72h (original + 72h).
 * Single extension only; second request fails with 409 EXTENSION_QUOTA_EXHAUSTED.
 */
async function requestMoreInfoForStopReview(input, options = {}) {
    let notifyContext = null;

    const execute = async (tx) => {
        const { stopReviewId, reviewerId, note } = input || {};

        const stopId = Number(stopReviewId);
        const revId = Number(reviewerId);
        const now = options.now ? new Date(options.now) : new Date();

        const stopReview = await tx.instituteStopReview.findUnique({
            where: { id: stopId },
            include: {
                registration: {
                    include: {
                        student: true,
                        topic: { include: { mentor: true } },
                    },
                },
            },
        });

        if (!stopReview) {
            throw new BM03WorkflowError('Đề xuất dừng không tồn tại.', 'STOP_REVIEW_NOT_FOUND', 404);
        }

        if (stopReview.extensionCount > 0) {
            throw new BM03WorkflowError('Chỉ được yêu cầu bổ sung thông tin và gia hạn duy nhất 1 lần.', 'EXTENSION_QUOTA_EXHAUSTED', 409);
        }

        if (stopReview.status !== 'STOP_REVIEW_PENDING') {
            throw new BM03WorkflowError('Đề xuất dừng không ở trạng thái chờ thẩm định.', 'INVALID_STOP_REVIEW_STATUS', 409);
        }

        if (now.getTime() > stopReview.stopReviewDeadline.getTime()) {
            throw new BM03WorkflowError('Đã quá hạn thẩm định dừng đề tài.', 'STOP_REVIEW_DEADLINE_EXPIRED', 409);
        }

        if (validateAcademicScope) {
            await validateAcademicScope(tx, {
                actorId: revId,
                registrationId: stopReview.registrationId,
                capabilityCode: 'BM03_STOP_REVIEW',
                now,
            });
        }

        const currentDeadline = new Date(stopReview.stopReviewDeadline);
        const newDeadline = new Date(currentDeadline.getTime() + 72 * 3600 * 1000);

        const updateRes = await tx.instituteStopReview.updateMany({
            where: {
                id: stopId,
                extensionCount: 0,
                status: 'STOP_REVIEW_PENDING',
                stopReviewDeadline: { gte: now },
            },
            data: {
                status: 'MORE_INFO_REQUIRED',
                extensionCount: 1,
                extendedAt: now,
                moreInfoRequestedById: revId,
                moreInfoRequestNote: note ? String(note).trim() : null,
                stopReviewDeadline: newDeadline,
            },
        });

        if (updateRes.count === 0) {
            throw new BM03WorkflowError('Không thể gia hạn yêu cầu bổ sung thông tin.', 'EXTENSION_FAILED_CONFLICT', 409);
        }

        notifyContext = {
            mentorId: stopReview.registration?.topic?.mentorId || null,
            studentName: stopReview.registration?.student?.fullName || '',
            topicTitle: stopReview.registration?.topic?.title || '',
            note: note ? String(note).trim() : '',
        };

        return await tx.instituteStopReview.findUnique({ where: { id: stopId } });
    };

    const result = options.tx ? await execute(options.tx) : await prisma.$transaction(execute);

    if (notifyContext?.mentorId) {
        const studentLabel = notifyContext.studentName ? `sinh viên ${notifyContext.studentName}` : 'sinh viên';
        await safeNotify({
            userId: notifyContext.mentorId,
            title: 'Viện yêu cầu bổ sung minh chứng đề nghị dừng đề tài',
            content: `Viện yêu cầu bổ sung thông tin/minh chứng cho đề nghị dừng đề tài trên Phiếu theo dõi tiến độ của ${studentLabel}${notifyContext.topicTitle ? ` ("${notifyContext.topicTitle}")` : ''}${notifyContext.note ? `. Ghi chú: ${notifyContext.note}` : ''}.`,
            type: 'APPROVAL',
            referenceUrl: '/lecturer/progress',
        }, 'requestMoreInfoForStopReview');
    }

    return result;
}

/**
 * Advisor responds to institute's MORE_INFO_REQUIRED request on a BM03 stop review.
 * Transitions status back to STOP_REVIEW_PENDING, records AuditLog & notifies institute reviewers.
 */
async function respondMoreInfoForStopReview(input, options = {}) {
    let notifyContext = null;

    const execute = async (tx) => {
        const { stopReviewId, advisorId, responseNote, ipAddress = null } = input || {};

        const stopId = Number(stopReviewId);
        const advId = Number(advisorId);
        const now = options.now ? new Date(options.now) : new Date();

        if (!Number.isInteger(stopId) || stopId <= 0) {
            throw new BM03WorkflowError('ID đề xuất dừng không hợp lệ.', 'INVALID_ID', 400);
        }

        const stopReview = await tx.instituteStopReview.findUnique({
            where: { id: stopId },
            include: {
                registration: {
                    include: {
                        student: true,
                        topic: { include: { mentor: true } },
                    },
                },
            },
        });

        if (!stopReview) {
            throw new BM03WorkflowError('Đề xuất dừng không tồn tại.', 'STOP_REVIEW_NOT_FOUND', 404);
        }

        if (stopReview.registration?.topic?.mentorId !== advId) {
            throw new BM03WorkflowError(
                'Chỉ giảng viên hướng dẫn của đề tài mới có quyền phản hồi yêu cầu bổ sung thông tin.',
                'FORBIDDEN',
                403,
            );
        }

        if (stopReview.status !== 'MORE_INFO_REQUIRED') {
            throw new BM03WorkflowError(
                'Đề xuất dừng hiện không ở trạng thái yêu cầu bổ sung thông tin.',
                'INVALID_STATUS',
                409,
            );
        }

        const trimmedNote = typeof responseNote === 'string' ? responseNote.trim() : '';
        if (trimmedNote.length < 10 || trimmedNote.length > 2000) {
            throw new BM03WorkflowError(
                'Nội dung phản hồi bổ sung phải từ 10 đến 2000 ký tự.',
                'INVALID_RESPONSE_NOTE',
                400,
            );
        }

        const updateRes = await tx.instituteStopReview.updateMany({
            where: {
                id: stopId,
                status: 'MORE_INFO_REQUIRED',
            },
            data: {
                status: 'STOP_REVIEW_PENDING',
                moreInfoResponseNote: trimmedNote,
                moreInfoRespondedAt: now,
            },
        });

        if (updateRes.count === 0) {
            throw new BM03WorkflowError(
                'Đề xuất dừng đã được cập nhật bởi phiên làm việc khác.',
                'INVALID_STATUS',
                409,
            );
        }

        if (tx.auditLog?.create) {
            await tx.auditLog.create({
                data: {
                    userId: advId,
                    action: 'BM03_STOP_REVIEW_MORE_INFO_RESPONDED',
                    entityType: 'InstituteStopReview',
                    entityId: String(stopId),
                    details: {
                        registrationId: stopReview.registrationId,
                        bm03RecordId: stopReview.bm03RecordId,
                        stage: stopReview.stage,
                        responseNote: trimmedNote,
                        respondedAt: now.toISOString(),
                    },
                    ipAddress: ipAddress || null,
                },
            });
        }

        notifyContext = {
            advisorId: advId,
            stopReviewId: stopId,
            moreInfoRequestedById: stopReview.moreInfoRequestedById || null,
            studentName: stopReview.registration?.student?.fullName || '',
            studentCode: stopReview.registration?.student?.code || '',
            topicTitle: stopReview.registration?.topic?.title || '',
            responseNote: trimmedNote,
        };

        return await tx.instituteStopReview.findUnique({ where: { id: stopId } });
    };

    const result = options.tx ? await execute(options.tx) : await prisma.$transaction(execute);

    if (notifyContext) {
        const reviewerIds = await findInstituteStopReviewerUserIds(options.prisma || prisma, notifyContext.advisorId);
        const recipientSet = new Set(reviewerIds || []);
        if (notifyContext.moreInfoRequestedById && notifyContext.moreInfoRequestedById !== notifyContext.advisorId) {
            recipientSet.add(notifyContext.moreInfoRequestedById);
        }
        const recipientIds = Array.from(recipientSet);
        if (recipientIds.length > 0) {
            const studentLabel = notifyContext.studentName
                ? `${notifyContext.studentName}${notifyContext.studentCode ? ` (${notifyContext.studentCode})` : ''}`
                : 'sinh viên';
            await safeNotifyMany(
                recipientIds.map((userId) => ({
                    userId,
                    title: 'GVHD đã phản hồi bổ sung đề nghị dừng đề tài',
                    content: `GVHD đã gửi phản hồi bổ sung thông tin cho đề nghị dừng đề tài của ${studentLabel}${notifyContext.topicTitle ? ` ("${notifyContext.topicTitle}")` : ''}.`,
                    type: 'APPROVAL',
                    referenceUrl: `/lecturer/institute?tab=review&kind=BM03_STOP_REVIEW&resourceId=${notifyContext.stopReviewId}`,
                })),
                'respondMoreInfoForStopReview',
            );
        }
    }

    return result;
}

/**
 * Institute decides on stop proposal.
 * APPROVE_STOP closes BM03 early & terminates registration (TERMINATED_FAILED_PROGRESS).
 * REJECT_STOP sets STOP_REJECTED and lets student continue (IN_PROGRESS_BM03).
 * Wrapped in prisma.$transaction with strict concurrency guard.
 */
async function decideStopReview(input, options = {}) {
    let notifyContext = null;

    const execute = async (tx) => {
        const { stopReviewId, reviewerId, decision, reason } = input || {};

        const stopId = Number(stopReviewId);
        const revId = Number(reviewerId);
        const now = options.now ? new Date(options.now) : new Date();

        if (!['APPROVE_STOP', 'REJECT_STOP'].includes(decision)) {
            throw new BM03WorkflowError('Quyết định thẩm định phải là APPROVE_STOP hoặc REJECT_STOP.', 'INVALID_DECISION', 400);
        }

        const stopReview = await tx.instituteStopReview.findUnique({
            where: { id: stopId },
            include: {
                registration: {
                    include: {
                        student: true,
                        topic: { include: { mentor: true } },
                    },
                },
            },
        });

        if (!stopReview) {
            throw new BM03WorkflowError('Đề xuất dừng không tồn tại.', 'STOP_REVIEW_NOT_FOUND', 404);
        }

        if (!['STOP_REVIEW_PENDING', 'MORE_INFO_REQUIRED'].includes(stopReview.status)) {
            throw new BM03WorkflowError('Đề xuất dừng đã có quyết định hoặc không ở trạng thái thẩm định.', 'INVALID_STOP_REVIEW_STATUS', 409);
        }

        if (validateAcademicScope) {
            await validateAcademicScope(tx, {
                actorId: revId,
                registrationId: stopReview.registrationId,
                capabilityCode: 'BM03_STOP_REVIEW',
                now,
            });
        }

        const updateRes = await tx.instituteStopReview.updateMany({
            where: {
                id: stopId,
                status: { in: ['STOP_REVIEW_PENDING', 'MORE_INFO_REQUIRED'] },
            },
            data: {
                status: decision === 'APPROVE_STOP' ? 'STOP_APPROVED' : 'STOP_REJECTED',
                decision,
                decisionSource: 'INSTITUTE_REVIEWER',
                reviewedById: revId,
                reviewedAt: now,
                reviewReason: reason ? String(reason).trim() : null,
            },
        });

        if (updateRes.count === 0) {
            throw new BM03WorkflowError('Đề xuất dừng đã được xử lý bởi phiên làm việc khác.', 'CONCURRENT_UPDATE_CONFLICT', 409);
        }

        if (decision === 'APPROVE_STOP') {
            await tx.bM03ProgressRecord.update({
                where: { id: stopReview.bm03RecordId },
                data: {
                    isClosedEarly: true,
                    finalConclusion: 'STOPPED',
                },
            });

            await tx.topicRegistration.update({
                where: { id: stopReview.registrationId },
                data: {
                    status: 'TERMINATED_FAILED_PROGRESS',
                },
            });
        } else {
            if (stopReview.stage === 'FINAL') {
                await tx.bM03ProgressRecord.update({
                    where: { id: stopReview.bm03RecordId },
                    data: {
                        finalStageEvaluationId: null,
                        finalConclusion: null,
                    },
                });
            }

            await tx.topicRegistration.update({
                where: { id: stopReview.registrationId },
                data: {
                    status: 'IN_PROGRESS_BM03',
                },
            });
        }

        notifyContext = {
            studentId: stopReview.registration?.studentId || null,
            mentorId: stopReview.registration?.topic?.mentorId || null,
            studentName: stopReview.registration?.student?.fullName || '',
            topicTitle: stopReview.registration?.topic?.title || '',
            decision,
            reason: reason ? String(reason).trim() : '',
        };

        return await tx.instituteStopReview.findUnique({ where: { id: stopId } });
    };

    const result = options.tx ? await execute(options.tx) : await prisma.$transaction(execute);

    if (notifyContext) {
        const isStopped = notifyContext.decision === 'APPROVE_STOP';
        const topicSuffix = notifyContext.topicTitle ? ` "${notifyContext.topicTitle}"` : '';
        const reasonSuffix = notifyContext.reason ? ` Lý do: ${notifyContext.reason}.` : '';
        const studentLabel = notifyContext.studentName ? `sinh viên ${notifyContext.studentName}` : 'sinh viên';

        if (notifyContext.studentId) {
            await safeNotify({
                userId: notifyContext.studentId,
                title: isStopped ? 'Thông báo dừng thực hiện đề tài' : 'Viện cho phép tiếp tục thực hiện đề tài',
                content: isStopped
                    ? `Viện đã phê duyệt đề nghị dừng thực hiện đề tài${topicSuffix} theo Phiếu theo dõi tiến độ.${reasonSuffix}`
                    : `Viện không phê duyệt đề nghị dừng đề tài${topicSuffix}. Bạn được phép tiếp tục thực hiện đề tài và cập nhật Phiếu theo dõi tiến độ.${reasonSuffix}`,
                type: 'APPROVAL',
                referenceUrl: '/student/submissions?work=BM03',
            }, `decideStopReview:${notifyContext.decision}:student`);
        }

        if (notifyContext.mentorId) {
            await safeNotify({
                userId: notifyContext.mentorId,
                title: isStopped
                    ? 'Viện đã phê duyệt dừng đề tài'
                    : 'Viện không phê duyệt dừng đề tài — Cho tiếp tục thực hiện',
                content: isStopped
                    ? `Viện đã phê duyệt đề nghị dừng đề tài${topicSuffix} của ${studentLabel} trên Phiếu theo dõi tiến độ.${reasonSuffix}`
                    : `Viện không phê duyệt đề nghị dừng đề tài${topicSuffix} của ${studentLabel}. Đề tài tiếp tục thực hiện theo Phiếu theo dõi tiến độ.${reasonSuffix}`,
                type: 'APPROVAL',
                referenceUrl: '/lecturer/progress',
            }, `decideStopReview:${notifyContext.decision}:mentor`);
        }
    }

    return result;
}

/**
 * Advisor signs whole BM03 form.
 * Requires final stage conclusion (CONTINUE_TO_BM04 or STOPPED).
 * Sets studentAckStatus = 'PENDING_STUDENT_ACKNOWLEDGEMENT', studentAckDeadlineAt = now + 48h.
 * Wrapped in prisma.$transaction for multi-table atomicity.
 */
async function advisorSignWholeBM03(input, options = {}) {
    let notifyStudentId = null;
    let notifyTopicTitle = null;

    const execute = async (tx) => {
        const { bm03RecordId, advisorId, signatureImageId, ipAddress, userAgent } = input || {};

        const id = Number(bm03RecordId);
        const advId = Number(advisorId);
        const now = options.now ? new Date(options.now) : new Date();

        const record = await tx.bM03ProgressRecord.findUnique({
            where: { id },
            include: {
                registration: {
                    include: {
                        topic: true,
                        semester: { include: { lockedPolicyVersion: true } },
                        periodPolicyVersion: true,
                    },
                },
                finalStageEvaluation: true,
            },
        });

        if (!record) {
            throw new BM03WorkflowError('Hồ sơ BM03 không tồn tại.', 'BM03_RECORD_NOT_FOUND', 404);
        }

        if (record.registration?.topic?.mentorId !== advId) {
            throw new BM03WorkflowError('Chỉ giảng viên hướng dẫn của đề tài mới có quyền ký toàn phiếu BM03.', 'NOT_ADVISOR_OF_REGISTRATION', 403);
        }

        if (!record.finalConclusion || !['CONTINUE_TO_BM04', 'STOPPED'].includes(record.finalConclusion)) {
            throw new BM03WorkflowError('Chỉ được ký toàn phiếu BM03 khi đã có kết luận cuối cùng (CONTINUE_TO_BM04 hoặc STOPPED).', 'FINAL_CONCLUSION_REQUIRED', 409);
        }

        if (!record.isClosedEarly) {
            if (!record.midtermStageEvaluationId) {
                throw new BM03WorkflowError(
                    'Phải hoàn tất đánh giá giữa kỳ (MIDTERM) trước khi ký toàn phiếu BM03.',
                    'BM03_MIDTERM_EVALUATION_REQUIRED',
                    409,
                );
            }
            if (!record.finalStageEvaluationId) {
                throw new BM03WorkflowError(
                    'Phải hoàn tất đánh giá cuối kỳ (FINAL) trước khi ký toàn phiếu BM03.',
                    'BM03_FINAL_EVALUATION_REQUIRED',
                    409,
                );
            }
            if (await hasPendingStopReview(tx, record.registration)) {
                throw new BM03WorkflowError(
                    'Đang có đề nghị dừng đề tài chờ Viện thẩm định, chưa thể ký toàn phiếu BM03.',
                    'BM03_STOP_REVIEW_PENDING',
                    409,
                );
            }
            assertBM03StageWindow({ registration: record.registration, stage: 'FINAL', now });
        }

        if (record.advisorSignedAt) {
            return record;
        }

        const payload = {
            bm03RecordId: record.id,
            registrationId: record.registrationId,
            effectiveTitleSnapshot: record.effectiveTitleSnapshot,
            finalConclusion: record.finalConclusion,
            isClosedEarly: record.isClosedEarly,
        };
        const payloadHash = computeCanonicalPayloadHash(payload);

        const sigEvent = await recordSignatureEvent({
            registrationId: record.registrationId,
            entityType: 'BM03_RECORD',
            entityId: record.id,
            versionNumber: 1,
            signerId: advId,
            signerRole: 'ADVISOR',
            action: 'SIGN',
            expectedPayloadHash: payloadHash,
            signatureImageId,
            ipAddress,
            userAgent,
        }, { ...options, tx });

        const deadline48h = new Date(now.getTime() + 48 * 3600 * 1000);

        const updated = await tx.bM03ProgressRecord.update({
            where: { id: record.id },
            data: {
                advisorSignedById: advId,
                advisorSignedAt: now,
                advisorPayloadHash: payloadHash,
                advisorSignatureEventId: sigEvent.id,
                studentAckStatus: 'PENDING_STUDENT_ACKNOWLEDGEMENT',
                studentAckDeadlineAt: deadline48h,
            },
        });

        notifyStudentId = record.registration?.studentId || null;
        notifyTopicTitle = record.effectiveTitleSnapshot || record.registration?.topic?.title || '';

        return updated;
    };

    const result = options.tx ? await execute(options.tx) : await prisma.$transaction(execute);

    if (notifyStudentId) {
        await safeNotify({
            userId: notifyStudentId,
            title: 'Yêu cầu ký xác nhận Phiếu theo dõi tiến độ',
            content: `GVHD đã chốt và ký Phiếu theo dõi tiến độ${notifyTopicTitle ? ` cho đề tài "${notifyTopicTitle}"` : ''}. Vui lòng kiểm tra và ký xác nhận trong vòng 48 giờ.`,
            type: 'TASK_REMINDER',
            referenceUrl: '/student/submissions?work=BM03_ACK',
        }, 'advisorSignWholeBM03');
    }

    return result;
}

/**
 * Student acknowledges or declines to acknowledge BM03 form within 48h.
 * Records signature event, generates immutable PDF, transitions registration to BM03_PASSED,
 * and opens Task(BM04).
 * Filters out superseded meeting entries so only active versions appear in the PDF.
 * Wrapped in prisma.$transaction for multi-table atomicity.
 */
async function studentAcknowledgeBM03(input, options = {}) {
    let notifyMentorId = null;
    let notifyRegistrationId = null;
    let notifyStudentName = '';
    let notifyAction = null;
    let notifyComment = null;

    const execute = async (tx) => {
        const { bm03RecordId, studentId, action, comment, ipAddress, userAgent } = input || {};

        const id = Number(bm03RecordId);
        const stuId = Number(studentId);
        const now = options.now ? new Date(options.now) : new Date();

        const validActions = ['ACKNOWLEDGED', 'ACKNOWLEDGED_WITH_COMMENT', 'DECLINED_TO_ACKNOWLEDGE'];
        if (!action || !validActions.includes(action)) {
            throw new BM03WorkflowError(`Hành động xác nhận không hợp lệ. Phải là một trong: ${validActions.join(', ')}`, 'INVALID_ACTION', 400);
        }

        if (action === 'DECLINED_TO_ACKNOWLEDGE' && (!comment || !String(comment).trim())) {
            throw new BM03WorkflowError('Bắt buộc nhập lý do khi từ chối xác nhận BM03.', 'MISSING_DECLINE_REASON', 400);
        }

        const record = await tx.bM03ProgressRecord.findUnique({
            where: { id },
            include: {
                registration: {
                    include: {
                        topic: { include: { mentor: true } },
                        student: true,
                    },
                },
                advisorSignedBy: true,
                meetings: {
                    orderBy: [{ meetingDate: 'asc' }, { id: 'asc' }],
                    include: {
                        advisorSignedBy: true,
                        supersededBy: { select: { id: true, versionNumber: true } },
                    },
                },
                stageEvaluations: {
                    orderBy: { evaluatedAt: 'asc' },
                    include: { evaluatedBy: true },
                },
            },
        });

        if (!record) {
            throw new BM03WorkflowError('Hồ sơ BM03 không tồn tại.', 'BM03_RECORD_NOT_FOUND', 404);
        }

        if (record.registration?.studentId !== stuId) {
            throw new BM03WorkflowError('Sinh viên không phải chủ sở hữu hồ sơ này.', 'STUDENT_NOT_REGISTRATION_OWNER', 403);
        }

        if (record.studentAckStatus !== 'PENDING_STUDENT_ACKNOWLEDGEMENT') {
            throw new BM03WorkflowError('Hồ sơ BM03 không ở trạng thái chờ sinh viên xác nhận.', 'INVALID_ACK_STATUS', 409);
        }

        if (record.studentAckDeadlineAt && now.getTime() > record.studentAckDeadlineAt.getTime()) {
            throw new BM03WorkflowError('Thời hạn 48 giờ để sinh viên xác nhận BM03 đã hết hạn.', 'ACKNOWLEDGEMENT_DEADLINE_EXPIRED', 409);
        }

        let sigAction = 'ACKNOWLEDGE';
        if (action === 'DECLINED_TO_ACKNOWLEDGE') {
            sigAction = 'DECLINE_ACKNOWLEDGE';
        } else if (action === 'ACKNOWLEDGED_WITH_COMMENT') {
            sigAction = 'ACKNOWLEDGE_WITH_COMMENT';
        }

        const sigEvent = await recordSignatureEvent({
            registrationId: record.registrationId,
            entityType: 'BM03_RECORD',
            entityId: record.id,
            versionNumber: 1,
            signerId: stuId,
            signerRole: 'STUDENT',
            action: sigAction,
            expectedPayloadHash: record.advisorPayloadHash,
            rejectionOrReturnReason: action === 'DECLINED_TO_ACKNOWLEDGE' ? String(comment).trim() : null,
            ipAddress,
            userAgent,
        }, { ...options, tx });

        // Filter out superseded meetings so only active/latest versions appear in PDF
        const activeMeetings = (record.meetings || []).filter((m) => !m.supersededBy);

        const sections = [
            {
                heading: '1. THÔNG TIN CHUNG',
                lines: [
                    `Tên đề tài: ${record.effectiveTitleSnapshot}`,
                    `Sinh viên: ${record.registration?.student?.fullName || ''} (${record.registration?.student?.code || ''})`,
                    `GVHD: ${record.registration?.topic?.mentor?.fullName || ''}`,
                ],
            },
            {
                heading: '2. NHẬT KÝ CÁC BUỔI HƯỚNG DẪN',
                lines: activeMeetings.map((m, idx) =>
                    `Buổi ${idx + 1} (${new Date(m.meetingDate).toISOString().split('T')[0]} - ${m.meetingMode}): ${m.discussionContent} | Đánh giá: ${m.progressRating}`
                ),
            },
            {
                heading: '3. ĐÁNH GIÁ GIAI ĐOẠN',
                lines: (record.stageEvaluations || []).map((ev) =>
                    `Giai đoạn ${ev.stage}: ${ev.decision} - ${ev.comments}`
                ),
            },
            {
                heading: '4. KẾT LUẬN CUỐI CÙNG & XÁC NHẬN CỦA SINH VIÊN',
                lines: [
                    `Kết luận cuối cùng: ${record.finalConclusion || ''}`,
                    `Trạng thái xác nhận của sinh viên: ${action}`,
                    comment ? `Ý kiến / lý do của sinh viên: ${comment}` : 'Sinh viên không có ý kiến bổ sung.',
                ],
            },
        ];

        const signatures = [
            {
                roleLabel: 'Giảng viên hướng dẫn',
                signerName: record.advisorSignedBy?.fullName || record.registration?.topic?.mentor?.fullName || 'GVHD',
                signedAt: record.advisorSignedAt,
                payloadHash: record.advisorPayloadHash,
            },
            {
                roleLabel: 'Sinh viên thực hiện',
                signerName: record.registration?.student?.fullName || 'Sinh viên',
                signedAt: now,
                payloadHash: record.advisorPayloadHash,
                systemNote: action === 'DECLINED_TO_ACKNOWLEDGE' ? `Từ chối xác nhận: ${comment}` : undefined,
            },
        ];

        const pdfResult = await generateImmutableAcademicPdf({
            docType: 'BM03',
            registrationId: record.registrationId,
            entityId: record.id,
            versionNumber: 1,
            title: 'PHIẾU THEO DÕI QUÁ TRÌNH THỰC HIỆN ĐỒ ÁN (BM03)',
            actor: { id: stuId },
            sections,
            signatures,
        }, { ...options, tx });

        if (!pdfResult?.fileUrl) {
            throw new BM03WorkflowError(
                'Không thể tạo tệp PDF xác nhận BM03 học vụ.',
                'PDF_GENERATION_FAILED',
                500
            );
        }

        const updated = await tx.bM03ProgressRecord.update({
            where: { id: record.id },
            data: {
                studentAckStatus: action,
                studentAckAt: now,
                studentComment: comment ? String(comment).trim() : null,
                studentSignatureEventId: sigEvent.id,
                finalPdfFileUrl: pdfResult?.fileUrl || null,
                finalPdfAssetId: pdfResult?.assetId || null,
            },
        });

        if (record.finalConclusion === 'CONTINUE_TO_BM04') {
            await tx.topicRegistration.update({
                where: { id: record.registrationId },
                data: { status: 'BM03_PASSED' },
            });

            const existingTask = await tx.task.findFirst({
                where: {
                    registrationId: record.registrationId,
                    taskType: 'BM04',
                },
            });

            if (existingTask) {
                await tx.task.update({
                    where: { id: existingTask.id },
                    data: { status: 'OPEN' },
                });
            } else {
                await tx.task.create({
                    data: {
                        registrationId: record.registrationId,
                        title: 'Phiếu nhận xét của GVHD',
                        content: 'Đánh giá kết quả thực hiện đồ án tốt nghiệp của sinh viên',
                        taskType: 'BM04',
                        status: 'OPEN',
                    },
                });
            }
        }

        notifyMentorId = record.registration?.topic?.mentorId || record.advisorSignedById || null;
        notifyRegistrationId = record.registrationId;
        notifyStudentName = record.registration?.student?.fullName || '';
        notifyAction = action;
        notifyComment = comment ? String(comment).trim() : null;

        return updated;
    };

    const result = options.tx ? await execute(options.tx) : await prisma.$transaction(execute);

    if (notifyMentorId) {
        const isDeclined = notifyAction === 'DECLINED_TO_ACKNOWLEDGE';
        const studentLabel = notifyStudentName ? `Sinh viên ${notifyStudentName}` : 'Sinh viên';
        await safeNotify({
            userId: notifyMentorId,
            title: isDeclined ? 'Sinh viên từ chối ký xác nhận Phiếu theo dõi tiến độ' : 'Sinh viên đã ký xác nhận Phiếu theo dõi tiến độ',
            content: isDeclined
                ? `${studentLabel} đã từ chối ký xác nhận Phiếu theo dõi tiến độ. Lý do: ${notifyComment || 'Không nêu rõ'}.`
                : `${studentLabel} đã ký xác nhận Phiếu theo dõi tiến độ${notifyComment ? ` (Ý kiến: ${notifyComment})` : ''}.`,
            type: 'APPROVAL',
            referenceUrl: notifyRegistrationId ? `/lecturer/students/${notifyRegistrationId}` : '/lecturer/approvals',
        }, `studentAcknowledgeBM03:${notifyAction}`);
    }

    return result;
}

const SAFE_USER_SELECT = {
    id: true,
    fullName: true,
    code: true,
    email: true,
    department: true,
    role: true,
};

/**
 * List institute stop reviews.
 */
async function listStopReviews(query = {}) {
    const where = {};
    if (query.status && query.status !== 'ALL') {
        where.status = query.status;
    }
    return prisma.instituteStopReview.findMany({
        where,
        include: {
            registration: {
                include: {
                    student: { select: SAFE_USER_SELECT },
                    topic: {
                        include: {
                            mentor: { select: SAFE_USER_SELECT },
                        },
                    },
                },
            },
            stageEvaluation: true,
            moreInfoRequestedBy: { select: SAFE_USER_SELECT },
            reviewedBy: { select: SAFE_USER_SELECT },
        },
        orderBy: { stopProposalSubmittedAt: 'desc' },
    });
}

module.exports = {
    BM03WorkflowError,
    assertBM03StageWindow,
    getBM03Record,
    getOrCreateBM03Record,
    createBM03Meeting,
    signBM03Meeting,
    submitStageEvaluation,
    requestMoreInfoForStopReview,
    respondMoreInfoForStopReview,
    decideStopReview,
    advisorSignWholeBM03,
    studentAcknowledgeBM03,
    listStopReviews,
};
