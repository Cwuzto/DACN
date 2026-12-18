const administrativeDecisionService = require('../services/administrativeDecisionService');

const listDecisions = async (req, res, next) => {
    try {
        const data = await administrativeDecisionService.listDecisions(req.query);
        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const getDecisionById = async (req, res, next) => {
    try {
        const data = await administrativeDecisionService.getDecisionById(req.params.id);
        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const issueDecision = async (req, res, next) => {
    try {
        const data = await administrativeDecisionService.issueDecision({
            semesterId: req.body.semesterId,
            councilId: req.body.councilId,
            decisionType: req.body.decisionType,
            decisionNumber: req.body.decisionNumber,
            title: req.body.title,
            signedDate: req.body.signedDate,
            signerName: req.body.signerName,
            signerTitle: req.body.signerTitle,
            preambleText: req.body.preambleText,
            actor: req.user,
            req,
        });
        res.status(201).json({
            success: true,
            message: 'Đã ban hành Quyết định hành chính thành công.',
            data,
        });
    } catch (error) {
        next(error);
    }
};

const revokeDecision = async (req, res, next) => {
    try {
        const data = await administrativeDecisionService.revokeDecision({
            id: req.params.id,
            revokeReason: req.body.revokeReason,
            actor: req.user,
            req,
        });
        res.json({ success: true, message: 'Đã thu hồi Quyết định hành chính.', data });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    listDecisions,
    getDecisionById,
    issueDecision,
    revokeDecision,
};

