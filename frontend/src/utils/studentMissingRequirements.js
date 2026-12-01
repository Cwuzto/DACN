/**
 * Đánh giá tập trung các điều kiện còn thiếu của một hồ sơ sinh viên (TopicRegistration)
 * dùng thống nhất cho Admin (Phân công HĐ Đề cương / Bảo vệ) và GVHD (Tổng quan & Hướng dẫn SV).
 */

const OUTLINE_READY_STATUSES = new Set(['BM01_SUBMITTED', 'BM01_RESUBMITTED']);
const OUTLINE_PASSED_OR_BEYOND = new Set([
    'BM01_APPROVED', 'BM01_PASSED',
    'BM02_OPEN', 'BM02_SUBMITTED', 'BM02_NEEDS_REVISION', 'BM02_REVISION_REQUIRED', 'BM02_RESUBMITTED', 'BM02_APPROVED', 'BM02_EXCEPTION_REVIEW',
    'DECISION_ISSUED', 'IN_PROGRESS', 'IN_PROGRESS_BM03', 'BM03_SIGNATURE_PENDING',
    'CHECKPOINT_SIGNATURE_APPEAL_OPEN', 'CHECKPOINT_SIGNATURE_APPEAL_SUBMITTED', 'CHECKPOINT_SIGNATURE_APPEAL_REVIEW', 'SIGNATURE_APPEAL_RESOLVED', 'BM03_PASSED',
    'BM04_REVIEW', 'DEFENSE_READY', 'DEFENSE_ELIGIBLE', 'ELIGIBLE_BY_INSTITUTE',
    'AWAITING_SCORES', 'AWAITING_FINAL_APPROVAL', 'DEFENDED', 'DEFENSE_PASSED',
    'PENDING_INSTITUTE_SIGNATURE', 'ARCHIVE_INCOMPLETE', 'ARCHIVE_REJECTED', 'COMPLETED',
]);
const DEFENSE_READY_STATUSES = new Set(['DEFENSE_READY', 'DEFENSE_ELIGIBLE', 'ELIGIBLE_BY_INSTITUTE']);

export function getStudentMissingRequirements(reg, options = {}) {
    const phase = options.phase || 'GENERAL';
    const status = String(reg?.status || '').toUpperCase();
    const mentorId = reg?.topic?.mentorId ?? reg?.topic?.mentor?.id ?? reg?.mentorId ?? null;
    const hasOutlineCouncil = Boolean(reg?.outlineCouncilId);
    const hasDefenseCouncil = Boolean(reg?.defenseCouncilId || reg?.councilId);

    const missingItems = [];

    if (!mentorId) {
        missingItems.push({
            code: 'NO_MENTOR',
            label: 'Chưa có GVHD',
            detail: 'Đề tài chưa được phân công giảng viên hướng dẫn.',
            severity: 'error',
        });
    }

    if (status === 'PENDING') {
        missingItems.push({
            code: 'TOPIC_PENDING_APPROVAL',
            label: 'Chờ GVHD duyệt đăng ký',
            detail: 'GVHD chưa phê duyệt nguyện vọng đăng ký đề tài của sinh viên.',
            severity: 'warning',
        });
    } else if (status === 'APPROVED' || status === 'REGISTERED') {
        missingItems.push({
            code: 'BM01_NOT_SUBMITTED',
            label: 'Chưa nộp đề cương',
            detail: 'Sinh viên chưa nộp file Đề cương nghiên cứu chi tiết (BM01) lên hệ thống.',
            severity: 'warning',
        });
    } else if (status === 'BM01_NEEDS_REVISION') {
        missingItems.push({
            code: 'BM01_REVISION_PENDING',
            label: 'Chưa hoàn tất sửa đề cương',
            detail: 'Đề cương cần chỉnh sửa theo góp ý của Hội đồng và chờ GVHD xác nhận lại.',
            severity: 'warning',
        });
    } else if (status === 'BM01_PASSED' || status === 'BM02_OPEN') {
        missingItems.push({
            code: 'BM02_NOT_SUBMITTED',
            label: 'Chưa nộp đơn BM02',
            detail: 'Sinh viên cần hoàn thiện và nộp Đơn đăng ký đề tài chính thức (BM02).',
            severity: 'warning',
        });
    } else if (status === 'BM02_NEEDS_REVISION' || status === 'BM02_REVISION_REQUIRED') {
        missingItems.push({
            code: 'BM02_REVISION_PENDING',
            label: 'Cần sửa đơn BM02',
            detail: 'Đơn đăng ký đề tài chính thức cần chỉnh sửa theo yêu cầu của Viện.',
            severity: 'warning',
        });
    } else if (status === 'BM03_SIGNATURE_PENDING') {
        missingItems.push({
            code: 'BM03_SIGNATURE_PENDING',
            label: 'Chưa ký xác nhận tiến độ',
            detail: 'Sinh viên chưa ký xác nhận biên bản đánh giá tiến độ BM03.',
            severity: 'warning',
        });
    } else if (status === 'BM03_PASSED' || status === 'BM04_REVIEW') {
        missingItems.push({
            code: 'BM04_NOT_APPROVED',
            label: 'Chưa có nhận xét bảo vệ (BM04)',
            detail: 'GVHD chưa hoàn tất phiếu nhận xét đồng ý cho sinh viên ra bảo vệ.',
            severity: 'warning',
        });
    } else if (status === 'DEFENSE_PASSED' || status === 'ARCHIVE_INCOMPLETE' || status === 'ARCHIVE_REJECTED') {
        missingItems.push({
            code: 'ARCHIVE_INCOMPLETE',
            label: 'Chưa hoàn tất hồ sơ lưu chiểu',
            detail: 'Sinh viên cần nộp đủ 4/4 tài liệu sau bảo vệ để hoàn tất lưu chiểu.',
            severity: 'warning',
        });
    }

    const isEligibleForOutlineCouncil =
        hasOutlineCouncil ||
        (OUTLINE_READY_STATUSES.has(status) && Boolean(mentorId));

    const isEligibleForDefenseCouncil =
        hasDefenseCouncil ||
        (DEFENSE_READY_STATUSES.has(status) && Boolean(mentorId));

    if (phase === 'DEFENSE_COUNCIL' && !isEligibleForDefenseCouncil && missingItems.length === 0) {
        if (!OUTLINE_PASSED_OR_BEYOND.has(status)) {
            missingItems.push({
                code: 'OUTLINE_NOT_PASSED',
                label: 'Chưa đạt đề cương',
                detail: 'Sinh viên chưa hoàn tất xét duyệt đề cương.',
                severity: 'warning',
            });
        } else {
            missingItems.push({
                code: 'NOT_DEFENSE_READY',
                label: 'Chưa đủ điều kiện bảo vệ',
                detail: 'Hồ sơ chưa đạt trạng thái đủ điều kiện bảo vệ từ GVHD.',
                severity: 'warning',
            });
        }
    }

    const isAlreadyPassedOutline = phase === 'OUTLINE_REVIEW' && OUTLINE_PASSED_OR_BEYOND.has(status);

    return {
        isEligibleForOutlineCouncil,
        isEligibleForDefenseCouncil,
        isAlreadyPassedOutline,
        missingItems,
        primaryMissing: missingItems[0] || null,
        summaryText: missingItems.map((item) => item.label).join(', '),
    };
}

