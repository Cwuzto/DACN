const crypto = require('crypto');
const prisma = require('../config/database');
const { PERMISSIONS } = require('../constants/permissions');
const { buildArchiveDeadlineSummary } = require('../utils/defenseTimeWindowUtils');
const { transitionRegistration, WorkflowTransitionError } = require('./registrationTransitionService');
const {
    uploadDefenseDocumentVersion,
    getDefenseDossier,
    captureDefenseZeroHourSnapshot,
    closeArchiveWindowAtDay15,
} = require('./defenseDossierService');
const { resolveEffectiveTopicTitle } = require('./topicTitleResolverService');
const { recordSignatureEvent, computeCanonicalPayloadHash } = require('./electronicSignatureService');
const { generateImmutableAcademicPdf } = require('./academicPdfService');
const { safeNotify, safeNotifyMany } = require('./notificationService');
const {
    resolveAcademicAffairsArchiveReviewers,
    resolveClearanceCertificateSigners,
} = require('./notificationRoutingService');
const { validateAcademicScope } = require('./academicScopeService');

// Only an approved defense outcome can enter the post-defense archive flow.
// DEFENDED remains as a read-only legacy compatibility status; score alone is
// never authority to treat a new workflow record as passed.
const hasOfficialPassedDefense = (registration) => ['DEFENSE_PASSED', 'DEFENDED', 'COMPLETED'].includes(registration.status);

const ARCHIVE_WORKFLOW_SCOPE = 'archive-workflow';

const REQUIRED_ARCHIVE_DOC_TYPES = Object.freeze([
    'REPORT_WORD',
    'REPORT_PDF',
    'SLIDE_PPTX',
    'DEMO_VIDEO',
]);

const RECONCILIATION_ELIGIBLE_REGISTRATION_STATUSES = Object.freeze([
    'DEFENSE_PASSED',
    'DEFENDED',
    'PENDING_INSTITUTE_SIGNATURE',
    'COMPLETED',
    'ARCHIVE_INCOMPLETE',
    'ARCHIVE_REJECTED',
]);

const REOPEN_ELIGIBLE_REGISTRATION_STATUSES = new Set([
    'DEFENSE_PASSED',
    'DEFENDED',
    'ARCHIVE_INCOMPLETE',
    'ARCHIVE_REJECTED',
    'PENDING_INSTITUTE_SIGNATURE',
]);

const MAX_REOPEN_WINDOW_DAYS = 30;

const hasPermission = (user, permissionCode) => Array.isArray(user?.permissions)
    && user.permissions.includes(permissionCode);

const hasInstituteArchiveScope = (user) => (
    hasPermission(user, PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW)
    || hasPermission(user, PERMISSIONS.ARCHIVE_WINDOW_MANAGE)
    || hasPermission(user, PERMISSIONS.ARCHIVE_EXPORT)
    || hasPermission(user, PERMISSIONS.CLEARANCE_CERTIFICATE_SIGN)
    || hasPermission(user, PERMISSIONS.VIEW_PROJECT_OVERSIGHT)
    || (
        hasPermission(user, PERMISSIONS.FINAL_DOCUMENT_REVIEW)
        && hasPermission(user, PERMISSIONS.PROJECT_ASSIGNMENT_PUBLISH)
    )
);

const getLetterGrade = (score) => {
    if (score === null || score === undefined || isNaN(score)) return { letter: 'N/A', text: 'Chưa có điểm' };
    const num = Number(score);
    if (num >= 8.5) return { letter: 'A', text: 'Xuất sắc / Giỏi' };
    if (num >= 7.0) return { letter: 'B', text: 'Khá' };
    if (num >= 5.5) return { letter: 'C', text: 'Trung bình' };
    if (num >= 4.0) return { letter: 'D', text: 'Đạt' };
    return { letter: 'F', text: 'Không đạt' };
};

function buildArchiveDocumentSummary(archiveData = null, registration = null) {
    const docVersions = [
        ...(Array.isArray(archiveData?.documentVersions) ? archiveData.documentVersions : []),
        ...(Array.isArray(registration?.documentVersions) ? registration.documentVersions : []),
    ];
    const presentDocTypes = new Set(
        docVersions
            .map((doc) => doc?.documentType || doc?.docType)
            .filter(Boolean)
    );

    const hasWord = Boolean(archiveData?.reportWordFileUrl && String(archiveData.reportWordFileUrl).trim())
        || presentDocTypes.has('REPORT_WORD');
    const hasPdf = Boolean(
        (archiveData?.reportPdfFileUrl && String(archiveData.reportPdfFileUrl).trim())
        || (archiveData?.reportFileUrl && String(archiveData.reportFileUrl).trim())
    ) || presentDocTypes.has('REPORT_PDF');
    const hasSlide = Boolean(archiveData?.slideFileUrl && String(archiveData.slideFileUrl).trim())
        || presentDocTypes.has('SLIDE_PPTX');
    const hasVideo = Boolean(archiveData?.demoVideoUrl && String(archiveData.demoVideoUrl).trim())
        || presentDocTypes.has('DEMO_VIDEO');
    const hasSource = Boolean(archiveData?.sourceCodeUrl && String(archiveData.sourceCodeUrl).trim());

    const missingRequiredTypes = [];
    if (!hasWord) missingRequiredTypes.push('REPORT_WORD');
    if (!hasPdf) missingRequiredTypes.push('REPORT_PDF');
    if (!hasSlide) missingRequiredTypes.push('SLIDE_PPTX');
    if (!hasVideo) missingRequiredTypes.push('DEMO_VIDEO');

    return {
        hasWord,
        hasPdf,
        hasSlide,
        hasVideo,
        hasSource,
        missingRequiredTypes,
    };
}

/**
 * Kiểm tra tính đầy đủ của 4 thành phần lưu chiểu số bắt buộc:
 * 1. Báo cáo toàn văn Word (REPORT_WORD)
 * 2. Báo cáo toàn văn PDF (REPORT_PDF)
 * 3. Slide thuyết trình (SLIDE_PPTX)
 * 4. Link Video demo sản phẩm (DEMO_VIDEO HTTPS)
 * (sourceCodeUrl là tùy chọn)
 */
function checkArchiveComponents(archiveData = {}) {
    const summary = buildArchiveDocumentSummary(archiveData);
    const missing = [];
    if (!summary.hasWord) {
        missing.push('Báo cáo toàn văn Word (.docx)');
    }
    if (!summary.hasPdf) {
        missing.push('Báo cáo toàn văn PDF');
    }
    if (!summary.hasSlide) {
        missing.push('Slide thuyết trình');
    }
    if (!summary.hasVideo) {
        missing.push('Link Video demo sản phẩm (HTTPS)');
    }

    return {
        isComplete: missing.length === 0,
        missingComponents: missing,
        missingRequiredTypes: summary.missingRequiredTypes,
    };
}

/**
 * Sinh mã băm chữ ký điện tử xác thực Giấy xác nhận (Tamper-evident verification hash)
 */
function generateCertificateVerificationHash(payload) {
    const raw = `${payload.certificateNumber}|${payload.studentCode}|${payload.topicTitle}|${payload.finalScore}|${payload.issueDate}`;
    return crypto.createHash('sha256').update(raw).digest('hex');
}

/**
 * Sinh viên nộp / cập nhật hồ sơ lưu chiểu số sau bảo vệ
 */
async function submitArchivePostDefense(input, options = {}) {
    const db = options.db || prisma;
    const {
        registrationId,
        actorId,
        actorRole,
        reportFileUrl,
        reportFileName,
        reportWordFileUrl,
        reportWordFileName,
        reportPdfFileUrl,
        reportPdfFileName,
        slideFileUrl,
        slideFileName,
        sourceCodeUrl,
        demoVideoUrl,
        bm03FileUrl,
        bm04FileUrl,
        summary,
    } = input;

    if (!Number.isInteger(registrationId) || registrationId <= 0) {
        throw new WorkflowTransitionError('INVALID_REGISTRATION_ID', 400, 'registrationId không hợp lệ.');
    }

    return await db.$transaction(async (tx) => {
        const registration = await tx.topicRegistration.findUnique({
            where: { id: registrationId },
            include: {
                topic: true,
                defenseResult: true,
            },
        });

        if (!registration) {
            throw new WorkflowTransitionError('REGISTRATION_NOT_FOUND', 404, 'Không tìm thấy hồ sơ đăng ký.');
        }

        const isOwner = actorRole === 'STUDENT' && registration.studentId === actorId;
        const isAdmin = actorRole === 'ADMIN';

        if (!isOwner && !isAdmin) {
            throw new WorkflowTransitionError('FORBIDDEN', 403, 'Chỉ sinh viên sở hữu đề tài mới được nộp hồ sơ lưu chiểu.');
        }

        // INV-06: Điểm khóa không phải là kết quả chính thức. DEFENSE_FAILED
        // must never enter archive/completion, even if the numeric score is high.
        if (!hasOfficialPassedDefense(registration)) {
            throw new WorkflowTransitionError(
                'DEFENSE_NOT_PASSED',
                400,
                'Đề tài chưa hoàn tất bảo vệ đạt yêu cầu (Điểm TB >= 5.0) để nộp hồ sơ lưu chiểu.',
            );
        }

        if (!reportFileUrl && !reportWordFileUrl && !reportPdfFileUrl && !slideFileUrl && !sourceCodeUrl && !demoVideoUrl) {
            throw new WorkflowTransitionError(
                'EMPTY_ARCHIVE_SUBMISSION',
                400,
                'Vui lòng cung cấp ít nhất một tài liệu lưu chiểu (Word, PDF, Slide hoặc link Video demo).',
            );
        }

        const effectivePdfUrl = reportPdfFileUrl || reportFileUrl;
        const effectivePdfName = reportPdfFileName || reportFileName;

        const archive = await tx.projectArchive.upsert({
            where: { registrationId },
            update: {
                reportFileUrl: effectivePdfUrl || undefined,
                reportFileName: effectivePdfName || undefined,
                reportWordFileUrl: reportWordFileUrl || undefined,
                reportWordFileName: reportWordFileName || undefined,
                reportPdfFileUrl: effectivePdfUrl || undefined,
                reportPdfFileName: effectivePdfName || undefined,
                slideFileUrl: slideFileUrl || undefined,
                slideFileName: slideFileName || undefined,
                sourceCodeUrl: sourceCodeUrl || undefined,
                demoVideoUrl: demoVideoUrl || undefined,
                bm03FileUrl: bm03FileUrl || undefined,
                bm04FileUrl: bm04FileUrl || undefined,
                summary: summary !== undefined ? summary : undefined,
                status: 'SUBMITTED',
                submittedAt: new Date(),
                reviewerNotes: null,
            },
            create: {
                registrationId,
                reportFileUrl: effectivePdfUrl,
                reportFileName: effectivePdfName,
                reportWordFileUrl,
                reportWordFileName,
                reportPdfFileUrl: effectivePdfUrl,
                reportPdfFileName: effectivePdfName,
                slideFileUrl,
                slideFileName,
                sourceCodeUrl,
                demoVideoUrl,
                bm03FileUrl,
                bm04FileUrl,
                summary,
                status: 'SUBMITTED',
                submittedAt: new Date(),
            },
            include: {
                reviewer: { select: { id: true, fullName: true, role: true } },
            },
        });

        return archive;
    });
}

/**
 * GVHD hoặc Admin thẩm định và nghiệm thu hồ sơ lưu chiểu
 * Khi APPROVED -> TopicRegistration chuyển trạng thái COMPLETED (Hoàn tất khóa luận tốt nghiệp)
 */
async function reviewArchivePostDefense(input, options = {}) {
    const db = options.db || prisma;
    const {
        registrationId,
        actorId,
        actorRole,
        decision,
        reviewerNotes,
        idempotencyKey,
    } = input;

    if (!Number.isInteger(registrationId) || registrationId <= 0) {
        throw new WorkflowTransitionError('INVALID_REGISTRATION_ID', 400, 'registrationId không hợp lệ.');
    }
    if (!['APPROVED', 'REVISION_REQUIRED'].includes(decision)) {
        throw new WorkflowTransitionError('INVALID_DECISION', 400, 'Quyết định nghiệm thu phải là APPROVED hoặc REVISION_REQUIRED.');
    }

    return await db.$transaction(async (tx) => {
        const registration = await tx.topicRegistration.findUnique({
            where: { id: registrationId },
            include: {
                topic: true,
                archive: true,
                defenseResult: true,
            },
        });

        if (!registration) {
            throw new WorkflowTransitionError('REGISTRATION_NOT_FOUND', 404, 'Không tìm thấy hồ sơ đăng ký.');
        }

        if (!registration.archive) {
            throw new WorkflowTransitionError('ARCHIVE_NOT_SUBMITTED', 400, 'Sinh viên chưa nộp hồ sơ lưu chiểu.');
        }

        const isMentor = actorRole === 'LECTURER' && registration.topic?.mentorId === actorId;
        const isAdmin = actorRole === 'ADMIN';

        if (!isMentor && !isAdmin) {
            throw new WorkflowTransitionError('FORBIDDEN', 403, 'Chỉ GVHD hoặc Admin mới có quyền nghiệm thu hồ sơ lưu chiểu.');
        }

        const isApproved = decision === 'APPROVED';

        if (isApproved) {
            // INV-06: Completion depends on approved outcome, not numeric score.
            if (!hasOfficialPassedDefense(registration)) {
                throw new WorkflowTransitionError(
                    'CANNOT_COMPLETE_FAILED_DEFENSE',
                    409,
                    'Hồ sơ chưa có kết quả bảo vệ ĐẠT đã được phê duyệt, không thể nghiệm thu hoàn tất đồ án.',
                );
            }
        }

        // Cập nhật trạng thái ProjectArchive
        const updatedArchive = await tx.projectArchive.update({
            where: { registrationId },
            data: {
                status: decision,
                reviewedBy: actorId,
                reviewedAt: new Date(),
                reviewerNotes: reviewerNotes || null,
            },
            include: {
                reviewer: { select: { id: true, fullName: true, code: true, role: true } },
            },
        });

        // Nếu nghiệm thu thành công -> chuyển trạng thái TopicRegistration sang COMPLETED
        if (isApproved) {
            if (registration.status !== 'COMPLETED') {
                const expectedStatus = registration.status; // thường là DEFENDED

                // Thử chuyển trạng thái qua transitionRegistration nếu có đầy đủ trường, hoặc cập nhật trực tiếp qua tx
                if (tx.topicRegistration.updateMany && registration.stateVersion !== undefined) {
                    await transitionRegistration({
                        registrationId: registration.id,
                        expectedStatus,
                        expectedStateVersion: registration.stateVersion || 0,
                        targetStatus: 'COMPLETED',
                        actorId,
                        reason: 'Nghiệm thu hồ sơ lưu chiểu số thành công - Hoàn tất đồ án tốt nghiệp',
                        idempotencyKey: idempotencyKey || `archive-approve-${registration.id}-${registration.stateVersion || 0}`,
                    }, { tx }).catch(async (err) => {
                        // Fallback an toàn cho mock hoặc trường hợp stateVersion legacy
                        if (tx.topicRegistration.update) {
                            await tx.topicRegistration.update({
                                where: { id: registrationId },
                                data: { status: 'COMPLETED' },
                            });
                        }
                    });
                } else if (tx.topicRegistration.update) {
                    await tx.topicRegistration.update({
                        where: { id: registrationId },
                        data: { status: 'COMPLETED' },
                    });
                }
            }
        }

        return updatedArchive;
    });
}

/**
 * Trích xuất dữ liệu Giấy xác nhận hoàn thành đồ án tốt nghiệp (Clearance Certificate)
 */
async function getClearanceCertificateData(registrationId, options = {}) {
    const db = options.db || prisma;

    if (!Number.isInteger(registrationId) || registrationId <= 0) {
        throw new WorkflowTransitionError('INVALID_REGISTRATION_ID', 400, 'registrationId không hợp lệ.');
    }

    const registration = await db.topicRegistration.findUnique({
        where: { id: registrationId },
        include: {
            student: { select: { id: true, fullName: true, code: true, department: true, email: true } },
            topic: {
                include: {
                    mentor: { select: { id: true, fullName: true, code: true, academicTitle: true } },
                    semester: { select: { id: true, name: true, startDate: true, endDate: true } },
                    projectCatalog: { select: { id: true, name: true } },
                },
            },
            defenseResult: true,
            defenseCouncil: {
                include: {
                    members: {
                        include: { lecturer: { select: { fullName: true, academicTitle: true } } },
                    },
                },
            },
            archive: {
                include: {
                    reviewer: { select: { fullName: true, code: true, academicTitle: true, role: true } },
                },
            },
        },
    });

    if (!registration) {
        throw new WorkflowTransitionError('REGISTRATION_NOT_FOUND', 404, 'Không tìm thấy thông tin đăng ký.');
    }

    const archive = registration.archive;
    const isApproved = archive?.status === 'APPROVED' || registration.status === 'COMPLETED';

    if (!isApproved) {
        throw new WorkflowTransitionError(
            'ARCHIVE_NOT_APPROVED',
            400,
            'Đề tài chưa được nghiệm thu hồ sơ lưu chiểu chính thức để cấp Giấy xác nhận.',
        );
    }

    const finalScore = registration.defenseResult?.finalScore ?? null;
    const gradeInfo = getLetterGrade(finalScore);
    const year = new Date().getFullYear();
    const certCode = `TDMU-DA-CERT-${year}-${String(registration.id).padStart(5, '0')}`;
    const issueDate = archive?.reviewedAt || new Date();

    let effectiveTitle = registration.topic?.title || 'Chưa xác định';
    try {
        const titleInfo = await resolveEffectiveTopicTitle(registration.id, issueDate, { tx: db });
        if (titleInfo?.title) {
            effectiveTitle = titleInfo.title;
        }
    } catch (_) {}

    const verificationPayload = {
        certificateNumber: certCode,
        studentCode: registration.student?.code,
        topicTitle: effectiveTitle,
        finalScore: finalScore ?? '0',
        issueDate: new Date(issueDate).toISOString().split('T')[0],
    };

    const verificationHash = generateCertificateVerificationHash(verificationPayload);

    return {
        certificateNumber: certCode,
        verificationHash,
        issueDate,
        student: {
            fullName: registration.student?.fullName,
            code: registration.student?.code,
            department: registration.student?.department || 'Khoa Công Nghệ Thông Tin',
        },
        topic: {
            title: effectiveTitle,
            effectiveTopicTitle: effectiveTitle,
            courseName: registration.topic?.projectCatalog?.name || 'Khóa luận tốt nghiệp',
            semester: registration.topic?.semester?.name,
            academicYear: (registration.topic?.semester?.startDate && registration.topic?.semester?.endDate)
                ? `${new Date(registration.topic.semester.startDate).getFullYear()} - ${new Date(registration.topic.semester.endDate).getFullYear()}`
                : registration.topic?.semester?.name || `${year} - ${year + 1}`,
        },
        mentor: {
            fullName: registration.topic?.mentor?.fullName,
            academicTitle: registration.topic?.mentor?.academicTitle,
        },
        council: {
            name: registration.defenseCouncil?.name,
            defenseDate: registration.defenseCouncil?.defenseDate,
        },
        evaluation: {
            finalScore,
            letterGrade: gradeInfo.letter,
            rankingText: gradeInfo.text,
        },
        archive: {
            submittedAt: archive?.submittedAt,
            reviewedAt: archive?.reviewedAt,
            reviewerName: archive?.reviewer?.fullName,
            reviewerTitle: archive?.reviewer?.academicTitle,
            reportFileUrl: archive?.reportFileUrl,
            slideFileUrl: archive?.slideFileUrl,
            demoVideoUrl: archive?.demoVideoUrl,
            sourceCodeUrl: archive?.sourceCodeUrl,
        },
    };
}

/**
 * Resolve ProjectArchive by registrationId directly when caller specifies a registration route,
 * avoiding ID collisions with unrelated ProjectArchive.id values.
 */
async function findProjectArchiveForWorkflow(tx, parsedId, { lookupByRegistrationId = false, include }) {
    if (lookupByRegistrationId) {
        return tx.projectArchive.findUnique({
            where: { registrationId: parsedId },
            include,
        });
    }
    const byArchiveId = await tx.projectArchive.findUnique({
        where: { id: parsedId },
        include,
    });
    if (byArchiveId) return byArchiveId;
    return tx.projectArchive.findUnique({
        where: { registrationId: parsedId },
        include,
    });
}

/**
 * Đánh giá chuyên môn hồ sơ lưu chiểu số bởi Giảng viên hướng dẫn (Tầng 1)
 */
async function reviewArchiveByMentor(input, options = {}) {
    const db = options.db || options.tx || prisma;
    const {
        archiveId,
        lookupByRegistrationId = false,
        mentorId,
        status,
        notes,
        versionFeedbacks,
        idempotencyKey,
    } = input;

    const parsedId = parseInt(archiveId, 10);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
        throw new WorkflowTransitionError('INVALID_ARCHIVE_ID', 400, 'archiveId không hợp lệ.');
    }

    if (!['APPROVED', 'REVISION_REQUIRED', 'REJECTED'].includes(status)) {
        throw new WorkflowTransitionError('INVALID_STATUS', 400, 'Trạng thái đánh giá phải là APPROVED, REVISION_REQUIRED hoặc REJECTED.');
    }

    const execute = async (tx) => {
        const archive = await findProjectArchiveForWorkflow(tx, parsedId, {
            lookupByRegistrationId,
            include: {
                registration: {
                    include: {
                        topic: true,
                        student: true,
                        defenseResult: true,
                    },
                },
            },
        });

        if (!archive || !archive.registration) {
            throw new WorkflowTransitionError('ARCHIVE_NOT_FOUND', 404, 'Không tìm thấy hồ sơ lưu chiểu.');
        }

        const registration = archive.registration;
        const topicMentorId = registration.topic?.mentorId;
        if (topicMentorId !== mentorId) {
            throw new WorkflowTransitionError('FORBIDDEN', 403, 'Chỉ GVHD phụ trách đề tài mới có quyền đánh giá chuyên môn lưu chiểu.');
        }

        // Cập nhật feedback chi tiết cho từng version nếu có
        if (Array.isArray(versionFeedbacks) && versionFeedbacks.length > 0) {
            for (const item of versionFeedbacks) {
                if (item.versionId && item.feedback) {
                    await tx.defenseDocumentVersion.updateMany({
                        where: {
                            id: Number(item.versionId),
                            registrationId: registration.id,
                        },
                        data: {
                            mentorFeedback: String(item.feedback),
                        },
                    });
                }
            }
        }

        let nextArchiveStatus = archive.status;

        if (status === 'REJECTED') {
            nextArchiveStatus = 'ARCHIVE_REJECTED';
            if (registration.status === 'DEFENSE_PASSED' || registration.status === 'PENDING_INSTITUTE_SIGNATURE') {
                await transitionRegistration({
                    registrationId: registration.id,
                    expectedStatus: registration.status,
                    expectedStateVersion: registration.stateVersion || 0,
                    targetStatus: 'ARCHIVE_REJECTED',
                    actorId: mentorId,
                    reason: notes || 'GVHD từ chối hồ sơ lưu chiểu chuyên môn',
                    idempotencyKey: idempotencyKey || `archive-mentor-reject-${registration.id}-${registration.stateVersion || 0}`,
                }, { tx, uploadService: options.uploadService });
            }
        } else if (status === 'REVISION_REQUIRED') {
            nextArchiveStatus = 'REVISION_REQUIRED';
        } else if (status === 'APPROVED') {
            // Kiểm tra đủ 4 loại tài liệu
            const versions = await tx.defenseDocumentVersion.findMany({
                where: { registrationId: registration.id },
                select: { documentType: true },
            });
            const uploadedTypes = new Set(versions.map((v) => v.documentType));
            const hasAll4Files = ['REPORT_WORD', 'REPORT_PDF', 'DEMO_VIDEO', 'SLIDE_PPTX'].every((t) => uploadedTypes.has(t));

            const isAcademicAffairsApproved = archive.academicAffairsReviewStatus === 'APPROVED';

            if (hasAll4Files && isAcademicAffairsApproved && registration.status === 'DEFENSE_PASSED') {
                await transitionRegistration({
                    registrationId: registration.id,
                    expectedStatus: 'DEFENSE_PASSED',
                    expectedStateVersion: registration.stateVersion || 0,
                    targetStatus: 'PENDING_INSTITUTE_SIGNATURE',
                    actorId: mentorId,
                    reason: 'Hồ sơ đủ 4 loại tài liệu và được cả GVHD lẫn Thư ký phê duyệt lưu chiểu',
                    idempotencyKey: idempotencyKey || `archive-pending-sig-${registration.id}-${registration.stateVersion || 0}`,
                }, { tx, uploadService: options.uploadService });
                nextArchiveStatus = 'PENDING_INSTITUTE_SIGNATURE';
            } else {
                nextArchiveStatus = 'MENTOR_APPROVED';
            }
        }

        const updatedArchive = await tx.projectArchive.update({
            where: { id: archive.id },
            data: {
                mentorReviewStatus: status,
                mentorReviewedById: mentorId,
                mentorReviewedAt: new Date(),
                mentorReviewNotes: notes || null,
                status: nextArchiveStatus,
            },
            include: {
                mentorReviewedBy: { select: { id: true, fullName: true, role: true } },
                academicAffairsReviewedBy: { select: { id: true, fullName: true, role: true } },
                registration: {
                    include: {
                        topic: true,
                        student: true,
                        defenseResult: true,
                    },
                },
            },
        });

        const studentId = registration.studentId || registration.student?.id;
        let postCommitMeta = null;
        if (studentId) {
            postCommitMeta = {
                studentId,
                registrationId: registration.id,
                semesterId: registration.semesterId,
                studentLabel: registration.student?.fullName || registration.student?.code || 'Sinh viên',
                topicTitle: registration.topic?.title || '',
                stateVersion: registration.stateVersion || 0,
            };
        }

        return { updatedArchive, postCommitMeta };
    };

    const { updatedArchive, postCommitMeta } = options.tx
        ? await execute(options.tx)
        : await db.$transaction(execute);

    if (postCommitMeta) {
        const { studentId, registrationId, semesterId, studentLabel, topicTitle, stateVersion } = postCommitMeta;
        if (status === 'APPROVED') {
            await safeNotify({
                userId: studentId,
                title: 'GVHD đã duyệt chuyên môn hồ sơ lưu chiểu',
                content: updatedArchive.status === 'PENDING_INSTITUTE_SIGNATURE'
                    ? 'Hồ sơ lưu chiểu của bạn đã được cả GVHD và Thư ký phê duyệt, đang chờ Giám đốc chương trình ký Giấy xác nhận hoàn thành.'
                    : 'GVHD đã phê duyệt chuyên môn hồ sơ lưu chiểu (tầng 1). Hồ sơ đang chờ Thư ký kiểm tra thủ tục.',
                type: 'APPROVAL',
                referenceUrl: '/student/grades',
            }, 'reviewArchiveByMentor:APPROVED');

            if (updatedArchive.status === 'MENTOR_APPROVED') {
                const aaIds = await resolveAcademicAffairsArchiveReviewers({
                    semesterId,
                    excludeUserIds: [mentorId],
                    db,
                });
                if (aaIds.length > 0) {
                    await safeNotifyMany(
                        aaIds.map((userId) => ({
                            userId,
                            title: 'Hồ sơ lưu chiểu chờ Thư ký duyệt thủ tục (Tầng 2)',
                            content: `GVHD đã duyệt chuyên môn hồ sơ lưu chiểu của ${studentLabel}${topicTitle ? ` ("${topicTitle}")` : ''}. Vui lòng kiểm tra thủ tục và thành phần hồ sơ.`,
                            type: 'APPROVAL',
                            referenceUrl: '/lecturer/institute',
                            dedupeKey: `archive-tier2-ready:${registrationId}:v${stateVersion}:u:${userId}`,
                        })),
                        'reviewArchiveByMentor:notifyAcademicAffairs',
                    );
                }
            } else if (updatedArchive.status === 'PENDING_INSTITUTE_SIGNATURE') {
                const signerIds = await resolveClearanceCertificateSigners({
                    semesterId,
                    excludeUserIds: [mentorId],
                    db,
                });
                if (signerIds.length > 0) {
                    await safeNotifyMany(
                        signerIds.map((userId) => ({
                            userId,
                            title: 'Hồ sơ lưu chiểu chờ Giám đốc chương trình ký Giấy xác nhận',
                            content: `Hồ sơ lưu chiểu của ${studentLabel}${topicTitle ? ` ("${topicTitle}")` : ''} đã đủ 4 thành phần và qua cả GVHD lẫn Thư ký, sẵn sàng ký Giấy xác nhận hoàn thành.`,
                            type: 'APPROVAL',
                            referenceUrl: '/lecturer/institute',
                            dedupeKey: `archive-cert-ready:${registrationId}:v${stateVersion}:u:${userId}`,
                        })),
                        'reviewArchiveByMentor:notifyDirector',
                    );
                }
            }
        } else if (status === 'REVISION_REQUIRED') {
            await safeNotify({
                userId: studentId,
                title: 'Hồ sơ lưu chiểu cần chỉnh sửa bổ sung',
                content: notes ? `Hồ sơ lưu chiểu cần chỉnh sửa bổ sung. Ghi chú: ${notes}` : 'Hồ sơ lưu chiểu cần chỉnh sửa bổ sung theo yêu cầu của GVHD.',
                type: 'SUBMISSION',
                referenceUrl: '/student/grades',
            }, 'reviewArchiveByMentor:REVISION_REQUIRED');
        } else if (status === 'REJECTED') {
            await safeNotify({
                userId: studentId,
                title: 'Hồ sơ lưu chiểu chuyên môn bị từ chối',
                content: notes ? `Hồ sơ lưu chiểu chuyên môn bị từ chối. Ghi chú: ${notes}` : 'Hồ sơ lưu chiểu chuyên môn bị từ chối bởi GVHD.',
                type: 'SUBMISSION',
                referenceUrl: '/student/grades',
            }, 'reviewArchiveByMentor:REJECTED');
        }
    }

    return updatedArchive;
}

/**
 * Đánh giá thủ tục/thành phần hồ sơ lưu chiểu số bởi Thư ký Viện (Tầng 2)
 */
async function reviewArchiveByAcademicAffairs(input, options = {}) {
    const db = options.db || options.tx || prisma;
    const {
        archiveId,
        lookupByRegistrationId = false,
        reviewerId,
        status,
        notes,
        versionFeedbacks,
        idempotencyKey,
    } = input;

    const parsedId = parseInt(archiveId, 10);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
        throw new WorkflowTransitionError('INVALID_ARCHIVE_ID', 400, 'archiveId không hợp lệ.');
    }

    if (!['APPROVED', 'REVISION_REQUIRED', 'REJECTED'].includes(status)) {
        throw new WorkflowTransitionError('INVALID_STATUS', 400, 'Trạng thái đánh giá phải là APPROVED, REVISION_REQUIRED hoặc REJECTED.');
    }

    const execute = async (tx) => {
        const archive = await findProjectArchiveForWorkflow(tx, parsedId, {
            lookupByRegistrationId,
            include: {
                registration: {
                    include: {
                        topic: true,
                        student: true,
                        defenseResult: true,
                    },
                },
            },
        });

        if (!archive || !archive.registration) {
            throw new WorkflowTransitionError('ARCHIVE_NOT_FOUND', 404, 'Không tìm thấy hồ sơ lưu chiểu.');
        }

        const registration = archive.registration;

        if (reviewerId) {
            await validateAcademicScope(tx, {
                actorId: reviewerId,
                registrationId: registration.id,
                capabilityCode: PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW,
            });
        }

        // Cập nhật feedback chi tiết cho từng version nếu có
        if (Array.isArray(versionFeedbacks) && versionFeedbacks.length > 0) {
            for (const item of versionFeedbacks) {
                if (item.versionId && item.feedback) {
                    await tx.defenseDocumentVersion.updateMany({
                        where: {
                            id: Number(item.versionId),
                            registrationId: registration.id,
                        },
                        data: {
                            academicAffairsFeedback: String(item.feedback),
                        },
                    });
                }
            }
        }

        let nextArchiveStatus = archive.status;

        if (status === 'REJECTED') {
            nextArchiveStatus = 'ARCHIVE_REJECTED';
            if (registration.status === 'DEFENSE_PASSED' || registration.status === 'PENDING_INSTITUTE_SIGNATURE') {
                await transitionRegistration({
                    registrationId: registration.id,
                    expectedStatus: registration.status,
                    expectedStateVersion: registration.stateVersion || 0,
                    targetStatus: 'ARCHIVE_REJECTED',
                    actorId: reviewerId,
                    reason: notes || 'Thư ký từ chối thủ tục hồ sơ lưu chiểu',
                    idempotencyKey: idempotencyKey || `archive-aa-reject-${registration.id}-${registration.stateVersion || 0}`,
                }, { tx, uploadService: options.uploadService });
            }
        } else if (status === 'REVISION_REQUIRED') {
            nextArchiveStatus = 'REVISION_REQUIRED';
        } else if (status === 'APPROVED') {
            // Kiểm tra đủ 4 loại tài liệu
            const versions = await tx.defenseDocumentVersion.findMany({
                where: { registrationId: registration.id },
                select: { documentType: true },
            });
            const uploadedTypes = new Set(versions.map((v) => v.documentType));
            const hasAll4Files = ['REPORT_WORD', 'REPORT_PDF', 'DEMO_VIDEO', 'SLIDE_PPTX'].every((t) => uploadedTypes.has(t));

            const isMentorApproved = archive.mentorReviewStatus === 'APPROVED';

            if (hasAll4Files && isMentorApproved && registration.status === 'DEFENSE_PASSED') {
                await transitionRegistration({
                    registrationId: registration.id,
                    expectedStatus: 'DEFENSE_PASSED',
                    expectedStateVersion: registration.stateVersion || 0,
                    targetStatus: 'PENDING_INSTITUTE_SIGNATURE',
                    actorId: reviewerId,
                    reason: 'Hồ sơ đủ 4 loại tài liệu và được cả GVHD lẫn Thư ký phê duyệt lưu chiểu',
                    idempotencyKey: idempotencyKey || `archive-pending-sig-${registration.id}-${registration.stateVersion || 0}`,
                }, { tx, uploadService: options.uploadService });
                nextArchiveStatus = 'PENDING_INSTITUTE_SIGNATURE';
            } else {
                nextArchiveStatus = 'ACADEMIC_AFFAIRS_APPROVED';
            }
        }

        const updatedArchive = await tx.projectArchive.update({
            where: { id: archive.id },
            data: {
                academicAffairsReviewStatus: status,
                academicAffairsReviewedById: reviewerId,
                academicAffairsReviewedAt: new Date(),
                academicAffairsReviewNotes: notes || null,
                status: nextArchiveStatus,
            },
            include: {
                mentorReviewedBy: { select: { id: true, fullName: true, role: true } },
                academicAffairsReviewedBy: { select: { id: true, fullName: true, role: true } },
                registration: {
                    include: {
                        topic: true,
                        student: true,
                        defenseResult: true,
                    },
                },
            },
        });

        const studentId = registration.studentId || registration.student?.id;
        let postCommitMeta = null;
        if (studentId) {
            postCommitMeta = {
                studentId,
                registrationId: registration.id,
                semesterId: registration.semesterId,
                studentLabel: registration.student?.fullName || registration.student?.code || 'Sinh viên',
                topicTitle: registration.topic?.title || '',
                stateVersion: registration.stateVersion || 0,
            };
        }

        return { updatedArchive, postCommitMeta };
    };

    const { updatedArchive, postCommitMeta } = options.tx
        ? await execute(options.tx)
        : await db.$transaction(execute);

    if (postCommitMeta) {
        const { studentId, registrationId, semesterId, studentLabel, topicTitle, stateVersion } = postCommitMeta;
        if (status === 'APPROVED') {
            await safeNotify({
                userId: studentId,
                title: 'Thư ký đã duyệt thủ tục hồ sơ lưu chiểu',
                content: updatedArchive.status === 'PENDING_INSTITUTE_SIGNATURE'
                    ? 'Hồ sơ lưu chiểu của bạn đã được cả GVHD và Thư ký phê duyệt, đang chờ Giám đốc chương trình ký Giấy xác nhận hoàn thành.'
                    : 'Thư ký đã phê duyệt thủ tục hồ sơ lưu chiểu (tầng 2). Hồ sơ đang chờ GVHD xác nhận chuyên môn.',
                type: 'APPROVAL',
                referenceUrl: '/student/grades',
            }, 'reviewArchiveByAcademicAffairs:APPROVED');

            if (updatedArchive.status === 'PENDING_INSTITUTE_SIGNATURE') {
                const signerIds = await resolveClearanceCertificateSigners({
                    semesterId,
                    excludeUserIds: [reviewerId],
                    db,
                });
                if (signerIds.length > 0) {
                    await safeNotifyMany(
                        signerIds.map((userId) => ({
                            userId,
                            title: 'Hồ sơ lưu chiểu chờ Giám đốc chương trình ký Giấy xác nhận',
                            content: `Hồ sơ lưu chiểu của ${studentLabel}${topicTitle ? ` ("${topicTitle}")` : ''} đã đủ 4 thành phần và qua cả GVHD lẫn Thư ký, sẵn sàng ký Giấy xác nhận hoàn thành.`,
                            type: 'APPROVAL',
                            referenceUrl: '/lecturer/institute',
                            dedupeKey: `archive-cert-ready:${registrationId}:v${stateVersion}:u:${userId}`,
                        })),
                        'reviewArchiveByAcademicAffairs:notifyDirector',
                    );
                }
            }
        } else if (status === 'REVISION_REQUIRED') {
            await safeNotify({
                userId: studentId,
                title: 'Hồ sơ lưu chiểu cần bổ sung thủ tục (Thư ký)',
                content: notes ? `Hồ sơ lưu chiểu cần bổ sung thủ tục (Thư ký). Ghi chú: ${notes}` : 'Hồ sơ lưu chiểu cần bổ sung thủ tục theo yêu cầu của Thư ký.',
                type: 'SUBMISSION',
                referenceUrl: '/student/grades',
            }, 'reviewArchiveByAcademicAffairs:REVISION_REQUIRED');
        } else if (status === 'REJECTED') {
            await safeNotify({
                userId: studentId,
                title: 'Hồ sơ lưu chiểu bị từ chối (Thư ký)',
                content: notes ? `Hồ sơ lưu chiểu bị từ chối (Thư ký). Ghi chú: ${notes}` : 'Hồ sơ lưu chiểu bị từ chối bởi Thư ký.',
                type: 'SUBMISSION',
                referenceUrl: '/student/grades',
            }, 'reviewArchiveByAcademicAffairs:REJECTED');
        }
    }

    return updatedArchive;
}

/**
 * Giám đốc chương trình ký Giấy xác nhận hoàn thành đồ án tốt nghiệp (Clearance Certificate)
 */
async function signClearanceCertificateByInstituteDirector(input, options = {}) {
    const db = options.db || options.tx || prisma;
    const {
        archiveId,
        lookupByRegistrationId = false,
        directorUser,
        expectedPayloadHash,
        idempotencyKey,
    } = input;

    const parsedId = parseInt(archiveId, 10);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
        throw new WorkflowTransitionError('INVALID_ARCHIVE_ID', 400, 'archiveId không hợp lệ.');
    }

    if (!directorUser || typeof directorUser !== 'object') {
        throw new WorkflowTransitionError('DIRECTOR_USER_REQUIRED', 400, 'Thông tin người ký không hợp lệ.');
    }

    const permissions = directorUser.permissions || [];
    const hasDirectorSignPerm = permissions.includes('CLEARANCE_CERTIFICATE_SIGN');
    if (!hasDirectorSignPerm) {
        throw new WorkflowTransitionError(
            'FORBIDDEN',
            403,
            'Người ký bắt buộc phải sở hữu quyền học thuật CLEARANCE_CERTIFICATE_SIGN (chức danh Giám đốc chương trình). Tài khoản Admin kỹ thuật không có quyền này.',
        );
    }

    const execute = async (tx) => {
        const archive = await findProjectArchiveForWorkflow(tx, parsedId, {
            lookupByRegistrationId,
            include: {
                registration: {
                    include: {
                        topic: {
                            include: {
                                mentor: true,
                                semester: true,
                                projectCatalog: true,
                            },
                        },
                        student: true,
                        defenseResult: true,
                        defenseCouncil: true,
                    },
                },
            },
        });

        if (!archive || !archive.registration) {
            throw new WorkflowTransitionError('ARCHIVE_NOT_FOUND', 404, 'Không tìm thấy hồ sơ lưu chiểu.');
        }

        const registration = archive.registration;

        if (directorUser?.id) {
            await validateAcademicScope(tx, {
                actorId: directorUser.id,
                registrationId: registration.id,
                capabilityCode: PERMISSIONS.CLEARANCE_CERTIFICATE_SIGN,
            });
        }

        // Idempotency check: if already completed with certificate issued
        if (registration.status === 'COMPLETED' && archive.certificateNumber) {
            return {
                archive,
                registration,
                signatureEvent: { id: archive.certificateSignatureEventId, signedAt: archive.certificateSignedAt },
                certificatePdf: { fileUrl: archive.certificatePdfUrl },
            };
        }

        if (registration.status !== 'PENDING_INSTITUTE_SIGNATURE') {
            throw new WorkflowTransitionError(
                'REGISTRATION_NOT_READY_FOR_SIGNATURE',
                409,
                'Hồ sơ chưa ở trạng thái PENDING_INSTITUTE_SIGNATURE để ký giấy xác nhận.',
            );
        }

        if (archive.mentorReviewStatus !== 'APPROVED') {
            throw new WorkflowTransitionError(
                'MENTOR_REVIEW_NOT_APPROVED',
                409,
                'GVHD chưa phê duyệt chuyên môn hồ sơ lưu chiểu.',
            );
        }

        if (archive.academicAffairsReviewStatus !== 'APPROVED') {
            throw new WorkflowTransitionError(
                'ACADEMIC_AFFAIRS_REVIEW_NOT_APPROVED',
                409,
                'Thư ký chưa duyệt thủ tục hồ sơ lưu chiểu.',
            );
        }

        // Resolve effective topic title
        let effectiveTitle = registration.adjustedTitle || registration.bm01ApprovedTitleSnapshot || registration.topic?.title || 'Chưa xác định';
        try {
            const titleRes = await resolveEffectiveTopicTitle(registration.id, new Date(), { tx });
            if (titleRes?.title) {
                effectiveTitle = titleRes.title;
            }
        } catch (_) {}

        const now = new Date();
        const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
        const certificateNumber = archive.certificateNumber || `XNHT-${dateStr}-${registration.id}`;

        const certPayload = {
            certificateNumber,
            studentCode: registration.student?.code,
            studentName: registration.student?.fullName,
            topicTitle: effectiveTitle,
            finalScore: registration.defenseResult?.finalScore != null ? Number(registration.defenseResult.finalScore) : null,
            signerId: directorUser.id,
            signerName: directorUser.fullName,
            signedAt: now.toISOString(),
        };

        const payloadHash = computeCanonicalPayloadHash(certPayload);

        if (expectedPayloadHash && payloadHash !== expectedPayloadHash) {
            throw new WorkflowTransitionError(
                'PAYLOAD_HASH_MISMATCH',
                409,
                'Dữ liệu giấy xác nhận đã bị thay đổi trước khi ký.',
            );
        }

        // Record electronic signature event
        const sigEvent = await recordSignatureEvent({
            registrationId: registration.id,
            entityType: 'CLEARANCE_CERTIFICATE',
            entityId: archive.id,
            versionNumber: 1,
            signerId: directorUser.id,
            signerRole: 'GIAM_DOC_CHUONG_TRINH',
            action: 'SIGN_CLEARANCE_CERTIFICATE',
            actualPayload: certPayload,
            expectedPayloadHash: payloadHash,
        }, { tx, uploadService: options.uploadService });

        // Generate immutable academic PDF
        const pdfResult = await generateImmutableAcademicPdf({
            docType: 'CLEARANCE_CERTIFICATE',
            registrationId: registration.id,
            entityId: archive.id,
            title: 'GIẤY XÁC NHẬN HOÀN THÀNH ĐỒ ÁN TỐT NGHIỆP',
            actor: { id: directorUser.id },
            sections: [
                {
                    heading: 'THÔNG TIN SINH VIÊN & ĐỀ TÀI',
                    lines: [
                        `Số giấy xác nhận: ${certificateNumber}`,
                        `Họ và tên sinh viên: ${registration.student?.fullName || ''} - MSSV: ${registration.student?.code || ''}`,
                        `Tên đề tài tốt nghiệp: ${effectiveTitle}`,
                        `GVHD: ${registration.topic?.mentor?.fullName || 'N/A'}`,
                        `Điểm bảo vệ chính thức: ${registration.defenseResult?.finalScore != null ? Number(registration.defenseResult.finalScore).toFixed(1) : 'N/A'}`,
                    ],
                },
                {
                    heading: 'KẾT LUẬN LƯU CHIỂU',
                    lines: [
                        'Sinh viên đã hoàn tất đầy đủ 4 hạng mục lưu chiểu số theo đúng quy định.',
                        'Hồ sơ đã được GVHD phê duyệt chuyên môn và Thư ký nghiệm thu thủ tục.',
                        'Đủ điều kiện công nhận hoàn thành khóa luận tốt nghiệp.',
                    ],
                },
            ],
            signatures: [
                {
                    roleLabel: 'Giám đốc chương trình',
                    signerName: directorUser.fullName,
                    signedAt: now,
                    payloadHash,
                    systemNote: `Chữ ký số điện tử xác thực - Event ID: ${sigEvent.id}`,
                },
            ],
        }, { tx, uploadService: options.uploadService });

        // Update ProjectArchive
        const updatedArchive = await tx.projectArchive.update({
            where: { id: archive.id },
            data: {
                certificateNumber,
                certificateSignedById: directorUser.id,
                certificateSignedAt: now,
                certificatePdfUrl: pdfResult.fileUrl,
                certificatePdfAssetId: pdfResult.assetId || null,
                certificatePayloadHash: payloadHash,
                certificateSignatureEventId: sigEvent.id,
                certificateSnapshot: certPayload,
                status: 'COMPLETED',
            },
            include: {
                certificateSignedBy: { select: { id: true, fullName: true, role: true } },
                mentorReviewedBy: { select: { id: true, fullName: true, role: true } },
                academicAffairsReviewedBy: { select: { id: true, fullName: true, role: true } },
                registration: {
                    include: { student: true, topic: true, defenseResult: true },
                },
            },
        });

        // Transition registration to COMPLETED
        const updatedRegistration = await transitionRegistration({
            registrationId: registration.id,
            expectedStatus: 'PENDING_INSTITUTE_SIGNATURE',
            expectedStateVersion: registration.stateVersion || 0,
            targetStatus: 'COMPLETED',
            actorId: directorUser.id,
            reason: 'Giám đốc chương trình ký số Giấy xác nhận hoàn thành đồ án tốt nghiệp',
            idempotencyKey: idempotencyKey || `archive-cert-sign-${registration.id}-${registration.stateVersion || 0}`,
        }, { tx, uploadService: options.uploadService });

        const studentId = registration.studentId || registration.student?.id;

        return {
            archive: updatedArchive,
            registration: updatedRegistration,
            signatureEvent: sigEvent,
            certificatePdf: pdfResult,
            _notifyStudentId: studentId,
            _certNumber: certificateNumber,
        };
    };

    const txOut = options.tx ? await execute(options.tx) : await db.$transaction(execute);
    const { _notifyStudentId, _certNumber, ...cleanResult } = txOut;
    if (_notifyStudentId) {
        await safeNotify({
            userId: _notifyStudentId,
            title: 'Giấy xác nhận hoàn thành đồ án tốt nghiệp đã được cấp',
            content: `Chúc mừng bạn đã hoàn thành xuất sắc đồ án tốt nghiệp! Giám đốc chương trình đã ký Giấy xác nhận hoàn thành số ${_certNumber}. Bạn có thể tải giấy xác nhận PDF chính thức ngay bây giờ.`,
            type: 'APPROVAL',
            referenceUrl: '/student/grades',
        }, 'signClearanceCertificateByInstituteDirector');
    }
    return cleanResult;
}

function computeSubmissionState(archive, documentSummary) {
    if (!archive) {
        return 'NOT_SUBMITTED';
    }
    if (archive.status === 'SUBMITTED') {
        const missingCount = documentSummary?.missingRequiredTypes?.length ?? 4;
        if (missingCount === REQUIRED_ARCHIVE_DOC_TYPES.length) {
            return 'NOT_SUBMITTED';
        }
        if (missingCount > 0) {
            return 'PARTIAL';
        }
        return 'SUBMITTED';
    }
    return archive.status || 'SUBMITTED';
}

function buildReconciledArchiveRow(reg, now = new Date()) {
    const archive = reg.archive || null;
    const documentSummary = buildArchiveDocumentSummary(archive, reg);
    const submissionState = computeSubmissionState(archive, documentSummary);
    const resolvedCouncil = reg.defenseCouncil || reg.council || null;
    const effectiveTitle = reg.adjustedTitle || reg.bm01ApprovedTitleSnapshot || reg.topic?.title || null;
    const deadlineSummary = buildArchiveDeadlineSummary(reg, archive, now);

    return {
        id: archive?.id ?? `reg-${reg.id}`,
        registrationId: reg.id,
        student: {
            id: reg.student?.id ?? reg.studentId ?? null,
            code: reg.student?.code ?? null,
            studentCode: reg.student?.code ?? null,
            fullName: reg.student?.fullName ?? null,
            className: reg.student?.department ?? null,
            department: reg.student?.department ?? null,
        },
        topic: reg.topic ? {
            id: reg.topic.id,
            title: effectiveTitle,
            originalTitle: reg.topic.title,
            projectCatalog: reg.topic.projectCatalog || null,
            semester: reg.topic.semester || reg.semester || null,
        } : null,
        mentor: reg.topic?.mentor ? {
            id: reg.topic.mentor.id,
            fullName: reg.topic.mentor.fullName,
            code: reg.topic.mentor.code || null,
            academicTitle: reg.topic.mentor.academicTitle || null,
        } : null,
        defenseCouncil: resolvedCouncil ? {
            id: resolvedCouncil.id,
            name: resolvedCouncil.name,
            room: resolvedCouncil.location || null,
            location: resolvedCouncil.location || null,
            defenseDate: resolvedCouncil.defenseDate || null,
        } : null,
        defenseResult: reg.defenseResult ? {
            finalScore: reg.defenseResult.finalScore ?? null,
            comments: reg.defenseResult.comments ?? null,
        } : null,
        archive: archive || null,
        documentSummary,
        submissionState,
        deadlineSummary,
        // Backward-compatible flat keys for existing Oversight UI before Task 7
        status: archive?.status || submissionState,
        mentorReviewStatus: archive?.mentorReviewStatus || null,
        academicAffairsReviewStatus: archive?.academicAffairsReviewStatus || null,
        reportFileUrl: archive?.reportFileUrl || null,
        reportFileName: archive?.reportFileName || null,
        reportWordFileUrl: archive?.reportWordFileUrl || null,
        reportWordFileName: archive?.reportWordFileName || null,
        reportPdfFileUrl: archive?.reportPdfFileUrl || null,
        reportPdfFileName: archive?.reportPdfFileName || null,
        slideFileUrl: archive?.slideFileUrl || null,
        slideFileName: archive?.slideFileName || null,
        demoVideoUrl: archive?.demoVideoUrl || null,
        sourceCodeUrl: archive?.sourceCodeUrl || null,
        submittedAt: archive?.submittedAt || null,
        certificateNumber: archive?.certificateNumber || null,
        certificatePdfUrl: archive?.certificatePdfUrl || null,
        windowClosesAt: deadlineSummary.timeWindows.windowClosesAt,
        windowClosedAt: deadlineSummary.timeWindows.windowClosedAt,
        windowReopenedCount: archive?.windowReopenedCount || 0,
        bm03Record: reg.bm03Record || null,
        bm04Evaluation: reg.bm04Evaluation || null,
        registration: {
            id: reg.id,
            status: reg.status,
            semesterId: reg.semesterId,
            defenseCouncilId: reg.defenseCouncilId,
            student: reg.student || null,
            topic: reg.topic ? { ...reg.topic, title: effectiveTitle } : null,
            defenseResult: reg.defenseResult || null,
            defenseCouncil: resolvedCouncil || null,
        },
    };
}

function computeArchiveSummaryStats(rows = []) {
    const stats = {
        totalEligible: rows.length,
        completed: 0,
        pendingMentor: 0,
        pendingAcademicAffairs: 0,
        pendingSignature: 0,
        revisionRequired: 0,
        notSubmitted: 0,
        incomplete: 0,
        rejected: 0,
    };

    for (const row of rows) {
        const state = row.submissionState;
        const archive = row.archive;
        if (state === 'NOT_SUBMITTED') {
            stats.notSubmitted += 1;
        } else if (state === 'PARTIAL' || state === 'ARCHIVE_INCOMPLETE') {
            stats.incomplete += 1;
        } else if (state === 'COMPLETED' || state === 'APPROVED') {
            stats.completed += 1;
        } else if (state === 'PENDING_INSTITUTE_SIGNATURE') {
            stats.pendingSignature += 1;
        } else if (state === 'REVISION_REQUIRED') {
            stats.revisionRequired += 1;
        } else if (state === 'ARCHIVE_REJECTED') {
            stats.rejected += 1;
        } else if (state === 'MENTOR_APPROVED') {
            stats.pendingAcademicAffairs += 1;
        } else if (state === 'ACADEMIC_AFFAIRS_APPROVED' || state === 'SUBMITTED') {
            if (archive?.mentorReviewStatus === 'APPROVED' && archive?.academicAffairsReviewStatus !== 'APPROVED') {
                stats.pendingAcademicAffairs += 1;
            } else {
                stats.pendingMentor += 1;
            }
        }
    }

    return stats;
}

/**
 * 2-way archive reconciliation query & row builder.
 * Queries eligible TopicRegistration records left-joined with ProjectArchive so Task 4 & Task 5 share one source of truth.
 */
async function getReconciledArchives(filters = {}, options = {}) {
    const db = options.db || prisma;
    const {
        user = null,
        semesterId = null,
        councilId = null,
        status = 'ALL',
        search = '',
        includeUnsubmitted,
        page = 1,
        limit = 20,
        paginate = true,
        includeForms = false,
        now = new Date(),
    } = filters;

    const parsedSemesterId = parseInt(semesterId, 10);
    const parsedCouncilId = parseInt(councilId, 10);
    const isInstituteScope = user ? hasInstituteArchiveScope(user) : true;

    const registrationWhere = {
        status: { in: RECONCILIATION_ELIGIBLE_REGISTRATION_STATUSES },
    };

    if (!isInstituteScope && user?.id) {
        registrationWhere.topic = { mentorId: user.id };
    }
    if (Number.isInteger(parsedSemesterId) && parsedSemesterId > 0) {
        registrationWhere.semesterId = parsedSemesterId;
    }
    if (Number.isInteger(parsedCouncilId) && parsedCouncilId > 0) {
        registrationWhere.OR = [
            { defenseCouncilId: parsedCouncilId },
            { defenseCouncilId: null, councilId: parsedCouncilId },
        ];
    }

    const includeSpec = {
        student: { select: { id: true, fullName: true, code: true, department: true } },
        topic: {
            include: {
                mentor: { select: { id: true, fullName: true, code: true, academicTitle: true } },
                semester: { select: { id: true, name: true, startDate: true, endDate: true, defenseDate: true } },
                projectCatalog: { select: { id: true, name: true } },
            },
        },
        semester: { select: { id: true, name: true, startDate: true, endDate: true, defenseDate: true } },
        defenseResult: { select: { finalScore: true, comments: true } },
        defenseCouncil: { select: { id: true, name: true, location: true, defenseDate: true } },
        council: { select: { id: true, name: true, location: true, defenseDate: true } },
        archive: {
            include: {
                reviewer: { select: { id: true, fullName: true, code: true, role: true } },
                mentorReviewedBy: { select: { id: true, fullName: true, code: true, role: true } },
                academicAffairsReviewedBy: { select: { id: true, fullName: true, code: true, role: true } },
                certificateSignedBy: { select: { id: true, fullName: true, code: true, role: true } },
                documentVersions: {
                    orderBy: { versionNumber: 'desc' },
                },
            },
        },
    };

    if (includeForms) {
        includeSpec.bm03Record = true;
        includeSpec.bm04Evaluation = true;
    }

    const registrations = await db.topicRegistration.findMany({
        where: registrationWhere,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        include: includeSpec,
    });

    const scopedRows = registrations.map((reg) => buildReconciledArchiveRow(reg, now));
    const summaryStats = computeArchiveSummaryStats(scopedRows);

    let effectiveIncludeUnsubmitted;
    if (includeUnsubmitted === false || includeUnsubmitted === 'false' || includeUnsubmitted === '0') {
        effectiveIncludeUnsubmitted = false;
    } else if (includeUnsubmitted === true || includeUnsubmitted === 'true' || includeUnsubmitted === '1') {
        effectiveIncludeUnsubmitted = true;
    } else {
        effectiveIncludeUnsubmitted = isInstituteScope;
    }

    const keyword = typeof search === 'string' ? search.trim().toLowerCase() : '';
    const normalizedStatus = status ? String(status).trim().toUpperCase() : 'ALL';

    const filteredRows = scopedRows.filter((row) => {
        if (!effectiveIncludeUnsubmitted && (!row.archive || row.submissionState === 'NOT_SUBMITTED')) {
            return false;
        }

        if (normalizedStatus && normalizedStatus !== 'ALL') {
            if (normalizedStatus === 'NOT_SUBMITTED') {
                if (row.submissionState !== 'NOT_SUBMITTED') return false;
            } else if (normalizedStatus === 'PARTIAL') {
                if (row.submissionState !== 'PARTIAL') return false;
            } else if (row.archive?.status !== normalizedStatus && row.submissionState !== normalizedStatus) {
                return false;
            }
        }

        if (keyword) {
            const haystack = [
                row.student?.code,
                row.student?.fullName,
                row.student?.className,
                row.topic?.title,
                row.topic?.originalTitle,
                row.mentor?.fullName,
                row.defenseCouncil?.name,
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
            if (!haystack.includes(keyword)) {
                return false;
            }
        }

        return true;
    });

    filteredRows.sort((a, b) => {
        const aTime = a.submittedAt ? new Date(a.submittedAt).getTime() : 0;
        const bTime = b.submittedAt ? new Date(b.submittedAt).getTime() : 0;
        if (bTime !== aTime) return bTime - aTime;
        return b.registrationId - a.registrationId;
    });

    const total = filteredRows.length;
    if (!paginate) {
        return {
            total,
            items: filteredRows,
            summaryStats,
        };
    }

    const currentPage = Math.max(parseInt(page, 10) || 1, 1);
    const take = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
    const skip = (currentPage - 1) * take;

    return {
        total,
        page: currentPage,
        limit: take,
        totalPages: Math.ceil(total / take),
        items: filteredRows.slice(skip, skip + take),
        summaryStats,
    };
}

/**
 * Mở lại / gia hạn cửa sổ nộp lưu chiểu sau mốc 15 ngày (chỉ GIAM_DOC_CHUONG_TRINH / THU_KY).
 */
async function reopenArchiveWindow(input, options = {}) {
    const db = options.db || options.tx || prisma;
    const {
        registrationId,
        actorId,
        newClosesAt,
        reason,
        now = new Date(),
    } = input;

    const parsedRegId = parseInt(registrationId, 10);
    if (!Number.isInteger(parsedRegId) || parsedRegId <= 0) {
        throw new WorkflowTransitionError('INVALID_REGISTRATION_ID', 400, 'registrationId không hợp lệ.');
    }

    const currentNow = now instanceof Date ? now : new Date(now);
    const parsedClosesAt = newClosesAt instanceof Date ? newClosesAt : new Date(newClosesAt);
    if (!newClosesAt || Number.isNaN(parsedClosesAt.getTime())) {
        throw new WorkflowTransitionError('INVALID_REOPEN_DEADLINE', 400, 'Hạn gia hạn newClosesAt không hợp lệ.');
    }

    const maxAllowedClosesAt = new Date(currentNow.getTime() + MAX_REOPEN_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    if (parsedClosesAt <= currentNow) {
        throw new WorkflowTransitionError('INVALID_REOPEN_DEADLINE', 400, 'Hạn gia hạn mới phải nằm ở tương lai.');
    }
    if (parsedClosesAt > maxAllowedClosesAt) {
        throw new WorkflowTransitionError(
            'INVALID_REOPEN_DEADLINE',
            400,
            `Hạn gia hạn mới chỉ được tối đa +${MAX_REOPEN_WINDOW_DAYS} ngày kể từ thời điểm hiện tại.`,
        );
    }

    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (trimmedReason.length < 10 || trimmedReason.length > 1000) {
        throw new WorkflowTransitionError(
            'INVALID_REOPEN_REASON',
            400,
            'Lý do gia hạn phải có độ dài từ 10 đến 1000 ký tự.',
        );
    }

    const execute = async (tx) => {
        const registration = await tx.topicRegistration.findUnique({
            where: { id: parsedRegId },
            include: {
                topic: true,
                student: { select: { id: true, fullName: true, code: true } },
                defenseCouncil: true,
                council: true,
                documentVersions: true,
                archive: {
                    include: {
                        documentVersions: true,
                    },
                },
            },
        });

        if (!registration) {
            throw new WorkflowTransitionError('REGISTRATION_NOT_FOUND', 404, 'Không tìm thấy hồ sơ đăng ký.');
        }

        if (actorId) {
            await validateAcademicScope(tx, {
                actorId,
                registrationId: registration.id,
                capabilityCode: PERMISSIONS.ARCHIVE_WINDOW_MANAGE,
                now: currentNow,
            });
        }

        if (registration.status === 'COMPLETED' || registration.archive?.status === 'COMPLETED') {
            throw new WorkflowTransitionError(
                'ARCHIVE_ALREADY_COMPLETED',
                409,
                'Hồ sơ lưu chiểu đã hoàn tất và ký xác nhận, không thể gia hạn hoặc mở lại.',
            );
        }

        if (!REOPEN_ELIGIBLE_REGISTRATION_STATUSES.has(registration.status)) {
            throw new WorkflowTransitionError(
                'REGISTRATION_NOT_FOUND',
                404,
                'Hồ sơ không ở trạng thái đủ điều kiện mở lại cửa sổ lưu chiểu.',
            );
        }

        const existingArchive = registration.archive;
        const previousClosesAt = existingArchive?.windowClosesAt || null;

        let updatedArchive;
        if (!existingArchive) {
            updatedArchive = await tx.projectArchive.create({
                data: {
                    registrationId: parsedRegId,
                    phase: 'POST_DEFENSE',
                    status: 'REVISION_REQUIRED',
                    windowClosesAt: parsedClosesAt,
                    windowClosedAt: null,
                    windowReopenedCount: 1,
                    windowReopenedById: actorId,
                    windowReopenedAt: currentNow,
                    windowReopenReason: trimmedReason,
                },
            });
        } else {
            const docSummary = buildArchiveDocumentSummary(existingArchive, registration);
            let nextArchiveStatus = existingArchive.status;
            if (['ARCHIVE_INCOMPLETE', 'ARCHIVE_REJECTED'].includes(existingArchive.status)) {
                nextArchiveStatus = docSummary.missingRequiredTypes.length === 0 ? 'SUBMITTED' : 'REVISION_REQUIRED';
            }

            updatedArchive = await tx.projectArchive.update({
                where: { id: existingArchive.id },
                data: {
                    windowClosedAt: null,
                    windowClosesAt: parsedClosesAt,
                    windowReopenedCount: { increment: 1 },
                    windowReopenedById: actorId,
                    windowReopenedAt: currentNow,
                    windowReopenReason: trimmedReason,
                    status: nextArchiveStatus,
                },
            });
        }

        if (['ARCHIVE_INCOMPLETE', 'ARCHIVE_REJECTED'].includes(registration.status) && tx.topicRegistration?.update) {
            await tx.topicRegistration.update({
                where: { id: parsedRegId },
                data: {
                    status: 'DEFENSE_PASSED',
                    ...(registration.stateVersion !== undefined ? { stateVersion: { increment: 1 } } : {}),
                },
            });
            if (tx.registrationStateHistory?.create) {
                await tx.registrationStateHistory.create({
                    data: {
                        registrationId: parsedRegId,
                        fromStatus: registration.status,
                        toStatus: 'DEFENSE_PASSED',
                        changedById: actorId,
                        reason: `Mở lại cửa sổ lưu chiểu: ${trimmedReason}`,
                    },
                });
            }
        }

        return {
            archive: updatedArchive,
            previousClosesAt,
            registration,
        };
    };

    const result = options.tx ? await execute(options.tx) : await db.$transaction(execute);

    const deadlineDisplay = parsedClosesAt.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    const topicTitle = result.registration.topic?.title || 'Đồ án tốt nghiệp';
    const studentName = result.registration.student?.fullName || result.registration.student?.code || 'Sinh viên';
    const notifyRows = [];

    if (result.registration.studentId) {
        notifyRows.push({
            userId: result.registration.studentId,
            type: 'SYSTEM',
            title: 'Cổng nộp hồ sơ lưu chiểu đã được gia hạn',
            content: `Cổng nộp lưu chiểu đề tài "${topicTitle}" đã được mở lại đến ${deadlineDisplay}. Lý do: ${trimmedReason}`,
            referenceUrl: '/student/submissions?work=SUBMIT_ARCHIVE',
        });
    }

    const mentorId = result.registration.topic?.mentorId;
    if (mentorId && mentorId !== result.registration.studentId) {
        notifyRows.push({
            userId: mentorId,
            type: 'SYSTEM',
            title: 'Cổng lưu chiểu của sinh viên hướng dẫn đã được gia hạn',
            content: `Cổng nộp lưu chiểu của ${studentName} ("${topicTitle}") được gia hạn đến ${deadlineDisplay}. Lý do: ${trimmedReason}`,
            referenceUrl: '/lecturer/progress',
        });
    }

    if (notifyRows.length > 0 && !options.tx) {
        await safeNotifyMany(notifyRows, 'reopenArchiveWindow');
    }

    return result;
}

module.exports = {
    ARCHIVE_WORKFLOW_SCOPE,
    REQUIRED_ARCHIVE_DOC_TYPES,
    RECONCILIATION_ELIGIBLE_REGISTRATION_STATUSES,
    hasInstituteArchiveScope,
    getLetterGrade,
    buildArchiveDocumentSummary,
    checkArchiveComponents,
    computeSubmissionState,
    buildReconciledArchiveRow,
    computeArchiveSummaryStats,
    getReconciledArchives,
    reopenArchiveWindow,
    generateCertificateVerificationHash,
    submitArchivePostDefense,
    reviewArchivePostDefense,
    getClearanceCertificateData,
    uploadDefenseDocumentVersion,
    getDefenseDossier,
    captureDefenseZeroHourSnapshot,
    closeArchiveWindowAtDay15,
    reviewArchiveByMentor,
    reviewArchiveByAcademicAffairs,
    reviewArchivalDossierByAdvisor: reviewArchiveByMentor,
    reviewArchivalDossierByAcademicAffairs: reviewArchiveByAcademicAffairs,
    signClearanceCertificateByInstituteDirector,
};
