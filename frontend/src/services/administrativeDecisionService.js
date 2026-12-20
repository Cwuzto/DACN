import api from './api';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const wrapServiceError = (error, fallbackMessage) => {
    const errorData = error?.response?.data || error;
    if (errorData?.success === false) return errorData;
    if (errorData && typeof errorData === 'object') {
        return { success: false, message: errorData.message || fallbackMessage, ...errorData };
    }
    return { success: false, message: fallbackMessage };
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
        setTimeout(() => window.URL.revokeObjectURL(url), 1000);
    }
};

const administrativeDecisionService = {
    getAll: async (params = {}) => {
        try {
            return await api.get('/administrative-decisions', { params });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tải danh sách Quyết định hành chính');
        }
    },

    getById: async (id) => {
        try {
            return await api.get(`/administrative-decisions/${id}`);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tải chi tiết Quyết định hành chính');
        }
    },

    getNextNumber: async (params = {}) => {
        try {
            return await api.get('/administrative-decisions/next-number', { params });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể gợi ý số Quyết định hành chính');
        }
    },

    issue: async (payload) => {
        try {
            return await api.post('/administrative-decisions', payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể ban hành Quyết định hành chính');
        }
    },

    attachSignedPdf: async (id, payload) => {
        try {
            return await api.post(`/administrative-decisions/${id}/signed-pdf`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể đính kèm bản scan PDF Quyết định');
        }
    },

    revoke: async (id, payload) => {
        try {
            return await api.post(`/administrative-decisions/${id}/revoke`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể thu hồi Quyết định hành chính');
        }
    },

    exportExcel: async (id, fallbackFileName) => {
        try {
            const raw = await api.get(`/administrative-decisions/${id}/export-excel`, {
                responseType: 'blob',
            });
            const { data, headers } = unwrapBlobResponse(raw);
            if (data && typeof data?.text === 'function' && String(data.type || '').toLowerCase().includes('json')) {
                const parsed = JSON.parse(await data.text());
                if (parsed?.success === false) {
                    throw wrapServiceError({ response: { data: parsed } }, 'Không thể xuất danh sách Excel Quyết định hành chính');
                }
            }
            const blob = data instanceof Blob ? data : new Blob([data], { type: XLSX_MIME });
            const fileName = extractFilenameFromDisposition(
                headers,
                fallbackFileName || `QuyetDinh_HanhChinh_${id}.xlsx`,
            );
            triggerBlobDownload(blob, fileName);
            return { success: true, blob, fileName };
        } catch (error) {
            throw await wrapBlobServiceError(error, 'Không thể xuất danh sách Excel Quyết định hành chính');
        }
    },
};

export default administrativeDecisionService;

