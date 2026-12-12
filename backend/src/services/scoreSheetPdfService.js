const fs = require('fs');
const path = require('path');

const TEMPLATE_PATH = path.resolve(__dirname, '../../../frontend/src/pages/lecturer/phieu_cham.html');

const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\"/g, '&quot;')
    .replace(/'/g, '&#39;');

const roleLabelMap = {
    CHAIRMAN: 'Chủ tịch',
    SECRETARY: 'Thư ký',
    REVIEWER: 'Phản biện viên',
    MEMBER: 'Phản biện viên',
};

let cachedTemplateHtml = null;
const getTemplateHtml = () => {
    if (!cachedTemplateHtml) {
        cachedTemplateHtml = fs.readFileSync(TEMPLATE_PATH, 'utf8');
    }
    return cachedTemplateHtml;
};

const buildA4ScoreSheetHtml = ({ registration, defenseResult, scorerInfo = {} }) => {
    const template = getTemplateHtml();
    const criteria = defenseResult.criterionScores || [];
    const totalRaw = criteria.reduce((sum, row) => sum + (Number(row.score) || 0), 0);

    let html = template;
    const defenseDate = registration?.council?.defenseDate
        || registration?.defenseCouncil?.defenseDate
        || new Date();
    const d = new Date(defenseDate);
    const dayStr = String(d.getDate()).padStart(2, '0');
    const monthStr = String(d.getMonth() + 1).padStart(2, '0');
    const yearStr = d.getFullYear();
    const signDateLocation = `Bình Dương, ngày ${dayStr} tháng ${monthStr} năm ${yearStr}`;

    const programName = registration?.student?.studentProfile?.major
        ? `CHƯƠNG TRÌNH ${registration.student.studentProfile.major.toUpperCase()}`
        : 'CHƯƠNG TRÌNH CÔNG NGHỆ THÔNG TIN';

    const tokenMap = {
        EVALUATOR_NAME: scorerInfo.name || '',
        COUNCIL_ROLE: roleLabelMap[scorerInfo.roleInCouncil] || scorerInfo.roleInCouncil || '',
        STUDENT_NAME: registration?.student?.fullName || '',
        STUDENT_CODE: registration?.student?.code || '',
        STUDENT_CLASS: registration?.student?.className || registration?.student?.class || '',
        STUDENT_COHORT: registration?.student?.course || registration?.student?.cohort || '',
        STUDENT_DEPARTMENT: registration?.student?.department || '',
        TOPIC_TITLE: registration?.topic?.title || '',
        SIGN_DATE_LOCATION: signDateLocation,
        PROGRAM_NAME: programName,
    };
    for (const [key, value] of Object.entries(tokenMap)) {
        html = html.split(`{{${key}}}`).join(escapeHtml(value));
    }

    let scoreIdx = 0;
    html = html.replace(/<td><\/td>/g, () => {
        if (scoreIdx < criteria.length) {
            const value = criteria[scoreIdx]?.score;
            scoreIdx += 1;
            return `<td class=\"text-center\">${escapeHtml(value ?? '')}</td>`;
        }
        return `<td class=\"text-center\"><strong>${totalRaw.toFixed(2)}</strong></td>`;
    });

    // Keep side white margins when rendering PDF via print mode.
    html = html.replace(
        '</head>',
        `<style>
            @page { size: A4; margin: 10mm 12mm; }
            @media print {
                body {
                    background: #fff !important;
                    display: block !important;
                    margin: 0 !important;
                    padding: 0 !important;
                }
                .page {
                    width: auto !important;
                    min-height: auto !important;
                    height: auto !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    box-shadow: none !important;
                    border: none !important;
                }
                thead { display: table-row-group !important; }
                tr, td, th { break-inside: avoid; page-break-inside: avoid; }
                .footer-note, .signature-section {
                    break-inside: avoid !important;
                    page-break-inside: avoid !important;
                }
            }
        </style></head>`,
    );

    return html;
};

const MAX_CONCURRENT_PDF_JOBS = Math.max(1, parseInt(process.env.PDF_MAX_CONCURRENT, 10) || 4);
const MAX_PDF_QUEUE_SIZE = Math.max(10, parseInt(process.env.PDF_MAX_QUEUE_SIZE, 10) || 50);
const PDF_RENDER_TIMEOUT_MS = Math.max(5000, parseInt(process.env.PDF_RENDER_TIMEOUT_MS, 10) || 20000);
const PDF_BROWSER_IDLE_TTL_MS = Math.max(10000, parseInt(process.env.PDF_BROWSER_IDLE_TTL_MS, 10) || 60000);

let activePdfJobs = 0;
const pdfWaitQueue = [];
let sharedBrowser = null;
let browserLaunchPromise = null;
let browserIdleTimer = null;

const clearIdleTimer = () => {
    if (browserIdleTimer) {
        clearTimeout(browserIdleTimer);
        browserIdleTimer = null;
    }
};

const closeSharedPdfBrowser = async () => {
    clearIdleTimer();
    const browserToClose = sharedBrowser;
    sharedBrowser = null;
    browserLaunchPromise = null;
    if (browserToClose) {
        await browserToClose.close().catch(() => {});
    }
};

const scheduleIdleBrowserClose = () => {
    clearIdleTimer();
    if (activePdfJobs > 0 || pdfWaitQueue.length > 0 || !sharedBrowser) {
        return;
    }
    browserIdleTimer = setTimeout(() => {
        if (activePdfJobs === 0 && pdfWaitQueue.length === 0) {
            closeSharedPdfBrowser().catch(() => {});
        }
    }, PDF_BROWSER_IDLE_TTL_MS);
    if (typeof browserIdleTimer.unref === 'function') {
        browserIdleTimer.unref();
    }
};

const getSharedBrowser = async () => {
    clearIdleTimer();
    if (sharedBrowser && sharedBrowser.connected) {
        return sharedBrowser;
    }
    if (!browserLaunchPromise) {
        const puppeteer = require('puppeteer');
        browserLaunchPromise = puppeteer
            .launch({
                headless: true,
                timeout: PDF_RENDER_TIMEOUT_MS,
                args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
            })
            .then((browser) => {
                sharedBrowser = browser;
                browser.once('disconnected', () => {
                    if (sharedBrowser === browser) {
                        sharedBrowser = null;
                    }
                    browserLaunchPromise = null;
                });
                return browser;
            })
            .catch((err) => {
                browserLaunchPromise = null;
                throw err;
            });
    }
    return browserLaunchPromise;
};

const acquirePdfSlot = () => new Promise((resolve, reject) => {
    if (activePdfJobs < MAX_CONCURRENT_PDF_JOBS) {
        activePdfJobs++;
        return resolve();
    }
    if (pdfWaitQueue.length >= MAX_PDF_QUEUE_SIZE) {
        const err = new Error('Hệ thống xuất PDF đang bận, vui lòng thử lại sau.');
        err.statusCode = 429;
        return reject(err);
    }
    pdfWaitQueue.push(resolve);
});

const releasePdfSlot = () => {
    const next = pdfWaitQueue.shift();
    if (next) {
        next();
    } else {
        activePdfJobs = Math.max(0, activePdfJobs - 1);
        scheduleIdleBrowserClose();
    }
};

const generateByPuppeteer = async (html) => {
    await acquirePdfSlot();
    let page;
    try {
        const browser = await getSharedBrowser();
        page = await browser.newPage();
        page.setDefaultTimeout(PDF_RENDER_TIMEOUT_MS);
        await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: PDF_RENDER_TIMEOUT_MS });
        return await page.pdf({
            format: 'A4',
            printBackground: true,
            preferCSSPageSize: true,
            timeout: PDF_RENDER_TIMEOUT_MS,
            margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' },
        });
    } finally {
        if (page) {
            await page.close().catch(() => {});
        }
        releasePdfSlot();
    }
};

const generateScoreSheetPdfBuffer = async (params) => generateByPuppeteer(buildA4ScoreSheetHtml(params));

module.exports = {
    buildA4ScoreSheetHtml,
    generateScoreSheetPdfBuffer,
    closeSharedPdfBrowser,
};
