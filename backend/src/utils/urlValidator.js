const isSafeAttachmentUrl = (value) => {
  if (value === null || value === undefined || value === '') return true;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return true;
  // Reject control characters and protocol-relative / backslash bypasses
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return false;
  if (
    /^\/api\/assets\/[^/\s]+\/download(?:\?.*)?$/i.test(trimmed) ||
    /^\/uploads\/[^\s]*$/i.test(trimmed)
  ) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return true;
    if (
      process.env.NODE_ENV !== 'production' &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
};

module.exports = { isSafeAttachmentUrl };

