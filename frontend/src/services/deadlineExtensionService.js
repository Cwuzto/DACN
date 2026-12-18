import api from './api';

const wrapServiceError = (error, fallbackMessage) => {
    if (error?.success === false) return error;
    return { success: false, message: error?.message || fallbackMessage };
};

const deadlineExtensionService = {
    getAll: async (params = {}) => {
        try {
            return await api.get('/deadline-extensions', { params });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tải danh sách gia hạn hạn nộp');
        }
    },

    create: async (payload) => {
        try {
            return await api.post('/deadline-extensions', payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể gửi yêu cầu gia hạn hạn nộp');
        }
    },

    approve: async (id, payload = {}) => {
        try {
            return await api.post(`/deadline-extensions/${id}/approve`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể phê duyệt gia hạn hạn nộp');
        }
    },

    reject: async (id, payload) => {
        try {
            return await api.post(`/deadline-extensions/${id}/reject`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể từ chối gia hạn hạn nộp');
        }
    },

    revoke: async (id, payload) => {
        try {
            return await api.post(`/deadline-extensions/${id}/revoke`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể thu hồi gia hạn hạn nộp');
        }
    },
};

export default deadlineExtensionService;
