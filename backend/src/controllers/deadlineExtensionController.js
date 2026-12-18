const deadlineExtensionService = require('../services/deadlineExtensionService');

const listDeadlineExtensions = async (req, res, next) => {
    try {
        const result = await deadlineExtensionService.listDeadlineExtensions(req.query, req.user);
        res.json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
};

const createDeadlineExtension = async (req, res, next) => {
    try {
        const data = await deadlineExtensionService.createDeadlineExtension({
            registrationId: req.body.registrationId,
            milestoneType: req.body.milestoneType,
            requestedDeadline: req.body.requestedDeadline,
            reason: req.body.reason,
            evidenceUrl: req.body.evidenceUrl,
            directApprove: req.body.directApprove,
            reviewNote: req.body.reviewNote,
            actor: req.user,
            req,
        });
        res.status(201).json({
            success: true,
            message: data.status === 'APPROVED'
                ? 'Đã cấp gia hạn hạn nộp cá nhân thành công.'
                : 'Đã gửi đơn xin gia hạn hạn nộp thành công.',
            data,
        });
    } catch (error) {
        next(error);
    }
};

const approveDeadlineExtension = async (req, res, next) => {
    try {
        const data = await deadlineExtensionService.approveDeadlineExtension({
            id: req.params.id,
            approvedDeadline: req.body.approvedDeadline,
            reviewNote: req.body.reviewNote,
            actor: req.user,
            req,
        });
        res.json({ success: true, message: 'Đã phê duyệt gia hạn hạn nộp.', data });
    } catch (error) {
        next(error);
    }
};

const rejectDeadlineExtension = async (req, res, next) => {
    try {
        const data = await deadlineExtensionService.rejectDeadlineExtension({
            id: req.params.id,
            reviewNote: req.body.reviewNote,
            actor: req.user,
            req,
        });
        res.json({ success: true, message: 'Đã từ chối đơn xin gia hạn.', data });
    } catch (error) {
        next(error);
    }
};

const revokeDeadlineExtension = async (req, res, next) => {
    try {
        const data = await deadlineExtensionService.revokeDeadlineExtension({
            id: req.params.id,
            reviewNote: req.body.reviewNote,
            actor: req.user,
            req,
        });
        res.json({ success: true, message: 'Đã thu hồi gia hạn hạn nộp.', data });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    listDeadlineExtensions,
    createDeadlineExtension,
    approveDeadlineExtension,
    rejectDeadlineExtension,
    revokeDeadlineExtension,
};

