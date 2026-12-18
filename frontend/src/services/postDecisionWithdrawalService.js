import api from './api';

const wrapServiceError = (error, fallbackMessage) => {
    if (error?.success === false) return error;
    return { success: false, message: error?.message || fallbackMessage };
};

const idempotencyConfig = () => ({
    headers: {
        'Idempotency-Key': globalThis.crypto?.randomUUID?.()
            || `withdrawal-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    },
});

const postDecisionWithdrawalService = {
    getAll: async (params = {}) => {
        try {
            return await api.get('/post-decision-withdrawals', { params });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tải danh sách đơn xin rút / bảo lưu');
        }
    },

    getById: async (id) => {
        try {
            return await api.get(`/post-decision-withdrawals/${id}`);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tải chi tiết đơn xin rút / bảo lưu');
        }
    },

    create: async (payload) => {
        try {
            return await api.post('/post-decision-withdrawals', payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể gửi đơn xin rút / bảo lưu');
        }
    },

    cancel: async (id) => {
        try {
            return await api.post(`/post-decision-withdrawals/${id}/cancel`);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể hủy đơn xin rút / bảo lưu');
        }
    },

    advisorReview: async (id, payload) => {
        try {
            return await api.post(`/post-decision-withdrawals/${id}/advisor-review`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể xác nhận ý kiến GVHD');
        }
    },

    recordAcademicAffairsNote: async (id, payload) => {
        try {
            return await api.post(`/post-decision-withdrawals/${id}/academic-affairs-note`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể ghi nhận ý kiến thẩm định');
        }
    },

    decide: async (id, payload) => {
        try {
            return await api.post(`/post-decision-withdrawals/${id}/decision`, payload, idempotencyConfig());
        } catch (error) {
            throw wrapServiceError(error, 'Không thể ra quyết định phê duyệt / bác đơn');
        }
    },
};

export default postDecisionWithdrawalService;
