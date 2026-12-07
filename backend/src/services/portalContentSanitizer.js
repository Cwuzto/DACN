const sanitizeHtml = require('sanitize-html');

const hasControlCharacters = (value) => {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return true;
  }
  return false;
};

const normalizeSafeHttpUrl = (value, options = {}) => {
  const {
    allowRelative = true,
    allowHash = false,
    allowMailto = false,
    allowTel = false,
  } = options;

  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (hasControlCharacters(trimmed)) return null;

  if (allowHash && trimmed.startsWith('#')) {
    return trimmed;
  }

  if (allowRelative && trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
      return null;
    }
    try {
      const parsed = new URL(trimmed, 'https://portal.invalid');
      if (parsed.origin !== 'https://portal.invalid') {
        return null;
      }
      return trimmed;
    } catch {
      return null;
    }
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol === 'http:' || protocol === 'https:') {
    if (!parsed.hostname) return null;
    return trimmed;
  }
  if (allowMailto && protocol === 'mailto:') {
    return trimmed;
  }
  if (allowTel && protocol === 'tel:') {
    return trimmed;
  }

  return null;
};

const assertSafePortalUrl = (value, fieldName = 'URL', options = {}) => {
  if (value === undefined || value === null) return value;
  if (typeof value !== 'string') {
    const error = new Error(`${fieldName} must be a string`);
    error.statusCode = 400;
    error.code = 'INVALID_PORTAL_URL';
    throw error;
  }

  const trimmed = value.trim();
  if (!trimmed) return '';

  const normalized = normalizeSafeHttpUrl(trimmed, options);
  if (!normalized) {
    const error = new Error(`${fieldName} has an invalid or unsafe URL scheme`);
    error.statusCode = 400;
    error.code = 'INVALID_PORTAL_URL';
    throw error;
  }

  return normalized;
};

const sanitizeRichText = (html) => sanitizeHtml(String(html || ''), {
  allowedTags: [
    'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'ul', 'ol', 'li',
    'a', 'strong', 'b', 'em', 'i', 'u',
    'blockquote', 'br', 'hr', 'img', 'span',
    'table', 'thead', 'tbody', 'tr', 'th', 'td',
  ],
  allowedAttributes: {
    a: ['href', 'title', 'target', 'rel'],
    img: ['src', 'alt', 'title', 'width', 'height'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: {
    a: ['http', 'https', 'mailto'],
    img: ['http', 'https'],
  },
  allowProtocolRelative: false,
  nonTextTags: [
    'style', 'script', 'textarea', 'option', 'noscript', 'noembed',
    'iframe', 'object', 'embed', 'svg', 'form', 'math',
  ],
  disallowedTagsMode: 'discard',
});

module.exports = {
  sanitizeRichText,
  sanitizePortalHtml: sanitizeRichText,
  normalizeSafeHttpUrl,
  assertSafePortalUrl,
};
