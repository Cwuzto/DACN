const administrativeDecisionService = require('../services/administrativeDecisionService');
const {
    buildAdministrativeDecisionDocx,
    buildContentDisposition,
    sanitizeFileSegment,
} = require('../services/decisionDocxService');

const getNextDecisionNumber = async (req, res, next) => {
    try {
        const data = await administrativeDecisionService.suggestNextDecisionNumber({
            semesterId: req.query.semesterId,
            decisionType: req.query.decisionType,
            signedDate: req.query.signedDate,
        });
        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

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

const exportDecisionDocx = async (req, res, next) => {
    try {
        const decision = await administrativeDecisionService.getDecisionById(req.params.id);
        const buffer = await buildAdministrativeDecisionDocx(decision);
        const numberSlug = sanitizeFileSegment(decision.decisionNumber, `QD_${decision.id}`);
        const typeSlug = sanitizeFileSegment(decision.decisionType, 'HanhChinh');
        const asciiName = `QuyetDinh_${typeSlug}_${numberSlug}.docx`;
        const utf8Name = `QuyetDinh_${decision.decisionType || 'HanhChinh'}_${decision.decisionNumber || decision.id}.docx`;

        res.setHeader(
            'Content-Type',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        );
        res.setHeader('Content-Disposition', buildContentDisposition(utf8Name, asciiName));
        res.setHeader('Content-Length', buffer.length);
        res.send(buffer);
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

const attachSignedPdf = async (req, res, next) => {
    try {
        const data = await administrativeDecisionService.attachSignedPdf({
            id: req.params.id,
            assetId: req.body.assetId,
            actor: req.user,
            req,
        });
        res.json({ success: true, message: 'Đã đính kèm bản scan PDF Quyết định.', data });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getNextDecisionNumber,
    listDecisions,
    getDecisionById,
    exportDecisionDocx,
    issueDecision,
    revokeDecision,
    attachSignedPdf,
};

