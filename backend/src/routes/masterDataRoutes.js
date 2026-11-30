const router = require('express').Router();
const masterDataController = require('../controllers/masterDataController');
const { authenticate, authorizePermission } = require('../middlewares/auth');
const { PERMISSIONS } = require('../constants/permissions');

const requireMasterDataManage = authorizePermission(
    PERMISSIONS.PROJECT_CATALOG_MANAGE,
    PERMISSIONS.SEMESTER_MANAGE
);

// Danh mục môn / loại đồ án (ProjectCatalog)
router.get('/project-catalogs', authenticate, masterDataController.listProjectCatalogs);
router.post('/project-catalogs', authenticate, requireMasterDataManage, masterDataController.createProjectCatalog);
router.put('/project-catalogs/:id', authenticate, requireMasterDataManage, masterDataController.updateProjectCatalog);
router.delete('/project-catalogs/:id', authenticate, requireMasterDataManage, masterDataController.deleteProjectCatalog);

// Danh mục Bộ môn & Ngành học (AcademicUnit)
router.get('/academic-units', authenticate, masterDataController.listAcademicUnits);
router.post('/academic-units', authenticate, requireMasterDataManage, masterDataController.createAcademicUnit);
router.put('/academic-units/:id', authenticate, requireMasterDataManage, masterDataController.updateAcademicUnit);
router.delete('/academic-units/:id', authenticate, requireMasterDataManage, masterDataController.deleteAcademicUnit);

module.exports = router;
