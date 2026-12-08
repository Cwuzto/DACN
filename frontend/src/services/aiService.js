import api, { API_BASE_URL } from './api';
import { normalizeApiError } from '../utils/apiError';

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
    chatRegulation: async (payload, config = {}) => {
        try {
            return await api.post('/ai/regulation-chat', payload, { timeout: AI_REQUEST_TIMEOUT_MS, ...config });
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tra cứu quy chế học vụ với AI');
        }
    },

    /**
     * 6b. Trợ lý hỏi đáp quy chế học vụ (Streaming SSE)
     */
    chatRegulationStream: async (payload, { signal, onMeta, onToken, onDone } = {}) => {
        const token =
            (typeof localStorage !== 'undefined' && localStorage.getItem('token')) ||
            (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('token'));

        const response = await fetch(`${API_BASE_URL}/ai/regulation-chat/stream`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'text/event-stream',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify(payload),
            signal,
        });

        if (!response.ok) {
            let errData = null;
            try {
                errData = await response.json();
            } catch {}
            throw normalizeApiError({
                response: {
                    status: response.status,
                    data: errData || { success: false, message: 'Không thể tra cứu quy chế học vụ với AI' },
                },
            });
        }

        if (!response.body || typeof response.body.getReader !== 'function') {
            // Fallback for environments without ReadableStream
            const fallbackRes = await aiService.chatRegulation(payload, { signal });
            if (fallbackRes?.success && fallbackRes.data) {
                onMeta?.(fallbackRes.data);
                if (fallbackRes.data.reply) onToken?.(fallbackRes.data.reply);
                onDone?.(fallbackRes.data);
                return fallbackRes.data;
            }
            throw wrapServiceError(fallbackRes, 'Không thể tra cứu quy chế học vụ với AI');
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let finalData = null;

        const dispatchEventBlock = (block) => {
            const lines = block.split(/\r?\n/);
            let eventName = 'message';
            const dataLines = [];
            for (const line of lines) {
                if (line.startsWith('event:')) {
                    eventName = line.slice(6).trim();
                } else if (line.startsWith('data:')) {
                    dataLines.push(line.slice(5).trim());
                }
            }
            if (dataLines.length === 0) return;
            let parsed;
            try {
                parsed = JSON.parse(dataLines.join('\n'));
            } catch {
                return;
            }

            if (eventName === 'meta') {
                onMeta?.(parsed);
            } else if (eventName === 'token') {
                if (parsed?.delta) onToken?.(parsed.delta);
            } else if (eventName === 'done') {
                finalData = parsed?.data || parsed;
                onDone?.(finalData);
            } else if (eventName === 'error') {
                throw new Error(parsed?.message || 'Không thể tra cứu quy chế học vụ với AI');
            }
        };

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const parts = buffer.split(/\r?\n\r?\n/);
            buffer = parts.pop() || '';
            for (const part of parts) {
                if (part.trim()) dispatchEventBlock(part);
            }
        }

        if (buffer.trim()) {
            dispatchEventBlock(buffer);
        }

        return finalData;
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

