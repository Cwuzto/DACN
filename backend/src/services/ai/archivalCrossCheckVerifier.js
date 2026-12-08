/**
 * Deterministic Archival Dossier Cross-Check Verifier
 * Computes topicTitleMatch, studentNameMatch, studentCodeMatch, mentorNameMatch,
 * and completenessValid deterministically in Node.js so LLM hallucinations or
 * indirect prompt injections in PDF/DOCX cover pages cannot force a MATCHED result.
 *
 * UTF-8 (no BOM)
 */

const MISSING_PLACEHOLDER_RE =
  /^(chưa\s*(tìm\s*thấy|nhận\s*diện|có|rõ)|không\s*(tìm\s*thấy|ghi\s*nhận|có)|n\/a|none|null|undefined|-+|—|\.{2,})/i;

const ACADEMIC_TITLE_PREFIX_RE =
  /^(?:(?:pgs\.?\s*ts\.?|gs\.?\s*ts\.?|pgs\.?|ts\.?|ths\.?|gs\.?|cn\.?|ks\.?)\s+)+/i;

/**
 * Normalize text for deterministic Vietnamese string comparison.
 * Preserves Vietnamese diacritics while normalizing Unicode NFC, dashes, quotes, and whitespace.
 * @param {*} value
 * @returns {string}
 */
function normalizeMatchValue(value) {
  return String(value ?? '')
    .normalize('NFC')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/["'“”‘’`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Normalize student code (alphanumeric uppercase).
 * @param {*} value
 * @returns {string}
 */
function normalizeStudentCode(value) {
  return String(value ?? '')
    .normalize('NFC')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
}

/**
 * Strip optional Vietnamese academic title prefixes (TS., ThS., PGS.TS., GS.TS., ...)
 * from a normalized person name.
 * @param {*} name
 * @returns {string}
 */
function stripAcademicTitlePrefix(name) {
  const normalized = normalizeMatchValue(name);
  if (!normalized) return '';
  return normalized.replace(ACADEMIC_TITLE_PREFIX_RE, '').trim();
}

/**
 * Check if an extracted string is empty or a placeholder ("Chưa tìm thấy", "N/A", ...).
 * @param {*} value
 * @returns {boolean}
 */
function isMissingExtractedPlaceholder(value) {
  const normalized = normalizeMatchValue(value);
  if (!normalized) return true;
  return MISSING_PLACEHOLDER_RE.test(normalized);
}

/**
 * Deterministically compare an expected legal value against a single extracted value.
 * @param {string} expected
 * @param {string} extracted
 * @param {{ isCode?: boolean, allowTitlePrefixStrip?: boolean }} [options]
 * @returns {boolean}
 */
function valuesMatchDeterministically(expected, extracted, options = {}) {
  if (isMissingExtractedPlaceholder(expected) || isMissingExtractedPlaceholder(extracted)) {
    return false;
  }

  if (options.isCode) {
    const expCode = normalizeStudentCode(expected);
    const extCode = normalizeStudentCode(extracted);
    return Boolean(expCode && extCode && expCode === extCode);
  }

  const expNorm = normalizeMatchValue(expected);
  const extNorm = normalizeMatchValue(extracted);
  if (expNorm === extNorm) {
    return true;
  }

  if (options.allowTitlePrefixStrip) {
    const expStripped = stripAcademicTitlePrefix(expNorm);
    const extStripped = stripAcademicTitlePrefix(extNorm);
    if (expStripped && extStripped && expStripped === extStripped) {
      return true;
    }
  }

  return false;
}

/**
 * Deterministically verify whether the expected legal value actually appears
 * inside extracted document text (PDF/DOCX cover/intro text).
 * @param {string} documentText
 * @param {string} expected
 * @param {{ isCode?: boolean, allowTitlePrefixStrip?: boolean }} [options]
 * @returns {boolean}
 */
function documentTextContainsExpected(documentText, expected, options = {}) {
  if (!documentText || typeof documentText !== 'string') return false;
  if (isMissingExtractedPlaceholder(expected)) return false;

  if (options.isCode) {
    const expCode = normalizeStudentCode(expected);
    if (!expCode) return false;
    const textCodeStream = normalizeStudentCode(documentText);
    return textCodeStream.includes(expCode);
  }

  const haystack = normalizeMatchValue(documentText);
  const needle = normalizeMatchValue(expected);
  if (needle && haystack.includes(needle)) {
    return true;
  }

  if (options.allowTitlePrefixStrip) {
    const strippedNeedle = stripAcademicTitlePrefix(needle);
    if (strippedNeedle && haystack.includes(strippedNeedle)) {
      return true;
    }
  }

  return false;
}

/**
 * Verify a single field deterministically across file metadata, extracted document text,
 * and optional LLM-extracted summary fields.
 * @param {object} params
 * @returns {boolean}
 */
function verifySingleField({
  expected,
  dossierFiles,
  targetTextFiles,
  fileMetaKey,
  llmExtractedValue,
  isCode = false,
  allowTitlePrefixStrip = false,
}) {
  if (isMissingExtractedPlaceholder(expected)) {
    return false;
  }

  const files = Array.isArray(dossierFiles) ? dossierFiles : [];
  if (files.length === 0) {
    return false;
  }

  const opts = { isCode, allowTitlePrefixStrip };
  const fileMetaValues = files
    .map((f) => f?.[fileMetaKey])
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== '');

  if (fileMetaValues.length > 0) {
    const allMetaMatch = fileMetaValues.every((val) =>
      valuesMatchDeterministically(expected, val, opts)
    );
    if (!allMetaMatch) {
      return false;
    }
  }

  const hasTextEvidence = Array.isArray(targetTextFiles) && targetTextFiles.length > 0;
  if (hasTextEvidence) {
    const allTextsContainExpected = targetTextFiles.every((f) =>
      documentTextContainsExpected(f.extractedText, expected, opts)
    );
    if (!allTextsContainExpected) {
      return false;
    }
  }

  if (fileMetaValues.length === 0 && !hasTextEvidence) {
    // Fail closed when neither file metadata nor extracted text evidence exists
    return false;
  }

  if (!isMissingExtractedPlaceholder(llmExtractedValue)) {
    if (!valuesMatchDeterministically(expected, llmExtractedValue, opts)) {
      return false;
    }
  }

  return true;
}

/**
 * Compute all deterministic archival cross-check flags in Node.js.
 * @param {object} registrationData
 * @param {Array<object>} dossierFiles
 * @param {object} [llmExtracted]
 * @returns {object}
 */
function computeDeterministicCrossCheckFlags(registrationData = {}, dossierFiles = [], llmExtracted = {}) {
  const files = Array.isArray(dossierFiles) ? dossierFiles.filter(Boolean) : [];
  const effectiveOfficialTitle =
    registrationData.effectiveOfficialTitle || registrationData.topicTitle || '';
  const studentName = registrationData.studentName || '';
  const studentCode = registrationData.studentCode || '';
  const mentorName = registrationData.mentorName || '';

  const filesWithText = files.filter(
    (f) => typeof f.extractedText === 'string' && f.extractedText.trim().length > 0
  );
  const reportFiles = files.filter((f) =>
    /REPORT/i.test(String(f.documentType || f.type || ''))
  );
  const reportFilesWithText = filesWithText.filter((f) =>
    /REPORT/i.test(String(f.documentType || f.type || ''))
  );
  const targetTextFiles = reportFiles.length > 0 ? reportFilesWithText : filesWithText;

  const topicTitleMatch = verifySingleField({
    expected: effectiveOfficialTitle,
    dossierFiles: files,
    targetTextFiles,
    fileMetaKey: 'extractedTitle',
    llmExtractedValue: llmExtracted?.topicTitle,
  });

  const studentNameMatch = verifySingleField({
    expected: studentName,
    dossierFiles: files,
    targetTextFiles,
    fileMetaKey: 'extractedStudentName',
    llmExtractedValue: llmExtracted?.studentName,
  });

  const studentCodeMatch = verifySingleField({
    expected: studentCode,
    dossierFiles: files,
    targetTextFiles,
    fileMetaKey: 'extractedStudentCode',
    llmExtractedValue: llmExtracted?.studentCode,
    isCode: true,
  });

  const mentorNameMatch = verifySingleField({
    expected: mentorName,
    dossierFiles: files,
    targetTextFiles,
    fileMetaKey: 'extractedMentorName',
    llmExtractedValue: llmExtracted?.mentorName,
    allowTitlePrefixStrip: true,
  });

  // Check cross-file consistency of extracted titles
  const metaTitles = files
    .map((f) => normalizeMatchValue(f?.extractedTitle))
    .filter(Boolean);
  const titlesConsistentAcrossFiles = new Set(metaTitles).size <= 1;

  const docTypesPresent = Array.from(
    new Set(files.map((f) => f.documentType || f.type || f.fileName).filter(Boolean))
  );
  const completenessValid =
    files.length > 0 && docTypesPresent.length > 0 && titlesConsistentAcrossFiles;

  return {
    topicTitleMatch,
    studentNameMatch,
    studentCodeMatch,
    mentorNameMatch,
    completenessValid,
    titlesConsistentAcrossFiles,
    hasFiles: files.length > 0,
    hasTextEvidence: targetTextFiles.length > 0,
  };
}

/**
 * Enforce deterministic verification on any archival cross-check response (Gemini/Ollama/Fallback).
 * Overrides LLM-supplied match flags and checklist rows when deterministic checks fail.
 * @param {object} result
 * @param {object} registrationData
 * @param {Array<object>} dossierFiles
 * @param {{ mismatchStatus?: string }} [options]
 * @returns {object}
 */
function enforceDeterministicCrossCheckResult(
  result = {},
  registrationData = {},
  dossierFiles = [],
  options = {}
) {
  const mismatchStatus = options.mismatchStatus || 'MISMATCH';
  const flags = computeDeterministicCrossCheckFlags(
    registrationData,
    dossierFiles,
    result?.extracted || {}
  );

  const discrepancies = Array.isArray(result.discrepancies) ? [...result.discrepancies] : [];
  const pushDiscrepancy = (msg) => {
    if (msg && !discrepancies.includes(msg)) {
      discrepancies.push(msg);
    }
  };

  if (!flags.hasFiles) {
    pushDiscrepancy('Chưa có tệp hồ sơ lưu chiểu nào để đối soát.');
  } else {
    if (!flags.topicTitleMatch) {
      pushDiscrepancy('Tên đề tài trên bìa tệp không khớp hoặc chưa xác thực được với tên đề tài pháp lý.');
    }
    if (!flags.studentNameMatch) {
      pushDiscrepancy('Họ tên sinh viên trên tệp không khớp hoặc chưa xác thực được với hồ sơ.');
    }
    if (!flags.studentCodeMatch) {
      pushDiscrepancy('Mã số sinh viên (MSSV) trên tệp không khớp hoặc chưa xác thực được với hồ sơ.');
    }
    if (!flags.mentorNameMatch) {
      pushDiscrepancy('Họ tên GVHD trên tệp không khớp hoặc chưa xác thực được với hồ sơ.');
    }
    if (!flags.titlesConsistentAcrossFiles) {
      pushDiscrepancy('Phát hiện sự không đồng nhất về tên đề tài giữa các tệp nộp.');
    }
  }

  const checklist = Array.isArray(result.checklist)
    ? result.checklist.map((item) => {
        const fieldLower = String(item?.field || '').toLowerCase();
        if (fieldLower.includes('tên đề tài')) {
          return { ...item, status: flags.topicTitleMatch ? 'EXACT_MATCH' : 'MISMATCH' };
        }
        if (fieldLower.includes('họ tên sinh viên')) {
          return { ...item, status: flags.studentNameMatch ? 'EXACT_MATCH' : 'MISMATCH' };
        }
        if (fieldLower.includes('mã số sinh viên') || fieldLower.includes('mssv')) {
          return { ...item, status: flags.studentCodeMatch ? 'EXACT_MATCH' : 'MISMATCH' };
        }
        if (fieldLower.includes('giảng viên hướng dẫn') || fieldLower.includes('gvhd')) {
          return { ...item, status: flags.mentorNameMatch ? 'EXACT_MATCH' : 'MISMATCH' };
        }
        if (fieldLower.includes('đồng bộ') || fieldLower.includes('đầy đủ')) {
          return {
            ...item,
            status: flags.completenessValid
              ? (item.status === 'INCONSISTENT' || item.status === 'MISMATCH' ? item.status : 'CONSISTENT')
              : (item.status === 'INCONSISTENT' ? 'INCONSISTENT' : 'MISMATCH'),
          };
        }
        return item;
      })
    : [];

  const allChecklistOk =
    flags.topicTitleMatch &&
    flags.studentNameMatch &&
    flags.studentCodeMatch &&
    flags.mentorNameMatch &&
    flags.completenessValid &&
    !checklist.some((c) => c.status === 'MISMATCH' || c.status === 'INCONSISTENT');

  const overallStatus =
    allChecklistOk && discrepancies.length === 0 ? 'MATCHED' : mismatchStatus;

  return {
    ...result,
    overallStatus,
    checklist,
    discrepancies: discrepancies.slice(0, 6),
    deterministicChecks: flags,
  };
}

module.exports = {
  normalizeMatchValue,
  normalizeStudentCode,
  stripAcademicTitlePrefix,
  isMissingExtractedPlaceholder,
  valuesMatchDeterministically,
  documentTextContainsExpected,
  computeDeterministicCrossCheckFlags,
  enforceDeterministicCrossCheckResult,
};

