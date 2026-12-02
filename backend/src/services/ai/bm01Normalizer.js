/**
 * BM01 Input Normalizer
 * Unifies new frontend fields (topicTitle, objectives, technologies, deliverables, revisionSummary),
 * legacy fields (researchContext, scope, methodology, expectedDeliverables),
 * and extracted PDF text into a single canonical shape shared by Ollama, Gemini, and Local Fallback.
 */

const SCANNED_PDF_WARNING =
  'Tệp PDF BM01 có thể là bản scan hình ảnh hoặc không có lớp văn bản (text layer) nên AI không đọc được nội dung bên trong file PDF; kết quả đánh giá hiện tại dựa trên thông tin nhập trên biểu mẫu.';

/**
 * Clean a raw text field into a trimmed string.
 * @param {any} value
 * @returns {string}
 */
function cleanString(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    return value
      .map((item) => cleanString(item))
      .filter(Boolean)
      .join('; ')
      .trim();
  }
  return String(value).trim();
}

/**
 * Normalize BM01 outline content + optional extracted PDF payload.
 * @param {object} [outlineContent]
 * @param {object|null} [extractedPdf]
 * @returns {object}
 */
function normalizeBM01Input(outlineContent = {}, extractedPdf = null) {
  const raw = outlineContent && typeof outlineContent === 'object' ? outlineContent : {};
  const pdfMeta = extractedPdf && typeof extractedPdf === 'object' ? extractedPdf : null;

  const topicTitle = cleanString(raw.topicTitle || raw.title);
  const objectives = cleanString(raw.objectives);
  const scope = cleanString(raw.scope);
  const technologies = cleanString(raw.technologies);
  const deliverables = cleanString(raw.deliverables);
  const revisionSummary = cleanString(raw.revisionSummary);

  const methodology = cleanString(raw.methodology) || technologies;
  const expectedDeliverables = cleanString(raw.expectedDeliverables) || deliverables;
  const researchContext = cleanString(raw.researchContext) || revisionSummary;

  const pdfText = cleanString(pdfMeta?.text !== undefined ? pdfMeta.text : raw.pdfText);
  const pdfPageCount = Number(pdfMeta?.pageCount ?? raw.pdfPageCount ?? 0) || 0;
  const pdfCharCount = Number(pdfMeta?.charCount ?? (pdfText ? pdfText.length : 0)) || 0;
  const pdfIsScannedOrEmpty = Boolean(
    pdfMeta ? pdfMeta.isScannedOrEmpty : raw.pdfIsScannedOrEmpty
  );
  const pdfSource = pdfMeta?.source || raw.pdfSource || (pdfText ? 'inline' : null);
  const pdfAnalyzed = Boolean(pdfText.length > 0 && !pdfIsScannedOrEmpty);

  let pdfWarning = null;
  if (pdfMeta?.warning) {
    pdfWarning = String(pdfMeta.warning);
  } else if (pdfIsScannedOrEmpty) {
    pdfWarning = SCANNED_PDF_WARNING;
  } else if (raw.pdfWarning) {
    pdfWarning = String(raw.pdfWarning);
  }

  return {
    topicTitle,
    researchContext,
    objectives,
    scope,
    methodology,
    expectedDeliverables,
    technologies,
    deliverables,
    revisionSummary,
    pdfText,
    pdfPageCount,
    pdfCharCount,
    pdfIsScannedOrEmpty,
    pdfSource,
    pdfAnalyzed,
    pdfWarning,
  };
}

module.exports = {
  SCANNED_PDF_WARNING,
  normalizeBM01Input,
};
