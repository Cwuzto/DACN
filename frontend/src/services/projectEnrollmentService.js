import api from './api.js';

const wrapServiceError = (error, fallbackMessage) => {
    if (error?.success === false) return error;
    return { success: false, message: fallbackMessage };
};

const projectEnrollmentService = {
    getCatalogs: async () => {
        try {
            return await api.get('/project-enrollments/catalogs');
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi tải danh mục loại đồ án');
        }
    },

    getEnrollments: async (params = {}) => {
        try {
            return await api.get('/project-enrollments', { params });
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi tải danh sách gán môn đồ án');
        }
    },

    getAvailableStudents: async (params = {}) => {
        try {
            return await api.get('/project-enrollments/available-students', { params });
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi tải danh sách sinh viên khả dụng');
        }
    },

    bulkUpsert: async (items) => {
        try {
            return await api.post('/project-enrollments/bulk-upsert', { items });
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi lưu gán môn đồ án');
        }
    },

    /** Gán môn đồ án cho 1 sinh viên */
    createEnrollment: async ({ semesterId, projectCatalogId, studentId, note, status = 'ACTIVE', source = 'MANUAL' }) => {
        try {
            return await projectEnrollmentService.bulkUpsert([
                { semesterId, projectCatalogId, studentId, note, status, source },
            ]);
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi gán môn đồ án');
        }
    },

    /** Gán môn đồ án hàng loạt cho danh sách sinh viên */
    bulkAssign: async ({ semesterId, projectCatalogId, studentIds = [], note, status = 'ACTIVE', source = 'MANUAL' }) => {
        try {
            const items = (studentIds || []).map((studentId) => ({
                semesterId,
                projectCatalogId,
                studentId,
                note,
                status,
                source,
            }));
            return await projectEnrollmentService.bulkUpsert(items);
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi gán môn đồ án hàng loạt');
        }
    },

    deleteEnrollment: async (id) => {
        try {
            return await api.delete(`/project-enrollments/${id}`);
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi xóa gán môn đồ án');
        }
    },

    downloadTemplate: async () => {
        try {
            const raw = await api.get('/project-enrollments/template', {
                responseType: 'blob',
            });
            const blobData = raw && typeof raw === 'object' && !(raw instanceof Blob) && 'data' in raw ? raw.data : raw;
            const url = window.URL.createObjectURL(new Blob([blobData]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', 'Mau_Gan_Mon_Do_An.xlsx');
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
            return { success: true };
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi tải file mẫu gán đồ án');
        }
    },

    downloadEnrollmentTemplate: async () => projectEnrollmentService.downloadTemplate(),

    importEnrollmentsExcel: async (payload) => {
        try {
            return await api.post('/project-enrollments/import-excel', payload);
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi import danh sách gán đồ án');
        }
    },

    importEnrollmentsExcelFile: async ({ file, semesterId, projectCatalogId, dryRun = false }) => {
        try {
            const formData = new FormData();
            if (file) {
                formData.append('file', file);
            }
            if (semesterId !== undefined && semesterId !== null && semesterId !== '') {
                formData.append('semesterId', String(semesterId));
            }
            if (projectCatalogId !== undefined && projectCatalogId !== null && projectCatalogId !== '') {
                formData.append('projectCatalogId', String(projectCatalogId));
            }
            formData.append('dryRun', dryRun ? 'true' : 'false');

            return await api.post('/project-enrollments/import-excel-file', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi import tệp Excel danh sách sinh viên');
        }
    },

    exportEnrollmentsExcel: async (params = {}) => {
        try {
            const raw = await api.get('/project-enrollments/export-excel', {
                params,
                responseType: 'blob',
            });
            const blobData = raw && typeof raw === 'object' && !(raw instanceof Blob) && 'data' in raw ? raw.data : raw;
            const url = window.URL.createObjectURL(new Blob([blobData]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `Danh_sach_gan_do_an_${Date.now()}.xlsx`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
            return { success: true };
        } catch (error) {
            throw wrapServiceError(error, 'Lỗi khi xuất danh sách gán đồ án ra Excel');
        }
    },
};

export default projectEnrollmentService;

