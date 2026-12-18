import api from './api.js';
import { normalizeApiError } from '../utils/apiError.js';

const wrapServiceError = (error, fallbackMessage) => {
    const normalized = normalizeApiError(error);
    return { ...normalized, message: error?.response?.data?.message || error?.message || fallbackMessage };
};

const bm03Service = {
    respondStopReviewMoreInfo: async (reviewId, responseNote) => {
        try {
            const payload = typeof responseNote === 'object' && responseNote !== null
                ? responseNote
                : { responseNote };
            return await api.post(`/bm03/stop-reviews/${reviewId}/respond-more-info`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Đã xảy ra lỗi khi gửi phản hồi bổ sung cho đề xuất dừng đề tài');
        }
    },
};

export default bm03Service;
