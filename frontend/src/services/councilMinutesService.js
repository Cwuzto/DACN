import api from './api';

const wrapServiceError = (error, fallbackMessage) => {
    if (error?.success === false) return error;
    return { success: false, message: error?.message || fallbackMessage };
};

const councilMinutesService = {
    get: async (councilId) => {
        try {
            return await api.get(`/councils/${councilId}/minutes`);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể tải biên bản họp Hội đồng');
        }
    },

    save: async (councilId, payload) => {
        try {
            return await api.put(`/councils/${councilId}/minutes`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể lưu biên bản họp Hội đồng');
        }
    },

    approve: async (councilId) => {
        try {
            return await api.post(`/councils/${councilId}/minutes/approve`);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể ký duyệt biên bản họp Hội đồng');
        }
    },

    confirmRevision: async (councilId, registrationId, payload = {}) => {
        try {
            return await api.post(`/councils/${councilId}/minutes/revisions/${registrationId}/confirm`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Không thể xác nhận hoàn tất chỉnh sửa sau bảo vệ');
        }
    },
};

export default councilMinutesService;

