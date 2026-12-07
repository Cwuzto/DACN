/**
 * Archival Dossier File Text Extractor
 * Extracts cover-page & structure text from PDF and Word (.docx) files
 * in a student's archival dossier using existing pdf-parse and yauzl dependencies.
 */

const yauzl = require('yauzl');
const {
  downloadAssetBuffer,
  downloadFromAllowedUrl,
  extractPdfTextFromBuffer,
  isAllowedSupabaseUrl,
  cleanAndTruncatePdfText,
} = require('./bm01PdfExtractor');

const DEFAULT_ARCHIVE_MAX_CHARS = 3500;
const MAX_DOCX_XML_BYTES = 5 * 1024 * 1024;
const MAX_DOSSIER_FILES = 10;
const MAX_CONCURRENT_EXTRACTIONS = 3;

/**
 * Extract plain text from a .docx Buffer by reading word/document.xml via yauzl.
 * @param {Buffer} buffer
 * @param {object} [options]
 * @returns {Promise<{ text: string, charCount: number, isScannedOrEmpty: boolean }>}
 */
function extractDocxTextFromBuffer(buffer, options = {}) {
  const maxChars = options.maxChars || DEFAULT_ARCHIVE_MAX_CHARS;
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return Promise.resolve({ text: '', charCount: 0, isScannedOrEmpty: true });
  }

  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (openErr, zipfile) => {
      if (openErr || !zipfile) {
        return reject(openErr || new Error('Invalid DOCX archive'));
      }

      let foundDocumentXml = false;
      let settled = false;
      const safeResolve = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const safeReject = (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      zipfile.on('error', (err) => safeReject(err));

      zipfile.on('entry', (entry) => {
        if (entry.fileName !== 'word/document.xml') {
          zipfile.readEntry();
          return;
        }
        foundDocumentXml = true;
        if (entry.uncompressedSize > MAX_DOCX_XML_BYTES) {
          zipfile.close();
          return safeReject(
            new Error(`DOCX word/document.xml exceeds ${MAX_DOCX_XML_BYTES} byte limit`)
          );
        }
        zipfile.openReadStream(entry, (streamErr, readStream) => {
          if (streamErr || !readStream) {
            zipfile.close();
            return safeReject(streamErr || new Error('Cannot read word/document.xml'));
          }

          const chunks = [];
          let totalBytes = 0;

          const finalizeXml = () => {
            const xml = Buffer.concat(chunks).toString('utf8');
            const withBreaks = xml
              .replace(/<\/w:p>/gi, '\n')
              .replace(/<w:br[^>]*\/>/gi, '\n')
              .replace(/<w:tab[^>]*\/>/gi, ' ');
            const stripped = withBreaks
              .replace(/<[^>]+>/g, '')
              .replace(/&amp;/g, '&')
              .replace(/&lt;/g, '<')
              .replace(/&gt;/g, '>')
              .replace(/&quot;/g, '"')
              .replace(/&apos;/g, "'");
            const cleaned = cleanAndTruncatePdfText(stripped, maxChars);
            safeResolve({
              text: cleaned.text,
              charCount: cleaned.charCount,
              isScannedOrEmpty: cleaned.isScannedOrEmpty,
            });
          };

          readStream.on('data', (chunk) => {
            if (settled) return;
            const remaining = MAX_DOCX_XML_BYTES - totalBytes;
            totalBytes += chunk.length;
            if (totalBytes > MAX_DOCX_XML_BYTES) {
              if (remaining > 0) {
                chunks.push(chunk.subarray(0, remaining));
              }
              readStream.destroy();
              zipfile.close();
              finalizeXml();
              return;
            }
            chunks.push(chunk);
          });

          readStream.on('error', (err) => {
            if (settled) return;
            zipfile.close();
            safeReject(err);
          });

          readStream.on('end', () => {
            if (settled) return;
            zipfile.close();
            finalizeXml();
          });
        });
      });

      zipfile.on('end', () => {
        if (!foundDocumentXml) {
          safeResolve({ text: '', charCount: 0, isScannedOrEmpty: true });
        }
      });

      zipfile.readEntry();
    });
  });
}

function isPdfCandidate(file = {}) {
  const docType = String(file.documentType || file.type || '').toUpperCase();
  if (docType === 'REPORT_PDF') return true;
  const target = `${file.fileName || ''} ${file.fileUrl || ''}`.toLowerCase();
  return target.includes('.pdf');
}

function isDocxCandidate(file = {}) {
  const docType = String(file.documentType || file.type || '').toUpperCase();
  if (docType === 'REPORT_WORD') return true;
  const target = `${file.fileName || ''} ${file.fileUrl || ''}`.toLowerCase();
  return target.includes('.docx');
}

/**
 * Download and extract cover/intro text for PDF and DOCX files in a dossier.
 * Never throws; attaches extractedText, pageCount, or extractWarning per file.
 * @param {Array<object>} dossierFiles
 * @param {object} [context]
 * @returns {Promise<Array<object>>}
 */
async function enrichDossierFilesWithText(dossierFiles = [], context = {}) {
  const {
    actor,
    registration,
    maxCharsPerFile = DEFAULT_ARCHIVE_MAX_CHARS,
    maxFiles = MAX_DOSSIER_FILES,
    concurrency = MAX_CONCURRENT_EXTRACTIONS,
  } = context;
  if (!Array.isArray(dossierFiles) || dossierFiles.length === 0) {
    return [];
  }

  const results = dossierFiles.slice();
  const processLimit = Math.min(dossierFiles.length, Math.max(1, maxFiles));
  let nextIndex = 0;

  const processSingleFile = async (file) => {
    if (!file || file.extractedText) return file;

    const isPdf = isPdfCandidate(file);
    const isDocx = isDocxCandidate(file);
    if (!isPdf && !isDocx) return file;

    let buffer = null;
    try {
      if (file.assetId && actor) {
        buffer = await downloadAssetBuffer({
          assetId: file.assetId,
          actor,
          registration,
        });
      } else if (file.fileUrl && isAllowedSupabaseUrl(file.fileUrl)) {
        buffer = await downloadFromAllowedUrl(file.fileUrl);
      }
    } catch (err) {
      return {
        ...file,
        extractWarning: err.message,
      };
    }

    if (!buffer || buffer.length === 0) {
      return file;
    }

    try {
      if (isPdf) {
        const parsed = await extractPdfTextFromBuffer(buffer, { maxChars: maxCharsPerFile });
        return {
          ...file,
          extractedText: parsed.text || '',
          pageCount: parsed.pageCount || 0,
          isScannedOrEmpty: Boolean(parsed.isScannedOrEmpty),
          extractWarning: parsed.warning || null,
        };
      }

      if (isDocx) {
        const parsed = await extractDocxTextFromBuffer(buffer, { maxChars: maxCharsPerFile });
        return {
          ...file,
          extractedText: parsed.text || '',
          isScannedOrEmpty: Boolean(parsed.isScannedOrEmpty),
        };
      }
    } catch (err) {
      return {
        ...file,
        extractWarning: err.message,
      };
    }

    return file;
  };

  const workerCount = Math.min(Math.max(1, concurrency), processLimit);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < processLimit) {
        const currentIdx = nextIndex++;
        results[currentIdx] = await processSingleFile(dossierFiles[currentIdx]);
      }
    })
  );

  return results;
}

module.exports = {
  extractDocxTextFromBuffer,
  enrichDossierFilesWithText,
};

