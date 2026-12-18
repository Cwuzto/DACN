const gradeAppealService = require('../services/gradeAppealService');

const listGradeAppeals = async (req, res, next) => {
    try {
        const data = await gradeAppealService.listGradeAppeals(req.query, req.user);
        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const createGradeAppeal = async (req, res, next) => {
    try {
        const data = await gradeAppealService.createGradeAppeal({
            registrationId: req.body.registrationId,
            reason: req.body.reason,
            evidenceUrl: req.body.evidenceUrl,
            actor: req.user,
            req,
        });
        res.status(201).json({
            success: true,
            message: 'Đã gửi đơn phúc khảo điểm bảo vệ thành công.',
            data,
        });
    } catch (error) {
        next(error);
    }
};

const recordAcademicReview = async (req, res, next) => {
    try {
        const data = await gradeAppealService.recordAcademicReview({
            id: req.params.id,
            note: req.body.note,
            actor: req.user,
            req,
        });
        res.json({ success: true, message: 'Đã ghi nhận thẩm định hồ sơ phúc khảo.', data });
    } catch (error) {
        next(error);
    }
};

const decideGradeAppeal = async (req, res, next) => {
    try {
        const data = await gradeAppealService.decideGradeAppeal({
            id: req.params.id,
            decision: req.body.decision,
            finalDecisionNote: req.body.finalDecisionNote,
            actor: req.user,
            req,
        });
        res.json({
            success: true,
            message: req.body.decision === 'APPROVE_REGRADE'
                ? 'Đã chấp thuận phúc khảo và mở khóa chấm lại.'
                : 'Đã bác đơn phúc khảo điểm.',
            data,
        });
    } catch (error) {
        next(error);
    }
};

const resolveGradeAppeal = async (req, res, next) => {
    try {
        const data = await gradeAppealService.resolveGradeAppeal({
            id: req.params.id,
            updatedScoreSnapshot: req.body.updatedScoreSnapshot,
            finalDecisionNote: req.body.finalDecisionNote,
            actor: req.user,
            req,
        });
        res.json({ success: true, message: 'Đã hoàn tất đơn phúc khảo điểm.', data });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    listGradeAppeals,
    createGradeAppeal,
    recordAcademicReview,
    decideGradeAppeal,
    resolveGradeAppeal,
};

