/**
 * Academic AI Suite Controller
 * Handles BM01 outline evaluation, semantic topic similarity, and archival dossier cross-checking.
 * Backed by in-memory caching and zero-crash AI provider routing.
 */

const prisma = require('../config/database');
const aiProviderService = require('../services/ai/aiProviderService');
const aiCache = require('../services/ai/aiCache');
const bm01PdfExtractor = require('../services/ai/bm01PdfExtractor');
const { enrichDossierFilesWithText } = require('../services/ai/archivalFileExtractor');
const { resolveEffectiveTopicTitle } = require('../services/topicTitleResolverService');
const { hasAnyCapability } = require('../auth/capabilityResolver');
const { PERMISSIONS } = require('../constants/permissions');
const {
  sanitizeChatHistory,
  DEFAULT_MAX_CHAT_MESSAGE_CHARS,
} = require('../services/ai/promptSanitizer');

/**
 * Verify StoredAsset access before reading aiCache or extracting PDF text.
 * Returns a 403 response descriptor on forbidden/TAM/cross-registration access.
 * @param {{ assetId?: string|null, fileUrl?: string|null, actor?: object, registration?: object|null, dbFileUrls?: Array<string> }} params
 * @returns {Promise<{ status: number, body: object } | null>}
 */
async function verifyAssetAccessBeforeCache({
  assetId,
  fileUrl,
  actor,
  registration,
  dbFileUrls = [],
}) {
  const explicitAssetId = assetId || null;
  let targetAssetId = explicitAssetId;
  let urlAssetId = null;

  if (
    fileUrl &&
    !dbFileUrls.includes(fileUrl) &&
    typeof bm01PdfExtractor.isAllowedSupabaseUrl === 'function' &&
    bm01PdfExtractor.isAllowedSupabaseUrl(fileUrl) &&
    prisma.storedAsset &&
    typeof prisma.storedAsset.findFirst === 'function'
  ) {
    try {
      const parsed = new URL(fileUrl.trim());
      const match = parsed.pathname.match(/^\/storage\/v1\/object\/(?:(?:public|sign|authenticated)\/)?[^/]+\/(.+)$/);
      if (match && match[1]) {
        const objectKey = decodeURIComponent(match[1]);
        const matchedAsset = await prisma.storedAsset.findFirst({
          where: { objectKey },
          select: { id: true },
        });
        if (matchedAsset?.id) {
          urlAssetId = matchedAsset.id;
        }
      }
    } catch (_urlErr) {
      // Ignore URL parsing issues; downstream SSRF guard handles invalid URLs
    }
  }

  const assetIdsToCheck = Array.from(new Set([targetAssetId, urlAssetId].filter(Boolean)));
  if (assetIdsToCheck.length === 0 || typeof bm01PdfExtractor.assertAssetAccess !== 'function') {
    return null;
  }

  for (const checkAssetId of assetIdsToCheck) {
    try {
      await bm01PdfExtractor.assertAssetAccess({
        assetId: checkAssetId,
        actor,
        registration,
        prisma,
      });
    } catch (err) {
      if (
        err?.statusCode === 403 ||
        err?.code === 'FORBIDDEN' ||
        err?.code === 'ASSET_ACCESS_DENIED' ||
        checkAssetId === explicitAssetId
      ) {
        return {
          status: 403,
          body: {
            success: false,
            error: 'FORBIDDEN',
            message: err.message || 'Bạn không có quyền truy cập tệp PDF BM01 này.',
          },
        };
      }
      return null;
    }
  }
  return null;
}

/**
 * Check if the user has Admin or Academic Affairs (Thư ký) privileges via RBAC capabilities.
 * @param {object} user
 * @returns {boolean}
 */
function isAdminOrAcademicAffairs(user) {
  if (!user) return false;
  return hasAnyCapability(user, [
    PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW,
    PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
    PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
    PERMISSIONS.TOPIC_ASSIGNMENT_DECISION_ISSUE,
    PERMISSIONS.TITLE_ADJUSTMENT_APPENDIX_ISSUE,
    PERMISSIONS.VIEW_ALL_TOPICS,
    PERMISSIONS.SEMESTER_MANAGE,
  ]);
}

/**
 * 1. BM01 Outline Evaluation Copilot
 * POST /api/ai/bm01-copilot
 * Body: { registrationId: number, outlineContent?: object, assetId?: string, fileUrl?: string }
 */
async function bm01Copilot(req, res, next) {
  try {
    const { registrationId, outlineContent, assetId, fileUrl } = req.body || {};

    if (!registrationId || (!outlineContent && !assetId && !fileUrl)) {
      return res.status(400).json({
        success: false,
        error: 'BAD_REQUEST',
        message: 'registrationId và outlineContent (hoặc assetId/fileUrl) là bắt buộc.',
      });
    }
    if (outlineContent && JSON.stringify(outlineContent).length > 32768) {
      return res.status(400).json({
        success: false,
        error: 'INPUT_TOO_LONG',
        message: 'Nội dung đề cương vượt quá giới hạn tối đa cho phép (32 KB).',
      });
    }

    const regId = Number(registrationId);
    let registration = null;

    try {
      registration = await prisma.topicRegistration.findUnique({
        where: { id: regId },
        include: {
          student: { select: { id: true, fullName: true, code: true, email: true } },
          topic: {
            select: {
              id: true,
              title: true,
              mentorId: true,
              mentor: { select: { id: true, fullName: true, email: true } },
            },
          },
          council: { include: { members: true } },
          outlineCouncil: { include: { members: true } },
          defenseCouncil: { include: { members: true } },
        },
      });
    } catch (err) {
      // Fallback in case of mock differences
      registration = await prisma.topicRegistration.findUnique({
        where: { id: regId },
        include: {
          student: true,
          topic: true,
          council: { include: { members: true } },
          outlineCouncil: { include: { members: true } },
          defenseCouncil: { include: { members: true } },
        },
      });
    }

    if (!registration) {
      return res.status(404).json({
        success: false,
        error: 'NOT_FOUND',
        message: 'Không tìm thấy hồ sơ đăng ký đề tài.',
      });
    }

    // Authorization check: Student owner, Assigned Mentor, Council Member, or Admin/Academic Affairs
    const userId = req.user?.id;
    const isOwner = userId === registration.studentId || userId === registration.student?.id;
    const isMentor =
      userId === registration.topic?.mentorId ||
      userId === registration.topic?.mentor?.id;
    const allCouncilMembers = [
      ...(registration.outlineCouncil?.members || []),
      ...(registration.defenseCouncil?.members || []),
      ...(registration.council?.members || []),
    ];
    const isCouncilMember = allCouncilMembers.some(
      (m) => m && m.isActive !== false && m.lecturerId === userId
    );
    const isStaff = isAdminOrAcademicAffairs(req.user);

    if (!isOwner && !isMentor && !isCouncilMember && !isStaff) {
      return res.status(403).json({
        success: false,
        error: 'FORBIDDEN',
        message: 'Bạn không có quyền truy cập hoặc đánh giá đề cương của hồ sơ này.',
      });
    }

    // Resolve PDF source: explicit assetId/fileUrl from request, or fallback to latest BM01 submission on registration
    let resolvedAssetId = typeof assetId === 'string' && assetId.trim() ? assetId.trim() : null;
    let resolvedFileUrl = typeof fileUrl === 'string' && fileUrl.trim() ? fileUrl.trim() : null;
    let dbBm01FileUrl = null;

    if (!resolvedAssetId && !resolvedFileUrl) {
      if (registration.outlineAssetId) {
        resolvedAssetId = registration.outlineAssetId;
      } else if (prisma.submission && typeof prisma.submission.findFirst === 'function') {
        try {
          const latestBm01Sub = await prisma.submission.findFirst({
            where: {
              registrationId: regId,
              task: {
                taskType: { in: ['BM01', 'BM01_INITIAL_SUBMISSION', 'BM01_RESUBMISSION'] },
              },
            },
            orderBy: { submittedAt: 'desc' },
            select: { assetId: true, fileUrl: true },
          });
          if (latestBm01Sub?.assetId) {
            resolvedAssetId = latestBm01Sub.assetId;
          } else if (latestBm01Sub?.fileUrl) {
            resolvedFileUrl = latestBm01Sub.fileUrl;
            dbBm01FileUrl = latestBm01Sub.fileUrl;
          }
        } catch (_lookupErr) {
          // Non-fatal: continue with form outlineContent only
        }
      }
    }

    const assetAccessError = await verifyAssetAccessBeforeCache({
      assetId: resolvedAssetId,
      fileUrl: resolvedFileUrl,
      actor: req.user,
      registration,
      dbFileUrls: [registration.outlineFileUrl, dbBm01FileUrl].filter(Boolean),
    });
    if (assetAccessError) {
      return res.status(assetAccessError.status).json(assetAccessError.body);
    }

    const rawOutlineObj =
      outlineContent && typeof outlineContent === 'object'
        ? { ...outlineContent }
        : typeof outlineContent === 'string' && outlineContent.trim()
        ? { summary: outlineContent.trim() }
        : {};
    if (!rawOutlineObj.topicTitle) {
      rawOutlineObj.topicTitle =
        (typeof req.body?.topicTitle === 'string' && req.body.topicTitle.trim()) ||
        registration.adjustedTitle ||
        registration.topic?.title ||
        '';
    }
    const safeOutlineContent = rawOutlineObj;

    // Check in-memory cache (include assetId & fileUrl so uploading a new PDF busts old cache)
    const cacheKeyPayload = {
      registrationId: regId,
      outlineContent: safeOutlineContent,
      assetId: resolvedAssetId,
      fileUrl: resolvedFileUrl,
    };
    const cachedResult = aiCache.get('bm01_copilot', cacheKeyPayload);
    if (cachedResult) {
      return res.json({
        success: true,
        data: cachedResult,
        fromCache: true,
      });
    }

    // Extract PDF text if available
    let extractedPdf = null;
    if (resolvedAssetId || resolvedFileUrl) {
      try {
        extractedPdf = await bm01PdfExtractor.extractBM01Pdf({
          assetId: resolvedAssetId,
          fileUrl: resolvedFileUrl,
          actor: req.user,
          registration,
        });
      } catch (pdfErr) {
        if (pdfErr?.statusCode === 403) {
          return res.status(403).json({
            success: false,
            error: 'FORBIDDEN',
            message: pdfErr.message || 'Bạn không có quyền truy cập tệp PDF BM01 này.',
          });
        }
        console.warn(`[AIController] BM01 PDF extraction warning: ${pdfErr.message}`);
      }
    }

    // Execute evaluation
    const result = await aiProviderService.analyzeBM01Outline(safeOutlineContent, {
      extractedPdf,
    });

    // Save to cache (default TTL 5 min)
    aiCache.set('bm01_copilot', cacheKeyPayload, result);

    return res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * 2. Topic Semantic Similarity Check
 * POST /api/ai/topic-similarity
 * Body: { title: string, summary?: string }
 */
async function topicSimilarity(req, res, next) {
  try {
    const { title, summary, excludeTopicId } = req.body;

    if (!title || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({
        success: false,
        error: 'BAD_REQUEST',
        message: 'Tiêu đề đề tài (title) là bắt buộc.',
      });
    }

    const cleanTitle = title.trim();
    const cleanSummary = typeof summary === 'string' ? summary.trim() : '';

    if (cleanTitle.length > 500 || cleanSummary.length > 3000) {
      return res.status(400).json({
        success: false,
        error: 'BAD_REQUEST',
        message: 'Tiêu đề (tối đa 500 ký tự) hoặc tóm tắt (tối đa 3000 ký tự) vượt quá giới hạn cho phép.',
      });
    }
    const parsedExcludeId =
      excludeTopicId !== undefined && excludeTopicId !== null && excludeTopicId !== ''
        ? parseInt(excludeTopicId, 10)
        : null;
    const validExcludeId = Number.isInteger(parsedExcludeId) && parsedExcludeId > 0 ? parsedExcludeId : null;

    // Check in-memory cache
    const cacheKeyPayload = {
      title: cleanTitle,
      summary: cleanSummary,
      excludeTopicId: validExcludeId,
    };
    const cachedResult = aiCache.get('topic_similarity', cacheKeyPayload);
    if (cachedResult) {
      return res.json({
        success: true,
        data: cachedResult,
        fromCache: true,
      });
    }

    const topicWhere = validExcludeId
      ? { status: 'APPROVED', id: { not: validExcludeId } }
      : { status: 'APPROVED' };

    // Fetch approved historical topics from database
    let rawTopics = [];
    try {
      rawTopics = await prisma.topic.findMany({
        where: topicWhere,
        select: {
          id: true,
          title: true,
          description: true,
          mentor: { select: { fullName: true } },
          semester: { select: { name: true, code: true } },
        },
        take: 150,
        orderBy: { createdAt: 'desc' },
      });
    } catch (dbErr) {
      // Fallback if schema mock uses lecturer instead of mentor
      try {
        rawTopics = await prisma.topic.findMany({
          where: topicWhere,
          select: {
            id: true,
            title: true,
            description: true,
            lecturer: { select: { fullName: true } },
          },
          take: 150,
          orderBy: { createdAt: 'desc' },
        });
      } catch (err2) {
        rawTopics = await prisma.topic.findMany({
          where: topicWhere,
          select: {
            id: true,
            title: true,
            description: true,
          },
          take: 150,
          orderBy: { createdAt: 'desc' },
        }).catch(() => []);
      }
    }

    const existingTopics = (rawTopics || []).map((t) => ({
      id: t.id,
      title: t.title,
      summary: t.description || '',
      description: t.description || '',
      mentorName: t.mentor?.fullName || t.lecturer?.fullName || 'N/A',
      semester: t.semester?.name || t.semester?.code || 'Lịch sử',
    }));

    // Perform AI semantic similarity analysis
    const rawResult = await aiProviderService.checkTopicSimilarity(
      { title: cleanTitle, summary: cleanSummary },
      existingTopics
    );

    // Normalize result with both aliases (recommendations and refinedTitleSuggestions)
    const suggestions = rawResult.refinedTitleSuggestions || rawResult.recommendations || [];
    const result = {
      ...rawResult,
      recommendations: suggestions,
      refinedTitleSuggestions: suggestions,
    };

    // Save to cache
    aiCache.set('topic_similarity', cacheKeyPayload, result);

    return res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * 3. Cross-Check Archival Dossier
 * POST /api/ai/cross-check-archive
 * Body: { registrationId: number }
 */
async function crossCheckArchive(req, res, next) {
  try {
    const { registrationId } = req.body || {};

    if (!registrationId) {
      return res.status(400).json({
        success: false,
        error: 'BAD_REQUEST',
        message: 'registrationId là bắt buộc.',
      });
    }

    const regId = Number(registrationId);
    let registration = null;

    try {
      registration = await prisma.topicRegistration.findUnique({
        where: { id: regId },
        include: {
          student: { select: { id: true, fullName: true, code: true, email: true } },
          topic: {
            include: {
              mentor: { select: { id: true, fullName: true, code: true, email: true } },
            },
          },
          documentVersions: true,
          archive: true,
        },
      });
    } catch (err) {
      // Support alternate mock relation names
      try {
        registration = await prisma.topicRegistration.findUnique({
          where: { id: regId },
          include: {
            student: true,
            topic: { include: { mentor: true } },
            defenseDocumentVersions: true,
            projectArchive: true,
          },
        });
      } catch (err2) {
        registration = await prisma.topicRegistration.findUnique({
          where: { id: regId },
          include: {
            student: true,
            topic: true,
          },
        }).catch(() => null);
      }
    }

    if (!registration) {
      return res.status(404).json({
        success: false,
        error: 'NOT_FOUND',
        message: 'Không tìm thấy hồ sơ đăng ký đề tài.',
      });
    }

    // Authorization check: Admin, Thư ký, GVHD hướng dẫn, hoặc Sinh viên sở hữu hồ sơ
    const userId = req.user?.id;
    const isOwner = userId === registration.studentId || userId === registration.student?.id;
    const isMentor =
      userId === registration.topic?.mentorId ||
      userId === registration.topic?.mentor?.id;
    const isStaff = isAdminOrAcademicAffairs(req.user);

    if (!isOwner && !isMentor && !isStaff) {
      return res.status(403).json({
        success: false,
        error: 'FORBIDDEN',
        message: 'Bạn không có quyền đối soát hồ sơ lưu chiểu này.',
      });
    }

    // Resolve effective legal topic title
    let effectiveTitleObj = null;
    try {
      effectiveTitleObj = await resolveEffectiveTopicTitle(regId, new Date());
    } catch (resolverErr) {
      effectiveTitleObj = {
        title: registration.bm01ApprovedTitleSnapshot || registration.topic?.title || '',
      };
    }
    const effectiveOfficialTitle =
      effectiveTitleObj?.title ||
      registration.bm01ApprovedTitleSnapshot ||
      registration.topic?.title ||
      '';

    // Collect dossier files strictly from trusted database records (never trust req.body.dossierFiles)
    let dossierFiles = [];
    const docVersions = registration.documentVersions || registration.defenseDocumentVersions || [];
    const archive = registration.archive || registration.projectArchive;

    if (Array.isArray(archive?.dossierFiles) && archive.dossierFiles.length > 0) {
      dossierFiles = archive.dossierFiles;
    } else if (docVersions.length > 0) {
      // Keep only the latest version per documentType (prioritizing POST_DEFENSE stage when present)
      const latestByType = new Map();
      const stagePriority = (doc) => {
        const s = String(doc?.stage || doc?.submissionStage || '').toUpperCase();
        return s === 'POST_DEFENSE' ? 2 : s === 'PRE_DEFENSE' ? 1 : 0;
      };
      for (const doc of docVersions) {
        if (!doc) continue;
        const key = String(doc.documentType || doc.type || 'UNKNOWN').toUpperCase();
        const prev = latestByType.get(key);
        if (!prev) {
          latestByType.set(key, doc);
          continue;
        }
        const prevStage = stagePriority(prev);
        const curStage = stagePriority(doc);
        const prevVer = Number(prev.versionNumber || prev.versionNo || 0);
        const curVer = Number(doc.versionNumber || doc.versionNo || 0);
        const prevTime = prev.uploadedAt || prev.createdAt ? new Date(prev.uploadedAt || prev.createdAt).getTime() : 0;
        const curTime = doc.uploadedAt || doc.createdAt ? new Date(doc.uploadedAt || doc.createdAt).getTime() : 0;
        if (
          curStage > prevStage ||
          (curStage === prevStage && (curVer > prevVer || (curVer === prevVer && (curTime > prevTime || (doc.id || 0) > (prev.id || 0)))))
        ) {
          latestByType.set(key, doc);
        }
      }

      dossierFiles = Array.from(latestByType.values()).map((doc) => ({
        fileName: doc.fileName,
        fileUrl: doc.fileUrl,
        assetId: doc.assetId || null,
        documentType: doc.documentType,
        extractedTitle: doc.extractedTitle,
        extractedStudentName: doc.extractedStudentName,
        extractedStudentCode: doc.extractedStudentCode,
        extractedMentorName: doc.extractedMentorName,
      }));
    } else if (archive) {
      const reportName = archive.reportFileName || archive.reportPdfFileName || archive.reportWordFileName;
      const reportUrl = archive.reportPdfFileUrl || archive.reportFileUrl || archive.reportWordFileUrl;
      if (reportName) {
        dossierFiles.push({
          fileName: reportName,
          fileUrl: reportUrl,
          assetId: archive.reportPdfAssetId || archive.reportWordAssetId || archive.assetId || null,
          documentType: 'REPORT',
          extractedTitle: archive.reportTitle || undefined,
        });
      }
    }

    // Check in-memory cache
    const cacheKeyPayload = {
      registrationId: regId,
      effectiveOfficialTitle,
      dossierFiles,
    };
    const cachedResult = aiCache.get('cross_check_archive', cacheKeyPayload);
    if (cachedResult) {
      return res.json({
        success: true,
        data: cachedResult,
        fromCache: true,
      });
    }

    // Prepare registration payload for cross-checking
    const registrationData = {
      registration,
      effectiveOfficialTitle,
      topicTitle: effectiveOfficialTitle,
      student: registration.student,
      studentName: registration.student?.fullName || '',
      studentCode: registration.student?.code || registration.student?.studentProfile?.studentId || '',
      mentor: registration.topic?.mentor,
      mentorName: registration.topic?.mentor?.fullName || '',
    };

    const enrichedFiles = await enrichDossierFilesWithText(dossierFiles, {
      actor: req.user,
      registration,
    });

    const rawResult = await aiProviderService.crossCheckArchivalDossier(registrationData, enrichedFiles);

    const hasCrossCheckEvidence = Array.isArray(enrichedFiles) && enrichedFiles.some(
      (f) =>
        (typeof f?.extractedText === 'string' && f.extractedText.trim().length > 0) ||
        Boolean(f?.extractedTitle || f?.extractedStudentName || f?.extractedStudentCode || f?.extractedMentorName)
    );
    const isReadyForArchiving =
      hasCrossCheckEvidence &&
      rawResult.overallStatus === 'MATCHED' &&
      (!rawResult.discrepancies || rawResult.discrepancies.length === 0);

    const result = {
      ...rawResult,
      isReadyForArchiving,
    };

    // Save to cache
    aiCache.set('cross_check_archive', cacheKeyPayload, result);

    return res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * 4. Generate Academic Feedback (BM01, BM03, BM04, DEFENSE)
 * POST /api/ai/generate-feedback
 * Body: { contextType, topicTitle, studentName, scores, notes, registrationId?, assetId?, fileUrl? }
 */
async function generateFeedback(req, res, next) {
  try {
    const {
      contextType,
      topicTitle,
      studentName,
      scores,
      notes,
      registrationId,
      assetId,
      fileUrl,
    } = req.body || {};

    const normalizedContextType = String(contextType || 'BM01').trim().toUpperCase();
    let resolvedAssetId = typeof assetId === 'string' && assetId.trim() ? assetId.trim() : null;
    let resolvedFileUrl = typeof fileUrl === 'string' && fileUrl.trim() ? fileUrl.trim() : null;
    if ((topicTitle && String(topicTitle).length > 500) || JSON.stringify({ notes, scores }).length > 16384) {
      return res.status(400).json({
        success: false,
        error: 'INPUT_TOO_LONG',
        message: 'Dữ liệu đầu vào vượt quá giới hạn độ dài cho phép.',
      });
    }
    let registration = null;

    if (registrationId && prisma.topicRegistration && typeof prisma.topicRegistration.findUnique === 'function') {
      const regId = Number(registrationId);
      if (Number.isFinite(regId)) {
        try {
          registration = await prisma.topicRegistration.findUnique({
            where: { id: regId },
            include: {
              student: { select: { id: true, fullName: true } },
              topic: { select: { id: true, title: true, mentorId: true } },
              council: { include: { members: true } },
              outlineCouncil: { include: { members: true } },
              defenseCouncil: { include: { members: true } },
            },
          });
        } catch (_regErr) {
          registration = null;
        }
      }
    }

    if (registration) {
      const userId = req.user?.id;
      const isOwner = userId === registration.studentId || userId === registration.student?.id;
      const isMentor =
        userId === registration.topic?.mentorId ||
        userId === registration.topic?.mentor?.id;
      const allCouncilMembers = [
        ...(registration.outlineCouncil?.members || []),
        ...(registration.defenseCouncil?.members || []),
        ...(registration.council?.members || []),
      ];
      const isCouncilMember = allCouncilMembers.some(
        (m) => m && m.isActive !== false && m.lecturerId === userId
      );
      const hasOversight = hasAnyCapability(req.user, [
        PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
        PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
        PERMISSIONS.OUTLINE_COUNCIL_MANAGE,
        PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
      ]);

      if (!isOwner && !isMentor && !isCouncilMember && !hasOversight) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN',
          message: 'Bạn không có quyền truy cập hoặc tạo nhận xét cho hồ sơ này.',
        });
      }
    }

    let dbBm01FileUrl = null;
    if (normalizedContextType === 'BM01' && !resolvedAssetId && !resolvedFileUrl && registration) {
      if (registration.outlineAssetId) {
        resolvedAssetId = registration.outlineAssetId;
      } else if (registration.outlineFileUrl) {
        resolvedFileUrl = registration.outlineFileUrl;
      } else if (prisma.submission && typeof prisma.submission.findFirst === 'function') {
        try {
          const latestBm01Sub = await prisma.submission.findFirst({
            where: {
              registrationId: registration.id,
              task: {
                taskType: { in: ['BM01', 'BM01_INITIAL_SUBMISSION', 'BM01_RESUBMISSION'] },
              },
            },
            orderBy: { submittedAt: 'desc' },
            select: { assetId: true, fileUrl: true },
          });
          if (latestBm01Sub?.assetId) {
            resolvedAssetId = latestBm01Sub.assetId;
          } else if (latestBm01Sub?.fileUrl) {
            resolvedFileUrl = latestBm01Sub.fileUrl;
            dbBm01FileUrl = latestBm01Sub.fileUrl;
          }
        } catch (_subErr) {
          // Non-fatal: continue without PDF
        }
      }
    }

    const assetAccessError = await verifyAssetAccessBeforeCache({
      assetId: resolvedAssetId,
      fileUrl: resolvedFileUrl,
      actor: req.user,
      registration,
      dbFileUrls: [registration?.outlineFileUrl, dbBm01FileUrl].filter(Boolean),
    });
    if (assetAccessError) {
      return res.status(assetAccessError.status).json(assetAccessError.body);
    }

    const cacheKeyPayload = {
      contextType: normalizedContextType,
      topicTitle: (topicTitle || '').trim(),
      studentName: (studentName || '').trim(),
      scores: scores || {},
      notes: (notes || '').trim(),
      registrationId: registrationId ? Number(registrationId) : null,
      assetId: resolvedAssetId,
      fileUrl: resolvedFileUrl,
    };

    const cachedResult = aiCache.get('generate_feedback', cacheKeyPayload);
    if (cachedResult) {
      return res.json({
        success: true,
        data: cachedResult,
        fromCache: true,
      });
    }

    let pdfText = '';
    if (normalizedContextType === 'BM01' && (resolvedAssetId || resolvedFileUrl)) {
      try {
        const extractedPdf = await bm01PdfExtractor.extractBM01Pdf({
          assetId: resolvedAssetId,
          fileUrl: resolvedFileUrl,
          actor: req.user,
          registration,
        });
        if (extractedPdf && !extractedPdf.isScannedOrEmpty && extractedPdf.text) {
          pdfText = extractedPdf.text;
        }
      } catch (pdfErr) {
        if (pdfErr?.statusCode === 403) {
          return res.status(403).json({
            success: false,
            error: 'FORBIDDEN',
            message: pdfErr.message || 'Bạn không có quyền truy cập tệp PDF BM01 này.',
          });
        }
        console.warn(`[AIController] BM01 feedback PDF extraction skipped: ${pdfErr.message}`);
      }
    }

    const result = await aiProviderService.generateFeedback({
      contextType: normalizedContextType,
      topicTitle,
      studentName,
      scores,
      notes,
      pdfText,
    });

    aiCache.set('generate_feedback', cacheKeyPayload, result);

    return res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * 5. Generate 3-Tiered Defense Questions
 * POST /api/ai/generate-defense-questions
 * Body: { topicTitle: string, description?: string, technologies?: string, major?: string }
 */
async function generateDefenseQuestions(req, res, next) {
  try {
    const { topicTitle, description, technologies, major, registrationId } = req.body || {};

    if (!topicTitle || typeof topicTitle !== 'string' || !topicTitle.trim()) {
      return res.status(400).json({
        success: false,
        error: 'BAD_REQUEST',
        message: 'Tiêu đề đề tài (topicTitle) là bắt buộc.',
      });
    }

    const cleanTitle = topicTitle.trim();
    if (cleanTitle.length > 500 || String(description || '').length > 5000 || String(technologies || '').length > 2000) {
      return res.status(400).json({
        success: false,
        error: 'INPUT_TOO_LONG',
        message: 'Độ dài tiêu đề, mô tả hoặc công nghệ vượt quá giới hạn cho phép.',
      });
    }
    let enrichedDesc = (description || '').trim();
    const cleanTech = (technologies || '').trim();
    const cleanMajor = (major || '').trim();

    const regId = registrationId ? parseInt(registrationId, 10) : null;
    if (Number.isInteger(regId) && regId > 0) {
      try {
        const reg = await prisma.topicRegistration.findUnique({
          where: { id: regId },
          include: {
            topic: { select: { title: true, description: true, mentorId: true } },
            bm04Evaluation: {
              select: {
                researchContentScore: true,
                applicabilityScore: true,
                generalNotes: true,
              },
            },
            defenseCouncil: {
              include: { members: { where: { isActive: true }, select: { lecturerId: true } } },
            },
          },
        });
        const isAllowedReg =
          reg &&
          (isAiStaff(req.user) ||
            reg.topic?.mentorId === req.user?.id ||
            (reg.defenseCouncil?.members || []).some((m) => m.lecturerId === req.user?.id));
        if (isAllowedReg) {
          const contextBits = [];
          if (enrichedDesc) contextBits.push(enrichedDesc);
          else if (reg.topic?.description) contextBits.push(String(reg.topic.description).trim());
          if (reg.bm04Evaluation?.researchContentScore) {
            contextBits.push(`Nhận xét nội dung BM04: ${reg.bm04Evaluation.researchContentScore}`);
          }
          if (reg.bm04Evaluation?.applicabilityScore) {
            contextBits.push(`Tính ứng dụng BM04: ${reg.bm04Evaluation.applicabilityScore}`);
          }
          enrichedDesc = contextBits.join('\n').slice(0, 1500);
        }
      } catch (regErr) {
        console.warn(`[AIController] Optional defense context load skipped: ${regErr.message}`);
      }
    }

    const cacheKeyPayload = {
      topicTitle: cleanTitle,
      description: enrichedDesc,
      technologies: cleanTech,
      major: cleanMajor,
      registrationId: Number.isInteger(regId) && regId > 0 ? regId : null,
    };

    const cachedResult = aiCache.get('generate_defense_questions', cacheKeyPayload);
    if (cachedResult) {
      return res.json({
        success: true,
        data: cachedResult,
        fromCache: true,
      });
    }

    const result = await aiProviderService.generateDefenseQuestions({
      topicTitle: cleanTitle,
      description: enrichedDesc,
      technologies: cleanTech,
      major: cleanMajor,
    });

    aiCache.set('generate_defense_questions', cacheKeyPayload, result);

    return res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * 6. Academic Regulation Chatbot Q&A
 * POST /api/ai/regulation-chat
 * Body: { message: string, history?: Array<object> }
 */
function parseRegulationChatRequest(req, res) {
  const { message, history } = req.body || {};

  if (!message || typeof message !== 'string' || !message.trim()) {
    res.status(400).json({
      success: false,
      error: 'BAD_REQUEST',
      message: 'Nội dung tin nhắn (message) là bắt buộc.',
    });
    return null;
  }

  const cleanMessage = message.trim();
  if (cleanMessage.length > DEFAULT_MAX_CHAT_MESSAGE_CHARS) {
    res.status(400).json({
      success: false,
      error: 'BAD_REQUEST',
      message: `Nội dung tin nhắn không được vượt quá ${DEFAULT_MAX_CHAT_MESSAGE_CHARS} ký tự.`,
    });
    return null;
  }

  const normalizedPromptMessage = aiCache.normalizePromptText(cleanMessage, { lowercase: true });
  const historyList = sanitizeChatHistory(history, {
    maxTurns: 10,
    maxCharsPerTurn: 1000,
  });

  const isSuperOrAcademic = isAdminOrAcademicAffairs(req.user);

  const cacheKeyPayload = {
    message: normalizedPromptMessage,
    history: historyList,
    role: req.user?.role || 'STUDENT',
    userId: req.user?.id || 'anonymous',
    isSuperOrAcademic: Boolean(isSuperOrAcademic),
  };

  return {
    cleanMessage,
    historyList,
    cacheKeyPayload,
  };
}

async function regulationChat(req, res, next) {
  try {
    const parsed = parseRegulationChatRequest(req, res);
    if (!parsed) return;
    const { cleanMessage, historyList, cacheKeyPayload } = parsed;

    const cachedResult = aiCache.get('regulation_chat', cacheKeyPayload);
    if (cachedResult) {
      if (cachedResult.reply && typeof cachedResult.reply === 'string') {
        cachedResult.reply = aiProviderService.sanitizeAiReply(cachedResult.reply);
      }
      return res.json({
        success: true,
        data: cachedResult,
        fromCache: true,
      });
    }

    const result = await aiProviderService.answerAcademicChat({
      message: cleanMessage,
      history: historyList,
      user: req.user,
    });

    if (result && result.reply && typeof result.reply === 'string') {
      result.reply = aiProviderService.sanitizeAiReply(result.reply);
    }

    aiCache.set('regulation_chat', cacheKeyPayload, result);

    return res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/ai/regulation-chat/stream
 * Server-Sent Events (SSE) stream for academic chatbot replies.
 */
async function regulationChatStream(req, res, next) {
  try {
    const parsed = parseRegulationChatRequest(req, res);
    if (!parsed) return;
    const { cleanMessage, historyList, cacheKeyPayload } = parsed;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const writeSseEvent = (event, data) => {
      if (res.writableEnded || res.destroyed) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const cachedResult = aiCache.get('regulation_chat', cacheKeyPayload);
    if (cachedResult) {
      if (cachedResult.reply && typeof cachedResult.reply === 'string') {
        cachedResult.reply = aiProviderService.sanitizeAiReply(cachedResult.reply);
      }
      writeSseEvent('meta', {
        role: cachedResult.role,
        relatedRegulations: cachedResult.relatedRegulations || [],
        suggestedQuickQuestions: cachedResult.suggestedQuickQuestions || [],
        suggestedActions: cachedResult.suggestedActions || [],
      });
      if (cachedResult.reply) {
        writeSseEvent('token', { delta: cachedResult.reply });
      }
      writeSseEvent('done', { data: cachedResult, fromCache: true });
      return res.end();
    }

    const abortController = new AbortController();
    const handleClientClose = () => {
      if (!res.writableEnded && !res.writableFinished) {
        abortController.abort();
      }
    };
    res.on('close', handleClientClose);

    try {
      const result = await aiProviderService.answerAcademicChatStream(
        {
          message: cleanMessage,
          history: historyList,
          user: req.user,
        },
        {
          signal: abortController.signal,
          onMeta: (meta) => writeSseEvent('meta', meta),
          onToken: (delta) => writeSseEvent('token', { delta }),
        }
      );

      if (!abortController.signal.aborted) {
        if (result && result.reply && typeof result.reply === 'string') {
          result.reply = aiProviderService.sanitizeAiReply(result.reply);
        }
        aiCache.set('regulation_chat', cacheKeyPayload, result);
        writeSseEvent('done', { data: result, fromCache: false });
      }
    } catch (streamErr) {
      if (abortController.signal.aborted || streamErr?.name === 'AbortError') {
        // Client cancelled intentionally; end stream cleanly.
      } else {
        writeSseEvent('error', {
          message: streamErr?.message || 'Không thể tra cứu quy chế học vụ với AI',
        });
      }
    } finally {
      res.off('close', handleClientClose);
      if (!res.writableEnded) {
        res.end();
      }
    }
  } catch (error) {
    next(error);
  }
}

/**
 * 7. Generate BM04 Evaluation Suggestions from BM03 Milestones
 * POST /api/ai/bm04-suggestion
 * Body: { registrationId: number }
 */
async function bm04Suggestion(req, res, next) {
  try {
    const { registrationId } = req.body || {};

    if (!registrationId) {
      return res.status(400).json({
        success: false,
        error: 'BAD_REQUEST',
        message: 'registrationId là bắt buộc.',
      });
    }

    const regId = Number(registrationId);
    let registration = null;

    try {
      registration = await prisma.topicRegistration.findUnique({
        where: { id: regId },
        include: {
          student: { select: { id: true, fullName: true, code: true, email: true } },
          topic: {
            select: {
              id: true,
              title: true,
              mentorId: true,
              mentor: { select: { id: true, fullName: true, email: true } },
            },
          },
          bm03Record: {
            include: {
              meetings: { orderBy: { meetingDate: 'asc' } },
              stageEvaluations: true,
            },
          },
          meetingLogs: { orderBy: { meetingDate: 'asc' } },
          checkpointEvaluations: { orderBy: { checkpointNo: 'asc' } },
        },
      });
    } catch (err) {
      registration = await prisma.topicRegistration.findUnique({
        where: { id: regId },
        include: {
          student: true,
          topic: true,
          bm03Record: {
            include: {
              meetings: true,
              stageEvaluations: true,
            },
          },
          meetingLogs: true,
          checkpointEvaluations: true,
        },
      });
    }

    if (!registration) {
      return res.status(404).json({
        success: false,
        error: 'NOT_FOUND',
        message: 'Không tìm thấy hồ sơ đăng ký đề tài.',
      });
    }

    // Authorization check: Assigned Mentor or Admin/Academic Affairs
    const userId = req.user?.id;
    const isMentor =
      userId === registration.topic?.mentorId ||
      userId === registration.topic?.mentor?.id;
    const isStaff = isAdminOrAcademicAffairs(req.user);

    if (!isMentor && !isStaff) {
      return res.status(403).json({
        success: false,
        error: 'FORBIDDEN',
        message: 'Chỉ Giảng viên hướng dẫn hoặc Quản trị viên mới có quyền sử dụng tính năng gợi ý nhận xét BM04.',
      });
    }

    // Resolve legal topic title
    let effectiveTitleObj = null;
    try {
      effectiveTitleObj = await resolveEffectiveTopicTitle(regId, new Date());
    } catch (resolverErr) {
      effectiveTitleObj = {
        title: registration.bm01ApprovedTitleSnapshot || registration.topic?.title || '',
      };
    }
    const effectiveOfficialTitle =
      effectiveTitleObj?.title ||
      registration.bm01ApprovedTitleSnapshot ||
      registration.topic?.title ||
      '';

    const meetingsList = registration.bm03Record?.meetings || [];
    const meetingLogsList = registration.meetingLogs || [];
    const checkpointsList = registration.checkpointEvaluations || [];
    const stageEvaluationsList = registration.bm03Record?.stageEvaluations || [];

    const allTimestamps = [
      ...meetingsList.map((m) => m?.updatedAt || m?.createdAt || m?.meetingDate),
      ...meetingLogsList.map((m) => m?.updatedAt || m?.createdAt || m?.meetingDate),
      ...checkpointsList.map((c) => c?.updatedAt || c?.evaluatedAt || c?.createdAt),
      ...stageEvaluationsList.map((s) => s?.updatedAt || s?.evaluatedAt || s?.createdAt),
    ]
      .filter(Boolean)
      .map((d) => new Date(d).getTime())
      .filter((t) => Number.isFinite(t));
    const latestBm03UpdatedAt = allTimestamps.length > 0 ? Math.max(...allTimestamps) : 0;

    const cacheKeyPayload = {
      registrationId: regId,
      effectiveOfficialTitle,
      meetingsCount: meetingsList.length + meetingLogsList.length,
      checkpointsCount: checkpointsList.length,
      stageEvaluationsCount: stageEvaluationsList.length,
      latestBm03UpdatedAt,
    };

    const cachedResult = aiCache.get('bm04_suggestion', cacheKeyPayload);
    if (cachedResult) {
      return res.json({
        success: true,
        data: cachedResult,
        fromCache: true,
      });
    }

    const payload = {
      registrationId: regId,
      topicTitle: effectiveOfficialTitle,
      studentName: registration.student?.fullName || '',
      studentCode: registration.student?.code || '',
      mentorName: registration.topic?.mentor?.fullName || '',
      meetings: meetingsList,
      meetingLogs: meetingLogsList,
      checkpoints: checkpointsList,
      stageEvaluations: stageEvaluationsList,
    };

    const result = await aiProviderService.generateBM04Suggestion(payload);
    aiCache.set('bm04_suggestion', cacheKeyPayload, result);

    return res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  bm01Copilot,
  topicSimilarity,
  crossCheckArchive,
  generateFeedback,
  generateDefenseQuestions,
  regulationChat,
  regulationChatStream,
  bm04Suggestion,
};
