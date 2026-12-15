const ALLOWED_HTML_TAGS = new Set([
    'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'ul', 'ol', 'li',
    'a', 'strong', 'b', 'em', 'i', 'u',
    'blockquote', 'br', 'hr', 'img', 'span',
    'table', 'thead', 'tbody', 'tr', 'th', 'td',
]);

const DROP_WITH_CONTENT_TAGS = new Set([
    'script', 'style', 'iframe', 'object', 'embed',
    'svg', 'math', 'form', 'noscript', 'noembed',
    'template', 'textarea', 'option',
]);

const ALLOWED_ATTRS_BY_TAG = {
    a: new Set(['href', 'title', 'target', 'rel']),
    img: new Set(['src', 'alt', 'title', 'width', 'height']),
};

function hasControlCharacters(value) {
    for (let i = 0; i < value.length; i += 1) {
        const code = value.charCodeAt(i);
        if (code < 32 || code === 127) return true;
    }
    return false;
}

export function getSafePortalUrl(rawUrl, options = {}) {
    const {
        allowRelative = true,
        allowHash = false,
        allowMailto = false,
        allowTel = false,
    } = options;

    if (typeof rawUrl !== 'string') return null;
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;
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
}

function escapeHtmlFallback(str) {
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function sanitizeDomNode(node) {
    const children = Array.from(node.childNodes || []);
    for (const child of children) {
        if (child.nodeType === 8) {
            node.removeChild(child);
            continue;
        }
        if (child.nodeType !== 1) continue;

        const tag = child.tagName.toLowerCase();
        if (DROP_WITH_CONTENT_TAGS.has(tag)) {
            node.removeChild(child);
            continue;
        }

        sanitizeDomNode(child);

        if (!ALLOWED_HTML_TAGS.has(tag)) {
            const fragment = child.ownerDocument.createDocumentFragment();
            while (child.firstChild) {
                fragment.appendChild(child.firstChild);
            }
            node.replaceChild(fragment, child);
            continue;
        }

        const allowedAttrs = ALLOWED_ATTRS_BY_TAG[tag] || new Set();
        for (const attr of Array.from(child.attributes)) {
            if (!allowedAttrs.has(attr.name.toLowerCase())) {
                child.removeAttribute(attr.name);
            }
        }

        if (tag === 'a') {
            const rawHref = child.getAttribute('href');
            if (rawHref !== null) {
                const safeHref = getSafePortalUrl(rawHref, {
                    allowRelative: true,
                    allowHash: true,
                    allowMailto: true,
                });
                if (safeHref) {
                    child.setAttribute('href', safeHref);
                } else {
                    child.removeAttribute('href');
                }
            }
            if (child.getAttribute('target') === '_blank') {
                child.setAttribute('rel', 'noopener noreferrer');
            }
        } else if (tag === 'img') {
            const rawSrc = child.getAttribute('src');
            if (rawSrc !== null) {
                const safeSrc = getSafePortalUrl(rawSrc, {
                    allowRelative: true,
                    allowHash: false,
                });
                if (safeSrc) {
                    child.setAttribute('src', safeSrc);
                } else {
                    child.removeAttribute('src');
                }
            }
        }
    }
}

export function sanitizePortalHtml(rawHtml) {
    if (typeof rawHtml !== 'string' || !rawHtml.trim()) return '';
    if (typeof DOMParser === 'undefined') {
        return escapeHtmlFallback(rawHtml);
    }
    const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
    sanitizeDomNode(doc.body);
    return doc.body.innerHTML;
}

export function getSafeAttachmentUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    if (hasControlCharacters(trimmed)) return '';
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return '';
    if (trimmed.startsWith('/')) return trimmed;
    if (/^blob:/i.test(trimmed)) return trimmed;
    return getSafePortalUrl(trimmed, {
        allowRelative: true,
        allowHash: false,
        allowMailto: false,
        allowTel: false,
    });
}

export function extractAssetIdFromUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return null;
    const match = rawUrl.trim().match(/\/api\/assets\/([a-zA-Z0-9-]+)\/download(?:\?|$|#)/i);
    return match ? match[1] : null;
}

export function openSafeExternalUrl(rawUrl) {
    const safeUrl = getSafeAttachmentUrl(rawUrl);
    if (!safeUrl || typeof window === 'undefined') return false;
    window.open(safeUrl, '_blank', 'noopener,noreferrer');
    return true;
}
