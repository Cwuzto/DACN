import api from './api';

const wrapServiceError = (error, fallbackMessage) => {
    if (error?.success === false) return error;
    return { success: false, message: error?.message || fallbackMessage };
};

const defenseAbsenceService = {
    getAll: async (params = {}) => {
        try {
            return await api.get('/defense-absences', { params });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tải danh sách đơn xin vắng bảo vệ');
        }
    },

    create: async (payload) => {
        try {
            return await api.post('/defense-absences', payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể gửi đơn xin vắng bảo vệ');
        }
    },

    approveExcused: async (id, payload = {}) => {
        try {
            return await api.post(`/defense-absences/${id}/approve-excused`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể duyệt vắng bảo vệ có phép');
        }
    },

    reject: async (id, payload) => {
        try {
            return await api.post(`/defense-absences/${id}/reject`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể từ chối đơn xin vắng bảo vệ');
        }
    },

    assignSupplementary: async (id, payload) => {
        try {
            return await api.post(`/defense-absences/${id}/assign-supplementary`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể xếp hội đồng bảo vệ bổ sung');
        }
    },
};

export default defenseAbsenceService;

