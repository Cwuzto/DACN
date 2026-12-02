const prisma = require('../config/database');
const { auditLog } = require('./auditLogService');
const { sanitizePortalHtml } = require('./portalContentSanitizer');

const RESOURCE_TYPES = new Set(['CONFIGURATION', 'LINK', 'TEMPLATE', 'ANNOUNCEMENT']);
const RESOURCE_MODEL_BY_TYPE = {
  CONFIGURATION: 'portalConfiguration',
  LINK: 'portalLink',
  TEMPLATE: 'portalTemplate',
  ANNOUNCEMENT: 'publicAnnouncement',
};

const assertResourceType = (resourceType) => {
  if (!RESOURCE_TYPES.has(resourceType)) throw new Error('Unsupported portal resource type');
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
    throw new Error(`${fieldName} is required`);
  }
};

const validateAnnouncementPayload = (payload) => {
  requireNonEmptyString(payload?.title, 'Announcement title');

  if (payload.type === 'PDF') {
    requireNonEmptyString(payload.fileUrl, 'PDF fileUrl');
    requireNonEmptyString(payload.fileName, 'PDF fileName');
    if (payload.richContentHtml) throw new Error('PDF announcement cannot include rich text');
    return;
  }

  if (payload.type === 'RICH_TEXT') {
    requireNonEmptyString(payload.richContentHtml, 'Rich text content');
    if (payload.fileUrl || payload.fileName) throw new Error('Rich text announcement cannot include a PDF attachment');
    return;
  }

  throw new Error('Announcement type must be PDF or RICH_TEXT');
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
const CONFIG_TRIMMED_STRING_FIELDS = ['mapQuery', 'email', 'phone', 'address'];
const ALLOWED_URL_PREFIX_REGEX = /^(https?:\/\/|\/|#)/i;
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
        throw new Error(`${fieldLabel} must contain only strings`);
      }
      const trimmed = item.trim();
      if (trimmed) cleaned.push(trimmed);
    }
    return cleaned;
  }
  throw new Error(`${fieldLabel} must be a string or an array of strings`);
};

const validateConfigurationPayload = (payload) => {
  const normalized = { ...payload };

  for (const field of CONFIG_URL_FIELDS) {
    if (normalized[field] === undefined || normalized[field] === null) continue;
    if (typeof normalized[field] !== 'string') {
      throw new Error(`Configuration ${field} must be a string`);
    }
    const trimmed = normalized[field].trim();
    if (trimmed && !ALLOWED_URL_PREFIX_REGEX.test(trimmed)) {
      throw new Error(`Configuration ${field} must start with https://, http://, /, or #`);
    }
    normalized[field] = trimmed;
  }

  for (const field of CONFIG_TRIMMED_STRING_FIELDS) {
    if (normalized[field] === undefined || normalized[field] === null) continue;
    if (typeof normalized[field] === 'string') {
      normalized[field] = normalized[field].trim();
    }
  }

  if (normalized.roadmapStages !== undefined && normalized.roadmapStages !== null) {
    if (!Array.isArray(normalized.roadmapStages)) {
      throw new Error('Configuration roadmapStages must be an array');
    }
    if (normalized.roadmapStages.length > MAX_ROADMAP_STAGES) {
      throw new Error(`Configuration roadmapStages cannot exceed ${MAX_ROADMAP_STAGES} items`);
    }

    normalized.roadmapStages = normalized.roadmapStages.map((stage, index) => {
      if (!isPlainObject(stage)) {
        throw new Error(`Configuration roadmapStages[${index}] must be an object`);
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
      throw new Error('Configuration sections must be a plain object');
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
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Portal payload must be an object');

  if (resourceType === 'CONFIGURATION') {
    return validateConfigurationPayload(payload);
  }

  if (resourceType === 'ANNOUNCEMENT') {
    validateAnnouncementPayload(payload);
    if (payload.richContentHtml) {
      payload.richContentHtml = sanitizePortalHtml(payload.richContentHtml);
    }
  }
  return payload;
};

const createDraftRevision = async ({ resourceType, resourceId, payload, actorId }) => {
  if (!Number.isInteger(resourceId) || resourceId <= 0) throw new Error('Portal resource id must be a positive integer');
  const validatedPayload = validatePortalPayload(resourceType, payload);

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
  if (!RESOURCE_TYPES.has(resourceType)) throw new Error('Unsupported portal resource type');
  if (!Number.isInteger(resourceId) || resourceId <= 0) throw new Error('Portal resource id must be a positive integer');
  if (!Number.isInteger(revisionId) || revisionId <= 0) throw new Error('Portal revision id must be a positive integer');

  return prisma.$transaction(async (tx) => {
    const revision = await tx.portalContentRevision.findUnique({
      where: { id: revisionId },
      include: { revisionAssets: true },
    });
    if (!revision || revision.resourceType !== resourceType || revision.resourceId !== resourceId) {
      throw new Error('Portal revision does not belong to this resource');
    }
    if (revision.status !== 'DRAFT') throw new Error('Only draft portal revisions can be published');

    // Promote associated assets to CONG_KHAI (PUBLIC, ACTIVE)
    const assetIds = [];
    if (revision.revisionAssets && revision.revisionAssets.length > 0) {
      assetIds.push(...revision.revisionAssets.map((ra) => ra.assetId));
    }
    if (revision.payload?.assetId && !assetIds.includes(revision.payload.assetId)) {
      assetIds.push(revision.payload.assetId);
    }

    if (assetIds.length > 0) {
      await tx.storedAsset.updateMany({
        where: { id: { in: assetIds } },
        data: {
          bucket: 'CONG_KHAI',
          visibility: 'PUBLIC',
          status: 'ACTIVE',
        },
      });
    }

    const published = await tx.portalContentRevision.update({
      where: { id: revisionId },
      data: { status: 'PUBLISHED', publishedById: actorId || null, publishedAt: new Date() },
    });
    await tx[RESOURCE_MODEL_BY_TYPE[resourceType]].update({
      where: { id: resourceId },
      data: { currentPublishedRevisionId: revisionId },
    });
    return published;
  });
};

const archiveResource = async ({ resourceType, resourceId }) => {
  if (!RESOURCE_TYPES.has(resourceType)) throw new Error('Unsupported portal resource type');
  if (!Number.isInteger(resourceId) || resourceId <= 0) throw new Error('Portal resource id must be a positive integer');

  return prisma.$transaction((tx) => tx[RESOURCE_MODEL_BY_TYPE[resourceType]].update({
    where: { id: resourceId },
    data: { currentPublishedRevisionId: null },
  }));
};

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
  const withPayload = (resource) => ({ id: resource.id, ...(payloadByRevision.get(resource.currentPublishedRevisionId) || {}) });

  const formattedAnnouncements = announcements
    .map((ann) => {
      const revisionPayload = ann.currentPublishedRevisionId ? payloadByRevision.get(ann.currentPublishedRevisionId) : null;
      if (revisionPayload) {
        return {
          id: ann.id,
          title: revisionPayload.title || ann.title,
          content: revisionPayload.richContentHtml || revisionPayload.content || ann.content,
          category: revisionPayload.category || ann.category || 'ANNOUNCEMENT',
          fileUrl: revisionPayload.fileUrl || ann.fileUrl,
          fileName: revisionPayload.fileName || ann.fileName,
          isPinned: revisionPayload.isPinned ?? ann.isPinned,
          isPublished: ann.isPublished,
          authorName: ann.author?.fullName || null,
          createdAt: ann.createdAt,
          updatedAt: ann.updatedAt,
          ...revisionPayload,
        };
      }
      if (ann.isPublished) {
        return {
          id: ann.id,
          title: ann.title,
          content: ann.content,
          category: ann.category || 'ANNOUNCEMENT',
          fileUrl: ann.fileUrl,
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
    configuration: payloadByRevision.get(configuration?.currentPublishedRevisionId) || null,
    links: links.filter((item) => payloadByRevision.has(item.currentPublishedRevisionId)).map(withPayload),
    templates: templates.filter((item) => payloadByRevision.has(item.currentPublishedRevisionId)).map(withPayload),
    announcements: formattedAnnouncements,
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
};
