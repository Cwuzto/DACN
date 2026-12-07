const path = require('path');
const multer = require('multer');
const { validateFileMagicBytes } = require('./upload');

const PORTAL_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const PORTAL_DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

const DANGEROUS_SVG_PATTERNS = [
  { pattern: /<\s*script\b/i, reason: 'thẻ <script>' },
  { pattern: /<\s*foreignObject\b/i, reason: 'thẻ <foreignObject>' },
  { pattern: /<\s*iframe\b/i, reason: 'thẻ <iframe>' },
  { pattern: /<\s*object\b/i, reason: 'thẻ <object>' },
  { pattern: /<\s*embed\b/i, reason: 'thẻ <embed>' },
  { pattern: /javascript\s*:/i, reason: 'giao thức javascript:' },
  { pattern: /vbscript\s*:/i, reason: 'giao thức vbscript:' },
  { pattern: /data\s*:\s*text\/html/i, reason: 'dữ liệu data:text/html' },
  { pattern: /\bon[a-z]+\s*=/i, reason: 'thuộc tính sự kiện (event handler)' },
];

const validateSafeSvgBuffer = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { valid: false, error: 'Tệp SVG rỗng hoặc không hợp lệ.' };
  }

  const content = buffer.toString('utf8');
  if (!/<svg\b/i.test(content) || !/<\/svg\s*>/i.test(content)) {
    return { valid: false, error: 'Nội dung tệp không phải là định dạng SVG hợp lệ (thiếu thẻ <svg> hoặc </svg>).' };
  }

  for (const { pattern, reason } of DANGEROUS_SVG_PATTERNS) {
    if (pattern.test(content)) {
      return { valid: false, error: `Tệp SVG không an toàn: chứa ${reason} bị cấm.` };
    }
  }

  return { valid: true };
};

const validateGifMagicBytes = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 6) {
    return { valid: false, error: 'Nội dung tệp không khớp với định dạng GIF.' };
  }
  const header = buffer.subarray(0, 6).toString('ascii');
  if (header !== 'GIF87a' && header !== 'GIF89a') {
    return { valid: false, error: 'Nội dung tệp không khớp với định dạng GIF.' };
  }
  return { valid: true };
};

const isSvgFile = (file) => {
  const normalizedMime = (file?.mimetype || '').toLowerCase().trim();
  const ext = path.extname(file?.originalname || '').toLowerCase();
  return ext === '.svg' || normalizedMime === 'image/svg+xml';
};

const isAllowedPortalMime = (kind, mimeType) => {
  const normalizedMime = (mimeType || '').toLowerCase().trim();
  const allowed = kind === 'image' ? PORTAL_IMAGE_MIME_TYPES : PORTAL_DOCUMENT_MIME_TYPES;
  return allowed.includes(normalizedMime);
};

const createPortalUpload = (kind) => {
  const raw = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: kind === 'image' ? 5 * 1024 * 1024 : 20 * 1024 * 1024 },
    fileFilter: (req, file, callback) => {
      if (isSvgFile(file)) {
        const err = new Error('Định dạng SVG không được phép tải lên vì lý do bảo mật.');
        err.statusCode = 400;
        return callback(err, false);
      }
      if (isAllowedPortalMime(kind, file.mimetype)) return callback(null, true);
      const err = new Error('Định dạng file Portal không được hỗ trợ.');
      err.statusCode = 400;
      return callback(err, false);
    },
  });

  const wrap = (multerFn) => (req, res, next) => {
    multerFn(req, res, (err) => {
      if (err) return next(err);
      const filesToValidate = [];
      if (req.file) filesToValidate.push(req.file);
      if (Array.isArray(req.files)) filesToValidate.push(...req.files);
      if (req.files && typeof req.files === 'object' && !Array.isArray(req.files)) {
        Object.values(req.files).forEach((arr) => {
          if (Array.isArray(arr)) filesToValidate.push(...arr);
        });
      }
      for (const file of filesToValidate) {
        if (isSvgFile(file)) {
          const error = new Error('Định dạng SVG không được phép tải lên vì lý do bảo mật.');
          error.statusCode = 400;
          return next(error);
        }
        const normalizedMime = (file.mimetype || '').toLowerCase().trim();
        const check = normalizedMime === 'image/gif'
          ? validateGifMagicBytes(file.buffer)
          : validateFileMagicBytes(file.buffer, file.mimetype);
        if (!check.valid) {
          const error = new Error(check.error || 'Nội dung tệp không khớp với định dạng khai báo.');
          error.statusCode = 400;
          return next(error);
        }
      }
      next();
    });
  };

  return {
    single: (field) => wrap(raw.single(field)),
    array: (field, maxCount) => wrap(raw.array(field, maxCount)),
    fields: (fields) => wrap(raw.fields(fields)),
    none: () => raw.none(),
    any: () => wrap(raw.any()),
  };
};

module.exports = {
  PORTAL_IMAGE_MIME_TYPES,
  PORTAL_DOCUMENT_MIME_TYPES,
  isAllowedPortalMime,
  validateSafeSvgBuffer,
  createPortalUpload,
};
