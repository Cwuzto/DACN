const express = require('express');
const request = require('supertest');

jest.mock('../../src/config/database', () => ({
  user: { findUnique: jest.fn() },
  topicRegistration: { findUnique: jest.fn() },
  storedAsset: { findFirst: jest.fn(), findUnique: jest.fn() },
  councilMember: { findFirst: jest.fn() },
  academicDelegation: { findFirst: jest.fn() },
  titleAdjustmentAppendixItem: { findFirst: jest.fn() },
  resultPublicationItem: { findFirst: jest.fn() },
  topic: { findMany: jest.fn() },
  submission: { findFirst: jest.fn() },
}));

const prisma = require('../../src/config/database');
const { validateAcademicScope, isDepartmentUnderInstitute } = require('../../src/services/academicScopeService');
const { computeDeterministicCrossCheckFlags } = require('../../src/services/ai/archivalCrossCheckVerifier');
const { crossCheckArchivalDossier } = require('../../src/services/ai/localFallbackProvider');
const bm01PdfExtractor = require('../../src/services/ai/bm01PdfExtractor');
const aiController = require('../../src/controllers/aiController');
const archiveController = require('../../src/controllers/archiveController');

describe('Audit Run-3 Batch 1 Security Remediations', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    process.env.SUPABASE_URL = 'https://example.supabase.co';
  });

  describe('1. academicScopeService fail-open & substring bypass', () => {
    test('isDepartmentUnderInstitute does not match sub-department Công Nghệ Thông Tin as institute', () => {
      expect(isDepartmentUnderInstitute('Công Nghệ Thông Tin', 'Hệ thống Thông tin')).toBe(false);
      expect(isDepartmentUnderInstitute('Viện Công Nghệ Số', 'Hệ thống Thông tin')).toBe(true);
    });

    test('validateAcademicScope fails closed (403) when registration department is null for non-institute actor', async () => {
      const mockTx = {
        user: {
          findUnique: jest.fn().mockResolvedValue({
            id: 20,
            role: 'LECTURER',
            department: 'Công Nghệ Thông Tin',
            permissionGroups: [
              {
                permissionGroup: {
                  code: 'GVHD',
                  permissions: [{ permission: { code: 'BM02_REVIEW' } }],
                },
              },
            ],
          }),
        },
        topicRegistration: {
          findUnique: jest.fn().mockResolvedValue({
            id: 101,
            semesterId: 1,
            topic: { mentor: { department: null }, proposedBy: { department: null } },
          }),
        },
      };

      await expect(
        validateAcademicScope(mockTx, { actorId: 20, registrationId: 101, capabilityCode: 'BM02_REVIEW' })
      ).rejects.toMatchObject({ statusCode: 403, code: 'DELEGATION_SCOPE_MISMATCH' });
    });

    test('validateAcademicScope blocks CNTT GVHD lecturer from accessing HTTT registration', async () => {
      const mockTx = {
        user: {
          findUnique: jest.fn().mockResolvedValue({
            id: 21,
            role: 'LECTURER',
            department: 'Công Nghệ Thông Tin',
            permissionGroups: [
              {
                permissionGroup: {
                  code: 'GVHD',
                  permissions: [{ permission: { code: 'BM02_REVIEW' } }],
                },
              },
            ],
          }),
        },
        topicRegistration: {
          findUnique: jest.fn().mockResolvedValue({
            id: 102,
            semesterId: 1,
            topic: { mentor: { department: 'Hệ thống Thông tin' }, proposedBy: { department: null } },
          }),
        },
        academicDelegation: { findFirst: jest.fn().mockResolvedValue(null) },
      };

      await expect(
        validateAcademicScope(mockTx, { actorId: 21, registrationId: 102, capabilityCode: 'BM02_REVIEW' })
      ).rejects.toMatchObject({ statusCode: 403, code: 'DELEGATION_SCOPE_MISMATCH' });
    });
  });

  describe('2. AI pre-cache fileUrl & assetId fallback bypass', () => {
    const buildCopilotApp = () => {
      const app = express();
      app.use(express.json());
      app.post('/api/ai/bm01-copilot', (req, res, next) => {
        req.user = { id: 10, role: 'STUDENT', permissions: ['SUBMIT_BM01'] };
        return aiController.bm01Copilot(req, res, next);
      });
      return app;
    };

    test('bm01Copilot rejects nonexistent explicit assetId paired with fileUrl with 403', async () => {
      prisma.topicRegistration.findUnique.mockResolvedValue({
        id: 1,
        studentId: 10,
        topic: { id: 2, title: 'Đề tài A', mentorId: 2 },
      });
      prisma.storedAsset.findUnique.mockResolvedValue(null);
      prisma.storedAsset.findFirst.mockResolvedValue(null);

      const res = await request(buildCopilotApp())
        .post('/api/ai/bm01-copilot')
        .send({
          registrationId: 1,
          assetId: 'nonexistent-uuid',
          fileUrl: 'https://example.supabase.co/storage/v1/object/hoc-vu/victim.pdf',
          outlineContent: { topicTitle: 'Đề tài A' },
        });

      expect(res.status).toBe(403);
    });

    test('bm01Copilot checks non-canonical /storage/v1/object/<bucket>/<key> URLs and blocks cross-user asset with 403', async () => {
      prisma.topicRegistration.findUnique
        .mockResolvedValueOnce({
          id: 1,
          studentId: 10,
          topic: { id: 2, title: 'Đề tài A', mentorId: 2 },
        })
        .mockResolvedValueOnce({
          id: 999,
          studentId: 99,
          topic: { mentorId: 88 },
        });
      prisma.storedAsset.findFirst.mockResolvedValue({ id: 'victim-asset-1' });
      prisma.storedAsset.findUnique.mockResolvedValue({
        id: 'victim-asset-1',
        bucket: 'HOC_VU',
        status: 'ACTIVE',
        ownerUserId: 99,
        uploadedById: 99,
        registrationId: 999,
      });

      const res = await request(buildCopilotApp())
        .post('/api/ai/bm01-copilot')
        .send({
          registrationId: 1,
          fileUrl: 'https://example.supabase.co/storage/v1/object/hoc-vu/victim.pdf',
          outlineContent: { topicTitle: 'Đề tài A' },
        });

      expect(res.status).toBe(403);
    });

    test('extractBM01Pdf does not fall back to downloadFromAllowedUrl when explicit assetId fails', async () => {
      prisma.storedAsset.findUnique.mockResolvedValue({
        id: 'replaced-asset',
        bucket: 'HOC_VU',
        status: 'REPLACED',
        ownerUserId: 99,
        uploadedById: 99,
      });
      const fetchSpy = jest.fn();

      await expect(
        bm01PdfExtractor.extractBM01Pdf({
          assetId: 'replaced-asset',
          fileUrl: 'https://example.supabase.co/storage/v1/object/public/cong-khai/victim.pdf',
          actor: { id: 10, role: 'STUDENT', permissions: [] },
          fetchFn: fetchSpy,
          supabaseUrl: 'https://example.supabase.co',
        })
      ).rejects.toMatchObject({ statusCode: 403 });

      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('3. Archival cross-check fail-closed when extractedText is empty', () => {
    test('localFallbackProvider returns DISCREPANCY_FOUND when no text or metadata is extracted', () => {
      const res = crossCheckArchivalDossier(
        {
          effectiveOfficialTitle: 'Xây dựng hệ thống AI',
          studentName: 'Nguyễn Văn A',
          studentCode: '2224802010001',
          mentorName: 'TS. Trần Văn B',
        },
        [{ fileName: 'scan.pdf', documentType: 'REPORT', extractedText: '' }]
      );

      expect(res.overallStatus).toBe('DISCREPANCY_FOUND');
      expect(res.discrepancies.length).toBeGreaterThan(0);
    });

    test('computeDeterministicCrossCheckFlags returns false when extractedText is empty despite LLM echo', () => {
      const flags = computeDeterministicCrossCheckFlags(
        {
          effectiveOfficialTitle: 'Xây dựng hệ thống AI',
          studentName: 'Nguyễn Văn A',
          studentCode: '2224802010001',
          mentorName: 'TS. Trần Văn B',
        },
        [{ fileName: 'scan.pdf', documentType: 'REPORT', extractedText: '' }],
        {
          topicTitle: 'Xây dựng hệ thống AI',
          studentName: 'Nguyễn Văn A',
          studentCode: '2224802010001',
          mentorName: 'TS. Trần Văn B',
        }
      );

      expect(flags.topicTitleMatch).toBe(false);
      expect(flags.studentNameMatch).toBe(false);
      expect(flags.studentCodeMatch).toBe(false);
      expect(flags.mentorNameMatch).toBe(false);
    });
  });

  describe('4. topicSimilarity input length bounds', () => {
    test('rejects title > 500 chars with HTTP 400 before DB query', async () => {
      const app = express();
      app.use(express.json());
      app.post('/api/ai/topic-similarity', (req, res, next) => {
        req.user = { id: 10, role: 'STUDENT', permissions: [] };
        return aiController.topicSimilarity(req, res, next);
      });

      const res = await request(app)
        .post('/api/ai/topic-similarity')
        .send({ title: 'A'.repeat(501), summary: 'B' });

      expect(res.status).toBe(400);
      expect(prisma.topic.findMany).not.toHaveBeenCalled();
    });
  });

  describe('5. getClearanceCertificate unpublished defenseResult masking', () => {
    test('masks finalScore, letterGrade, and verificationHash for student when result is unpublished', async () => {
      prisma.topicRegistration.findUnique.mockResolvedValue({
        id: 50,
        studentId: 10,
        semesterId: 1,
        status: 'COMPLETED',
        student: { id: 10, fullName: 'SV Test', code: 'SV01', department: 'CNTT', email: 'sv@test.edu' },
        topic: {
          title: 'Đề tài A',
          mentorId: 2,
          mentor: { id: 2, fullName: 'GV A', code: 'GV01', academicTitle: 'TS.' },
          semester: { id: 1, name: 'HK1', startDate: new Date('2026-09-01'), endDate: new Date('2026-12-31') },
          projectCatalog: { id: 1, name: 'KLTN' },
        },
        defenseResult: { finalScore: 9.2 },
        defenseCouncil: { name: 'HD01', defenseDate: new Date('2026-12-01'), members: [] },
        archive: { status: 'COMPLETED', certificateNumber: 'CERT-01', certificatePayloadHash: 'secret-hash' },
      });
      prisma.resultPublicationItem.findFirst.mockResolvedValue(null);

      const app = express();
      app.get('/api/archives/registrations/:registrationId/clearance-certificate', (req, res, next) => {
        req.user = { id: 10, role: 'STUDENT', permissions: ['VIEW_MY_ARCHIVE', 'VIEW_MY_REGISTRATION'] };
        return archiveController.getClearanceCertificate(req, res, next);
      });

      const res = await request(app).get('/api/archives/registrations/50/clearance-certificate');
      expect(res.status).toBe(200);
      expect(res.body.data.evaluation.finalScore).toBeNull();
      expect(res.body.data.evaluation.letterGrade).toBe('N/A');
      expect(res.body.data.evaluation.rankingText).toBe('Chưa công bố');
      expect(res.body.data.verificationHash).toBeNull();
    });
  });
});
