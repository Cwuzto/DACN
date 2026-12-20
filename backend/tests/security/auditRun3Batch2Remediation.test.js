const express = require('express');
const request = require('supertest');

jest.mock('../../src/config/database', () => ({
  user: { findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
  storedAsset: { findUnique: jest.fn(), updateMany: jest.fn() },
  academicDelegation: { findUnique: jest.fn(), create: jest.fn() },
  topicRegistration: { findUnique: jest.fn(), findFirst: jest.fn() },
  projectArchive: { findUnique: jest.fn(), upsert: jest.fn() },
  studentProfile: { upsert: jest.fn() },
  auditLog: { create: jest.fn().mockResolvedValue({ id: 1 }) },
  $transaction: jest.fn(async (cb) => cb({
    user: require('../../src/config/database').user,
    studentProfile: require('../../src/config/database').studentProfile,
  })),
}));

jest.mock('../../src/services/storedAssetService', () => ({
  storedAssetService: {
    assertAssetAccess: jest.fn(),
  },
  StoredAssetServiceError: class extends Error {
    constructor(msg, code, statusCode) {
      super(msg);
      this.code = code;
      this.statusCode = statusCode;
    }
  },
}));

jest.mock('../../src/services/defenseDossierService', () => ({
  uploadDefenseDocumentVersion: jest.fn().mockResolvedValue({ version: { id: 1 } }),
}));

const prisma = require('../../src/config/database');
const { storedAssetService, StoredAssetServiceError } = require('../../src/services/storedAssetService');
const defenseDossierService = require('../../src/services/defenseDossierService');
const { DEFAULT_GROUPS } = require('../../src/constants/permissions');
const { normalizePermissionCode } = require('../../src/auth/permissionCatalog');
const authController = require('../../src/controllers/authController');
const delegationController = require('../../src/controllers/delegationController');
const userController = require('../../src/controllers/userController');
const uploadController = require('../../src/controllers/uploadController');
const archiveController = require('../../src/controllers/archiveController');
const { createPortalUpload } = require('../../src/middlewares/portalUpload');

describe('Audit Run-3 Batch 2 Security Remediations', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  test('1. authController.updateProfile blocks cross-user avatarAssetId and unsafe avatarUrl', async () => {
    storedAssetService.assertAssetAccess.mockRejectedValue(
      new StoredAssetServiceError('Unauthorized asset access', 'FORBIDDEN', 403)
    );
    const app = express();
    app.use(express.json());
    app.put('/api/auth/profile', (req, res, next) => {
      req.user = { id: 10, role: 'STUDENT', permissions: [] };
      return authController.updateProfile(req, res, next);
    });

    const resAsset = await request(app)
      .put('/api/auth/profile')
      .send({ avatarAssetId: 'victim-asset-uuid' });
    expect(resAsset.status).toBe(403);
    expect(prisma.user.update).not.toHaveBeenCalled();

    const resUrl = await request(app)
      .put('/api/auth/profile')
      .send({ avatarUrl: 'javascript:alert(1)' });
    expect(resUrl.status).toBe(400);
    expect(resUrl.body.error).toBe('INVALID_AVATAR_URL');
  });

  test('2. QUAN_TRI_VIEN default group does not resolve to TOPIC_REVIEW', () => {
    const qtv = DEFAULT_GROUPS.find((g) => g.code === 'QUAN_TRI_VIEN');
    const resolved = new Set(qtv.permissions.map((c) => normalizePermissionCode(c) || c));
    expect(resolved.has('TOPIC_REVIEW')).toBe(false);
    expect(resolved.has('VIEW_ALL_TOPICS')).toBe(true);
  });

  test('3. delegationController.createDelegation checks department before idempotencyKey and blocks cross-dept collision', async () => {
    const app = express();
    app.use(express.json());
    app.post('/api/delegations', (req, res, next) => {
      req.user = { id: 11, department: null, permissions: ['PERMISSION_ASSIGN_ACADEMIC'] };
      return delegationController.createDelegation(req, res, next);
    });

    // Case A: null department rejected before idempotency lookup
    const resNoDept = await request(app)
      .post('/api/delegations')
      .set('Idempotency-Key', 'k1')
      .send({});
    expect(resNoDept.status).toBe(403);
    expect(prisma.academicDelegation.findUnique).not.toHaveBeenCalled();

    // Case B: existing key from another department -> 409 conflict
    const appDeptB = express();
    appDeptB.use(express.json());
    appDeptB.post('/api/delegations', (req, res, next) => {
      req.user = { id: 22, department: 'Khoa B', permissions: ['PERMISSION_ASSIGN_ACADEMIC'] };
      return delegationController.createDelegation(req, res, next);
    });
    prisma.academicDelegation.findUnique.mockResolvedValue({
      id: 5,
      delegatorId: 11,
      department: 'Khoa A',
    });
    const resConflict = await request(appDeptB)
      .post('/api/delegations')
      .set('Idempotency-Key', 'k1')
      .send({});
    expect(resConflict.status).toBe(409);
    expect(resConflict.body.error).toBe('IDEMPOTENCY_KEY_CONFLICT');
  });

  test('4. userController.updateUser blocks Technical Admin from modifying GIAM_DOC_CHUONG_TRINH', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 99,
      role: 'LECTURER',
      permissionGroups: [{ permissionGroup: { code: 'GIAM_DOC_CHUONG_TRINH' } }],
    });

    const app = express();
    app.use(express.json());
    app.put('/api/users/:id', (req, res, next) => {
      req.user = { id: 1, role: 'ADMIN', permissions: ['USER_MANAGE'] };
      return userController.updateUser(req, res, next);
    });

    const res = await request(app).put('/api/users/99').send({ role: 'STUDENT' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN_ACADEMIC_PROTECTED');
  });

  test('5. uploadController blocks non-student lecturer without portal manage from arbitrary folder', async () => {
    const app = express();
    app.post('/api/upload', (req, res, next) => {
      req.user = { id: 5, role: 'LECTURER', permissions: ['TOPIC_CREATE'] };
      req.body = { folder: 'portal/images' };
      req.file = { buffer: Buffer.from('abc'), originalname: 'test.png', mimetype: 'image/png' };
      return uploadController.uploadFile(req, res, next);
    });

    const res = await request(app).post('/api/upload');
    expect(res.status).toBe(403);
  });

  test('6. portalUpload rejects non-.docx extension masquerading as DOCX MIME', async () => {
    const upload = createPortalUpload('document');
    const app = express();
    app.post('/api/portal/uploads/document', upload.single('file'), (req, res) => res.json({ ok: true }));
    app.use((err, _req, res, _next) => res.status(err.statusCode || 400).json({ error: err.message }));

    // Minimal PK\x03\x04 buffer with .zip extension
    const fakeZip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]);
    const res = await request(app)
      .post('/api/portal/uploads/document')
      .attach('file', fakeZip, {
        filename: 'evil.zip',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
    expect(res.status).toBe(400);
  });

  test('7. archiveController blocks COMPLETED submitArchive, unsafe URLs, and fileUrl override on assetId', async () => {
    const app = express();
    app.use(express.json());
    app.post('/api/archives/registrations/:registrationId', (req, res, next) => {
      req.user = { id: 10, role: 'STUDENT', permissions: ['SUBMIT_FINAL_ARCHIVE'] };
      return archiveController.submitArchive(req, res, next);
    });
    app.post('/api/archives/registrations/:registrationId/files', (req, res, next) => {
      req.user = { id: 10, role: 'STUDENT', permissions: ['SUBMIT_FINAL_ARCHIVE'] };
      return archiveController.uploadDocumentVersion(req, res, next);
    });

    prisma.topicRegistration.findUnique.mockResolvedValue({
      id: 77,
      studentId: 10,
      status: 'COMPLETED',
      topic: { mentorId: 2 },
    });
    const resCompleted = await request(app)
      .post('/api/archives/registrations/77')
      .send({ reportFileUrl: 'https://example.com/report.pdf' });
    expect(resCompleted.status).toBe(409);

    prisma.topicRegistration.findUnique.mockResolvedValue({
      id: 78,
      studentId: 10,
      status: 'DEFENSE_PASSED',
      topic: { mentorId: 2 },
      defenseCouncil: { defenseDate: new Date() },
    });
    prisma.projectArchive.findUnique.mockResolvedValue(null);
    const resUnsafeUrl = await request(app)
      .post('/api/archives/registrations/78')
      .send({ reportFileUrl: 'javascript:alert(1)' });
    expect(resUnsafeUrl.status).toBe(400);
    expect(resUnsafeUrl.body.code).toBe('INVALID_ARCHIVE_URL');

    prisma.auditLog.create.mockResolvedValue({ id: 1 });
    defenseDossierService.uploadDefenseDocumentVersion.mockResolvedValue({ version: { id: 1 } });
    storedAssetService.assertAssetAccess.mockResolvedValue({
      id: 'safe-asset-1',
      originalName: 'report.pdf',
      sizeBytes: 1234,
      sha256: 'abc',
    });
    const resOverride = await request(app)
      .post('/api/archives/registrations/78/files')
      .send({
        documentType: 'FINAL_REPORT_PDF',
        assetId: 'safe-asset-1',
        fileUrl: 'javascript:alert(1)',
      });
    expect(resOverride.status).toBe(200);
    expect(defenseDossierService.uploadDefenseDocumentVersion).toHaveBeenCalledWith(
      expect.objectContaining({
        fileUrl: '/api/assets/safe-asset-1/download',
        assetId: 'safe-asset-1',
      })
    );
  });
});
