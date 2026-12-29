import React, { useState, useMemo } from 'react';
import { Modal, Button, Radio, Table, Tag, Tooltip, message, Select, Input, InputNumber, Form } from 'antd';
import {
    CloudUploadOutlined,
    FileExcelOutlined,
    DownloadOutlined,
    CheckCircleOutlined,
    CloseCircleOutlined,
    ReloadOutlined,
    InfoCircleOutlined,
    EditOutlined,
    ExportOutlined,
} from '@ant-design/icons';
import * as XLSX from 'xlsx';
import {
    CANONICAL_STUDENT_COLUMNS,
    STUDENT_SAMPLE_ROWS,
    normalizeGender,
    parseAndValidateDateOfBirth,
    validateStudentRow,
} from '../../utils/studentImportHelper';
import { LECTURER_DEPARTMENT_OPTIONS } from '../../constants/academicUnits';
import { sanitizeExcelRow } from '../../utils/excelSanitizer';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ExcelImportModal({
    open,
    onCancel,
    onSuccess,
    type = 'STUDENT', // 'STUDENT' | 'LECTURER' | 'PROJECT_ENROLLMENT' | 'LECTURER_ASSIGNMENT'
    semesters = [],
    catalogs = [],
    lecturers = [],
    defaultSemesterId = null,
    defaultCatalogId = null,
    onDownloadTemplate,
    onExecuteImport,
}) {
    const [userRole, setUserRole] = useState(type === 'LECTURER' ? 'LECTURER' : 'STUDENT');

    React.useEffect(() => {
        if (type !== 'PROJECT_ENROLLMENT' && type !== 'LECTURER_ASSIGNMENT') {
            setUserRole(type === 'LECTURER' ? 'LECTURER' : 'STUDENT');
        }
    }, [type, open]);

    const effectiveType = (type === 'PROJECT_ENROLLMENT' || type === 'LECTURER_ASSIGNMENT') ? type : userRole;

    const [fileList, setFileList] = useState([]);
    const [parsedRows, setParsedRows] = useState([]);
    const [loading, setLoading] = useState(false);
    const [filterTab, setFilterTab] = useState('ALL'); // 'ALL' | 'VALID' | 'ERROR'
    const [onDuplicate, setOnDuplicate] = useState('SKIP');
    const [isDragging, setIsDragging] = useState(false);

    // Dành cho PROJECT_ENROLLMENT & LECTURER_ASSIGNMENT
    const [selectedSemesterId, setSelectedSemesterId] = useState(defaultSemesterId || semesters[0]?.id || null);
    const [selectedCatalogId, setSelectedCatalogId] = useState(defaultCatalogId || catalogs[0]?.id || null);
    const [batchId, setBatchId] = useState('');

    React.useEffect(() => {
        if (defaultSemesterId) setSelectedSemesterId(defaultSemesterId);
        if (defaultCatalogId) setSelectedCatalogId(defaultCatalogId);
    }, [defaultSemesterId, defaultCatalogId, open]);

    // Sửa nhanh dòng lỗi (Quick Fix Modal)
    const [editingRow, setEditingRow] = useState(null);
    const [editForm] = Form.useForm();

    const resetState = () => {
        setFileList([]);
        setParsedRows([]);
        setFilterTab('ALL');
        setLoading(false);
        setEditingRow(null);
    };

    const handleRoleChange = (newRole) => {
        if (newRole === userRole) return;
        setUserRole(newRole);
        resetState();
    };

    const handleClose = () => {
        resetState();
        onCancel();
    };

    // Tiêu đề modal
    const modalTitle = useMemo(() => {
        if (effectiveType === 'STUDENT') return 'Import Danh sách Sinh viên từ Excel';
        if (effectiveType === 'LECTURER') return 'Import Danh sách Giảng viên từ Excel';
        if (effectiveType === 'LECTURER_ASSIGNMENT') return 'Gán Giảng viên vào Đợt Đồ án từ Excel';
        return 'Gán Sinh viên Môn Đồ Án từ Excel';
    }, [effectiveType]);

    // Validate 1 row độc lập
    const validateRow = (row, seenCodes = new Set(), seenEmails = new Set()) => {
        if (effectiveType === 'STUDENT') {
            return validateStudentRow(row, seenCodes, seenEmails);
        }

        if (effectiveType === 'LECTURER_ASSIGNMENT') {
            const errors = [];
            const code = String(row.code || '').trim().toUpperCase();
            const plannedQuota = Number(row.plannedQuota) || 10;
            if (!code) {
                errors.push('Thiếu mã giảng viên');
            } else if (seenCodes.has(code)) {
                errors.push('Mã giảng viên bị trùng trong file');
            } else if (lecturers.length > 0 && !lecturers.some((l) => l.code?.toLowerCase() === code.toLowerCase())) {
                errors.push('Mã GV không tồn tại trong hệ thống');
            }
            if (plannedQuota < 1 || plannedQuota > 10) {
                errors.push('Chỉ tiêu phải từ 1 đến 10');
            }
            return errors;
        }

        const errors = [];
        const code = String(row.code || '').trim().toUpperCase();
        const fullName = String(row.fullName || '').trim();
        const email = String(row.email || '').trim().toLowerCase();

        if (!code) {
            errors.push('Thiếu mã số');
        } else if (seenCodes.has(code)) {
            errors.push('Mã số bị trùng trong file');
        }

        if (effectiveType === 'LECTURER') {
            if (!fullName) {
                errors.push('Thiếu họ và tên');
            }
            if (!email) {
                errors.push('Thiếu email');
            } else if (!EMAIL_REGEX.test(email)) {
                errors.push('Email không đúng định dạng');
            } else if (seenEmails.has(email)) {
                errors.push('Email bị trùng trong file');
            }
        }

        return errors;
    };

    // Hàm đọc và validate buffer file Excel
    const processExcelData = (dataBuffer) => {
        try {
            const data = new Uint8Array(dataBuffer);
            const workbook = XLSX.read(data, { type: 'array' });
            const firstSheetName = workbook.SheetNames[0];
            if (!firstSheetName) {
                message.error('Tệp Excel không có trang tính nào.');
                return;
            }

            const worksheet = workbook.Sheets[firstSheetName];
            const rawData = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

            if (!rawData || rawData.length === 0) {
                message.warning('File Excel rỗng, không tìm thấy dữ liệu.');
                return;
            }

            const seenCodes = new Set();
            const seenEmails = new Set();

            const processed = rawData.map((row, idx) => {
                const rowNumber = idx + 1;

                if (effectiveType === 'STUDENT') {
                    const code = String(
                        row['MSSV (*)'] ||
                        row['MSSV'] ||
                        row['Mã SV (*)'] ||
                        row['Mã SV'] ||
                        row['Mã số'] ||
                        row.code ||
                        row.studentCode ||
                        ''
                    ).trim().toUpperCase();

                    const fullName = String(
                        row['Họ và tên (*)'] ||
                        row['Họ và tên'] ||
                        row['Họ tên'] ||
                        row['Tên SV'] ||
                        row.fullName ||
                        ''
                    ).trim();

                    const rawGender = row['Giới tính (*)'] || row['Giới tính'] || row.gender || row.gioiTinh || '';
                    const gender = normalizeGender(String(rawGender)) || String(rawGender).trim();

                    const rawDob = row['Ngày sinh (*)'] !== undefined
                        ? row['Ngày sinh (*)']
                        : row['Ngày sinh'] !== undefined
                        ? row['Ngày sinh']
                        : row['Năm sinh (*)'] !== undefined
                        ? row['Năm sinh (*)']
                        : row['Năm sinh'] !== undefined
                        ? row['Năm sinh']
                        : row.dateOfBirth !== undefined
                        ? row.dateOfBirth
                        : row.ngaySinh !== undefined
                        ? row.ngaySinh
                        : row.birthYear !== undefined
                        ? row.birthYear
                        : row.dob;
                    const dobResult = parseAndValidateDateOfBirth(rawDob);
                    const dateOfBirth = dobResult.formatted || (rawDob ? String(rawDob).trim() : '');

                    const phone = String(
                        row['Số điện thoại (*)'] ||
                        row['Số điện thoại'] ||
                        row['SĐT'] ||
                        row.phone ||
                        ''
                    ).trim();

                    const className = String(
                        row['Lớp (*)'] ||
                        row['Lớp'] ||
                        row.className ||
                        row.lop ||
                        ''
                    ).trim();

                    const email = String(
                        row['Email (*)'] ||
                        row['Email'] ||
                        row.email ||
                        ''
                    ).trim().toLowerCase();

                    const major = String(
                        row['Ngành (*)'] ||
                        row['Ngành'] ||
                        row.major ||
                        row.nganh ||
                        ''
                    ).trim();

                    const academicYear = String(
                        row['Khóa'] ||
                        row['Khóa (*)'] ||
                        row['Khóa đào tạo'] ||
                        row['Niên khóa'] ||
                        row.academicYear ||
                        row.khoa ||
                        ''
                    ).trim();

                    const studentObj = {
                        code,
                        fullName,
                        gender,
                        dateOfBirth,
                        phone,
                        className,
                        email,
                        major,
                        academicYear,
                    };

                    const errors = validateStudentRow(studentObj, seenCodes, seenEmails);

                    if (code) seenCodes.add(code);
                    if (email) seenEmails.add(email);

                    return {
                        key: `row-${idx}`,
                        rowNumber,
                        ...studentObj,
                        isValid: errors.length === 0,
                        errors,
                    };
                }

                if (effectiveType === 'LECTURER_ASSIGNMENT') {
                    const errors = [];
                    const lecturerCode = String(
                        row['Mã Giảng Viên'] ||
                        row['Mã GV'] ||
                        row['Mã giảng viên'] ||
                        row['Mã số'] ||
                        row.lecturerCode ||
                        row.code ||
                        ''
                    ).trim();

                    const lecturerName = String(
                        row['Họ Và Tên (Tham khảo)'] ||
                        row['Họ Và Tên'] ||
                        row['Họ và tên'] ||
                        row['Tên giảng viên'] ||
                        row.fullName ||
                        ''
                    ).trim();

                    const catalogCode = String(
                        row['Mã Loại Đồ Án'] ||
                        row['Mã loại đồ án'] ||
                        row['Loại đồ án'] ||
                        row.catalogCode ||
                        ''
                    ).trim();

                    const rawQuota =
                        row['Chỉ Tiêu Hướng Dẫn (1-10)'] ||
                        row['Chỉ Tiêu Hướng Dẫn'] ||
                        row['Chỉ tiêu hướng dẫn'] ||
                        row['Chỉ tiêu'] ||
                        row.plannedQuota ||
                        row.quota ||
                        10;
                    const plannedQuota = Number(rawQuota) || 10;

                    const matchedLecturer = lecturers.find(
                        (l) => l.code?.toLowerCase() === lecturerCode.toLowerCase()
                    );
                    const matchedCatalog =
                        catalogs.find((c) => c.code?.toLowerCase() === catalogCode.toLowerCase()) ||
                        catalogs.find((c) => c.id === selectedCatalogId) ||
                        catalogs[0];

                    if (!lecturerCode) {
                        errors.push('Thiếu mã giảng viên');
                    } else if (seenCodes.has(lecturerCode.toUpperCase())) {
                        errors.push('Mã GV bị trùng trong file');
                    } else {
                        seenCodes.add(lecturerCode.toUpperCase());
                    }

                    if (lecturers.length > 0 && lecturerCode && !matchedLecturer) {
                        errors.push('Mã GV không tồn tại trong hệ thống');
                    }

                    if (plannedQuota < 1 || plannedQuota > 10) {
                        errors.push('Chỉ tiêu phải từ 1 đến 10');
                    }

                    return {
                        key: `row-${idx}`,
                        rowNumber,
                        code: lecturerCode,
                        fullName: matchedLecturer?.fullName || lecturerName || '—',
                        lecturerId: matchedLecturer?.id,
                        projectCatalogId: matchedCatalog?.id,
                        catalogName: matchedCatalog?.name || catalogCode || '—',
                        plannedQuota,
                        isValid: errors.length === 0,
                        errors,
                    };
                }

                // Chuẩn hóa tên cột cho Giảng viên / Project Enrollment
                const errors = [];
                const code = String(
                    row['Mã SV (*)'] ||
                    row['Mã GV (*)'] ||
                    row['Mã SV'] ||
                    row['Mã GV'] ||
                    row['Mã số'] ||
                    row['MSSV'] ||
                    row['MSGV'] ||
                    row.code ||
                    row.studentCode ||
                    ''
                ).trim().toUpperCase();

                const fullName = String(
                    row['Họ và tên (*)'] ||
                    row['Họ và tên'] ||
                    row['Họ tên'] ||
                    row['Tên SV'] ||
                    row['Tên GV'] ||
                    row.fullName ||
                    ''
                ).trim();

                const email = String(
                    row['Email (*)'] ||
                    row['Email'] ||
                    row.email ||
                    ''
                ).trim().toLowerCase();

                const phone = String(row['Số điện thoại'] || row['SĐT'] || row.phone || '').trim();
                const department = String(row['Bộ môn / Khoa'] || row['Bộ môn'] || row['Khoa'] || row.department || '')
                    .replace(/^Bộ môn\s+/i, '')
                    .trim();
                const rawTitle = String(row['Học vị (*)'] || row['Học vị'] || row['Học hàm'] || row.academicTitle || '').trim();
                let academicTitle = rawTitle;
                const upperTitle = rawTitle.toUpperCase();
                if (upperTitle.includes('PHO_GIAO_SU') || upperTitle.includes('PHÓ GIÁO SƯ') || upperTitle === 'PGS' || upperTitle === 'PGS.') {
                    academicTitle = 'PHO_GIAO_SU';
                } else if (upperTitle.includes('GIAO_SU') || upperTitle.includes('GIÁO SƯ') || upperTitle === 'GS' || upperTitle === 'GS.') {
                    academicTitle = 'GIAO_SU';
                } else if (upperTitle.includes('TIEN_SI') || upperTitle.includes('TIẾN SĨ') || upperTitle === 'TS' || upperTitle === 'TS.') {
                    academicTitle = 'TIEN_SI';
                } else if (upperTitle.includes('THAC_SI') || upperTitle.includes('THẠC SĨ') || upperTitle === 'THS' || upperTitle === 'THS.') {
                    academicTitle = 'THAC_SI';
                }
                const quota = row['Chỉ tiêu hướng dẫn tối đa'] || row['Chỉ tiêu hướng dẫn'] || row['SV Tối Đa (Quota)'] || row.maxStudents || null;
                const rawExpertise = row['Chuyên môn (*)'] || row['Chuyên môn'] || row['Lĩnh vực chuyên môn'] || row.expertiseAreas || '';
                const expertiseAreas = Array.isArray(rawExpertise)
                    ? rawExpertise.map((v) => String(v).trim()).filter(Boolean).join(', ')
                    : String(rawExpertise || '').trim();
                const note = String(row['Ghi chú'] || row.note || '').trim();

                // Validation Rules cho LECTURER / PROJECT_ENROLLMENT
                if (!code) {
                    errors.push('Thiếu mã số');
                } else if (seenCodes.has(code)) {
                    errors.push('Mã số bị trùng trong file');
                } else {
                    seenCodes.add(code);
                }

                if (effectiveType === 'LECTURER') {
                    if (!fullName) {
                        errors.push('Thiếu họ và tên');
                    }

                    if (!email) {
                        errors.push('Thiếu email');
                    } else if (!EMAIL_REGEX.test(email)) {
                        errors.push('Email không đúng định dạng');
                    } else if (seenEmails.has(email)) {
                        errors.push('Email bị trùng trong file');
                    } else {
                        seenEmails.add(email);
                    }
                }

                return {
                    key: `row-${idx}`,
                    rowNumber,
                    code,
                    fullName,
                    email,
                    phone,
                    department,
                    academicTitle,
                    expertiseAreas,
                    quota,
                    note,
                    isValid: errors.length === 0,
                    errors,
                };
            });

            setParsedRows(processed);
            message.success(`Đã phân tích thành công ${processed.length} dòng dữ liệu.`);
        } catch (err) {
            console.error('Excel parse error:', err);
            message.error('Không thể đọc file Excel. Vui lòng kiểm tra định dạng file.');
        }
    };

    // Xử lý kéo thả file
    const handleFileDrop = (e) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (!file) return;
        setFileList([file]);
        const reader = new FileReader();
        reader.onload = (evt) => processExcelData(evt.target.result);
        reader.readAsArrayBuffer(file);
    };

    // Xử lý chọn file thông thường
    const handleFileChange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setFileList([file]);
        const reader = new FileReader();
        reader.onload = (evt) => processExcelData(evt.target.result);
        reader.readAsArrayBuffer(file);
    };

    // Tự động tạo file mẫu Excel phía client
    const handleDownloadClientTemplate = () => {
        if (onDownloadTemplate) {
            onDownloadTemplate(effectiveType);
            return;
        }

        const wb = XLSX.utils.book_new();
        let sampleData = [];
        let sheetName = 'Du_Lieu_Mau';
        let colWidths = [];

        if (effectiveType === 'STUDENT') {
            sheetName = 'Mau_Sinh_Vien';
            sampleData = STUDENT_SAMPLE_ROWS;
            colWidths = [
                { wch: 16 }, // MSSV (*)
                { wch: 26 }, // Họ và tên (*)
                { wch: 14 }, // Giới tính (*)
                { wch: 16 }, // Ngày sinh (*)
                { wch: 16 }, // Số điện thoại (*)
                { wch: 16 }, // Lớp (*)
                { wch: 34 }, // Email (*)
                { wch: 26 }, // Ngành (*)
            ];
        } else if (effectiveType === 'LECTURER') {
            sheetName = 'Mau_Giang_Vien';
            sampleData = [
                {
                    'Mã GV (*)': 'GV001234',
                    'Họ và tên (*)': 'TS. Lê Hoàng Nam',
                    'Email (*)': 'namlh@tdmu.edu.vn',
                    'Số điện thoại': '0912345678',
                    'Bộ môn / Khoa': 'Khoa học Máy tính',
                    'Học vị (*)': 'TIEN_SI',
                    'Ghi chú': 'Hướng nghiên cứu AI & Cloud',
                },
                {
                    'Mã GV (*)': 'GV001235',
                    'Họ và tên (*)': 'ThS. Phạm Thu Trang',
                    'Email (*)': 'trangpt@tdmu.edu.vn',
                    'Số điện thoại': '0918765432',
                    'Bộ môn / Khoa': 'Mạng & An ninh Thông tin',
                    'Học vị (*)': 'THAC_SI',
                    'Ghi chú': 'Hướng nghiên cứu An ninh Mạng',
                },
            ];
            colWidths = [
                { wch: 16 },
                { wch: 26 },
                { wch: 30 },
                { wch: 16 },
                { wch: 28 },
                { wch: 16 },
                { wch: 30 },
            ];
        } else if (effectiveType === 'LECTURER_ASSIGNMENT') {
            sheetName = 'Mau_Phan_Cong_GV';
            sampleData = [
                {
                    'Mã Giảng Viên': 'GV001',
                    'Họ Và Tên (Tham khảo)': 'Nguyễn Văn A',
                    'Mã Loại Đồ Án': catalogs[0]?.code || 'DATN',
                    'Chỉ Tiêu Hướng Dẫn (1-10)': 10,
                },
                {
                    'Mã Giảng Viên': 'GV002',
                    'Họ Và Tên (Tham khảo)': 'Trần Thị B',
                    'Mã Loại Đồ Án': catalogs[0]?.code || 'DATN',
                    'Chỉ Tiêu Hướng Dẫn (1-10)': 8,
                },
            ];
            colWidths = [{ wch: 18 }, { wch: 28 }, { wch: 18 }, { wch: 26 }];
        } else {
            sampleData = [
                {
                    'Mã SV (*)': 'SV2026001',
                    'Ghi chú': 'Lớp D20CNTT01',
                },
                {
                    'Mã SV (*)': 'SV2026002',
                    'Ghi chú': 'Lớp D20CNTT02',
                },
            ];
            colWidths = [{ wch: 16 }, { wch: 24 }];
        }

        const ws = XLSX.utils.json_to_sheet(sampleData, { header: effectiveType === 'STUDENT' ? CANONICAL_STUDENT_COLUMNS : undefined });
        if (colWidths.length > 0) {
            ws['!cols'] = colWidths;
        }
        XLSX.utils.book_append_sheet(wb, ws, sheetName);

        // Xuất file
        const filename = effectiveType === 'STUDENT'
            ? 'Mau_Import_Sinh_Vien.xlsx'
            : effectiveType === 'LECTURER'
            ? 'Mau_Import_Giang_Vien.xlsx'
            : effectiveType === 'LECTURER_ASSIGNMENT'
            ? 'Mau_Phan_Cong_Giang_Vien.xlsx'
            : 'Mau_Gan_Lop_Do_An.xlsx';

        XLSX.writeFile(wb, filename);
        message.success(`Đã tạo và tải xuống file mẫu "${filename}"`);
    };

    // Xuất các dòng bị lỗi thành file Excel để gửi sửa
    const handleExportErrorRows = () => {
        const errorRows = parsedRows.filter((r) => !r.isValid);
        if (errorRows.length === 0) {
            message.info('Không có dòng lỗi nào để xuất.');
            return;
        }

        const wb = XLSX.utils.book_new();

        if (effectiveType === 'STUDENT') {
            const exportData = errorRows.map((r) => ({
                'Dòng trong file': r.rowNumber,
                'MSSV (*)': r.code,
                'Họ và tên (*)': r.fullName,
                'Giới tính (*)': r.gender,
                'Ngày sinh (*)': r.dateOfBirth,
                'Số điện thoại (*)': r.phone,
                'Lớp (*)': r.className,
                'Email (*)': r.email,
                'Ngành (*)': r.major,
                'Chi tiết lỗi': r.errors.join('; '),
            }));

            const ws = XLSX.utils.json_to_sheet(exportData.map((r) => sanitizeExcelRow(r)));
            ws['!cols'] = [
                { wch: 16 },
                { wch: 16 },
                { wch: 26 },
                { wch: 14 },
                { wch: 16 },
                { wch: 16 },
                { wch: 16 },
                { wch: 34 },
                { wch: 26 },
                { wch: 40 },
            ];
            XLSX.utils.book_append_sheet(wb, ws, 'Dong_Sinh_Vien_Loi');
        } else {
            const exportData = errorRows.map((r) => ({
                'Dòng trong file': r.rowNumber,
                'Mã số': r.code,
                'Họ và tên': r.fullName,
                'Email': r.email,
                'Số điện thoại': r.phone,
                'Bộ môn / Khoa': r.department,
                'Ghi chú': r.note,
                'Chi tiết lỗi': r.errors.join('; '),
            }));

            const ws = XLSX.utils.json_to_sheet(exportData.map((r) => sanitizeExcelRow(r)));
            XLSX.utils.book_append_sheet(wb, ws, 'Dong_Bi_Loi');
        }

        XLSX.writeFile(wb, `Danh_sach_dong_loi_${Date.now()}.xlsx`);
        message.success(`Đã xuất ${errorRows.length} dòng lỗi ra file Excel.`);
    };

    // Mở modal sửa nhanh 1 dòng
    const handleOpenEdit = (record) => {
        setEditingRow(record);
        editForm.setFieldsValue({
            code: record.code,
            fullName: record.fullName,
            gender: record.gender,
            dateOfBirth: record.dateOfBirth,
            phone: record.phone,
            className: record.className,
            email: record.email,
            major: record.major,
            department: record.department,
            academicTitle: record.academicTitle,
            expertiseAreas: record.expertiseAreas || '',
            plannedQuota: record.plannedQuota || 10,
            note: record.note,
        });
    };

    // Lưu sửa nhanh
    const handleSaveEdit = (values) => {
        if (!editingRow) return;

        const updatedRows = parsedRows.map((r) => {
            if (r.key === editingRow.key) {
                const updatedItem = {
                    ...r,
                    code: String(values.code || '').trim().toUpperCase(),
                    fullName: String(values.fullName || '').trim(),
                    gender: values.gender ? (normalizeGender(values.gender) || values.gender) : '',
                    dateOfBirth: String(values.dateOfBirth || '').trim(),
                    phone: String(values.phone || '').trim(),
                    className: String(values.className || '').trim(),
                    email: String(values.email || '').trim().toLowerCase(),
                    major: String(values.major || '').trim(),
                    department: String(values.department || '').trim(),
                    academicTitle: String(values.academicTitle || '').trim(),
                    expertiseAreas: String(values.expertiseAreas || '').trim(),
                    plannedQuota: Number(values.plannedQuota) || r.plannedQuota || 10,
                    note: String(values.note || '').trim(),
                };

                // Re-validate row without counting itself as a duplicate
                const otherCodes = new Set(parsedRows.filter((x) => x.key !== r.key && x.code).map((x) => x.code));
                const otherEmails = new Set(parsedRows.filter((x) => x.key !== r.key && x.email).map((x) => x.email));
                const errors = validateRow(updatedItem, otherCodes, otherEmails);

                return {
                    ...updatedItem,
                    isValid: errors.length === 0,
                    errors,
                };
            }
            return r;
        });

        setParsedRows(updatedRows);
        setEditingRow(null);
        message.success(`Đã cập nhật dòng số ${editingRow.rowNumber}.`);
    };

    // Lọc dòng hiển thị
    const filteredRows = useMemo(() => {
        if (filterTab === 'VALID') return parsedRows.filter((r) => r.isValid);
        if (filterTab === 'ERROR') return parsedRows.filter((r) => !r.isValid);
        return parsedRows;
    }, [parsedRows, filterTab]);

    const stats = useMemo(() => {
        const total = parsedRows.length;
        const valid = parsedRows.filter((r) => r.isValid).length;
        const error = total - valid;
        return { total, valid, error };
    }, [parsedRows]);

    // Thực hiện Import
    const handleSubmit = async () => {
        if (stats.error > 0) {
            message.error(`Còn ${stats.error} dòng bị lỗi. Vui lòng sửa hết trước khi import.`);
            return;
        }

        const validRows = parsedRows.filter((r) => r.isValid);
        if (validRows.length === 0) {
            message.warning('Không có dòng dữ liệu hợp lệ nào để import.');
            return;
        }

        if (effectiveType === 'PROJECT_ENROLLMENT' || effectiveType === 'LECTURER_ASSIGNMENT') {
            if (!selectedSemesterId || !selectedCatalogId) {
                message.error('Vui lòng chọn Học kỳ và Loại đồ án.');
                return;
            }
        }

        try {
            setLoading(true);
            let payload;

            if (effectiveType === 'PROJECT_ENROLLMENT') {
                payload = {
                    semesterId: selectedSemesterId,
                    projectCatalogId: selectedCatalogId,
                    importBatchId: batchId.trim() || undefined,
                    items: validRows.map((r) => ({
                        studentCode: r.code,
                        note: r.note,
                    })),
                };
            } else if (effectiveType === 'LECTURER_ASSIGNMENT') {
                payload = {
                    semesterId: selectedSemesterId,
                    projectCatalogId: selectedCatalogId,
                    items: validRows.map((r) => ({
                        lecturerId: r.lecturerId,
                        semesterId: Number(selectedSemesterId),
                        projectCatalogId: r.projectCatalogId || Number(selectedCatalogId),
                        plannedQuota: r.plannedQuota || 10,
                        status: 'ACTIVE',
                    })),
                };
            } else if (effectiveType === 'STUDENT') {
                payload = {
                    role: 'STUDENT',
                    onDuplicate,
                    items: validRows.map((r) => ({
                        code: r.code,
                        fullName: r.fullName,
                        gender: r.gender,
                        dateOfBirth: r.dateOfBirth,
                        phone: r.phone,
                        className: r.className,
                        email: r.email,
                        major: r.major,
                        ...(r.academicYear ? { academicYear: r.academicYear } : {}),
                    })),
                };
            } else {
                payload = {
                    role: effectiveType,
                    onDuplicate,
                    items: validRows.map((r) => ({
                        code: r.code,
                        fullName: r.fullName,
                        email: r.email,
                        phone: r.phone || null,
                        department: r.department || null,
                        academicTitle: r.academicTitle || null,
                        expertiseAreas: r.expertiseAreas || '',
                    })),
                };
            }

            const res = await onExecuteImport(payload);
            if (res?.success) {
                message.success(res.message || 'Import dữ liệu thành công!');
                handleClose();
                if (onSuccess) onSuccess();
            } else {
                message.error(res?.message || 'Import thất bại.');
            }
        } catch (error) {
            message.error(error?.message || 'Đã có lỗi xảy ra trong quá trình import.');
        } finally {
            setLoading(false);
        }
    };

    // Columns cho Table Preview
    const columns = useMemo(() => {
        const base = [
            {
                title: 'Dòng',
                dataIndex: 'rowNumber',
                key: 'rowNumber',
                width: 60,
                align: 'center',
                render: (val) => <span className="text-slate-600 font-mono text-xs font-semibold">{val}</span>,
            },
            {
                title: 'Trạng thái',
                dataIndex: 'isValid',
                key: 'isValid',
                width: 105,
                render: (isValid, record) =>
                    isValid ? (
                        <Tag color="success" icon={<CheckCircleOutlined />}>
                            Hợp lệ
                        </Tag>
                    ) : (
                        <Tooltip title={record.errors.join('; ')}>
                            <Tag color="error" icon={<CloseCircleOutlined />} className="cursor-help">
                                Lỗi ({record.errors.length})
                            </Tag>
                        </Tooltip>
                    ),
            },
            {
                title: effectiveType === 'STUDENT' ? 'MSSV' : 'Mã số',
                dataIndex: 'code',
                key: 'code',
                width: 120,
                render: (code) => (
                    <code className="text-xs bg-slate-100 text-slate-800 px-1.5 py-0.5 rounded font-mono font-bold">
                        {code || '(Trống)'}
                    </code>
                ),
            },
        ];

        if (effectiveType === 'STUDENT') {
            base.push(
                {
                    title: 'Họ và tên',
                    dataIndex: 'fullName',
                    key: 'fullName',
                    width: 160,
                    render: (name) => <span className="font-medium text-slate-800 text-xs">{name || '—'}</span>,
                },
                {
                    title: 'Giới tính',
                    dataIndex: 'gender',
                    key: 'gender',
                    width: 90,
                    render: (g) => <span className="text-slate-700 text-xs">{g || '—'}</span>,
                },
                {
                    title: 'Ngày sinh',
                    dataIndex: 'dateOfBirth',
                    key: 'dateOfBirth',
                    width: 110,
                    render: (dob) => <span className="text-slate-700 text-xs font-mono">{dob || '—'}</span>,
                },
                {
                    title: 'Số điện thoại',
                    dataIndex: 'phone',
                    key: 'phone',
                    width: 120,
                    render: (p) => <span className="text-slate-700 text-xs font-mono">{p || '—'}</span>,
                },
                {
                    title: 'Lớp',
                    dataIndex: 'className',
                    key: 'className',
                    width: 110,
                    render: (c) => <Tag color="cyan" className="text-xs">{c || '—'}</Tag>,
                },
                {
                    title: 'Email',
                    dataIndex: 'email',
                    key: 'email',
                    width: 190,
                    render: (email) => <span className="text-slate-600 text-xs font-mono">{email || '—'}</span>,
                },
                {
                    title: 'Ngành',
                    dataIndex: 'major',
                    key: 'major',
                    width: 160,
                    render: (m) => <span className="text-slate-700 text-xs">{m || '—'}</span>,
                },
                {
                    title: 'Khóa',
                    dataIndex: 'academicYear',
                    key: 'academicYear',
                    width: 120,
                    render: (ay) => <span className="text-slate-700 text-xs font-mono">{ay || '—'}</span>,
                }
            );
        } else if (effectiveType === 'LECTURER') {
            base.push(
                {
                    title: 'Họ và tên',
                    dataIndex: 'fullName',
                    key: 'fullName',
                    width: 160,
                    render: (name) => <span className="font-medium text-slate-800 text-xs">{name || '—'}</span>,
                },
                {
                    title: 'Email',
                    dataIndex: 'email',
                    key: 'email',
                    width: 190,
                    render: (email) => <span className="text-slate-600 text-xs font-mono">{email || '—'}</span>,
                },
                {
                    title: 'Bộ môn / Khoa',
                    dataIndex: 'department',
                    key: 'department',
                    width: 150,
                    render: (dept) => <span className="text-slate-600 text-xs">{dept || '—'}</span>,
                },
                {
                    title: 'Học vị',
                    dataIndex: 'academicTitle',
                    key: 'academicTitle',
                    width: 120,
                    render: (title) => {
                        const labelMap = {
                            THAC_SI: 'Thạc sĩ',
                            TIEN_SI: 'Tiến sĩ',
                            PHO_GIAO_SU: 'Phó Giáo sư',
                            GIAO_SU: 'Giáo sư',
                        };
                        return (
                            <Tag color="blue" className="text-[11px]">
                                {labelMap[title] || title || 'Thạc sĩ'}
                            </Tag>
                        );
                    },
                },
                {
                    title: 'Chuyên môn',
                    dataIndex: 'expertiseAreas',
                    key: 'expertiseAreas',
                    width: 200,
                    render: (val) => {
                        const tags = String(val || '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
                        if (tags.length === 0) return <span className="text-slate-400 text-xs">—</span>;
                        return (
                            <div className="flex flex-wrap gap-1">
                                {tags.map((t, i) => (
                                    <Tag key={i} color="cyan" className="text-[11px] m-0">
                                        {t}
                                    </Tag>
                                ))}
                            </div>
                        );
                    },
                }
            );
        } else if (effectiveType === 'LECTURER_ASSIGNMENT') {
            base.push(
                {
                    title: 'Họ và tên GV',
                    dataIndex: 'fullName',
                    key: 'fullName',
                    width: 170,
                    render: (name) => <span className="font-medium text-slate-800 text-xs">{name || '—'}</span>,
                },
                {
                    title: 'Loại đồ án',
                    dataIndex: 'catalogName',
                    key: 'catalogName',
                    width: 150,
                    render: (name) => <span className="text-slate-600 text-xs">{name || '—'}</span>,
                },
                {
                    title: 'Chỉ tiêu',
                    dataIndex: 'plannedQuota',
                    key: 'plannedQuota',
                    width: 90,
                    align: 'center',
                    render: (q) => <Tag color="blue" className="text-xs font-semibold">{q || 10}</Tag>,
                }
            );
        } else if (effectiveType === 'PROJECT_ENROLLMENT') {
            base.push({
                title: 'Ghi chú',
                dataIndex: 'note',
                key: 'note',
                render: (note) => <span className="text-slate-500 text-xs">{note || '—'}</span>,
            });
        }

        base.push({
            title: 'Chi tiết lỗi',
            key: 'errors',
            width: 180,
            render: (_, record) =>
                record.errors.length > 0 ? (
                    <span className="text-xs text-rose-600 font-medium">
                        {record.errors.join(', ')}
                    </span>
                ) : (
                    <span className="text-xs text-slate-500 font-medium">—</span>
                ),
        });

        // Cột Thao tác (Chỉnh sửa thông tin)
        base.push({
            title: 'Sửa',
            key: 'action',
            width: 65,
            align: 'center',
            render: (_, record) => (
                <Tooltip title="Chỉnh sửa thông tin">
                    <Button
                        type="text"
                        size="small"
                        icon={<EditOutlined />}
                        onClick={() => handleOpenEdit(record)}
                        className="text-slate-500 hover:text-primary"
                    />
                </Tooltip>
            ),
        });

        return base;
    }, [effectiveType]);

    return (
        <Modal
            title={
                <div className="flex items-center justify-between pr-6">
                    <div className="flex items-center gap-2">
                        <FileExcelOutlined className="text-emerald-600 text-lg" />
                        <span className="font-bold text-slate-800 text-base">{modalTitle}</span>
                    </div>
                    <Button
                        type="link"
                        size="small"
                        icon={<DownloadOutlined />}
                        onClick={handleDownloadClientTemplate}
                        className="text-emerald-700 font-semibold"
                    >
                        Tải file mẫu Excel (.xlsx)
                    </Button>
                </div>
            }
            open={open}
            onCancel={handleClose}
            width={1000}
            footer={null}
            destroyOnHidden
        >
            <div className="py-2 space-y-4">
                {/* Switcher đối tượng import (Sinh viên / Giảng viên) khi ở màn Quản lý người dùng */}
                {type !== 'PROJECT_ENROLLMENT' && type !== 'LECTURER_ASSIGNMENT' && (
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                            <span className="text-xs font-semibold text-slate-700">Đối tượng nhập dữ liệu:</span>
                            <Radio.Group
                                value={effectiveType}
                                onChange={(e) => handleRoleChange(e.target.value)}
                                buttonStyle="solid"
                                size="middle"
                            >
                                <Radio.Button value="STUDENT" className="font-medium">
                                    <span className="inline-flex items-center gap-1.5">
                                        <span>🎓</span> Sinh viên
                                    </span>
                                </Radio.Button>
                                <Radio.Button value="LECTURER" className="font-medium">
                                    <span className="inline-flex items-center gap-1.5">
                                        <span>👨‍🏫</span> Giảng viên
                                    </span>
                                </Radio.Button>
                            </Radio.Group>
                        </div>
                        <div className="text-xs text-slate-500 font-medium">
                            {effectiveType === 'STUDENT'
                                ? 'Đang chọn: Danh sách Sinh viên (8 cột chuẩn hóa)'
                                : 'Đang chọn: Danh sách Giảng viên & Chỉ tiêu hướng dẫn'}
                        </div>
                    </div>
                )}

                {/* Dành cho PROJECT_ENROLLMENT & LECTURER_ASSIGNMENT: Chọn Học kỳ và Đồ án */}
                {(type === 'PROJECT_ENROLLMENT' || type === 'LECTURER_ASSIGNMENT') && (
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1">Đợt đồ án (*)</label>
                            <Select
                                className="w-full"
                                placeholder="Chọn đợt đồ án"
                                value={selectedSemesterId}
                                onChange={(val) => setSelectedSemesterId(val)}
                                options={semesters.map((s) => ({ label: s.name, value: s.id }))}
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1">Loại đồ án (*)</label>
                            <Select
                                className="w-full"
                                placeholder="Chọn loại đồ án"
                                value={selectedCatalogId}
                                onChange={(val) => setSelectedCatalogId(val)}
                                options={catalogs.map((c) => ({ label: `${c.name} (${c.code})`, value: c.id }))}
                            />
                        </div>
                        {type === 'PROJECT_ENROLLMENT' && (
                            <div className="md:col-span-2">
                                <label className="block text-xs font-semibold text-slate-600 mb-1">Mã đợt import (Tùy chọn)</label>
                                <Input
                                    placeholder="VD: BATCH_2026_HK1"
                                    value={batchId}
                                    onChange={(e) => setBatchId(e.target.value)}
                                />
                            </div>
                        )}
                    </div>
                )}

                {/* Khu vực Tải file lên - Hỗ trợ Kéo Thả Dropzone */}
                {parsedRows.length === 0 ? (
                    <div
                        onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={handleFileDrop}
                        className={`border-2 border-dashed rounded-2xl p-9 text-center transition-all duration-200 ${
                            isDragging
                                ? 'border-emerald-500 bg-emerald-50/50 scale-[1.01]'
                                : 'border-slate-300 hover:border-emerald-500 bg-slate-50/50'
                        }`}
                    >
                        <input
                            type="file"
                            accept=".xlsx, .xls, .csv"
                            onChange={handleFileChange}
                            className="hidden"
                            id="excel-file-input"
                        />
                        <label
                            htmlFor="excel-file-input"
                            className="cursor-pointer flex flex-col items-center justify-center space-y-2"
                        >
                            <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shadow-sm group-hover:scale-110 transition-transform">
                                <CloudUploadOutlined className="text-3xl" />
                            </div>
                            <p className="text-sm font-bold text-slate-800 mt-2">
                                Nhấp để chọn file hoặc kéo thả file Excel vào đây
                            </p>
                            <p className="text-xs text-slate-600 font-medium">
                                Định dạng được hỗ trợ: <code>.xlsx</code>, <code>.xls</code>, <code>.csv</code> (Dung lượng tối đa 10MB)
                            </p>
                        </label>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {/* Thống kê & Filter */}
                        <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-semibold text-slate-500">Xem:</span>
                                <button
                                    onClick={() => setFilterTab('ALL')}
                                    className={`px-3 py-1 text-xs rounded-lg font-bold transition-colors ${
                                        filterTab === 'ALL'
                                            ? 'bg-slate-900 text-white'
                                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                    }`}
                                >
                                    Tất cả ({stats.total})
                                </button>
                                <button
                                    onClick={() => setFilterTab('VALID')}
                                    className={`px-3 py-1 text-xs rounded-lg font-bold transition-colors ${
                                        filterTab === 'VALID'
                                            ? 'bg-emerald-600 text-white'
                                            : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                    }`}
                                >
                                    Hợp lệ ({stats.valid})
                                </button>
                                {stats.error > 0 && (
                                    <button
                                        onClick={() => setFilterTab('ERROR')}
                                        className={`px-3 py-1 text-xs rounded-lg font-bold transition-colors ${
                                            filterTab === 'ERROR'
                                                ? 'bg-rose-600 text-white'
                                                : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                                        }`}
                                    >
                                        Có lỗi ({stats.error})
                                    </button>
                                )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                {stats.error > 0 && (
                                    <Button
                                        size="small"
                                        danger
                                        icon={<ExportOutlined />}
                                        onClick={handleExportErrorRows}
                                    >
                                        Xuất dòng lỗi ({stats.error})
                                    </Button>
                                )}
                                {type !== 'PROJECT_ENROLLMENT' && type !== 'LECTURER_ASSIGNMENT' && (
                                    <div className="flex items-center gap-2 text-xs">
                                        <span className="text-slate-500">Nếu trùng:</span>
                                        <Radio.Group
                                            value={onDuplicate}
                                            onChange={(e) => setOnDuplicate(e.target.value)}
                                            size="small"
                                        >
                                            <Radio.Button value="SKIP">Bỏ qua</Radio.Button>
                                            <Radio.Button value="UPDATE">Cập nhật</Radio.Button>
                                        </Radio.Group>
                                    </div>
                                )}
                                <Button
                                    size="small"
                                    icon={<ReloadOutlined />}
                                    onClick={resetState}
                                >
                                    Chọn file khác
                                </Button>
                            </div>
                        </div>

                        {/* Bảng Xem Trước */}
                        <div className="border border-slate-200 rounded-xl overflow-hidden shadow-sm">
                            <Table
                                dataSource={filteredRows}
                                columns={columns}
                                size="small"
                                pagination={{ pageSize: 8, showSizeChanger: false }}
                                scroll={{ x: effectiveType === 'STUDENT' ? 1200 : 800, y: 320 }}
                            />
                        </div>
                    </div>
                )}

                {/* Footer Action */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
                    <div className="text-xs text-slate-500 flex items-center gap-1.5">
                        <InfoCircleOutlined />
                        <span>Mật khẩu mặc định của người dùng mới tạo sẽ là <strong>Mã số</strong>.</span>
                    </div>
                    <div className="flex items-center gap-2">
                        <Button onClick={handleClose}>Hủy</Button>
                        <Button
                            type="primary"
                            onClick={handleSubmit}
                            loading={loading}
                            disabled={stats.valid === 0 || stats.error > 0}
                            className="bg-emerald-600 hover:bg-emerald-700 font-bold"
                        >
                            Xác nhận Import ({stats.valid} dòng hợp lệ)
                        </Button>
                    </div>
                </div>
            </div>

            {/* Modal Chỉnh sửa thông tin cá nhân */}
            <Modal
                title={editingRow?.fullName ? `Chỉnh sửa thông tin — ${editingRow.fullName}` : 'Chỉnh sửa thông tin cá nhân'}
                open={Boolean(editingRow)}
                onCancel={() => setEditingRow(null)}
                onOk={() => editForm.submit()}
                okText="Cập nhật & Kiểm tra lại"
                cancelText="Đóng"
                destroyOnHidden
            >
                <Form
                    form={editForm}
                    layout="vertical"
                    onFinish={handleSaveEdit}
                    className="mt-4"
                >
                    <Form.Item
                        name="code"
                        label={effectiveType === 'STUDENT' ? 'MSSV (*)' : 'Mã số (*)'}
                        rules={[{ required: true, message: 'Vui lòng nhập mã số' }]}
                    >
                        <Input placeholder={effectiveType === 'STUDENT' ? 'MSSV' : 'Mã số'} />
                    </Form.Item>

                    {effectiveType === 'STUDENT' && (
                        <>
                            <Form.Item
                                name="fullName"
                                label="Họ và tên (*)"
                                rules={[{ required: true, message: 'Vui lòng nhập họ và tên' }]}
                            >
                                <Input placeholder="Họ và tên" />
                            </Form.Item>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <Form.Item
                                    name="gender"
                                    label="Giới tính (*)"
                                    rules={[{ required: true, message: 'Vui lòng chọn giới tính' }]}
                                >
                                    <Select
                                        placeholder="Chọn giới tính"
                                        options={[
                                            { label: 'Nam', value: 'Nam' },
                                            { label: 'Nữ', value: 'Nữ' },
                                            { label: 'Khác', value: 'Khác' },
                                        ]}
                                    />
                                </Form.Item>

                                <Form.Item
                                    name="dateOfBirth"
                                    label="Ngày sinh (*)"
                                    rules={[{ required: true, message: 'Vui lòng nhập ngày sinh (DD/MM/YYYY)' }]}
                                >
                                    <Input placeholder="DD/MM/YYYY" />
                                </Form.Item>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <Form.Item
                                    name="phone"
                                    label="Số điện thoại (*)"
                                    rules={[{ required: true, message: 'Vui lòng nhập số điện thoại' }]}
                                >
                                    <Input placeholder="Số điện thoại" />
                                </Form.Item>

                                <Form.Item
                                    name="className"
                                    label="Lớp (*)"
                                    rules={[{ required: true, message: 'Vui lòng nhập lớp' }]}
                                >
                                    <Input placeholder="Lớp (VD: D20CNTT01)" />
                                </Form.Item>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <Form.Item
                                    name="email"
                                    label="Email (*)"
                                    rules={[
                                        { required: true, message: 'Vui lòng nhập email' },
                                        { type: 'email', message: 'Email không đúng định dạng' },
                                    ]}
                                >
                                    <Input placeholder="Email sinh viên" />
                                </Form.Item>

                                <Form.Item
                                    name="major"
                                    label="Ngành (*)"
                                    rules={[{ required: true, message: 'Vui lòng nhập ngành' }]}
                                >
                                    <Input placeholder="Ngành học" />
                                </Form.Item>
                            </div>
                        </>
                    )}

                    {effectiveType === 'LECTURER' && (
                        <>
                            <Form.Item
                                name="fullName"
                                label="Họ và tên (*)"
                                rules={[{ required: true, message: 'Vui lòng nhập họ và tên' }]}
                            >
                                <Input placeholder="Họ và tên" />
                            </Form.Item>

                            <Form.Item
                                name="email"
                                label="Email (*)"
                                rules={[
                                    { required: true, message: 'Vui lòng nhập email' },
                                    { type: 'email', message: 'Email không đúng định dạng' },
                                ]}
                            >
                                <Input placeholder="Email" />
                            </Form.Item>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <Form.Item name="phone" label="Số điện thoại">
                                    <Input placeholder="Số điện thoại" />
                                </Form.Item>
                                <Form.Item name="department" label="Bộ môn">
                                    <Select
                                        placeholder="Chọn bộ môn"
                                        options={LECTURER_DEPARTMENT_OPTIONS}
                                        allowClear
                                    />
                                </Form.Item>
                            </div>

                            <Form.Item name="academicTitle" label="Học vị">
                                <Select
                                    options={[
                                        { label: 'Thạc sĩ', value: 'THAC_SI' },
                                        { label: 'Tiến sĩ', value: 'TIEN_SI' },
                                        { label: 'Phó Giáo sư', value: 'PHO_GIAO_SU' },
                                        { label: 'Giáo sư', value: 'GIAO_SU' },
                                    ]}
                                />
                            </Form.Item>
                            <Form.Item
                                name="expertiseAreas"
                                label="Chuyên môn (ngăn cách bởi dấu phẩy)"
                            >
                                <Input placeholder="VD: Trí tuệ nhân tạo, Công nghệ phần mềm" />
                            </Form.Item>
                        </>
                    )}

                    {effectiveType === 'PROJECT_ENROLLMENT' && (
                        <Form.Item name="note" label="Ghi chú">
                            <Input.TextArea rows={2} placeholder="Ghi chú" />
                        </Form.Item>
                    )}

                    {effectiveType === 'LECTURER_ASSIGNMENT' && (
                        <>
                            <Form.Item name="fullName" label="Họ và tên Giảng viên">
                                <Input disabled placeholder="Họ và tên giảng viên" />
                            </Form.Item>
                            <Form.Item
                                name="plannedQuota"
                                label="Chỉ tiêu hướng dẫn (1 - 10) (*)"
                                rules={[{ required: true, message: 'Vui lòng nhập chỉ tiêu' }]}
                            >
                                <InputNumber min={1} max={10} className="w-full" />
                            </Form.Item>
                        </>
                    )}
                </Form>
            </Modal>
        </Modal>
    );
}
