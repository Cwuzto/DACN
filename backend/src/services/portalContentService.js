const prisma = require('../config/database');
const { auditLog } = require('./auditLogService');
const {
  sanitizePortalHtml,
  normalizeSafeHttpUrl,
  assertSafePortalUrl,
} = require('./portalContentSanitizer');
const { storedAssetService } = require('./storedAssetService');
const { STORED_DOCUMENT_TYPES } = require('../storage/assetPolicyCatalog');

const PORTAL_ASSET_DOCUMENT_TYPES = [
  STORED_DOCUMENT_TYPES.PORTAL_IMAGE,
  STORED_DOCUMENT_TYPES.PORTAL_DOCUMENT,
  STORED_DOCUMENT_TYPES.PORTAL_TEMPLATE,
];

const createPortalValidationError = (message, statusCode = 400, code = 'PORTAL_VALIDATION_ERROR') => {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
};

const RESOURCE_TYPES = new Set(['CONFIGURATION', 'LINK', 'TEMPLATE', 'ANNOUNCEMENT']);
const RESOURCE_MODEL_BY_TYPE = {
  CONFIGURATION: 'portalConfiguration',
  LINK: 'portalLink',
  TEMPLATE: 'portalTemplate',
  ANNOUNCEMENT: 'publicAnnouncement',
};

const assertResourceType = (resourceType) => {
  if (!RESOURCE_TYPES.has(resourceType)) {
    throw createPortalValidationError('Unsupported portal resource type', 400);
  }
};

const createPortalResource = async ({ resourceType, actorId }) => {
  assertResourceType(resourceType);

  if (resourceType === 'CONFIGURATION') {
    return prisma.portalConfiguration.upsert({
      where: { id: 1 },
      update: {},
      create: { id: 1 },
    });
  }

  if (resourceType === 'ANNOUNCEMENT') {
    return prisma.publicAnnouncement.create({
      data: {
        title: 'Bản nháp thông báo',
        isPublished: false,
        announcementType: 'RICH_TEXT',
        authorId: actorId || null,
      },
    });
  }

  return prisma[RESOURCE_MODEL_BY_TYPE[resourceType]].create({ data: {} });
};

const getAdminResources = async (resourceType) => {
  assertResourceType(resourceType);
  const model = prisma[RESOURCE_MODEL_BY_TYPE[resourceType]];
  const configuration = resourceType === 'CONFIGURATION'
    ? await model.findUnique({ where: { id: 1 } })
    : null;
  const resources = resourceType === 'CONFIGURATION'
    ? (configuration ? [configuration] : [])
    : await model.findMany();
  const resourceIds = resources.map((resource) => resource.id);
  if (resourceIds.length === 0) return [];

  const revisions = await prisma.portalContentRevision.findMany({
    where: { resourceType, resourceId: { in: resourceIds } },
    orderBy: { version: 'desc' },
  });
  const revisionsByResource = new Map();
  for (const revision of revisions) {
    const current = revisionsByResource.get(revision.resourceId) || [];
    current.push(revision);
    revisionsByResource.set(revision.resourceId, current);
  }
  return resources.map((resource) => ({
    ...resource,
    revisions: revisionsByResource.get(resource.id) || [],
  }));
};

const requireNonEmptyString = (value, fieldName) => {
  if (typeof value !== 'string' || !value.trim()) {
    throw createPortalValidationError(`${fieldName} is required`, 400);
  }
};

const validateAnnouncementPayload = (payload) => {
  requireNonEmptyString(payload?.title, 'Announcement title');
  const normalized = {
    ...payload,
    title: payload.title.trim(),
  };

  if (normalized.content !== undefined && normalized.content !== null) {
    if (typeof normalized.content !== 'string') {
      throw createPortalValidationError('Announcement content must be a string', 400);
    }
    normalized.content = sanitizePortalHtml(normalized.content);
  }

  if (normalized.coverImageUrl !== undefined && normalized.coverImageUrl !== null) {
    normalized.coverImageUrl = assertSafePortalUrl(
      normalized.coverImageUrl,
      'Announcement coverImageUrl',
      { allowRelative: true, allowHash: false },
    );
  }

  if (normalized.fileUrl !== undefined && normalized.fileUrl !== null) {
    normalized.fileUrl = assertSafePortalUrl(
      normalized.fileUrl,
      'Announcement fileUrl',
      { allowRelative: true, allowHash: false },
    );
  }

  if (normalized.type === 'PDF') {
    requireNonEmptyString(normalized.fileUrl, 'PDF fileUrl');
    requireNonEmptyString(normalized.fileName, 'PDF fileName');
    if (normalized.richContentHtml) {
      throw createPortalValidationError('PDF announcement cannot include rich text', 400);
    }
    return normalized;
  }

  if (normalized.type === 'RICH_TEXT') {
    requireNonEmptyString(normalized.richContentHtml, 'Rich text content');
    if (normalized.fileUrl || normalized.fileName) {
      throw createPortalValidationError('Rich text announcement cannot include a PDF attachment', 400);
    }
    normalized.richContentHtml = sanitizePortalHtml(normalized.richContentHtml);
    return normalized;
  }

  throw createPortalValidationError('Announcement type must be PDF or RICH_TEXT', 400);
};

const validateLinkPayload = (payload) => {
  const normalized = { ...payload };
  if (typeof normalized.label === 'string') {
    normalized.label = normalized.label.trim();
  }
  if (typeof normalized.title === 'string') {
    normalized.title = normalized.title.trim();
  }
  const linkUrlOptions = { allowRelative: true, allowHash: true, allowMailto: true, allowTel: true };
  if (normalized.href !== undefined && normalized.href !== null) {
    normalized.href = assertSafePortalUrl(normalized.href, 'Link href', linkUrlOptions);
  }
  if (normalized.url !== undefined && normalized.url !== null) {
    normalized.url = assertSafePortalUrl(normalized.url, 'Link url', linkUrlOptions);
  }
  return normalized;
};

const validateTemplatePayload = (payload) => {
  const normalized = { ...payload };
  if (typeof normalized.title === 'string') {
    normalized.title = normalized.title.trim();
  }
  if (typeof normalized.code === 'string') {
    normalized.code = normalized.code.trim();
  }
  if (normalized.fileUrl !== undefined && normalized.fileUrl !== null) {
    normalized.fileUrl = assertSafePortalUrl(normalized.fileUrl, 'Template fileUrl', {
      allowRelative: true,
      allowHash: false,
    });
  }
  if (normalized.url !== undefined && normalized.url !== null) {
    normalized.url = assertSafePortalUrl(normalized.url, 'Template url', {
      allowRelative: true,
      allowHash: false,
    });
  }
  return normalized;
};

const CONFIG_URL_FIELDS = [
  'logoUrl',
  'heroImageUrl',
  'primaryCtaHref',
  'secondaryCtaHref',
  'facebookUrl',
  'youtubeUrl',
  'zaloUrl',
  'mapEmbedUrl',
];
const CONFIG_HASH_ALLOWED_FIELDS = new Set(['primaryCtaHref', 'secondaryCtaHref']);
const CONFIG_TRIMMED_STRING_FIELDS = ['mapQuery', 'email', 'phone', 'address'];
const MAX_ROADMAP_STAGES = 12;

const isPlainObject = (value) => (
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
);

const normalizeOptionalStringList = (value, fieldLabel) => {
  if (value === undefined || value === null) return value;
  if (typeof value === 'string') {
    return value.trim();
  }
  if (Array.isArray(value)) {
    const cleaned = [];
    for (const item of value) {
      if (typeof item !== 'string') {
        throw createPortalValidationError(`${fieldLabel} must contain only strings`, 400);
      }
      const trimmed = item.trim();
      if (trimmed) cleaned.push(trimmed);
    }
    return cleaned;
  }
  throw createPortalValidationError(`${fieldLabel} must be a string or an array of strings`, 400);
};

const validateConfigurationPayload = (payload) => {
  const normalized = { ...payload };

  for (const field of CONFIG_URL_FIELDS) {
    if (normalized[field] === undefined || normalized[field] === null) continue;
    normalized[field] = assertSafePortalUrl(normalized[field], `Configuration ${field}`, {
      allowRelative: true,
      allowHash: CONFIG_HASH_ALLOWED_FIELDS.has(field),
    });
  }

  for (const field of CONFIG_TRIMMED_STRING_FIELDS) {
    if (normalized[field] === undefined || normalized[field] === null) continue;
    if (typeof normalized[field] === 'string') {
      normalized[field] = normalized[field].trim();
    }
  }

  if (normalized.roadmapStages !== undefined && normalized.roadmapStages !== null) {
    if (!Array.isArray(normalized.roadmapStages)) {
      throw createPortalValidationError('Configuration roadmapStages must be an array', 400);
    }
    if (normalized.roadmapStages.length > MAX_ROADMAP_STAGES) {
      throw createPortalValidationError(`Configuration roadmapStages cannot exceed ${MAX_ROADMAP_STAGES} items`, 400);
    }

    normalized.roadmapStages = normalized.roadmapStages.map((stage, index) => {
      if (!isPlainObject(stage)) {
        throw createPortalValidationError(`Configuration roadmapStages[${index}] must be an object`, 400);
      }
      requireNonEmptyString(stage.title, `roadmapStages[${index}].title`);

      const cleanedStage = {
        ...stage,
        title: stage.title.trim(),
      };

      const optionalStringFields = ['id', 'stepCode', 'shortTitle', 'timeframe', 'summary', 'formCode'];
      for (const key of optionalStringFields) {
        if (typeof cleanedStage[key] === 'string') {
          cleanedStage[key] = cleanedStage[key].trim();
        }
      }

      if (typeof cleanedStage.stepNumber === 'string') {
        cleanedStage.stepNumber = cleanedStage.stepNumber.trim();
      }

      if (cleanedStage.deliverables !== undefined && cleanedStage.deliverables !== null) {
        cleanedStage.deliverables = normalizeOptionalStringList(
          cleanedStage.deliverables,
          `roadmapStages[${index}].deliverables`,
        );
      }

      if (cleanedStage.rules !== undefined && cleanedStage.rules !== null) {
        cleanedStage.rules = normalizeOptionalStringList(
          cleanedStage.rules,
          `roadmapStages[${index}].rules`,
        );
      }

      return cleanedStage;
    });
  }

  if (normalized.sections !== undefined && normalized.sections !== null) {
    if (!isPlainObject(normalized.sections)) {
      throw createPortalValidationError('Configuration sections must be a plain object', 400);
    }
    const cleanedSections = {};
    for (const [sectionKey, sectionValue] of Object.entries(normalized.sections)) {
      if (isPlainObject(sectionValue)) {
        const cleanedSection = { ...sectionValue };
        for (const [k, v] of Object.entries(cleanedSection)) {
          if (typeof v === 'string') cleanedSection[k] = v.trim();
        }
        cleanedSections[sectionKey] = cleanedSection;
      } else {
        cleanedSections[sectionKey] = sectionValue;
      }
    }
    normalized.sections = cleanedSections;
  }

  return normalized;
};

const validatePortalPayload = (resourceType, payload) => {
  assertResourceType(resourceType);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw createPortalValidationError('Portal payload must be an object', 400);
  }

  if (resourceType === 'CONFIGURATION') {
    return validateConfigurationPayload(payload);
  }

  if (resourceType === 'LINK') {
    return validateLinkPayload(payload);
  }

  if (resourceType === 'TEMPLATE') {
    return validateTemplatePayload(payload);
  }

  if (resourceType === 'ANNOUNCEMENT') {
    return validateAnnouncementPayload(payload);
  }

  return { ...payload };
};

const createDraftRevision = async ({ resourceType, resourceId, payload, actorId }) => {
  if (!Number.isInteger(resourceId) || resourceId <= 0) {
    throw createPortalValidationError('Portal resource id must be a positive integer', 400);
  }
  const validatedPayload = validatePortalPayload(resourceType, payload);

  if (validatedPayload?.assetId !== undefined && validatedPayload?.assetId !== null && validatedPayload?.assetId !== '') {
    if (typeof validatedPayload.assetId !== 'string' || !validatedPayload.assetId.trim()) {
      throw createPortalValidationError('Portal assetId must be a non-empty string', 400);
    }
    validatedPayload.assetId = validatedPayload.assetId.trim();
    await storedAssetService.assertPortalAssetAccess({
      assetId: validatedPayload.assetId,
      actorId: actorId ?? null,
      expectedDocumentTypes: PORTAL_ASSET_DOCUMENT_TYPES,
    });
  }

  const draft = await prisma.$transaction(async (tx) => {
    const latest = await tx.portalContentRevision.aggregate({
      where: { resourceType, resourceId },
      _max: { version: true },
    });

    return tx.portalContentRevision.create({
      data: {
        resourceType,
        resourceId,
        version: (latest._max.version || 0) + 1,
        status: 'DRAFT',
        payload: validatedPayload,
        createdById: actorId || null,
        ...(validatedPayload?.assetId
          ? {
              revisionAssets: {
                create: [
                  {
                    assetId: validatedPayload.assetId,
                    slotKey: validatedPayload.slotKey || 'primary',
                  },
                ],
              },
            }
          : {}),
      },
    });
  });
  await auditLog(actorId || null, 'PORTAL_CONTENT_DRAFT_CREATED', 'PortalContentRevision', draft.id, {
    resourceType,
    resourceId,
    version: draft.version,
  }, null);
  return draft;
};

const publishRevision = async ({ resourceType, resourceId, revisionId, actorId }) => {
  assertResourceType(resourceType);
  if (!Number.isInteger(resourceId) || resourceId <= 0) {
    throw createPortalValidationError('Portal resource id must be a positive integer', 400);
  }
  if (!Number.isInteger(revisionId) || revisionId <= 0) {
    throw createPortalValidationError('Portal revision id must be a positive integer', 400);
  }

  return prisma.$transaction(async (tx) => {
    const revision = await tx.portalContentRevision.findUnique({
      where: { id: revisionId },
      include: { revisionAssets: true },
    });
    if (!revision || revision.resourceType !== resourceType || revision.resourceId !== resourceId) {
      throw createPortalValidationError('Portal revision does not belong to this resource', 404);
    }
    if (revision.status !== 'DRAFT') {
      throw createPortalValidationError('Only draft portal revisions can be published', 400);
    }

    const sanitizedPayload = isPlainObject(revision.payload)
      ? validatePortalPayload(resourceType, revision.payload)
      : revision.payload;

    // Validate and promote associated portal assets to CONG_KHAI (PUBLIC, ACTIVE)
    const assetIds = [];
    if (revision.revisionAssets && revision.revisionAssets.length > 0) {
      for (const ra of revision.revisionAssets) {
        if (ra?.assetId && !assetIds.includes(ra.assetId)) {
          assetIds.push(ra.assetId);
        }
      }
    }
    if (sanitizedPayload?.assetId && !assetIds.includes(sanitizedPayload.assetId)) {
      assetIds.push(sanitizedPayload.assetId);
    }

    for (const assetId of assetIds) {
      await storedAssetService.assertPortalAssetAccess({
        assetId,
        actorId: actorId ?? null,
        expectedDocumentTypes: PORTAL_ASSET_DOCUMENT_TYPES,
        tx,
      });
    }

    if (assetIds.length > 0) {
      await tx.storedAsset.updateMany({
        where: {
          id: { in: assetIds },
          documentType: { in: PORTAL_ASSET_DOCUMENT_TYPES },
          status: { in: ['ACTIVE', 'STAGED'] },
          bucket: { in: ['CONG_KHAI', 'TAM'] },
        },
        data: {
          bucket: 'CONG_KHAI',
          visibility: 'PUBLIC',
          status: 'ACTIVE',
        },
      });
    }

    const published = await tx.portalContentRevision.update({
      where: { id: revisionId },
      data: {
        status: 'PUBLISHED',
        publishedById: actorId || null,
        publishedAt: new Date(),
        ...(isPlainObject(sanitizedPayload) ? { payload: sanitizedPayload } : {}),
      },
    });
    await tx[RESOURCE_MODEL_BY_TYPE[resourceType]].update({
      where: { id: resourceId },
      data: { currentPublishedRevisionId: revisionId },
    });
    return published;
  });
};

const archiveResource = async ({ resourceType, resourceId }) => {
  assertResourceType(resourceType);
  if (!Number.isInteger(resourceId) || resourceId <= 0) {
    throw createPortalValidationError('Portal resource id must be a positive integer', 400);
  }

  return prisma.$transaction((tx) => tx[RESOURCE_MODEL_BY_TYPE[resourceType]].update({
    where: { id: resourceId },
    data: { currentPublishedRevisionId: null },
  }));
};

const sanitizePublicConfiguration = (config) => {
  if (!isPlainObject(config)) return config;
  const sanitized = { ...config };
  for (const field of CONFIG_URL_FIELDS) {
    if (sanitized[field]) {
      sanitized[field] = normalizeSafeHttpUrl(sanitized[field], {
        allowRelative: true,
        allowHash: CONFIG_HASH_ALLOWED_FIELDS.has(field),
      }) || '';
    }
  }
  return sanitized;
};

const sanitizePublicLink = (link) => {
  const linkUrlOptions = { allowRelative: true, allowHash: true, allowMailto: true, allowTel: true };
  return {
    ...link,
    ...(link.href !== undefined ? { href: normalizeSafeHttpUrl(link.href, linkUrlOptions) || '#' } : {}),
    ...(link.url !== undefined ? { url: normalizeSafeHttpUrl(link.url, linkUrlOptions) || '#' } : {}),
  };
};

const sanitizePublicTemplate = (tpl) => ({
  ...tpl,
  ...(tpl.fileUrl !== undefined
    ? { fileUrl: tpl.fileUrl ? (normalizeSafeHttpUrl(tpl.fileUrl, { allowRelative: true }) || null) : tpl.fileUrl }
    : {}),
  ...(tpl.url !== undefined
    ? { url: tpl.url ? (normalizeSafeHttpUrl(tpl.url, { allowRelative: true }) || null) : tpl.url }
    : {}),
});

const getPublicPortalContent = async () => {
  const [configuration, links, templates, announcements] = await Promise.all([
    prisma.portalConfiguration.findUnique({ where: { id: 1 }, select: { currentPublishedRevisionId: true } }),
    prisma.portalLink.findMany({ select: { id: true, currentPublishedRevisionId: true } }),
    prisma.portalTemplate.findMany({ select: { id: true, currentPublishedRevisionId: true } }),
    prisma.publicAnnouncement.findMany({
      where: {
        OR: [
          { isPublished: true },
          { currentPublishedRevisionId: { not: null } },
        ],
      },
      orderBy: [
        { isPinned: 'desc' },
        { createdAt: 'desc' },
      ],
      include: {
        author: {
          select: { fullName: true, email: true },
        },
      },
    }),
  ]);

  const pointers = [
    configuration?.currentPublishedRevisionId,
    ...links.map((item) => item.currentPublishedRevisionId),
    ...templates.map((item) => item.currentPublishedRevisionId),
    ...announcements.map((item) => item.currentPublishedRevisionId),
  ].filter(Boolean);
  const revisions = pointers.length
    ? await prisma.portalContentRevision.findMany({
      where: { id: { in: pointers }, status: 'PUBLISHED' },
      select: { id: true, resourceType: true, resourceId: true, payload: true },
    })
    : [];
  const payloadByRevision = new Map(revisions.map((revision) => [revision.id, revision.payload]));
  const withPayload = (resource) => ({
    ...(payloadByRevision.get(resource.currentPublishedRevisionId) || {}),
    id: resource.id,
  });

  const formattedAnnouncements = announcements
    .map((ann) => {
      const revisionPayload = ann.currentPublishedRevisionId ? payloadByRevision.get(ann.currentPublishedRevisionId) : null;
      if (revisionPayload) {
        const safeRichContentHtml = typeof revisionPayload.richContentHtml === 'string'
          ? sanitizePortalHtml(revisionPayload.richContentHtml)
          : undefined;
        const safeRevisionContent = typeof revisionPayload.content === 'string'
          ? sanitizePortalHtml(revisionPayload.content)
          : undefined;
        const safeAnnContent = typeof ann.content === 'string'
          ? sanitizePortalHtml(ann.content)
          : ann.content;
        const rawFileUrl = revisionPayload.fileUrl || ann.fileUrl;
        const safeFileUrl = rawFileUrl
          ? (normalizeSafeHttpUrl(rawFileUrl, { allowRelative: true }) || null)
          : rawFileUrl;
        const rawCoverImageUrl = revisionPayload.coverImageUrl;
        const safeCoverImageUrl = rawCoverImageUrl
          ? (normalizeSafeHttpUrl(rawCoverImageUrl, { allowRelative: true }) || null)
          : undefined;

        return {
          ...revisionPayload,
          ...(safeRichContentHtml !== undefined ? { richContentHtml: safeRichContentHtml } : {}),
          ...(rawCoverImageUrl !== undefined ? { coverImageUrl: safeCoverImageUrl } : {}),
          id: ann.id,
          title: revisionPayload.title || ann.title,
          content: safeRichContentHtml || safeRevisionContent || safeAnnContent,
          category: revisionPayload.category || ann.category || 'ANNOUNCEMENT',
          fileUrl: safeFileUrl,
          fileName: revisionPayload.fileName || ann.fileName,
          isPinned: revisionPayload.isPinned ?? ann.isPinned,
          isPublished: ann.isPublished,
          authorName: ann.author?.fullName || null,
          createdAt: ann.createdAt,
          updatedAt: ann.updatedAt,
        };
      }
      if (ann.isPublished) {
        const safeAnnContent = typeof ann.content === 'string'
          ? sanitizePortalHtml(ann.content)
          : ann.content;
        const safeFileUrl = ann.fileUrl
          ? (normalizeSafeHttpUrl(ann.fileUrl, { allowRelative: true }) || null)
          : ann.fileUrl;
        return {
          id: ann.id,
          title: ann.title,
          content: safeAnnContent,
          category: ann.category || 'ANNOUNCEMENT',
          fileUrl: safeFileUrl,
          fileName: ann.fileName,
          isPinned: ann.isPinned,
          isPublished: ann.isPublished,
          authorName: ann.author?.fullName || null,
          createdAt: ann.createdAt,
          updatedAt: ann.updatedAt,
        };
      }
      return null;
    })

    .filter(Boolean);

  return {
    configuration: sanitizePublicConfiguration(payloadByRevision.get(configuration?.currentPublishedRevisionId) || null),
    links: links.filter((item) => payloadByRevision.has(item.currentPublishedRevisionId)).map(withPayload).map(sanitizePublicLink),
    templates: templates.filter((item) => payloadByRevision.has(item.currentPublishedRevisionId)).map(withPayload).map(sanitizePublicTemplate),
    announcements: formattedAnnouncements,
  };
};

const getPublicDefenseSchedules = async () => {
  let semester = await prisma.semester.findFirst({
    where: {
      councils: {
        some: {
          councilType: 'DEFENSE_COUNCIL',
          isActive: true,
          deletedAt: null,
        },
      },
    },
    orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
    select: { id: true, code: true, name: true, defenseDate: true },
  });

  if (!semester) {
    semester = await prisma.semester.findFirst({
      orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
      select: { id: true, code: true, name: true, defenseDate: true },
    });
  }

  if (!semester) {
    return { semester: null, councils: [] };
  }

  const councils = await prisma.council.findMany({
    where: {
      semesterId: semester.id,
      councilType: 'DEFENSE_COUNCIL',
      isActive: true,
      deletedAt: null,
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    include: {
      members: {
        where: { isActive: true },
        orderBy: [{ roleInCouncil: 'asc' }, { id: 'asc' }],
        include: {
          lecturer: {
            select: { fullName: true, academicTitle: true },
          },
        },
      },
      defenseRegistrations: {
        where: { cancelledAt: null },
        orderBy: [
          { defenseSessionShift: 'asc' },
          { defenseOrderInShift: 'asc' },
          { defenseSequenceNo: 'asc' },
          { id: 'asc' },
        ],
        select: {
          id: true,
          defenseSessionShift: true,
          defenseOrderInShift: true,
          defenseSequenceNo: true,
          adjustedTitle: true,
          student: {
            select: { id: true, code: true, fullName: true },
          },
          topic: {
            select: {
              title: true,
              mentor: {
                select: { fullName: true, academicTitle: true },
              },
            },
          },
          topicAssignmentDecisionItem: {
            select: { studentClassSnapshot: true },
          },
        },
      },
    },
  });

  const studentIds = Array.from(
    new Set(
      councils.flatMap((c) =>
        c.defenseRegistrations.map((r) => r.student?.id).filter(Boolean)
      )
    )
  );

  const enrollments = studentIds.length
    ? await prisma.studentProjectEnrollment.findMany({
      where: { semesterId: semester.id, studentId: { in: studentIds } },
      select: { studentId: true, className: true },
    })
    : [];
  const classByStudentId = new Map(enrollments.map((e) => [e.studentId, e.className]));

  const formattedCouncils = councils.map((council) => ({
    id: council.id,
    name: council.name,
    location: council.location || 'Chưa cập nhật',
    defenseDate: council.defenseDate || semester.defenseDate || null,
    members: (council.members || []).map((m) => ({
      role: m.roleInCouncil,
      fullName: m.lecturer?.fullName || '',
      academicTitle: m.lecturer?.academicTitle || null,
    })),
    students: (council.defenseRegistrations || []).map((reg, idx) => ({
      id: reg.id,
      order: reg.defenseOrderInShift || reg.defenseSequenceNo || idx + 1,
      sessionShift: reg.defenseSessionShift || 'MORNING',
      studentCode: reg.student?.code || '',
      fullName: reg.student?.fullName || '',
      className:
        reg.topicAssignmentDecisionItem?.studentClassSnapshot
        || classByStudentId.get(reg.student?.id)
        || '',
      topicTitle: reg.adjustedTitle || reg.topic?.title || '',
      mentorName: reg.topic?.mentor?.fullName || '',
      mentorAcademicTitle: reg.topic?.mentor?.academicTitle || null,
    })),
  }));

  return {
    semester,
    councils: formattedCouncils,
  };
};

module.exports = {
  createPortalResource,
  getAdminResources,
  validatePortalPayload,
  createDraftRevision,
  publishRevision,
  archiveResource,
  getPublicPortalContent,
  getPublicDefenseSchedules,
};
