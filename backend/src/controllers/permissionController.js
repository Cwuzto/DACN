const prisma = require('../config/database');
const {
  listPermissions,
  listGroups,
  getGroupById,
  createGroup,
  updateGroup,
  deleteGroup,
} = require('../services/permissionService');
const { auditLog } = require('../services/auditLogService');
const getRequestIp = (req) => req.ip || req.headers['x-forwarded-for'] || null;

const listAllPermissions = async (req, res, next) => {
  try {
    const permissions = await listPermissions();
    res.json({ success: true, data: permissions });
  } catch (error) {
    next(error);
  }
};

const listAllGroups = async (req, res, next) => {
  try {
    const result = await listGroups(req.user);
    if (Array.isArray(result)) {
      return res.json({ success: true, data: result });
    }
    res.json({ success: true, data: result.groups, meta: result.meta });
  } catch (error) {
    next(error);
  }
};

const getGroup = async (req, res, next) => {
  try {
    const group = await getGroupById(req.params.id);
    if (!group) return res.status(404).json({ success: false, message: 'Không tìm thấy nhóm quyền.' });
    res.json({ success: true, data: group });
  } catch (error) {
    next(error);
  }
};

const createNewGroup = async (req, res, next) => {
  try {
    const { code, name, description, permissionCodes } = req.body;
    if (!code || !name) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập mã và tên nhóm quyền.' });
    }
    if (await prisma.permissionGroup.findUnique({ where: { code } })) {
      return res.status(400).json({ success: false, message: 'Mã nhóm quyền đã tồn tại.' });
    }
    const group = await createGroup({ code, name, description, permissionCodes }, req.user);
    res.status(201).json({ success: true, message: 'Tạo nhóm quyền thành công.', data: group });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.errorCode || error.code || 'PROTECTED_PERMISSION_MODIFICATION_FORBIDDEN',
        code: error.code,
        message: error.message,
      });
    }
    next(error);
  }
};

const updateExistingGroup = async (req, res, next) => {
  try {
    const { name, description, permissionCodes } = req.body;
    const existing = await getGroupById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy nhóm quyền.' });
    }
    const group = await updateGroup(req.params.id, { name, description, permissionCodes }, req.user);
    res.json({ success: true, message: 'Cập nhật nhóm quyền thành công.', data: group });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.errorCode || error.code || 'PROTECTED_PERMISSION_MODIFICATION_FORBIDDEN',
        code: error.code,
        message: error.message,
      });
    }
    next(error);
  }
};

const deleteExistingGroup = async (req, res, next) => {
  try {
    const existing = await getGroupById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy nhóm quyền.' });
    }
    await deleteGroup(req.params.id, req.user);
    res.json({ success: true, message: 'Xóa nhóm quyền thành công.' });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.errorCode || error.code || 'PROTECTED_PERMISSION_MODIFICATION_FORBIDDEN',
        code: error.code,
        message: error.message,
      });
    }
    next(error);
  }
};

const getMatrix = async (req, res, next) => {
  try {
    const { getPermissionMatrix } = require('../services/permissionService');
    const matrix = await getPermissionMatrix();
    res.json({ success: true, data: matrix, message: 'Lấy ma trận phân quyền thành công.' });
  } catch (error) {
    next(error);
  }
};

const bulkUpdateMatrix = async (req, res, next) => {
  try {
    const { bulkUpdatePermissionMatrix } = require('../services/permissionService');
    const result = await bulkUpdatePermissionMatrix(req.body, {
      ...req.user,
      ip: getRequestIp(req),
    });
    res.json(result);
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.errorCode || error.code || 'PROTECTED_PERMISSION_MODIFICATION_FORBIDDEN',
        code: error.code,
        message: error.message,
      });
    }
    next(error);
  }
};

module.exports = {
  listAllPermissions,
  listAllGroups,
  getGroup,
  createNewGroup,
  updateExistingGroup,
  deleteExistingGroup,
  getMatrix,
  bulkUpdateMatrix,
};
