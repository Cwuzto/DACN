const crypto = require('crypto');
const prisma = require('../config/database');
const { safeNotify } = require('../services/notificationService');
const { auditLog } = require('../services/auditLogService');
const {
    createTopicDecision,
    publishTopicDecision,
    notifyTopicDecisionPublished,
    issueAssignmentDecision,
    createDecisionAmendment,
} = require('../services/academicDocumentService');
const { WorkflowTransitionError } = require('../services/registrationTransitionService');
const { createPolicyVersion, getActivePolicyVersion, DEFAULT_POLICY } = require('../services/workflowPolicyService');
const { storedAssetService, StoredAssetServiceError } = require('../services/storedAssetService');
const { isSafeAttachmentUrl } = require('../utils/urlValidator');
const { computeAssignedTopicDeadline } = require('../services/advisorAssignmentService');

const resolveValidatedAssetAndUrl = async ({ assetId, fileUrl, actorId, fallbackAssetId = null, fallbackFileUrl = null }) => {
    if (assetId !== undefined) {
        const normalizedAssetId = assetId ? String(assetId).trim() : null;
        if (normalizedAssetId) {
            await storedAssetService.assertAssetAccess({
                assetId: normalizedAssetId,
                actorId: actorId ?? null,
                allowedStatuses: ['ACTIVE'],
                prismaClientOverride: prisma,
            });
            return {
                assetId: normalizedAssetId,
                fileUrl: `/api/assets/${normalizedAssetId}/download`,
            };
        }
    }

    if (fileUrl !== undefined) {
        const normalizedUrl = fileUrl ? String(fileUrl).trim() : null;
        if (normalizedUrl && !isSafeAttachmentUrl(normalizedUrl)) {
            const err = new Error('Đường dẫn tệp đính kèm không hợp lệ hoặc không được phép.');
            err.statusCode = 400;
            err.code = 'INVALID_ATTACHMENT_URL';
            throw err;
        }
        return {
            assetId: assetId !== undefined ? null : fallbackAssetId,
            fileUrl: normalizedUrl,
        };
    }

    return {
        assetId: assetId !== undefined ? null : fallbackAssetId,
        fileUrl: assetId !== undefined ? null : fallbackFileUrl,
    };
};

const REGISTRATION_TOGGLE_WARNING_WINDOW_DAYS = 14;
const LOCKED_BM01_OUTLINE_EXTENSIONS = ['.pdf'];

const parseOptionalDateField = (rawValue, fieldLabel) => {
    if (rawValue === undefined) {
        return { provided: false, value: undefined, error: null };
    }
    if (rawValue === null || rawValue === '') {
        return { provided: true, value: null, error: null };
    }
    const parsed = new Date(rawValue);
    if (Number.isNaN(parsed.getTime())) {
        return { provided: true, value: null, error: `${fieldLabel} không hợp lệ.` };
    }
    return { provided: true, value: parsed, error: null };
};

const validateBM03WindowOrder = (midtermOpenAt, finalOpenAt) => {
    if (midtermOpenAt && finalOpenAt && midtermOpenAt.getTime() >= finalOpenAt.getTime()) {
        return 'Ngày mở đánh giá giữa kỳ (BM03) phải trước ngày bắt đầu chốt BM03 cuối kỳ.';
    }
    return null;
};

const validateOutlineWindowOrder = (openAt, deadline) => {
    if (openAt && deadline && openAt.getTime() > deadline.getTime()) {
        return 'Ngày mở nộp đề cương BM01 phải trước hoặc bằng hạn nộp đề cương.';
    }
    return null;
};

const validateDefenseCouncilTargetSize = (rawValue, { isUpdate = false, currentValue = 22 } = {}) => {
    if (rawValue === undefined) {
        return { value: isUpdate ? (currentValue ?? 22) : 22, error: null };
    }
    if (typeof rawValue === 'boolean' || rawValue === null || rawValue === '') {
        return {
            value: null,
            error: 'Quy mô mục tiêu hội đồng bảo vệ phải là số nguyên từ 1 đến 30.',
        };
    }
    const num = Number(rawValue);
    if (!Number.isInteger(num)) {
        return {
            value: null,
            error: 'Quy mô mục tiêu hội đồng bảo vệ phải là số nguyên từ 1 đến 30.',
        };
    }
    if (num < 1 || num > 30) {
        return {
            value: null,
            error: 'Quy mô mục tiêu hội đồng bảo vệ phải nằm trong khoảng từ 1 đến 30.',
        };
    }
    return { value: num, error: null };
};

const toDayStartMs = (value) => {
    if (!value) return null;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return null;
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

const validateSemesterTimelineOrder = ({
    startDate,
    endDate,
    registrationDeadline,
    outlineSubmissionOpenAt,
    outlineSubmissionDeadline,
    bm03MidtermEvaluationOpenAt,
    midtermReportDate,
    bm03FinalizationOpenAt,
    defenseDate,
}) => {
    const startMs = toDayStartMs(startDate);
    const endMs = toDayStartMs(endDate);
    if (startMs === null || endMs === null) return null;

    if (startMs >= endMs) {
        return 'Ngày bắt đầu đợt phải trước ngày kết thúc đợt.';
    }

    if (startDate && registrationDeadline) {
        const exactStartMs = new Date(startDate).getTime();
        const exactRegMs = new Date(registrationDeadline).getTime();
        if (!Number.isNaN(exactStartMs) && !Number.isNaN(exactRegMs) && exactRegMs <= exactStartMs) {
            return 'Thời điểm kết thúc đăng ký đề tài phải sau thời điểm bắt đầu đợt.';
        }
    }

    const boundedFields = [
        { label: 'Ngày đóng đăng ký đề tài', ms: toDayStartMs(registrationDeadline) },
        { label: 'Ngày mở nộp đề cương chi tiết', ms: toDayStartMs(outlineSubmissionOpenAt) },
        { label: 'Hạn nộp đề cương chi tiết', ms: toDayStartMs(outlineSubmissionDeadline) },
        { label: 'Ngày mở đánh giá giữa kỳ', ms: toDayStartMs(bm03MidtermEvaluationOpenAt) },
        { label: 'Hạn nộp báo cáo giữa kỳ', ms: toDayStartMs(midtermReportDate) },
        { label: 'Ngày mở chốt đánh giá cuối kỳ', ms: toDayStartMs(bm03FinalizationOpenAt) },
        { label: 'Ngày dự kiến bảo vệ', ms: toDayStartMs(defenseDate) },
    ];

    for (const field of boundedFields) {
        if (field.ms === null) continue;
        if (field.ms < startMs) {
            return `${field.label} không được trước ngày bắt đầu đợt.`;
        }
        if (field.ms > endMs) {
            return `${field.label} không được sau ngày kết thúc đợt.`;
        }
    }

    const regMs = toDayStartMs(registrationDeadline);
    const outlineDeadlineMs = toDayStartMs(outlineSubmissionDeadline);
    const midtermMs = toDayStartMs(midtermReportDate);
    const finalOpenMs = toDayStartMs(bm03FinalizationOpenAt);
    const defenseMs = toDayStartMs(defenseDate);

    if (defenseMs !== null) {
        if (regMs !== null && regMs > defenseMs) {
            return 'Ngày đóng đăng ký đề tài phải trước hoặc bằng ngày dự kiến bảo vệ.';
        }
        if (outlineDeadlineMs !== null && outlineDeadlineMs > defenseMs) {
            return 'Hạn nộp đề cương chi tiết phải trước hoặc bằng ngày dự kiến bảo vệ.';
        }
        if (midtermMs !== null && midtermMs > defenseMs) {
            return 'Hạn nộp báo cáo giữa kỳ phải trước hoặc bằng ngày dự kiến bảo vệ.';
        }
    }
    if (regMs !== null && midtermMs !== null && regMs > midtermMs) {
        return 'Ngày đóng đăng ký đề tài phải trước hoặc bằng hạn nộp báo cáo giữa kỳ.';
    }
    if (regMs !== null && outlineDeadlineMs !== null && outlineDeadlineMs < regMs) {
        return 'Hạn nộp đề cương chi tiết phải sau hoặc bằng ngày đóng đăng ký đề tài.';
    }
    if (finalOpenMs !== null && defenseMs !== null && finalOpenMs > defenseMs) {
        return 'Ngày mở chốt đánh giá cuối kỳ phải trước hoặc bằng ngày dự kiến bảo vệ.';
    }

    return null;
};

const deriveSemesterCode = ({ code, name, startDate }) => {
    if (code && typeof code === 'string' && code.trim()) {
        return code.trim().toUpperCase();
    }
    const termMatch = String(name || '').match(/(?:HK|Học\s*kỳ)\s*([123])/i);
    const term = termMatch ? termMatch[1] : (startDate ? (new Date(startDate).getMonth() + 1 >= 8 ? '1' : '2') : '1');

    const yearMatch = String(name || '').match(/(20\d{2})\s*[-/–]\s*(20\d{2})/);
    let yearPart;
    if (yearMatch) {
        yearPart = `${yearMatch[1]}-${yearMatch[2].slice(-2)}`;
    } else if (startDate) {
        const y = new Date(startDate).getFullYear();
        yearPart = `${y}-${String(y + 1).slice(-2)}`;
    } else {
        const y = new Date().getFullYear();
        yearPart = `${y}-${String(y + 1).slice(-2)}`;
    }

    const roundMatch = String(name || '').match(/Đợt\s*([0-9]+)/i);
    const roundPart = roundMatch ? `-D${roundMatch[1]}` : '';

    return `DATN-HK${term}-${yearPart}${roundPart}`;
};

const isWithinRegistrationWindow = (semester, now = new Date()) => {
    if (!semester?.startDate || !semester?.registrationDeadline) return false;

    const start = new Date(semester.startDate);
    const registrationDeadline = new Date(semester.registrationDeadline);

    if (Number.isNaN(start.getTime()) || Number.isNaN(registrationDeadline.getTime())) return false;

    return now >= start && now <= registrationDeadline;
};

const calculateStatus = (semester) => {
    if (semester?.status === 'COMPLETED') return 'COMPLETED';
    const now = new Date();
    const start = new Date(semester.startDate);
    const registrationDeadline = semester.registrationDeadline ? new Date(semester.registrationDeadline) : null;
    const defenseDate = semester.defenseDate ? new Date(semester.defenseDate) : null;
    const end = new Date(semester.endDate);

    if (now < start) return 'UPCOMING';
    if (registrationDeadline && now >= start && now < registrationDeadline) return 'REGISTRATION';

    if (defenseDate) {
        if (now >= (registrationDeadline || start) && now < defenseDate) return 'ONGOING';
        if (now >= defenseDate && now < end) return 'DEFENSE';
    } else if (now >= (registrationDeadline || start) && now < end) {
        return 'ONGOING';
    }

    if (now >= end) return 'COMPLETED';
    return 'UPCOMING';
};

const mapSemesterForResponse = (semester) => {
    const status = calculateStatus(semester);
    const registrationOpenConfigured = !!semester.registrationOpen;
    const assignedTopicRegistrationDays = semester.assignedTopicRegistrationDays ?? 5;

    return {
        ...semester,
        assignedTopicRegistrationDays,
        assignedRegistrationDeadline: computeAssignedTopicDeadline({
            ...semester,
            assignedTopicRegistrationDays,
        }),
        status,
        registrationOpenConfigured,
        registrationOpen: registrationOpenConfigured && isWithinRegistrationWindow(semester),
    };
};

const getToggleWindowWarning = (semester) => {
    if (!semester?.startDate || !semester?.registrationDeadline) {
        return 'Học kỳ chưa đủ mốc thời gian để đối chiếu cửa sổ cảnh báo, hệ thống vẫn cho phép override.';
    }

    const now = Date.now();
    const startTime = new Date(semester.startDate).getTime();
    const deadlineTime = new Date(semester.registrationDeadline).getTime();

    if (Number.isNaN(startTime) || Number.isNaN(deadlineTime)) {
        return 'Không thể xác định cửa sổ cảnh báo do dữ liệu ngày không hợp lệ, hệ thống vẫn cho phép override.';
    }

    const offsetMs = REGISTRATION_TOGGLE_WARNING_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    const windowStart = startTime - offsetMs;
    const windowEnd = deadlineTime + offsetMs;

    if (now < windowStart || now > windowEnd) {
        return 'Đang thay đổi toggle đăng ký ngoài cửa sổ gợi ý (startDate - 14 ngày đến registrationDeadline + 14 ngày).';
    }

    return null;
};

const getAllSemesters = async (req, res, next) => {
    try {
        const assignedOnly = String(req.query?.assignedOnly || '').toLowerCase() === 'true';
        const where = {};

        if (assignedOnly && req.user) {
            if (req.user.role === 'STUDENT') {
                where.projectEnrollments = {
                    some: { studentId: req.user.id, status: 'ACTIVE' },
                };
            } else if (req.user.role === 'LECTURER') {
                where.lecturerAssignments = {
                    some: { lecturerId: req.user.id, status: 'ACTIVE' },
                };
            }
        }

        const semesters = await prisma.semester.findMany({
            where,
            orderBy: { startDate: 'desc' },
        });

        res.json({
            success: true,
            data: semesters.map(mapSemesterForResponse),
        });
    } catch (error) {
        next(error);
    }
};

const getSemesterReadiness = async (req, res, next) => {
    try {
        const [activeCatalogCount, activeRubricCount, activeRubric] = await Promise.all([
            prisma.projectCatalog?.count
                ? prisma.projectCatalog.count({ where: { isActive: true } })
                : Promise.resolve(0),
            prisma.rubricVersion?.count
                ? prisma.rubricVersion.count({
                    where: { OR: [{ isActive: true }, { status: 'ACTIVE' }] },
                })
                : Promise.resolve(0),
            prisma.rubricVersion?.findFirst
                ? prisma.rubricVersion.findFirst({
                    where: { OR: [{ isActive: true }, { status: 'ACTIVE' }] },
                    orderBy: [
                        { isActive: 'desc' },
                        { publishedAt: 'desc' },
                        { lockedAt: 'desc' },
                        { updatedAt: 'desc' },
                    ],
                    select: {
                        id: true,
                        version: true,
                        title: true,
                        status: true,
                        isActive: true,
                        publishedAt: true,
                        lockedAt: true,
                        updatedAt: true,
                        createdAt: true,
                    },
                })
                : Promise.resolve(null),
        ]);

        const projectCatalogPassed = activeCatalogCount > 0;
        const rubricPassed = Boolean(activeRubric);
        const appliedAt = activeRubric
            ? (activeRubric.publishedAt || activeRubric.lockedAt || activeRubric.updatedAt || activeRubric.createdAt || null)
            : null;

        res.json({
            success: true,
            data: {
                canCreate: projectCatalogPassed && rubricPassed,
                checks: {
                    projectCatalog: {
                        passed: projectCatalogPassed,
                        count: activeCatalogCount,
                        silent: true,
                    },
                    rubric: {
                        passed: rubricPassed,
                        count: activeRubricCount || (activeRubric ? 1 : 0),
                        activeRubric: activeRubric
                            ? {
                                id: activeRubric.id,
                                name: activeRubric.title,
                                title: activeRubric.title,
                                version: activeRubric.version,
                                status: activeRubric.status,
                                appliedAt,
                            }
                            : null,
                        actionPath: '/admin/rubric-management',
                    },
                },
            },
        });
    } catch (error) {
        next(error);
    }
};

const getSemesterById = async (req, res, next) => {
    try {
        const semesterId = parseInt(req.params.id, 10);
        if (!Number.isInteger(semesterId)) {
            return res.status(400).json({ success: false, message: 'ID học kỳ không hợp lệ.' });
        }

        const semester = await prisma.semester.findUnique({
            where: { id: semesterId },
            include: {
                topicAssignmentDecisions: {
                    select: {
                        id: true,
                        decisionNumber: true,
                        decisionDate: true,
                        decisionPublishedAt: true,
                        fileUrl: true,
                        fileName: true,
                        status: true,
                        createdAt: true,
                        _count: { select: { items: true } },
                    },
                    orderBy: { createdAt: 'desc' },
                },
            },
        });

        if (!semester) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy đợt đồ án.',
            });
        }

        res.json({
            success: true,
            data: mapSemesterForResponse(semester),
        });
    } catch (error) {
        next(error);
    }
};

const createSemester = async (req, res, next) => {
    try {
        const {
            name,
            code,
            startDate,
            endDate,
            registrationDeadline,
            assignedTopicRegistrationDays,
            midtermReportDate,
            defenseDate,
            registrationOpen,
            bm03MidtermEvaluationOpenAt,
            bm03FinalizationOpenAt,
            defenseCouncilTargetSize,
            outlineSubmissionOpenAt,
            outlineSubmissionDeadline,
            outlineTemplateAssetId,
            outlineTemplateFileUrl,
        } = req.body;

        if (!name || !startDate || !registrationDeadline || !endDate) {
            return res.status(400).json({
                success: false,
                message: 'Tên, ngày bắt đầu, hạn đăng ký và ngày kết thúc là bắt buộc.',
            });
        }

        const parsedTargetSize = validateDefenseCouncilTargetSize(defenseCouncilTargetSize, { isUpdate: false });
        if (parsedTargetSize.error) {
            return res.status(400).json({ success: false, code: 'INVALID_DEFENSE_COUNCIL_TARGET_SIZE', message: parsedTargetSize.error });
        }

        const parsedMidtermOpen = parseOptionalDateField(bm03MidtermEvaluationOpenAt, 'Ngày mở đánh giá giữa kỳ BM03');
        if (parsedMidtermOpen.error) {
            return res.status(400).json({ success: false, code: 'INVALID_BM03_STAGE_WINDOWS', message: parsedMidtermOpen.error });
        }
        const parsedFinalOpen = parseOptionalDateField(bm03FinalizationOpenAt, 'Ngày bắt đầu chốt BM03 cuối kỳ');
        if (parsedFinalOpen.error) {
            return res.status(400).json({ success: false, code: 'INVALID_BM03_STAGE_WINDOWS', message: parsedFinalOpen.error });
        }

        const nextMidtermOpenAt = parsedMidtermOpen.provided ? parsedMidtermOpen.value : null;
        const nextFinalOpenAt = parsedFinalOpen.provided ? parsedFinalOpen.value : null;
        const windowOrderError = validateBM03WindowOrder(nextMidtermOpenAt, nextFinalOpenAt);
        if (windowOrderError) {
            return res.status(400).json({ success: false, code: 'INVALID_BM03_STAGE_WINDOWS', message: windowOrderError });
        }

        const parsedOutlineOpen = parseOptionalDateField(outlineSubmissionOpenAt, 'Ngày mở nộp đề cương BM01');
        if (parsedOutlineOpen.error) {
            return res.status(400).json({ success: false, code: 'INVALID_OUTLINE_WINDOWS', message: parsedOutlineOpen.error });
        }
        const parsedOutlineDeadline = parseOptionalDateField(outlineSubmissionDeadline, 'Hạn nộp đề cương BM01');
        if (parsedOutlineDeadline.error) {
            return res.status(400).json({ success: false, code: 'INVALID_OUTLINE_WINDOWS', message: parsedOutlineDeadline.error });
        }
        const nextOutlineOpenAt = parsedOutlineOpen.provided ? parsedOutlineOpen.value : null;
        const nextOutlineDeadline = parsedOutlineDeadline.provided ? parsedOutlineDeadline.value : null;
        const outlineWindowOrderError = validateOutlineWindowOrder(nextOutlineOpenAt, nextOutlineDeadline);
        if (outlineWindowOrderError) {
            return res.status(400).json({ success: false, code: 'INVALID_OUTLINE_WINDOWS', message: outlineWindowOrderError });
        }

        const timelineOrderError = validateSemesterTimelineOrder({
            startDate,
            endDate,
            registrationDeadline,
            outlineSubmissionOpenAt: nextOutlineOpenAt,
            outlineSubmissionDeadline: nextOutlineDeadline,
            bm03MidtermEvaluationOpenAt: nextMidtermOpenAt,
            midtermReportDate,
            bm03FinalizationOpenAt: nextFinalOpenAt,
            defenseDate,
        });
        if (timelineOrderError) {
            return res.status(400).json({ success: false, code: 'INVALID_SEMESTER_TIMELINE', message: timelineOrderError });
        }

        let parsedAssignedDays = 5;
        if (assignedTopicRegistrationDays !== undefined && assignedTopicRegistrationDays !== null) {
            const d = Number(assignedTopicRegistrationDays);
            if (!Number.isInteger(d) || d < 1 || d > 30) {
                return res.status(400).json({
                    success: false,
                    message: 'Số ngày gia hạn đăng ký đề tài sau phân công GVHD phải là số nguyên từ 1 đến 30.',
                });
            }
            parsedAssignedDays = d;
        }

        const calculatedStatus = calculateStatus({
            startDate,
            endDate,
            registrationDeadline,
            defenseDate,
        });

        const finalCode = deriveSemesterCode({ code, name, startDate });
        let resolvedOutline;
        try {
            resolvedOutline = await resolveValidatedAssetAndUrl({
                assetId: outlineTemplateAssetId,
                fileUrl: outlineTemplateFileUrl,
                actorId: req.user?.id,
            });
        } catch (assetErr) {
            return res.status(assetErr.statusCode || 400).json({
                success: false,
                code: assetErr.code || 'INVALID_ASSET_OR_URL',
                message: assetErr.message,
            });
        }

        const newSemester = await prisma.semester.create({
            data: {
                name,
                code: finalCode,
                startDate: new Date(startDate),
                endDate: new Date(endDate),
                registrationDeadline: new Date(registrationDeadline),
                assignedTopicRegistrationDays: parsedAssignedDays,
                midtermReportDate: midtermReportDate ? new Date(midtermReportDate) : null,
                defenseDate: defenseDate ? new Date(defenseDate) : null,
                defenseCouncilTargetSize: parsedTargetSize.value,
                bm03MidtermEvaluationOpenAt: nextMidtermOpenAt,
                bm03FinalizationOpenAt: nextFinalOpenAt,
                outlineSubmissionOpenAt: nextOutlineOpenAt,
                outlineSubmissionDeadline: nextOutlineDeadline,
                outlineTemplateAssetId: resolvedOutline.assetId,
                outlineTemplateFileUrl: resolvedOutline.fileUrl,
                outlineAllowedExtensions: LOCKED_BM01_OUTLINE_EXTENSIONS,
                registrationOpen: typeof registrationOpen === 'boolean' ? registrationOpen : true,
                status: calculatedStatus,
            },
        });

        if (prisma.periodWorkflowPolicyVersion?.create) {
            try {
                await createPolicyVersion({
                    semesterId: newSemester.id,
                    policy: {
                        ...DEFAULT_POLICY,
                        bm03MidtermEvaluationOpenAt: nextMidtermOpenAt ? nextMidtermOpenAt.toISOString() : null,
                        bm03FinalizationOpenAt: nextFinalOpenAt ? nextFinalOpenAt.toISOString() : null,
                    },
                    createdById: req.user?.id || null,
                });
            } catch (policyErr) {
                console.error('Failed to create default workflow policy version for semester:', policyErr);
            }
        }

        res.status(201).json({
            success: true,
            message: 'Tạo đợt đồ án thành công.',
            data: mapSemesterForResponse(newSemester),
        });
    } catch (error) {
        if (error?.code === 'P2002') {
            return res.status(409).json({
                success: false,
                code: 'SEMESTER_CODE_DUPLICATE',
                message: 'Mã đợt đồ án đã tồn tại trong hệ thống. Vui lòng chọn học kỳ hoặc năm học khác.',
            });
        }
        next(error);
    }
};

const updateSemester = async (req, res, next) => {
    try {
        const semesterId = parseInt(req.params.id, 10);
        if (!Number.isInteger(semesterId)) {
            return res.status(400).json({ success: false, message: 'ID học kỳ không hợp lệ.' });
        }

        const {
            name,
            code,
            startDate,
            endDate,
            registrationDeadline,
            assignedTopicRegistrationDays,
            midtermReportDate,
            defenseDate,
            registrationOpen,
            bm03MidtermEvaluationOpenAt,
            bm03FinalizationOpenAt,
            defenseCouncilTargetSize,
            outlineSubmissionOpenAt,
            outlineSubmissionDeadline,
            outlineTemplateAssetId,
            outlineTemplateFileUrl,
        } = req.body;

        const parsedMidtermOpen = parseOptionalDateField(bm03MidtermEvaluationOpenAt, 'Ngày mở đánh giá giữa kỳ BM03');
        if (parsedMidtermOpen.error) {
            return res.status(400).json({ success: false, code: 'INVALID_BM03_STAGE_WINDOWS', message: parsedMidtermOpen.error });
        }
        const parsedFinalOpen = parseOptionalDateField(bm03FinalizationOpenAt, 'Ngày bắt đầu chốt BM03 cuối kỳ');
        if (parsedFinalOpen.error) {
            return res.status(400).json({ success: false, code: 'INVALID_BM03_STAGE_WINDOWS', message: parsedFinalOpen.error });
        }

        const parsedOutlineOpen = parseOptionalDateField(outlineSubmissionOpenAt, 'Ngày mở nộp đề cương BM01');
        if (parsedOutlineOpen.error) {
            return res.status(400).json({ success: false, code: 'INVALID_OUTLINE_WINDOWS', message: parsedOutlineOpen.error });
        }
        const parsedOutlineDeadline = parseOptionalDateField(outlineSubmissionDeadline, 'Hạn nộp đề cương BM01');
        if (parsedOutlineDeadline.error) {
            return res.status(400).json({ success: false, code: 'INVALID_OUTLINE_WINDOWS', message: parsedOutlineDeadline.error });
        }

        const semester = await prisma.semester.findUnique({
            where: { id: semesterId },
        });

        if (!semester) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy đợt đồ án để cập nhật.',
            });
        }

        const parsedTargetSize = validateDefenseCouncilTargetSize(defenseCouncilTargetSize, {
            isUpdate: true,
            currentValue: semester.defenseCouncilTargetSize,
        });
        if (parsedTargetSize.error) {
            return res.status(400).json({ success: false, code: 'INVALID_DEFENSE_COUNCIL_TARGET_SIZE', message: parsedTargetSize.error });
        }

        const nextStartDate = startDate ? new Date(startDate) : semester.startDate;
        const nextEndDate = endDate ? new Date(endDate) : semester.endDate;
        const nextRegistrationDeadline = registrationDeadline
            ? new Date(registrationDeadline)
            : semester.registrationDeadline;
        const nextMidtermReportDate =
            midtermReportDate !== undefined
                ? (midtermReportDate ? new Date(midtermReportDate) : null)
                : semester.midtermReportDate;
        const nextDefenseDate =
            defenseDate !== undefined ? (defenseDate ? new Date(defenseDate) : null) : semester.defenseDate;
        const nextMidtermOpenAt = parsedMidtermOpen.provided
            ? parsedMidtermOpen.value
            : (semester.bm03MidtermEvaluationOpenAt ?? null);
        const nextFinalOpenAt = parsedFinalOpen.provided
            ? parsedFinalOpen.value
            : (semester.bm03FinalizationOpenAt ?? null);

        const windowOrderError = validateBM03WindowOrder(
            nextMidtermOpenAt ? new Date(nextMidtermOpenAt) : null,
            nextFinalOpenAt ? new Date(nextFinalOpenAt) : null,
        );
        if (windowOrderError) {
            return res.status(400).json({ success: false, code: 'INVALID_BM03_STAGE_WINDOWS', message: windowOrderError });
        }

        const nextOutlineOpenAt = parsedOutlineOpen.provided
            ? parsedOutlineOpen.value
            : (semester.outlineSubmissionOpenAt ?? null);
        const nextOutlineDeadline = parsedOutlineDeadline.provided
            ? parsedOutlineDeadline.value
            : (semester.outlineSubmissionDeadline ?? null);

        const outlineWindowOrderError = validateOutlineWindowOrder(
            nextOutlineOpenAt ? new Date(nextOutlineOpenAt) : null,
            nextOutlineDeadline ? new Date(nextOutlineDeadline) : null,
        );
        if (outlineWindowOrderError) {
            return res.status(400).json({ success: false, code: 'INVALID_OUTLINE_WINDOWS', message: outlineWindowOrderError });
        }

        const timelineOrderError = validateSemesterTimelineOrder({
            startDate: nextStartDate,
            endDate: nextEndDate,
            registrationDeadline: nextRegistrationDeadline,
            outlineSubmissionOpenAt: nextOutlineOpenAt,
            outlineSubmissionDeadline: nextOutlineDeadline,
            bm03MidtermEvaluationOpenAt: nextMidtermOpenAt,
            midtermReportDate: nextMidtermReportDate,
            bm03FinalizationOpenAt: nextFinalOpenAt,
            defenseDate: nextDefenseDate,
        });
        if (timelineOrderError) {
            return res.status(400).json({ success: false, code: 'INVALID_SEMESTER_TIMELINE', message: timelineOrderError });
        }

        let nextAssignedDays = semester.assignedTopicRegistrationDays ?? 5;
        if (assignedTopicRegistrationDays !== undefined && assignedTopicRegistrationDays !== null) {
            const d = Number(assignedTopicRegistrationDays);
            if (!Number.isInteger(d) || d < 1 || d > 30) {
                return res.status(400).json({
                    success: false,
                    message: 'Số ngày gia hạn đăng ký đề tài sau phân công GVHD phải là số nguyên từ 1 đến 30.',
                });
            }
            nextAssignedDays = d;
        }

        const calculatedStatus = calculateStatus({
            startDate: nextStartDate,
            endDate: nextEndDate,
            registrationDeadline: nextRegistrationDeadline,
            defenseDate: nextDefenseDate,
        });

        let resolvedOutline;
        try {
            resolvedOutline = await resolveValidatedAssetAndUrl({
                assetId: outlineTemplateAssetId,
                fileUrl: outlineTemplateFileUrl,
                actorId: req.user?.id,
                fallbackAssetId: semester.outlineTemplateAssetId,
                fallbackFileUrl: semester.outlineTemplateFileUrl,
            });
        } catch (assetErr) {
            return res.status(assetErr.statusCode || 400).json({
                success: false,
                code: assetErr.code || 'INVALID_ASSET_OR_URL',
                message: assetErr.message,
            });
        }
        const nextOutlineAssetId = resolvedOutline.assetId;
        const nextOutlineFileUrl = resolvedOutline.fileUrl;

        const updatedSemester = await prisma.semester.update({
            where: { id: semesterId },
            data: {
                name: name !== undefined ? name : semester.name,
                code: code !== undefined && String(code).trim() ? String(code).trim().toUpperCase() : semester.code,
                startDate: nextStartDate,
                endDate: nextEndDate,
                registrationDeadline: nextRegistrationDeadline,
                assignedTopicRegistrationDays: nextAssignedDays,
                midtermReportDate: nextMidtermReportDate,
                defenseDate: nextDefenseDate,
                defenseCouncilTargetSize: parsedTargetSize.value,
                bm03MidtermEvaluationOpenAt: nextMidtermOpenAt,
                bm03FinalizationOpenAt: nextFinalOpenAt,
                outlineSubmissionOpenAt: nextOutlineOpenAt,
                outlineSubmissionDeadline: nextOutlineDeadline,
                outlineTemplateAssetId: nextOutlineAssetId,
                outlineTemplateFileUrl: nextOutlineFileUrl,
                outlineAllowedExtensions: LOCKED_BM01_OUTLINE_EXTENSIONS,
                registrationOpen:
                    typeof registrationOpen === 'boolean' ? registrationOpen : semester.registrationOpen,
                status: calculatedStatus,
            },
        });

        if ((parsedMidtermOpen.provided || parsedFinalOpen.provided) && prisma.periodWorkflowPolicyVersion?.create) {
            try {
                const activePolicy = prisma.periodWorkflowPolicyVersion?.findFirst
                    ? await getActivePolicyVersion(semesterId)
                    : null;
                const newPolicyVersion = await createPolicyVersion({
                    semesterId,
                    policy: {
                        ...(activePolicy?.policy || DEFAULT_POLICY),
                        bm03MidtermEvaluationOpenAt: nextMidtermOpenAt ? new Date(nextMidtermOpenAt).toISOString() : null,
                        bm03FinalizationOpenAt: nextFinalOpenAt ? new Date(nextFinalOpenAt).toISOString() : null,
                    },
                    createdById: req.user?.id || null,
                });
                if (newPolicyVersion?.id) {
                    await prisma.semester.update({
                        where: { id: semesterId },
                        data: { lockedPolicyVersionId: newPolicyVersion.id },
                    });
                    if (prisma.topicRegistration?.updateMany) {
                        await prisma.topicRegistration.updateMany({
                            where: { semesterId },
                            data: { periodPolicyVersionId: newPolicyVersion.id },
                        });
                    }
                }
            } catch (policyErr) {
                console.error('Failed to create updated workflow policy version for semester:', policyErr);
            }
        }

        res.json({
            success: true,
            message: 'Cập nhật đợt đồ án thành công.',
            data: mapSemesterForResponse(updatedSemester),
        });
    } catch (error) {
        next(error);
    }
};

const toggleSemesterRegistration = async (req, res, next) => {
    try {
        const semesterId = parseInt(req.params.id, 10);
        const { registrationOpen } = req.body;

        if (!Number.isInteger(semesterId)) {
            return res.status(400).json({ success: false, message: 'ID học kỳ không hợp lệ.' });
        }

        if (typeof registrationOpen !== 'boolean') {
            return res.status(400).json({
                success: false,
                message: 'registrationOpen phải là kiểu boolean.',
            });
        }

        const semester = await prisma.semester.findUnique({ where: { id: semesterId } });
        if (!semester) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy đợt đồ án.',
            });
        }

        if (registrationOpen && !isWithinRegistrationWindow(semester)) {
            return res.status(400).json({
                success: false,
                message:
                    'Không thể mở đăng ký ở giai đoạn hiện tại. Chỉ được mở trong khoảng từ ngày bắt đầu đến hạn đăng ký.',
            });
        }

        const warning = getToggleWindowWarning(semester);

        let lockedPolicyVersionId = semester.lockedPolicyVersionId ?? undefined;
        if (registrationOpen === false && !semester.lockedPolicyVersionId && prisma.periodWorkflowPolicyVersion?.findFirst) {
            const activePolicy = await getActivePolicyVersion(semesterId);
            if (activePolicy) {
                lockedPolicyVersionId = activePolicy.id;
            }
        }

        const updated = await prisma.semester.update({
            where: { id: semesterId },
            data: {
                registrationOpen,
                ...(lockedPolicyVersionId !== undefined ? { lockedPolicyVersionId } : {}),
            },
        });

        return res.json({
            success: true,
            message: registrationOpen
                ? 'Đã mở đăng ký đề tài cho học kỳ.'
                : 'Đã đóng đăng ký đề tài cho học kỳ.',
            warning,
            data: mapSemesterForResponse(updated),
        });
    } catch (error) {
        next(error);
    }
};

const deleteSemester = async (req, res, next) => {
    try {
        const semesterId = parseInt(req.params.id, 10);
        if (!Number.isInteger(semesterId)) {
            return res.status(400).json({ success: false, message: 'ID học kỳ không hợp lệ.' });
        }

        const existingSemester = await prisma.semester.findUnique({
            where: { id: semesterId },
        });
        if (!existingSemester) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy đợt đồ án.',
            });
        }

        const [relatedTopics, relatedRegistrations, relatedCouncils] = await Promise.all([
            prisma.topic.count({ where: { semesterId } }),
            prisma.topicRegistration.count({ where: { semesterId } }),
            prisma.council.count({ where: { semesterId } }),
        ]);

        if (relatedTopics > 0 || relatedRegistrations > 0 || relatedCouncils > 0) {
            return res.status(409).json({
                success: false,
                code: 'PERIOD_NOT_EMPTY',
                message: 'Không thể xóa đợt đồ án đã có dữ liệu học vụ.',
            });
        }

        const executeDelete = async (tx) => {
            await tx.semester.update({
                where: { id: semesterId },
                data: {
                    lockedPolicyVersionId: null,
                    lockedDefenseRubricVersionId: null,
                },
            });

            if (tx.periodWorkflowPolicyVersion?.deleteMany) {
                await tx.periodWorkflowPolicyVersion.deleteMany({
                    where: { semesterId },
                });
            }

            if (tx.rubricVersion?.findMany) {
                const relatedRubrics = await tx.rubricVersion.findMany({
                    where: { semesterId },
                    select: { id: true },
                });
                if (relatedRubrics.length > 0) {
                    const rubricIds = relatedRubrics.map((r) => r.id);
                    if (tx.rubricCategory?.deleteMany) {
                        await tx.rubricCategory.deleteMany({
                            where: { rubricVersionId: { in: rubricIds } },
                        });
                    }
                    await tx.rubricVersion.deleteMany({
                        where: { id: { in: rubricIds } },
                    });
                }
            }

            await tx.semester.delete({
                where: { id: semesterId },
            });
        };

        if (typeof prisma.$transaction === 'function') {
            await prisma.$transaction(executeDelete);
        } else {
            await executeDelete(prisma);
        }

        res.json({
            success: true,
            message: 'Xóa đợt đồ án thành công.',
        });
    } catch (error) {
        next(error);
    }
};

/**
 * POST /api/semesters/:id/issue-decision
 * Trưởng Viện / Admin ban hành Quyết định giao đề tài kèm danh sách sinh viên nộp BM02
 */
const issuePeriodDecision = async (req, res, next) => {
    try {
        const semesterId = parseInt(req.params.id, 10);
        const {
            decisionNumber,
            decisionDate,
            decisionPublishedAt,
            publishedAt,
            decisionFileUrl,
            fileUrl,
            fileName,
            assetId,
            registrationIds: requestedRegistrationIds,
            note,
        } = req.body;
        const userId = req.user.id;

        const requestKey = req.headers['idempotency-key'] || req.get('Idempotency-Key');
        if (!requestKey || String(requestKey).trim().length < 8) {
            return res.status(400).json({
                success: false,
                code: 'IDEMPOTENCY_KEY_REQUIRED',
                message: 'Idempotency-Key là bắt buộc khi ban hành Quyết định.',
            });
        }

        if (!Number.isInteger(semesterId) || semesterId <= 0) {
            return res.status(400).json({ success: false, message: 'ID học kỳ không hợp lệ.' });
        }

        const normalizedRequestedIds = Array.isArray(requestedRegistrationIds) && requestedRegistrationIds.length > 0
            ? Array.from(
                new Set(
                    requestedRegistrationIds
                        .map((id) => parseInt(id, 10))
                        .filter((id) => Number.isInteger(id) && id > 0),
                ),
            )
            : null;

        const normalizedDecisionNumber = decisionNumber && String(decisionNumber).trim()
            ? String(decisionNumber).trim()
            : null;
        const normalizedDecisionDate = decisionDate ? new Date(decisionDate).toISOString().split('T')[0] : null;
        let resolvedDecisionAsset;
        try {
            resolvedDecisionAsset = await resolveValidatedAssetAndUrl({
                assetId,
                fileUrl: decisionFileUrl !== undefined ? decisionFileUrl : fileUrl,
                actorId: req.user?.id,
            });
        } catch (assetErr) {
            return res.status(assetErr.statusCode || 400).json({
                success: false,
                code: assetErr.code || 'INVALID_ASSET_OR_URL',
                message: assetErr.message,
            });
        }
        const effectiveAssetId = resolvedDecisionAsset.assetId;
        const effectiveFileUrl = resolvedDecisionAsset.fileUrl;
        const commandPayload = {
            semesterId,
            decisionNumber: normalizedDecisionNumber,
            decisionDate: normalizedDecisionDate,
            note: note || null,
        };
        if (normalizedRequestedIds) commandPayload.registrationIds = normalizedRequestedIds;
        if (decisionPublishedAt || publishedAt) commandPayload.decisionPublishedAt = decisionPublishedAt || publishedAt;
        if (effectiveFileUrl) commandPayload.fileUrl = effectiveFileUrl;
        if (effectiveAssetId) commandPayload.assetId = effectiveAssetId;

        const commandHash = crypto.createHash('sha256').update(JSON.stringify(commandPayload)).digest('hex');

        const existingReceipt = await prisma.idempotencyRecord.findUnique({
            where: {
                scope_key: {
                    scope: 'ISSUE_PERIOD_DECISION',
                    key: requestKey,
                },
            },
        });

        if (existingReceipt) {
            if (existingReceipt.commandHash !== commandHash) {
                return res.status(409).json({
                    success: false,
                    code: 'IDEMPOTENCY_KEY_REUSED',
                    message: 'Idempotency-Key đã được sử dụng với nội dung lệnh khác.',
                });
            }
            return res.json(existingReceipt.response);
        }

        const semester = await prisma.semester.findUnique({
            where: { id: semesterId },
        });

        if (!semester) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đợt đồ án / học kỳ.' });
        }

        const whereEligible = {
            semesterId,
            status: { in: ['BM02_SUBMITTED', 'BM02_RESUBMITTED', 'BM02_APPROVED'] },
            currentBM02Submission: { outcome: 'APPROVED' },
            topicAssignmentDecisionItem: null,
        };
        if (normalizedRequestedIds && normalizedRequestedIds.length > 0) {
            whereEligible.id = { in: normalizedRequestedIds };
        }

        const eligibleRegistrations = await prisma.topicRegistration.findMany({
            where: whereEligible,
            include: {
                student: { select: { id: true, fullName: true, code: true } },
                topic: { select: { id: true, title: true, mentorId: true } },
                currentBM02Submission: true,
            },
        });

        for (const reg of eligibleRegistrations) {
            const bm02 = reg.currentBM02Submission;
            if (bm02 && bm02.registrationId !== undefined && bm02.registrationId !== reg.id) {
                return res.status(400).json({
                    success: false,
                    code: 'INVALID_BM02_SUBMISSION',
                    message: `Hồ sơ BM02 không thuộc về đăng ký của sinh viên (ID: ${reg.id}).`,
                });
            }
            if (reg.periodPolicyVersionId && bm02?.policyVersionId && bm02.policyVersionId !== reg.periodPolicyVersionId) {
                return res.status(400).json({
                    success: false,
                    code: 'POLICY_VERSION_MISMATCH',
                    message: `Phiên bản chính sách của hồ sơ BM02 không khớp với đăng ký (ID: ${reg.id}).`,
                });
            }
            if (bm02 && bm02.outcome && bm02.outcome !== 'APPROVED') {
                return res.status(400).json({
                    success: false,
                    code: 'BM02_CURRENT_APPROVAL_REQUIRED',
                    message: `Hồ sơ BM02 của sinh viên chưa được phê duyệt (ID: ${reg.id}).`,
                });
            }
        }

        if (eligibleRegistrations.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Không có sinh viên nào đủ điều kiện (BM02 đã duyệt và chưa nằm trong quyết định nào) để ban hành Quyết định.',
            });
        }

        const generatedDecisionNumber = normalizedDecisionNumber
            || `QĐ-${(semester.code || semester.name.replace(/\s+/g, '')).trim()}-${Date.now().toString().slice(-4)}`;
        const effectiveDecisionDate = decisionDate ? new Date(decisionDate) : new Date();
        const effectivePublishedAt = (decisionPublishedAt || publishedAt)
            ? new Date(decisionPublishedAt || publishedAt)
            : effectiveDecisionDate;

        const registrationIds = eligibleRegistrations.map((r) => r.id);

        const publishedDecision = await prisma.$transaction(async (tx) => {
            const draftDecision = await createTopicDecision({
                semesterId,
                decisionNumber: generatedDecisionNumber,
                decisionDate: effectiveDecisionDate,
                fileUrl: effectiveFileUrl,
                fileName: fileName || null,
                assetId: effectiveAssetId,
                registrationIds,
                issuedById: userId,
                idempotencyKey: `compat-create-${requestKey}`,
            }, { tx });

            const published = await publishTopicDecision({
                decisionId: draftDecision.id,
                publishedById: userId,
                publishedAt: effectivePublishedAt,
                fileUrl: effectiveFileUrl,
                fileName: fileName || null,
                assetId: effectiveAssetId,
                idempotencyKey: `compat-publish-${requestKey}`,
            }, { tx });

            return published;
        });

        if (typeof notifyTopicDecisionPublished === 'function' && publishedDecision?.id) {
            await notifyTopicDecisionPublished(publishedDecision.id);
        }

        await auditLog(
            userId,
            'ISSUE_PERIOD_DECISION',
            'Semester',
            semesterId,
            {
                decisionId: publishedDecision?.id || null,
                decisionNumber: generatedDecisionNumber,
                decisionDate: effectiveDecisionDate,
                decisionPublishedAt: publishedDecision?.decisionPublishedAt || effectivePublishedAt,
                studentCount: registrationIds.length,
                note: note || null,
            },
            req.ip || null,
        );

        const responsePayload = {
            success: true,
            message: `Đã ban hành Quyết định số ${generatedDecisionNumber} thành công cho ${registrationIds.length} sinh viên.`,
            data: {
                decision: {
                    id: publishedDecision?.id || null,
                    decisionNumber: generatedDecisionNumber,
                    decisionDate: effectiveDecisionDate,
                    decisionPublishedAt: publishedDecision?.decisionPublishedAt || effectivePublishedAt,
                    fileUrl: effectiveFileUrl,
                    fileName: fileName || null,
                    assetId: effectiveAssetId,
                    status: publishedDecision?.status || 'PUBLISHED',
                    titleAdjustmentDeadline: publishedDecision?.titleAdjustmentDeadline || null,
                },
                decisionId: publishedDecision?.id || null,
                decisionNumber: generatedDecisionNumber,
                decisionDate: effectiveDecisionDate,
                decisionPublishedAt: publishedDecision?.decisionPublishedAt || effectivePublishedAt,
                fileUrl: effectiveFileUrl,
                fileName: fileName || null,
                studentCount: registrationIds.length,
                registrationIds,
            },
        };

        try {
            await prisma.idempotencyRecord.create({
                data: {
                    scope: 'ISSUE_PERIOD_DECISION',
                    key: requestKey,
                    commandHash,
                    response: responsePayload,
                },
            });
        } catch (idempErr) {
            if (idempErr?.code === 'P2002') {
                const raceReceipt = await prisma.idempotencyRecord.findUnique({
                    where: {
                        scope_key: {
                            scope: 'ISSUE_PERIOD_DECISION',
                            key: requestKey,
                        },
                    },
                });
                if (raceReceipt && raceReceipt.commandHash === commandHash) {
                    return res.json(raceReceipt.response);
                }
            }
            throw idempErr;
        }

        res.json(responsePayload);
    } catch (error) {
        if (error instanceof WorkflowTransitionError) {
            return res.status(error.status || 400).json({
                success: false,
                code: error.code,
                message: error.message,
            });
        }
        next(error);
    }
};

const amendAssignmentDecision = async (req, res, next) => {
    try {
        const assignmentDecisionId = parseInt(req.params.decisionId, 10);
        const { amendmentNumber, reason, changes, effectiveAt } = req.body;
        const result = await createDecisionAmendment({
            assignmentDecisionId,
            signedById: req.user.id,
            amendmentNumber,
            reason,
            changes,
            effectiveAt: effectiveAt ? new Date(effectiveAt) : undefined,
            idempotencyKey: req.get('Idempotency-Key'),
        });

        if (!result.idempotent) {
            await auditLog(
                req.user.id,
                'CREATE_DECISION_AMENDMENT',
                'DecisionAmendment',
                result.id,
                { assignmentDecisionId, amendmentNumber, reason, changes },
                req.ip || null,
            );
        }
        return res.status(201).json({
            success: true,
            message: 'Đã tạo Quyết định điều chỉnh; Quyết định gốc được giữ nguyên.',
            data: result,
        });
    } catch (error) {
        if (error instanceof WorkflowTransitionError) {
            return res.status(error.status).json({ success: false, code: error.code, message: error.message });
        }
        next(error);
    }
};

const TERMINAL_REGISTRATION_STATUSES = new Set([
    'COMPLETED',
    'REJECTED',
    'DROPPED',
    'WITHDRAWN',
    'TERMINATED_FAILED_PROGRESS',
    'TERMINATED_BM01',
    'TERMINATED_BM02',
    'TERMINATED_BM04',
    'AUTO_TERMINATED',
    'DEFENSE_FAILED',
]);

const ARCHIVAL_PENDING_STATUSES = new Set([
    'DEFENSE_PASSED',
    'ARCHIVAL_SUBMITTED',
    'ARCHIVAL_ADVISOR_APPROVED',
    'ARCHIVE_INCOMPLETE',
    'APPROVED_FOR_GRADUATION',
]);

const DEFENSE_PENDING_STATUSES = new Set([
    'DEFENSE_READY',
    'READY_FOR_DEFENSE',
    'DEFENDED',
    'AWAITING_SCORES',
    'AWAITING_FINAL_APPROVAL',
]);

const buildSemesterCompletionChecklist = async (semesterId) => {
    const [registrations, pendingGradeAppealsCount, pendingAbsenceRequestsCount] = await Promise.all([
        prisma.topicRegistration.findMany({
            where: { semesterId },
            select: {
                id: true,
                status: true,
                defenseResult: {
                    select: {
                        attendanceStatus: true,
                        scoreLocked: true,
                        defenseMinutes: true,
                    },
                },
            },
        }),
        prisma.defenseGradeAppeal.count({
            where: {
                semesterId,
                status: { in: ['PENDING', 'UNDER_REVIEW'] },
            },
        }),
        prisma.defenseAbsenceRequest.count({
            where: {
                semesterId,
                status: 'PENDING',
            },
        }),
    ]);

    let unfinishedCount = 0;
    let pendingArchivalOrClearanceCount = 0;
    let pendingDefenseOrApprovalCount = 0;
    let earlyInProgressCount = 0;
    let unapprovedDefenseMinutesCount = 0;

    for (const reg of registrations) {
        if (!TERMINAL_REGISTRATION_STATUSES.has(reg.status)) {
            unfinishedCount += 1;
            if (ARCHIVAL_PENDING_STATUSES.has(reg.status)) {
                pendingArchivalOrClearanceCount += 1;
            } else if (DEFENSE_PENDING_STATUSES.has(reg.status)) {
                pendingDefenseOrApprovalCount += 1;
            } else {
                earlyInProgressCount += 1;
            }
        }

        if (
            reg.defenseResult?.scoreLocked
            && reg.defenseResult?.attendanceStatus !== 'ABSENT'
            && !reg.defenseResult?.defenseMinutes?.chairApprovedAt
        ) {
            unapprovedDefenseMinutesCount += 1;
        }
    }

    const canCompleteCleanly =
        unfinishedCount === 0
        && pendingGradeAppealsCount === 0
        && pendingAbsenceRequestsCount === 0
        && unapprovedDefenseMinutesCount === 0;

    return {
        totalRegistrations: registrations.length,
        unfinishedCount,
        pendingArchivalOrClearanceCount,
        pendingDefenseOrApprovalCount,
        earlyInProgressCount,
        unapprovedDefenseMinutesCount,
        pendingGradeAppealsCount,
        pendingAbsenceRequestsCount,
        canCompleteCleanly,
    };
};

const getSemesterCompletionChecklist = async (req, res, next) => {
    try {
        const id = Number.parseInt(req.params.id, 10);
        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({ success: false, message: 'ID học kỳ không hợp lệ.' });
        }

        const semester = await prisma.semester.findUnique({ where: { id } });
        if (!semester) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đợt đồ án.' });
        }

        const checklist = await buildSemesterCompletionChecklist(id);
        return res.json({
            success: true,
            data: {
                semesterId: id,
                semesterStatus: semester.status,
                ...checklist,
            },
        });
    } catch (error) {
        next(error);
    }
};

const completeSemester = async (req, res, next) => {
    try {
        const id = Number.parseInt(req.params.id, 10);
        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({ success: false, message: 'ID học kỳ không hợp lệ.' });
        }

        const semester = await prisma.semester.findUnique({ where: { id } });
        if (!semester) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đợt đồ án.' });
        }

        if (semester.status === 'COMPLETED') {
            return res.status(200).json({
                success: true,
                message: 'Đợt đồ án đã ở trạng thái kết thúc.',
                data: semester,
            });
        }

        const checklist = await buildSemesterCompletionChecklist(id);
        const force = Boolean(req.body?.force);
        const forceReason = String(req.body?.forceReason || '').trim();

        if (!checklist.canCompleteCleanly) {
            if (!force) {
                const reasons = [];
                if (checklist.unfinishedCount > 0) reasons.push(`${checklist.unfinishedCount} hồ sơ chưa hoàn tất`);
                if (checklist.unapprovedDefenseMinutesCount > 0) reasons.push(`${checklist.unapprovedDefenseMinutesCount} biên bản chưa ký duyệt`);
                if (checklist.pendingGradeAppealsCount > 0) reasons.push(`${checklist.pendingGradeAppealsCount} đơn phúc khảo chờ xử lý`);
                if (checklist.pendingAbsenceRequestsCount > 0) reasons.push(`${checklist.pendingAbsenceRequestsCount} đơn xin vắng mặt chờ xử lý`);
                return res.status(409).json({
                    success: false,
                    code: 'UNFINISHED_REGISTRATIONS',
                    message: `Chưa đủ điều kiện kết thúc đợt: ${reasons.join(', ')}.`,
                    unfinishedCount: checklist.unfinishedCount,
                    data: checklist,
                });
            }

            if (forceReason.length < 5) {
                return res.status(400).json({
                    success: false,
                    code: 'FORCE_REASON_REQUIRED',
                    message: 'Vui lòng nhập lý do đóng đợt ngoại lệ (tối thiểu 5 ký tự).',
                });
            }
        }

        const updated = await prisma.semester.update({
            where: { id },
            data: {
                status: 'COMPLETED',
                registrationOpen: false,
            },
        });

        await auditLog(
            req.user.id,
            'COMPLETE_SEMESTER',
            'Semester',
            id,
            {
                summary: `Kết thúc đợt đồ án ${semester.name} (${semester.code})`,
                force,
                ...(forceReason ? { forceReason } : {}),
                checklist,
            },
            req.ip || null,
        );

        return res.status(200).json({
            success: true,
            message: 'Đã kết thúc đợt đồ án thành công. Dữ liệu đợt được chuyển sang chế độ chỉ đọc.',
            data: updated,
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getAllSemesters,
    getSemesterReadiness,
    getSemesterById,
    createSemester,
    updateSemester,
    toggleSemesterRegistration,
    getSemesterCompletionChecklist,
    completeSemester,
    deleteSemester,
    issuePeriodDecision,
    issueTopicAssignmentDecisions: issuePeriodDecision,
    amendAssignmentDecision,
};
