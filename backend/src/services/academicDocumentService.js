const crypto = require('crypto');
const prisma = require('../config/database');
const { transitionRegistration, WorkflowTransitionError } = require('./registrationTransitionService');
const { storedAssetService, StoredAssetServiceError } = require('./storedAssetService');
const { safeNotify } = require('./notificationService');
const { auditLog } = require('./auditLogService');
const {
    computeBM02PayloadHash,
    recordStudentBM02Signature,
    verifyBM02SignatureChain,
} = require('./bm02SignatureService');
const { canonicalize } = require('./electronicSignatureService');
const { isSafeAttachmentUrl } = require('../utils/urlValidator');
const { ALLOWED_SIGNER_TITLES } = require('./administrativeDecisionService');

const MAX_DECISION_FIELD_LENGTH = 150;

const validateDecisionMetadata = ({ decisionNumber, signerName, signerTitle } = {}) => {
    if (decisionNumber !== undefined && decisionNumber !== null) {
        const trimmedNumber = String(decisionNumber).trim();
        if (trimmedNumber.length > MAX_DECISION_FIELD_LENGTH) {
            throw new WorkflowTransitionError(
                'INVALID_DECISION_NUMBER',
                400,
                `Số quyết định không được vượt quá ${MAX_DECISION_FIELD_LENGTH} ký tự.`,
            );
        }
    }
    if (signerName !== undefined && signerName !== null) {
        const trimmedSignerName = String(signerName).trim();
        if (trimmedSignerName.length > MAX_DECISION_FIELD_LENGTH) {
            throw new WorkflowTransitionError(
                'INVALID_SIGNER_NAME',
                400,
                `Họ tên người ký không được vượt quá ${MAX_DECISION_FIELD_LENGTH} ký tự.`,
            );
        }
    }
    if (signerTitle !== undefined && signerTitle !== null) {
        const trimmedSignerTitle = String(signerTitle).trim();
        if (trimmedSignerTitle) {
            if (trimmedSignerTitle.length > MAX_DECISION_FIELD_LENGTH) {
                throw new WorkflowTransitionError(
                    'INVALID_SIGNER_TITLE',
                    400,
                    `Chức danh người ký không được vượt quá ${MAX_DECISION_FIELD_LENGTH} ký tự.`,
                );
            }
            if (!ALLOWED_SIGNER_TITLES.includes(trimmedSignerTitle)) {
                throw new WorkflowTransitionError(
                    'INVALID_SIGNER_TITLE',
                    400,
                    `Chức danh người ký không hợp lệ. Chỉ chấp nhận: ${ALLOWED_SIGNER_TITLES.join(', ')}.`,
                );
            }
        }
    }
};

const resolveDecisionAttachment = async ({ assetId, fileUrl, actorId, tx }) => {
    if (assetId !== undefined) {
        const resolvedAssetId = assetId ? String(assetId).trim() : null;
        if (resolvedAssetId) {
            await storedAssetService.assertAssetAccess({
                assetId: resolvedAssetId,
                actorId: actorId || null,
                expectedDocumentTypes: ['ASSIGNMENT_DECISION'],
                allowedStatuses: ['ACTIVE'],
                prismaClientOverride: tx,
            });
            return {
                hasAssetUpdate: true,
                assetId: resolvedAssetId,
                hasFileUrlUpdate: true,
                fileUrl: `/api/assets/${resolvedAssetId}/download`,
            };
        }
        const normalizedUrl = fileUrl ? String(fileUrl).trim() : null;
        if (normalizedUrl && !isSafeAttachmentUrl(normalizedUrl)) {
            throw new WorkflowTransitionError('INVALID_ATTACHMENT_URL', 400, 'Đường dẫn tệp đính kèm không hợp lệ hoặc không được phép.');
        }
        return {
            hasAssetUpdate: true,
            assetId: null,
            hasFileUrlUpdate: fileUrl !== undefined,
            fileUrl: normalizedUrl,
        };
    }

    if (fileUrl !== undefined) {
        const normalizedUrl = fileUrl ? String(fileUrl).trim() : null;
        if (normalizedUrl && !isSafeAttachmentUrl(normalizedUrl)) {
            throw new WorkflowTransitionError('INVALID_ATTACHMENT_URL', 400, 'Đường dẫn tệp đính kèm không hợp lệ hoặc không được phép.');
        }
        return {
            hasAssetUpdate: false,
            assetId: undefined,
            hasFileUrlUpdate: true,
            fileUrl: normalizedUrl,
        };
    }

    return {
        hasAssetUpdate: false,
        assetId: undefined,
        hasFileUrlUpdate: false,
        fileUrl: undefined,
    };
};

function commandKey(prefix, key) {
    if (!key || key.length < 8) throw new WorkflowTransitionError('IDEMPOTENCY_KEY_REQUIRED', 400);
    return `${prefix}:${key}`;
}

function fingerprint(value) {
    return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

async function submitBM02({ registrationId, studentId, bm02ProposedTitle, titleChangeReason, content, fileUrl, fileName, assetId, idempotencyKey, ipAddress = null, userAgent = null }, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const receiptScope = 'submit-bm02-command';
    const receiptKey = commandKey('bm02', idempotencyKey);
    const payloadToHash = {
        registrationId,
        studentId,
        content: content || null,
        fileUrl: fileUrl || null,
        fileName: fileName || null,
        assetId: assetId || null,
    };
    if (bm02ProposedTitle !== undefined) payloadToHash.bm02ProposedTitle = bm02ProposedTitle || null;
    if (titleChangeReason !== undefined) payloadToHash.titleChangeReason = titleChangeReason || null;
    const hash = fingerprint(payloadToHash);
    try {
        const result = await db.$transaction(async (tx) => {
        const existingReceipt = await tx.idempotencyRecord.findUnique({
            where: { scope_key: { scope: receiptScope, key: receiptKey } },
        });
        if (existingReceipt) {
            if (existingReceipt.commandHash !== hash) throw new WorkflowTransitionError('IDEMPOTENCY_KEY_REUSED', 409);
            return { ...existingReceipt.response, idempotent: true };
        }
        const registration = await tx.topicRegistration.findUnique({
            where: { id: registrationId },
            select: {
                id: true,
                studentId: true,
                status: true,
                stateVersion: true,
                periodPolicyVersionId: true,
                currentBM02SubmissionId: true,
                bm01ApprovedTitleSnapshot: true,
                topic: {
                    select: {
                        id: true,
                        title: true,
                        mentorId: true,
                        mentor: { select: { id: true, fullName: true, email: true } },
                    },
                },
                student: {
                    select: {
                        id: true,
                        fullName: true,
                        code: true,
                        email: true,
                        studentProfile: {
                            select: {
                                className: true,
                                gender: true,
                                dateOfBirth: true,
                                major: true,
                            },
                        },
                    },
                },
            },
        });
        if (!registration) throw new WorkflowTransitionError('REGISTRATION_NOT_FOUND', 404);
        if (registration.studentId !== studentId) throw new WorkflowTransitionError('FORBIDDEN', 403);
        if (!registration.periodPolicyVersionId) throw new WorkflowTransitionError('WORKFLOW_POLICY_REQUIRED', 409);
        if (!['BM01_PASSED', 'BM02_NEEDS_REVISION'].includes(registration.status)) {
            throw new WorkflowTransitionError('INVALID_TRANSITION', 409);
        }

        const bm01ApprovedTitle = registration.bm01ApprovedTitleSnapshot || registration.topic?.title || null;
        const proposedTitle = (bm02ProposedTitle && String(bm02ProposedTitle).trim()) ? String(bm02ProposedTitle).trim() : bm01ApprovedTitle;
        const normalizedReason = titleChangeReason ? String(titleChangeReason).trim() : null;

        const isRevision = registration.status === 'BM02_NEEDS_REVISION';
        const prior = isRevision
            ? await tx.bM02Submission.findUnique({ where: { id: registration.currentBM02SubmissionId } })
            : await tx.bM02Submission.findFirst({
                where: { registrationId },
                orderBy: { versionNo: 'desc' },
                select: { id: true, registrationId: true, versionNo: true, attemptNo: true, outcome: true, revisionDeadlineAt: true },
            });
        if (isRevision && (!prior || prior.registrationId !== registrationId || prior.outcome !== 'REVISION_REQUIRED')) {
            throw new WorkflowTransitionError('BM02_REVISION_NOT_AVAILABLE', 409);
        }
        if (isRevision && prior.attemptNo >= 2) throw new WorkflowTransitionError('BM02_REVISION_QUOTA_EXHAUSTED', 409);
        if (isRevision && (!prior.revisionDeadlineAt || prior.revisionDeadlineAt < now)) {
            const terminal = await tx.bM02Submission.update({
                where: { id: prior.id },
                data: { outcome: 'REJECTED_TERMINAL', reviewedAt: now, notifiedAt: now },
            });
            await transitionRegistration({
                registrationId,
                expectedStatus: registration.status,
                expectedStateVersion: registration.stateVersion,
                targetStatus: 'TERMINATED_BM02',
                actorId: studentId,
                reason: 'BM02 revision deadline expired',
                reference: { command: 'EXPIRE_BM02_REVISION', submissionId: prior.id, deadlineAt: prior.revisionDeadlineAt },
                idempotencyKey: commandKey('expire-bm02', idempotencyKey),
            }, { tx });
            const response = { expired: true, submission: terminal, targetStatus: 'TERMINATED_BM02' };
            await tx.idempotencyRecord.create({
                data: { scope: receiptScope, key: receiptKey, commandHash: hash, registrationId, response: JSON.parse(JSON.stringify(response)) },
            });
            return response;
        }

        const studentSnapshot = registration.student ? {
            id: registration.student.id,
            fullName: registration.student.fullName,
            studentCode: registration.student.studentCode || registration.student.code,
            email: registration.student.email,
            className: registration.student.className || registration.student.studentProfile?.className,
        } : null;

        const mentorSnapshot = registration.topic?.mentor ? {
            id: registration.topic.mentor.id,
            fullName: registration.topic.mentor.fullName,
            email: registration.topic.mentor.email,
        } : null;

        if (assetId) {
            try {
                await storedAssetService.assertAssetAccess({
                    assetId,
                    actorId: studentId,
                    expectedDocumentTypes: ['BM02'],
                });
            } catch (err) {
                if (err instanceof StoredAssetServiceError) {
                    throw new WorkflowTransitionError(err.code || 'INVALID_ASSET', err.statusCode || 400);
                }
                throw err;
            }
        }

        const nextVersionNo = (prior?.versionNo || 0) + 1;
        const serializedContent = typeof content === 'string'
            ? content
            : (content && typeof content === 'object' ? JSON.stringify(content) : null);
        const payloadHash = computeBM02PayloadHash({
            registrationId,
            versionNo: nextVersionNo,
            bm01ApprovedTitle: bm01ApprovedTitle || '',
            bm02ProposedTitle: proposedTitle || '',
            titleChangeReason: normalizedReason || '',
            content: serializedContent || '',
        });

        const createdSubmission = await tx.bM02Submission.create({
            data: {
                registrationId,
                versionNo: nextVersionNo,
                attemptNo: isRevision ? 2 : 1,
                supersedesId: isRevision ? prior.id : null,
                content: serializedContent,
                fileUrl: fileUrl || null,
                fileName: fileName || null,
                assetId: assetId || null,
                bm01ApprovedTitle: bm01ApprovedTitle || null,
                bm02ProposedTitle: proposedTitle || null,
                titleChangeReason: normalizedReason,
                payloadHash,
                studentSnapshot: studentSnapshot || undefined,
                mentorSnapshot: mentorSnapshot || undefined,
                submittedById: studentId,
                policyVersionId: registration.periodPolicyVersionId,
            },
        });

        const { sigEvent } = await recordStudentBM02Signature(tx, {
            submission: {
                ...createdSubmission,
                registrationId,
                versionNo: nextVersionNo,
                bm01ApprovedTitle: bm01ApprovedTitle || null,
                bm02ProposedTitle: proposedTitle || null,
                titleChangeReason: normalizedReason,
                content: serializedContent,
                payloadHash,
            },
            studentId,
            ipAddress,
            userAgent,
        });

        const updatedSubmission = await tx.bM02Submission.update({
            where: { id: createdSubmission.id },
            data: { studentSignatureEventId: sigEvent.id },
        });

        const submission = {
            ...createdSubmission,
            ...updatedSubmission,
            payloadHash,
            studentSignatureEventId: sigEvent.id,
        };

        // Sync Task(taskType='BM02') to SUBMITTED
        if (tx.task) {
            const bm02Task = await tx.task.findFirst({
                where: { registrationId, taskType: 'BM02' },
            });
            if (bm02Task) {
                await tx.task.update({
                    where: { id: bm02Task.id },
                    data: { status: 'SUBMITTED' },
                });
            } else {
                await tx.task.create({
                    data: {
                        registrationId,
                        title: 'Nộp Đơn đăng ký đề tài ĐATN',
                        taskType: 'BM02',
                        status: 'SUBMITTED',
                    },
                });
            }
        }

        if (prior) await tx.bM02Submission.update({ where: { id: prior.id }, data: { outcome: 'SUPERSEDED' } });
        const targetStatus = isRevision ? 'BM02_RESUBMITTED' : 'BM02_SUBMITTED';
        await transitionRegistration({
            registrationId, expectedStatus: registration.status, expectedStateVersion: registration.stateVersion,
            targetStatus, actorId: studentId, reason: 'BM02 submitted',
            reference: { command: 'SUBMIT_BM02', submissionId: submission.id },
            idempotencyKey: commandKey('submit-bm02', idempotencyKey),
            changes: { currentBM02SubmissionId: submission.id },
        }, { tx });
        const response = JSON.parse(JSON.stringify(submission));
        await tx.idempotencyRecord.create({
            data: { scope: receiptScope, key: receiptKey, commandHash: hash, registrationId, response },
        });
        return { ...submission, idempotent: false };
        });
        if (result.expired) {
            const error = new WorkflowTransitionError('BM02_REVISION_DEADLINE_EXPIRED', 409);
            error.result = result;
            throw error;
        }
        return result;
    } catch (error) {
        if (error?.code === 'P2002') {
            const receipt = await db.idempotencyRecord.findUnique({ where: { scope_key: { scope: receiptScope, key: receiptKey } } });
            if (receipt?.commandHash === hash) return { ...receipt.response, idempotent: true };
        }
        throw error;
    }
}

async function issueAssignmentDecision({ registrationId, issuedById, decisionNumber, issuedAt = new Date(), idempotencyKey }, options = {}) {
    const db = options.db || options.tx || prisma;
    const key = commandKey('issue-assignment-decision', idempotencyKey);

    const executeIssue = async (tx) => {
        const existing = await tx.assignmentDecision.findUnique({ where: { idempotencyKey: key } });
        if (existing) {
            if (existing.registrationId !== registrationId
                || existing.decisionNumber !== decisionNumber
                || existing.issuedById !== issuedById) {
                throw new WorkflowTransitionError('IDEMPOTENCY_KEY_REUSED', 409);
            }
            return { ...existing, idempotent: true };
        }
        const registration = await tx.topicRegistration.findUnique({
            where: { id: registrationId },
            select: { id: true, status: true, stateVersion: true, periodPolicyVersionId: true, currentBM02SubmissionId: true },
        });
        if (!registration?.periodPolicyVersionId || !registration.currentBM02SubmissionId) throw new WorkflowTransitionError('BM02_CURRENT_APPROVAL_REQUIRED', 409);
        const bm02 = await tx.bM02Submission.findUnique({ where: { id: registration.currentBM02SubmissionId } });
        if (!bm02 || bm02.outcome !== 'APPROVED' || (bm02.registrationId !== undefined && bm02.registrationId !== registration.id)) {
            throw new WorkflowTransitionError('BM02_CURRENT_APPROVAL_REQUIRED', 409);
        }
        if (registration.periodPolicyVersionId && bm02.policyVersionId && bm02.policyVersionId !== registration.periodPolicyVersionId) {
            throw new WorkflowTransitionError('BM02_POLICY_VERSION_MISMATCH', 409);
        }
        if (!['BM02_SUBMITTED', 'BM02_RESUBMITTED', 'BM02_APPROVED'].includes(registration.status)) throw new WorkflowTransitionError('INVALID_TRANSITION', 409);
        const decision = await tx.assignmentDecision.create({
            data: { registrationId, bm02SubmissionId: bm02.id, decisionNumber, issuedAt, effectiveAt: issuedAt, issuedById, policyVersionId: registration.periodPolicyVersionId, idempotencyKey: key },
        });
        await transitionRegistration({
            registrationId, expectedStatus: registration.status, expectedStateVersion: registration.stateVersion,
            targetStatus: 'DECISION_ISSUED', actorId: issuedById, reason: `Assignment decision ${decisionNumber}`,
            reference: { command: 'ISSUE_ASSIGNMENT_DECISION', decisionId: decision.id, bm02SubmissionId: bm02.id },
            idempotencyKey: commandKey('transition-decision', idempotencyKey),
            changes: { decisionNumber, decisionDate: issuedAt, decisionPublishedAt: issuedAt },
        }, { tx });
        return { ...decision, idempotent: false };
    };

    try {
        if (options.tx) {
            return await executeIssue(options.tx);
        }
        return await db.$transaction(async (tx) => executeIssue(tx));
    } catch (error) {
        if (error?.code === 'P2002') {
            const existing = await db.assignmentDecision.findUnique({ where: { idempotencyKey: key } });
            if (existing) return { ...existing, idempotent: true };
        }
        throw error;
    }
}

async function createDecisionAmendment({
    assignmentDecisionId,
    signedById,
    amendmentNumber,
    reason,
    changes,
    effectiveAt,
    idempotencyKey,
}, options = {}) {
    const db = options.db || prisma;
    const key = commandKey('decision-amendment', idempotencyKey);
    if (!amendmentNumber || !String(amendmentNumber).trim()
        || !reason || !String(reason).trim()
        || !changes || typeof changes !== 'object' || Array.isArray(changes)
        || Object.keys(changes).length === 0) {
        throw new WorkflowTransitionError('DECISION_AMENDMENT_INPUT_INVALID', 400);
    }

    const hasExplicitEffectiveAt = effectiveAt !== undefined && effectiveAt !== null && effectiveAt !== '';
    const resolvedEffectiveAt = hasExplicitEffectiveAt ? new Date(effectiveAt) : new Date();
    if (Number.isNaN(resolvedEffectiveAt.getTime())) {
        throw new WorkflowTransitionError('DECISION_AMENDMENT_INPUT_INVALID', 400);
    }

    const normalized = {
        assignmentDecisionId,
        signedById,
        amendmentNumber: String(amendmentNumber).trim(),
        reason: String(reason).trim(),
        changes,
        effectiveAt: resolvedEffectiveAt,
    };
    const matches = (existing) => existing.assignmentDecisionId === normalized.assignmentDecisionId
        && existing.signedById === normalized.signedById
        && existing.amendmentNumber === normalized.amendmentNumber
        && existing.reason === normalized.reason
        && JSON.stringify(canonicalize(existing.changes)) === JSON.stringify(canonicalize(normalized.changes))
        && (!hasExplicitEffectiveAt || new Date(existing.effectiveAt).getTime() === normalized.effectiveAt.getTime());

    try {
        return await db.$transaction(async (tx) => {
            const existing = await tx.decisionAmendment.findUnique({ where: { idempotencyKey: key } });
            if (existing) {
                if (!matches(existing)) throw new WorkflowTransitionError('IDEMPOTENCY_KEY_REUSED', 409);
                return { ...existing, idempotent: true };
            }
            const decision = await tx.assignmentDecision.findUnique({
                where: { id: assignmentDecisionId },
                select: { id: true },
            });
            if (!decision) throw new WorkflowTransitionError('ASSIGNMENT_DECISION_NOT_FOUND', 404);

            const amendment = await tx.decisionAmendment.create({
                data: { ...normalized, idempotencyKey: key },
            });
            return { ...amendment, idempotent: false };
        });
    } catch (error) {
        if (error?.code === 'P2002') {
            const existing = await db.decisionAmendment.findUnique({ where: { idempotencyKey: key } });
            if (existing && matches(existing)) return { ...existing, idempotent: true };
            throw new WorkflowTransitionError('DECISION_AMENDMENT_CONFLICT', 409);
        }
        throw error;
    }
}

/**
 * Creates a TopicAssignmentDecision (status: DRAFT) with snapshot items.
 */
async function createTopicDecision({
    semesterId,
    decisionNumber,
    decisionDate = new Date(),
    fileUrl,
    fileName,
    assetId,
    signerName,
    signerTitle,
    registrationIds,
    issuedById,
    idempotencyKey,
}, options = {}) {
    const db = options.db || options.tx || prisma;
    const key = commandKey('create-topic-decision', idempotencyKey);
    const semId = Number(semesterId);
    const uId = Number(issuedById);

    if (!semId || !decisionNumber || !Array.isArray(registrationIds) || registrationIds.length === 0) {
        throw new WorkflowTransitionError('INVALID_INPUT', 400);
    }

    validateDecisionMetadata({ decisionNumber, signerName, signerTitle });

    const executeCreate = async (tx) => {
        if (tx.idempotencyRecord) {
            const existingReceipt = await tx.idempotencyRecord.findUnique({
                where: { scope_key: { scope: 'topic-decision:create', key } },
            });
            if (existingReceipt) {
                return { ...existingReceipt.response, idempotent: true };
            }
        }

        const existingDec = await tx.topicAssignmentDecision.findUnique({
            where: { decisionNumber: String(decisionNumber).trim() },
        });
        if (existingDec) {
            if (existingDec.idempotencyKey === key) {
                return { ...existingDec, idempotent: true };
            }
            throw new WorkflowTransitionError('DECISION_NUMBER_ALREADY_EXISTS', 409);
        }

        const semester = await tx.semester.findUnique({
            where: { id: semId },
        });
        if (!semester) throw new WorkflowTransitionError('SEMESTER_NOT_FOUND', 404);

        let policyVersionId = semester.lockedPolicyVersionId;
        if (!policyVersionId && tx.periodWorkflowPolicyVersion) {
            const activePolicy = await tx.periodWorkflowPolicyVersion.findFirst({
                where: { semesterId: semId, isActive: true },
                orderBy: { version: 'desc' },
            });
            if (activePolicy) policyVersionId = activePolicy.id;
        }
        if (!policyVersionId) {
            throw new WorkflowTransitionError('WORKFLOW_POLICY_REQUIRED', 409);
        }

        // Validate all registrations
        const eligibleItems = [];
        for (const regId of registrationIds) {
            const reg = await tx.topicRegistration.findUnique({
                where: { id: Number(regId) },
                include: {
                    currentBM02Submission: true,
                    topic: { include: { mentor: true } },
                    student: true,
                },
            });
            if (!reg) throw new WorkflowTransitionError(`REGISTRATION_NOT_FOUND_${regId}`, 404);
            if (reg.semesterId !== semId) {
                throw new WorkflowTransitionError('SEMESTER_MISMATCH', 400);
            }
            if (!reg.currentBM02Submission || reg.currentBM02Submission.outcome !== 'APPROVED') {
                throw new WorkflowTransitionError('BM02_NOT_APPROVED', 409);
            }
            if (reg.currentBM02Submission.payloadHash || reg.currentBM02Submission.studentSignatureEventId) {
                const verification = await verifyBM02SignatureChain(tx, reg.currentBM02Submission, reg);
                if (!verification.allValid) {
                    throw new WorkflowTransitionError(
                        'BM02_SIGNATURES_INCOMPLETE',
                        409,
                        'Hồ sơ BM02 chưa đủ 3 xác nhận hợp lệ để ban hành quyết định.',
                    );
                }
            }

            const existingItem = await tx.topicAssignmentDecisionItem.findUnique({
                where: { registrationId: reg.id },
            });
            if (existingItem) {
                throw new WorkflowTransitionError('REGISTRATION_ALREADY_IN_DECISION', 409);
            }

            const approvedTitle = reg.currentBM02Submission.bm02ProposedTitle
                || reg.currentBM02Submission.bm01ApprovedTitle
                || reg.topic?.title
                || '';

            eligibleItems.push({
                registrationId: reg.id,
                bm02SubmissionId: reg.currentBM02Submission.id,
                approvedTitleSnapshot: approvedTitle,
                studentCodeSnapshot: reg.student?.studentCode || reg.student?.code || '',
                studentNameSnapshot: reg.student?.fullName || '',
                mentorNameSnapshot: reg.topic?.mentor?.fullName || '',
            });
        }

        const attachment = await resolveDecisionAttachment({
            assetId,
            fileUrl,
            actorId: uId || null,
            tx,
        });
        const resolvedAssetId = attachment.assetId || null;
        const resolvedFileUrl = attachment.fileUrl || null;

        const decision = await tx.topicAssignmentDecision.create({
            data: {
                semesterId: semId,
                decisionNumber: String(decisionNumber).trim(),
                decisionDate: new Date(decisionDate),
                fileUrl: resolvedFileUrl,
                fileName: fileName || null,
                ...(resolvedAssetId ? { assetId: resolvedAssetId } : {}),
                signerName: signerName !== undefined && signerName !== null ? (String(signerName).trim() || null) : null,
                signerTitle: signerTitle !== undefined && signerTitle !== null
                    ? (String(signerTitle).trim() || 'HIỆU TRƯỞNG')
                    : 'HIỆU TRƯỞNG',
                issuedById: uId,
                policyVersionId,
                status: 'DRAFT',
                idempotencyKey: key,
            },
        });

        const items = [];
        for (const itemData of eligibleItems) {
            const item = await tx.topicAssignmentDecisionItem.create({
                data: {
                    decisionId: decision.id,
                    ...itemData,
                },
            });
            items.push(item);
        }

        const response = {
            ...decision,
            items,
            itemCount: items.length,
            idempotent: false,
        };

        if (tx.idempotencyRecord) {
            await tx.idempotencyRecord.create({
                data: {
                    scope: 'topic-decision:create',
                    key,
                    commandHash: fingerprint({ semesterId: semId, decisionNumber, registrationIds }),
                    response: JSON.parse(JSON.stringify(response)),
                },
            });
        }

        return response;
    };

    if (options.tx) return await executeCreate(options.tx);
    return await db.$transaction(async (tx) => executeCreate(tx));
}

/**
 * Lists TopicAssignmentDecisions with role/scope-based filtering.
 */
async function listTopicDecisions({
    semesterId,
    status,
    actorUserId,
    isSuperScope = false,
} = {}, options = {}) {
    const db = options.db || prisma;
    const where = {};

    if (semesterId !== undefined && semesterId !== null && semesterId !== '') {
        const semId = Number(semesterId);
        if (Number.isInteger(semId) && semId > 0) {
            where.semesterId = semId;
        }
    }

    if (isSuperScope) {
        if (status && String(status).trim()) {
            where.status = String(status).trim().toUpperCase();
        }
    } else {
        const uId = Number(actorUserId);
        where.status = 'PUBLISHED';
        where.items = {
            some: {
                registration: {
                    OR: [
                        { studentId: uId },
                        { topic: { mentorId: uId } },
                    ],
                },
            },
        };
    }

    const decisions = await db.topicAssignmentDecision.findMany({
        where,
        include: {
            semester: {
                select: {
                    id: true,
                    name: true,
                    code: true,
                    startDate: true,
                    endDate: true,
                },
            },
            issuedBy: {
                select: {
                    id: true,
                    fullName: true,
                    email: true,
                    code: true,
                    academicTitle: true,
                },
            },
            _count: {
                select: {
                    items: true,
                    appendices: true,
                },
            },
        },
        orderBy: { createdAt: 'desc' },
    });

    return (decisions || []).map((decision) => ({
        ...decision,
        itemCount: decision._count?.items ?? 0,
        appendixCount: decision._count?.appendices ?? 0,
        titleAdjustmentDeadline: decision.decisionPublishedAt
            ? new Date(new Date(decision.decisionPublishedAt).getTime() + 168 * 3600 * 1000)
            : null,
    }));
}

/**
 * Retrieves detailed TopicAssignmentDecision by ID with scope authorization.
 */
async function getTopicDecisionById({
    decisionId,
    actorUserId,
    isSuperScope = false,
}, options = {}) {
    const db = options.db || prisma;
    const dId = Number(decisionId);
    if (!Number.isInteger(dId) || dId <= 0) {
        throw new WorkflowTransitionError('INVALID_DECISION_ID', 400, 'ID quyết định không hợp lệ.');
    }

    const decision = await db.topicAssignmentDecision.findUnique({
        where: { id: dId },
        include: {
            semester: {
                select: {
                    id: true,
                    name: true,
                    code: true,
                    startDate: true,
                    endDate: true,
                },
            },
            issuedBy: {
                select: {
                    id: true,
                    fullName: true,
                    email: true,
                    code: true,
                    academicTitle: true,
                },
            },
            items: {
                include: {
                    registration: {
                        select: {
                            id: true,
                            studentId: true,
                            status: true,
                            adjustedTitle: true,
                            student: {
                                select: {
                                    id: true,
                                    fullName: true,
                                    code: true,
                                    email: true,
                                    department: true,
                                    studentProfile: {
                                        select: {
                                            className: true,
                                            major: true,
                                        },
                                    },
                                },
                            },
                            topic: {
                                select: {
                                    id: true,
                                    title: true,
                                    mentorId: true,
                                    mentor: {
                                        select: {
                                            id: true,
                                            fullName: true,
                                            code: true,
                                            email: true,
                                            academicTitle: true,
                                            department: true,
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
                orderBy: { studentCodeSnapshot: 'asc' },
            },
            appendices: {
                orderBy: { signedDate: 'asc' },
                include: {
                    issuedBy: {
                        select: {
                            id: true,
                            fullName: true,
                            email: true,
                        },
                    },
                    items: true,
                },
            },
        },
    });

    if (!decision) {
        throw new WorkflowTransitionError('TOPIC_ASSIGNMENT_DECISION_NOT_FOUND', 404, 'Không tìm thấy Quyết định giao đề tài.');
    }

    if (!isSuperScope) {
        const uId = Number(actorUserId);
        const hasMembership = (decision.items || []).some((item) => (
            Number(item.registration?.studentId) === uId
            || Number(item.registration?.topic?.mentorId) === uId
        ));
        if (decision.status !== 'PUBLISHED' || !hasMembership) {
            throw new WorkflowTransitionError('FORBIDDEN', 403, 'Bạn không có quyền truy cập Quyết định giao đề tài này.');
        }
    }

    const enrichedItems = (decision.items || []).map((item) => ({
        ...item,
        department:
            item.registration?.topic?.mentor?.department
            || item.registration?.student?.studentProfile?.major
            || item.registration?.student?.department
            || null,
    }));

    return {
        ...decision,
        items: enrichedItems,
        itemCount: enrichedItems.length,
        appendixCount: (decision.appendices || []).length,
        titleAdjustmentDeadline: decision.decisionPublishedAt
            ? new Date(new Date(decision.decisionPublishedAt).getTime() + 168 * 3600 * 1000)
            : null,
    };
}

/**
 * Updates a DRAFT TopicAssignmentDecision (metadata and/or registration items).
 */
async function updateDraftTopicDecision({
    decisionId,
    decisionNumber,
    decisionDate,
    fileUrl,
    fileName,
    assetId,
    signerName,
    signerTitle,
    registrationIds,
    actorUserId,
}, options = {}) {
    const db = options.db || options.tx || prisma;
    const dId = Number(decisionId);
    if (!Number.isInteger(dId) || dId <= 0) {
        throw new WorkflowTransitionError('INVALID_DECISION_ID', 400, 'ID quyết định không hợp lệ.');
    }

    validateDecisionMetadata({ decisionNumber, signerName, signerTitle });

    const executeUpdate = async (tx) => {
        const decision = await tx.topicAssignmentDecision.findUnique({
            where: { id: dId },
            include: { items: true },
        });
        if (!decision) {
            throw new WorkflowTransitionError('TOPIC_ASSIGNMENT_DECISION_NOT_FOUND', 404, 'Không tìm thấy Quyết định giao đề tài.');
        }
        if (decision.status !== 'DRAFT') {
            throw new WorkflowTransitionError(
                'DECISION_ALREADY_PUBLISHED',
                409,
                'Không thể chỉnh sửa Quyết định đã ban hành.',
            );
        }

        const updateData = {};
        if (decisionNumber !== undefined) {
            const trimmed = String(decisionNumber || '').trim();
            if (!trimmed) {
                throw new WorkflowTransitionError('INVALID_INPUT', 400, 'Số quyết định không được để trống.');
            }
            if (trimmed !== decision.decisionNumber) {
                const duplicate = await tx.topicAssignmentDecision.findUnique({
                    where: { decisionNumber: trimmed },
                });
                if (duplicate && duplicate.id !== dId) {
                    throw new WorkflowTransitionError('DECISION_NUMBER_ALREADY_EXISTS', 409, 'Số quyết định đã tồn tại.');
                }
                updateData.decisionNumber = trimmed;
            }
        }

        if (decisionDate !== undefined) {
            const parsedDate = new Date(decisionDate);
            if (Number.isNaN(parsedDate.getTime())) {
                throw new WorkflowTransitionError('INVALID_INPUT', 400, 'Ngày quyết định không hợp lệ.');
            }
            updateData.decisionDate = parsedDate;
        }

        const attachment = await resolveDecisionAttachment({
            assetId,
            fileUrl,
            actorId: actorUserId ? Number(actorUserId) : null,
            tx,
        });
        if (attachment.hasFileUrlUpdate) {
            updateData.fileUrl = attachment.fileUrl;
        }
        if (fileName !== undefined) {
            updateData.fileName = fileName || null;
        }
        if (attachment.hasAssetUpdate) {
            updateData.assetId = attachment.assetId;
        }
        if (signerName !== undefined) {
            updateData.signerName = signerName !== null ? (String(signerName).trim() || null) : null;
        }
        if (signerTitle !== undefined) {
            updateData.signerTitle = signerTitle !== null ? (String(signerTitle).trim() || 'HIỆU TRƯỞNG') : 'HIỆU TRƯỞNG';
        }

        let updatedItems = decision.items || [];
        if (registrationIds !== undefined) {
            if (!Array.isArray(registrationIds) || registrationIds.length === 0) {
                throw new WorkflowTransitionError('INVALID_INPUT', 400, 'Danh sách sinh viên không được để trống.');
            }
            const uniqueRegIds = Array.from(
                new Set(registrationIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)),
            );
            if (uniqueRegIds.length === 0) {
                throw new WorkflowTransitionError('INVALID_INPUT', 400, 'Danh sách sinh viên không hợp lệ.');
            }

            const eligibleItems = [];
            for (const regId of uniqueRegIds) {
                const reg = await tx.topicRegistration.findUnique({
                    where: { id: regId },
                    include: {
                        currentBM02Submission: true,
                        topic: { include: { mentor: true } },
                        student: true,
                    },
                });
                if (!reg) throw new WorkflowTransitionError(`REGISTRATION_NOT_FOUND_${regId}`, 404);
                if (reg.semesterId !== decision.semesterId) {
                    throw new WorkflowTransitionError('SEMESTER_MISMATCH', 400);
                }
                if (!reg.currentBM02Submission || reg.currentBM02Submission.outcome !== 'APPROVED') {
                    throw new WorkflowTransitionError('BM02_NOT_APPROVED', 409);
                }
                if (reg.currentBM02Submission.payloadHash || reg.currentBM02Submission.studentSignatureEventId) {
                    const verification = await verifyBM02SignatureChain(tx, reg.currentBM02Submission, reg);
                    if (!verification.allValid) {
                        throw new WorkflowTransitionError(
                            'BM02_SIGNATURES_INCOMPLETE',
                            409,
                            'Hồ sơ BM02 chưa đủ 3 xác nhận hợp lệ để ban hành quyết định.',
                        );
                    }
                }

                const existingItem = await tx.topicAssignmentDecisionItem.findUnique({
                    where: { registrationId: reg.id },
                });
                if (existingItem && existingItem.decisionId !== dId) {
                    throw new WorkflowTransitionError('REGISTRATION_ALREADY_IN_DECISION', 409);
                }

                const approvedTitle = reg.currentBM02Submission.bm02ProposedTitle
                    || reg.currentBM02Submission.bm01ApprovedTitle
                    || reg.topic?.title
                    || '';

                eligibleItems.push({
                    registrationId: reg.id,
                    bm02SubmissionId: reg.currentBM02Submission.id,
                    approvedTitleSnapshot: approvedTitle,
                    studentCodeSnapshot: reg.student?.studentCode || reg.student?.code || '',
                    studentNameSnapshot: reg.student?.fullName || '',
                    mentorNameSnapshot: reg.topic?.mentor?.fullName || '',
                });
            }

            await tx.topicAssignmentDecisionItem.deleteMany({
                where: { decisionId: dId },
            });

            updatedItems = [];
            for (const itemData of eligibleItems) {
                const createdItem = await tx.topicAssignmentDecisionItem.create({
                    data: {
                        decisionId: dId,
                        ...itemData,
                    },
                });
                updatedItems.push(createdItem);
            }
        }

        const updatedDecision = Object.keys(updateData).length > 0
            ? await tx.topicAssignmentDecision.update({
                where: { id: dId },
                data: updateData,
            })
            : decision;

        return {
            ...updatedDecision,
            items: updatedItems,
            itemCount: updatedItems.length,
        };
    };

    if (options.tx) return await executeUpdate(options.tx);
    return await db.$transaction(async (tx) => executeUpdate(tx));
}

/**
 * Deletes a DRAFT TopicAssignmentDecision and its items, then writes an AuditLog.
 */
async function deleteDraftTopicDecision({
    decisionId,
    actorUserId,
    ipAddress = null,
}, options = {}) {
    const db = options.db || options.tx || prisma;
    const dId = Number(decisionId);
    if (!Number.isInteger(dId) || dId <= 0) {
        throw new WorkflowTransitionError('INVALID_DECISION_ID', 400, 'ID quyết định không hợp lệ.');
    }

    const executeDelete = async (tx) => {
        const decision = await tx.topicAssignmentDecision.findUnique({
            where: { id: dId },
            include: {
                _count: { select: { items: true } },
            },
        });
        if (!decision) {
            throw new WorkflowTransitionError('TOPIC_ASSIGNMENT_DECISION_NOT_FOUND', 404, 'Không tìm thấy Quyết định giao đề tài.');
        }
        if (decision.status !== 'DRAFT') {
            throw new WorkflowTransitionError(
                'DECISION_ALREADY_PUBLISHED',
                409,
                'Không thể xóa Quyết định đã ban hành.',
            );
        }

        await tx.topicAssignmentDecisionItem.deleteMany({
            where: { decisionId: dId },
        });
        await tx.topicAssignmentDecision.delete({
            where: { id: dId },
        });

        return {
            deleted: true,
            id: dId,
            decisionNumber: decision.decisionNumber,
            semesterId: decision.semesterId,
            itemCount: decision._count?.items ?? 0,
        };
    };

    const result = options.tx
        ? await executeDelete(options.tx)
        : await db.$transaction(async (tx) => executeDelete(tx));

    if (actorUserId) {
        await auditLog(
            actorUserId,
            'DELETE_DRAFT_TOPIC_DECISION',
            'TopicAssignmentDecision',
            dId,
            {
                decisionNumber: result.decisionNumber,
                semesterId: result.semesterId,
                itemCount: result.itemCount,
            },
            ipAddress,
        );
    }

    return result;
}

/**
 * Sends realtime notifications to students and grouped mentors after a TopicAssignmentDecision is published.
 */
async function notifyTopicDecisionPublished(decisionId, options = {}) {
    const db = options.db || prisma;
    const dId = Number(decisionId);
    if (!Number.isInteger(dId) || dId <= 0 || !db.topicAssignmentDecision?.findUnique) {
        return { studentsNotified: 0, mentorsNotified: 0 };
    }

    try {
        const decision = await db.topicAssignmentDecision.findUnique({
            where: { id: dId },
            include: {
                items: {
                    include: {
                        registration: {
                            select: {
                                id: true,
                                studentId: true,
                                topic: {
                                    select: {
                                        id: true,
                                        title: true,
                                        mentorId: true,
                                    },
                                },
                            },
                        },
                    },
                },
            },
        });

        if (!decision || !Array.isArray(decision.items) || decision.items.length === 0) {
            return { studentsNotified: 0, mentorsNotified: 0 };
        }

        let studentsNotified = 0;
        const mentorCounts = new Map();

        for (const item of decision.items) {
            const reg = item?.registration;
            const studentId = reg?.studentId;
            const topicTitle = item?.approvedTitleSnapshot || reg?.topic?.title || '';

            if (studentId) {
                await safeNotify({
                    userId: studentId,
                    title: 'Ban hành Quyết định giao đề tài tốt nghiệp',
                    content: `Viện đã ban hành Quyết định số ${decision.decisionNumber} giao đề tài "${topicTitle}". Bạn có 7 ngày để gửi đơn điều chỉnh tên đề tài nếu cần.`,
                    type: 'APPROVAL',
                    referenceUrl: '/student/dashboard',
                    dedupeKey: `topic-decision-published:${decision.id}:student:${studentId}`,
                }, 'notifyTopicDecisionPublished');
                studentsNotified += 1;
            }

            const mentorId = reg?.topic?.mentorId;
            if (mentorId) {
                mentorCounts.set(mentorId, (mentorCounts.get(mentorId) || 0) + 1);
            }
        }

        let mentorsNotified = 0;
        for (const [mentorId, count] of mentorCounts.entries()) {
            await safeNotify({
                userId: mentorId,
                title: 'Ban hành Quyết định giao đề tài tốt nghiệp',
                content: `Viện đã ban hành Quyết định số ${decision.decisionNumber} giao đề tài cho ${count} sinh viên do bạn hướng dẫn.`,
                type: 'APPROVAL',
                referenceUrl: '/lecturer/students',
                dedupeKey: `topic-decision-published:${decision.id}:mentor:${mentorId}`,
            }, 'notifyTopicDecisionPublished');
            mentorsNotified += 1;
        }

        return { studentsNotified, mentorsNotified };
    } catch (error) {
        console.error('[notifyTopicDecisionPublished] Failed:', error?.message || error);
        return { studentsNotified: 0, mentorsNotified: 0 };
    }
}

/**
 * Publishes a TopicAssignmentDecision (status: PUBLISHED).
 * Sets decisionPublishedAt = publishedAt,
 * transitions registrations to DECISION_ISSUED,
 * calculates titleAdjustmentDeadline = decisionPublishedAt + 168h.
 */
async function publishTopicDecision({
    decisionId,
    publishedById,
    publishedAt,
    decisionPublishedAt,
    fileUrl,
    fileName,
    assetId,
    signerName,
    signerTitle,
    idempotencyKey,
}, options = {}) {
    const db = options.db || options.tx || prisma;
    const key = commandKey('publish-topic-decision', idempotencyKey);
    const dId = Number(decisionId);
    const pubAt = new Date(decisionPublishedAt || publishedAt || new Date());
    const deadline = new Date(pubAt.getTime() + 168 * 3600 * 1000); // 168h = 7 days

    validateDecisionMetadata({ signerName, signerTitle });

    const executePublish = async (tx) => {
        if (tx.idempotencyRecord) {
            const existingReceipt = await tx.idempotencyRecord.findUnique({
                where: { scope_key: { scope: 'topic-decision:publish', key } },
            });
            if (existingReceipt) {
                return { ...existingReceipt.response, idempotent: true };
            }
        }

        const decision = await tx.topicAssignmentDecision.findUnique({
            where: { id: dId },
            include: {
                items: true,
                semester: true,
            },
        });
        if (!decision) throw new WorkflowTransitionError('TOPIC_ASSIGNMENT_DECISION_NOT_FOUND', 404);
        if (decision.status === 'PUBLISHED') {
            const res = {
                ...decision,
                titleAdjustmentDeadline: new Date(new Date(decision.decisionPublishedAt).getTime() + 168 * 3600 * 1000),
                idempotent: true,
            };
            return res;
        }

        const updateData = {
            status: 'PUBLISHED',
            decisionPublishedAt: pubAt,
        };
        const attachment = await resolveDecisionAttachment({
            assetId,
            fileUrl,
            actorId: Number(publishedById) || null,
            tx,
        });
        if (attachment.hasFileUrlUpdate) {
            updateData.fileUrl = attachment.fileUrl;
        }
        if (fileName !== undefined) {
            updateData.fileName = fileName || null;
        }
        if (attachment.hasAssetUpdate) {
            updateData.assetId = attachment.assetId;
        }
        if (signerName !== undefined) {
            updateData.signerName = signerName !== null ? (String(signerName).trim() || null) : null;
        }
        if (signerTitle !== undefined) {
            updateData.signerTitle = signerTitle !== null ? (String(signerTitle).trim() || 'HIỆU TRƯỞNG') : 'HIỆU TRƯỞNG';
        }

        const updatedDecision = await tx.topicAssignmentDecision.update({
            where: { id: dId },
            data: updateData,
        });

        for (const item of (decision.items || [])) {
            const reg = await tx.topicRegistration.findUnique({
                where: { id: item.registrationId },
                select: { id: true, status: true, stateVersion: true, semesterId: true, periodPolicyVersionId: true },
            });
            if (reg) {
                await transitionRegistration({
                    registrationId: reg.id,
                    expectedStatus: reg.status,
                    expectedStateVersion: reg.stateVersion,
                    targetStatus: 'DECISION_ISSUED',
                    actorId: Number(publishedById),
                    reason: `Topic Assignment Decision ${decision.decisionNumber} published`,
                    reference: { command: 'PUBLISH_TOPIC_DECISION', decisionId: dId },
                    idempotencyKey: commandKey('publish-trans', `${dId}-${item.registrationId}-${idempotencyKey}`),
                    changes: {
                        decisionNumber: decision.decisionNumber,
                        decisionDate: decision.decisionDate,
                        decisionPublishedAt: pubAt,
                    },
                }, { tx });
            }

            // Sync AssignmentDecision for backward compatibility if not existing
            const legacyKey = `compat-assign-dec:${decision.id}:${item.registrationId}`;
            const existingLegacy = await tx.assignmentDecision.findUnique({
                where: { idempotencyKey: legacyKey },
            });
            if (!existingLegacy) {
                await tx.assignmentDecision.create({
                    data: {
                        registrationId: item.registrationId,
                        bm02SubmissionId: item.bm02SubmissionId,
                        decisionNumber: decision.decisionNumber,
                        issuedAt: decision.decisionDate,
                        effectiveAt: pubAt,
                        issuedById: Number(publishedById),
                        policyVersionId: decision.policyVersionId,
                        idempotencyKey: legacyKey,
                    },
                });
            }

            // Sync BM03 checkpoint tasks (Checkpoint 1 & 2) idempotently
            if (tx.task) {
                const hasBM03 = await tx.task.findFirst({
                    where: { registrationId: item.registrationId, taskType: 'BM03_CHECKPOINT_1' },
                });
                if (!hasBM03) {
                    await tx.task.create({
                        data: {
                            registrationId: item.registrationId,
                            title: 'Phiếu theo dõi tiến độ - Đợt 1 (Tuần 6)',
                            content: 'Báo cáo tiến độ thực hiện đồ án đợt 1: khối lượng công việc hoàn thành và kế hoạch giai đoạn tiếp theo.',
                            taskType: 'BM03_CHECKPOINT_1',
                            status: 'OPEN',
                        },
                    });
                }

                const hasBM03Checkpoint2 = await tx.task.findFirst({
                    where: { registrationId: item.registrationId, taskType: 'BM03_CHECKPOINT_2' },
                });
                if (!hasBM03Checkpoint2) {
                    await tx.task.create({
                        data: {
                            registrationId: item.registrationId,
                            title: 'Phiếu theo dõi tiến độ - Đợt 2 (Tuần 12)',
                            content: 'Báo cáo tiến độ thực hiện đồ án đợt 2: hoàn thiện sản phẩm, kiểm thử và chuẩn bị hồ sơ bảo vệ.',
                            taskType: 'BM03_CHECKPOINT_2',
                            status: 'OPEN',
                        },
                    });
                }
            }
        }

        const response = {
            ...updatedDecision,
            titleAdjustmentDeadline: deadline,
            idempotent: false,
        };

        if (tx.idempotencyRecord) {
            await tx.idempotencyRecord.create({
                data: {
                    scope: 'topic-decision:publish',
                    key,
                    commandHash: fingerprint({ decisionId: dId, publishedById, publishedAt: pubAt }),
                    response: JSON.parse(JSON.stringify(response)),
                },
            });
        }

        return response;
    };

    if (options.tx) return await executePublish(options.tx);
    const result = await db.$transaction(async (tx) => executePublish(tx));
    if (!result.idempotent && options.skipNotify !== true) {
        await notifyTopicDecisionPublished(result.id, { db });
    }
    return result;
}

async function attachTopicDecisionSignedPdf({
    decisionId,
    assetId,
    fileUrl,
    fileName,
    actorUserId,
    ipAddress = null,
}, options = {}) {
    const db = options.db || options.tx || prisma;
    const dId = Number(decisionId);
    if (!Number.isInteger(dId) || dId <= 0) {
        throw new WorkflowTransitionError('INVALID_DECISION_ID', 400, 'ID quyết định không hợp lệ.');
    }

    const hasAsset = assetId !== undefined && assetId !== null && String(assetId).trim() !== '';
    const hasFileUrl = fileUrl !== undefined && fileUrl !== null && String(fileUrl).trim() !== '';
    if (!hasAsset && !hasFileUrl) {
        throw new WorkflowTransitionError(
            'INVALID_INPUT',
            400,
            'Vui lòng cung cấp assetId hoặc fileUrl của bản scan PDF quyết định.',
        );
    }

    const executeAttach = async (tx) => {
        const decision = await tx.topicAssignmentDecision.findUnique({
            where: { id: dId },
        });
        if (!decision) {
            throw new WorkflowTransitionError(
                'TOPIC_ASSIGNMENT_DECISION_NOT_FOUND',
                404,
                'Không tìm thấy Quyết định giao đề tài.',
            );
        }

        const attachment = await resolveDecisionAttachment({
            assetId: hasAsset ? assetId : undefined,
            fileUrl: hasFileUrl ? fileUrl : undefined,
            actorId: actorUserId ? Number(actorUserId) : null,
            tx,
        });

        const updateData = {};
        if (attachment.hasAssetUpdate) {
            updateData.assetId = attachment.assetId;
        }
        if (attachment.hasFileUrlUpdate) {
            updateData.fileUrl = attachment.fileUrl;
        }
        if (fileName !== undefined) {
            updateData.fileName = fileName ? String(fileName).trim() : null;
        }

        const updated = await tx.topicAssignmentDecision.update({
            where: { id: dId },
            data: updateData,
        });

        await auditLog(
            actorUserId,
            'TOPIC_DECISION_UPLOAD_SIGNED_PDF',
            'TopicAssignmentDecision',
            dId,
            {
                previousAssetId: decision.assetId || null,
                assetId: updated.assetId || null,
                fileUrl: updated.fileUrl || null,
                fileName: updated.fileName || null,
            },
            ipAddress,
        );

        return updated;
    };

    if (options.tx) return executeAttach(options.tx);
    return db.$transaction(async (tx) => executeAttach(tx));
}

module.exports = {
    submitBM02,
    issueAssignmentDecision,
    createDecisionAmendment,
    createTopicDecision,
    listTopicDecisions,
    getTopicDecisionById,
    updateDraftTopicDecision,
    deleteDraftTopicDecision,
    notifyTopicDecisionPublished,
    publishTopicDecision,
    attachTopicDecisionSignedPdf,
};
