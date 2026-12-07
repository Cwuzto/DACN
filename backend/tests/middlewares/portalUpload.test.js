const express = require('express');
const request = require('supertest');
const {
  isAllowedPortalMime,
  validateSafeSvgBuffer,
  createPortalUpload,
  PORTAL_IMAGE_MIME_TYPES,
  PORTAL_DOCUMENT_MIME_TYPES,
} = require('../../src/middlewares/portalUpload');

describe('portal upload allow-list', () => {
  test('accepts configured image (including GIF, excluding SVG) and document MIME types', () => {
    expect(PORTAL_IMAGE_MIME_TYPES).toEqual(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
    expect(PORTAL_DOCUMENT_MIME_TYPES).toEqual([
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ]);
    expect(isAllowedPortalMime('image', 'image/png')).toBe(true);
    expect(isAllowedPortalMime('image', 'image/gif')).toBe(true);
    expect(isAllowedPortalMime('image', 'image/svg+xml')).toBe(false);
    expect(isAllowedPortalMime('document', 'application/pdf')).toBe(true);
    expect(isAllowedPortalMime('document', 'application/zip')).toBe(false);
    expect(isAllowedPortalMime('image', 'application/javascript')).toBe(false);
  });
});

describe('validateSafeSvgBuffer', () => {
  test('accepts clean SVG buffers (case-insensitive tags)', () => {
    const cleanSvg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#0f172a" /></svg>',
      'utf8',
    );
    const uppercaseSvg = Buffer.from('<SVG><rect width="10" height="10" /></SVG>', 'utf8');

    expect(validateSafeSvgBuffer(cleanSvg)).toEqual({ valid: true });
    expect(validateSafeSvgBuffer(uppercaseSvg)).toEqual({ valid: true });
  });

  test('rejects empty or non-SVG content', () => {
    expect(validateSafeSvgBuffer(Buffer.alloc(0)).valid).toBe(false);
    expect(validateSafeSvgBuffer(Buffer.from('not an svg file', 'utf8')).valid).toBe(false);
    expect(validateSafeSvgBuffer(Buffer.from('<svg><rect /></g>', 'utf8')).valid).toBe(false);
  });

  test.each([
    ['<script> tag', '<svg><script>alert(1)</script></svg>'],
    ['<foreignObject> tag', '<svg><foreignObject><body>hi</body></foreignObject></svg>'],
    ['<iframe> tag', '<svg><iframe src="https://evil.test"></iframe></svg>'],
    ['<object> tag', '<svg><object data="x"></object></svg>'],
    ['<embed> tag', '<svg><embed src="x" /></svg>'],
    ['onload event handler', '<svg onload="alert(1)"><circle r="5" /></svg>'],
    ['onclick event handler with spaces', '<svg><rect onclick = "steal()" /></svg>'],
    ['javascript: URI', '<svg><a href="javascript:alert(1)"><text>x</text></a></svg>'],
    ['vbscript: URI', '<svg><a href="vbscript:msgbox(1)"><text>x</text></a></svg>'],
    ['data:text/html URI', '<svg><a href="data:text/html,<script>alert(1)</script>"><text>x</text></a></svg>'],
  ])('rejects dangerous SVG containing %s', (_label, markup) => {
    const result = validateSafeSvgBuffer(Buffer.from(markup, 'utf8'));
    expect(result.valid).toBe(false);
    expect(result.error).toBeTruthy();
  });
});

describe('createPortalUpload SVG middleware enforcement', () => {
  const buildApp = () => {
    const app = express();
    const upload = createPortalUpload('image');
    app.post('/upload', upload.single('file'), (req, res) => {
      res.status(200).json({ ok: true, mimetype: req.file.mimetype });
    });
    app.use((err, _req, res, _next) => {
      res.status(err.statusCode || 500).json({ ok: false, message: err.message });
    });
    return app;
  };

  test('rejects uploading an SVG logo with HTTP 400', async () => {
    const app = buildApp();
    const cleanSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h10v10H0z" /></svg>', 'utf8');

    const res = await request(app)
      .post('/upload')
      .attach('file', cleanSvg, { filename: 'logo.svg', contentType: 'image/svg+xml' });

    expect(res.status).toBe(400);
    expect(res.body.ok).toBe(false);
    expect(res.body.message).toMatch(/SVG/i);
  });

  test('blocks malicious SVG upload with HTTP 400', async () => {
    const app = buildApp();
    const maliciousSvg = Buffer.from('<svg onload="alert(1)"><script>alert(1)</script></svg>', 'utf8');

    const res = await request(app)
      .post('/upload')
      .attach('file', maliciousSvg, { filename: 'evil.svg', contentType: 'image/svg+xml' });

    expect(res.status).toBe(400);
    expect(res.body.ok).toBe(false);
    expect(res.body.message).toMatch(/SVG/i);
  });
});
