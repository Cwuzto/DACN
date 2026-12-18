const defenseAbsenceService = require('../services/defenseAbsenceService');

const listAbsenceRequests = async (req, res, next) => {
    try {
        const data = await defenseAbsenceService.listAbsenceRequests(req.query, req.user);
        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const createAbsenceRequest = async (req, res, next) => {
    try {
        const data = await defenseAbsenceService.createAbsenceRequest({
            registrationId: req.body.registrationId,
            reason: req.body.reason,
            evidenceUrl: req.body.evidenceUrl,
            actor: req.user,
            req,
        });
        res.status(201).json({
            success: true,
            message: 'Đã gửi đơn xin vắng bảo vệ có phép thành công.',
            data,
        });
    } catch (error) {
        next(error);
    }
};

const approveExcusedAbsence = async (req, res, next) => {
    try {
        const data = await defenseAbsenceService.approveExcusedAbsence({
            id: req.params.id,
            reviewNote: req.body.reviewNote,
            actor: req.user,
            req,
        });
        res.json({ success: true, message: 'Đã duyệt vắng bảo vệ có phép.', data });
    } catch (error) {
        next(error);
    }
};

const rejectAbsenceRequest = async (req, res, next) => {
    try {
        const data = await defenseAbsenceService.rejectAbsenceRequest({
            id: req.params.id,
            reviewNote: req.body.reviewNote,
            actor: req.user,
            req,
        });
        res.json({ success: true, message: 'Đã từ chối đơn xin vắng bảo vệ.', data });
    } catch (error) {
        next(error);
    }
};

const assignSupplementaryCouncil = async (req, res, next) => {
    try {
        const data = await defenseAbsenceService.assignSupplementaryCouncil({
            id: req.params.id,
            supplementaryCouncilId: req.body.supplementaryCouncilId,
            reviewNote: req.body.reviewNote,
            actor: req.user,
            req,
        });
        res.json({ success: true, message: 'Đã xếp hội đồng bảo vệ bổ sung thành công.', data });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    listAbsenceRequests,
    createAbsenceRequest,
    approveExcusedAbsence,
    rejectAbsenceRequest,
    assignSupplementaryCouncil,
};

