import api from './api.js';
import { normalizeApiError } from '../utils/apiError.js';

const wrapServiceError = (error, fallbackMessage) => {
    const normalized = normalizeApiError(error);
    return { ...normalized, message: error?.response?.data?.message || error?.message || fallbackMessage };
};

const wrapBlobServiceError = async (error, fallbackMessage) => {
    const rawBlob = error?.response?.data;
    if (rawBlob && typeof rawBlob?.text === 'function') {
        const mime = String(rawBlob.type || '').toLowerCase();
        if (mime.includes('json') || !mime) {
            try {
                const text = await rawBlob.text();
                if (text && text.trim().startsWith('{')) {
                    const parsed = JSON.parse(text);
                    return wrapServiceError({ ...error, response: { ...error.response, data: parsed } }, fallbackMessage);
                }
            } catch {
                // Fall back to default error wrapping when blob JSON cannot be parsed
            }
        }
    }
    return wrapServiceError(error, fallbackMessage);
};

const unwrapBlobResponse = (raw) => {
    if (
        raw &&
        typeof raw === 'object' &&
        !(raw instanceof Blob) &&
        !(raw instanceof ArrayBuffer) &&
        !ArrayBuffer.isView(raw) &&
        'data' in raw &&
        ('status' in raw || 'headers' in raw)
    ) {
        return { data: raw.data, headers: raw.headers || {}, status: raw.status };
    }
    return { data: raw, headers: {}, status: undefined };
};

const extractFilenameFromDisposition = (headers, fallbackName) => {
    const disposition = headers?.['content-disposition'] || headers?.['Content-Disposition'];
    if (!disposition || typeof disposition !== 'string') return fallbackName;
    const utf8Match = disposition.match(/filename\*=UTF-8''([^;\s]+)/i);
    if (utf8Match?.[1]) {
        try {
            return decodeURIComponent(utf8Match[1].replace(/['"]/g, ''));
        } catch {
            return utf8Match[1].replace(/['"]/g, '');
        }
    }
    const asciiMatch = disposition.match(/filename="?([^";\n]+)"?/i);
    return asciiMatch?.[1] ? asciiMatch[1].trim() : fallbackName;
};

const triggerBlobDownload = (blob, fileName) => {
    if (
        typeof window === 'undefined' ||
        typeof window.URL?.createObjectURL !== 'function' ||
        typeof document === 'undefined'
    ) {
        return;
    }
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    link.remove();
    if (typeof window.URL?.revokeObjectURL === 'function') {
        window.URL.revokeObjectURL(url);
    }
};

const DOCUMENT_TYPES = ['REPORT_WORD', 'REPORT_PDF', 'DEMO_VIDEO', 'SLIDE_PPTX'];
const pick = (value, fields) => Object.fromEntries(fields.filter(field => Object.hasOwn(value, field)).map(field => [field, value[field]]));

// Project only fields used by the dossier workflow; never cache the student
// object or raw linked records returned by the API in this view.
export const normalizeDefenseDossier = (data) => {
    const source = data || {};
    const currentFiles = Object.fromEntries(DOCUMENT_TYPES.map(documentType => {
        const file = source.currentFiles?.[documentType];
        return [documentType, file ? {
            ...pick(file, ['id', 'assetId', 'fileUrl', 'demoVideoExternalUrl', 'fileName', 'versionNumber', 'checksum', 'uploadedAt', 'fileSizeBytes', 'mentorFeedback', 'advisorFeedback', 'academicAffairsFeedback']),
            mentorFeedback: file.mentorFeedback || file.advisorFeedback || null,
            documentType,
        } : null];
    }));
    return {
        registrationId: source.registrationId,
        timeWindows: source.windows || {},
        currentFiles,
        documents: Object.values(currentFiles).filter(Boolean),
        bm03Record: source.linkedBm03 ? pick(source.linkedBm03, ['id', 'finalPdfFileUrl', 'advisorSignedAt']) : null,
        bm04Record: source.linkedBm04 ? pick(source.linkedBm04, ['id', 'finalPdfFileUrl', 'signedAt']) : null,
        bm05Record: source.linkedBm05 ? pick(source.linkedBm05, ['id', 'finalPdfFileUrl', 'signedAt', 'lockedAt']) : null,
        isWindowClosed: Boolean(source.isWindowClosed),
        isSoftDeadlinePast: Boolean(source.isSoftDeadlinePast),
        postDefenseRevisions: Array.isArray(source.postDefenseRevisions) ? source.postDefenseRevisions : [],
        hasUnconfirmedRevisions: Boolean(source.hasUnconfirmedRevisions),
        missingTypes: DOCUMENT_TYPES.filter(type => !currentFiles[type]),
    };
};

const archiveService = {
    // 1. Lay ho so luu chieu cua 1 de tai
    getArchiveByRegistration: async (registrationId) => {
        try {
            return await api.get(`/archives/registrations/${registrationId}`);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tải hồ sơ lưu chiểu');
        }
    },

    // 2. Sinh vien nop hoac cap nhat ho so luu chieu
    submitArchive: async (registrationId, payload) => {
        try {
            return await api.post(`/archives/registrations/${registrationId}`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể nộp hồ sơ lưu chiểu');
        }
    },

    // 2.1. Sinh vien nop ho so luu chieu cuoi cung sau bao ve (Final Archive)
    submitFinalArchive: async (registrationId, payload) => {
        try {
            const data = (typeof registrationId === 'object' && !payload) ? registrationId : payload;
            const regId = (typeof registrationId === 'number' || typeof registrationId === 'string')
                ? registrationId
                : data?.registrationId;
            const url = regId
                ? `/archives/registrations/${regId}`
                : '/archives/final';
            return await api.post(url, data);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể nộp hồ sơ lưu chiểu');
        }
    },

    // 2.5. Sinh vien nop ho so luu chieu so bo truoc bao ve (Pre-Defense Archive)
    submitPreDefenseArchive: async (registrationId, payload) => {
        try {
            const data = (typeof registrationId === 'object' && !payload) ? registrationId : payload;
            const regId = (typeof registrationId === 'number' || typeof registrationId === 'string')
                ? registrationId
                : data?.registrationId;

            const url = regId
                ? `/archives/registrations/${regId}/pre-defense`
                : '/archives/pre-defense';

            return await api.post(url, data);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể nộp hồ sơ lưu chiểu sơ bộ trước bảo vệ');
        }
    },

    // 3. GVHD / Admin nghiem thu ho so luu chieu
    reviewArchive: async (registrationId, payload) => {
        try {
            return await api.post(`/archives/registrations/${registrationId}/review`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể nghiệm thu hồ sơ lưu chiểu');
        }
    },

    // 4. Danh sach Kho luu chieu toan khoa
    getAllArchives: async (params = {}) => {
        try {
            return await api.get('/archives', { params });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tải kho hồ sơ lưu chiểu');
        }
    },

    // 5. Trich xuat Giay Xac Nhan Hoan Thanh Do An (Clearance Certificate)
    getClearanceCertificate: async (registrationId) => {
        try {
            return await api.get(`/archives/registrations/${registrationId}/clearance-certificate`);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể lấy thông tin Giấy xác nhận hoàn thành');
        }
    },

    // 6. Health Radar: Thong ke canh bao som
    getHealthRadarStats: async (params = {}) => {
        try {
            return await api.get('/archives/health-radar', { params });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tải dữ liệu cảnh báo tiến độ');
        }
    },

    // 7. Ho so 6 tai lieu bao ve & cua so thoi gian
    getDefenseDossier: async (registrationId) => {
        try {
            return await api.get(`/archives/registrations/${registrationId}/dossier`);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tải hồ sơ tài liệu bảo vệ');
        }
    },

    // 8. Upload tai lieu bao ve / luu chieu (1 trong 4 loai file)
    uploadDefenseDocument: async (registrationId, payload) => {
        try {
            return await api.post(`/archives/registrations/${registrationId}/files`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tải lên tài liệu bảo vệ');
        }
    },

    // 9. GVHD duyet chuyen mon ho so luu chieu (Tang 1)
    reviewArchiveByMentor: async (archiveId, payload) => {
        try {
            return await api.post(`/archives/${archiveId}/mentor-review`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể duyệt chuyên môn hồ sơ lưu chiểu');
        }
    },

    // 10. Giao vu duyet thu tuc ho so luu chieu (Tang 2)
    reviewArchiveByAcademicAffairs: async (archiveId, payload) => {
        try {
            return await api.post(`/archives/${archiveId}/academic-affairs-review`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể duyệt thủ tục hồ sơ lưu chiểu');
        }
    },

    // 11. Vien truong ky Giay xac nhan hoan thanh
    signClearanceCertificate: async (archiveId, payload = {}) => {
        try {
            return await api.post(`/archives/${archiveId}/sign-certificate`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể ký Giấy xác nhận hoàn thành');
        }
    },

    // 12. Chup snapshot bat bien 00:00 ngay bao ve
    captureZeroHourSnapshot: async (registrationId, data = {}) => {
        try {
            return await api.post(`/archives/registrations/${registrationId}/snapshots/defense-zero-hour`, data);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể chụp snapshot ngày bảo vệ');
        }
    },

    // 13. Dong cong nop luu chieu ngay 15
    closeArchiveWindow: async (registrationId, data = {}) => {
        try {
            return await api.post(`/archives/registrations/${registrationId}/close-window`, data);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể đóng cổng nộp lưu chiểu');
        }
    },

    // 14. Mo lai / gia han cua so nop luu chieu (GIAM_DOC_CHUONG_TRINH / THU_KY)
    reopenArchiveWindow: async (registrationId, { newClosesAt, reason } = {}) => {
        try {
            return await api.post(`/archives/registrations/${registrationId}/reopen-window`, {
                newClosesAt,
                reason,
            });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể gia hạn cửa sổ nộp hồ sơ lưu chiểu');
        }
    },

    // 15. Xuat danh muc luu chieu Excel (.xlsx)
    exportArchiveExcel: async (params = {}) => {
        try {
            const raw = await api.get('/archives/export-excel', {
                params,
                responseType: 'blob',
            });
            const { data, headers } = unwrapBlobResponse(raw);
            if (data && typeof data?.text === 'function' && String(data.type || '').toLowerCase().includes('json')) {
                const parsed = JSON.parse(await data.text());
                if (parsed?.success === false) {
                    throw wrapServiceError({ response: { data: parsed } }, 'Không thể xuất danh mục lưu chiểu Excel');
                }
            }
            const excelMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
            const blob = data instanceof Blob ? data : new Blob([data], { type: excelMime });
            const fileName = extractFilenameFromDisposition(headers, `Danh_muc_luu_chieu_${Date.now()}.xlsx`);
            triggerBlobDownload(blob, fileName);
            return { success: true, blob, fileName };
        } catch (error) {
            throw await wrapBlobServiceError(error, 'Không thể xuất danh mục lưu chiểu Excel');
        }
    },

    // 16. Xuat goi ZIP ho so luu chieu (200 SYNC blob hoac 202 ASYNC JSON job)
    exportArchiveZip: async (payload = {}) => {
        try {
            const raw = await api.post('/archives/export-zip', payload, {
                responseType: 'blob',
            });
            const { data, headers, status } = unwrapBlobResponse(raw);

            if (
                data &&
                typeof data === 'object' &&
                !(data instanceof Blob) &&
                !(data instanceof ArrayBuffer) &&
                !ArrayBuffer.isView(data)
            ) {
                if (data.success === false) {
                    throw wrapServiceError({ response: { data } }, 'Không thể xuất gói ZIP hồ sơ lưu chiểu');
                }
                const nested = data.data && typeof data.data === 'object' ? data.data : {};
                const merged = { ...data, ...nested };
                return {
                    success: true,
                    mode: merged.mode || 'ASYNC',
                    ...merged,
                };
            }

            if (data && typeof data?.text === 'function') {
                const isJsonResponse = status === 202 || String(data.type || '').toLowerCase().includes('json');
                if (isJsonResponse) {
                    const parsed = JSON.parse(await data.text());
                    if (parsed?.success === false) {
                        throw wrapServiceError({ response: { data: parsed } }, 'Không thể xuất gói ZIP hồ sơ lưu chiểu');
                    }
                    const nested = parsed?.data && typeof parsed.data === 'object' ? parsed.data : {};
                    const merged = { ...parsed, ...nested };
                    return {
                        success: true,
                        mode: merged.mode || 'ASYNC',
                        ...merged,
                    };
                }
            }

            const blob = data instanceof Blob ? data : new Blob([data], { type: 'application/zip' });
            const fileName = extractFilenameFromDisposition(headers, `Ho_so_luu_chieu_${Date.now()}.zip`);
            triggerBlobDownload(blob, fileName);
            return { success: true, mode: 'SYNC', blob, fileName };
        } catch (error) {
            throw await wrapBlobServiceError(error, 'Không thể xuất gói ZIP hồ sơ lưu chiểu');
        }
    },

    // 17. Danh sach tac vu xuat goi ZIP luu chieu
    getArchiveExportJobs: async (params = {}) => {
        try {
            return await api.get('/archives/export-jobs', { params });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tải danh sách tác vụ xuất gói lưu chiểu');
        }
    },

    // 18. Chi tiet tac vu xuat goi ZIP luu chieu
    getArchiveExportJob: async (jobId) => {
        try {
            return await api.get(`/archives/export-jobs/${jobId}`);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tải chi tiết tác vụ xuất gói lưu chiểu');
        }
    },

    // 19. Chay lai tac vu xuat goi ZIP bi loi (FAILED)
    retryExportJob: async (jobId) => {
        try {
            return await api.post(`/archives/export-jobs/${jobId}/retry`);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể chạy lại tác vụ xuất gói ZIP');
        }
    },

    // 20. Nhac nop luu chieu hang loat
    bulkRemindArchives: async (payload = {}) => {
        try {
            return await api.post('/archives/bulk-remind', payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể gửi thông báo nhắc nộp hàng loạt');
        }
    },

    // 21. Huy / xoa tac vu xuat goi ZIP luu chieu
    deleteArchiveExportJob: async (jobId) => {
        try {
            return await api.delete(`/archives/export-jobs/${jobId}`);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể xóa tác vụ xuất gói lưu chiểu');
        }
    },
};

export default archiveService;
