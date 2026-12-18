import api from './api.js';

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
            // ignore
        }
    }
    const plainMatch = disposition.match(/filename="?([^";\n]+)"?/i);
    if (plainMatch?.[1]) {
        return plainMatch[1].trim();
    }
    return fallbackName;
};

const triggerExcelDownload = (blobData, fileName) => {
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

/**
 * Service kết nối các API Academic BI & Reporting Hub
 */
export const reportService = {
    /**
     * Lấy báo cáo tổng quan học vụ (KPI, phổ điểm, phễu tiến độ, so sánh chuyên ngành)
     * @param {Object} params - { semesterId }
     */
    getOverview: async (params = {}) => {
        const response = await api.get('/reports/overview', { params });
        return response?.data !== undefined ? response.data : response;
    },

    /**
     * Lấy danh sách thống kê khối lượng giảng dạy & độ lệch điểm của Giảng viên
     * @param {Object} params - { semesterId }
     */
    getLecturerWorkload: async (params = {}) => {
        const response = await api.get('/reports/lecturer-workload', { params });
        return response?.data !== undefined ? response.data : response;
    },

    /**
     * Xuất toàn bộ báo cáo tổng hợp & chi tiết ra file Excel đa sheet
     * @param {Object} params - { semesterId }
     */
    exportExcel: async (params = {}) => {
        const response = await api.get('/reports/export-excel', {
            params,
            responseType: 'blob',
        });
        return response?.data !== undefined ? response.data : response;
    },

    exportLecturerWorkloadExcel: async (params = {}) => {
        const raw = await api.get('/reports/export-lecturer-workload-excel', {
            params,
            responseType: 'blob',
        });
        const { blob, headers } = unwrapBlobResponse(raw);
        const fileName = extractFilenameFromDisposition(headers, `Tai_Giang_Vien_${Date.now()}.xlsx`);
        triggerExcelDownload(blob, fileName);
        return { success: true, blob, fileName };
    },

    exportCouncilsExcel: async (params = {}) => {
        const raw = await api.get('/reports/export-councils-excel', {
            params,
            responseType: 'blob',
        });
        const { blob, headers } = unwrapBlobResponse(raw);
        const fileName = extractFilenameFromDisposition(headers, `Danh_Sach_Hoi_Dong_${Date.now()}.xlsx`);
        triggerExcelDownload(blob, fileName);
        return { success: true, blob, fileName };
    },

    exportDefenseScorebookExcel: async (params = {}) => {
        const raw = await api.get('/reports/export-defense-scorebook-excel', {
            params,
            responseType: 'blob',
        });
        const { blob, headers } = unwrapBlobResponse(raw);
        const fileName = extractFilenameFromDisposition(headers, `So_Diem_Bao_Ve_${Date.now()}.xlsx`);
        triggerExcelDownload(blob, fileName);
        return { success: true, blob, fileName };
    },
};

export default reportService;
