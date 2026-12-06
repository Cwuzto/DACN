import api from './api';

const AI_REQUEST_TIMEOUT_MS = 180000;

const wrapServiceError = (error, fallbackMessage) => {
    if (error?.success === false) return error;
    return { success: false, message: fallbackMessage };
};

const aiService = {
    /**
     * 1. BM01 Copilot: Đánh giá đề cương 5 chiều logic và đưa ra gợi ý hoàn thiện
     * @param {{ registrationId?: number, outlineContent?: object, assetId?: number|string, fileUrl?: string }} payload
     */
    analyzeBM01: async (payload) => {
        try {
            return await api.post('/ai/bm01-copilot', payload, { timeout: AI_REQUEST_TIMEOUT_MS });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể đánh giá đề cương với AI');
        }
    },

    /**
     * 2. Phát hiện tương đồng đề tài & gợi ý tên đề tài khoa học
     * @param {{ title: string, summary?: string, semesterId?: number }} payload
     */
    checkTopicSimilarity: async (payload) => {
        try {
            return await api.post('/ai/topic-similarity', payload, { timeout: AI_REQUEST_TIMEOUT_MS });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể kiểm tra tính mới đề tài với AI');
        }
    },

    /**
     * 3. Đối soát hồ sơ lưu chiểu tự động (Tên pháp lý BM02/BM02-A, MSSV, GVHD, Tính đồng bộ)
     * @param {number} registrationId
     */
    crossCheckArchive: async (registrationId) => {
        try {
            return await api.post('/ai/cross-check-archive', { registrationId }, { timeout: AI_REQUEST_TIMEOUT_MS });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể đối soát hồ sơ lưu chiểu với AI');
        }
    },

    /**
     * 4. Gợi ý nhận xét học thuật & rubric tự động
     * @param {{ contextType?: string, topicTitle?: string, studentName?: string, scores?: object, notes?: string, registrationId?: number, assetId?: number|string, fileUrl?: string }} payload
     */
    generateFeedback: async (payload) => {
        try {
            return await api.post('/ai/generate-feedback', payload, { timeout: AI_REQUEST_TIMEOUT_MS });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tạo gợi ý nhận xét với AI');
        }
    },

    /**
     * 5. Gợi ý bộ câu hỏi phản biện & chất vấn hội đồng
     * @param {{ topicTitle: string, description?: string, technologies?: string, major?: string }} payload
     */
    generateDefenseQuestions: async (payload) => {
        try {
            return await api.post('/ai/generate-defense-questions', payload, { timeout: AI_REQUEST_TIMEOUT_MS });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tạo câu hỏi phản biện với AI');
        }
    },

    /**
     * 6. Trợ lý hỏi đáp quy chế học vụ & tra cứu sổ tay đồ án
     * @param {{ message: string, history?: Array<{ role: string, content: string }> }} payload
     */
    chatRegulation: async (payload) => {
        try {
            return await api.post('/ai/regulation-chat', payload, { timeout: AI_REQUEST_TIMEOUT_MS });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tra cứu quy chế học vụ với AI');
        }
    },

    /**
     * 7. Gợi ý nhận xét đánh giá BM04 từ tiến độ thực tế BM03
     * @param {{ registrationId: number }} payload
     */
    generateBM04Suggestions: async (payload) => {
        try {
            return await api.post('/ai/bm04-suggestion', payload, { timeout: AI_REQUEST_TIMEOUT_MS });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tạo gợi ý Phiếu nhận xét từ AI');
        }
    },
};

export default aiService;

