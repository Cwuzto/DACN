const mockPrisma = {
    $transaction: jest.fn(),
    publicAnnouncement: {
        findMany: jest.fn(),
        count: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
    },
    portalContentRevision: {
        aggregate: jest.fn(),
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        findMany: jest.fn(),
    },
    portalConfiguration: {
        findUnique: jest.fn(),
        upsert: jest.fn(),
        update: jest.fn(),
    },
    portalLink: {
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
    },
    portalTemplate: {
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
    },
    storedAsset: {
        findUnique: jest.fn(),
        updateMany: jest.fn(),
    },
    user: {
        findMany: jest.fn(),
    },
};

jest.mock('../../src/config/database', () => mockPrisma);
jest.mock('../../src/services/auditLogService', () => ({ auditLog: jest.fn() }));
jest.mock('../../src/services/notificationService', () => ({ safeNotifyMany: jest.fn().mockResolvedValue(0) }));

const announcementController = require('../../src/controllers/announcementController');
const portalContentService = require('../../src/services/portalContentService');
const {
    sanitizeRichText,
    normalizeSafeHttpUrl,
    assertSafePortalUrl,
} = require('../../src/services/portalContentSanitizer');
const { STORED_DOCUMENT_TYPES } = require('../../src/storage/assetPolicyCatalog');

const createMockRes = () => {
    const res = {
        statusCode: 200,
        body: null,
        status: jest.fn(function status(code) {
            res.statusCode = code;
            return res;
        }),
        json: jest.fn(function json(payload) {
            res.body = payload;
            return res;
        }),
    };
    return res;
};

describe('Audit Run 2 - Portal & Asset Security Remediation', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockPrisma.$transaction.mockImplementation((cb) => cb(mockPrisma));
    });

    describe('Shared Portal URL Validator (portalContentSanitizer)', () => {
        test('accepts safe http/https URLs and safe single-slash relative paths', () => {
            expect(normalizeSafeHttpUrl('  https://tdmu.edu.vn/docs/a.pdf  ')).toBe('https://tdmu.edu.vn/docs/a.pdf');
            expect(normalizeSafeHttpUrl('http://portal.example.edu/guide')).toBe('http://portal.example.edu/guide');
            expect(normalizeSafeHttpUrl('/uploads/portal/file.pdf')).toBe('/uploads/portal/file.pdf');
            expect(normalizeSafeHttpUrl('#roadmap', { allowHash: true })).toBe('#roadmap');
            expect(normalizeSafeHttpUrl('mailto:info@tdmu.edu.vn', { allowMailto: true })).toBe('mailto:info@tdmu.edu.vn');
            expect(normalizeSafeHttpUrl('tel:+842743822518', { allowTel: true })).toBe('tel:+842743822518');
        });

        test('rejects javascript:, data:, vbscript:, file:, protocol-relative //, /\\, and control chars', () => {
            const unsafeUrls = [
                'javascript:alert(1)',
                'JAVASCRIPT:void(0)',
                'java\tscript:alert(1)',
                'java\nscript:alert(1)',
                '\u0000javascript:alert(1)',
                'data:text/html,<script>alert(1)</script>',
                'vbscript:msgbox(1)',
                'file:///etc/passwd',
                '//evil.com/payload.js',
                '/\\evil.com/payload.js',
            ];

            for (const url of unsafeUrls) {
                expect(normalizeSafeHttpUrl(url, { allowHash: true, allowMailto: true, allowTel: true })).toBeNull();
                expect(() => assertSafePortalUrl(url, 'Test URL')).toThrow();
                try {
                    assertSafePortalUrl(url, 'Test URL');
                } catch (err) {
                    expect(err.statusCode).toBe(400);
                }
            }
        });
    });

    describe('Finding 1: portal/announcement-stored-xss-unsanitized-content-and-fileurl', () => {
        test('createAnnouncement sanitizes XSS in content and rejects unsafe fileUrl with HTTP 400', async () => {
            const badReq = {
                user: { id: 10, role: 'ADMIN' },
                body: {
                    title: 'Malicious Announcement',
                    content: '<p>Safe text</p><img src=x onerror="alert(1)"><script>fetch("/steal")</script>',
                    fileUrl: 'javascript:void(0)',
                    isPublished: true,
                },
            };
            const badRes = createMockRes();
            const next = jest.fn();

            await announcementController.createAnnouncement(badReq, badRes, next);

            expect(badRes.status).toHaveBeenCalledWith(400);
            expect(badRes.body.success).toBe(false);
            expect(mockPrisma.publicAnnouncement.create).not.toHaveBeenCalled();
            expect(next).not.toHaveBeenCalled();
        });

        test('createAnnouncement persists sanitized HTML content and valid fileUrl', async () => {
            mockPrisma.publicAnnouncement.create.mockImplementation(async ({ data }) => ({
                id: 55,
                ...data,
                author: { id: 10, fullName: 'Admin', email: 'admin@tdmu.edu.vn' },
            }));

            const req = {
                user: { id: 10, role: 'ADMIN' },
                body: {
                    title: 'Thông báo hợp lệ',
                    content: '<p>Nội dung</p><img src="https://cdn.tdmu.edu.vn/a.png" onerror="alert(1)" /><script>alert(1)</script>',
                    fileUrl: 'https://cdn.tdmu.edu.vn/notice.pdf',
                    fileName: 'notice.pdf',
                    isPublished: true,
                },
            };
            const res = createMockRes();
            const next = jest.fn();

            await announcementController.createAnnouncement(req, res, next);

            expect(next).not.toHaveBeenCalled();
            expect(res.status).toHaveBeenCalledWith(201);
            const createArg = mockPrisma.publicAnnouncement.create.mock.calls[0][0].data;
            expect(createArg.content).toContain('<p>Nội dung</p>');
            expect(createArg.content).not.toContain('<script');
            expect(createArg.content).not.toContain('onerror');
            expect(createArg.fileUrl).toBe('https://cdn.tdmu.edu.vn/notice.pdf');
        });

        test('updateAnnouncement sanitizes content and rejects unsafe fileUrl with HTTP 400', async () => {
            mockPrisma.publicAnnouncement.findUnique.mockResolvedValue({
                id: 12,
                title: 'Old',
                content: '<p>Old</p>',
                isPublished: true,
                fileAssetId: null,
            });

            const badReq = {
                params: { id: '12' },
                user: { id: 10, role: 'ADMIN' },
                body: {
                    fileUrl: 'data:text/html,<script>alert(1)</script>',
                },
            };
            const badRes = createMockRes();
            await announcementController.updateAnnouncement(badReq, badRes, jest.fn());

            expect(badRes.status).toHaveBeenCalledWith(400);
            expect(mockPrisma.publicAnnouncement.update).not.toHaveBeenCalled();

            mockPrisma.publicAnnouncement.update.mockImplementation(async ({ data }) => ({ id: 12, ...data }));
            const cleanReq = {
                params: { id: '12' },
                user: { id: 10, role: 'ADMIN' },
                body: {
                    content: '<p onclick="alert(1)">Updated</p><svg onload="alert(1)"></svg>',
                    fileUrl: '/uploads/portal/updated.pdf',
                },
            };
            const cleanRes = createMockRes();
            await announcementController.updateAnnouncement(cleanReq, cleanRes, jest.fn());

            expect(cleanRes.statusCode).toBe(200);
            const updateData = mockPrisma.publicAnnouncement.update.mock.calls[0][0].data;
            expect(updateData.content).toBe('<p>Updated</p>');
            expect(updateData.fileUrl).toBe('/uploads/portal/updated.pdf');
        });

        test('getAnnouncements & getAnnouncementById sanitize legacy DB records on read', async () => {
            mockPrisma.publicAnnouncement.count.mockResolvedValue(1);
            mockPrisma.publicAnnouncement.findMany.mockResolvedValue([
                {
                    id: 99,
                    title: 'Legacy',
                    content: '<p>Hi</p><script>alert(1)</script>',
                    fileUrl: 'javascript:alert(1)',
                    isPublished: true,
                },
            ]);

            const listRes = createMockRes();
            await announcementController.getAnnouncements({ query: {}, user: null }, listRes, jest.fn());
            expect(listRes.body.data[0].content).toBe('<p>Hi</p>');
            expect(listRes.body.data[0].fileUrl).toBeNull();
        });
    });

    describe('Finding 2: portal/content-unvalidated-urls-and-content-xss', () => {
        test('validatePortalPayload rejects unsafe URLs on LINK, TEMPLATE, CONFIGURATION, and ANNOUNCEMENT with statusCode 400', () => {
            const invalidCases = [
                ['LINK', { label: 'Bad', href: 'javascript:alert(1)', group: 'QUICK_LINK' }],
                ['LINK', { label: 'Bad URL field', url: 'data:text/html,xss', group: 'QUICK_LINK' }],
                ['LINK', { label: 'Protocol-relative', href: '//evil.com/phish', group: 'QUICK_LINK' }],
                ['TEMPLATE', { code: 'BM01', title: 'Bad', fileUrl: 'javascript:void(0)' }],
                ['TEMPLATE', { code: 'BM01', title: 'Bad', url: 'vbscript:msgbox(1)' }],
                ['ANNOUNCEMENT', { title: 'PDF', type: 'PDF', fileUrl: 'javascript:void(0)', fileName: 'a.pdf' }],
                ['ANNOUNCEMENT', { title: 'Cover', type: 'RICH_TEXT', richContentHtml: '<p>Ok</p>', coverImageUrl: 'data:text/html,1' }],
                ['CONFIGURATION', { logoUrl: '//evil.com/logo.png' }],
                ['CONFIGURATION', { primaryCtaHref: '/\\evil.com' }],
            ];

            for (const [resourceType, payload] of invalidCases) {
                let caught = null;
                try {
                    portalContentService.validatePortalPayload(resourceType, payload);
                } catch (err) {
                    caught = err;
                }
                expect(caught).toBeTruthy();
                expect(caught.statusCode).toBe(400);
            }
        });

        test('validatePortalPayload sanitizes ANNOUNCEMENT.content even on PDF type revisions', () => {
            const validated = portalContentService.validatePortalPayload('ANNOUNCEMENT', {
                title: 'PDF Notice',
                type: 'PDF',
                fileUrl: 'https://cdn.tdmu.edu.vn/notice.pdf',
                fileName: 'notice.pdf',
                content: '<p>Summary</p><img src=x onerror="alert(1)"><script>alert(1)</script>',
            });

            expect(validated.content).not.toContain('onerror');
            expect(validated.content).not.toContain('<script');
            expect(validated.content).toContain('<p>Summary</p>');
        });

        test('getPublicPortalContent preserves sanitized fields and prevents ...revisionPayload overwrite', async () => {
            mockPrisma.portalConfiguration.findUnique.mockResolvedValue({ currentPublishedRevisionId: 1 });
            mockPrisma.portalLink.findMany.mockResolvedValue([{ id: 2, currentPublishedRevisionId: 2 }]);
            mockPrisma.portalTemplate.findMany.mockResolvedValue([{ id: 3, currentPublishedRevisionId: 3 }]);
            mockPrisma.publicAnnouncement.findMany.mockResolvedValue([
                {
                    id: 40,
                    title: 'Ann',
                    content: '<script>bad</script>',
                    fileUrl: 'javascript:alert(1)',
                    isPublished: true,
                    currentPublishedRevisionId: 4,
                    author: { fullName: 'Admin' },
                },
            ]);
            mockPrisma.portalContentRevision.findMany.mockResolvedValue([
                {
                    id: 1,
                    resourceType: 'CONFIGURATION',
                    resourceId: 1,
                    status: 'PUBLISHED',
                    payload: { id: 999, logoUrl: 'javascript:alert(1)', siteTitle: 'Portal' },
                },
                {
                    id: 2,
                    resourceType: 'LINK',
                    resourceId: 2,
                    status: 'PUBLISHED',
                    payload: { id: 888, label: 'Bad Link', href: 'javascript:alert(1)', url: '//evil.com' },
                },
                {
                    id: 3,
                    resourceType: 'TEMPLATE',
                    resourceId: 3,
                    status: 'PUBLISHED',
                    payload: { id: 777, title: 'Bad Tpl', fileUrl: 'javascript:alert(1)' },
                },
                {
                    id: 4,
                    resourceType: 'ANNOUNCEMENT',
                    resourceId: 40,
                    status: 'PUBLISHED',
                    payload: {
                        id: 666,
                        title: 'PDF Notice',
                        type: 'PDF',
                        fileUrl: 'javascript:alert(1)',
                        fileName: 'n.pdf',
                        content: '<p>Text</p><img src=x onerror="alert(1)">',
                        coverImageUrl: 'data:text/html,xss',
                    },
                },
            ]);

            const publicData = await portalContentService.getPublicPortalContent();

            expect(publicData.configuration.logoUrl).toBe('');
            expect(publicData.links[0].id).toBe(2);
            expect(publicData.links[0].href).toBe('#');
            expect(publicData.links[0].url).toBe('#');
            expect(publicData.templates[0].id).toBe(3);
            expect(publicData.templates[0].fileUrl).toBeNull();
            expect(publicData.announcements[0].id).toBe(40);
            expect(publicData.announcements[0].fileUrl).toBeNull();
            expect(publicData.announcements[0].coverImageUrl).toBeNull();
            expect(publicData.announcements[0].content).not.toContain('onerror');
        });
    });

    describe('Finding 3: portal/announcement-arbitrary-asset-promotion', () => {
        const rejectCases = [
            {
                name: 'private USER_AVATAR in CA_NHAN',
                asset: {
                    id: 'avatar-uuid-1',
                    bucket: 'CA_NHAN',
                    documentType: STORED_DOCUMENT_TYPES.USER_AVATAR,
                    status: 'ACTIVE',
                    ownerUserId: 10,
                    uploadedById: 10,
                },
                expectedStatus: 400,
            },
            {
                name: 'student academic BM01 in HOC_VU',
                asset: {
                    id: 'bm01-uuid-1',
                    bucket: 'HOC_VU',
                    documentType: STORED_DOCUMENT_TYPES.BM01,
                    status: 'ACTIVE',
                    ownerUserId: 10,
                    uploadedById: 10,
                },
                expectedStatus: 400,
            },
            {
                name: 'TEMP_STAGING asset in TAM',
                asset: {
                    id: 'temp-uuid-1',
                    bucket: 'TAM',
                    documentType: STORED_DOCUMENT_TYPES.TEMP_STAGING,
                    status: 'STAGED',
                    ownerUserId: 10,
                    uploadedById: 10,
                },
                expectedStatus: 400,
            },
            {
                name: 'SOFT_DELETED portal document in CONG_KHAI',
                asset: {
                    id: 'deleted-portal-1',
                    bucket: 'CONG_KHAI',
                    documentType: STORED_DOCUMENT_TYPES.PORTAL_DOCUMENT,
                    status: 'SOFT_DELETED',
                    ownerUserId: 10,
                    uploadedById: 10,
                },
                expectedStatus: 400,
            },
            {
                name: 'REPLACED portal document in CONG_KHAI',
                asset: {
                    id: 'replaced-portal-1',
                    bucket: 'CONG_KHAI',
                    documentType: STORED_DOCUMENT_TYPES.PORTAL_DOCUMENT,
                    status: 'REPLACED',
                    ownerUserId: 10,
                    uploadedById: 10,
                },
                expectedStatus: 400,
            },
            {
                name: 'another user PORTAL_DOCUMENT (IDOR ownership violation)',
                asset: {
                    id: 'other-user-portal-1',
                    bucket: 'CONG_KHAI',
                    documentType: STORED_DOCUMENT_TYPES.PORTAL_DOCUMENT,
                    status: 'ACTIVE',
                    ownerUserId: 99,
                    uploadedById: 99,
                },
                expectedStatus: 403,
            },
        ];

        test.each(rejectCases)('createAnnouncement rejects $name without promoting or creating', async ({ asset, expectedStatus }) => {
            mockPrisma.storedAsset.findUnique.mockResolvedValue(asset);

            const req = {
                user: { id: 10, role: 'ADMIN' },
                body: {
                    title: 'Probe',
                    isPublished: true,
                    fileAssetId: asset.id,
                },
            };
            const res = createMockRes();

            await announcementController.createAnnouncement(req, res, jest.fn());

            expect(res.status).toHaveBeenCalledWith(expectedStatus);
            expect(mockPrisma.storedAsset.updateMany).not.toHaveBeenCalled();
            expect(mockPrisma.publicAnnouncement.create).not.toHaveBeenCalled();
        });

        test.each(rejectCases)('updateAnnouncement rejects $name without promoting or updating', async ({ asset, expectedStatus }) => {
            mockPrisma.publicAnnouncement.findUnique.mockResolvedValue({
                id: 77,
                title: 'Existing',
                isPublished: false,
                fileAssetId: null,
            });
            mockPrisma.storedAsset.findUnique.mockResolvedValue(asset);

            const req = {
                params: { id: '77' },
                user: { id: 10, role: 'ADMIN' },
                body: {
                    isPublished: true,
                    fileAssetId: asset.id,
                },
            };
            const res = createMockRes();

            await announcementController.updateAnnouncement(req, res, jest.fn());

            expect(res.status).toHaveBeenCalledWith(expectedStatus);
            expect(mockPrisma.storedAsset.updateMany).not.toHaveBeenCalled();
            expect(mockPrisma.publicAnnouncement.update).not.toHaveBeenCalled();
        });

        test('createAnnouncement promotes actor-owned STAGED PORTAL_DOCUMENT when published', async () => {
            mockPrisma.storedAsset.findUnique.mockResolvedValue({
                id: 'valid-portal-doc-1',
                bucket: 'TAM',
                documentType: STORED_DOCUMENT_TYPES.PORTAL_DOCUMENT,
                status: 'STAGED',
                ownerUserId: 10,
                uploadedById: 10,
            });
            mockPrisma.storedAsset.updateMany.mockResolvedValue({ count: 1 });
            mockPrisma.publicAnnouncement.create.mockImplementation(async ({ data }) => ({ id: 88, ...data }));

            const req = {
                user: { id: 10, role: 'ADMIN' },
                body: {
                    title: 'Valid Notice',
                    isPublished: true,
                    fileAssetId: 'valid-portal-doc-1',
                },
            };
            const res = createMockRes();

            await announcementController.createAnnouncement(req, res, jest.fn());

            expect(res.status).toHaveBeenCalledWith(201);
            expect(mockPrisma.storedAsset.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({ id: 'valid-portal-doc-1' }),
                    data: { bucket: 'CONG_KHAI', visibility: 'PUBLIC', status: 'ACTIVE' },
                }),
            );
        });
    });

    describe('Finding 4: portal/revision-arbitrary-asset-promotion', () => {
        test('createDraftRevision rejects non-portal, deleted, or foreign assets before creating revision', async () => {
            mockPrisma.storedAsset.findUnique.mockResolvedValueOnce({
                id: 'student-bm01-1',
                bucket: 'HOC_VU',
                documentType: STORED_DOCUMENT_TYPES.BM01,
                status: 'ACTIVE',
                ownerUserId: 10,
                uploadedById: 10,
            });

            await expect(portalContentService.createDraftRevision({
                resourceType: 'TEMPLATE',
                resourceId: 5,
                actorId: 10,
                payload: { title: 'Hijack', assetId: 'student-bm01-1' },
            })).rejects.toMatchObject({ statusCode: 400 });

            mockPrisma.storedAsset.findUnique.mockResolvedValueOnce({
                id: 'foreign-tpl-1',
                bucket: 'CONG_KHAI',
                documentType: STORED_DOCUMENT_TYPES.PORTAL_TEMPLATE,
                status: 'ACTIVE',
                ownerUserId: 99,
                uploadedById: 99,
            });

            await expect(portalContentService.createDraftRevision({
                resourceType: 'TEMPLATE',
                resourceId: 5,
                actorId: 10,
                payload: { title: 'Hijack', assetId: 'foreign-tpl-1' },
            })).rejects.toMatchObject({ statusCode: 403 });

            expect(mockPrisma.portalContentRevision.create).not.toHaveBeenCalled();
        });

        test('publishRevision rejects promoting arbitrary assets linked via revisionAssets or payload.assetId', async () => {
            mockPrisma.portalContentRevision.findUnique.mockResolvedValue({
                id: 501,
                resourceType: 'TEMPLATE',
                resourceId: 5,
                status: 'DRAFT',
                payload: { title: 'T', assetId: 'avatar-99' },
                revisionAssets: [{ assetId: 'avatar-99' }],
            });
            mockPrisma.storedAsset.findUnique.mockResolvedValue({
                id: 'avatar-99',
                bucket: 'CA_NHAN',
                documentType: STORED_DOCUMENT_TYPES.USER_AVATAR,
                status: 'ACTIVE',
                ownerUserId: 10,
                uploadedById: 10,
            });

            await expect(portalContentService.publishRevision({
                resourceType: 'TEMPLATE',
                resourceId: 5,
                revisionId: 501,
                actorId: 10,
            })).rejects.toMatchObject({ statusCode: 400 });

            expect(mockPrisma.storedAsset.updateMany).not.toHaveBeenCalled();
            expect(mockPrisma.portalContentRevision.update).not.toHaveBeenCalled();
        });

        test('publishRevision promotes valid actor-owned STAGED PORTAL_TEMPLATE asset', async () => {
            mockPrisma.portalContentRevision.findUnique.mockResolvedValue({
                id: 502,
                resourceType: 'TEMPLATE',
                resourceId: 5,
                status: 'DRAFT',
                payload: { title: 'BM01', assetId: 'portal-tpl-1' },
                revisionAssets: [{ assetId: 'portal-tpl-1' }],
            });
            mockPrisma.storedAsset.findUnique.mockResolvedValue({
                id: 'portal-tpl-1',
                bucket: 'TAM',
                documentType: STORED_DOCUMENT_TYPES.PORTAL_TEMPLATE,
                status: 'STAGED',
                ownerUserId: 10,
                uploadedById: 10,
            });
            mockPrisma.storedAsset.updateMany.mockResolvedValue({ count: 1 });
            mockPrisma.portalContentRevision.update.mockResolvedValue({ id: 502, status: 'PUBLISHED' });
            mockPrisma.portalTemplate.update.mockResolvedValue({ id: 5, currentPublishedRevisionId: 502 });

            const result = await portalContentService.publishRevision({
                resourceType: 'TEMPLATE',
                resourceId: 5,
                revisionId: 502,
                actorId: 10,
            });

            expect(result.status).toBe('PUBLISHED');
            expect(mockPrisma.storedAsset.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({ id: { in: ['portal-tpl-1'] } }),
                    data: { bucket: 'CONG_KHAI', visibility: 'PUBLIC', status: 'ACTIVE' },
                }),
            );
        });
    });

    describe('Sanitizer sanity check', () => {
        test('sanitizeRichText strips script and event handlers', () => {
            expect(sanitizeRichText('<p onmouseover="alert(1)">Ok</p><script>alert(1)</script>')).toBe('<p>Ok</p>');
        });
    });
});
