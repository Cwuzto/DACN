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
    groups.includes('THU_KY') ||
    groups.includes('GIAM_DOC_CHUONG_TRINH') ||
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
 * Resolve effective AI provider routing mode from env.
 * Defaults to 'ollama' when Ollama config is present, otherwise 'gemini'.
 * @returns {'ollama' | 'hybrid' | 'gemini' | string}
 */
function resolveProviderMode() {
  const configured = (process.env.AI_PROVIDER || '').trim().toLowerCase();
  if (configured) return configured;
  const hasOllamaConfig = Boolean(process.env.OLLAMA_BASE_URL || process.env.OLLAMA_CHAT_MODEL);
  return hasOllamaConfig ? 'ollama' : 'gemini';
}

/**
 * Guard Ollama invocation during automated tests unless explicitly mocked or opted-in.
 * @param {string} methodName
 * @param {object} options
 * @returns {boolean}
 */
function canUseOllama(methodName, options = {}) {
  const isTestEnvironment = process.env.NODE_ENV === 'test';
  const isOllamaMockedInTest = Boolean(
    ollamaProvider[methodName] && ollamaProvider[methodName]._isMockFunction
  );
  return !isTestEnvironment || isOllamaMockedInTest || Boolean(options.allowOllamaInTest);
}

/**
 * Canonical dictionary mapping raw database status keywords to natural Vietnamese phrases
 */
const DB_STATUS_TRANSLATIONS = [
  { pattern: /\bIN_PROGRESS_BM03\b/g, replacement: 'đang thực hiện tiến độ BM03' },
  { pattern: /\bTERMINATED_FAILED_PROGRESS\b/g, replacement: 'bị dừng đồ án do không đạt tiến độ' },
  { pattern: /\bTERMINATED_BM01\b/g, replacement: 'bị dừng đồ án ở bước đề cương' },
  { pattern: /\bTERMINATED_BM04\b/g, replacement: 'không đủ điều kiện bảo vệ' },
  { pattern: /\bBM03_SIGNATURE_PENDING\b/g, replacement: 'chờ sinh viên ký xác nhận mốc tiến độ' },
  { pattern: /\bCHECKPOINT_SIGNATURE_APPEAL_OPEN\b/g, replacement: 'quá hạn ký mốc tiến độ, đang mở quyền khiếu nại' },
  { pattern: /\bCHECKPOINT_SIGNATURE_APPEAL_SUBMITTED\b/g, replacement: 'đang chờ thẩm định khiếu nại mốc tiến độ' },
  { pattern: /\bPENDING_INSTITUTE_SIGNATURE\b/g, replacement: 'chờ Viện ký xác nhận' },
  { pattern: /\bARCHIVE_INCOMPLETE\b/g, replacement: 'hồ sơ lưu chiểu chưa đầy đủ' },
  { pattern: /\bALLOWED_TO_CONTINUE\b/g, replacement: 'đạt tiến độ, tiếp tục thực hiện' },
  { pattern: /\bNOT_ALLOWED_TO_CONTINUE\b/g, replacement: 'không đạt tiến độ' },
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
function cosineSimilarityVectors(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i += 1) {
    const a = Number(vecA[i]) || 0;
    const b = Number(vecB[i]) || 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  if (normA === 0 || normB === 0) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
}

/**
 * Deterministically pre-score existing topics using fast lexical/n-gram similarity
 * refined by local Ollama embeddings (embeddinggemma-2:270m) on top candidates.
 */
async function preScoreTopicsForSimilarity(newTopic, existingTopics = [], options = {}) {
  const newTitle = typeof newTopic === 'string' ? newTopic : newTopic?.title || '';
  const newSummary = typeof newTopic === 'object' && newTopic ? newTopic.summary || newTopic.description || '' : '';
  const queryText = newSummary ? `${newTitle}. ${newSummary}` : newTitle;

  if (!newTitle.trim() || !Array.isArray(existingTopics) || existingTopics.length === 0) {
    return { topTopics: [], preScoredMatches: [] };
  }

  const scored = [];
  for (const ex of existingTopics) {
    if (!ex || !ex.title) continue;
    const lexSim = await localEmbeddingService.computeSimilarity(newTitle, ex.title, options);
    scored.push({
      topic: ex,
      similarityPercentage: Math.round(lexSim * 100),
    });
  }

  scored.sort((a, b) => b.similarityPercentage - a.similarityPercentage);
  const candidatePool = scored.slice(0, 10);

  // Refine top candidates with real dense embeddings from Ollama when available (non-test or mocked)
  const allowEmbed = canUseOllama('generateEmbedding', options) && typeof ollamaProvider.generateEmbedding === 'function';
  if (allowEmbed && candidatePool.length > 0 && !options.skipOllamaEmbedding) {
    try {
      const embedTimeout = Math.min(options.timeoutMs || 15000, 15000);
      const queryVec = await ollamaProvider.generateEmbedding(queryText, {
        timeoutMs: embedTimeout,
        baseUrl: options.baseUrl,
        fetchFn: options.fetchFn,
      });
      if (Array.isArray(queryVec) && queryVec.length > 0) {
        for (const item of candidatePool) {
          const exText = item.topic.description
            ? `${item.topic.title}. ${String(item.topic.description).slice(0, 300)}`
            : item.topic.title;
          const exVec = await ollamaProvider.generateEmbedding(exText, {
            timeoutMs: embedTimeout,
            baseUrl: options.baseUrl,
            fetchFn: options.fetchFn,
          });
          if (Array.isArray(exVec) && exVec.length === queryVec.length) {
            const cosPct = Math.round(cosineSimilarityVectors(queryVec, exVec) * 100);
            item.similarityPercentage = Math.max(item.similarityPercentage, cosPct);
          }
        }
        candidatePool.sort((a, b) => b.similarityPercentage - a.similarityPercentage);
      }
    } catch (embedErr) {
      console.warn(
        `[AIProviderService] Ollama embedding pre-score skipped (${embedErr.message}); using lexical pre-score.`
      );
    }
  }

  const topPool = candidatePool.slice(0, 8);
  return {
    topTopics: topPool.map((item) => item.topic),
    preScoredMatches: topPool.map((item) => ({
      topicId: item.topic.id,
      similarityPercentage: item.similarityPercentage,
    })),
  };
}

async function checkTopicSimilarity(newTopic, existingTopics = [], options = {}) {
  const aiProviderMode = resolveProviderMode();
  const allowOllama = canUseOllama('checkTopicSimilarity', options);

  // 1. Ollama-first flow when AI_PROVIDER=ollama or hybrid
  if (
    (aiProviderMode === 'ollama' || aiProviderMode === 'hybrid') &&
    allowOllama &&
    !options.forceGemini &&
    !options.preferLocalEmbedding
  ) {
    try {
      const { topTopics, preScoredMatches } = await preScoreTopicsForSimilarity(
        newTopic,
        existingTopics,
        options
      );
      return await ollamaProvider.checkTopicSimilarity(
        newTopic,
        topTopics.length > 0 ? topTopics : existingTopics.slice(0, 15),
        {
          ...options,
          preScoredMatches,
        }
      );
    } catch (err) {
      console.warn(
        `[AIProviderService] Ollama checkTopicSimilarity failed (${err.message}). Falling back to local similarity.`
      );
      if (aiProviderMode === 'ollama') {
        return calculateTopicSimilarityWithEmbeddings(newTopic, existingTopics, options);
      }
    }
  }

  // 2. Gemini flow (when AI_PROVIDER=gemini/hybrid, forceGemini, or unmocked test env with key)
  if (
    (aiProviderMode !== 'ollama' || !allowOllama || options.forceGemini) &&
    isGeminiConfigured() &&
    !options.preferLocalEmbedding
  ) {
    try {
      const result = await executeWithFallback('checkTopicSimilarity', [newTopic, existingTopics], options);
      return result;
    } catch (err) {
      console.warn('[AIProviderService] Gemini checkTopicSimilarity failed, using local embeddings.');
    }
  }

  // 3. Local heuristic / n-gram similarity fallback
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
  const aiProviderMode = resolveProviderMode();
  const allowOllama = canUseOllama('crossCheckArchivalDossier', options);

  if ((aiProviderMode === 'ollama' || aiProviderMode === 'hybrid') && allowOllama && !options.forceGemini) {
    try {
      return await ollamaProvider.crossCheckArchivalDossier(registrationData, dossierFiles, options);
    } catch (err) {
      console.warn(
        `[AIProviderService] Ollama crossCheckArchivalDossier failed (${err.message}). Engaging fallback.`
      );
      if (aiProviderMode === 'ollama') {
        return localFallbackProvider.crossCheckArchivalDossier(registrationData, dossierFiles);
      }
    }
  }

  if (aiProviderMode === 'gemini' || aiProviderMode === 'hybrid' || options.forceGemini || (!allowOllama && isGeminiConfigured())) {
    return executeWithFallback('crossCheckArchivalDossier', [registrationData, dossierFiles], options);
  }

  return localFallbackProvider.crossCheckArchivalDossier(registrationData, dossierFiles);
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
  const aiProviderMode = resolveProviderMode();
  const allowOllama = canUseOllama('generateDefenseQuestions', options);

  // 1. Ollama-first flow when AI_PROVIDER=ollama or hybrid
  if ((aiProviderMode === 'ollama' || aiProviderMode === 'hybrid') && allowOllama && !options.forceGemini) {
    try {
      return await ollamaProvider.generateDefenseQuestions(payload, options);
    } catch (err) {
      console.warn(
        `[AIProviderService] Ollama generateDefenseQuestions failed (${err.message}). Engaging fallback.`
      );
      if (aiProviderMode === 'ollama') {
        return localFallbackProvider.generateDefenseQuestions(payload);
      }
    }
  }

  // 2. Gemini flow (when AI_PROVIDER=gemini/hybrid, forceGemini, or unmocked test env with key)
  if (aiProviderMode !== 'ollama' || !allowOllama || options.forceGemini) {
    return executeWithFallback('generateDefenseQuestions', [payload], options);
  }

  return localFallbackProvider.generateDefenseQuestions(payload);
}

/**
 * Generate BM04 evaluation suggestions based on BM03 progress milestones
 * @param {object} payload
 * @param {object} options
 * @returns {Promise<object>}
 */
async function generateBM04Suggestion(payload, options = {}) {
  const aiProviderMode = resolveProviderMode();
  const allowOllama = canUseOllama('generateBM04SuggestionFromBM03', options);

  const formatSuggestion = (result) => ({
    thesisFormatScore: sanitizeAiReply(result.thesisFormatScore),
    researchContentScore: sanitizeAiReply(result.researchContentScore),
    applicabilityScore: sanitizeAiReply(result.applicabilityScore),
    attitudeScore: sanitizeAiReply(result.attitudeScore),
    programOutcome: result.programOutcome || 'MEETS_PROGRAM_OUTCOMES',
    defenseRecommendation: result.defenseRecommendation || 'APPROVE_FOR_DEFENSE',
    generalNotes: sanitizeAiReply(result.generalNotes),
    evidenceSummary: result.evidenceSummary || {},
    provider: result.provider || getProviderMode(),
    ...(result.model ? { model: result.model } : {}),
  });

  // 1. Ollama-first flow when AI_PROVIDER=ollama or hybrid
  if ((aiProviderMode === 'ollama' || aiProviderMode === 'hybrid') && allowOllama && !options.forceGemini) {
    try {
      const ollamaResult = await ollamaProvider.generateBM04SuggestionFromBM03(payload, options);
      return formatSuggestion(ollamaResult);
    } catch (err) {
      console.warn(
        `[AIProviderService] Ollama generateBM04SuggestionFromBM03 failed (${err.message}). Engaging fallback.`
      );
      if (aiProviderMode === 'ollama') {
        return formatSuggestion(localFallbackProvider.generateBM04SuggestionFromBM03(payload));
      }
    }
  }

  // 2. Gemini flow (when AI_PROVIDER=gemini/hybrid, forceGemini, or unmocked test env with key)
  if (aiProviderMode !== 'ollama' || !allowOllama || options.forceGemini) {
    const result = await executeWithFallback('generateBM04SuggestionFromBM03', [payload], options);
    return formatSuggestion(result);
  }

  return formatSuggestion(localFallbackProvider.generateBM04SuggestionFromBM03(payload));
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
      'Quy định tự động rà soát hạn nộp và khóa hồ sơ?',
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
      'Quy định tự động rà soát hạn nộp và khóa hồ sơ',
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
 * Resolve role-safe quick navigation links relevant to the user's question and retrieved RAG chunks.
 * @param {string} query
 * @param {object|null} user
 * @param {Array<object>} ragChunks
 * @returns {Array<{ label: string, path: string }>}
 */
function getSuggestedActionsForQuery(query = '', user = null, ragChunks = []) {
  const combinedText = [
    query,
    ...(Array.isArray(ragChunks) ? ragChunks.map((c) => c?.title || '') : []),
  ]
    .join(' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');

  const actions = [];
  const pushUnique = (label, path) => {
    if (!actions.some((a) => a.path === path)) {
      actions.push({ label, path });
    }
  };

  const isSuperOrAcademic = isAcademicOversightTier(user);
  const role = String(user?.role || 'STUDENT').toUpperCase();

  if (isSuperOrAcademic) {
    if (/(quyet dinh|phu luc|dot do an|hoc ky|bm02a|bm02-a|dieu chinh ten)/.test(combinedText)) {
      pushUnique('Mở Quản lý đợt đồ án', '/admin/project-periods');
    }
    if (/(giam sat|qua han|sla|168|luu chieu|khieu nai|khoa ho so|ra soat)/.test(combinedText)) {
      pushUnique('Mở Giám sát đồ án', '/admin/oversight');
    }
    if (/(bao ve|cham diem|hoi dong|khoa diem|cong bo)/.test(combinedText)) {
      pushUnique('Mở Chấm điểm & Bảo vệ', '/admin/grading');
    }
    if (/(de tai|trung lap|duyet de tai)/.test(combinedText)) {
      pushUnique('Mở Quản lý đề tài', '/admin/topics');
    }
  } else if (role === 'LECTURER') {
    if (/(bm01|de cuong|tham dinh de cuong)/.test(combinedText)) {
      pushUnique('Mở Thẩm định đề cương', '/lecturer/outline-evaluations');
    }
    if (/(bm03|bm04|tien do|checkpoint|dung de tai|phieu nhan xet)/.test(combinedText)) {
      pushUnique('Mở Theo dõi tiến độ & BM04', '/lecturer/progress');
    }
    if (/(bao ve|hoi dong|cham diem|phan bien)/.test(combinedText)) {
      pushUnique('Mở Chấm điểm bảo vệ', '/lecturer/grading');
    }
    if (/(sinh vien|huong dan)/.test(combinedText)) {
      pushUnique('Mở Sinh viên hướng dẫn', '/lecturer/students');
    }
  } else {
    if (/(bm01|bm02|bm02a|bm02-a|bm03|de cuong|doi ten|tien do|checkpoint|luu chieu|nop|khieu nai)/.test(combinedText)) {
      pushUnique('Mở Nộp hồ sơ & Tiến độ', '/student/submissions');
    }
    if (/(dang ky de tai|chon de tai|danh sach de tai)/.test(combinedText)) {
      pushUnique('Xem danh sách đề tài', '/student/topics');
    }
    if (/(diem|ket qua|bao ve|xep loai|hoan thanh)/.test(combinedText)) {
      pushUnique('Xem kết quả & điểm bảo vệ', '/student/grades');
    }
  }

  return actions.slice(0, 2);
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
const ACADEMIC_QUERY_HINT_REGEX =
  /(bm\s*0?[1-4]|đề\s*tài|de\s*tai|đề\s*cương|de\s*cuong|nhiệm\s*vụ|tiến\s*độ|hội\s*đồng|bảo\s*vệ|điểm|hạn|deadline|lưu\s*chiểu|giấy\s*xác\s*nhận|công\s*bố|phúc\s*khảo|mốc|báo\s*cáo|mã\s*nguồn|quy\s*chế|quy\s*định|gvhd|giảng\s*viên|đăng\s*ký|checkpoint|phụ\s*lục|quyết\s*định|khiếu\s*nại|thẩm\s*định|duyệt|nộp|dừng|học\s*kỳ|sinh\s*viên|tốt\s*nghiệp|đồ\s*án|khóa\s*luận|168h|168\s*giờ|48h|48\s*giờ|72h|v1|v2|pdf)/i;

function normalizeGreetingText(text = '') {
  return String(text || '')
    .toLowerCase()
    .replace(/[!?.~,;:'"()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tryBuildInstantChitchatReply(cleanMessage = '', user = null) {
  const normalized = normalizeGreetingText(cleanMessage);
  if (!normalized || normalized.length > 48 || ACADEMIC_QUERY_HINT_REGEX.test(normalized)) {
    return null;
  }

  const greetingSet = new Set([
    'hello', 'hi', 'hey', 'helo', 'hii', 'alo', 'alooo',
    'chao', 'chào', 'xin chao', 'xin chào', 'chao ban', 'chào bạn',
    'chao ad', 'chào ad', 'chao tro ly', 'chào trợ lý',
    'good morning', 'good afternoon', 'good evening',
  ]);
  const thanksSet = new Set([
    'cam on', 'cảm ơn', 'cam on ban', 'cảm ơn bạn', 'thank', 'thanks', 'thank you', 'tks', 'ty',
  ]);
  const ackOrByeSet = new Set([
    'ok', 'oke', 'okay', 'okie', 'duoc roi', 'được rồi', 'ro roi', 'rõ rồi',
    'bye', 'tam biet', 'tạm biệt', 'goodbye',
  ]);

  const safeRole = user?.role || 'STUDENT';
  const roleLabel =
    safeRole === 'LECTURER'
      ? 'Giảng viên / Hội đồng'
      : safeRole === 'ADMIN'
      ? 'Quản trị viên'
      : 'Sinh viên';

  let reply = null;
  if (greetingSet.has(normalized)) {
    reply = `Xin chào! Tôi là Trợ lý Học vụ của Viện Công nghệ Số (đang hỗ trợ theo vai trò ${roleLabel}). Bạn muốn tra cứu hạn nộp, quy trình Đề cương/BM01–BM04, hay quy chế bảo vệ đồ án?`;
  } else if (thanksSet.has(normalized)) {
    reply = 'Rất vui được hỗ trợ bạn! Nếu cần tra cứu thêm về quy chế hoặc tiến độ đồ án, bạn cứ nhắn câu hỏi nhé.';
  } else if (ackOrByeSet.has(normalized)) {
    reply = 'Đã rõ! Khi nào cần hỗ trợ tra cứu quy chế học vụ, bạn cứ nhắn lại cho tôi nhé.';
  }

  if (!reply) return null;

  return {
    reply,
    role: safeRole,
    provider: 'fast_path',
    model: 'instant-greeting',
    relatedRegulations: getSuggestedRegulationsForUser(user),
    suggestedQuickQuestions: getSuggestedQuickQuestionsForUser(user),
    suggestedActions: [],
  };
}

function isShortNonAcademicQuery(cleanMessage = '') {
  const words = String(cleanMessage || '').trim().split(/\s+/).filter(Boolean);
  return words.length <= 4 && !ACADEMIC_QUERY_HINT_REGEX.test(cleanMessage);
}

async function prepareAcademicChatContext({ message = '', history = [], user = null } = {}, options = {}) {
  const cleanMessage = String(message || '').trim();
  const safeRole = user?.role || 'STUDENT';
  const defaultGeminiModel = process.env.GEMINI_MODEL || geminiProvider.DEFAULT_MODEL || 'gemini-3.8-flash';
  const defaultOllamaModel = process.env.OLLAMA_CHAT_MODEL || 'qwen3:4b';
  const aiProviderMode = (process.env.AI_PROVIDER || 'hybrid').toLowerCase();

  const formattedHistory = sanitizeChatHistory(history, {
    maxTurns: 6,
    maxCharsPerTurn: 600,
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

  const isTestEnvironment = process.env.NODE_ENV === 'test';
  const isOllamaMockedInTest = Boolean(
    (ollamaProvider.chatWithOllama && ollamaProvider.chatWithOllama._isMockFunction)
    || (ollamaProvider.streamChatWithOllama && ollamaProvider.streamChatWithOllama._isMockFunction)
  );

  const allowOllama = !isTestEnvironment || isOllamaMockedInTest;
  const canTryOllamaMode = allowOllama && !options.forceGemini && (aiProviderMode === 'ollama' || aiProviderMode === 'hybrid');
  const skipVectorRag = isShortNonAcademicQuery(cleanMessage);

  const [liveContextOutcome, ollamaAvailOutcome, ragOutcome] = await Promise.allSettled([
    liveContextService.getLiveContext(user),
    canTryOllamaMode && aiProviderMode === 'hybrid'
      ? ollamaProvider.isOllamaAvailable({ timeoutMs: 1000 })
      : Promise.resolve(canTryOllamaMode && aiProviderMode === 'ollama'),
    canTryOllamaMode && !skipVectorRag
      ? ragService.retrieveRelevantChunks({
          query: cleanMessage,
          userRole: effectiveRagRole,
          topK: 3,
        })
      : Promise.resolve([]),
  ]);

  let liveContextText = '';
  if (liveContextOutcome.status === 'fulfilled') {
    liveContextText = liveContextOutcome.value?.formattedText || '';
  } else {
    console.warn(
      `[AIProviderService] Failed to load live database context (${liveContextOutcome.reason?.message}). Proceeding with standard static regulations.`
    );
  }

  const shouldTryOllama =
    canTryOllamaMode && ollamaAvailOutcome.status === 'fulfilled' && Boolean(ollamaAvailOutcome.value);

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

  return {
    cleanMessage,
    safeRole,
    defaultGeminiModel,
    defaultOllamaModel,
    messages,
    liveContextText,
    shouldTryOllama,
    skipVectorRag,
    ragOutcome,
    buildSystemInstructionWithRag,
  };
}

async function answerNonOllamaAcademicChat({
  cleanMessage,
  history,
  messages,
  liveContextText,
  safeRole,
  user,
  options,
  defaultGeminiModel,
}) {
  const isStrictLocalChat = String(process.env.AI_CHAT_STRICT_LOCAL || '').trim().toLowerCase() === 'true';

  if ((!isStrictLocalChat || options.forceGemini) && (isGeminiConfigured() || options.forceGemini)) {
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
        suggestedActions: getSuggestedActionsForQuery(cleanMessage, user, []),
      };
    } catch (err) {
      console.warn(
        `[AIProviderService] Gemini academic chat failed (${err.message}). Engaging Zero-Crash Local Fallback.`
      );
    }
  }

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
    suggestedActions: getSuggestedActionsForQuery(cleanMessage, user, []),
  };
}

async function answerAcademicChat({ message = '', history = [], user = null } = {}, options = {}) {
  const cleanInput = String(message || '').trim();
  if (process.env.NODE_ENV !== 'test' && !options.forceGemini) {
    const instantReply = tryBuildInstantChitchatReply(cleanInput, user);
    if (instantReply) return instantReply;
  }

  const ctx = await prepareAcademicChatContext({ message, history, user }, options);

  // 1. Ollama RAG Flow
  if (ctx.shouldTryOllama) {
    try {
      let ragChunks = [];
      if (ctx.ragOutcome.status === 'fulfilled') {
        ragChunks = Array.isArray(ctx.ragOutcome.value) ? ctx.ragOutcome.value : [];
      } else {
        console.warn(`[AIProviderService] RAG retrieval error (${ctx.ragOutcome.reason?.message}). Continuing without RAG chunks.`);
      }

      const ragContextText =
        Array.isArray(ragChunks) && ragChunks.length > 0
          ? ragService.formatRagContext(ragChunks)
          : '[LƯU Ý QUY CHẾ]: Không tìm thấy điều khoản quy chế trùng khớp trực tiếp cho câu hỏi này. Chỉ trả lời dựa trên thông tin thực tế học kỳ được cung cấp ở trên; nếu không có thông tin chắc chắn, hãy nói rõ cần liên hệ Thư ký Viện Công nghệ Số và KHÔNG tự bịa quy định hay mốc thời gian.';
      const systemInstruction = ctx.buildSystemInstructionWithRag(ragContextText, { omitStaticKnowledge: true });

      const timeoutMs =
        options.timeoutMs || parseInt(process.env.OLLAMA_TIMEOUT_MS, 10) || 30000;

      const result = await ollamaProvider.chatWithOllama({
        messages: ctx.messages,
        systemInstruction,
        model: ctx.defaultOllamaModel,
        temperature: options.temperature !== undefined ? options.temperature : 0.2,
        numCtx: options.numCtx || 4096,
        numPredict: options.numPredict || (ctx.skipVectorRag ? 256 : 600),
        timeoutMs,
        ...options,
      });

      const relatedRegulations =
        Array.isArray(ragChunks) && ragChunks.length > 0
          ? ragChunks.map((c) => c.title)
          : getSuggestedRegulationsForUser(user);

      return {
        reply: sanitizeAiReply(result.reply || ''),
        role: ctx.safeRole,
        provider: 'ollama',
        model: result.model || ctx.defaultOllamaModel,
        relatedRegulations,
        suggestedQuickQuestions: getSuggestedQuickQuestionsForUser(user),
        suggestedActions: getSuggestedActionsForQuery(ctx.cleanMessage, user, ragChunks),
      };
    } catch (ollamaErr) {
      console.warn(
        `[AIProviderService] Ollama chat failed (${ollamaErr.message}). Engaging Dual-Engine Fallback.`
      );
    }
  }

  return answerNonOllamaAcademicChat({
    cleanMessage: ctx.cleanMessage,
    history,
    messages: ctx.messages,
    liveContextText: ctx.liveContextText,
    safeRole: ctx.safeRole,
    user,
    options,
    defaultGeminiModel: ctx.defaultGeminiModel,
  });
}

/**
 * Streaming academic chatbot Q&A assistant via SSE callbacks.
 */
async function answerAcademicChatStream({ message = '', history = [], user = null } = {}, options = {}) {
  const onMeta = typeof options.onMeta === 'function' ? options.onMeta : () => {};
  const onToken = typeof options.onToken === 'function' ? options.onToken : () => {};

  const cleanInput = String(message || '').trim();
  if (process.env.NODE_ENV !== 'test' && !options.forceGemini) {
    const instantReply = tryBuildInstantChitchatReply(cleanInput, user);
    if (instantReply) {
      onMeta({
        role: instantReply.role,
        relatedRegulations: instantReply.relatedRegulations,
        suggestedQuickQuestions: instantReply.suggestedQuickQuestions,
        suggestedActions: instantReply.suggestedActions,
      });
      onToken(instantReply.reply);
      return instantReply;
    }
  }

  const ctx = await prepareAcademicChatContext({ message, history, user }, options);

  if (ctx.shouldTryOllama) {
    let emittedAnyToken = false;
    try {
      let ragChunks = [];
      if (ctx.ragOutcome.status === 'fulfilled') {
        ragChunks = Array.isArray(ctx.ragOutcome.value) ? ctx.ragOutcome.value : [];
      } else {
        console.warn(`[AIProviderService] RAG retrieval error (${ctx.ragOutcome.reason?.message}). Continuing without RAG chunks.`);
      }

      const relatedRegulations =
        Array.isArray(ragChunks) && ragChunks.length > 0
          ? ragChunks.map((c) => c.title)
          : getSuggestedRegulationsForUser(user);
      const suggestedQuickQuestions = getSuggestedQuickQuestionsForUser(user);
      const suggestedActions = getSuggestedActionsForQuery(ctx.cleanMessage, user, ragChunks);

      onMeta({
        role: ctx.safeRole,
        relatedRegulations,
        suggestedQuickQuestions,
        suggestedActions,
      });

      const ragContextText =
        Array.isArray(ragChunks) && ragChunks.length > 0
          ? ragService.formatRagContext(ragChunks)
          : '[LƯU Ý QUY CHẾ]: Không tìm thấy điều khoản quy chế trùng khớp trực tiếp cho câu hỏi này. Chỉ trả lời dựa trên thông tin thực tế học kỳ được cung cấp ở trên; nếu không có thông tin chắc chắn, hãy nói rõ cần liên hệ Thư ký Viện Công nghệ Số và KHÔNG tự bịa quy định hay mốc thời gian.';
      const systemInstruction = ctx.buildSystemInstructionWithRag(ragContextText, { omitStaticKnowledge: true });
      const timeoutMs = options.timeoutMs || parseInt(process.env.OLLAMA_TIMEOUT_MS, 10) || 30000;

      const result = await ollamaProvider.streamChatWithOllama({
        messages: ctx.messages,
        systemInstruction,
        model: ctx.defaultOllamaModel,
        temperature: options.temperature !== undefined ? options.temperature : 0.2,
        numCtx: options.numCtx || 4096,
        numPredict: options.numPredict || (ctx.skipVectorRag ? 256 : 600),
        timeoutMs,
        signal: options.signal,
        onToken: (delta) => {
          if (delta) {
            emittedAnyToken = true;
            onToken(delta);
          }
        },
      });

      return {
        reply: sanitizeAiReply(result.reply || ''),
        role: ctx.safeRole,
        provider: 'ollama',
        model: result.model || ctx.defaultOllamaModel,
        relatedRegulations,
        suggestedQuickQuestions,
        suggestedActions,
      };
    } catch (ollamaErr) {
      if (ollamaErr?.name === 'AbortError' || options.signal?.aborted) {
        throw ollamaErr;
      }
      if (emittedAnyToken) {
        throw ollamaErr;
      }
      console.warn(
        `[AIProviderService] Ollama stream failed (${ollamaErr.message}). Engaging Dual-Engine Fallback.`
      );
    }
  }

  const fallbackResult = await answerNonOllamaAcademicChat({
    cleanMessage: ctx.cleanMessage,
    history,
    messages: ctx.messages,
    liveContextText: ctx.liveContextText,
    safeRole: ctx.safeRole,
    user,
    options,
    defaultGeminiModel: ctx.defaultGeminiModel,
  });

  onMeta({
    role: fallbackResult.role,
    relatedRegulations: fallbackResult.relatedRegulations,
    suggestedQuickQuestions: fallbackResult.suggestedQuickQuestions,
    suggestedActions: fallbackResult.suggestedActions,
  });
  if (fallbackResult.reply) {
    onToken(fallbackResult.reply);
  }
  return fallbackResult;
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
  answerAcademicChatStream,
  answerRegulationChat,
  getSuggestedActionsForQuery,
  chatWithGemini,
  sanitizeAiReply,
};
