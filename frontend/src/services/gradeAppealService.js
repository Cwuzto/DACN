import api from './api';

const wrapServiceError = (error, fallbackMessage) => {
    if (error?.success === false) return error;
    return { success: false, message: error?.message || fallbackMessage };
};

const gradeAppealService = {
    getAll: async (params = {}) => {
        try {
            return await api.get('/grade-appeals', { params });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tải danh sách đơn phúc khảo điểm');
        }
    },

    create: async (payload) => {
        try {
            return await api.post('/grade-appeals', payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể gửi đơn phúc khảo điểm');
        }
    },

    recordAcademicReview: async (id, payload) => {
        try {
            return await api.post(`/grade-appeals/${id}/academic-review`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể ghi nhận thẩm định phúc khảo');
        }
    },

    decide: async (id, payload) => {
        try {
            return await api.post(`/grade-appeals/${id}/decision`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể ra quyết định phúc khảo điểm');
        }
    },

    resolve: async (id, payload) => {
        try {
            return await api.post(`/grade-appeals/${id}/resolve`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể hoàn tất phúc khảo điểm');
        }
    },
};

export default gradeAppealService;

