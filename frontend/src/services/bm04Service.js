import api from './api.js';
import { normalizeApiError } from '../utils/apiError.js';

const wrapServiceError = (error, fallbackMessage) => {
    const normalized = normalizeApiError(error);
    return { ...normalized, message: error?.response?.data?.message || error?.message || fallbackMessage };
};

const bm04Service = {
    respondDefenseReviewMoreInfo: async (reviewId, responseNote) => {
        try {
            const payload = typeof responseNote === 'object' && responseNote !== null
                ? responseNote
                : { responseNote };
            return await api.post(`/bm04/defense-reviews/${reviewId}/respond-more-info`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Đã xảy ra lỗi khi gửi phản hồi bổ sung cho Phiếu nhận xét');
        }
    },
};

export default bm04Service;
