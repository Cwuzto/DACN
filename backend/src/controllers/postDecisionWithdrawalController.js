const postDecisionWithdrawalService = require('../services/postDecisionWithdrawalService');

const listWithdrawalRequests = async (req, res, next) => {
    try {
        const data = await postDecisionWithdrawalService.listWithdrawalRequests(req.query, req.user);
        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const getWithdrawalRequestById = async (req, res, next) => {
    try {
        const data = await postDecisionWithdrawalService.getWithdrawalRequestById(req.params.id, req.user);
        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const createWithdrawalRequest = async (req, res, next) => {
    try {
        const data = await postDecisionWithdrawalService.createWithdrawalRequest({
            registrationId: req.body.registrationId,
            requestType: req.body.requestType,
            reason: req.body.reason,
            evidenceUrl: req.body.evidenceUrl,
            actor: req.user,
            req,
        });
        res.status(201).json({
            success: true,
            message: 'Đã nộp đơn xin rút / bảo lưu đề tài thành công.',
            data,
        });
    } catch (error) {
        next(error);
    }
};

const cancelWithdrawalRequest = async (req, res, next) => {
    try {
        const data = await postDecisionWithdrawalService.cancelWithdrawalRequest({
            id: req.params.id,
            actor: req.user,
            req,
        });
        res.json({ success: true, message: 'Đã hủy đơn xin rút / bảo lưu.', data });
    } catch (error) {
        next(error);
    }
};

const advisorReviewWithdrawal = async (req, res, next) => {
    try {
        const data = await postDecisionWithdrawalService.advisorReviewWithdrawal({
            id: req.params.id,
            advisorComment: req.body.advisorComment,
            actor: req.user,
            req,
        });
        res.json({ success: true, message: 'Đã xác nhận ý kiến GVHD và chuyển hồ sơ lên Viện.', data });
    } catch (error) {
        next(error);
    }
};

const recordAcademicAffairsNote = async (req, res, next) => {
    try {
        const data = await postDecisionWithdrawalService.recordAcademicAffairsNote({
            id: req.params.id,
            note: req.body.note,
            escalateToInstitute: req.body.escalateToInstitute,
            actor: req.user,
            req,
        });
        res.json({ success: true, message: 'Đã ghi nhận ý kiến thẩm định của Giáo vụ.', data });
    } catch (error) {
        next(error);
    }
};

const decideWithdrawalRequest = async (req, res, next) => {
    try {
        const idempotencyKey = req.headers['idempotency-key'] || req.headers['x-idempotency-key'];
        const data = await postDecisionWithdrawalService.decideWithdrawalRequest({
            id: req.params.id,
            decision: req.body.decision,
            decisionNumber: req.body.decisionNumber,
            reviewNote: req.body.reviewNote,
            actor: req.user,
            idempotencyKey,
            req,
        });
        res.json({
            success: true,
            message: req.body.decision === 'APPROVE'
                ? 'Đã phê duyệt đơn xin rút / bảo lưu đề tài.'
                : 'Đã từ chối đơn xin rút / bảo lưu đề tài.',
            data,
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    listWithdrawalRequests,
    getWithdrawalRequestById,
    createWithdrawalRequest,
    cancelWithdrawalRequest,
    advisorReviewWithdrawal,
    recordAcademicAffairsNote,
    decideWithdrawalRequest,
};

