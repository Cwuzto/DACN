import api from './api.js';

const wrapServiceError = (error, fallbackMessage) => {
    if (error?.success === false) return error;
    return { success: false, message: fallbackMessage };
};

const advisorAssignmentService = {
    getMyAssignment: async (params = {}) => {
        try {
            return await api.get('/advisor-assignments/me', { params });
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi tải thông tin phân công giảng viên hướng dẫn');
        }
    },

    getSemesterDashboard: async (semesterId) => {
        try {
            return await api.get(`/advisor-assignments/semester/${semesterId}`);
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi tải danh sách sinh viên chưa đăng ký và tải GVHD');
        }
    },

    suggestBalanced: async (semesterId, payload = {}) => {
        try {
            return await api.post(`/advisor-assignments/semester/${semesterId}/suggest`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi tạo gợi ý phân công cân bằng tải');
        }
    },

    assignBatch: async (semesterId, payload) => {
        try {
            return await api.post(`/advisor-assignments/semester/${semesterId}/assign`, payload);
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi lưu phân công giảng viên hướng dẫn');
        }
    },

    cancelAssignment: async (assignmentId) => {
        try {
            return await api.delete(`/advisor-assignments/${assignmentId}`);
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi hủy phân công giảng viên hướng dẫn');
        }
    },
};

export default advisorAssignmentService;

