const archiver = require('archiver');
const {
    AlignmentType,
    Document,
    Packer,
    ShadingType,
    Table,
    TableCell,
    TableRow,
    VerticalAlign,
    WidthType,
} = require('docx');
const prisma = require('../config/database');
const { NotFoundError, BadRequestError } = require('../utils/errors');
const {
    A4_PAGE_PROPERTIES,
    NO_BORDERS,
    THIN_BORDERS,
    CELL_MARGINS,
    COUNCIL_ROLE_LABELS,
    makeRun,
    makeParagraph,
    buildStyledTable,
    parseDateParts,
    formatAcademicName,
    sanitizeFileSegment,
    buildContentDisposition,
} = require('./decisionDocxService');

const COUNCIL_TYPE_LABELS = {
    OUTLINE_REVIEW: 'Hội đồng xét duyệt đề cương',
    DEFENSE_COUNCIL: 'Hội đồng bảo vệ Đồ án tốt nghiệp',
};

const MEETING_MODE_LABELS = {
    IN_PERSON: 'Trực tiếp',
    OFFLINE: 'Trực tiếp',
    ONLINE: 'Trực tuyến',
    MICROSOFT_TEAMS: 'Trực tuyến (Microsoft Teams)',
    HYBRID: 'Kết hợp (Trực tiếp & Trực tuyến)',
};

const DEFAULT_STANDARD_RUBRIC = [
    {
        code: 'TC1',
        label: 'Tính cấp thiết, mục tiêu, phạm vi và đóng góp của đề tài',
        maxScore: 1.5,
    },
    {
        code: 'TC2',
        label: 'Cơ sở lý thuyết, phương pháp nghiên cứu và thiết kế giải pháp',
        maxScore: 2.0,
    },
    {
        code: 'TC3',
        label: 'Kết quả thực hiện, sản phẩm / demo và mức độ hoàn thiện',
        maxScore: 3.5,
    },
    {
        code: 'TC4',
        label: 'Chất lượng quyển báo cáo, bố cục, trình bày và tài liệu tham khảo',
        maxScore: 1.5,
    },
    {
        code: 'TC5',
        label: 'Kỹ năng thuyết trình và trả lời câu hỏi phản biện của Hội đồng',
        maxScore: 1.5,
    },
];

function formatDateTimeVi(value) {
    if (!value) return 'Chưa ấn định';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return 'Chưa ấn định';
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = String(d.getFullYear());
    return `${hh}:${mm} ngày ${dd}/${mo}/${yyyy}`;
}

function buildInstituteHeader(titleText, subtitleText, { pageBreakBefore = false } = {}) {
    const headerTable = new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: NO_BORDERS,
        rows: [
            new TableRow({
                children: [
                    new TableCell({
                        width: { size: 46, type: WidthType.PERCENTAGE },
                        borders: NO_BORDERS,
                        children: [
                            makeParagraph([makeRun('TRƯỜNG ĐẠI HỌC THỦ DẦU MỘT', { size: 22 })], {
                                alignment: AlignmentType.CENTER,
                                spacing: { before: 0, after: 20 },
                                pageBreakBefore,
                            }),
                            makeParagraph([makeRun('VIỆN CÔNG NGHỆ SỐ', { size: 22, bold: true, underline: true })], {
                                alignment: AlignmentType.CENTER,
                                spacing: { before: 0, after: 20 },
                            }),
                        ],
                    }),
                    new TableCell({
                        width: { size: 54, type: WidthType.PERCENTAGE },
                        borders: NO_BORDERS,
                        children: [
                            makeParagraph([makeRun('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', { size: 22, bold: true })], {
                                alignment: AlignmentType.CENTER,
                                spacing: { before: 0, after: 20 },
                            }),
                            makeParagraph([makeRun('Độc lập - Tự do - Hạnh phúc', { size: 22, bold: true, underline: true })], {
                                alignment: AlignmentType.CENTER,
                                spacing: { before: 0, after: 20 },
                            }),
                        ],
                    }),
                ],
            }),
        ],
    });

    const blocks = [
        headerTable,
        makeParagraph([makeRun(titleText, { size: 28, bold: true })], {
            alignment: AlignmentType.CENTER,
            spacing: { before: 200, after: subtitleText ? 40 : 120 },
        }),
    ];

    if (subtitleText) {
        blocks.push(
            makeParagraph([makeRun(subtitleText, { size: 24, italics: true })], {
                alignment: AlignmentType.CENTER,
                spacing: { before: 0, after: 120 },
            }),
        );
    }

    return blocks;
}

function buildInfoLine(label, value) {
    return makeParagraph(
        [
            makeRun(`${label}: `, { size: 24, bold: true }),
            makeRun(value || '—', { size: 24 }),
        ],
        { spacing: { before: 30, after: 30, line: 260 } },
    );
}

function buildCouncilInfoBlock(council) {
    const lines = [
        buildInfoLine('Tên Hội đồng', council.name),
        buildInfoLine('Học kỳ / Đợt', council.semester?.name || '—'),
        buildInfoLine('Loại Hội đồng', COUNCIL_TYPE_LABELS[council.councilType] || council.councilType || '—'),
        buildInfoLine('Thời gian', formatDateTimeVi(council.defenseDate)),
        buildInfoLine('Địa điểm / Phòng', council.location || 'Chưa cập nhật'),
        buildInfoLine('Hình thức tổ chức', MEETING_MODE_LABELS[council.meetingMode] || council.meetingMode || 'Trực tiếp'),
    ];
    if (council.meetingUrl) {
        lines.push(buildInfoLine('Liên kết trực tuyến', council.meetingUrl));
    }
    return lines;
}

function extractStudentRows(registrations) {
    return registrations.map((reg, idx) => {
        const student = reg.student || {};
        const profile = student.studentProfile || {};
        const topic = reg.topic || {};
        const mentor = topic.mentor || {};
        const major = profile.major || student.department || mentor.department || '—';
        const topicTitle = reg.adjustedTitle || topic.title || '—';
        const mentorName = formatAcademicName(mentor) || mentor.fullName || '—';
        const finalScore = reg.defenseResult?.roundedFinalScore ?? reg.defenseResult?.finalScore ?? null;
        return {
            stt: idx + 1,
            studentCode: student.code || '—',
            fullName: student.fullName || '—',
            className: profile.className || '—',
            major,
            topicTitle,
            mentorName,
            finalScore,
        };
    });
}

async function loadCouncilPacketData(councilId, options = {}) {
    const db = options.db || prisma;
    const id = parseInt(councilId, 10);
    if (!Number.isInteger(id) || id <= 0) {
        throw new BadRequestError('ID hội đồng không hợp lệ.');
    }

    const registrationInclude = {
        student: {
            select: {
                id: true,
                fullName: true,
                code: true,
                email: true,
                department: true,
                studentProfile: {
                    select: {
                        className: true,
                        major: true,
                    },
                },
            },
        },
        topic: {
            select: {
                id: true,
                title: true,
                mentor: {
                    select: {
                        id: true,
                        fullName: true,
                        academicTitle: true,
                        department: true,
                    },
                },
            },
        },
        defenseResult: {
            select: {
                finalScore: true,
                roundedFinalScore: true,
                councilAverageScore: true,
                advisorScoreSnapshot: true,
            },
        },
    };

    const council = await db.council.findUnique({
        where: { id },
        include: {
            semester: {
                select: {
                    id: true,
                    code: true,
                    name: true,
                    lockedDefenseRubricVersionId: true,
                },
            },
            rubricVersion: {
                include: {
                    categories: {
                        orderBy: { orderIndex: 'asc' },
                        include: {
                            criteria: {
                                orderBy: { orderIndex: 'asc' },
                            },
                        },
                    },
                },
            },
            members: {
                where: { isActive: true },
                orderBy: { id: 'asc' },
                include: {
                    lecturer: {
                        select: {
                            id: true,
                            fullName: true,
                            email: true,
                            code: true,
                            department: true,
                            academicTitle: true,
                        },
                    },
                },
            },
            outlineRegistrations: { include: registrationInclude },
            defenseRegistrations: { include: registrationInclude },
            registrations: { include: registrationInclude },
            meetingMinutes: {
                include: {
                    secretaryConfirmedBy: { select: { id: true, fullName: true } },
                    chairApprovedBy: { select: { id: true, fullName: true } },
                },
            },
        },
    });

    if (!council) {
        throw new NotFoundError('Không tìm thấy hội đồng.');
    }

    let rubricVersion = council.rubricVersion || null;
    if (!rubricVersion && council.semester?.lockedDefenseRubricVersionId) {
        rubricVersion = await db.rubricVersion.findUnique({
            where: { id: council.semester.lockedDefenseRubricVersionId },
            include: {
                categories: {
                    orderBy: { orderIndex: 'asc' },
                    include: {
                        criteria: {
                            orderBy: { orderIndex: 'asc' },
                        },
                    },
                },
            },
        });
    }

    const rawRegs = council.councilType === 'OUTLINE_REVIEW'
        ? (council.outlineRegistrations || [])
        : ((council.defenseRegistrations && council.defenseRegistrations.length > 0)
            ? council.defenseRegistrations
            : (council.registrations || []));

    const shiftRank = { MORNING: 1, AFTERNOON: 2 };
    const sortedRegs = [...rawRegs].sort((a, b) => {
        const sa = shiftRank[a.defenseShift] || 99;
        const sb = shiftRank[b.defenseShift] || 99;
        if (sa !== sb) return sa - sb;
        const oa = Number.isFinite(a.defenseOrderInShift) ? a.defenseOrderInShift : 9999;
        const ob = Number.isFinite(b.defenseOrderInShift) ? b.defenseOrderInShift : 9999;
        if (oa !== ob) return oa - ob;
        return String(a.student?.code || '').localeCompare(String(b.student?.code || ''));
    });

    return {
        council,
        rubricVersion,
        members: council.members || [],
        registrations: sortedRegs,
        meetingMinutes: council.meetingMinutes || null,
    };
}

/**
 * File 01: Danh sách sinh viên bảo vệ
 */
async function buildStudentListDocx({ council, registrations }) {
    const rows = extractStudentRows(registrations);
    const title = council.councilType === 'OUTLINE_REVIEW'
        ? 'DANH SÁCH SINH VIÊN XÉT DUYỆT ĐỀ CƯƠNG'
        : 'DANH SÁCH SINH VIÊN BẢO VỆ ĐỒ ÁN TỐT NGHIỆP';

    const doc = new Document({
        sections: [
            {
                properties: A4_PAGE_PROPERTIES,
                children: [
                    ...buildInstituteHeader(title, `${council.name} — ${council.semester?.name || ''}`),
                    ...buildCouncilInfoBlock(council),
                    makeParagraph([], { spacing: { before: 80, after: 40 } }),
                    buildStyledTable({
                        headers: ['STT', 'MSSV', 'Họ tên', 'Ngành', 'Tên đề tài', 'GVHD'],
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
                            r.fullName,
                            r.major,
                            r.topicTitle,
                            r.mentorName,
                        ]),
                        emptyMessage: 'Chưa có sinh viên nào được phân công vào Hội đồng.',
                    }),
                    makeParagraph(
                        [makeRun(`Tổng số sinh viên: ${rows.length} sinh viên./.`, { size: 22, italics: true })],
                        { alignment: AlignmentType.RIGHT, spacing: { before: 120, after: 40 } },
                    ),
                ],
            },
        ],
    });

    return Packer.toBuffer(doc);
}

function buildRubricScoringTable(rubricVersion) {
    const headerRow = new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: [
            { label: 'STT', width: 8 },
            { label: 'Tiêu chí đánh giá', width: 64 },
            { label: 'Điểm tối đa', width: 14 },
            { label: 'Điểm chấm', width: 14 },
        ].map((col) => new TableCell({
            width: { size: col.width, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'E9EEF5' },
            margins: CELL_MARGINS,
            verticalAlign: VerticalAlign.CENTER,
            children: [
                makeParagraph([makeRun(col.label, { size: 22, bold: true })], {
                    alignment: AlignmentType.CENTER,
                    spacing: { before: 20, after: 20 },
                }),
            ],
        })),
    });

    const bodyRows = [];
    let totalMaxScore = 0;

    const categories = Array.isArray(rubricVersion?.categories) ? rubricVersion.categories : [];
    const hasCustomRubric = categories.some((cat) => Array.isArray(cat.criteria) && cat.criteria.length > 0);

    if (hasCustomRubric) {
        let criterionIndex = 0;
        for (const cat of categories) {
            const criteria = Array.isArray(cat.criteria) ? cat.criteria : [];
            if (criteria.length === 0) continue;

            // Category header row
            bodyRows.push(
                new TableRow({
                    cantSplit: true,
                    children: [
                        new TableCell({
                            columnSpan: 2,
                            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F5F7FA' },
                            margins: CELL_MARGINS,
                            children: [
                                makeParagraph(
                                    [makeRun(`${cat.code ? `${cat.code}. ` : ''}${cat.name}`, { size: 21, bold: true })],
                                    { spacing: { before: 20, after: 20 } },
                                ),
                            ],
                        }),
                        new TableCell({
                            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F5F7FA' },
                            margins: CELL_MARGINS,
                            children: [
                                makeParagraph(
                                    [makeRun(Number(cat.maxScore || 0).toFixed(2), { size: 21, bold: true })],
                                    { alignment: AlignmentType.CENTER, spacing: { before: 20, after: 20 } },
                                ),
                            ],
                        }),
                        new TableCell({
                            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F5F7FA' },
                            margins: CELL_MARGINS,
                            children: [makeParagraph([makeRun('', { size: 21 })], { spacing: { before: 20, after: 20 } })],
                        }),
                    ],
                }),
            );

            for (const crit of criteria) {
                criterionIndex += 1;
                const critMax = Number(crit.maxScore || 0);
                totalMaxScore += critMax;
                const labelText = crit.cloCode
                    ? `${crit.label} (${crit.cloCode})`
                    : crit.label;
                bodyRows.push(
                    new TableRow({
                        cantSplit: true,
                        children: [
                            new TableCell({
                                margins: CELL_MARGINS,
                                verticalAlign: VerticalAlign.CENTER,
                                children: [
                                    makeParagraph([makeRun(String(criterionIndex), { size: 21 })], {
                                        alignment: AlignmentType.CENTER,
                                        spacing: { before: 20, after: 20 },
                                    }),
                                ],
                            }),
                            new TableCell({
                                margins: CELL_MARGINS,
                                children: [
                                    makeParagraph([makeRun(labelText, { size: 21 })], {
                                        spacing: { before: 20, after: 20, line: 240 },
                                    }),
                                ],
                            }),
                            new TableCell({
                                margins: CELL_MARGINS,
                                verticalAlign: VerticalAlign.CENTER,
                                children: [
                                    makeParagraph([makeRun(critMax.toFixed(2), { size: 21 })], {
                                        alignment: AlignmentType.CENTER,
                                        spacing: { before: 20, after: 20 },
                                    }),
                                ],
                            }),
                            new TableCell({
                                margins: CELL_MARGINS,
                                verticalAlign: VerticalAlign.CENTER,
                                children: [makeParagraph([makeRun('', { size: 21 })], { spacing: { before: 20, after: 20 } })],
                            }),
                        ],
                    }),
                );
            }
        }
    } else {
        DEFAULT_STANDARD_RUBRIC.forEach((crit, idx) => {
            totalMaxScore += crit.maxScore;
            bodyRows.push(
                new TableRow({
                    cantSplit: true,
                    children: [
                        new TableCell({
                            margins: CELL_MARGINS,
                            verticalAlign: VerticalAlign.CENTER,
                            children: [
                                makeParagraph([makeRun(String(idx + 1), { size: 21 })], {
                                    alignment: AlignmentType.CENTER,
                                    spacing: { before: 20, after: 20 },
                                }),
                            ],
                        }),
                        new TableCell({
                            margins: CELL_MARGINS,
                            children: [
                                makeParagraph([makeRun(crit.label, { size: 21 })], {
                                    spacing: { before: 20, after: 20, line: 240 },
                                }),
                            ],
                        }),
                        new TableCell({
                            margins: CELL_MARGINS,
                            verticalAlign: VerticalAlign.CENTER,
                            children: [
                                makeParagraph([makeRun(crit.maxScore.toFixed(2), { size: 21 })], {
                                    alignment: AlignmentType.CENTER,
                                    spacing: { before: 20, after: 20 },
                                }),
                            ],
                        }),
                        new TableCell({
                            margins: CELL_MARGINS,
                            verticalAlign: VerticalAlign.CENTER,
                            children: [makeParagraph([makeRun('', { size: 21 })], { spacing: { before: 20, after: 20 } })],
                        }),
                    ],
                }),
            );
        });
    }

    const displayTotal = rubricVersion?.totalMaxScore != null && hasCustomRubric
        ? Number(rubricVersion.totalMaxScore)
        : totalMaxScore;

    // Total row
    bodyRows.push(
        new TableRow({
            cantSplit: true,
            children: [
                new TableCell({
                    columnSpan: 2,
                    shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'E9EEF5' },
                    margins: CELL_MARGINS,
                    children: [
                        makeParagraph([makeRun('TỔNG ĐIỂM', { size: 22, bold: true })], {
                            alignment: AlignmentType.CENTER,
                            spacing: { before: 20, after: 20 },
                        }),
                    ],
                }),
                new TableCell({
                    shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'E9EEF5' },
                    margins: CELL_MARGINS,
                    children: [
                        makeParagraph([makeRun(displayTotal.toFixed(2), { size: 22, bold: true })], {
                            alignment: AlignmentType.CENTER,
                            spacing: { before: 20, after: 20 },
                        }),
                    ],
                }),
                new TableCell({
                    shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'E9EEF5' },
                    margins: CELL_MARGINS,
                    children: [makeParagraph([makeRun('', { size: 22 })], { spacing: { before: 20, after: 20 } })],
                }),
            ],
        }),
    );

    return new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: THIN_BORDERS,
        rows: [headerRow, ...bodyRows],
    });
}

/**
 * File 02: Phiếu chấm Rubric trống (mỗi sinh viên 1 trang)
 */
async function buildBlankRubricSheetsDocx({ council, rubricVersion, registrations }) {
    const studentRows = extractStudentRows(registrations);
    const items = studentRows.length > 0
        ? studentRows
        : [{
            stt: 1,
            studentCode: '....................',
            fullName: '........................................',
            major: '..............................',
            topicTitle: '................................................................................',
            mentorName: '........................................',
        }];

    const dateParts = parseDateParts(council.defenseDate || new Date());
    const children = [];

    items.forEach((st, idx) => {
        children.push(
            ...buildInstituteHeader(
                'PHIẾU CHẤM ĐIỂM ĐỒ ÁN TỐT NGHIỆP',
                rubricVersion?.title
                    ? `Bộ tiêu chí: ${rubricVersion.title} (${rubricVersion.version || ''})`
                    : 'Thang điểm 10 — Dành cho Thành viên Hội đồng',
                { pageBreakBefore: idx > 0 },
            ),
            buildInfoLine('Hội đồng', `${council.name} (${council.semester?.name || '—'})`),
            buildInfoLine('Ngày / Địa điểm', `${formatDateTimeVi(council.defenseDate)} — ${council.location || '—'}`),
            buildInfoLine('Sinh viên thực hiện', `${st.fullName} (MSSV: ${st.studentCode}) — Ngành: ${st.major}`),
            buildInfoLine('Tên đề tài', st.topicTitle),
            buildInfoLine('Giảng viên hướng dẫn', st.mentorName),
            makeParagraph([], { spacing: { before: 60, after: 40 } }),
            buildRubricScoringTable(rubricVersion),
            makeParagraph(
                [makeRun('Nhận xét chung / Câu hỏi phản biện của Thành viên Hội đồng:', { size: 24, bold: true })],
                { spacing: { before: 140, after: 60 } },
            ),
            makeParagraph([makeRun('................................................................................................................................................', { size: 22 })], {
                spacing: { before: 40, after: 40 },
            }),
            makeParagraph([makeRun('................................................................................................................................................', { size: 22 })], {
                spacing: { before: 40, after: 40 },
            }),
            makeParagraph([makeRun('................................................................................................................................................', { size: 22 })], {
                spacing: { before: 40, after: 100 },
            }),
            new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                borders: NO_BORDERS,
                rows: [
                    new TableRow({
                        cantSplit: true,
                        children: [
                            new TableCell({
                                width: { size: 50, type: WidthType.PERCENTAGE },
                                borders: NO_BORDERS,
                                children: [makeParagraph([makeRun('')])],
                            }),
                            new TableCell({
                                width: { size: 50, type: WidthType.PERCENTAGE },
                                borders: NO_BORDERS,
                                children: [
                                    makeParagraph(
                                        [makeRun(`Bình Dương, ngày ${dateParts.day} tháng ${dateParts.month} năm ${dateParts.year}`, { size: 22, italics: true })],
                                        { alignment: AlignmentType.CENTER, spacing: { before: 40, after: 20 } },
                                    ),
                                    makeParagraph([makeRun('THÀNH VIÊN HỘI ĐỒNG', { size: 24, bold: true })], {
                                        alignment: AlignmentType.CENTER,
                                        spacing: { before: 0, after: 20 },
                                    }),
                                    makeParagraph([makeRun('(Ký và ghi rõ họ tên)', { size: 20, italics: true })], {
                                        alignment: AlignmentType.CENTER,
                                        spacing: { before: 0, after: 400 },
                                    }),
                                ],
                            }),
                        ],
                    }),
                ],
            }),
        );
    });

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

/**
 * File 03: Biên bản họp Hội đồng
 */
async function buildMeetingMinutesDocx({ council, members, registrations, meetingMinutes }) {
    const meetingDate = meetingMinutes?.meetingDate || council.defenseDate;
    const meetingLocation = meetingMinutes?.location || council.location || 'Chưa cập nhật';
    const studentRows = extractStudentRows(registrations);

    const chairMember = members.find((m) => m.roleInCouncil === 'CHAIRMAN');
    const secretaryMember = members.find((m) => m.roleInCouncil === 'SECRETARY');
    const chairName = meetingMinutes?.chairApprovedBy?.fullName
        || (chairMember?.lecturer ? formatAcademicName(chairMember.lecturer) : '');
    const secretaryName = meetingMinutes?.secretaryConfirmedBy?.fullName
        || (secretaryMember?.lecturer ? formatAcademicName(secretaryMember.lecturer) : '');

    const summaryLines = String(meetingMinutes?.summaryText || '').trim()
        ? String(meetingMinutes.summaryText).split(/\r?\n/)
        : [
            'Hội đồng tiến hành khai mạc, công bố quyết định thành lập Hội đồng và thể lệ chấm điểm.',
            'Các sinh viên lần lượt báo cáo kết quả thực hiện đề tài, trình bày sản phẩm và trả lời câu hỏi phản biện của Hội đồng.',
            '................................................................................................................................................',
            '................................................................................................................................................',
        ];

    const conclusionLines = String(meetingMinutes?.conclusionsText || '').trim()
        ? String(meetingMinutes.conclusionsText).split(/\r?\n/)
        : [
            'Hội đồng thống nhất kết quả đánh giá theo bảng điểm tổng hợp đính kèm và đề nghị các sinh viên hoàn thiện chỉnh sửa báo cáo theo góp ý (nếu có).',
            '................................................................................................................................................',
        ];

    const children = [
        ...buildInstituteHeader(
            'BIÊN BẢN HỌP HỘI ĐỒNG',
            `${council.name} — ${council.semester?.name || ''}`,
        ),
        buildInfoLine('Loại Hội đồng', COUNCIL_TYPE_LABELS[council.councilType] || council.councilType),
        buildInfoLine('Thời gian họp', formatDateTimeVi(meetingDate)),
        buildInfoLine('Địa điểm', meetingLocation),
        makeParagraph([makeRun('I. Thành phần tham dự', { size: 26, bold: true })], {
            spacing: { before: 140, after: 60 },
        }),
        buildStyledTable({
            headers: ['STT', 'Họ và tên', 'Đơn vị / Bộ môn', 'Vai trò trong HĐ'],
            columnWidths: [8, 36, 30, 26],
            alignments: [AlignmentType.CENTER, AlignmentType.LEFT, AlignmentType.LEFT, AlignmentType.LEFT],
            rows: members.map((m, idx) => [
                String(idx + 1),
                m.lecturer ? formatAcademicName(m.lecturer) : '—',
                m.lecturer?.department || '—',
                COUNCIL_ROLE_LABELS[m.roleInCouncil] || m.roleInCouncil || '—',
            ]),
            emptyMessage: 'Chưa có thành viên Hội đồng.',
        }),
        makeParagraph([makeRun('II. Diễn biến và nội dung phiên họp', { size: 26, bold: true })], {
            spacing: { before: 160, after: 60 },
        }),
        ...summaryLines
            .map((line) => String(line || '').trim())
            .filter(Boolean)
            .map((line) => makeParagraph([makeRun(line, { size: 24 })], {
                alignment: AlignmentType.JUSTIFIED,
                indent: { firstLine: 450 },
                spacing: { before: 40, after: 40, line: 260 },
            })),
        makeParagraph([makeRun('III. Danh sách và tóm tắt kết quả sinh viên', { size: 26, bold: true })], {
            spacing: { before: 160, after: 60 },
        }),
        buildStyledTable({
            headers: ['STT', 'MSSV', 'Họ và tên', 'Tên đề tài', 'Điểm / Ghi chú'],
            columnWidths: [6, 13, 21, 44, 16],
            alignments: [
                AlignmentType.CENTER,
                AlignmentType.CENTER,
                AlignmentType.LEFT,
                AlignmentType.LEFT,
                AlignmentType.CENTER,
            ],
            rows: studentRows.map((r) => [
                String(r.stt),
                r.studentCode,
                r.fullName,
                r.topicTitle,
                r.finalScore != null && Number.isFinite(Number(r.finalScore))
                    ? Number(r.finalScore).toFixed(1)
                    : '',
            ]),
            emptyMessage: 'Chưa có sinh viên trong Hội đồng.',
        }),
        makeParagraph([makeRun('IV. Kết luận của Hội đồng', { size: 26, bold: true })], {
            spacing: { before: 160, after: 60 },
        }),
        ...conclusionLines
            .map((line) => String(line || '').trim())
            .filter(Boolean)
            .map((line) => makeParagraph([makeRun(line, { size: 24 })], {
                alignment: AlignmentType.JUSTIFIED,
                indent: { firstLine: 450 },
                spacing: { before: 40, after: 40, line: 260 },
            })),
        makeParagraph(
            [makeRun('Biên bản kết thúc cùng ngày và được các thành viên Hội đồng thống nhất thông qua./.', { size: 24, italics: true })],
            { spacing: { before: 120, after: 160 } },
        ),
        new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: NO_BORDERS,
            rows: [
                new TableRow({
                    cantSplit: true,
                    children: [
                        new TableCell({
                            width: { size: 50, type: WidthType.PERCENTAGE },
                            borders: NO_BORDERS,
                            children: [
                                makeParagraph([makeRun('THƯ KÝ HỘI ĐỒNG', { size: 24, bold: true })], {
                                    alignment: AlignmentType.CENTER,
                                    spacing: { before: 0, after: 20 },
                                }),
                                makeParagraph([makeRun('(Ký và ghi rõ họ tên)', { size: 20, italics: true })], {
                                    alignment: AlignmentType.CENTER,
                                    spacing: { before: 0, after: 560 },
                                }),
                                ...(secretaryName
                                    ? [makeParagraph([makeRun(secretaryName, { size: 24, bold: true })], {
                                        alignment: AlignmentType.CENTER,
                                        spacing: { before: 80, after: 0 },
                                    })]
                                    : []),
                            ],
                        }),
                        new TableCell({
                            width: { size: 50, type: WidthType.PERCENTAGE },
                            borders: NO_BORDERS,
                            children: [
                                makeParagraph([makeRun('CHỦ TỊCH HỘI ĐỒNG', { size: 24, bold: true })], {
                                    alignment: AlignmentType.CENTER,
                                    spacing: { before: 0, after: 20 },
                                }),
                                makeParagraph([makeRun('(Ký và ghi rõ họ tên)', { size: 20, italics: true })], {
                                    alignment: AlignmentType.CENTER,
                                    spacing: { before: 0, after: 560 },
                                }),
                                ...(chairName
                                    ? [makeParagraph([makeRun(chairName, { size: 24, bold: true })], {
                                        alignment: AlignmentType.CENTER,
                                        spacing: { before: 80, after: 0 },
                                    })]
                                    : []),
                            ],
                        }),
                    ],
                }),
            ],
        }),
    ];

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

/**
 * File 04: Danh sách ký nhận thành viên Hội đồng (isActive: true)
 */
async function buildMemberSignOffDocx({ council, members, registrations }) {
    const activeMembers = members.filter((m) => m.isActive !== false);
    const totalStudents = registrations.length;
    const dateParts = parseDateParts(council.defenseDate || new Date());

    const doc = new Document({
        sections: [
            {
                properties: A4_PAGE_PROPERTIES,
                children: [
                    ...buildInstituteHeader(
                        'DANH SÁCH KÝ NHẬN THÀNH VIÊN HỘI ĐỒNG',
                        `${council.name} — ${council.semester?.name || ''}`,
                    ),
                    ...buildCouncilInfoBlock(council),
                    makeParagraph([], { spacing: { before: 80, after: 40 } }),
                    buildStyledTable({
                        headers: ['STT', 'Họ tên', 'Email / Đơn vị', 'Vai trò trong HĐ', 'Số SV phụ trách chấm', 'Ký nhận'],
                        columnWidths: [6, 22, 24, 18, 12, 18],
                        alignments: [
                            AlignmentType.CENTER,
                            AlignmentType.LEFT,
                            AlignmentType.LEFT,
                            AlignmentType.LEFT,
                            AlignmentType.CENTER,
                            AlignmentType.CENTER,
                        ],
                        rows: activeMembers.map((m, idx) => {
                            const lec = m.lecturer || {};
                            const emailOrDept = [lec.email, lec.department].filter(Boolean).join(' / ') || '—';
                            const assignedCount = m.isScoringMember ? totalStudents : 0;
                            return [
                                String(idx + 1),
                                formatAcademicName(lec) || lec.fullName || '—',
                                emailOrDept,
                                COUNCIL_ROLE_LABELS[m.roleInCouncil] || m.roleInCouncil || '—',
                                String(assignedCount),
                                '',
                            ];
                        }),
                        emptyMessage: 'Chưa có thành viên Hội đồng đang hoạt động.',
                    }),
                    makeParagraph(
                        [makeRun(`Tổng số thành viên Hội đồng: ${activeMembers.length} thành viên.`, { size: 22, italics: true })],
                        { alignment: AlignmentType.RIGHT, spacing: { before: 100, after: 140 } },
                    ),
                    makeParagraph(
                        [makeRun(`Bình Dương, ngày ${dateParts.day} tháng ${dateParts.month} năm ${dateParts.year}`, { size: 22, italics: true })],
                        { alignment: AlignmentType.RIGHT, spacing: { before: 40, after: 40 } },
                    ),
                ],
            },
        ],
    });

    return Packer.toBuffer(doc);
}

function packFilesIntoZipBuffer(entries) {
    return new Promise((resolve, reject) => {
        const archive = archiver('zip', { zlib: { level: 9 } });
        const chunks = [];

        archive.on('data', (chunk) => chunks.push(chunk));
        archive.on('warning', (err) => {
            if (err.code !== 'ENOENT') reject(err);
        });
        archive.on('error', reject);
        archive.on('end', () => resolve(Buffer.concat(chunks)));

        for (const entry of entries) {
            archive.append(entry.buffer, { name: entry.name });
        }

        archive.finalize();
    });
}

/**
 * Xây dựng gói hồ sơ bảo vệ (.zip) gồm 4 file Word (.docx) cho 1 Hội đồng.
 * @param {number|string} councilId
 * @param {object} [options] - { db? }
 * @returns {Promise<{ buffer: Buffer, fileName: string, contentDisposition: string, council: object }>}
 */
async function buildCouncilDefensePacketBuffer(councilId, options = {}) {
    const packetData = await loadCouncilPacketData(councilId, options);

    const [
        studentListBuf,
        blankRubricBuf,
        meetingMinutesBuf,
        memberSignOffBuf,
    ] = await Promise.all([
        buildStudentListDocx(packetData),
        buildBlankRubricSheetsDocx(packetData),
        buildMeetingMinutesDocx(packetData),
        buildMemberSignOffDocx(packetData),
    ]);

    const zipBuffer = await packFilesIntoZipBuffer([
        { name: '01_Danh_sach_SV_bao_ve.docx', buffer: studentListBuf },
        { name: '02_Phieu_cham_Rubric_trong.docx', buffer: blankRubricBuf },
        { name: '03_Bien_ban_hop_Hoi_dong.docx', buffer: meetingMinutesBuf },
        { name: '04_Danh_sach_ky_nhan_Hoi_dong.docx', buffer: memberSignOffBuf },
    ]);

    const councilSlug = sanitizeFileSegment(packetData.council.name, `HoiDong_${packetData.council.id}`);
    const fileName = `HoSo_${councilSlug}.zip`;
    const contentDisposition = buildContentDisposition(fileName, fileName);

    return {
        buffer: zipBuffer,
        fileName,
        contentDisposition,
        council: packetData.council,
    };
}

module.exports = {
    buildCouncilDefensePacketBuffer,
    buildStudentListDocx,
    buildBlankRubricSheetsDocx,
    buildMeetingMinutesDocx,
    buildMemberSignOffDocx,
    loadCouncilPacketData,
};
