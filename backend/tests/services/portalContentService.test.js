jest.mock('../../src/config/database', () => ({
  $transaction: jest.fn(),
  portalContentRevision: {
    aggregate: jest.fn(),
    create: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
    findMany: jest.fn(),
  },
  publicAnnouncement: { update: jest.fn(), findMany: jest.fn(), create: jest.fn() },
  portalConfiguration: { findUnique: jest.fn(), upsert: jest.fn() },
  portalLink: { findMany: jest.fn(), create: jest.fn() },
  portalTemplate: { findMany: jest.fn(), create: jest.fn() },
}));

jest.mock('../../src/services/auditLogService', () => ({ auditLog: jest.fn() }));

const prisma = require('../../src/config/database');
const { auditLog } = require('../../src/services/auditLogService');
const {
  PERMISSIONS,
  PERMISSION_CATALOG,
  DEFAULT_GROUPS,
} = require('../../src/constants/permissions');
const { validatePortalPayload, createDraftRevision } = require('../../src/services/portalContentService');

describe('portal content permission boundary', () => {
  test('grants portal content management only to the technical administrator default group', () => {
    const permission = PERMISSION_CATALOG.find(({ code }) => code === 'PORTAL_CONTENT_MANAGE');
    const groups = Object.fromEntries(DEFAULT_GROUPS.map((group) => [group.code, new Set(group.permissions)]));

    expect(PERMISSIONS.PORTAL_CONTENT_MANAGE).toBe('PORTAL_CONTENT_MANAGE');
    expect(permission).toMatchObject({
      code: 'PORTAL_CONTENT_MANAGE',
      module: 'PORTAL',
    });
    expect(groups.QUAN_TRI_VIEN.has('PORTAL_CONTENT_MANAGE')).toBe(true);
    expect(groups.GVHD.has('PORTAL_CONTENT_MANAGE')).toBe(false);
    expect(groups.GIAM_DOC_CHUONG_TRINH.has('PORTAL_CONTENT_MANAGE')).toBe(false);
  });
});

describe('portal revision payload validation', () => {
  test('rejects an announcement that mixes a PDF attachment with rich text', () => {
    expect(() => validatePortalPayload('ANNOUNCEMENT', {
      title: 'Thông báo bảo vệ',
      type: 'PDF',
      fileUrl: 'https://storage.example.edu/notice.pdf',
      fileName: 'notice.pdf',
      richContentHtml: '<p>Nội dung không được phép đi kèm PDF</p>',
    })).toThrow('PDF announcement cannot include rich text');
  });

  test('accepts legacy CONFIGURATION payload with minimal fields and preserves unknown fields', () => {
    const legacy = {
      siteTitle: 'Cổng Đồ án Chuyên ngành',
      heroSubtitle: 'Viện Công nghệ Thông tin',
      legacyFlag: true,
    };

    const result = validatePortalPayload('CONFIGURATION', legacy);
    expect(result).toEqual(legacy);
  });

  test('accepts and normalizes extended CONFIGURATION payload with URLs, roadmapStages, and sections', () => {
    const payload = {
      siteTitle: 'Cổng thông tin ĐACN',
      logoUrl: '  https://cdn.example.edu/logo.svg  ',
      heroImageUrl: '/uploads/hero.webp',
      primaryCtaHref: '#roadmap',
      secondaryCtaHref: 'http://portal.example.edu/guide',
      roadmapStages: [
        {
          id: ' stage-1 ',
          stepNumber: 1,
          stepCode: ' BM01 ',
          title: '  Đăng ký đề tài  ',
          shortTitle: ' Đăng ký ',
          timeframe: ' Tuần 1 - 2 ',
          summary: ' Chọn đề tài và GVHD ',
          formCode: ' BM01 ',
          deliverables: ['  Phiếu đăng ký  ', '  ', 'Đề cương sơ bộ'],
          rules: '  Mỗi sinh viên 1 đề tài  ',
        },
      ],
      sections: {
        roadmap: { title: '  Lộ trình thực hiện  ', description: ' 4 giai đoạn chính ' },
        lecturers: { title: 'Đội ngũ giảng viên' },
        templates: { title: 'Biểu mẫu' },
        announcements: { title: 'Thông báo' },
        cta: { title: 'Bắt đầu ngay' },
      },
      extraSetting: 'preserved',
    };

    const result = validatePortalPayload('CONFIGURATION', payload);
    expect(result).toEqual({
      siteTitle: 'Cổng thông tin ĐACN',
      logoUrl: 'https://cdn.example.edu/logo.svg',
      heroImageUrl: '/uploads/hero.webp',
      primaryCtaHref: '#roadmap',
      secondaryCtaHref: 'http://portal.example.edu/guide',
      roadmapStages: [
        {
          id: 'stage-1',
          stepNumber: 1,
          stepCode: 'BM01',
          title: 'Đăng ký đề tài',
          shortTitle: 'Đăng ký',
          timeframe: 'Tuần 1 - 2',
          summary: 'Chọn đề tài và GVHD',
          formCode: 'BM01',
          deliverables: ['Phiếu đăng ký', 'Đề cương sơ bộ'],
          rules: 'Mỗi sinh viên 1 đề tài',
        },
      ],
      sections: {
        roadmap: { title: 'Lộ trình thực hiện', description: '4 giai đoạn chính' },
        lecturers: { title: 'Đội ngũ giảng viên' },
        templates: { title: 'Biểu mẫu' },
        announcements: { title: 'Thông báo' },
        cta: { title: 'Bắt đầu ngay' },
      },
      extraSetting: 'preserved',
    });
  });

  test('accepts and normalizes social URLs, mapEmbedUrl, mapQuery, and contact fields in CONFIGURATION payload', () => {
    const payload = {
      email: '  viencongngheso@tdmu.edu.vn  ',
      phone: '  (0274) 3822 518  ',
      address: '  Số 06 Trần Văn Ơn, Thủ Dầu Một, Bình Dương  ',
      mapQuery: '  Trường Đại học Thủ Dầu Một, Bình Dương  ',
      mapEmbedUrl: '  https://www.google.com/maps/embed?pb=tdmu  ',
      facebookUrl: '  https://www.facebook.com/dhtdm2009  ',
      youtubeUrl: '  https://www.youtube.com/@tdmu  ',
      zaloUrl: '  https://zalo.me/tdmu  ',
    };

    const result = validatePortalPayload('CONFIGURATION', payload);
    expect(result).toEqual({
      email: 'viencongngheso@tdmu.edu.vn',
      phone: '(0274) 3822 518',
      address: 'Số 06 Trần Văn Ơn, Thủ Dầu Một, Bình Dương',
      mapQuery: 'Trường Đại học Thủ Dầu Một, Bình Dương',
      mapEmbedUrl: 'https://www.google.com/maps/embed?pb=tdmu',
      facebookUrl: 'https://www.facebook.com/dhtdm2009',
      youtubeUrl: 'https://www.youtube.com/@tdmu',
      zaloUrl: 'https://zalo.me/tdmu',
    });

    expect(validatePortalPayload('CONFIGURATION', {
      mapEmbedUrl: '   ',
      facebookUrl: '',
      youtubeUrl: '',
      zaloUrl: '',
    })).toEqual({
      mapEmbedUrl: '',
      facebookUrl: '',
      youtubeUrl: '',
      zaloUrl: '',
    });
  });

  test('rejects CONFIGURATION payload when logoUrl or social/map URLs use javascript: or data: protocol', () => {
    expect(() => validatePortalPayload('CONFIGURATION', {
      logoUrl: 'javascript:alert(1)',
    })).toThrow(/logoUrl/i);

    expect(() => validatePortalPayload('CONFIGURATION', {
      heroImageUrl: 'data:text/html,<script>alert(1)</script>',
    })).toThrow(/heroImageUrl/i);

    expect(() => validatePortalPayload('CONFIGURATION', {
      primaryCtaHref: 'javascript:void(0)',
    })).toThrow(/primaryCtaHref/i);

    expect(() => validatePortalPayload('CONFIGURATION', {
      mapEmbedUrl: 'javascript:alert(1)',
    })).toThrow(/mapEmbedUrl/i);

    expect(() => validatePortalPayload('CONFIGURATION', {
      facebookUrl: 'javascript:alert(1)',
    })).toThrow(/facebookUrl/i);

    expect(() => validatePortalPayload('CONFIGURATION', {
      youtubeUrl: 'data:text/html,xss',
    })).toThrow(/youtubeUrl/i);

    expect(() => validatePortalPayload('CONFIGURATION', {
      zaloUrl: 'javascript:void(0)',
    })).toThrow(/zaloUrl/i);
  });

  test('rejects CONFIGURATION payload when roadmapStages has invalid structure or missing title', () => {
    expect(() => validatePortalPayload('CONFIGURATION', {
      roadmapStages: [{ stepCode: 'BM01' }],
    })).toThrow(/title is required/i);

    expect(() => validatePortalPayload('CONFIGURATION', {
      roadmapStages: [{ title: '   ' }],
    })).toThrow(/title is required/i);

    expect(() => validatePortalPayload('CONFIGURATION', {
      roadmapStages: 'not-an-array',
    })).toThrow(/roadmapStages must be an array/i);

    expect(() => validatePortalPayload('CONFIGURATION', {
      roadmapStages: Array.from({ length: 13 }, (_, i) => ({ title: `Stage ${i + 1}` })),
    })).toThrow(/cannot exceed 12/i);
  });

  test('rejects CONFIGURATION payload when sections is not a plain object', () => {
    expect(() => validatePortalPayload('CONFIGURATION', {
      sections: ['roadmap'],
    })).toThrow(/sections must be a plain object/i);
  });
});

describe('portal revision drafts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('creates the next immutable draft version for a resource', async () => {
    prisma.$transaction.mockImplementation((callback) => callback(prisma));
    prisma.portalContentRevision.aggregate.mockResolvedValue({ _max: { version: 2 } });
    prisma.portalContentRevision.create.mockResolvedValue({
      id: 91,
      resourceType: 'ANNOUNCEMENT',
      resourceId: 18,
      version: 3,
      status: 'DRAFT',
      payload: { title: 'Thông báo mới', type: 'RICH_TEXT', richContentHtml: '<p>Nội dung</p>' },
      createdById: 7,
    });

    const draft = await createDraftRevision({
      resourceType: 'ANNOUNCEMENT',
      resourceId: 18,
      actorId: 7,
      payload: { title: 'Thông báo mới', type: 'RICH_TEXT', richContentHtml: '<p>Nội dung</p>' },
    });

    expect(prisma.portalContentRevision.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        resourceType: 'ANNOUNCEMENT',
        resourceId: 18,
        version: 3,
        status: 'DRAFT',
        createdById: 7,
      }),
    });
    expect(draft.version).toBe(3);
    expect(draft.status).toBe('DRAFT');
    expect(auditLog).toHaveBeenCalledWith(7, 'PORTAL_CONTENT_DRAFT_CREATED', 'PortalContentRevision', 91, {
      resourceType: 'ANNOUNCEMENT',
      resourceId: 18,
      version: 3,
    }, null);
  });
});

describe('portal revision publication', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('publishes only the matching draft and switches the announcement pointer transactionally', async () => {
    const { publishRevision } = require('../../src/services/portalContentService');
    prisma.$transaction.mockImplementation((callback) => callback(prisma));
    prisma.portalContentRevision.findUnique.mockResolvedValue({
      id: 91,
      resourceType: 'ANNOUNCEMENT',
      resourceId: 18,
      status: 'DRAFT',
      payload: { title: 'Thông báo mới', type: 'RICH_TEXT', richContentHtml: '<p>Nội dung</p>' },
    });
    prisma.portalContentRevision.update.mockResolvedValue({ id: 91, status: 'PUBLISHED' });
    prisma.publicAnnouncement.update.mockResolvedValue({ id: 18, currentPublishedRevisionId: 91 });

    await publishRevision({
      resourceType: 'ANNOUNCEMENT',
      resourceId: 18,
      revisionId: 91,
      actorId: 7,
    });

    expect(prisma.portalContentRevision.update).toHaveBeenCalledWith({
      where: { id: 91 },
      data: expect.objectContaining({ status: 'PUBLISHED', publishedById: 7 }),
    });
    expect(prisma.publicAnnouncement.update).toHaveBeenCalledWith({
      where: { id: 18 },
      data: { currentPublishedRevisionId: 91 },
    });
  });
});

describe('portal resource archive', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('archives an announcement by removing its public pointer without mutating its published revision', async () => {
    const { archiveResource } = require('../../src/services/portalContentService');
    prisma.$transaction.mockImplementation((callback) => callback(prisma));
    prisma.publicAnnouncement.update.mockResolvedValue({ id: 18, currentPublishedRevisionId: null });

    await archiveResource({ resourceType: 'ANNOUNCEMENT', resourceId: 18 });

    expect(prisma.publicAnnouncement.update).toHaveBeenCalledWith({
      where: { id: 18 },
      data: { currentPublishedRevisionId: null },
    });
    expect(prisma.portalContentRevision.update).not.toHaveBeenCalled();
  });
});

describe('portal public projection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('returns only published revision payloads without revision or actor metadata', async () => {
    const { getPublicPortalContent } = require('../../src/services/portalContentService');
    prisma.portalConfiguration.findUnique.mockResolvedValue({ currentPublishedRevisionId: null });
    prisma.portalLink.findMany.mockResolvedValue([]);
    prisma.portalTemplate.findMany.mockResolvedValue([]);
    prisma.publicAnnouncement.findMany.mockResolvedValue([{ id: 18, currentPublishedRevisionId: 91 }]);
    prisma.portalContentRevision.findMany.mockResolvedValue([
      {
        id: 91,
        resourceType: 'ANNOUNCEMENT',
        resourceId: 18,
        status: 'PUBLISHED',
        payload: { title: 'Thông báo công khai', type: 'RICH_TEXT', richContentHtml: '<p>Nội dung</p>' },
        createdById: 7,
        publishedById: 7,
      },
    ]);

    await expect(getPublicPortalContent()).resolves.toEqual({
      configuration: null,
      links: [],
      templates: [],
      announcements: [{
        id: 18,
        title: 'Thông báo công khai',
        type: 'RICH_TEXT',
        richContentHtml: '<p>Nội dung</p>',
        content: '<p>Nội dung</p>',
        category: 'ANNOUNCEMENT',
        authorName: null,
        fileName: undefined,
        fileUrl: undefined,
        isPinned: undefined,
        isPublished: undefined,
        createdAt: undefined,
        updatedAt: undefined,
      }],
    });
  });
});

describe('portal admin resource identities', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('creates a typed identity before the first immutable draft', async () => {
    const { createPortalResource } = require('../../src/services/portalContentService');
    prisma.publicAnnouncement.create.mockResolvedValue({ id: 31, title: 'Bản nháp thông báo', isPublished: false });

    await expect(createPortalResource({ resourceType: 'ANNOUNCEMENT', actorId: 7 }))
      .resolves.toMatchObject({ id: 31 });

    expect(prisma.publicAnnouncement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        title: 'Bản nháp thông báo',
        isPublished: false,
        authorId: 7,
      }),
    });
  });

  test('lists admin identities with their draft and published revision metadata', async () => {
    const { getAdminResources } = require('../../src/services/portalContentService');
    prisma.publicAnnouncement.findMany.mockResolvedValue([{ id: 31, currentPublishedRevisionId: 12 }]);
    prisma.portalContentRevision.findMany.mockResolvedValue([
      { id: 12, resourceType: 'ANNOUNCEMENT', resourceId: 31, version: 1, status: 'PUBLISHED', payload: { title: 'Đã công bố' } },
      { id: 13, resourceType: 'ANNOUNCEMENT', resourceId: 31, version: 2, status: 'DRAFT', payload: { title: 'Bản nháp' } },
    ]);

    await expect(getAdminResources('ANNOUNCEMENT')).resolves.toEqual([{
      id: 31,
      currentPublishedRevisionId: 12,
      revisions: expect.arrayContaining([
        expect.objectContaining({ id: 12, status: 'PUBLISHED' }),
        expect.objectContaining({ id: 13, status: 'DRAFT' }),
      ]),
    }]);
  });
});
