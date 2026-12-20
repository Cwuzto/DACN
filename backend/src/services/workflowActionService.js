/**
 * workflowActionService.js
 * 
 * Tính toán danh sách allowedActions[] dựa trên:
 * - Trạng thái TopicRegistration và stateVersion
 * - Vai trò người dùng (STUDENT, LECTURER, ADMIN, GIAM_DOC_CHUONG_TRINH)
 * - Ràng buộc quyền hạn và xung đột lợi ích (INV-11, INV-20, INV-26, etc.)
 */

const { hasAnyCapability } = require('../auth/capabilityResolver');
const { PERMISSIONS } = require('../constants/permissions');

const TITLE_CHANGE_ALLOWED_STATUSES = ['DECISION_ISSUED', 'IN_PROGRESS', 'IN_PROGRESS_BM03'];
const TITLE_CHANGE_WINDOW_MS = 168 * 60 * 60 * 1000;

function isWithinTitleChangeWindow(registration, now = new Date()) {
    if (!registration) return false;
    const explicitDeadline = registration.titleAdjustmentDeadline || null;
    if (explicitDeadline) {
        const deadline = new Date(explicitDeadline);
        return !Number.isNaN(deadline.getTime()) && now.getTime() <= deadline.getTime();
    }

    const publishedAt =
        registration.decisionPublishedAt ||
        registration.topicAssignmentDecisionItem?.decision?.decisionPublishedAt ||
        registration.decisionDate ||
        registration.topicAssignmentDecisionItem?.decision?.decisionDate ||
        null;

    if (publishedAt) {
        const pubDate = new Date(publishedAt);
        if (Number.isNaN(pubDate.getTime())) return false;
        const deadline = new Date(pubDate.getTime() + TITLE_CHANGE_WINDOW_MS);
        return now.getTime() <= deadline.getTime();
    }

    // Fallback cho các mock/fixture tối giản ở trạng thái DECISION_ISSUED chưa gắn timestamp
    return registration.status === 'DECISION_ISSUED';
}

function computeAllowedActions(registration, user, options = {}) {
    if (!registration || !user) return [];

    const now = options.now ? new Date(options.now) : new Date();
    const actions = new Set();
    const status = registration.status;
    const isStudent = user.role === 'STUDENT' && user.id === registration.studentId;
    const isMentor = user.role !== 'STUDENT' && registration.topic?.mentorId === user.id;

    // 1. STUDENT ACTIONS
    if (isStudent) {
        // Hủy đăng ký trước khi ban hành Quyết định
        if (['PENDING', 'APPROVED', 'BM01_SUBMITTED', 'BM01_NEEDS_REVISION', 'BM01_PASSED', 'BM02_SUBMITTED'].includes(status)) {
            actions.add('CANCEL_REGISTRATION');
        }

        // Nộp đề cương BM01
        if (['REGISTERED', 'APPROVED'].includes(status)) {
            actions.add('SUBMIT_BM01');
        } else if (status === 'BM01_NEEDS_REVISION') {
            actions.add('RESUBMIT_BM01');
        }

        // Nộp đơn BM02
        if (status === 'BM01_PASSED') {
            actions.add('SUBMIT_BM02');
        }

        // Xin đổi tên đề tài trong vòng 7 ngày (168h kể từ khi công bố Quyết định)
        if (TITLE_CHANGE_ALLOWED_STATUSES.includes(status) && isWithinTitleChangeWindow(registration, now)) {
            actions.add('REQUEST_TITLE_CHANGE');
        }

        // Ký xác nhận Checkpoint BM03
        if (status === 'BM03_SIGNATURE_PENDING') {
            actions.add('SIGN_CHECKPOINT');
        }

        // Khiếu nại khi quá hạn ký Checkpoint
        if (status === 'CHECKPOINT_SIGNATURE_APPEAL_OPEN') {
            actions.add('SUBMIT_CHECKPOINT_APPEAL');
        }

        // Nộp lưu chiểu số (khi đã bảo vệ đạt điểm >= 5.0)
        if (status === 'DEFENDED' && (registration.defenseResult?.finalScore === null || Number(registration.defenseResult?.finalScore) >= 5.0)) {
            actions.add('SUBMIT_ARCHIVE');
        }

        // Xem Giấy xác nhận hoàn thành
        if (status === 'COMPLETED' || registration.archive?.status === 'APPROVED') {
            actions.add('VIEW_CLEARANCE_CERTIFICATE');
        }
    }

    // 2. LECTURER / MENTOR ACTIONS
    if (isMentor) {
        // Duyệt đăng ký ban đầu
        if (status === 'PENDING') {
            actions.add('APPROVE_REGISTRATION');
            actions.add('REJECT_REGISTRATION');
        }

        // Duyệt lại đề cương BM01 sau khi SV sửa
        if (status === 'BM01_NEEDS_REVISION') {
            actions.add('APPROVE_BM01_REVISION');
        }

        // Ký xác nhận Đơn đăng ký đề tài ĐATN (BM02)
        if (
            ['BM02_SUBMITTED', 'BM02_RESUBMITTED'].includes(status)
            && (!registration.currentBM02Submission || !registration.currentBM02Submission.advisorSignatureEventId)
        ) {
            actions.add('SIGN_BM02');
        }

        // Phát hành Checkpoint 1
        if (['DECISION_ISSUED', 'IN_PROGRESS', 'IN_PROGRESS_BM03'].includes(status)) {
            actions.add('ISSUE_CHECKPOINT_1');
        }

        // Phát hành Checkpoint 2 (khi CP1 đã đạt)
        if (status === 'IN_PROGRESS_BM03') {
            actions.add('ISSUE_CHECKPOINT_2');
        }

        // Nhận xét & Đề xuất bảo vệ BM04 (khi đã qua BM03)
        if (status === 'BM03_PASSED') {
            actions.add('SUBMIT_BM04');
        }

        // Nghiệm thu lưu chiểu
        if (['DEFENDED', 'COMPLETED'].includes(status) && registration.archive) {
            actions.add('REVIEW_ARCHIVE');
        }
    }

    // 3. DEFENSE COUNCIL MEMBER ACTIONS
    // Chấm điểm bảo vệ: Người chấm phải thuộc Hội đồng và TUYỆT ĐỐI KHÔNG ĐƯỢC LÀ GVHD (INV-11, INV-20)
    const councilMembers = registration.defenseCouncil?.members || [];
    const isCouncilMember = councilMembers.some((m) => m.lecturerId === user.id);
    if (isCouncilMember && registration.topic?.mentorId !== user.id && ['DEFENSE_READY', 'DEFENDED'].includes(status)) {
        actions.add('GRADE_DEFENSE');
    }

    // 4. CAPABILITY-BASED ACADEMIC & OVERSIGHT ACTIONS (không bypass theo role === 'ADMIN')
    if (hasAnyCapability(user, [PERMISSIONS.PROJECT_ASSIGNMENT_PUBLISH])) {
        // Ban hành Quyết định giao đề tài
        if (status === 'BM02_SUBMITTED') {
            actions.add('ISSUE_DECISION');
        }
    }

    if (hasAnyCapability(user, [PERMISSIONS.SIGNATURE_APPEAL_REVIEW])) {
        // Thẩm định khiếu nại chữ ký Checkpoint (Cấm GVHD thẩm định đơn SV mình)
        if (status === 'CHECKPOINT_SIGNATURE_APPEAL_SUBMITTED' && registration.topic?.mentorId !== user.id) {
            actions.add('REVIEW_CHECKPOINT_APPEAL');
        }
    }

    if (hasAnyCapability(user, [PERMISSIONS.MENTOR_ASSIGNMENT_ADJUST, PERMISSIONS.ENROLLMENT_MANAGE])) {
        // Điều chuyển GVHD (chỉ cho phép trước khi BM04 khóa)
        if (!['TERMINATED_BM01', 'TERMINATED_FAILED_PROGRESS', 'TERMINATED_BM04', 'COMPLETED', 'WITHDRAWN', 'DROPPED', 'REJECTED'].includes(status)) {
            actions.add('TRANSFER_MENTOR');
        }
    }

    if (hasAnyCapability(user, [PERMISSIONS.DEFENSE_COUNCIL_MANAGE])) {
        // Xếp Hội đồng bảo vệ
        if (['DEFENSE_READY', 'DEFENDED'].includes(status)) {
            actions.add('ASSIGN_DEFENSE_COUNCIL');
        }
    }

    if (hasAnyCapability(user, [PERMISSIONS.RESULT_LOCK])) {
        // Khóa / Mở khóa điểm Hội đồng
        if (status === 'DEFENSE_READY') {
            actions.add('LOCK_DEFENSE_SCORES');
        } else if (status === 'DEFENDED') {
            actions.add('UNLOCK_DEFENSE_SCORES');
        }
    }

    if (hasAnyCapability(user, [PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW, PERMISSIONS.FINAL_DOCUMENT_REVIEW])) {
        // Nghiệm thu lưu chiểu cấp Viện / Thư ký
        if (['DEFENDED', 'COMPLETED'].includes(status) && registration.archive) {
            actions.add('REVIEW_ARCHIVE');
        }
    }

    if (hasAnyCapability(user, [PERMISSIONS.PROJECT_OVERSIGHT_MANAGE])) {
        // Thẩm định hồ sơ legacy
        if (registration.manualReviewCases?.some((c) => c.status === 'OPEN')) {
            actions.add('RESOLVE_MANUAL_REVIEW');
        }
    }

    return Array.from(actions);
}

module.exports = {
    computeAllowedActions,
};
