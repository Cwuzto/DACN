const councilMinutesService = require('../services/councilMinutesService');

const getCouncilMinutes = async (req, res, next) => {
    try {
        const data = await councilMinutesService.getCouncilMinutes(req.params.id, req.user);
        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const upsertCouncilMinutes = async (req, res, next) => {
    try {
        const data = await councilMinutesService.upsertCouncilMinutes({
            councilId: req.params.id,
            meetingDate: req.body.meetingDate,
            location: req.body.location,
            summaryText: req.body.summaryText,
            conclusionsText: req.body.conclusionsText,
            postDefenseRevisions: req.body.postDefenseRevisions,
            actor: req.user,
            req,
        });
        res.json({ success: true, message: 'Đã lưu biên bản họp Hội đồng.', data });
    } catch (error) {
        next(error);
    }
};

const approveCouncilMinutes = async (req, res, next) => {
    try {
        const data = await councilMinutesService.approveCouncilMinutes({
            councilId: req.params.id,
            actor: req.user,
            req,
        });
        res.json({ success: true, message: 'Đã ký duyệt biên bản họp Hội đồng.', data });
    } catch (error) {
        next(error);
    }
};

const confirmPostDefenseRevision = async (req, res, next) => {
    try {
        const data = await councilMinutesService.confirmPostDefenseRevision({
            councilId: req.params.id,
            registrationId: req.params.registrationId,
            note: req.body.note,
            actor: req.user,
            req,
        });
        res.json({ success: true, message: 'Đã xác nhận sinh viên hoàn tất chỉnh sửa sau bảo vệ.', data });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getCouncilMinutes,
    upsertCouncilMinutes,
    approveCouncilMinutes,
    confirmPostDefenseRevision,
};

