const prisma = require('../config/database');
const {
    submitBM02,
    createTopicDecision,
    listTopicDecisions,
    getTopicDecisionById,
    updateDraftTopicDecision,
    deleteDraftTopicDecision,
    publishTopicDecision,
    attachTopicDecisionSignedPdf,
} = require('../services/academicDocumentService');
const { reviewBM02 } = require('../services/bm02ReviewService');
const {
    signBM02Advisor,
    signBM02Department,
    getBM02Verification,
} = require('../services/bm02SignatureService');
const { safeNotify, safeNotifyMany } = require('../services/notificationService');
const { resolveBM02ReviewRecipients } = require('../services/notificationRoutingService');
const { auditLog } = require('../services/auditLogService');
const {
    buildTopicAssignmentDecisionDocx,
    buildContentDisposition,
    sanitizeFileSegment,
} = require('../services/decisionDocxService');
const { PERMISSIONS } = require('../constants/permissions');
const { hasAnyCapability } = require('../auth/capabilityResolver');

const DECISION_SUPER_SCOPE_PERMISSIONS = [
    PERMISSIONS.TOPIC_ASSIGNMENT_DECISION_ISSUE,
    PERMISSIONS.PROJECT_ASSIGNMENT_PUBLISH,
    PERMISSIONS.VIEW_TOPIC_ASSIGNMENT_DECISIONS,
    PERMISSIONS.VIEW_ASSIGNMENT_DECISIONS,
    PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
    PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
    PERMISSIONS.BM02_REVIEW,
    PERMISSIONS.SEMESTER_MANAGE,
];

function isDecisionSuperScope(user) {
    if (!user) return false;
    return hasAnyCapability(user, DECISION_SUPER_SCOPE_PERMISSIONS);
}

function getIdempotencyKey(req, prefix = 'bm02-cmd') {
    const headerKey = req.headers['idempotency-key'] || req.get('Idempotency-Key');
    if (headerKey && String(headerKey).trim().length >= 8) {
        return String(headerKey).trim();
    }
    if (req.body?.idempotencyKey && String(req.body.idempotencyKey).trim().length >= 8) {
        return String(req.body.idempotencyKey).trim();
    }
    return `${prefix}-${req.user?.id || 'anon'}-${Date.now()}`;
}

function handleWorkflowError(res, error) {
    if (error?.name === 'WorkflowTransitionError') {
        return res.status(error.status || 400).json({
            success: false,
            message: error.message || error.code,
            code: error.code,
        });
    }
    return false;
}

async function resolveRegistrationId(id) {
    const numId = parseInt(id, 10);
    if (!Number.isInteger(numId) || numId <= 0) return null;

    const reg = await prisma.topicRegistration.findUnique({
        where: { id: numId },
        select: { id: true },
    });
    if (reg) return reg.id;

    const sub = await prisma.bM02Submission.findUnique({
        where: { id: numId },
        select: { registrationId: true },
    });
    return sub ? sub.registrationId : null;
}

/**
 * POST /api/bm02/applications/:registrationId/submit
 */
const submitBM02Application = async (req, res, next) => {
    try {
        const registrationId = parseInt(req.params.registrationId, 10);
        if (!Number.isInteger(registrationId) || registrationId <= 0) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const { bm02ProposedTitle, titleChangeReason, content } = req.body;
        const idempotencyKey = getIdempotencyKey(req, 'bm02-sub');

        const submission = await submitBM02({
            registrationId,
            studentId: req.user.id,
            bm02ProposedTitle,
            titleChangeReason,
            content,
            ipAddress: req.ip || null,
            userAgent: req.get?.('user-agent') || null,
            idempotencyKey,
        });

        if (!submission.idempotent && !submission.expired) {
            await auditLog(
                req.user.id,
                'SUBMIT_BM02',
                'BM02Submission',
                submission.id,
                { registrationId, versionNo: submission.versionNo },
                req.ip || null,
            );
            const regInfo = await prisma.topicRegistration.findUnique({
                where: { id: registrationId },
                select: {
                    student: { select: { fullName: true, code: true } },
                    topic: { select: { title: true, mentorId: true } },
                },
            });
            if (regInfo?.topic?.mentorId) {
                const studentLabel = regInfo.student?.fullName || regInfo.student?.code || 'Sinh viên';
                await safeNotify({
                    userId: regInfo.topic.mentorId,
                    title: 'Sinh viên đã nộp Đơn đăng ký đề tài ĐATN',
                    content: `${studentLabel} đã nộp Đơn đăng ký đề tài ĐATN cho đề tài "${regInfo.topic.title || ''}". Vui lòng kiểm tra và ký xác nhận.`,
                    type: 'SUBMISSION',
                    referenceUrl: '/lecturer/approvals',
                }, 'submitBM02Application');
            }
        }

        return res.status(201).json({
            success: true,
            message: 'Nộp đơn đăng ký BM02 thành công.',
            data: submission,
        });
    } catch (error) {
        if (handleWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * POST /api/bm02/applications/:id/request-revision
 */
const requestBM02Revision = async (req, res, next) => {
    try {
        const registrationId = await resolveRegistrationId(req.params.id);
        if (!registrationId) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ hoặc đơn đăng ký BM02.' });
        }

        const { issues } = req.body;
        const idempotencyKey = getIdempotencyKey(req, 'bm02-return');

        const result = await reviewBM02({
            registrationId,
            reviewerId: req.user.id,
            action: 'RETURN_FOR_REVISION',
            issues: issues || [],
            idempotencyKey,
        });

        if (!result.idempotent) {
            await auditLog(
                req.user.id,
                'RETURN_BM02_REVISION',
                'BM02Submission',
                result.submission.id,
                { registrationId, issues },
                req.ip || null,
            );
            const regInfo = await prisma.topicRegistration.findUnique({
                where: { id: registrationId },
                select: { studentId: true, topic: { select: { title: true } } },
            });
            if (regInfo?.studentId) {
                await safeNotify({
                    userId: regInfo.studentId,
                    title: 'Đơn đăng ký đề tài ĐATN (BM02) cần chỉnh sửa',
                    content: `Đơn BM02 cho đề tài "${regInfo.topic?.title || ''}" đã được trả lại để chỉnh sửa và nộp lại.`,
                    type: 'APPROVAL',
                    referenceUrl: '/student/submissions?work=BM02',
                    dedupeKey: `bm02-revision:${result.submission.id}`,
                }, 'requestBM02Revision');
            }
        }

        return res.json({
            success: true,
            message: 'Đã yêu cầu sinh viên chỉnh sửa đơn BM02.',
            data: result,
        });
    } catch (error) {
        if (handleWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * POST /api/bm02/applications/:id/resubmit
 */
const resubmitBM02Application = async (req, res, next) => {
    try {
        const registrationId = await resolveRegistrationId(req.params.id);
        if (!registrationId) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ hoặc đơn đăng ký BM02.' });
        }

        const { bm02ProposedTitle, titleChangeReason, content } = req.body;
        const idempotencyKey = getIdempotencyKey(req, 'bm02-resub');

        const submission = await submitBM02({
            registrationId,
            studentId: req.user.id,
            bm02ProposedTitle,
            titleChangeReason,
            content,
            ipAddress: req.ip || null,
            userAgent: req.get?.('user-agent') || null,
            idempotencyKey,
        });

        if (!submission.idempotent) {
            await auditLog(
                req.user.id,
                'RESUBMIT_BM02',
                'BM02Submission',
                submission.id,
                { registrationId, versionNo: submission.versionNo },
                req.ip || null,
            );
            const regInfo = await prisma.topicRegistration.findUnique({
                where: { id: registrationId },
                select: {
                    student: { select: { fullName: true, code: true } },
                    topic: { select: { title: true, mentorId: true } },
                },
            });
            if (regInfo?.topic?.mentorId) {
                const studentLabel = regInfo.student?.fullName || regInfo.student?.code || 'Sinh viên';
                await safeNotify({
                    userId: regInfo.topic.mentorId,
                    title: 'Sinh viên đã nộp lại Đơn đăng ký đề tài ĐATN (BM02)',
                    content: `${studentLabel} đã chỉnh sửa và nộp lại Đơn đăng ký BM02 cho đề tài "${regInfo.topic.title || ''}". Vui lòng kiểm tra và ký xác nhận.`,
                    type: 'SUBMISSION',
                    referenceUrl: '/lecturer/approvals',
                    dedupeKey: `bm02-resubmit:${submission.id}`,
                }, 'resubmitBM02Application');
            }
        }

        return res.status(201).json({
            success: true,
            message: 'Nộp lại đơn đăng ký BM02 thành công.',
            data: submission,
        });
    } catch (error) {
        if (handleWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * POST /api/bm02/applications/:id/approve
 */
const approveBM02Application = async (req, res, next) => {
    try {
        const registrationId = await resolveRegistrationId(req.params.id);
        if (!registrationId) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ hoặc đơn đăng ký BM02.' });
        }

        const idempotencyKey = getIdempotencyKey(req, 'bm02-approve');

        const result = await reviewBM02({
            registrationId,
            reviewerId: req.user.id,
            action: 'APPROVE',
            targetStatus: 'BM02_APPROVED',
            issues: [],
            idempotencyKey,
        });

        if (!result.idempotent) {
            await auditLog(
                req.user.id,
                'APPROVE_BM02',
                'BM02Submission',
                result.submission.id,
                { registrationId },
                req.ip || null,
            );
            const regInfo = await prisma.topicRegistration.findUnique({
                where: { id: registrationId },
                select: { studentId: true, topic: { select: { title: true } } },
            });
            if (regInfo?.studentId) {
                await safeNotify({
                    userId: regInfo.studentId,
                    title: 'Đơn đăng ký đề tài ĐATN đã được Viện chấp thuận',
                    content: `Đơn đăng ký đề tài ĐATN cho đề tài "${regInfo.topic?.title || ''}" đã được Viện xác nhận và chấp thuận.`,
                    type: 'APPROVAL',
                    referenceUrl: '/student/submissions?work=BM02',
                    dedupeKey: `bm02-approved:${result.submission.id}`,
                }, 'approveBM02Application');
            }
        }

        return res.json({
            success: true,
            message: 'Đã phê duyệt đơn đăng ký đề tài BM02.',
            data: result,
        });
    } catch (error) {
        if (handleWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * GET /api/topic-decisions
 */
const listTopicDecisionsController = async (req, res, next) => {
    try {
        const { semesterId, status } = req.query;
        const decisions = await listTopicDecisions({
            semesterId,
            status,
            actorUserId: req.user.id,
            isSuperScope: isDecisionSuperScope(req.user),
        });

        return res.json({
            success: true,
            data: decisions,
        });
    } catch (error) {
        if (handleWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * GET /api/topic-decisions/:id
 */
const getTopicDecisionByIdController = async (req, res, next) => {
    try {
        const decisionId = parseInt(req.params.id, 10);
        if (!Number.isInteger(decisionId) || decisionId <= 0) {
            return res.status(400).json({ success: false, message: 'decisionId không hợp lệ.' });
        }

        const decision = await getTopicDecisionById({
            decisionId,
            actorUserId: req.user.id,
            isSuperScope: isDecisionSuperScope(req.user),
        });

        return res.json({
            success: true,
            data: decision,
        });
    } catch (error) {
        if (handleWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * GET /api/topic-decisions/:id/export-docx
 */
const exportTopicDecisionDocxController = async (req, res, next) => {
    try {
        const decisionId = parseInt(req.params.id, 10);
        if (!Number.isInteger(decisionId) || decisionId <= 0) {
            return res.status(400).json({ success: false, message: 'decisionId không hợp lệ.' });
        }

        const decision = await getTopicDecisionById({
            decisionId,
            actorUserId: req.user.id,
            isSuperScope: isDecisionSuperScope(req.user),
        });

        const buffer = await buildTopicAssignmentDecisionDocx(decision);
        const numberSlug = sanitizeFileSegment(decision.decisionNumber, `QD_${decision.id}`);
        const asciiName = `QuyetDinh_GiaoDeTai_${numberSlug}.docx`;
        const utf8Name = `QuyetDinh_GiaoDeTai_${decision.decisionNumber || decision.id}.docx`;

        res.setHeader(
            'Content-Type',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        );
        res.setHeader('Content-Disposition', buildContentDisposition(utf8Name, asciiName));
        res.setHeader('Content-Length', buffer.length);
        return res.send(buffer);
    } catch (error) {
        if (handleWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * POST /api/topic-decisions
 */
const createTopicDecisionController = async (req, res, next) => {
    try {
        const { semesterId, decisionNumber, decisionDate, fileUrl, fileName, assetId, signerName, signerTitle, registrationIds } = req.body;
        const idempotencyKey = getIdempotencyKey(req, 'topic-dec-create');

        const decision = await createTopicDecision({
            semesterId,
            decisionNumber,
            decisionDate: decisionDate ? new Date(decisionDate) : new Date(),
            fileUrl,
            fileName,
            assetId,
            signerName,
            signerTitle,
            registrationIds,
            issuedById: req.user.id,
            idempotencyKey,
        });

        if (!decision.idempotent) {
            await auditLog(
                req.user.id,
                'CREATE_TOPIC_DECISION',
                'TopicAssignmentDecision',
                decision.id,
                {
                    semesterId,
                    decisionNumber: decision.decisionNumber,
                    signerTitle: decision.signerTitle || null,
                    signerName: decision.signerName || null,
                    assetId: decision.assetId || null,
                    registrationIds,
                },
                req.ip || null,
            );
        }

        return res.status(201).json({
            success: true,
            message: 'Tạo dự thảo Quyết định giao đề tài thành công.',
            data: decision,
        });
    } catch (error) {
        if (handleWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * PATCH /api/topic-decisions/:id
 */
const updateDraftTopicDecisionController = async (req, res, next) => {
    try {
        const decisionId = parseInt(req.params.id, 10);
        if (!Number.isInteger(decisionId) || decisionId <= 0) {
            return res.status(400).json({ success: false, message: 'decisionId không hợp lệ.' });
        }

        const { decisionNumber, decisionDate, fileUrl, fileName, assetId, signerName, signerTitle, registrationIds } = req.body;
        const updated = await updateDraftTopicDecision({
            decisionId,
            decisionNumber,
            decisionDate,
            fileUrl,
            fileName,
            assetId,
            signerName,
            signerTitle,
            registrationIds,
            actorUserId: req.user.id,
        });

        await auditLog(
            req.user.id,
            'UPDATE_DRAFT_TOPIC_DECISION',
            'TopicAssignmentDecision',
            updated.id,
            {
                decisionId,
                decisionNumber: updated.decisionNumber,
                decisionDate,
                signerTitle: updated.signerTitle || null,
                signerName: updated.signerName || null,
                assetId: updated.assetId || null,
                registrationIds,
            },
            req.ip || null,
        );

        return res.json({
            success: true,
            message: 'Cập nhật dự thảo Quyết định giao đề tài thành công.',
            data: updated,
        });
    } catch (error) {
        if (handleWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * DELETE /api/topic-decisions/:id
 */
const deleteDraftTopicDecisionController = async (req, res, next) => {
    try {
        const decisionId = parseInt(req.params.id, 10);
        if (!Number.isInteger(decisionId) || decisionId <= 0) {
            return res.status(400).json({ success: false, message: 'decisionId không hợp lệ.' });
        }

        const result = await deleteDraftTopicDecision({
            decisionId,
            actorUserId: req.user.id,
            ipAddress: req.ip || null,
        });

        return res.json({
            success: true,
            message: 'Xóa dự thảo Quyết định giao đề tài thành công.',
            data: result,
        });
    } catch (error) {
        if (handleWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * POST /api/topic-decisions/:id/publish
 */
const publishTopicDecisionController = async (req, res, next) => {
    try {
        const decisionId = parseInt(req.params.id, 10);
        if (!Number.isInteger(decisionId) || decisionId <= 0) {
            return res.status(400).json({ success: false, message: 'decisionId không hợp lệ.' });
        }

        const { publishedAt, decisionPublishedAt, fileUrl, fileName, assetId, signerName, signerTitle } = req.body;
        const idempotencyKey = getIdempotencyKey(req, 'topic-dec-publish');

        const result = await publishTopicDecision({
            decisionId,
            publishedById: req.user.id,
            publishedAt: publishedAt ? new Date(publishedAt) : undefined,
            decisionPublishedAt: decisionPublishedAt ? new Date(decisionPublishedAt) : undefined,
            fileUrl,
            fileName,
            assetId,
            signerName,
            signerTitle,
            idempotencyKey,
        });

        if (!result.idempotent) {
            await auditLog(
                req.user.id,
                'PUBLISH_TOPIC_DECISION',
                'TopicAssignmentDecision',
                result.id,
                {
                    decisionId,
                    decisionNumber: result.decisionNumber || null,
                    signerTitle: result.signerTitle || null,
                    signerName: result.signerName || null,
                    assetId: result.assetId || null,
                    publishedAt: result.decisionPublishedAt,
                },
                req.ip || null,
            );
        }

        return res.json({
            success: true,
            message: 'Ban hành Quyết định giao đề tài thành công.',
            data: result,
        });
    } catch (error) {
        if (handleWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * POST /api/topic-decisions/:decisionId/signed-pdf
 */
const attachTopicDecisionSignedPdfController = async (req, res, next) => {
    try {
        const decisionId = parseInt(req.params.decisionId || req.params.id, 10);
        if (!Number.isInteger(decisionId) || decisionId <= 0) {
            return res.status(400).json({ success: false, message: 'decisionId không hợp lệ.' });
        }

        const { assetId, fileUrl, fileName } = req.body || {};
        const updated = await attachTopicDecisionSignedPdf({
            decisionId,
            assetId,
            fileUrl,
            fileName,
            actorUserId: req.user.id,
            ipAddress: req.ip || null,
        });

        return res.json({
            success: true,
            message: 'Đính kèm bản scan PDF Quyết định giao đề tài thành công.',
            data: updated,
        });
    } catch (error) {
        if (handleWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * POST /api/bm02/applications/:id/advisor-sign
 * :id is BM02Submission id
 */
const advisorSignBM02Application = async (req, res, next) => {
    try {
        const submissionId = parseInt(req.params.id, 10);
        if (!Number.isInteger(submissionId) || submissionId <= 0) {
            return res.status(400).json({ success: false, message: 'ID hồ sơ BM02 không hợp lệ.' });
        }

        const expectedPayloadHash = req.body?.expectedPayloadHash || req.body?.payloadHash || null;
        const idempotencyKey = getIdempotencyKey(req, 'bm02-adv-sign');

        const result = await signBM02Advisor({
            submissionId,
            actorId: req.user.id,
            expectedPayloadHash,
            idempotencyKey,
            ipAddress: req.ip || null,
            userAgent: req.get?.('user-agent') || null,
        });

        if (!result.idempotent) {
            await auditLog(
                req.user.id,
                'ADVISOR_SIGN_BM02',
                'BM02Submission',
                submissionId,
                { registrationId: result.submission?.registrationId, eventId: result.signatureEvent?.id },
                req.ip || null,
            );

            // Thông báo tới Giám đốc chương trình / người có quyền thẩm định BM02 sau khi GVHD xác nhận
            if (result.submission?.registrationId && typeof prisma.user?.findMany === 'function') {
                const regInfo = await prisma.topicRegistration.findUnique({
                    where: { id: result.submission.registrationId },
                    select: {
                        semesterId: true,
                        student: { select: { fullName: true, code: true } },
                        topic: { select: { title: true, mentor: { select: { department: true } } } },
                    },
                });
                const reviewerIds = await resolveBM02ReviewRecipients({
                    department: regInfo?.topic?.mentor?.department || null,
                    semesterId: regInfo?.semesterId || null,
                    excludeUserIds: [req.user.id],
                });
                const studentLabel = regInfo?.student?.fullName || regInfo?.student?.code || 'Sinh viên';
                const topicTitle = regInfo?.topic?.title || '';
                if (reviewerIds.length > 0) {
                    await safeNotifyMany(
                        reviewerIds.map((userId) => ({
                            userId,
                            title: 'Đơn đăng ký đề tài ĐATN chờ Viện thẩm định',
                            content: `GVHD đã xác nhận Đơn đăng ký đề tài ĐATN của ${studentLabel} ("${topicTitle}"). Hồ sơ đã sẵn sàng để Viện thẩm định.`,
                            type: 'APPROVAL',
                            referenceUrl: '/lecturer/institute',
                        })),
                        'advisorSignBM02Application',
                    );
                }
            }
        }

        return res.json({
            success: true,
            message: 'GVHD đã ký xác nhận đơn BM02.',
            data: result,
        });
    } catch (error) {
        if (handleWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * POST /api/bm02/applications/:id/department-sign
 * :id is BM02Submission id
 */
const departmentSignBM02Application = async (req, res, next) => {
    try {
        const submissionId = parseInt(req.params.id, 10);
        if (!Number.isInteger(submissionId) || submissionId <= 0) {
            return res.status(400).json({ success: false, message: 'ID hồ sơ BM02 không hợp lệ.' });
        }

        const expectedPayloadHash = req.body?.expectedPayloadHash || req.body?.payloadHash || null;
        const idempotencyKey = getIdempotencyKey(req, 'bm02-dept-sign');

        const result = await signBM02Department({
            submissionId,
            actorId: req.user.id,
            expectedPayloadHash,
            idempotencyKey,
            ipAddress: req.ip || null,
            userAgent: req.get?.('user-agent') || null,
        });

        if (!result.idempotent) {
            await auditLog(
                req.user.id,
                'DEPARTMENT_SIGN_BM02',
                'BM02Submission',
                submissionId,
                { registrationId: result.submission?.registrationId, eventId: result.signatureEvent?.id },
                req.ip || null,
            );
            if (result.submission?.registrationId) {
                const regInfo = await prisma.topicRegistration.findUnique({
                    where: { id: result.submission.registrationId },
                    select: { studentId: true, topic: { select: { title: true } } },
                });
                if (regInfo?.studentId) {
                    await safeNotify({
                        userId: regInfo.studentId,
                        title: 'Phụ trách bộ môn đã ký xác nhận đơn BM02',
                        content: `Đơn đăng ký đề tài ĐATN cho đề tài "${regInfo.topic?.title || ''}" đã đủ 3 chữ ký xác nhận.`,
                        type: 'APPROVAL',
                        referenceUrl: '/student/submissions?work=BM02',
                        dedupeKey: `bm02-dept-signed:${submissionId}`,
                    }, 'departmentSignBM02Application');
                }
            }
        }

        return res.json({
            success: true,
            message: 'Phụ trách bộ môn đã ký xác nhận đơn BM02.',
            data: result,
        });
    } catch (error) {
        if (handleWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * GET /api/bm02/applications/:id/verification
 * :id is BM02Submission id
 */
const getBM02VerificationController = async (req, res, next) => {
    try {
        const submissionId = parseInt(req.params.id, 10);
        if (!Number.isInteger(submissionId) || submissionId <= 0) {
            return res.status(400).json({ success: false, message: 'ID hồ sơ BM02 không hợp lệ.' });
        }

        const data = await getBM02Verification({
            submissionId,
            actorId: req.user.id,
        });

        return res.json({
            success: true,
            data,
        });
    } catch (error) {
        if (handleWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * POST /api/bm02/applications/batch-approve
 * Body: { submissionIds: number[] }
 * Tự động ký xác nhận cấp Bộ môn (nếu chưa ký) và chấp thuận hàng loạt hồ sơ BM02.
 */
const batchApproveBM02Applications = async (req, res, next) => {
    try {
        const rawIds = req.body?.submissionIds;
        if (!Array.isArray(rawIds) || rawIds.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Vui lòng chọn ít nhất một hồ sơ đơn đăng ký để duyệt.',
            });
        }

        const submissionIds = Array.from(
            new Set(
                rawIds
                    .map((id) => parseInt(id, 10))
                    .filter((id) => Number.isInteger(id) && id > 0),
            ),
        );

        if (submissionIds.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Danh sách mã hồ sơ không hợp lệ.',
            });
        }

        const baseKey = getIdempotencyKey(req, 'bm02-batch');
        const succeeded = [];
        const failed = [];

        for (const submissionId of submissionIds) {
            const sub = await prisma.bM02Submission.findUnique({
                where: { id: submissionId },
                include: {
                    registration: {
                        select: {
                            id: true,
                            studentId: true,
                            topic: { select: { title: true } },
                        },
                    },
                },
            });

            if (!sub || !sub.registrationId) {
                failed.push({
                    submissionId,
                    registrationId: null,
                    code: 'NOT_FOUND',
                    message: 'Không tìm thấy hồ sơ đơn đăng ký.',
                });
                continue;
            }

            try {
                if (!sub.departmentSignatureEventId) {
                    try {
                        await signBM02Department({
                            submissionId,
                            actorId: req.user.id,
                            expectedPayloadHash: sub.payloadHash || null,
                            idempotencyKey: `${baseKey}-dept-${submissionId}`,
                            ipAddress: req.ip || null,
                            userAgent: req.get?.('user-agent') || null,
                        });
                    } catch (signErr) {
                        if (signErr?.code !== 'DEPARTMENT_ALREADY_SIGNED') {
                            throw signErr;
                        }
                    }
                }

                const reviewResult = await reviewBM02({
                    registrationId: sub.registrationId,
                    reviewerId: req.user.id,
                    action: 'APPROVE',
                    idempotencyKey: `${baseKey}-approve-${submissionId}`,
                });

                if (!reviewResult.idempotent) {
                    await auditLog(
                        req.user.id,
                        'BATCH_APPROVE_BM02',
                        'BM02Submission',
                        submissionId,
                        { registrationId: sub.registrationId },
                        req.ip || null,
                    );
                    if (sub.registration?.studentId) {
                        await safeNotify({
                            userId: sub.registration.studentId,
                            title: 'Đơn đăng ký đề tài ĐATN đã được Viện chấp thuận',
                            content: `Đơn đăng ký đề tài ĐATN cho đề tài "${sub.registration?.topic?.title || ''}" đã được Viện xác nhận và chấp thuận.`,
                            type: 'APPROVAL',
                            referenceUrl: '/student/submissions?work=BM02',
                            dedupeKey: `bm02-approved:${submissionId}`,
                        }, 'batchApproveBM02Applications');
                    }
                }

                succeeded.push({
                    submissionId,
                    registrationId: sub.registrationId,
                });
            } catch (err) {
                failed.push({
                    submissionId,
                    registrationId: sub.registrationId,
                    code: err?.code || null,
                    message: err?.message || 'Lỗi xử lý hồ sơ.',
                });
            }
        }

        if (succeeded.length === 0 && failed.length > 0) {
            return res.status(400).json({
                success: false,
                message: failed[0].message,
                data: { succeeded, failed },
            });
        }

        const messageText = failed.length === 0
            ? `Đã ký xác nhận và chấp thuận thành công ${succeeded.length} đơn đăng ký đề tài.`
            : `Đã xử lý ${succeeded.length} hồ sơ thành công, ${failed.length} hồ sơ không thành công.`;

        return res.json({
            success: true,
            message: messageText,
            data: { succeeded, failed },
        });
    } catch (error) {
        if (handleWorkflowError(res, error)) return;
        next(error);
    }
};

module.exports = {
    submitBM02Application,
    requestBM02Revision,
    resubmitBM02Application,
    approveBM02Application,
    batchApproveBM02Applications,
    advisorSignBM02Application,
    departmentSignBM02Application,
    getBM02VerificationController,
    listTopicDecisionsController,
    getTopicDecisionByIdController,
    exportTopicDecisionDocxController,
    createTopicDecisionController,
    updateDraftTopicDecisionController,
    deleteDraftTopicDecisionController,
    publishTopicDecisionController,
    attachTopicDecisionSignedPdfController,
};
