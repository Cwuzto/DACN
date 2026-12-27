const isSafeAttachmentUrl = (value) => {
  if (value === null || value === undefined || value === '') return true;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return true;
  // Reject control characters, protocol-relative bypasses, and XSS schemes
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return false;
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return false;
  return true;
};

module.exports = { isSafeAttachmentUrl };

