const ExcelJS = require('exceljs');

const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

function sanitizeExcelCell(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    const str = String(value);
    if (!str) return '';
    return FORMULA_PREFIX_REGEX.test(str) ? `'${str}` : str;
}

function sanitizeDownloadFileName(rawName, fallbackName = 'export.xlsx') {
    const cleaned = String(rawName || '')
        .replace(/[\r\n"\\/:*?<>|]/g, '_')
        .trim();
    return cleaned || fallbackName;
}

async function sendWorkbookAsResponse(res, workbook, rawFileName) {
    const safeFileName = sanitizeDownloadFileName(rawFileName, 'export.xlsx');
    res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeFileName}"`,
    );
    const buffer = await workbook.xlsx.writeBuffer();
    return res.status(200).send(Buffer.from(buffer));
}

function buildStyledSheet(workbook, sheetName, columns, rows) {
    const sheet = workbook.addWorksheet(sheetName);
    sheet.columns = columns.map((col) => ({
        header: col.header,
        key: col.key,
        width: col.width || 18,
    }));

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FF0F172A' } };
    headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF1F5F9' },
    };
    headerRow.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    headerRow.height = 24;

    rows.forEach((row) => {
        const sanitizedRow = {};
        for (const col of columns) {
            sanitizedRow[col.key] = sanitizeExcelCell(row[col.key]);
        }
        sheet.addRow(sanitizedRow);
    });

    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    return sheet;
}

module.exports = {
    ExcelJS,
    sanitizeExcelCell,
    sanitizeDownloadFileName,
    sendWorkbookAsResponse,
    buildStyledSheet,
};

