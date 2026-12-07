/**
 * AI Provider Service (Facade Router)
 * Orchestrates calls between Gemini 2.0 Flash API and Local Fallback Provider.
 * Enforces Zero Crash Guarantee: gracefully falls back to local heuristic intelligence
 * and local MiniLM embeddings when offline, unkeyed, or upon any network/timeout/quota failure.
 */

const geminiProvider = require('./geminiProvider');
const localFallbackProvider = require('./localFallbackProvider');
const localEmbeddingService = require('./localEmbeddingService');
const ollamaProvider = require('./ollamaProvider');
const { normalizeBM01Input } = require('./bm01Normalizer');
const ragService = require('./ragService');
const { buildAcademicSystemInstruction, wrapUserMessage } = require('./academicPromptBuilder');
const { sanitizeChatHistory } = require('./promptSanitizer');
const liveContextService = require('./liveContextService');
const { hasAnyCapability } = require('../../auth/capabilityResolver');
const { PERMISSIONS } = require('../../constants/permissions');

const isAcademicOversightTier = (user) => {
  if (!user) return false;
  const groups = Array.isArray(user.permissionGroups) ? user.permissionGroups : [];
  return (
    hasAnyCapability(user, [
      PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
      PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
      PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW,
      PERMISSIONS.SEMESTER_MANAGE,
    ]) ||
    groups.includes('GIAO_VU') ||
    groups.includes('VIEN_TRUONG') ||
    groups.includes('QUAN_TRI_VIEN')
  );
};

const DEFAULT_TIMEOUT_MS = parseInt(process.env.GEMINI_TIMEOUT_MS, 10) || 15000;

/**
 * Check whether Gemini API is configured with an active key.
 * @returns {boolean}
 */
function isGeminiConfigured() {
  const key = process.env.GEMINI_API_KEY;
  return Boolean(key && key.trim().length > 0);
}

/**
 * Get the current operating provider mode.
 * @returns {string}
 */
function getProviderMode() {
  return isGeminiConfigured()
    ? (process.env.GEMINI_MODEL || geminiProvider.DEFAULT_MODEL || 'gemini-3.8-flash')
    : 'local_fallback';
}

/**
 * Canonical dictionary mapping raw database status keywords to natural Vietnamese phrases
 */
const DB_STATUS_TRANSLATIONS = [
  { pattern: /\bPASSED\b/g, replacement: 'hoàn tất' },
  { pattern: /\bFAILED\b/g, replacement: 'chưa đạt' },
  { pattern: /\bIN_PROGRESS\b/g, replacement: 'đang diễn ra' },
  { pattern: /\bONGOING\b/g, replacement: 'đang diễn ra' },
  { pattern: /\bDEFENSE_READY\b/g, replacement: 'sẵn sàng bảo vệ' },
  { pattern: /\bREADY_FOR_DEFENSE\b/g, replacement: 'sẵn sàng bảo vệ' },
  { pattern: /\bDEFENSE_PASSED\b/g, replacement: 'bảo vệ đạt' },
  { pattern: /\bDEFENSE_FAILED\b/g, replacement: 'bảo vệ không đạt' },
  { pattern: /\bAWAITING_SCORES\b/g, replacement: 'chờ đủ phiếu chấm' },
  { pattern: /\bAWAITING_FINAL_APPROVAL\b/g, replacement: 'chờ phê duyệt kết quả' },
  { pattern: /\bBM01_PASSED\b/g, replacement: 'đề cương đạt' },
  { pattern: /\bBM01_SUBMITTED\b/g, replacement: 'chờ duyệt đề cương' },
  { pattern: /\bBM01_NEEDS_REVISION\b/g, replacement: 'đề cương cần chỉnh sửa' },
  { pattern: /\bBM02_SUBMITTED\b/g, replacement: 'chờ duyệt nhiệm vụ' },
  { pattern: /\bBM02_NEEDS_REVISION\b/g, replacement: 'nhiệm vụ cần chỉnh sửa' },
  { pattern: /\bBM02_RESUBMITTED\b/g, replacement: 'nhiệm vụ đã nộp lại' },
  { pattern: /\bBM03_PASSED\b/g, replacement: 'đạt đánh giá tiến độ' },
  { pattern: /\bBM04_REVIEW\b/g, replacement: 'đang thẩm định phiếu nhận xét' },
  { pattern: /\bDECISION_ISSUED\b/g, replacement: 'đã ban hành quyết định giao đề tài' },
  { pattern: /\bREGISTERED\b/g, replacement: 'đã đăng ký đề tài' },
  { pattern: /\bCOMPLETED\b/g, replacement: 'hoàn tất' },
  { pattern: /\bAPPROVED\b/g, replacement: 'đã duyệt' },
  { pattern: /\bREJECTED\b/g, replacement: 'bị từ chối' },
  { pattern: /\bPENDING\b/g, replacement: 'đang chờ duyệt' },
  { pattern: /\bSUBMITTED\b/g, replacement: 'đã nộp' },
  { pattern: /\bDROPPED\b/g, replacement: 'đã dừng đề tài' },
];

/**
 * Sanitize AI generated response text:
 * - Strips internal reasoning chains (<think>...</think>)
 * - Strips echoed user query tags (<user_query>...</user_query> or standalone tags)
 * - Translates raw database status keywords to natural Vietnamese (e.g. PASSED -> hoàn tất)
 * - Converts bullet point asterisks (* item) to hyphens (- item)
 * - Strips all markdown asterisks (*) so responses read as clean plain text
 * - Trims extraneous whitespace
 * @param {string} text
 * @returns {string}
 */
function sanitizeAiReply(text = '') {
  if (typeof text !== 'string') return '';
  let cleaned = text;

  // 1. Strip reasoning chain <think>...</think>
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, '');
  if (cleaned.includes('</think>')) {
    const parts = cleaned.split('</think>');
    cleaned = parts[parts.length - 1];
  }

  // 2. Strip echoed <user_query>...</user_query> blocks
  cleaned = cleaned.replace(/<user_query>[\s\S]*?<\/user_query>/gi, '');
  cleaned = cleaned.replace(/&lt;user_query&gt;[\s\S]*?&lt;\/user_query&gt;/gi, '');

  // 3. Strip standalone unclosed tags
  cleaned = cleaned.replace(/<\/?user_query>/gi, '');
  cleaned = cleaned.replace(/&lt;\/?user_query&gt;/gi, '');

  // 4. Translate raw database status keywords to natural Vietnamese
  DB_STATUS_TRANSLATIONS.forEach(({ pattern, replacement }) => {
    cleaned = cleaned.replace(pattern, replacement);
  });

  // 5. Convert bullet point asterisks to hyphens and strip all markdown asterisks
  cleaned = cleaned.replace(/^[ \t]*\*[ \t]+/gm, '- ');
  cleaned = cleaned.replace(/\*/g, '');

  return cleaned.trim();
}

/**
 * Helper to execute with Gemini and automatically fall back on failure.
 * @param {string} methodName
 * @param {Array<any>} args
 * @param {object} options
 * @returns {Promise<object>}
 */
async function executeWithFallback(methodName, args, options = {}) {
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;

  if (isGeminiConfigured()) {
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      let timeoutId;

      const callOptions = {
        ...options,
        timeoutMs,
        signal: controller ? controller.signal : options.signal,
      };

      if (controller) {
        timeoutId = setTimeout(() => {
          controller.abort(new Error(`AI Request timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }

      try {
        const result = await geminiProvider[methodName](...args, callOptions);
        return result;
      } finally {
        if (timeoutId) {
          clearTimeout(timeoutId);
        }
      }
    } catch (err) {
      console.warn(
        `[AIProviderService] Gemini ${methodName} failed (${err.message}). Engaging Zero-Crash Local Fallback.`
      );
    }
  }

  // Fallback to local heuristic provider
  return localFallbackProvider[methodName](...args);
}

/**
 * Analyze BM01 outline (5-dimensional logic check)
 * Routes to Ollama local first when AI_PROVIDER=ollama (or Ollama configured),
 * falling back cleanly to localFallbackProvider on failure.
 * @param {object} outlineContent
 * @param {object} options
 * @returns {Promise<object>}
 */
async function analyzeBM01Outline(outlineContent, options = {}) {
  const normalizedInput = normalizeBM01Input(outlineContent, options.extractedPdf || null);
  const configuredProvider = (process.env.AI_PROVIDER || '').trim().toLowerCase();
  const hasOllamaConfig = Boolean(process.env.OLLAMA_BASE_URL || process.env.OLLAMA_CHAT_MODEL);
  const aiProviderMode = configuredProvider || (hasOllamaConfig ? 'ollama' : 'gemini');

  const isTestEnvironment = process.env.NODE_ENV === 'test';
  const isOllamaMockedInTest = Boolean(
    ollamaProvider.analyzeBM01Outline && ollamaProvider.analyzeBM01Outline._isMockFunction
  );
  const allowOllama = !isTestEnvironment || isOllamaMockedInTest || Boolean(options.allowOllamaInTest);

  const attachPdfMeta = (res) => ({
    ...res,
    pdfAnalyzed: res.pdfAnalyzed !== undefined ? Boolean(res.pdfAnalyzed) : normalizedInput.pdfAnalyzed,
    pdfWarning: res.pdfWarning !== undefined ? res.pdfWarning : normalizedInput.pdfWarning,
  });

  // 1. Ollama-first flow (default when AI_PROVIDER=ollama or Ollama is configured)
  if ((aiProviderMode === 'ollama' || aiProviderMode === 'hybrid') && allowOllama && !options.forceGemini) {
    try {
      const ollamaResult = await ollamaProvider.analyzeBM01Outline(normalizedInput, options);
      return attachPdfMeta(ollamaResult);
    } catch (err) {
      console.warn(
        `[AIProviderService] Ollama analyzeBM01Outline failed (${err.message}). Engaging Zero-Crash Local Fallback.`
      );
      return attachPdfMeta(localFallbackProvider.analyzeBM01Outline(normalizedInput));
    }
  }

  // 2. Gemini flow (when AI_PROVIDER=gemini, forceGemini, or unmocked test env with GEMINI_API_KEY)
  if (aiProviderMode === 'gemini' || options.forceGemini || (!allowOllama && isGeminiConfigured())) {
    const result = await executeWithFallback('analyzeBM01Outline', [normalizedInput], options);
    return attachPdfMeta(result);
  }

  // 3. Local heuristic fallback
  return attachPdfMeta(localFallbackProvider.analyzeBM01Outline(normalizedInput));
}

/**
 * Calculate topic similarity using local embeddings and heuristics
 * @param {object|string} newTopic
 * @param {Array<object>} existingTopics
 * @param {object} options
 * @returns {Promise<object>}
 */
async function calculateTopicSimilarityWithEmbeddings(newTopic, existingTopics = [], options = {}) {
  const newTitle = typeof newTopic === 'string' ? newTopic : newTopic?.title || '';

  // Get base heuristic result from localFallbackProvider first
  const fallbackResult = localFallbackProvider.checkTopicSimilarity(newTopic, existingTopics);

  try {
    const scoredTopics = [];
    let maxEmbPercentage = fallbackResult.maxSimilarityPercentage || 0;

    for (const ex of existingTopics) {
      const exTitle = ex.title || '';
      if (!newTitle || !exTitle) continue;

      const vectorSim = await localEmbeddingService.computeSimilarity(newTitle, exTitle, options);
      const vectorPercentage = Math.round(vectorSim * 100);

      const existingMatch = (fallbackResult.matchedTopics || []).find((m) => m.topicId === ex.id);
      const blendedPercentage = existingMatch
        ? Math.max(existingMatch.similarityPercentage, vectorPercentage)
        : vectorPercentage;

      if (blendedPercentage > maxEmbPercentage) {
        maxEmbPercentage = blendedPercentage;
      }

      if (blendedPercentage >= 25) {
        scoredTopics.push({
          topicId: ex.id || null,
          title: exTitle,
          mentorName: ex.mentorName || 'N/A',
          semester: ex.semester || 'Lịch sử',
          similarityPercentage: blendedPercentage,
          similarities:
            existingMatch?.similarities ||
            `Tương đồng ngữ nghĩa vector (${blendedPercentage}%) với đề tài trước đây.`,
          differences:
            existingMatch?.differences || 'Đề tài mới có cách tiếp cận và công nghệ riêng biệt.',
        });
      }
    }

    if (scoredTopics.length > 0) {
      scoredTopics.sort((a, b) => b.similarityPercentage - a.similarityPercentage);
    }

    let riskLevel = 'NOVEL';
    let verdict = 'Đề tài có tính mới cao, không phát hiện sự trùng lặp đáng kể với kho đề tài lịch sử.';
    if (maxEmbPercentage >= 70) {
      riskLevel = 'HIGH_DUPLICATE_RISK';
      verdict = `Đề tài có mức độ trùng lặp cao (${maxEmbPercentage}%) với đề tài đã thực hiện. Cần điều chỉnh phạm vi hoặc cách tiếp cận để tạo tính mới.`;
    } else if (maxEmbPercentage >= 40) {
      riskLevel = 'MODERATE_SIMILARITY';
      verdict = `Đề tài có sự tương đồng đáng kể (${maxEmbPercentage}%) với đề tài trước đây. Cần làm rõ điểm cải tiến hoặc công nghệ khác biệt.`;
    }

    return {
      maxSimilarityPercentage: maxEmbPercentage,
      riskLevel,
      verdict,
      matchedTopics: scoredTopics.length > 0 ? scoredTopics : fallbackResult.matchedTopics || [],
      refinedTitleSuggestions: fallbackResult.refinedTitleSuggestions || [],
      provider: 'local_embedding',
    };
  } catch (err) {
    console.warn(
      '[AIProviderService] Local embedding topic similarity error, falling back to rule-based:',
      err.message
    );
    return fallbackResult;
  }
}

/**
 * Check semantic topic similarity against historical database.
 * Prioritizes local dense vector embeddings via localEmbeddingService or Gemini.
 * @param {object|string} newTopic
 * @param {Array<object>} existingTopics
 * @param {object} options
 * @returns {Promise<object>}
 */
async function checkTopicSimilarity(newTopic, existingTopics = [], options = {}) {
  if (isGeminiConfigured() && !options.preferLocalEmbedding) {
    try {
      const result = await executeWithFallback('checkTopicSimilarity', [newTopic, existingTopics], options);
      return result;
    } catch (err) {
      console.warn('[AIProviderService] Gemini checkTopicSimilarity failed, using local embeddings.');
    }
  }

  return calculateTopicSimilarityWithEmbeddings(newTopic, existingTopics, options);
}

/**
 * Cross-check archival dossier metadata against legal official records
 * @param {object} registrationData
 * @param {Array<object>} dossierFiles
 * @param {object} options
 * @returns {Promise<object>}
 */
async function crossCheckArchivalDossier(registrationData, dossierFiles = [], options = {}) {
  const configuredProvider = (process.env.AI_PROVIDER || '').trim().toLowerCase();
  const hasOllamaConfig = Boolean(process.env.OLLAMA_BASE_URL || process.env.OLLAMA_CHAT_MODEL);
  const aiProviderMode = configuredProvider || (hasOllamaConfig ? 'ollama' : 'gemini');

  const isTestEnvironment = process.env.NODE_ENV === 'test';
  const isOllamaMockedInTest = Boolean(
    ollamaProvider.crossCheckArchivalDossier && ollamaProvider.crossCheckArchivalDossier._isMockFunction
  );
  const allowOllama = !isTestEnvironment || isOllamaMockedInTest || Boolean(options.allowOllamaInTest);

  if ((aiProviderMode === 'ollama' || aiProviderMode === 'hybrid') && allowOllama && !options.forceGemini) {
    try {
      return await ollamaProvider.crossCheckArchivalDossier(registrationData, dossierFiles, options);
    } catch (err) {
      console.warn(
        `[AIProviderService] Ollama crossCheckArchivalDossier failed (${err.message}). Engaging fallback.`
      );
    }
  }

  return executeWithFallback('crossCheckArchivalDossier', [registrationData, dossierFiles], options);
}

/**
 * Generate academic feedback for BM01, BM03, BM04, or DEFENSE
 * Routes to Ollama local first when AI_PROVIDER=ollama (or Ollama configured),
 * falling back cleanly to localFallbackProvider on failure.
 * @param {object} payload
 * @param {object} options
 * @returns {Promise<object>}
 */
async function generateFeedback(payload = {}, options = {}) {
  const configuredProvider = (process.env.AI_PROVIDER || '').trim().toLowerCase();
  const hasOllamaConfig = Boolean(process.env.OLLAMA_BASE_URL || process.env.OLLAMA_CHAT_MODEL);
  const aiProviderMode = configuredProvider || (hasOllamaConfig ? 'ollama' : 'gemini');

  const isTestEnvironment = process.env.NODE_ENV === 'test';
  const isOllamaMockedInTest = Boolean(
    ollamaProvider.generateAcademicFeedback && ollamaProvider.generateAcademicFeedback._isMockFunction
  );
  const allowOllama = !isTestEnvironment || isOllamaMockedInTest || Boolean(options.allowOllamaInTest);

  const sanitizeResult = (res) => ({
    ...res,
    feedback: sanitizeAiReply(res?.feedback || ''),
  });

  // 1. Ollama-first flow (default when AI_PROVIDER=ollama or Ollama is configured)
  if ((aiProviderMode === 'ollama' || aiProviderMode === 'hybrid') && allowOllama && !options.forceGemini) {
    try {
      const ollamaResult = await ollamaProvider.generateAcademicFeedback(payload, options);
      return sanitizeResult(ollamaResult);
    } catch (err) {
      console.warn(
        `[AIProviderService] Ollama generateAcademicFeedback failed (${err.message}). Engaging Zero-Crash Local Fallback.`
      );
      return sanitizeResult(localFallbackProvider.generateAcademicFeedback(payload));
    }
  }

  // 2. Gemini flow (when AI_PROVIDER=gemini, forceGemini, or unmocked test env with GEMINI_API_KEY)
  if (aiProviderMode === 'gemini' || options.forceGemini || (!allowOllama && isGeminiConfigured())) {
    const result = await executeWithFallback('generateAcademicFeedback', [payload], options);
    return sanitizeResult(result);
  }

  // 3. Local heuristic fallback
  return sanitizeResult(localFallbackProvider.generateAcademicFeedback(payload));
}

/**
 * Generate 3-tiered defense questions for council examiners
 * @param {object} payload
 * @param {object} options
 * @returns {Promise<object>}
 */
async function generateDefenseQuestions(payload, options = {}) {
  return executeWithFallback('generateDefenseQuestions', [payload], options);
}

/**
 * Generate BM04 evaluation suggestions based on BM03 progress milestones
 * @param {object} payload
 * @param {object} options
 * @returns {Promise<object>}
 */
async function generateBM04Suggestion(payload, options = {}) {
  const result = await executeWithFallback('generateBM04SuggestionFromBM03', [payload], options);
  return {
    thesisFormatScore: sanitizeAiReply(result.thesisFormatScore),
    researchContentScore: sanitizeAiReply(result.researchContentScore),
    applicabilityScore: sanitizeAiReply(result.applicabilityScore),
    attitudeScore: sanitizeAiReply(result.attitudeScore),
    programOutcome: result.programOutcome || 'MEETS_PROGRAM_OUTCOMES',
    defenseRecommendation: result.defenseRecommendation || 'APPROVE_FOR_DEFENSE',
    generalNotes: sanitizeAiReply(result.generalNotes),
    evidenceSummary: result.evidenceSummary || {},
    provider: result.provider || getProviderMode(),
  };
}

/**
 * Normalize a single history message item to { role: 'user' | 'model', text: string }
 * Supports:
 * - { role: 'user' | 'model' | 'assistant', text | content | message }
 * - { sender: 'user' | 'bot' | 'model', text | content | message }
 * - raw string
 */
function normalizeHistoryItem(item) {
  if (!item) return { role: 'user', text: '' };
  if (typeof item === 'string') {
    return { role: 'user', text: item };
  }
  let role = 'user';
  if (item.role === 'model' || item.role === 'assistant' || item.role === 'bot') {
    role = 'model';
  } else if (item.sender === 'bot' || item.sender === 'model' || item.sender === 'assistant') {
    role = 'model';
  }
  const text =
    item.text !== undefined
      ? item.text
      : item.content !== undefined
      ? item.content
      : item.message !== undefined
      ? item.message
      : '';
  return { role, text: String(text || '') };
}

/**
 * Fallback quick questions according to user's knowledge tier
 */
function getSuggestedQuickQuestionsForUser(user) {
  const isSuperOrAcademic = isAcademicOversightTier(user);

  if (isSuperOrAcademic) {
    return [
      'Quy trình ban hành quyết định giao đề tài?',
      'Xử lý hồ sơ quá hạn SLA 168 giờ và gia hạn 72 giờ thế nào?',
      'Cơ chế hoạt động của 5 Sweep Jobs tự động hóa?',
      'Quy trình thẩm định phụ lục điều chỉnh tên đề tài?',
    ];
  }

  if (user?.role === 'LECTURER') {
    return [
      'Tiêu chí chấm 4 nhóm chuẩn đầu ra?',
      'Quy trình thẩm định đề xuất dừng đề tài?',
      'Cơ cấu điểm Hội đồng bảo vệ và nguyên tắc độc lập?',
      'Gợi ý bộ câu hỏi phản biện 3 cấp độ cho đồ án?',
    ];
  }

  return [
    'Hạn nộp BM01 khi nào?',
    'Điều kiện để được ra bảo vệ đồ án?',
    'Khi nào bị dừng đề tài?',
    'Quy định đổi tên đề tài?',
  ];
}

/**
 * Fallback regulations according to user's knowledge tier
 */
function getSuggestedRegulationsForUser(user) {
  const isSuperOrAcademic = isAcademicOversightTier(user);

  if (isSuperOrAcademic) {
    return [
      'Quy chuẩn ban hành Quyết định giao đề tài và Phụ lục',
      'Cơ chế 5 Sweep Jobs tự động hóa',
      'Quy chế giải quyết khiếu nại học vụ và SLA quá hạn',
    ];
  }

  if (user?.role === 'LECTURER') {
    return [
      'Quy chế chấm điểm bảo vệ 3 thành viên độc lập',
      'Thang điểm 4 nhóm chuẩn đầu ra',
      'Quy trình thẩm định đề xuất dừng đề tài',
      'Bộ câu hỏi phản biện 3 cấp độ',
    ];
  }

  return [
    'BM01: Đề cương chi tiết đồ án tốt nghiệp & quy tắc nộp lại',
    'BM03: Phiếu đánh giá tiến độ thực hiện định kỳ',
    'BM04: Điều kiện điểm tối thiểu (>= 5.0) để được bảo vệ',
    'Giai đoạn 6: Nộp hồ sơ lưu chiểu trong 14 ngày làm việc sau bảo vệ',
  ];
}

/**
 * Answer academic questions with role-based knowledge isolation using Ollama, Gemini, or Local Heuristic
 * @param {object} payload
 * @param {string} payload.message
 * @param {Array<object>} [payload.history]
 * @param {object} [payload.user]
 * @param {object} [options]
 * @returns {Promise<object>}
 */
async function answerAcademicChat({ message = '', history = [], user = null } = {}, options = {}) {
  const cleanMessage = String(message || '').trim();
  const safeRole = user?.role || 'STUDENT';
  const defaultGeminiModel = process.env.GEMINI_MODEL || geminiProvider.DEFAULT_MODEL || 'gemini-3.8-flash';
  const defaultOllamaModel = process.env.OLLAMA_CHAT_MODEL || 'qwen3:4b';
  const aiProviderMode = (process.env.AI_PROVIDER || 'hybrid').toLowerCase();

  let liveContextText = '';
  try {
    const liveContext = await liveContextService.getLiveContext(user);
    liveContextText = liveContext?.formattedText || '';
  } catch (err) {
    console.warn(
      `[AIProviderService] Failed to load live database context (${err.message}). Proceeding with standard static regulations.`
    );
    liveContextText = '';
  }

  const formattedHistory = sanitizeChatHistory(history, {
    maxTurns: 10,
    maxCharsPerTurn: 1000,
  });

  const effectiveRagRole = isAcademicOversightTier(user)
    ? 'ADMIN'
    : String(safeRole).toUpperCase() === 'LECTURER'
    ? 'LECTURER'
    : 'STUDENT';

  const wrappedUserMessage = wrapUserMessage(cleanMessage);

  const messages = [
    ...formattedHistory,
    { role: 'user', text: wrappedUserMessage },
  ];

  // Helper to build system instruction with live database context and RAG context
  const buildSystemInstructionWithRag = (ragContextText = '', promptOptions = {}) => {
    let combinedContext = liveContextText;
    if (ragContextText) {
      combinedContext = liveContextText
        ? `${liveContextText}\n\n${ragContextText}`
        : ragContextText;
    }
    const { systemInstruction } = buildAcademicSystemInstruction(
      { user, liveContextText: combinedContext, ...promptOptions },
      promptOptions
    );
    return systemInstruction;
  };

  // Determine whether to invoke local Ollama engine first
  let shouldTryOllama = false;

  const isTestEnvironment = process.env.NODE_ENV === 'test';
  const isOllamaMockedInTest = Boolean(
    ollamaProvider.chatWithOllama && ollamaProvider.chatWithOllama._isMockFunction
  );

  // In test environment:
  // - If Ollama is mocked (e.g. ollamaRagWorkflow.test.js), allow Ollama testing.
  // - If Ollama is not mocked (e.g. general regression & legacy AI unit tests),
  //   do NOT invoke live unmocked Ollama daemon to avoid long timeouts and test flakiness.
  const allowOllama = !isTestEnvironment || isOllamaMockedInTest;

  if (allowOllama && !options.forceGemini) {
    if (aiProviderMode === 'ollama') {
      shouldTryOllama = true;
    } else if (aiProviderMode === 'hybrid') {
      try {
        shouldTryOllama = await ollamaProvider.isOllamaAvailable({ timeoutMs: 1000 });
      } catch (_e) {
        shouldTryOllama = false;
      }
    }
  }

  // 1. Ollama RAG Flow
  if (shouldTryOllama) {
    try {
      let ragChunks = [];
      try {
        ragChunks = await ragService.retrieveRelevantChunks({
          query: cleanMessage,
          userRole: effectiveRagRole,
          topK: 3,
        });
      } catch (ragErr) {
        console.warn(`[AIProviderService] RAG retrieval error (${ragErr.message}). Continuing without RAG chunks.`);
        ragChunks = [];
      }

      const ragContextText = ragService.formatRagContext(ragChunks);
      const systemInstruction = buildSystemInstructionWithRag(ragContextText, { omitStaticKnowledge: true });

      const timeoutMs =
        options.timeoutMs || parseInt(process.env.OLLAMA_TIMEOUT_MS, 10) || 30000;

      const result = await ollamaProvider.chatWithOllama({
        messages,
        systemInstruction,
        model: defaultOllamaModel,
        timeoutMs,
        ...options,
      });

      const relatedRegulations =
        Array.isArray(ragChunks) && ragChunks.length > 0
          ? ragChunks.map((c) => c.title)
          : getSuggestedRegulationsForUser(user);

      return {
        reply: sanitizeAiReply(result.reply || ''),
        role: safeRole,
        provider: 'ollama',
        model: result.model || defaultOllamaModel,
        relatedRegulations,
        suggestedQuickQuestions: getSuggestedQuickQuestionsForUser(user),
      };
    } catch (ollamaErr) {
      console.warn(
        `[AIProviderService] Ollama chat failed (${ollamaErr.message}). Engaging Dual-Engine Fallback.`
      );
    }
  }

  // 2. Gemini Flow (Primary or Fallback from Ollama)
  if (isGeminiConfigured() || options.forceGemini) {
    try {
      const { systemInstruction } = buildAcademicSystemInstruction({ user, liveContextText });
      const result = await geminiProvider.chatWithGemini({
        messages,
        systemInstruction,
        model: defaultGeminiModel,
        ...options,
      });

      return {
        reply: sanitizeAiReply(result.reply || result.text || ''),
        role: safeRole,
        provider: result.provider || defaultGeminiModel,
        relatedRegulations:
          Array.isArray(result.relatedRegulations) && result.relatedRegulations.length > 0
            ? result.relatedRegulations
            : getSuggestedRegulationsForUser(user),
        suggestedQuickQuestions:
          Array.isArray(result.suggestedQuickQuestions) && result.suggestedQuickQuestions.length > 0
            ? result.suggestedQuickQuestions
            : getSuggestedQuickQuestionsForUser(user),
      };
    } catch (err) {
      console.warn(
        `[AIProviderService] Gemini academic chat failed (${err.message}). Engaging Zero-Crash Local Fallback.`
      );
    }
  }

  // 3. Local Heuristic Provider Fallback (Zero Crash Guarantee)
  const fallback = localFallbackProvider.answerRegulationChat({ message: cleanMessage, history });
  return {
    ...fallback,
    reply: sanitizeAiReply(fallback.reply),
    role: safeRole,
    provider: fallback.provider || 'local_fallback',
    relatedRegulations:
      Array.isArray(fallback.relatedRegulations) && fallback.relatedRegulations.length > 0
        ? fallback.relatedRegulations
        : getSuggestedRegulationsForUser(user),
    suggestedQuickQuestions:
      Array.isArray(fallback.suggestedQuickQuestions) && fallback.suggestedQuickQuestions.length > 0
        ? fallback.suggestedQuickQuestions
        : getSuggestedQuickQuestionsForUser(user),
  };
}

/**
 * Academic regulation chatbot Q&A assistant (facade delegating to role-based answerAcademicChat)
 * @param {object} payload
 * @param {object} options
 * @returns {Promise<object>}
 */
async function answerRegulationChat(payload = {}, options = {}) {
  return answerAcademicChat(payload, options);
}

/**
 * Compute semantic similarity between two texts using pure JS token/n-gram heuristics.
 * @param {string} textA
 * @param {string} textB
 * @param {object} options
 * @returns {Promise<number>}
 */
async function computeTopicSimilarity(textA, textB, options = {}) {
  return localEmbeddingService.computeSimilarity(textA, textB, options);
}

/**
 * Multi-turn chat with Gemini 3.8 Flash
 * @param {object} options
 * @returns {Promise<object>}
 */
async function chatWithGemini(options = {}) {
  return geminiProvider.chatWithGemini(options);
}

module.exports = {
  isGeminiConfigured,
  getProviderMode,
  normalizeBM01Input,
  analyzeBM01Outline,
  checkTopicSimilarity,
  computeTopicSimilarity,
  crossCheckArchivalDossier,
  generateFeedback,
  generateDefenseQuestions,
  generateBM04Suggestion,
  answerAcademicChat,
  answerRegulationChat,
  chatWithGemini,
  sanitizeAiReply,
};
