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

const buildA4ScoreSheetHtml = ({ registration, defenseResult, scorerInfo = {} }) => {
    const template = fs.readFileSync(TEMPLATE_PATH, 'utf8');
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

const MAX_CONCURRENT_PDF_JOBS = 2;
const MAX_PDF_QUEUE_SIZE = 10;
const PDF_RENDER_TIMEOUT_MS = 15000;
let activePdfJobs = 0;
const pdfWaitQueue = [];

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
    }
};

const generateByPuppeteer = async (html) => {
    await acquirePdfSlot();
    const puppeteer = require('puppeteer');
    let browser;
    try {
        browser = await puppeteer.launch({
            headless: true,
            timeout: PDF_RENDER_TIMEOUT_MS,
            args: ['--no-sandbox', '--disable-setuid-sandbox'],
        });
        const page = await browser.newPage();
        page.setDefaultTimeout(PDF_RENDER_TIMEOUT_MS);
        await page.setContent(html, { waitUntil: 'networkidle0', timeout: PDF_RENDER_TIMEOUT_MS });
        return await page.pdf({
            format: 'A4',
            printBackground: true,
            preferCSSPageSize: true,
            timeout: PDF_RENDER_TIMEOUT_MS,
            margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' },
        });
    } finally {
        if (browser) {
            await browser.close().catch(() => {});
        }
        releasePdfSlot();
    }
};

const generateScoreSheetPdfBuffer = async (params) => generateByPuppeteer(buildA4ScoreSheetHtml(params));

module.exports = {
    buildA4ScoreSheetHtml,
    generateScoreSheetPdfBuffer,
};
