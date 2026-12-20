export const ARCHIVE_FILTER_STATUS_OPTIONS = [
    { value: 'ALL', label: 'Tất cả trạng thái đối soát' },
    { value: 'NOT_SUBMITTED', label: 'Chưa nộp hồ sơ' },
    { value: 'PARTIAL', label: 'Nộp thiếu tài liệu' },
    { value: 'SUBMITTED', label: 'Đã nộp - Chờ GVHD duyệt' },
    { value: 'MENTOR_APPROVED', label: 'GVHD đã duyệt - Chờ Thư ký' },
    { value: 'ACADEMIC_AFFAIRS_APPROVED', label: 'Thư ký đã duyệt' },
    { value: 'PENDING_INSTITUTE_SIGNATURE', label: 'Chờ Giám đốc chương trình ký' },
    { value: 'COMPLETED', label: 'Hoàn tất lưu chiểu' },
    { value: 'REVISION_REQUIRED', label: 'Yêu cầu nộp lại' },
    { value: 'ARCHIVE_INCOMPLETE', label: 'Quá hạn / Chưa hoàn tất' },
    { value: 'ARCHIVE_REJECTED', label: 'Bị từ chối' },
];

export const ARCHIVE_STATUS_TAG_MAP = {
    NOT_SUBMITTED: { label: 'Chưa nộp', color: 'default', shortLabel: 'Chưa nộp' },
    PARTIAL: { label: 'Nộp thiếu', color: 'warning', shortLabel: 'Nộp thiếu' },
    SUBMITTED: { label: 'Chờ GVHD duyệt', color: 'processing', shortLabel: 'Chờ GVHD' },
    MENTOR_APPROVED: { label: 'GVHD đã duyệt', color: 'cyan', shortLabel: 'Chờ Thư ký' },
    ACADEMIC_AFFAIRS_APPROVED: { label: 'Thư ký đã duyệt', color: 'geekblue', shortLabel: 'Thư ký duyệt' },
    PENDING_INSTITUTE_SIGNATURE: { label: 'Chờ Giám đốc chương trình ký', color: 'purple', shortLabel: 'Chờ ký GXN' },
    APPROVED: { label: 'Đã nghiệm thu', color: 'success', shortLabel: 'Đã nghiệm thu' },
    COMPLETED: { label: 'Hoàn tất lưu chiểu', color: 'success', shortLabel: 'Hoàn tất' },
    REVISION_REQUIRED: { label: 'Yêu cầu nộp lại', color: 'warning', shortLabel: 'Cần nộp lại' },
    ARCHIVE_INCOMPLETE: { label: 'Quá hạn / Chưa hoàn tất', color: 'error', shortLabel: 'Quá hạn' },
    ARCHIVE_REJECTED: { label: 'Bị từ chối', color: 'error', shortLabel: 'Từ chối' },
};

export const REQUIRED_DOC_SLOTS = [
    { key: 'REPORT_PDF', label: 'Báo cáo toàn văn (PDF)', shortLabel: 'PDF' },
    { key: 'REPORT_WORD', label: 'Báo cáo toàn văn (Word)', shortLabel: 'Word' },
    { key: 'SLIDE_PPTX', label: 'Slide trình chiếu', shortLabel: 'Slide' },
    { key: 'DEMO_VIDEO', label: 'Video demo', shortLabel: 'Video' },
];

export const EXPORT_DOCUMENT_TYPE_OPTIONS = [
    { value: 'REPORT_PDF', label: 'Báo cáo toàn văn (PDF)' },
    { value: 'REPORT_WORD', label: 'Báo cáo toàn văn (Word)' },
    { value: 'SLIDE_PPTX', label: 'Slide trình chiếu' },
    { value: 'BM03', label: 'Phiếu theo dõi tiến độ (BM03)' },
    { value: 'BM04', label: 'Phiếu nhận xét GVHD (BM04)' },
    { value: 'CLEARANCE_CERTIFICATE', label: 'Giấy xác nhận hoàn thành' },
];

export const DEFAULT_EXPORT_DOCUMENT_TYPES = EXPORT_DOCUMENT_TYPE_OPTIONS.map((item) => item.value);

export function resolveArchiveStatusKey(record) {
    if (!record) return 'NOT_SUBMITTED';
    const archiveStatus = record.archive?.status;
    if (archiveStatus && archiveStatus !== 'SUBMITTED') {
        return archiveStatus;
    }
    if (record.submissionState) {
        return record.submissionState;
    }
    return archiveStatus || record.status || 'NOT_SUBMITTED';
}

