/**
 * Unit Tests for BM01 AI Copilot Backend Upgrade:
 * - normalizeBM01Input (new FE fields + legacy fields + PDF text)
 * - bm01PdfExtractor (real PDFKit buffer parsing, scanned PDF handling, SSRF guard, StoredAsset auth)
 * - ollamaProvider.analyzeBM01Outline (JSON mode, fence stripping, schema normalization)
 * - aiProviderService.analyzeBM01Outline (Ollama-first routing + local fallback)
 */

const PDFDocument = require('pdfkit');

/**
 * Helper: generate a real in-memory PDF buffer using pdfkit.
 * @param {string} content
 * @returns {Promise<Buffer>}
 */
function buildPdfBuffer(content) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const doc = new PDFDocument();
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    if (content) {
      doc.text(content);
    }
    doc.end();
  });
}

describe('BM01 AI Copilot Backend (PDF Extraction + Normalizer + Ollama)', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnv };
    delete process.env.GEMINI_API_KEY;
    process.env.SUPABASE_URL = 'https://demo-project.supabase.co';
    process.env.AI_PROVIDER = 'ollama';
    process.env.OLLAMA_CHAT_MODEL = 'qwen2.5:3b';
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('1. normalizeBM01Input', () => {
    it('maps new FE fields (technologies, deliverables, revisionSummary) and extracted PDF', () => {
      const { normalizeBM01Input } = require('../../src/services/ai/bm01Normalizer');

      const result = normalizeBM01Input(
        {
          topicTitle: 'Hệ thống quản lý đồ án tốt nghiệp',
          objectives: 'Xây dựng nền tảng số hóa quy trình quản lý đồ án tốt nghiệp 6 giai đoạn.',
          technologies: 'React, Node.js, PostgreSQL, Prisma, Ollama Qwen2.5',
          deliverables: 'Website quản lý, API backend, báo cáo khóa luận hoàn chỉnh',
          revisionSummary: 'Bổ sung sơ đồ kiến trúc hệ thống và kế hoạch kiểm thử theo góp ý.',
        },
        {
          text: 'Nội dung đầy đủ trong file PDF BM01 của sinh viên...',
          pageCount: 4,
          isScannedOrEmpty: false,
          charCount: 52,
          source: 'asset',
        }
      );

      expect(result.topicTitle).toBe('Hệ thống quản lý đồ án tốt nghiệp');
      expect(result.methodology).toBe('React, Node.js, PostgreSQL, Prisma, Ollama Qwen2.5');
      expect(result.expectedDeliverables).toBe('Website quản lý, API backend, báo cáo khóa luận hoàn chỉnh');
      expect(result.researchContext).toBe('Bổ sung sơ đồ kiến trúc hệ thống và kế hoạch kiểm thử theo góp ý.');
      expect(result.pdfText).toContain('Nội dung đầy đủ trong file PDF BM01');
      expect(result.pdfPageCount).toBe(4);
      expect(result.pdfAnalyzed).toBe(true);
      expect(result.pdfWarning).toBeNull();
    });

    it('preserves legacy fields with priority over new aliases and sets warning on scanned PDF', () => {
      const { normalizeBM01Input, SCANNED_PDF_WARNING } = require('../../src/services/ai/bm01Normalizer');

      const result = normalizeBM01Input(
        {
          topicTitle: 'Phát hiện tấn công mạng',
          researchContext: 'Bối cảnh an ninh mạng',
          revisionSummary: 'Bản v2',
          methodology: 'XGBoost + NetFlow',
          technologies: 'Python',
          expectedDeliverables: 'Mô hình AI và báo cáo',
          deliverables: 'Slide',
        },
        {
          text: '',
          pageCount: 3,
          isScannedOrEmpty: true,
          charCount: 0,
          source: 'asset',
        }
      );

      expect(result.researchContext).toBe('Bối cảnh an ninh mạng');
      expect(result.methodology).toBe('XGBoost + NetFlow');
      expect(result.expectedDeliverables).toBe('Mô hình AI và báo cáo');
      expect(result.pdfAnalyzed).toBe(false);
      expect(result.pdfWarning).toBe(SCANNED_PDF_WARNING);
    });
  });

  describe('2. bm01PdfExtractor', () => {
    it('extracts and cleans text from PDF buffer using pdf-parse v2 PDFParse API', async () => {
      const extractor = require('../../src/services/ai/bm01PdfExtractor');
      const pdfBuf = await buildPdfBuffer('stub');
      const destroyMock = jest.fn().mockResolvedValue(undefined);
      const mockPdfParseV2 = {
        PDFParse: jest.fn().mockImplementation(() => ({
          getText: jest.fn().mockResolvedValue({
            total: 2,
            text:
              'DE CUONG DO AN TOT NGHIEP BM01. Muc tieu: Xay dung he thong quan ly do an.\n\n-- 1 of 2 --\n\nCong nghe: React, Node.js, PostgreSQL. San pham du kien: Ung dung web va bao cao.\n\n-- 2 of 2 --\n\n',
          }),
          destroy: destroyMock,
        })),
      };

      const res = await extractor.extractPdfTextFromBuffer(pdfBuf, {
        pdfParseModule: mockPdfParseV2,
      });
      expect(res.isScannedOrEmpty).toBe(false);
      expect(res.pageCount).toBe(2);
      expect(res.charCount).toBeGreaterThan(50);
      expect(res.text).toContain('DE CUONG DO AN TOT NGHIEP BM01');
      expect(res.text).not.toContain('-- 1 of 2 --');
      expect(res.warning).toBeNull();
      expect(destroyMock).toHaveBeenCalledTimes(1);
    });

    it('marks empty/scanned PDF buffer as isScannedOrEmpty without throwing', async () => {
      const extractor = require('../../src/services/ai/bm01PdfExtractor');
      const emptyPdfBuf = await buildPdfBuffer('');
      const mockScannedPdfParse = {
        PDFParse: jest.fn().mockImplementation(() => ({
          getText: jest.fn().mockResolvedValue({ total: 3, text: '\n\n-- 1 of 3 --\n   \n' }),
          destroy: jest.fn().mockResolvedValue(undefined),
        })),
      };

      const res = await extractor.extractPdfTextFromBuffer(emptyPdfBuf, {
        pdfParseModule: mockScannedPdfParse,
      });
      expect(res.isScannedOrEmpty).toBe(true);
      expect(res.text).toBe('');
      expect(res.pageCount).toBe(3);
      expect(res.warning).toBeTruthy();
    });

    it('truncates long PDF text safely at maxChars', () => {
      const { cleanAndTruncatePdfText } = require('../../src/services/ai/bm01PdfExtractor');
      const longText = 'Nội dung đề cương BM01 rất chi tiết về kiến trúc hệ thống. '.repeat(250);
      const res = cleanAndTruncatePdfText(longText, 6000);
      expect(res.isScannedOrEmpty).toBe(false);
      expect(res.charCount).toBeGreaterThan(6000);
      expect(res.text.length).toBeLessThan(6200);
      expect(res.text).toContain('rút gọn');
    });

    it('enforces SSRF protection on fileUrl (allows only configured Supabase Storage URLs)', () => {
      const { isAllowedSupabaseUrl } = require('../../src/services/ai/bm01PdfExtractor');
      const supabaseUrl = 'https://demo-project.supabase.co';

      expect(
        isAllowedSupabaseUrl(
          'https://demo-project.supabase.co/storage/v1/object/sign/hoc-vu/bm01/file.pdf?token=abc',
          supabaseUrl
        )
      ).toBe(true);

      expect(isAllowedSupabaseUrl('https://evil.com/storage/v1/object/bm01.pdf', supabaseUrl)).toBe(false);
      expect(isAllowedSupabaseUrl('http://127.0.0.1:5000/storage/v1/object/bm01.pdf', supabaseUrl)).toBe(false);
      expect(isAllowedSupabaseUrl('https://demo-project.supabase.co/rest/v1/users', supabaseUrl)).toBe(false);
      expect(isAllowedSupabaseUrl('file:///etc/passwd', supabaseUrl)).toBe(false);
    });

    it('extracts PDF from StoredAsset when actor is authorized and rejects unauthorized actor with 403', async () => {
      const extractor = require('../../src/services/ai/bm01PdfExtractor');
      const pdfBuf = await buildPdfBuffer('BM01 stub');
      const mockPdfParseV1 = jest.fn().mockResolvedValue({
        numpages: 4,
        text: 'BM01 Outline Content: Objective is to develop an automated academic grading assistant using Node.js and PostgreSQL.',
      });

      const mockPrisma = {
        storedAsset: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'asset-uuid-1',
            bucket: 'HOC_VU',
            objectKey: 'hoc-vu/bm01/test.pdf',
            ownerUserId: 10,
            uploadedById: 10,
            registrationId: 101,
            status: 'ACTIVE',
          }),
        },
      };

      const mockStorageAdapter = {
        download: jest.fn().mockResolvedValue(pdfBuf),
      };

      // Authorized owner
      const okRes = await extractor.extractBM01Pdf({
        assetId: 'asset-uuid-1',
        actor: { id: 10, role: 'STUDENT' },
        registration: { id: 101, studentId: 10 },
        prisma: mockPrisma,
        storageAdapter: mockStorageAdapter,
        pdfParseModule: mockPdfParseV1,
      });

      expect(okRes.source).toBe('asset');
      expect(okRes.isScannedOrEmpty).toBe(false);
      expect(okRes.pageCount).toBe(4);
      expect(okRes.text).toContain('BM01 Outline Content');
      expect(mockStorageAdapter.download).toHaveBeenCalledWith({
        bucket: 'hoc-vu',
        objectKey: 'hoc-vu/bm01/test.pdf',
      });

      // Unauthorized other student
      await expect(
        extractor.extractBM01Pdf({
          assetId: 'asset-uuid-1',
          actor: { id: 99, role: 'STUDENT' },
          registration: { id: 101, studentId: 10 },
          prisma: mockPrisma,
          storageAdapter: mockStorageAdapter,
          pdfParseModule: mockPdfParseV1,
        })
      ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    });

    it('allows active outlineCouncil member (non-mentor) to extract PDF from StoredAsset and rejects inactive member', async () => {
      const extractor = require('../../src/services/ai/bm01PdfExtractor');
      const pdfBuf = await buildPdfBuffer('BM01 council stub');
      const mockPdfParseV1 = jest.fn().mockResolvedValue({
        numpages: 3,
        text: 'BM01 Council Review Content: Detailed architecture and database design for graduation thesis management.',
      });

      const mockPrisma = {
        storedAsset: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'asset-council-1',
            bucket: 'HOC_VU',
            objectKey: 'hoc-vu/bm01/council-test.pdf',
            ownerUserId: 10,
            uploadedById: 10,
            registrationId: 101,
            status: 'ACTIVE',
          }),
        },
        topicRegistration: {
          findUnique: jest.fn().mockResolvedValue({
            id: 101,
            studentId: 10,
            outlineCouncil: {
              id: 50,
              members: [
                { lecturerId: 305, roleInCouncil: 'CHAIRMAN', isActive: true },
                { lecturerId: 306, roleInCouncil: 'MEMBER', isActive: false },
              ],
            },
            defenseCouncil: null,
            council: null,
          }),
        },
      };

      const mockStorageAdapter = {
        download: jest.fn().mockResolvedValue(pdfBuf),
      };

      // 1. Authorized active outlineCouncil member via passed registration
      const councilRes = await extractor.extractBM01Pdf({
        assetId: 'asset-council-1',
        actor: { id: 305, role: 'LECTURER' },
        registration: {
          id: 101,
          studentId: 10,
          topic: { mentorId: 201 },
          outlineCouncil: {
            id: 50,
            members: [{ lecturerId: 305, roleInCouncil: 'CHAIRMAN', isActive: true }],
          },
        },
        prisma: mockPrisma,
        storageAdapter: mockStorageAdapter,
        pdfParseModule: mockPdfParseV1,
      });

      expect(councilRes.source).toBe('asset');
      expect(councilRes.isScannedOrEmpty).toBe(false);
      expect(councilRes.text).toContain('BM01 Council Review Content');

      // 2. Authorized active outlineCouncil member via Prisma fallback when registration lacks council members
      const fallbackRes = await extractor.extractBM01Pdf({
        assetId: 'asset-council-1',
        actor: { id: 305, role: 'LECTURER' },
        registration: { id: 101, studentId: 10, topic: { mentorId: 201 } },
        prisma: mockPrisma,
        storageAdapter: mockStorageAdapter,
        pdfParseModule: mockPdfParseV1,
      });

      expect(fallbackRes.source).toBe('asset');
      expect(mockPrisma.topicRegistration.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 101 } })
      );

      // 3. Inactive outlineCouncil member is rejected with 403
      await expect(
        extractor.extractBM01Pdf({
          assetId: 'asset-council-1',
          actor: { id: 306, role: 'LECTURER' },
          registration: {
            id: 101,
            studentId: 10,
            topic: { mentorId: 201 },
            outlineCouncil: {
              id: 50,
              members: [{ lecturerId: 306, roleInCouncil: 'MEMBER', isActive: false }],
            },
          },
          prisma: mockPrisma,
          storageAdapter: mockStorageAdapter,
          pdfParseModule: mockPdfParseV1,
        })
      ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    });
  });

  describe('3. ollamaProvider.analyzeBM01Outline', () => {
    it('calls Ollama /api/chat with format:json, parses fenced JSON, and normalizes schema', async () => {
      const ollamaProvider = require('../../src/services/ai/ollamaProvider');

      const mockOllamaJson = {
        overallScore: 8.6,
        status: 'GOOD',
        readinessLevel: 'READY',
        summary: 'Đề cương và tệp PDF BM01 trình bày rõ ràng, khả thi.',
        dimensions: [
          { name: 'Tính logic Tên - Mục tiêu', status: 'PASS', feedback: 'Mục tiêu khớp tên đề tài.' },
          { name: 'Tính khả thi Phương pháp', status: 'PASS', feedback: 'Stack công nghệ phù hợp.' },
          { name: 'Phạm vi & Dữ liệu', status: 'PASS', feedback: 'Phạm vi rõ ràng.' },
          { name: 'Sản phẩm dự kiến', status: 'PASS', feedback: 'Sản phẩm cụ thể.' },
          { name: 'Tính hoàn thiện học thuật', status: 'WARNING', feedback: 'Cần bổ sung tài liệu tham khảo.' },
        ],
        strengths: ['Cấu trúc rõ ràng', 'Công nghệ hiện đại'],
        improvements: ['Bổ sung bảng tiến độ chi tiết'],
        missingItems: [],
        actionableSuggestions: ['Bổ sung bảng tiến độ theo tuần'],
      };

      const mockFetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          model: 'qwen2.5:3b',
          message: {
            content: '```json\n' + JSON.stringify(mockOllamaJson) + '\n```',
          },
        }),
      });

      const result = await ollamaProvider.analyzeBM01Outline(
        {
          topicTitle: 'Hệ thống quản lý đồ án',
          objectives: 'Số hóa quy trình quản lý đồ án tốt nghiệp.',
          technologies: 'React, Node.js, PostgreSQL',
          deliverables: 'Website + Báo cáo',
        },
        {
          extractedPdf: {
            text: 'Nội dung chi tiết trong file PDF BM01 với mục tiêu, phạm vi, công nghệ và sản phẩm.',
            pageCount: 3,
            isScannedOrEmpty: false,
            charCount: 84,
            source: 'asset',
          },
          fetchFn: mockFetch,
        }
      );

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const [url, reqOpts] = mockFetch.mock.calls[0];
      expect(url).toContain('/api/chat');
      const body = JSON.parse(reqOpts.body);
      expect(body.model).toBe('qwen2.5:3b');
      expect(body.format).toBe('json');
      expect(body.options.temperature).toBe(0.2);

      expect(result.provider).toBe('ollama');
      expect(result.model).toBe('qwen2.5:3b');
      expect(result.overallScore).toBe(8.6);
      expect(result.status).toBe('GOOD');
      expect(result.readinessLevel).toBe('READY');
      expect(result.dimensions).toHaveLength(5);
      expect(result.pdfAnalyzed).toBe(true);
      expect(result.pdfWarning).toBeNull();
    });
  });

  describe('4. aiProviderService.analyzeBM01Outline (Ollama routing + Fallback)', () => {
    it('routes to ollamaProvider first when AI_PROVIDER=ollama', async () => {
      const aiProviderService = require('../../src/services/ai/aiProviderService');
      const ollamaProvider = require('../../src/services/ai/ollamaProvider');
      const localFallbackProvider = require('../../src/services/ai/localFallbackProvider');

      const ollamaSpy = jest.spyOn(ollamaProvider, 'analyzeBM01Outline').mockResolvedValue({
        overallScore: 8.4,
        status: 'GOOD',
        readinessLevel: 'READY',
        summary: 'Đánh giá bởi Ollama local.',
        dimensions: [],
        strengths: ['Tốt'],
        improvements: [],
        missingItems: [],
        actionableSuggestions: [],
        provider: 'ollama',
        model: 'qwen2.5:3b',
        pdfAnalyzed: true,
        pdfWarning: null,
      });
      const fallbackSpy = jest.spyOn(localFallbackProvider, 'analyzeBM01Outline');

      const result = await aiProviderService.analyzeBM01Outline(
        {
          topicTitle: 'Hệ thống quản lý đồ án',
          objectives: 'Xây dựng hệ thống quản lý đồ án toàn diện.',
          technologies: 'React, Express, Prisma',
          deliverables: 'Web app và tài liệu báo cáo',
        },
        {
          extractedPdf: {
            text: 'Chi tiết đề cương PDF BM01...',
            pageCount: 2,
            isScannedOrEmpty: false,
            charCount: 31,
            source: 'asset',
          },
        }
      );

      expect(ollamaSpy).toHaveBeenCalledTimes(1);
      expect(fallbackSpy).not.toHaveBeenCalled();
      expect(result.provider).toBe('ollama');
      expect(result.model).toBe('qwen2.5:3b');
      expect(result.pdfAnalyzed).toBe(true);

      ollamaSpy.mockRestore();
      fallbackSpy.mockRestore();
    });

    it('falls back cleanly to localFallbackProvider when Ollama fails, scoring new FE fields fairly', async () => {
      const aiProviderService = require('../../src/services/ai/aiProviderService');
      const ollamaProvider = require('../../src/services/ai/ollamaProvider');
      const localFallbackProvider = require('../../src/services/ai/localFallbackProvider');

      const ollamaSpy = jest
        .spyOn(ollamaProvider, 'analyzeBM01Outline')
        .mockRejectedValue(new Error('ECONNREFUSED localhost:11434'));
      const fallbackSpy = jest.spyOn(localFallbackProvider, 'analyzeBM01Outline');

      const result = await aiProviderService.analyzeBM01Outline(
        {
          topicTitle: 'Xây dựng hệ thống quản lý đồ án tốt nghiệp tích hợp AI',
          objectives: 'Xây dựng hệ thống số hóa quản lý đồ án, hỗ trợ sinh viên và giảng viên theo dõi tiến độ.',
          technologies: 'React, Ant Design, Node.js, Express, PostgreSQL, Prisma, Ollama',
          deliverables: 'Ứng dụng web hoàn chỉnh, tài liệu phân tích thiết kế và báo cáo đồ án tốt nghiệp',
        },
        {
          extractedPdf: {
            text: 'Mục tiêu nghiên cứu: Xây dựng hệ thống quản lý đồ án tốt nghiệp. Phạm vi và dữ liệu thực nghiệm tại Viện Công nghệ Số với 500 sinh viên. Phương pháp và công nghệ: React, Node.js, PostgreSQL. Sản phẩm dự kiến: Ứng dụng web, mã nguồn và quyển báo cáo.',
            pageCount: 4,
            isScannedOrEmpty: false,
            charCount: 256,
            source: 'asset',
          },
        }
      );

      expect(ollamaSpy).toHaveBeenCalledTimes(1);
      expect(fallbackSpy).toHaveBeenCalledTimes(1);
      expect(result.provider).toBe('local_fallback');
      expect(result.overallScore).toBeGreaterThanOrEqual(8.0);
      expect(result.status).toBe('GOOD');
      expect(result.pdfAnalyzed).toBe(true);

      ollamaSpy.mockRestore();
      fallbackSpy.mockRestore();
    });
  });

  describe('5. ollamaProvider.generateAcademicFeedback & aiProviderService.generateFeedback', () => {
    it('calls Ollama /api/chat for BM01 feedback with PDF text and strips think/markdown tags', async () => {
      const ollamaProvider = require('../../src/services/ai/ollamaProvider');

      const mockFetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          model: 'qwen2.5:3b',
          message: {
            content:
              '<think>Phân tích nhanh đề cương</think>\n### Nhận xét\n**Sinh viên Nguyễn Văn A** đã trình bày đề cương rõ ràng, bám sát mục tiêu và kiến trúc đề xuất trong PDF. Đề nghị bổ sung thêm tiêu chí đo lường thực nghiệm cụ thể.',
          },
        }),
      });

      const result = await ollamaProvider.generateAcademicFeedback(
        {
          contextType: 'BM01',
          topicTitle: 'Hệ thống quản lý đồ án tốt nghiệp',
          studentName: 'Nguyễn Văn A',
          scores: { decision: 'PASSED' },
          notes: 'Bố cục rõ ràng',
          pdfText: 'Mục tiêu: Xây dựng hệ thống quản lý đồ án tốt nghiệp 6 giai đoạn bằng React và Node.js.',
        },
        { fetchFn: mockFetch }
      );

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const [url, reqOpts] = mockFetch.mock.calls[0];
      expect(url).toContain('/api/chat');
      const body = JSON.parse(reqOpts.body);
      expect(body.model).toBe('qwen2.5:3b');
      expect(body.options.temperature).toBe(0.3);
      expect(body.messages[1].content).toContain('NỘI DUNG TRÍCH XUẤT TỪ FILE PDF ĐỀ CƯƠNG BM01');
      expect(body.messages[1].content).toContain('ĐẠT (Thông qua đề cương)');

      expect(result.provider).toBe('ollama');
      expect(result.model).toBe('qwen2.5:3b');
      expect(result.feedback).not.toContain('<think>');
      expect(result.feedback).not.toContain('*');
      expect(result.feedback).not.toContain('###');
      expect(result.feedback).toContain('Sinh viên Nguyễn Văn A');
    });

    it('routes aiProviderService.generateFeedback to Ollama first when AI_PROVIDER=ollama and sanitizes reply', async () => {
      const aiProviderService = require('../../src/services/ai/aiProviderService');
      const ollamaProvider = require('../../src/services/ai/ollamaProvider');
      const localFallbackProvider = require('../../src/services/ai/localFallbackProvider');

      const ollamaSpy = jest.spyOn(ollamaProvider, 'generateAcademicFeedback').mockResolvedValue({
        feedback: '<think>reasoning</think>**Đề cương tốt**, kết quả PASSED và khả thi.',
        provider: 'ollama',
        model: 'qwen2.5:3b',
      });
      const fallbackSpy = jest.spyOn(localFallbackProvider, 'generateAcademicFeedback');

      const result = await aiProviderService.generateFeedback({
        contextType: 'BM01',
        topicTitle: 'Hệ thống quản lý đồ án',
        studentName: 'Trần Thị B',
        scores: { decision: 'PASSED' },
        notes: '',
        pdfText: 'Nội dung PDF BM01...',
      });

      expect(ollamaSpy).toHaveBeenCalledTimes(1);
      expect(fallbackSpy).not.toHaveBeenCalled();
      expect(result.provider).toBe('ollama');
      expect(result.model).toBe('qwen2.5:3b');
      expect(result.feedback).not.toContain('<think>');
      expect(result.feedback).not.toContain('*');
      expect(result.feedback).not.toContain('PASSED');

      ollamaSpy.mockRestore();
      fallbackSpy.mockRestore();
    });

    it('falls back cleanly to localFallbackProvider when Ollama generateAcademicFeedback fails', async () => {
      const aiProviderService = require('../../src/services/ai/aiProviderService');
      const ollamaProvider = require('../../src/services/ai/ollamaProvider');
      const localFallbackProvider = require('../../src/services/ai/localFallbackProvider');

      const ollamaSpy = jest
        .spyOn(ollamaProvider, 'generateAcademicFeedback')
        .mockRejectedValue(new Error('Ollama timeout'));
      const fallbackSpy = jest.spyOn(localFallbackProvider, 'generateAcademicFeedback');

      const result = await aiProviderService.generateFeedback({
        contextType: 'BM01',
        topicTitle: 'Hệ thống phân tích dữ liệu học vụ',
        studentName: 'Lê Văn C',
        scores: { decision: 'REVISION_REQUIRED' },
        notes: 'Cần bổ sung tập dữ liệu kiểm thử',
      });

      expect(ollamaSpy).toHaveBeenCalledTimes(1);
      expect(fallbackSpy).toHaveBeenCalledTimes(1);
      expect(result.provider).toBe('local_fallback');
      expect(typeof result.feedback).toBe('string');
      expect(result.feedback.length).toBeGreaterThan(20);
      expect(result.feedback).toContain('Cần bổ sung tập dữ liệu kiểm thử');

      ollamaSpy.mockRestore();
      fallbackSpy.mockRestore();
    });
  });
});
