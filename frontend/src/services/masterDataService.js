import api from './api';

const wrapServiceError = (error, fallbackMessage) => {
    if (error?.success === false) return error;
    return { success: false, message: fallbackMessage };
};

export const masterDataService = {
    // Danh mục loại đồ án (ProjectCatalog)
    getProjectCatalogs: async (params = undefined) => {
        try {
            return await api.get('/master-data/project-catalogs', params ? { params } : undefined);
        } catch (error) {
            throw wrapServiceError(error, 'Đã xảy ra lỗi khi tải danh mục loại đồ án');
        }
    },

    createProjectCatalog: async (data) => {
        try {
            return await api.post('/master-data/project-catalogs', data);
        } catch (error) {
            throw wrapServiceError(error, 'Đã xảy ra lỗi khi thêm loại đồ án mới');
        }
    },

    updateProjectCatalog: async (id, data) => {
        try {
            return await api.put(`/master-data/project-catalogs/${id}`, data);
        } catch (error) {
            throw wrapServiceError(error, 'Đã xảy ra lỗi khi cập nhật loại đồ án');
        }
    },

    deleteProjectCatalog: async (id) => {
        try {
            return await api.delete(`/master-data/project-catalogs/${id}`);
        } catch (error) {
            throw wrapServiceError(error, 'Đã xảy ra lỗi khi xóa loại đồ án');
        }
    },

    // Danh mục Bộ môn & Ngành học (AcademicUnit)
    getAcademicUnits: async (params = undefined) => {
        try {
            return await api.get('/master-data/academic-units', params ? { params } : undefined);
        } catch (error) {
            throw wrapServiceError(error, 'Đã xảy ra lỗi khi tải danh mục bộ môn / ngành học');
        }
    },

    createAcademicUnit: async (data) => {
        try {
            return await api.post('/master-data/academic-units', data);
        } catch (error) {
            throw wrapServiceError(error, 'Đã xảy ra lỗi khi thêm đơn vị học thuật mới');
        }
    },

    updateAcademicUnit: async (id, data) => {
        try {
            return await api.put(`/master-data/academic-units/${id}`, data);
        } catch (error) {
            throw wrapServiceError(error, 'Đã xảy ra lỗi khi cập nhật đơn vị học thuật');
        }
    },

    deleteAcademicUnit: async (id) => {
        try {
            return await api.delete(`/master-data/academic-units/${id}`);
        } catch (error) {
            throw wrapServiceError(error, 'Đã xảy ra lỗi khi xóa đơn vị học thuật');
        }
    },
};

export default masterDataService;

