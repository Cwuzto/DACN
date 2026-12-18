import api from './api';

const wrapServiceError = (error, fallbackMessage) => {
    if (error?.success === false) return error;
    return { success: false, message: error?.message || fallbackMessage };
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
};

export default administrativeDecisionService;

