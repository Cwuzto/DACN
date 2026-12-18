import api from './api.js';
import { normalizeApiError } from '../utils/apiError.js';

const wrapServiceError = (error, fallbackMessage) => {
    const normalized = normalizeApiError(error);
    return { ...normalized, message: error?.response?.data?.message || error?.message || fallbackMessage };
};

const unwrapBlobResponse = (raw) => {
    if (
        raw &&
        typeof raw === 'object' &&
        !(raw instanceof Blob) &&
        'data' in raw
    ) {
        return {
            blob: raw.data,
            headers: raw.headers || {},
        };
    }
    return { blob: raw, headers: {} };
};

const extractFilenameFromDisposition = (headers = {}, fallbackName) => {
    const disposition = headers['content-disposition'] || headers['Content-Disposition'] || '';
    const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
    if (utf8Match?.[1]) {
        try {
            return decodeURIComponent(utf8Match[1].trim());
        } catch {
            // ignore malformed URI sequence
        }
    }
    const plainMatch = disposition.match(/filename="?([^";\n]+)"?/i);
    if (plainMatch?.[1]) {
        return plainMatch[1].trim();
    }
    return fallbackName;
};

const triggerBlobDownload = (blobData, fileName) => {
    if (typeof window === 'undefined' || !window.URL?.createObjectURL || typeof document === 'undefined') {
        return;
    }
    const blob = blobData instanceof Blob
        ? blobData
        : new Blob([blobData], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => window.URL.revokeObjectURL(url), 1000);
};

const auditLogService = {
    getAuditLogs: async (params = {}) => {
        try {
            return await api.get('/audit-logs', { params });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tải nhật ký kiểm toán hệ thống.');
        }
    },

    exportAuditLogsExcel: async (params = {}) => {
        try {
            const raw = await api.get('/audit-logs/export-excel', {
                params,
                responseType: 'blob',
            });
            const { blob, headers } = unwrapBlobResponse(raw);
            const fileName = extractFilenameFromDisposition(headers, `NhatKyHeThong_${Date.now()}.xlsx`);
            triggerBlobDownload(blob, fileName);
            return { success: true, blob, fileName };
        } catch (error) {
            throw wrapServiceError(error, 'Không thể xuất file Excel nhật ký hệ thống.');
        }
    },
};

export default auditLogService;

