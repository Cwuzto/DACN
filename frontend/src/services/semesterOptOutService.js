import api from './api.js';

const wrapServiceError = (error, fallbackMessage) => {
    if (error?.success === false) return error;
    return { success: false, message: fallbackMessage };
};

const triggerBlobDownload = (blobData, filename) => {
    const url = window.URL.createObjectURL(new Blob([blobData]));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
};

const semesterOptOutService = {
    getMyRequests: async (params = {}) => {
        try {
            return await api.get('/semester-opt-outs/me', { params });
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi tải danh sách thông báo không tham gia đợt');
        }
    },

    createRequest: async ({ semesterId, reason }) => {
        try {
            return await api.post('/semester-opt-outs', { semesterId, reason });
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi gửi thông báo không tham gia đợt');
        }
    },

    withdrawRequest: async (requestId) => {
        try {
            return await api.patch(`/semester-opt-outs/${requestId}/withdraw`);
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi rút lại thông báo không tham gia đợt');
        }
    },

    listBySemester: async (semesterId, params = {}) => {
        try {
            return await api.get(`/semester-opt-outs/semester/${semesterId}`, { params });
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi tải danh sách sinh viên không tham gia đợt');
        }
    },

    reviewRequest: async (requestId, { action, reviewNote }) => {
        try {
            return await api.patch(`/semester-opt-outs/${requestId}/review`, { action, reviewNote });
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi xử lý thông báo không tham gia đợt');
        }
    },

    bulkApprove: async (semesterId, { requestIds, reviewNote }) => {
        try {
            return await api.post(`/semester-opt-outs/semester/${semesterId}/bulk-approve`, {
                requestIds,
                reviewNote,
            });
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi duyệt hàng loạt thông báo không tham gia đợt');
        }
    },

    exportExcel: async (semesterId, type = 'opt_out') => {
        try {
            const raw = await api.get(`/semester-opt-outs/semester/${semesterId}/export-excel`, {
                params: { type },
                responseType: 'blob',
            });
            const blobData = raw && typeof raw === 'object' && !(raw instanceof Blob) && 'data' in raw ? raw.data : raw;
            const prefix = type === 'active_roster' ? 'Danh_sach_SV_cap_nhat' : 'Danh_sach_khong_tham_gia';
            triggerBlobDownload(blobData, `${prefix}_${semesterId}_${Date.now()}.xlsx`);
            return { success: true };
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi xuất file Excel');
        }
    },
};

export default semesterOptOutService;

