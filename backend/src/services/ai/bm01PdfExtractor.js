/**
 * BM01 PDF Text Extractor
 * Extracts readable text from a BM01 PDF via StoredAsset (assetId) or an allowlisted
 * Supabase Storage URL (fileUrl, SSRF-protected), truncating safely for local LLM context.
 */

const prismaClient = require('../../config/database');
const { storageAdapter: defaultStorageAdapter } = require('../../storage/supabaseStorageAdapter');
const { SCANNED_PDF_WARNING } = require('./bm01Normalizer');
const { hasAnyCapability } = require('../../auth/capabilityResolver');
const { PERMISSIONS } = require('../../constants/permissions');

const DEFAULT_MAX_CHARS = 7000;
const MIN_MEANINGFUL_CHARS = 30;
const DEFAULT_FETCH_TIMEOUT_MS = 15000;
const DEFAULT_PDF_PARSE_TIMEOUT_MS = 10000;
const MAX_PDF_BYTES = 20 * 1024 * 1024; // 20 MB safety ceiling

async function withTimeout(promise, timeoutMs, message) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

class BM01PdfAccessError extends Error {
  constructor(message, code = 'FORBIDDEN', statusCode = 403) {
    super(message);
    this.name = 'BM01PdfAccessError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

/**
 * Map Prisma bucket enum to Supabase Storage bucket name.
 * @param {string} bucketEnum
 * @returns {string}
 */
function mapEnumToBucket(bucketEnum) {
  switch (bucketEnum) {
    case 'CONG_KHAI':
      return 'cong-khai';
    case 'HOC_VU':
      return 'hoc-vu';
    case 'CA_NHAN':
      return 'ca-nhan';
    case 'TAM':
      return 'tam';
    default:
      return typeof bucketEnum === 'string' && bucketEnum.trim()
        ? bucketEnum.trim().toLowerCase()
        : 'hoc-vu';
  }
}

/**
 * Check if actor has Admin or Academic Affairs privileges.
 * @param {object} actor
 * @returns {boolean}
 */
function isPrivilegedActor(actor) {
  if (!actor) return false;
  if (
    hasAnyCapability(actor, [
      PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
      PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
      PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW,
      PERMISSIONS.VIEW_ALL_TOPICS,
      PERMISSIONS.SEMESTER_MANAGE,
    ])
  ) {
    return true;
  }
  const groups = Array.isArray(actor.permissionGroups) ? actor.permissionGroups : [];
  return (
    groups.includes('THU_KY') ||
    groups.includes('GIAM_DOC_CHUONG_TRINH') ||
    groups.includes('QUAN_TRI_VIEN') ||
    groups.includes('ADMIN_GROUP')
  );
}

/**
 * Validate that a fileUrl strictly belongs to the configured Supabase Storage host (SSRF protection).
 * @param {string} fileUrl
 * @param {string} [supabaseUrl]
 * @returns {boolean}
 */
function isAllowedSupabaseUrl(fileUrl, supabaseUrl = process.env.SUPABASE_URL) {
  if (!fileUrl || typeof fileUrl !== 'string') return false;
  if (!supabaseUrl || typeof supabaseUrl !== 'string') return false;

  let target;
  let configured;
  try {
    target = new URL(fileUrl.trim());
    configured = new URL(supabaseUrl.trim());
  } catch {
    return false;
  }

  // Require HTTPS unless configured Supabase URL itself is HTTP (local dev)
  if (target.protocol !== 'https:' && !(configured.protocol === 'http:' && target.protocol === 'http:')) {
    return false;
  }

  // Strict hostname & port match against configured Supabase project URL
  if (target.hostname.toLowerCase() !== configured.hostname.toLowerCase()) {
    return false;
  }
  if ((target.port || '') !== (configured.port || '')) {
    return false;
  }

  // Must point to Supabase Storage object endpoint
  if (!target.pathname.startsWith('/storage/v1/object/')) {
    return false;
  }

  return true;
}

/**
 * Clean and truncate extracted PDF text safely.
 * @param {string} rawText
 * @param {number} maxChars
 * @returns {{ text: string, charCount: number, isScannedOrEmpty: boolean }}
 */
function cleanAndTruncatePdfText(rawText = '', maxChars = DEFAULT_MAX_CHARS) {
  if (!rawText || typeof rawText !== 'string') {
    return { text: '', charCount: 0, isScannedOrEmpty: true };
  }

  // Strip pdf-parse v2 page footer markers like "-- 1 of 5 --"
  let cleaned = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\n--\s*\d+\s+of\s+\d+\s*--\n/gi, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  // Count meaningful alphanumeric/letter characters to detect scanned image PDFs
  const meaningfulChars = cleaned.replace(/[^\p{L}\p{N}]/gu, '');
  if (meaningfulChars.length < MIN_MEANINGFUL_CHARS) {
    return { text: '', charCount: 0, isScannedOrEmpty: true };
  }

  const fullCharCount = cleaned.length;
  if (cleaned.length > maxChars) {
    let sliced = cleaned.slice(0, maxChars);
    const lastBreak = Math.max(sliced.lastIndexOf('\n'), sliced.lastIndexOf(' '));
    if (lastBreak > maxChars * 0.8) {
      sliced = sliced.slice(0, lastBreak);
    }
    cleaned = `${sliced.trim()}\n...[Nội dung PDF đã được rút gọn ở mức ${maxChars} ký tự]`;
  }

  return {
    text: cleaned,
    charCount: fullCharCount,
    isScannedOrEmpty: false,
  };
}

/**
 * Extract text and page count from a PDF Buffer using pdf-parse (supports v2 PDFParse class & v1 function).
 * @param {Buffer|Uint8Array} buffer
 * @param {object} [options]
 * @param {number} [options.maxChars]
 * @param {any} [options.pdfParseModule]
 * @returns {Promise<{ text: string, pageCount: number, isScannedOrEmpty: boolean, charCount: number, warning: string|null }>}
 */
async function extractPdfTextFromBuffer(buffer, options = {}) {
  const maxChars = options.maxChars || DEFAULT_MAX_CHARS;

  if (!buffer || (!Buffer.isBuffer(buffer) && !(buffer instanceof Uint8Array)) || buffer.length === 0) {
    return {
      text: '',
      pageCount: 0,
      isScannedOrEmpty: true,
      charCount: 0,
      warning: SCANNED_PDF_WARNING,
    };
  }

  const pdfParseMod = options.pdfParseModule || require('pdf-parse');
  const parseTimeoutMs = options.parseTimeoutMs || DEFAULT_PDF_PARSE_TIMEOUT_MS;
  let rawText = '';
  let pageCount = 0;

  if (pdfParseMod && typeof pdfParseMod.PDFParse === 'function') {
    const parser = new pdfParseMod.PDFParse({ data: buffer });
    try {
      const parsed = await withTimeout(
        parser.getText(),
        parseTimeoutMs,
        `PDF parsing timed out after ${parseTimeoutMs}ms`
      );
      rawText = parsed?.text || '';
      pageCount = Number(parsed?.total || (Array.isArray(parsed?.pages) ? parsed.pages.length : 0)) || 0;
    } finally {
      if (typeof parser.destroy === 'function') {
        await parser.destroy().catch(() => {});
      }
    }
  } else if (typeof pdfParseMod === 'function') {
    const parsed = await withTimeout(
      pdfParseMod(buffer),
      parseTimeoutMs,
      `PDF parsing timed out after ${parseTimeoutMs}ms`
    );
    rawText = parsed?.text || '';
    pageCount = Number(parsed?.numpages || parsed?.total || 0) || 0;
  } else {
    throw new Error('Unsupported pdf-parse module export');
  }

  const { text, charCount, isScannedOrEmpty } = cleanAndTruncatePdfText(rawText, maxChars);

  return {
    text,
    pageCount,
    isScannedOrEmpty,
    charCount,
    warning: isScannedOrEmpty ? SCANNED_PDF_WARNING : null,
  };
}

/**
 * Convert downloaded Blob/ArrayBuffer/Uint8Array/Buffer into a Node Buffer.
 * @param {any} fileData
 * @returns {Promise<Buffer>}
 */
async function toBuffer(fileData) {
  if (!fileData) return Buffer.alloc(0);
  if (Buffer.isBuffer(fileData)) return fileData;
  if (fileData instanceof Uint8Array) return Buffer.from(fileData);
  if (typeof fileData.arrayBuffer === 'function') {
    const ab = await fileData.arrayBuffer();
    return Buffer.from(ab);
  }
  if (fileData instanceof ArrayBuffer) {
    return Buffer.from(fileData);
  }
  return Buffer.from(fileData);
}

/**
 * Check if actorId is an active member of any council attached to a registration.
 * @param {object|null|undefined} reg
 * @param {number|string|null|undefined} actorId
 * @returns {boolean}
 */
function hasActiveCouncilMembership(reg, actorId) {
  if (!reg || actorId == null) return false;
  const members = [
    ...(reg.outlineCouncil?.members || []),
    ...(reg.defenseCouncil?.members || []),
    ...(reg.council?.members || []),
  ];
  return members.some((m) => m && m.isActive !== false && m.lecturerId === actorId);
}

/**
 * Verify that an actor is authorized to access a StoredAsset (without downloading the file).
 * Throws BM01PdfAccessError (403) on unauthorized/TAM/cross-registration access.
 * Throws Error when asset is missing or inactive.
 * @param {object} params
 * @returns {Promise<object>} The authorized StoredAsset record
 */
async function assertAssetAccess({
  assetId,
  actor,
  registration,
  prisma = prismaClient,
}) {
  const asset = await prisma.storedAsset.findUnique({
    where: { id: assetId },
  });

  if (!asset) {
    throw new BM01PdfAccessError(`StoredAsset ${assetId} not found`, 'ASSET_ACCESS_DENIED', 403);
  }

  if (asset.bucket === 'TAM') {
    throw new BM01PdfAccessError('Không thể đọc tệp đang ở vùng tạm (TAM).', 'ASSET_ACCESS_DENIED', 403);
  }

  if (asset.status && asset.status !== 'ACTIVE') {
    throw new BM01PdfAccessError(`StoredAsset ${assetId} is not active (${asset.status})`, 'ASSET_ACCESS_DENIED', 403);
  }

  // Authorization check: owner/uploader, privileged staff, or registration's student/mentor/council member
  if (actor) {
    const isStaff = isPrivilegedActor(actor);

    if (
      registration?.id &&
      asset.registrationId &&
      Number(asset.registrationId) !== Number(registration.id) &&
      !isStaff
    ) {
      throw new BM01PdfAccessError(
        'Tệp đính kèm không thuộc hồ sơ đăng ký này.',
        'FORBIDDEN',
        403
      );
    }

    const isOwner = asset.ownerUserId === actor.id || asset.uploadedById === actor.id;
    let isRegStudent =
      registration && (registration.studentId === actor.id || registration.student?.id === actor.id);
    let isRegMentor =
      registration &&
      (registration.topic?.mentorId === actor.id || registration.topic?.mentor?.id === actor.id);
    const sameRegistration =
      asset.registrationId && registration?.id && Number(asset.registrationId) === Number(registration.id);
    let isRegCouncilMember = sameRegistration && hasActiveCouncilMembership(registration, actor.id);

    if (
      !isOwner &&
      !isStaff &&
      !(sameRegistration && (isRegStudent || isRegMentor)) &&
      !isRegCouncilMember &&
      asset.registrationId &&
      prisma.topicRegistration &&
      typeof prisma.topicRegistration.findUnique === 'function'
    ) {
      const hasCouncilData = Boolean(
        registration?.outlineCouncil?.members ||
          registration?.defenseCouncil?.members ||
          registration?.council?.members
      );
      if (!sameRegistration || !hasCouncilData) {
        const regWithCouncils = await prisma.topicRegistration.findUnique({
          where: { id: asset.registrationId },
          include: {
            topic: { select: { mentorId: true } },
            council: { include: { members: true } },
            outlineCouncil: { include: { members: true } },
            defenseCouncil: { include: { members: true } },
          },
        });
        if (regWithCouncils) {
          isRegStudent = isRegStudent || regWithCouncils.studentId === actor.id;
          isRegMentor = isRegMentor || regWithCouncils.topic?.mentorId === actor.id;
          isRegCouncilMember = hasActiveCouncilMembership(regWithCouncils, actor.id);
        }
      }
    }

    const hasAccess =
      isOwner ||
      isStaff ||
      (sameRegistration && (isRegStudent || isRegMentor)) ||
      isRegCouncilMember ||
      (!registration && asset.registrationId && (isRegStudent || isRegMentor));
    if (!hasAccess) {
      throw new BM01PdfAccessError(
        'Bạn không có quyền đọc tệp BM01 (assetId) này.',
        'FORBIDDEN',
        403
      );
    }
  }

  return asset;
}

/**
 * Authorize and download PDF buffer for a StoredAsset ID.
 * @param {object} params
 * @returns {Promise<Buffer>}
 */
async function downloadAssetBuffer({
  assetId,
  actor,
  registration,
  prisma = prismaClient,
  storageAdapter = defaultStorageAdapter,
}) {
  const asset = await assertAssetAccess({
    assetId,
    actor,
    registration,
    prisma,
  });

  if (asset.sizeBytes != null && Number(asset.sizeBytes) > MAX_PDF_BYTES) {
    throw new Error('PDF asset exceeds 20MB processing limit');
  }

  const bucketName = mapEnumToBucket(asset.bucket);
  const fileData = await storageAdapter.download({
    bucket: bucketName,
    objectKey: asset.objectKey,
  });

  const buffer = await toBuffer(fileData);
  if (buffer.length > MAX_PDF_BYTES) {
    throw new Error('PDF asset exceeds 20MB processing limit');
  }
  return buffer;
}

/**
 * Download PDF buffer from an allowlisted Supabase Storage URL.
 * @param {string} fileUrl
 * @param {object} [options]
 * @returns {Promise<Buffer>}
 */
async function downloadFromAllowedUrl(fileUrl, options = {}) {
  const supabaseUrl = options.supabaseUrl || process.env.SUPABASE_URL;
  if (!isAllowedSupabaseUrl(fileUrl, supabaseUrl)) {
    throw new Error('URL tệp PDF không thuộc Supabase Storage được cấu hình của hệ thống.');
  }

  const fetchFn = options.fetchFn || globalThis.fetch;
  const timeoutMs = options.timeoutMs || DEFAULT_FETCH_TIMEOUT_MS;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer;

  if (controller) {
    timer = setTimeout(() => controller.abort(), timeoutMs);
  }

  try {
    const res = await fetchFn(fileUrl, {
      method: 'GET',
      redirect: 'error',
      signal: controller ? controller.signal : undefined,
    });

    if (!res || !res.ok) {
      throw new Error(`Không thể tải tệp PDF từ Supabase Storage (HTTP ${res?.status || 'UNKNOWN'})`);
    }

    const contentLengthHeader = res.headers && typeof res.headers.get === 'function'
      ? res.headers.get('content-length')
      : res.headers?.['content-length'];
    if (contentLengthHeader != null) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > MAX_PDF_BYTES) {
        throw new Error('Tệp PDF vượt quá giới hạn 20MB để phân tích AI.');
      }
    }

    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.length > MAX_PDF_BYTES) {
      throw new Error('Tệp PDF vượt quá giới hạn 20MB để phân tích AI.');
    }
    return buffer;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * High-level extractor: reads PDF from assetId (preferred) or fileUrl (fallback),
 * returning a structured result without crashing the request on scan/corrupt PDFs.
 * Throws BM01PdfAccessError (403) only on explicit unauthorized assetId access.
 *
 * @param {object} params
 * @param {string} [params.assetId]
 * @param {string} [params.fileUrl]
 * @param {object} [params.actor]
 * @param {object} [params.registration]
 * @param {object} [params.prisma]
 * @param {object} [params.storageAdapter]
 * @param {Function} [params.fetchFn]
 * @param {number} [params.maxChars]
 * @param {any} [params.pdfParseModule]
 * @param {string} [params.supabaseUrl]
 * @returns {Promise<{ text: string, pageCount: number, isScannedOrEmpty: boolean, charCount: number, source: string, warning: string|null } | null>}
 */
async function extractBM01Pdf({
  assetId,
  fileUrl,
  actor,
  registration,
  prisma = prismaClient,
  storageAdapter = defaultStorageAdapter,
  fetchFn,
  maxChars = DEFAULT_MAX_CHARS,
  pdfParseModule,
  supabaseUrl,
} = {}) {
  if (!assetId && !fileUrl) {
    return null;
  }

  let buffer = null;
  let source = null;

  if (assetId) {
    try {
      buffer = await downloadAssetBuffer({
        assetId,
        actor,
        registration,
        prisma,
        storageAdapter,
      });
      source = 'asset';
    } catch (err) {
      if (err instanceof BM01PdfAccessError || err?.statusCode === 403) {
        throw err;
      }
      console.warn(`[BM01PdfExtractor] Failed to download assetId=${assetId}: ${err.message}`);
      // Do not fall back to unauthenticated fileUrl when explicit assetId failed
      return {
        text: '',
        pageCount: 0,
        isScannedOrEmpty: true,
        charCount: 0,
        source: 'asset',
        warning: 'Không thể tải tệp PDF BM01 từ kho lưu trữ; AI đánh giá dựa trên thông tin biểu mẫu.',
      };
    }
  }

  if (!buffer && fileUrl) {
    try {
      buffer = await downloadFromAllowedUrl(fileUrl, { fetchFn, supabaseUrl });
      source = 'fileUrl';
    } catch (err) {
      console.warn(`[BM01PdfExtractor] Failed to download fileUrl: ${err.message}`);
      return {
        text: '',
        pageCount: 0,
        isScannedOrEmpty: true,
        charCount: 0,
        source: 'fileUrl',
        warning: 'Không thể tải tệp PDF từ đường dẫn cung cấp; AI đánh giá dựa trên thông tin biểu mẫu.',
      };
    }
  }

  try {
    const extracted = await extractPdfTextFromBuffer(buffer, { maxChars, pdfParseModule });
    return {
      ...extracted,
      source: source || 'asset',
    };
  } catch (err) {
    console.warn(`[BM01PdfExtractor] Failed to parse PDF text: ${err.message}`);
    return {
      text: '',
      pageCount: 0,
      isScannedOrEmpty: true,
      charCount: 0,
      source: source || 'asset',
      warning: SCANNED_PDF_WARNING,
    };
  }
}

module.exports = {
  DEFAULT_MAX_CHARS,
  BM01PdfAccessError,
  mapEnumToBucket,
  isAllowedSupabaseUrl,
  cleanAndTruncatePdfText,
  extractPdfTextFromBuffer,
  assertAssetAccess,
  downloadAssetBuffer,
  downloadFromAllowedUrl,
  extractBM01Pdf,
};
