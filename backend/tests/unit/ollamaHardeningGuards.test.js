const ollamaProvider = require('../../src/services/ai/ollamaProvider');
const ragService = require('../../src/services/ai/ragService');
const aiProviderService = require('../../src/services/ai/aiProviderService');

describe('Ollama Local AI Hardening & Deterministic Guards', () => {
  test('BM04 normalizer maps DB CheckpointConclusion deterministically and enforces NOT_APPROVE_FOR_DEFENSE on failed progress', () => {
    const rawLlm = {
      thesisFormatScore: 'Trình bày ổn.',
      researchContentScore: 'Đã làm phần giao diện.',
      applicabilityScore: 'Khả năng ứng dụng trung bình.',
      attitudeScore: 'Cần cải thiện chuyên cần.',
      // Model 3B hallucinated positive recommendation & wrong counts
      programOutcome: 'MEETS_PROGRAM_OUTCOMES',
      defenseRecommendation: 'APPROVE_FOR_DEFENSE',
      generalNotes: 'Cho bảo vệ.',
      evidenceSummary: {
        totalMeetings: 99,
        checkpoint1Status: 'PASS',
        checkpoint2Status: 'PASS',
      },
    };

    const payload = {
      meetings: [{ id: 1 }, { id: 2 }],
      meetingLogs: [{ id: 3 }],
      checkpoints: [
        { checkpointNo: 1, conclusion: 'ALLOWED_TO_CONTINUE' },
        { checkpointNo: 2, conclusion: 'NOT_ALLOWED_TO_CONTINUE' },
      ],
      stageEvaluations: [],
    };

    const result = ollamaProvider.normalizeBM04SuggestionResult(rawLlm, payload, { model: 'qwen2.5:3b' });

    expect(result.evidenceSummary.totalMeetings).toBe(3);
    expect(result.evidenceSummary.checkpoint1Status).toBe('PASS');
    expect(result.evidenceSummary.checkpoint2Status).toBe('FAIL');
    expect(result.programOutcome).toBe('DOES_NOT_MEET_PROGRAM_OUTCOMES');
    expect(result.defenseRecommendation).toBe('NOT_APPROVE_FOR_DEFENSE');
  });

  test('BM04 prompt includes stageEvaluations and both enum options', () => {
    const prompt = ollamaProvider.formatBM04SuggestionPrompt({
      topicTitle: 'Hệ thống chấm điểm đồ án',
      stageEvaluations: [{ stage: 'MIDTERM', decision: 'PROPOSE_STOP', comment: 'Chậm tiến độ 4 tuần' }],
    });

    expect(prompt).toContain('Chậm tiến độ 4 tuần');
    expect(prompt).toContain('DOES_NOT_MEET_PROGRAM_OUTCOMES');
    expect(prompt).toContain('NOT_APPROVE_FOR_DEFENSE');
  });

  test('Topic similarity prompt reads summary and normalizer drops hallucinated topicIds & anchors %', () => {
    const prompt = ollamaProvider.formatTopicSimilarityPrompt(
      { title: 'Chatbot quy chế', summary: 'Ứng dụng RAG và Ollama local' },
      [{ id: 10, title: 'Chatbot hỗ trợ sinh viên', mentorName: 'TS. An', semester: 'HK1 2025-2026' }],
      { preScoredMatches: [{ topicId: 10, similarityPercentage: 62 }] }
    );
    expect(prompt).toContain('Ứng dụng RAG và Ollama local');
    expect(prompt).toContain('62%');

    const result = ollamaProvider.normalizeTopicSimilarityResult(
      {
        maxSimilarityPercentage: 95,
        matchedTopics: [
          { topicId: 9999, title: 'Đề tài bịa đặt', similarityPercentage: 95 },
          { topicId: 10, title: 'Chatbot hỗ trợ sinh viên', similarityPercentage: 88, similarities: 'Cùng dùng chatbot', differences: 'Khác RAG local' },
        ],
        refinedTitleSuggestions: ['Tên gợi ý 1', 'Tên gợi ý 2'],
      },
      [{ id: 10, title: 'Chatbot hỗ trợ sinh viên', mentorName: 'TS. An', semester: 'HK1 2025-2026' }],
      { preScoredMatches: [{ topicId: 10, similarityPercentage: 62 }] }
    );

    expect(result.matchedTopics).toHaveLength(1);
    expect(result.matchedTopics[0].topicId).toBe(10);
    expect(result.matchedTopics[0].similarityPercentage).toBe(62);
    expect(result.maxSimilarityPercentage).toBe(62);
    expect(result.riskLevel).toBe('MODERATE_SIMILARITY');
  });

  test('BM01 normalizer enforces consistency between overallScore, dimensions, status, and readinessLevel', () => {
    const result = ollamaProvider.normalizeBM01Evaluation({
      overallScore: 4.5,
      status: 'GOOD',
      readinessLevel: 'READY',
      dimensions: [
        { name: 'Tính logic Tên - Mục tiêu', status: 'NEEDS_IMPROVEMENT', feedback: 'Mục tiêu mơ hồ.' },
      ],
    });

    expect(result.status).toBe('CRITICAL_GAPS');
    expect(result.readinessLevel).toBe('NOT_READY');
  });

  test('Archival cross-check normalizer overrides contradicting LLM praise when overallStatus is MISMATCH', () => {
    const result = ollamaProvider.normalizeArchivalCrossCheckResult(
      {
        extracted: { topicTitle: 'Tên sai hoàn toàn', studentCode: '000000' },
        academicAffairsGuidance: 'Hồ sơ khớp hoàn toàn, đủ điều kiện duyệt ngay!',
      },
      {
        effectiveOfficialTitle: 'Tên đề tài chính thức hợp lệ',
        studentCode: '2224802010927',
        studentName: 'Nguyễn Văn A',
        mentorName: 'TS. Trần B',
      },
      [{ documentType: 'REPORT', fileName: 'baocao.pdf', extractedText: 'Tên sai hoàn toàn 000000' }]
    );

    expect(result.overallStatus).toBe('MISMATCH');
    expect(result.academicAffairsGuidance).not.toContain('khớp hoàn toàn');
    expect(result.academicAffairsGuidance).toContain('Phát hiện sai lệch');
  });

  test('Defense questions normalizer guarantees 3 unique tiers even when LLM duplicates or drops tiers', () => {
    const result = ollamaProvider.normalizeDefenseQuestionsResult(
      {
        questions: [
          { level: 'FOUNDATION', question: 'Câu 1 nền tảng?' },
          { level: 'FOUNDATION', question: 'Câu 2 bị trùng cấp độ?' },
        ],
      },
      { topicTitle: 'Hệ thống giám sát IoT' }
    );

    expect(result.questions).toHaveLength(3);
    expect(result.questions.map((q) => q.level)).toEqual([
      'FOUNDATION',
      'TECHNICAL_CHALLENGE',
      'FUTURE_EXPANSION',
    ]);
  });

  test('RAG retrieveRelevantChunks falls back to RBAC-safe keyword retrieval when embedding fails', async () => {
    const mockChunks = [
      { id: 'stu-1', title: 'Quy định đổi tên đề tài BM02-A trong 168 giờ', text: 'Sinh viên nộp BM02-A trong 7 ngày.', roleScope: 'STUDENT', embedding: [1, 0] },
      { id: 'adm-1', title: 'Cấu hình nội bộ quản trị viên BM02-A', text: 'Chỉ admin mới xem được phần cấu hình nội bộ.', roleScope: 'ADMIN', embedding: [1, 0] },
    ];

    const res = await ragService.retrieveRelevantChunks({
      query: 'BM02-A 168h?',
      userRole: 'STUDENT',
      chunks: mockChunks,
      embedFn: async () => {
        throw new Error('Ollama embedding offline');
      },
    });

    expect(res.length).toBe(1);
    expect(res[0].id).toBe('stu-1');
    expect(res[0].retrievalMethod).toBe('keyword_fallback');
  });

  test('getSuggestedActionsForQuery returns role-safe routes matching user query', () => {
    const studentActions = aiProviderService.getSuggestedActionsForQuery(
      'Em muốn nộp đề cương BM01 và xem điểm bảo vệ',
      { role: 'STUDENT' },
      []
    );
    expect(studentActions.map((a) => a.path)).toEqual(['/student/submissions', '/student/grades']);

    const adminActions = aiProviderService.getSuggestedActionsForQuery(
      'Ban hành quyết định giao đề tài ở đâu?',
      { role: 'ADMIN', permissionGroups: ['QUAN_TRI_VIEN'] },
      []
    );
    expect(adminActions.map((a) => a.path)).toContain('/admin/project-periods');
  });
});

