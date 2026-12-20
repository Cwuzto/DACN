const {
    AlignmentType,
    BorderStyle,
    Document,
    Packer,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableRow,
    TextRun,
    VerticalAlign,
    WidthType,
} = require('docx');

const FONT_NAME = 'Times New Roman';
const BODY_SIZE = 26; // 13pt in half-points
const SMALL_SIZE = 22; // 11pt
const TABLE_HEADER_SIZE = 22; // 11pt
const TABLE_CELL_SIZE = 21; // 10.5pt
const TITLE_SIZE = 28; // 14pt

const A4_PAGE_PROPERTIES = {
    page: {
        size: {
            width: 11906, // 210mm
            height: 16838, // 297mm
        },
        margin: {
            top: 1134, // 20mm
            bottom: 1134, // 20mm
            left: 1701, // 30mm
            right: 1134, // 20mm
        },
    },
};

const NO_BORDERS = {
    top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
};

const THIN_BORDERS = {
    top: { style: BorderStyle.SINGLE, size: 4, color: '333333' },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: '333333' },
    left: { style: BorderStyle.SINGLE, size: 4, color: '333333' },
    right: { style: BorderStyle.SINGLE, size: 4, color: '333333' },
    insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: '333333' },
    insideVertical: { style: BorderStyle.SINGLE, size: 4, color: '333333' },
};

const CELL_MARGINS = {
    top: 80,
    bottom: 80,
    left: 100,
    right: 100,
};

const ACADEMIC_TITLE_MAP = {
    PHO_GIAO_SU: 'PGS.TS',
    GIAO_SU: 'GS.TS',
    TIEN_SI: 'TS',
    THAC_SI: 'ThS',
    CU_NHAN: 'CN',
    KY_SU: 'KS',
};

const COUNCIL_ROLE_LABELS = {
    CHAIRMAN: 'Chủ tịch Hội đồng',
    SECRETARY: 'Thư ký Hội đồng',
    REVIEWER: 'Ủy viên phản biện',
    MEMBER: 'Ủy viên Hội đồng',
};

const BM04_DECISION_LABELS = {
    AGREED_FOR_DEFENSE: 'Đồng ý cho bảo vệ',
    APPROVED_FOR_DEFENSE: 'Đồng ý cho bảo vệ',
    DEFENSE_ELIGIBLE: 'Đủ điều kiện bảo vệ',
    DEFENSE_READY: 'Sẵn sàng bảo vệ',
    ELIGIBLE_BY_INSTITUTE: 'Viện xác nhận đủ ĐK',
    DEFENDED: 'Đã bảo vệ',
    DEFENSE_PASSED: 'Đạt bảo vệ',
    COMPLETED: 'Hoàn thành',
    NOT_AGREED: 'Không đồng ý',
    REJECTED: 'Không đạt',
};

function stripVietnameseToAscii(input) {
    if (input === null || input === undefined) return '';
    return String(input)
        .replace(/[đĐ\u0111\u0110]/g, (ch) => (ch === 'Đ' || ch === '\u0110' ? 'D' : 'd'))
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .normalize('NFC');
}

function sanitizeFileSegment(rawName, fallback = 'document') {
    const cleaned = stripVietnameseToAscii(String(rawName || fallback))
        .replace(/[\r\n"]/g, '')
        .replace(/[^A-Za-z0-9._-]+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '');
    return cleaned || fallback;
}

function sanitizeUtf8FileName(rawName, fallback = 'document.docx') {
    const cleaned = String(rawName || fallback)
        .replace(/[\r\n"\\/:*?<>|]+/g, '_')
        .replace(/\s+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '');
    return cleaned || fallback;
}

function buildContentDisposition(utf8FileName, asciiFallback) {
    const safeUtf8 = sanitizeUtf8FileName(utf8FileName, asciiFallback || 'document.docx');
    const safeAscii = sanitizeFileSegment(asciiFallback || safeUtf8, 'document.docx');
    const encodedUtf8 = encodeURIComponent(safeUtf8);
    return `attachment; filename="${safeAscii}"; filename*=UTF-8''${encodedUtf8}`;
}

function formatAcademicName(user) {
    if (!user) return '';
    const fullName = user.fullName || user.name || '';
    const rawTitle = String(user.academicTitle || '').trim();
    if (!rawTitle) return fullName;
    const mapped = ACADEMIC_TITLE_MAP[rawTitle.toUpperCase()] || rawTitle;
    const cleanTitle = String(mapped).replace(/\.+$/, '');
    return cleanTitle ? `${cleanTitle}. ${fullName}`.trim() : fullName;
}

function parseDateParts(value) {
    if (!value) {
        return { day: '...', month: '...', year: '......', formatted: '.../.../......' };
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return { day: '...', month: '...', year: '......', formatted: '.../.../......' };
    }
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = String(date.getFullYear());
    return { day, month, year, formatted: `${day}/${month}/${year}` };
}

function normalizeCellText(value) {
    const trimmed = String(value ?? '').trim();
    return (!trimmed || trimmed === '—' || trimmed === '-') ? '' : trimmed;
}

function formatClassAndDepartment(className, department) {
    const cls = normalizeCellText(className);
    const dept = normalizeCellText(department);
    if (cls && dept) return `${cls} / ${dept}`;
    return cls || dept || '—';
}

function makeRun(text, opts = {}) {
    return new TextRun({
        text: String(text ?? ''),
        font: FONT_NAME,
        size: opts.size ?? BODY_SIZE,
        bold: Boolean(opts.bold),
        italics: Boolean(opts.italics),
        underline: opts.underline ? {} : undefined,
        color: opts.color,
    });
}

function makeParagraph(children, opts = {}) {
    const runs = Array.isArray(children)
        ? children
        : [makeRun(children, opts.runOpts || {})];
    return new Paragraph({
        alignment: opts.alignment ?? AlignmentType.LEFT,
        spacing: opts.spacing ?? { before: 60, after: 60, line: 276 },
        indent: opts.indent,
        pageBreakBefore: Boolean(opts.pageBreakBefore),
        keepNext: Boolean(opts.keepNext),
        children: runs,
    });
}

function buildNationalHeaderTable({ decisionNumber, dateParts }) {
    const leftCell = new TableCell({
        width: { size: 45, type: WidthType.PERCENTAGE },
        borders: NO_BORDERS,
        verticalAlign: VerticalAlign.TOP,
        children: [
            makeParagraph([makeRun('UBND TỈNH BÌNH DƯƠNG', { size: 22 })], {
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 20 },
            }),
            makeParagraph([makeRun('TRƯỜNG ĐẠI HỌC THỦ DẦU MỘT', { size: 22, bold: true, underline: true })], {
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 80 },
            }),
            makeParagraph([
                makeRun('Số: ', { size: 24 }),
                makeRun(decisionNumber || '.../QĐ-ĐHTDM', { size: 24, bold: true }),
            ], {
                alignment: AlignmentType.CENTER,
                spacing: { before: 40, after: 0 },
            }),
        ],
    });

    const rightCell = new TableCell({
        width: { size: 55, type: WidthType.PERCENTAGE },
        borders: NO_BORDERS,
        verticalAlign: VerticalAlign.TOP,
        children: [
            makeParagraph([makeRun('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', { size: 22, bold: true })], {
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 20 },
            }),
            makeParagraph([makeRun('Độc lập - Tự do - Hạnh phúc', { size: 24, bold: true, underline: true })], {
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 80 },
            }),
            makeParagraph([
                makeRun(
                    `Bình Dương, ngày ${dateParts.day} tháng ${dateParts.month} năm ${dateParts.year}`,
                    { size: 24, italics: true },
                ),
            ], {
                alignment: AlignmentType.CENTER,
                spacing: { before: 40, after: 0 },
            }),
        ],
    });

    return new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: NO_BORDERS,
        rows: [
            new TableRow({
                children: [leftCell, rightCell],
            }),
        ],
    });
}

function buildDecisionTitleSection(subtitle) {
    return [
        makeParagraph([makeRun('QUYẾT ĐỊNH', { size: TITLE_SIZE, bold: true })], {
            alignment: AlignmentType.CENTER,
            spacing: { before: 220, after: 60 },
        }),
        makeParagraph([makeRun(subtitle, { size: BODY_SIZE, bold: true })], {
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 120 },
        }),
        makeParagraph([makeRun('HIỆU TRƯỞNG TRƯỜNG ĐẠI HỌC THỦ DẦU MỘT', { size: BODY_SIZE, bold: true })], {
            alignment: AlignmentType.CENTER,
            spacing: { before: 80, after: 120 },
        }),
    ];
}

function buildPreambleParagraphs(preambleLines) {
    return preambleLines
        .map((line) => String(line || '').trim())
        .filter(Boolean)
        .map((line) => makeParagraph([makeRun(line, { size: BODY_SIZE, italics: true })], {
            alignment: AlignmentType.JUSTIFIED,
            indent: { firstLine: 567 }, // ~1cm
            spacing: { before: 40, after: 40, line: 276 },
        }));
}

function buildArticleParagraph(articleNumber, runs) {
    return makeParagraph(
        [makeRun(`Điều ${articleNumber}. `, { size: BODY_SIZE, bold: true }), ...runs],
        {
            alignment: AlignmentType.JUSTIFIED,
            indent: { firstLine: 567 },
            spacing: { before: 60, after: 60, line: 276 },
        },
    );
}

function buildSignatureBlock({ signerTitle, signerName, recipients }) {
    const rawTitle = String(signerTitle || 'HIỆU TRƯỞNG').trim().toUpperCase();
    const isDeputy = rawTitle.includes('KT. HIỆU TRƯỞNG') || rawTitle.includes('PHÓ HIỆU TRƯỞNG');
    const cleanSignerName = String(signerName || '').trim();

    const recipientLines = Array.isArray(recipients) && recipients.length > 0
        ? recipients
        : [
            '- Như Điều 3 (để thực hiện);',
            '- Phòng Đào tạo (để báo cáo);',
            '- Lưu: VT, Viện Công nghệ Số.',
        ];

    const leftChildren = [
        makeParagraph([makeRun('Nơi nhận:', { size: SMALL_SIZE, bold: true, italics: true })], {
            spacing: { before: 0, after: 40 },
        }),
        ...recipientLines.map((line) => makeParagraph([makeRun(line, { size: SMALL_SIZE })], {
            spacing: { before: 0, after: 20 },
        })),
    ];

    const rightChildren = [];
    if (isDeputy) {
        rightChildren.push(
            makeParagraph([makeRun('KT. HIỆU TRƯỞNG', { size: 24, bold: true })], {
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 20 },
            }),
            makeParagraph([makeRun('PHÓ HIỆU TRƯỞNG', { size: 24, bold: true })], {
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 20 },
            }),
        );
    } else {
        rightChildren.push(
            makeParagraph([makeRun(rawTitle || 'HIỆU TRƯỞNG', { size: 24, bold: true })], {
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 20 },
            }),
        );
    }

    rightChildren.push(
        makeParagraph([makeRun('(Ký tên và đóng dấu)', { size: 20, italics: true })], {
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 600 },
        }),
    );

    if (cleanSignerName) {
        rightChildren.push(
            makeParagraph([makeRun(cleanSignerName, { size: 24, bold: true })], {
                alignment: AlignmentType.CENTER,
                spacing: { before: 200, after: 0 },
            }),
        );
    }

    return new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: NO_BORDERS,
        rows: [
            new TableRow({
                cantSplit: true,
                children: [
                    new TableCell({
                        width: { size: 48, type: WidthType.PERCENTAGE },
                        borders: NO_BORDERS,
                        verticalAlign: VerticalAlign.TOP,
                        children: leftChildren,
                    }),
                    new TableCell({
                        width: { size: 52, type: WidthType.PERCENTAGE },
                        borders: NO_BORDERS,
                        verticalAlign: VerticalAlign.TOP,
                        children: rightChildren,
                    }),
                ],
            }),
        ],
    });
}

function buildStyledTable({ headers, rows, columnWidths, alignments = [], emptyMessage = 'Không có dữ liệu.' }) {
    const headerRow = new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: headers.map((label, colIdx) => new TableCell({
            width: columnWidths?.[colIdx]
                ? { size: columnWidths[colIdx], type: WidthType.PERCENTAGE }
                : undefined,
            shading: {
                type: ShadingType.CLEAR,
                color: 'auto',
                fill: 'E9EEF5',
            },
            margins: CELL_MARGINS,
            verticalAlign: VerticalAlign.CENTER,
            children: [
                makeParagraph([makeRun(label, { size: TABLE_HEADER_SIZE, bold: true })], {
                    alignment: AlignmentType.CENTER,
                    spacing: { before: 20, after: 20 },
                }),
            ],
        })),
    });

    const dataRows = rows.length === 0
        ? [
            new TableRow({
                children: [
                    new TableCell({
                        columnSpan: headers.length,
                        margins: CELL_MARGINS,
                        children: [
                            makeParagraph([makeRun(emptyMessage, { size: TABLE_CELL_SIZE, italics: true })], {
                                alignment: AlignmentType.CENTER,
                                spacing: { before: 40, after: 40 },
                            }),
                        ],
                    }),
                ],
            }),
        ]
        : rows.map((rowValues) => new TableRow({
            cantSplit: true,
            children: rowValues.map((val, colIdx) => {
                const align = alignments[colIdx]
                    ?? (colIdx === 0 ? AlignmentType.CENTER : AlignmentType.LEFT);
                return new TableCell({
                    width: columnWidths?.[colIdx]
                        ? { size: columnWidths[colIdx], type: WidthType.PERCENTAGE }
                        : undefined,
                    margins: CELL_MARGINS,
                    verticalAlign: VerticalAlign.TOP,
                    children: [
                        makeParagraph([makeRun(val ?? '—', { size: TABLE_CELL_SIZE })], {
                            alignment: align,
                            spacing: { before: 20, after: 20, line: 240 },
                        }),
                    ],
                });
            }),
        }));

    return new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: THIN_BORDERS,
        rows: [headerRow, ...dataRows],
    });
}

function resolveTopicDecisionItem(item, index) {
    const reg = item?.registration || item || {};
    const student = reg?.student || item?.student || {};
    const studentProfile = student?.studentProfile || {};
    const topic = reg?.topic || item?.topic || {};
    const mentor = topic?.mentor || reg?.mentor || item?.mentor || {};

    const studentCode = item?.studentCodeSnapshot
        || student?.code
        || student?.studentCode
        || '—';
    const studentName = item?.studentNameSnapshot
        || student?.fullName
        || '—';
    const studentClass = item?.studentClassSnapshot
        || studentProfile?.className
        || student?.className
        || '';
    const department = item?.department
        || studentProfile?.major
        || student?.department
        || mentor?.department
        || '';
    const officialTitle = item?.approvedTitleSnapshot
        || reg?.adjustedTitle
        || reg?.currentBM02Submission?.bm02ProposedTitle
        || reg?.bm01ApprovedTitleSnapshot
        || topic?.title
        || '—';
    const mentorName = item?.mentorNameSnapshot
        || formatAcademicName(mentor)
        || mentor?.fullName
        || '—';

    return {
        stt: index + 1,
        studentCode,
        studentName,
        classAndDepartment: formatClassAndDepartment(studentClass, department),
        officialTitle,
        mentorName,
    };
}

/**
 * Xây dựng file Word (.docx) cho Quyết định giao đề tài và phân công GVHD.
 * @param {object} decision - Dữ liệu trả về từ academicDocumentService.getTopicDecisionById
 * @returns {Promise<Buffer>}
 */
async function buildTopicAssignmentDecisionDocx(decision = {}) {
    const decisionNumber = String(decision?.decisionNumber || '').trim() || '.../QĐ-VCNS';
    const semesterName = decision?.semester?.name || decision?.semesterName || 'Học kỳ hiện tại';
    const dateParts = parseDateParts(decision?.decisionDate || new Date());
    const rawItems = Array.isArray(decision?.items) ? decision.items : [];
    const rows = rawItems.map((item, idx) => resolveTopicDecisionItem(item, idx));
    const appendices = Array.isArray(decision?.appendices) ? decision.appendices : [];

    const preambleLines = [
        'Căn cứ Quy chế đào tạo trình độ đại học hiện hành của Trường Đại học Thủ Dầu Một;',
        `Căn cứ Kế hoạch tổ chức thực hiện Đồ án tốt nghiệp ${semesterName} của Viện Công nghệ Số;`,
        'Căn cứ kết quả xét duyệt Đơn đăng ký đề tài Đồ án tốt nghiệp của các Bộ môn và đề nghị của Hội đồng chuyên môn;',
    ];

    const children = [
        buildNationalHeaderTable({ decisionNumber, dateParts }),
        ...buildDecisionTitleSection(
            `Về việc giao đề tài và phân công giảng viên hướng dẫn Đồ án tốt nghiệp ${semesterName}`,
        ),
        ...buildPreambleParagraphs(preambleLines),
        makeParagraph([makeRun('QUYẾT ĐỊNH:', { size: BODY_SIZE, bold: true })], {
            alignment: AlignmentType.CENTER,
            spacing: { before: 140, after: 100 },
        }),
        buildArticleParagraph(1, [
            makeRun('Giao đề tài và phân công giảng viên hướng dẫn Đồ án tốt nghiệp '),
            makeRun(semesterName, { bold: true }),
            makeRun(' cho '),
            makeRun(String(rows.length), { bold: true }),
            makeRun(' sinh viên có tên trong danh sách đính kèm theo Quyết định này.'),
        ]),
        buildArticleParagraph(2, [
            makeRun('Sinh viên và giảng viên hướng dẫn có trách nhiệm tổ chức thực hiện Đồ án tốt nghiệp đúng nội dung, tiến độ và quy định của Viện Công nghệ Số. Trong thời hạn '),
            makeRun('07 ngày', { bold: true }),
            makeRun(' kể từ ngày công bố Quyết định này, nếu có nhu cầu hiệu chỉnh tên đề tài (không làm thay đổi mục tiêu và bản chất đề tài), sinh viên phải nộp '),
            makeRun('Phiếu đề nghị điều chỉnh tên đề tài ĐATN', { italics: true }),
            makeRun(' có xác nhận của giảng viên hướng dẫn để Viện xem xét, ban hành phụ lục điều chỉnh.'),
        ]),
        buildArticleParagraph(3, [
            makeRun('Các Bộ môn trực thuộc, giảng viên hướng dẫn và các sinh viên có tên tại Điều 1 chịu trách nhiệm thi hành Quyết định này. Quyết định có hiệu lực kể từ ngày ký.'),
        ]),
        makeParagraph([], { spacing: { before: 160, after: 0 } }),
        buildSignatureBlock({
            signerTitle: decision?.signerTitle || 'HIỆU TRƯỞNG',
            signerName: decision?.signerName || '',
        }),
        makeParagraph(
            [makeRun('DANH SÁCH SINH VIÊN ĐƯỢC GIAO ĐỀ TÀI ĐỒ ÁN TỐT NGHIỆP', { size: 26, bold: true })],
            {
                alignment: AlignmentType.CENTER,
                pageBreakBefore: true,
                spacing: { before: 80, after: 40 },
            },
        ),
        makeParagraph(
            [
                makeRun(
                    `(Kèm theo Quyết định số ${decisionNumber} ngày ${dateParts.day} tháng ${dateParts.month} năm ${dateParts.year} của Hiệu trưởng Trường Đại học Thủ Dầu Một)`,
                    { size: SMALL_SIZE, italics: true },
                ),
            ],
            {
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 140 },
            },
        ),
        buildStyledTable({
            headers: ['STT', 'MSSV', 'Họ và tên', 'Lớp / Ngành', 'Tên đề tài', 'GVHD'],
            columnWidths: [6, 13, 18, 15, 31, 17],
            alignments: [
                AlignmentType.CENTER,
                AlignmentType.CENTER,
                AlignmentType.LEFT,
                AlignmentType.LEFT,
                AlignmentType.LEFT,
                AlignmentType.LEFT,
            ],
            rows: rows.map((r) => [
                String(r.stt),
                r.studentCode,
                r.studentName,
                r.classAndDepartment,
                r.officialTitle,
                r.mentorName,
            ]),
            emptyMessage: 'Chưa có sinh viên nào được chọn trong quyết định.',
        }),
        makeParagraph(
            [makeRun(`Danh sách gồm có ${rows.length} sinh viên./.`, { size: SMALL_SIZE, italics: true })],
            {
                alignment: AlignmentType.RIGHT,
                spacing: { before: 100, after: 60 },
            },
        ),
    ];

    if (appendices.length > 0) {
        children.push(
            makeParagraph(
                [makeRun('PHỤ LỤC ĐIỀU CHỈNH TÊN ĐỀ TÀI ĐỒ ÁN TỐT NGHIỆP', { size: 24, bold: true })],
                {
                    alignment: AlignmentType.CENTER,
                    spacing: { before: 240, after: 60 },
                },
            ),
        );

        appendices.forEach((appendix, appIdx) => {
            const appDate = parseDateParts(appendix?.signedDate || appendix?.createdAt);
            const appItems = Array.isArray(appendix?.items) ? appendix.items : [];
            children.push(
                makeParagraph(
                    [
                        makeRun(
                            `Phụ lục ${appIdx + 1}: ${appendix?.appendixNumber || `PL-${appIdx + 1}`} — Ngày ký: ${appDate.formatted}`,
                            { size: SMALL_SIZE, bold: true },
                        ),
                    ],
                    { spacing: { before: 120, after: 60 } },
                ),
                buildStyledTable({
                    headers: ['STT', 'Tên đề tài trước điều chỉnh', 'Tên đề tài sau điều chỉnh'],
                    columnWidths: [8, 46, 46],
                    alignments: [AlignmentType.CENTER, AlignmentType.LEFT, AlignmentType.LEFT],
                    rows: appItems.map((appItem, idx) => [
                        String(idx + 1),
                        appItem?.oldTitle || '—',
                        appItem?.newTitle || '—',
                    ]),
                    emptyMessage: 'Không có mục điều chỉnh.',
                }),
            );
        });
    }

    const doc = new Document({
        sections: [
            {
                properties: A4_PAGE_PROPERTIES,
                children,
            },
        ],
    });

    return Packer.toBuffer(doc);
}

function formatBm04Decision(rawValue) {
    if (!rawValue) return '—';
    const key = String(rawValue).trim().toUpperCase();
    return BM04_DECISION_LABELS[key] || String(rawValue);
}

/**
 * Xây dựng file Word (.docx) cho 3 loại Quyết định hành chính:
 * - DEFENSE_ELIGIBILITY
 * - COUNCIL_ESTABLISHMENT
 * - GRADUATION_RESULT_RECOGNITION
 * @param {object} decision - Dữ liệu trả về từ administrativeDecisionService.getDecisionById
 * @returns {Promise<Buffer>}
 */
async function buildAdministrativeDecisionDocx(decision = {}) {
    const decisionNumber = String(decision?.decisionNumber || '').trim() || '.../QĐ-VCN';
    const dateParts = parseDateParts(decision?.signedDate || new Date());
    const snapshot = decision?.bodySnapshot || {};
    const decisionType = decision?.decisionType || snapshot?.kind || 'GRADUATION_RESULT_RECOGNITION';
    const semesterName = snapshot?.semesterName || decision?.semester?.name || 'Học kỳ hiện tại';

    const members = Array.isArray(snapshot?.members) ? snapshot.members : [];
    const students = Array.isArray(snapshot?.students) ? snapshot.students : [];

    const defaultPreamble = [
        'Căn cứ Quy chế đào tạo trình độ đại học hiện hành của Trường Đại học Thủ Dầu Một;',
        `Căn cứ kế hoạch tổ chức thực hiện Đồ án tốt nghiệp ${semesterName} và đề nghị của Viện Công nghệ Số;`,
    ];
    const preambleLines = String(decision?.preambleText || '').trim()
        ? String(decision.preambleText).split(/\r?\n/)
        : defaultPreamble;

    let article1Runs;
    let article2Runs;
    let defaultSubtitle;

    if (decisionType === 'COUNCIL_ESTABLISHMENT') {
        const councilName = snapshot?.councilName || decision?.council?.name || '';
        const studentCount = snapshot?.studentCount ?? students.length;
        defaultSubtitle = `Về việc thành lập Hội đồng ${councilName} (${semesterName})`;
        article1Runs = [
            makeRun('Thành lập Hội đồng '),
            makeRun(councilName, { bold: true }),
            makeRun(' thuộc đợt '),
            makeRun(semesterName, { bold: true }),
            makeRun(' với '),
            makeRun(String(members.length), { bold: true }),
            makeRun(' thành viên và '),
            makeRun(String(studentCount), { bold: true }),
            makeRun(' sinh viên bảo vệ (danh sách kèm theo Quyết định này).'),
        ];
        article2Runs = [
            makeRun('Hội đồng có trách nhiệm tổ chức đánh giá khách quan, đúng quy chế và hoàn thiện hồ sơ biên bản, bảng điểm nộp về Viện Công nghệ Số theo đúng thời hạn quy định.'),
        ];
    } else if (decisionType === 'DEFENSE_ELIGIBILITY') {
        const totalStudents = snapshot?.totalStudents
            ?? snapshot?.eligibleCount
            ?? snapshot?.studentCount
            ?? students.length;
        defaultSubtitle = `Về việc công nhận danh sách sinh viên đủ điều kiện bảo vệ Đồ án tốt nghiệp ${semesterName}`;
        article1Runs = [
            makeRun('Công nhận danh sách sinh viên đủ điều kiện bảo vệ Đồ án tốt nghiệp đợt '),
            makeRun(semesterName, { bold: true }),
            makeRun(' gồm '),
            makeRun(String(totalStudents), { bold: true }),
            makeRun(' sinh viên có tên trong danh sách kèm theo Quyết định này.'),
        ];
        article2Runs = [
            makeRun('Các Hội đồng bảo vệ, giảng viên hướng dẫn và sinh viên có tên trong danh sách chịu trách nhiệm tổ chức và tham dự bảo vệ đúng lịch, đúng quy chế đào tạo hiện hành.'),
        ];
    } else {
        const passedCount = snapshot?.passedCount ?? students.length;
        defaultSubtitle = `Về việc công nhận kết quả bảo vệ Đồ án tốt nghiệp ${semesterName}`;
        article1Runs = [
            makeRun('Công nhận kết quả bảo vệ Đồ án tốt nghiệp đợt '),
            makeRun(semesterName, { bold: true }),
            makeRun(' cho '),
            makeRun(String(passedCount), { bold: true }),
            makeRun(' sinh viên đạt yêu cầu (danh sách kèm theo Quyết định này).'),
        ];
        article2Runs = [
            makeRun('Sinh viên có tên trong danh sách hoàn tất thủ tục nộp lưu chiểu điện tử theo quy định để được cấp Giấy xác nhận hoàn thành đồ án.'),
        ];
    }

    const subtitle = String(decision?.title || '').trim() || defaultSubtitle;

    const children = [
        buildNationalHeaderTable({ decisionNumber, dateParts }),
        ...buildDecisionTitleSection(subtitle),
        ...buildPreambleParagraphs(preambleLines),
        makeParagraph([makeRun('QUYẾT ĐỊNH:', { size: BODY_SIZE, bold: true })], {
            alignment: AlignmentType.CENTER,
            spacing: { before: 140, after: 100 },
        }),
        buildArticleParagraph(1, article1Runs),
        buildArticleParagraph(2, article2Runs),
        buildArticleParagraph(3, [
            makeRun('Viện Công nghệ Số, Phòng Đào tạo, các giảng viên và sinh viên có tên chịu trách nhiệm thi hành Quyết định này. Quyết định có hiệu lực kể từ ngày ký.'),
        ]),
        makeParagraph([], { spacing: { before: 160, after: 0 } }),
        buildSignatureBlock({
            signerTitle: decision?.signerTitle || 'HIỆU TRƯỞNG',
            signerName: decision?.signerName || '',
        }),
    ];

    const attachmentCaption = `(Kèm theo Quyết định số ${decisionNumber} ngày ${dateParts.day} tháng ${dateParts.month} năm ${dateParts.year} của Hiệu trưởng Trường Đại học Thủ Dầu Một)`;

    if (decisionType === 'DEFENSE_ELIGIBILITY') {
        children.push(
            makeParagraph(
                [makeRun('DANH SÁCH SINH VIÊN ĐỦ ĐIỀU KIỆN BẢO VỆ ĐỒ ÁN TỐT NGHIỆP', { size: 26, bold: true })],
                {
                    alignment: AlignmentType.CENTER,
                    pageBreakBefore: true,
                    spacing: { before: 80, after: 40 },
                },
            ),
            makeParagraph([makeRun(attachmentCaption, { size: SMALL_SIZE, italics: true })], {
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 140 },
            }),
            buildStyledTable({
                headers: ['STT', 'MSSV', 'Họ và tên', 'Lớp', 'Chương trình/Ngành', 'Tên đề tài', 'GVHD', 'Kết quả BM04'],
                columnWidths: [5, 11, 15, 9, 13, 24, 13, 10],
                alignments: [
                    AlignmentType.CENTER,
                    AlignmentType.CENTER,
                    AlignmentType.LEFT,
                    AlignmentType.CENTER,
                    AlignmentType.LEFT,
                    AlignmentType.LEFT,
                    AlignmentType.LEFT,
                    AlignmentType.CENTER,
                ],
                rows: students.map((st, idx) => [
                    String(st.stt || idx + 1),
                    st.studentCode || '—',
                    st.fullName || st.studentName || '—',
                    st.className || '—',
                    st.department || st.major || '—',
                    st.topicTitle || st.effectiveTitle || '—',
                    st.mentorName || '—',
                    formatBm04Decision(st.bm04Decision),
                ]),
                emptyMessage: 'Chưa có sinh viên nào trong danh sách.',
            }),
            makeParagraph(
                [makeRun(`Danh sách gồm có ${students.length} sinh viên./.`, { size: SMALL_SIZE, italics: true })],
                { alignment: AlignmentType.RIGHT, spacing: { before: 100, after: 60 } },
            ),
        );
    } else if (decisionType === 'COUNCIL_ESTABLISHMENT') {
        children.push(
            makeParagraph(
                [makeRun('DANH SÁCH THÀNH VIÊN HỘI ĐỒNG VÀ SINH VIÊN BẢO VỆ', { size: 26, bold: true })],
                {
                    alignment: AlignmentType.CENTER,
                    pageBreakBefore: true,
                    spacing: { before: 80, after: 40 },
                },
            ),
            makeParagraph([makeRun(attachmentCaption, { size: SMALL_SIZE, italics: true })], {
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 140 },
            }),
            makeParagraph([makeRun('I. Danh sách thành viên Hội đồng', { size: BODY_SIZE, bold: true })], {
                spacing: { before: 60, after: 80 },
            }),
            buildStyledTable({
                headers: ['STT', 'Họ và tên', 'Vai trò trong HĐ', 'Chấm điểm'],
                columnWidths: [8, 42, 32, 18],
                alignments: [
                    AlignmentType.CENTER,
                    AlignmentType.LEFT,
                    AlignmentType.LEFT,
                    AlignmentType.CENTER,
                ],
                rows: members.map((m, idx) => [
                    String(m.stt || idx + 1),
                    m.academicTitle ? formatAcademicName(m) : (m.fullName || '—'),
                    COUNCIL_ROLE_LABELS[m.roleInCouncil] || m.roleInCouncil || '—',
                    m.isScoringMember === false ? 'Không' : 'Có',
                ]),
                emptyMessage: 'Chưa có thành viên Hội đồng.',
            }),
            makeParagraph([makeRun('II. Danh sách sinh viên bảo vệ', { size: BODY_SIZE, bold: true })], {
                spacing: { before: 180, after: 80 },
            }),
            buildStyledTable({
                headers: ['STT', 'MSSV', 'Họ và tên', 'Tên đề tài', 'GVHD'],
                columnWidths: [6, 14, 20, 42, 18],
                alignments: [
                    AlignmentType.CENTER,
                    AlignmentType.CENTER,
                    AlignmentType.LEFT,
                    AlignmentType.LEFT,
                    AlignmentType.LEFT,
                ],
                rows: students.map((st, idx) => [
                    String(st.stt || idx + 1),
                    st.studentCode || '—',
                    st.studentName || st.fullName || '—',
                    st.topicTitle || st.effectiveTitle || '—',
                    st.mentorName || '—',
                ]),
                emptyMessage: 'Chưa có sinh viên được phân công vào Hội đồng.',
            }),
            makeParagraph(
                [
                    makeRun(
                        `Hội đồng gồm có ${members.length} thành viên và ${students.length} sinh viên bảo vệ./.`,
                        { size: SMALL_SIZE, italics: true },
                    ),
                ],
                { alignment: AlignmentType.RIGHT, spacing: { before: 100, after: 60 } },
            ),
        );
    } else {
        // GRADUATION_RESULT_RECOGNITION
        children.push(
            makeParagraph(
                [makeRun('DANH SÁCH SINH VIÊN ĐƯỢC CÔNG NHẬN KẾT QUẢ ĐỒ ÁN TỐT NGHIỆP', { size: 26, bold: true })],
                {
                    alignment: AlignmentType.CENTER,
                    pageBreakBefore: true,
                    spacing: { before: 80, after: 40 },
                },
            ),
            makeParagraph([makeRun(attachmentCaption, { size: SMALL_SIZE, italics: true })], {
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 140 },
            }),
            buildStyledTable({
                headers: ['STT', 'MSSV', 'Họ và tên', 'Tên đề tài', 'GVHD', 'Hội đồng', 'Điểm TB'],
                columnWidths: [5, 12, 17, 29, 15, 14, 8],
                alignments: [
                    AlignmentType.CENTER,
                    AlignmentType.CENTER,
                    AlignmentType.LEFT,
                    AlignmentType.LEFT,
                    AlignmentType.LEFT,
                    AlignmentType.LEFT,
                    AlignmentType.CENTER,
                ],
                rows: students.map((st, idx) => [
                    String(st.stt || idx + 1),
                    st.studentCode || '—',
                    st.studentName || st.fullName || '—',
                    st.topicTitle || st.effectiveTitle || '—',
                    st.mentorName || '—',
                    st.councilName || '—',
                    st.finalScore != null && Number.isFinite(Number(st.finalScore))
                        ? Number(st.finalScore).toFixed(1)
                        : '—',
                ]),
                emptyMessage: 'Chưa có sinh viên nào được công nhận kết quả.',
            }),
            makeParagraph(
                [makeRun(`Danh sách gồm có ${students.length} sinh viên./.`, { size: SMALL_SIZE, italics: true })],
                { alignment: AlignmentType.RIGHT, spacing: { before: 100, after: 60 } },
            ),
        );
    }

    const doc = new Document({
        sections: [
            {
                properties: A4_PAGE_PROPERTIES,
                children,
            },
        ],
    });

    return Packer.toBuffer(doc);
}

module.exports = {
    buildTopicAssignmentDecisionDocx,
    buildAdministrativeDecisionDocx,
    buildContentDisposition,
    sanitizeFileSegment,
    sanitizeUtf8FileName,
    parseDateParts,
    formatAcademicName,
    COUNCIL_ROLE_LABELS,
    FONT_NAME,
    A4_PAGE_PROPERTIES,
    NO_BORDERS,
    THIN_BORDERS,
    CELL_MARGINS,
    makeRun,
    makeParagraph,
    buildStyledTable,
};
