import {
    Alert,
    Avatar,
    Button,
    Card,
    Empty,
    Flex,
    List,
    Popconfirm,
    Progress,
    Segmented,
    Spin,
    Tabs,
    Tag,
    Timeline,
    Tooltip,
    Typography,
    message,
} from 'antd';
import {
    CalendarOutlined,
    CheckCircleOutlined,
    CheckOutlined,
    ClockCircleOutlined,
    CloseCircleOutlined,
    CloudUploadOutlined,
    DeleteOutlined,
    DownloadOutlined,
    ExportOutlined,
    EyeOutlined,
    FastForwardOutlined,
    FilePdfOutlined,
    FilePptOutlined,
    FileTextOutlined,
    FileWordOutlined,
    GithubOutlined,
    NotificationOutlined,
    PlusOutlined,
    SafetyCertificateOutlined,
    TeamOutlined,
    UserOutlined,
    VideoCameraOutlined,
    WarningOutlined,
    YoutubeOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import StatusBadge from '../../../components/common/StatusBadge';
import { openGovernedAsset } from '../../../services/resumableUploadService';

const { Title, Text } = Typography;

const taskStatusOptions = [
    { value: 'OPEN', label: 'Mới giao' },
    { value: 'IN_PROGRESS', label: 'Đang làm' },
    { value: 'SUBMITTED', label: 'Đã nộp' },
    { value: 'REVISION', label: 'Yêu cầu sửa' },
    { value: 'COMPLETED', label: 'Hoàn thành' },
];

const statusColorMap = {
    OPEN: 'default',
    IN_PROGRESS: 'processing',
    SUBMITTED: 'blue',
    REVISION: 'orange',
    COMPLETED: 'success',
};

const ARCHIVE_STATUS_META = {
    SUBMITTED: { tabLabel: 'Chờ duyệt', tabColor: 'orange', badgeLabel: 'CHỜ NGHIỆM THU', badgeColor: 'orange', iconType: 'clock' },
    MENTOR_APPROVED: { tabLabel: 'GVHD đã duyệt', tabColor: 'cyan', badgeLabel: 'GVHD ĐÃ DUYỆT', badgeColor: 'cyan', iconType: 'check' },
    ACADEMIC_AFFAIRS_APPROVED: { tabLabel: 'Thư ký đã duyệt', tabColor: 'blue', badgeLabel: 'THƯ KÝ ĐÃ DUYỆT', badgeColor: 'blue', iconType: 'check' },
    PENDING_INSTITUTE_SIGNATURE: { tabLabel: 'Chờ Giám đốc chương trình ký', tabColor: 'purple', badgeLabel: 'CHỜ GIÁM ĐỐC CHƯƠNG TRÌNH KÝ', badgeColor: 'purple', iconType: 'clock' },
    COMPLETED: { tabLabel: 'Đã hoàn tất', tabColor: 'green', badgeLabel: 'ĐÃ HOÀN TẤT LƯU CHIỂU', badgeColor: 'green', iconType: 'check' },
    APPROVED: { tabLabel: 'Đã duyệt', tabColor: 'green', badgeLabel: 'ĐÃ NGHIỆM THU', badgeColor: 'green', iconType: 'check' },
    REVISION_REQUIRED: { tabLabel: 'Cần sửa', tabColor: 'red', badgeLabel: 'YÊU CẦU SỬA', badgeColor: 'red', iconType: 'warning' },
    ARCHIVE_INCOMPLETE: { tabLabel: 'Chưa đầy đủ', tabColor: 'orange', badgeLabel: 'HỒ SƠ CHƯA ĐẦY ĐỦ', badgeColor: 'warning', iconType: 'warning' },
    ARCHIVE_REJECTED: { tabLabel: 'Từ chối', tabColor: 'red', badgeLabel: 'CẦN NỘP LẠI HỒ SƠ', badgeColor: 'red', iconType: 'close' },
};

const getArchiveStatusMeta = (status) => ARCHIVE_STATUS_META[status] || {
    tabLabel: 'Chờ duyệt',
    tabColor: 'orange',
    badgeLabel: 'CHỜ NGHIỆM THU',
    badgeColor: 'orange',
    iconType: 'clock',
};

const renderArchiveStatusIcon = (iconType) => {
    switch (iconType) {
        case 'check':
            return <CheckCircleOutlined />;
        case 'warning':
            return <WarningOutlined />;
        case 'close':
            return <CloseCircleOutlined />;
        default:
            return <ClockCircleOutlined />;
    }
};

const ARCHIVE_DOCUMENT_SLOTS = [
    { key: 'REPORT_WORD', label: 'Báo cáo Word (.docx)', icon: <FileWordOutlined className="text-blue-600" />, isVideo: false },
    { key: 'REPORT_PDF', label: 'Báo cáo PDF (.pdf)', icon: <FilePdfOutlined className="text-rose-500" />, isVideo: false },
    { key: 'SLIDE_PPTX', label: 'Slide thuyết trình (.pptx)', icon: <FilePptOutlined className="text-amber-600" />, isVideo: false },
    { key: 'DEMO_VIDEO', label: 'Video Demo sản phẩm', icon: <VideoCameraOutlined className="text-purple-600" />, isVideo: true },
];

const resolveArchiveDocumentSlots = (archiveData) => {
    if (!archiveData) return [];
    const files = Array.isArray(archiveData.dossierFiles)
        ? archiveData.dossierFiles
        : (Array.isArray(archiveData.documentVersions) ? archiveData.documentVersions : []);

    const fallbackMap = {
        REPORT_WORD: {
            fileUrl: archiveData.reportWordFileUrl || null,
            fileName: archiveData.reportWordFileName || null,
            assetId: archiveData.reportWordAssetId || null,
        },
        REPORT_PDF: {
            fileUrl: archiveData.reportPdfFileUrl || archiveData.reportFileUrl || null,
            fileName: archiveData.reportPdfFileName || archiveData.reportFileName || null,
            assetId: archiveData.reportPdfAssetId || null,
        },
        SLIDE_PPTX: {
            fileUrl: archiveData.slideFileUrl || null,
            fileName: archiveData.slideFileName || null,
            assetId: archiveData.slideAssetId || null,
        },
        DEMO_VIDEO: {
            fileUrl: archiveData.demoVideoUrl || null,
            fileName: archiveData.demoVideoUrl ? 'Video Demo sản phẩm' : null,
            assetId: null,
        },
    };

    return ARCHIVE_DOCUMENT_SLOTS.map((slot) => {
        const doc = archiveData.currentFiles?.[slot.key]
            || files.find((item) => (item?.docType || item?.documentType) === slot.key)
            || null;
        const fallback = fallbackMap[slot.key];
        const fileUrl = doc?.demoVideoExternalUrl || doc?.fileUrl || fallback.fileUrl || null;
        const assetId = doc?.assetId || fallback.assetId || null;
        const fileName = doc?.fileName || fallback.fileName || (slot.isVideo ? fileUrl : null);
        const versionNumber = doc?.versionNumber || doc?.version || null;
        return {
            ...slot,
            doc,
            fileUrl,
            assetId,
            fileName,
            versionNumber,
            hasContent: Boolean(doc || fileUrl || assetId),
        };
    });
};

function StudentProgressDetailPanel({
    selectedRegistration,
    taskOverview,
    taskLoading,
    weekScopeFilter,
    setWeekScopeFilter,
    taskViewerFilter,
    setTaskViewerFilter,
    remindLoading,
    remindableTaskIds,
    handleBulkRemind,
    visibleTasks,
    tasksByWeek,
    isOverdueTask,
    updatingTaskId,
    openTaskReviewModal,
    openTaskModal,
    timelineItems,
    // Props for Meeting Logs
    meetingLogs = [],
    openMeetingModal,
    handleDeleteMeetingLog,
    openBM04Modal,
    // Props for Archive & Certificate
    archiveData = null,
    openArchiveReviewModal,
    handleOpenCertificate,
    archiveLoading = false,
}) {
    if (!selectedRegistration) return null;

    const initials = selectedRegistration.student?.fullName
        ? selectedRegistration.student.fullName.trim().split(' ').slice(-1)[0][0]?.toUpperCase()
        : 'S';

    const topicCode = selectedRegistration.topic?.code || `DT-${String(selectedRegistration.topic?.id || '').padStart(3, '0')}`;
    const archiveStatusMeta = archiveData ? getArchiveStatusMeta(archiveData.status) : null;
    const archiveSlots = resolveArchiveDocumentSlots(archiveData);

    const handleOpenAssetLink = async ({ assetId = null, fileUrl = null } = {}) => {
        try {
            await openGovernedAsset({ assetId, fileUrl });
        } catch (err) {
            message.error(err?.message || 'Không thể mở tệp đính kèm');
        }
    };

    return (
        <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 space-y-4">
                {/* Student & Topic Summary Card matching OpenDesign Header */}
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs border-l-4 border-l-[#0F766E]">
                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                        <div className="flex items-start gap-3.5">
                            <div className="w-12 h-12 rounded-full bg-teal-100 text-[#0F766E] font-bold text-base flex items-center justify-center shrink-0 border border-teal-200">
                                {initials}
                            </div>
                            <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                    <h3 className="text-base font-bold text-slate-900 m-0">
                                        {selectedRegistration.student?.fullName || 'Sinh viên'}
                                    </h3>
                                    <span className="font-mono text-xs text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                                        MSSV: {selectedRegistration.student?.code || 'N/A'}
                                    </span>
                                    <StatusBadge status={selectedRegistration.status} />
                                </div>
                                <div className="text-sm font-semibold text-slate-800 mt-1">
                                    <span className="font-mono text-[#0F766E] mr-1">{topicCode}:</span>
                                    {selectedRegistration.topic?.title || 'Chưa đăng ký đề tài'}
                                </div>
                                <div className="text-xs text-slate-500 mt-0.5 font-medium">
                                    {selectedRegistration.semester?.name || 'Học kỳ hiện tại'}
                                </div>
                            </div>
                        </div>

                        {/* Top Action Buttons */}
                        <div className="flex items-center gap-2 flex-wrap self-start">
                            {openMeetingModal && (
                                <Button
                                    size="small"
                                    icon={<TeamOutlined />}
                                    onClick={() => openMeetingModal(selectedRegistration)}
                                    className="font-medium text-xs border-slate-200 text-slate-700 hover:text-[#0F766E]"
                                >
                                    Ghi nhận buổi gặp
                                </Button>
                            )}
                            {openBM04Modal && (
                                <Button
                                    size="small"
                                    type="primary"
                                    icon={<SafetyCertificateOutlined />}
                                    onClick={() => openBM04Modal(selectedRegistration)}
                                    className="!bg-[#0F766E] hover:!bg-[#115E59] font-medium text-xs"
                                >
                                    Phiếu nhận xét hướng dẫn
                                </Button>
                            )}
                            <Button
                                size="small"
                                type="primary"
                                icon={<PlusOutlined />}
                                onClick={() => openTaskModal(selectedRegistration)}
                                className="!bg-[#0F766E] hover:!bg-[#115E59] font-medium text-xs"
                            >
                                Giao việc
                            </Button>
                        </div>
                    </div>

                    {/* Progress Bar & Metric Pills */}
                    <div className="mt-4 pt-3 border-t border-slate-100">
                        <div className="flex items-center justify-between text-xs mb-1">
                            <span className="font-medium text-slate-600">Tiến độ nhiệm vụ tổng thể:</span>
                            <span className="font-bold text-[#0F766E] font-mono">{taskOverview.progress}%</span>
                        </div>
                        <Progress
                            percent={taskOverview.progress}
                            strokeColor="#0F766E"
                            size="small"
                            showInfo={false}
                        />
                        <div className="flex gap-2 flex-wrap items-center mt-2.5 text-xs">
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">Tổng task: {taskOverview.total}</span>
                            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-medium">Đã nộp: {taskOverview.submitted}</span>
                            <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-medium">Hoàn thành: {taskOverview.completed}</span>
                            {taskOverview.overdue > 0 && (
                                <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 font-bold">Quá hạn: {taskOverview.overdue}</span>
                            )}
                            <span className="px-2 py-0.5 rounded bg-teal-50 text-[#0F766E] font-bold">
                                {Math.max(
                                    meetingLogs.length,
                                    selectedRegistration?.totalMeetings || 0,
                                    selectedRegistration?._count?.bm03MeetingEntries || 0,
                                    selectedRegistration?._count?.meetingLogs || 0
                                )} buổi gặp
                            </span>
                        </div>
                    </div>
                </div>

                {/* Main Content Tabs: Nhiệm vụ vs Sổ Nhật Ký vs Hồ sơ lưu chiểu */}
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
                    <Tabs
                        defaultActiveKey="tasks"
                        items={[
                            {
                                key: 'tasks',
                                label: <span className="font-bold text-xs">Nhiệm vụ & Báo cáo tuần ({taskOverview.total})</span>,
                                children: (
                                    <div className="space-y-3 pt-2">
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                                            <div className="flex gap-2 flex-wrap max-w-full">
                                                <div className="max-w-full overflow-x-auto pb-0.5">
                                                    <Segmented
                                                        size="small"
                                                        value={weekScopeFilter}
                                                        onChange={setWeekScopeFilter}
                                                        options={[
                                                            { label: 'Mọi tuần', value: 'ALL' },
                                                            { label: 'Tuần này', value: 'THIS_WEEK' },
                                                            { label: 'Tuần trước', value: 'LAST_WEEK' },
                                                        ]}
                                                    />
                                                </div>
                                                <div className="max-w-full overflow-x-auto pb-0.5">
                                                    <Segmented
                                                        size="small"
                                                        value={taskViewerFilter}
                                                        onChange={setTaskViewerFilter}
                                                        options={[
                                                            { label: 'Tất cả', value: 'ALL' },
                                                            { label: 'Quá hạn', value: 'OVERDUE' },
                                                            { label: 'Chưa nộp', value: 'NO_SUBMISSION' },
                                                            { label: 'Mới giao', value: 'OPEN' },
                                                            { label: 'Đang làm', value: 'IN_PROGRESS' },
                                                            { label: 'Yêu cầu sửa', value: 'REVISION' },
                                                        ]}
                                                    />
                                                </div>
                                            </div>
                                            <Button
                                                size="small"
                                                icon={<NotificationOutlined />}
                                                loading={remindLoading}
                                                onClick={handleBulkRemind}
                                                disabled={remindableTaskIds.length === 0}
                                                className="text-xs"
                                            >
                                                Nhắc nộp ({remindableTaskIds.length})
                                            </Button>
                                        </div>

                                        {taskOverview.overdue > 0 && (
                                            <Alert
                                                type="warning"
                                                showIcon
                                                title={`Có ${taskOverview.overdue} nhiệm vụ quá hạn cần theo dõi`}
                                                className="text-xs"
                                            />
                                        )}

                                        <Spin spinning={taskLoading}>
                                            {!visibleTasks.length ? (
                                                <Empty description="Không có nhiệm vụ phù hợp bộ lọc hiện tại" className="py-6" />
                                            ) : (
                                                Object.entries(tasksByWeek).map(([week, tasks]) => (
                                                    <div key={week} className="bg-slate-50/70 border border-slate-200 rounded-lg p-3.5 mb-3 space-y-2.5">
                                                        <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                                                            <CalendarOutlined className="text-[#0F766E]" />
                                                            <span>{week}</span>
                                                        </div>
                                                        <List
                                                            dataSource={tasks}
                                                            renderItem={(task) => {
                                                                const submissions = task.submissions || [];
                                                                const latestSubmission = submissions.length > 0 ? submissions[submissions.length - 1] : null;
                                                                const overdue = isOverdueTask(task);
                                                                const dueText = task.dueDate ? dayjs(task.dueDate).format('DD/MM/YYYY HH:mm') : 'Không có hạn';

                                                                return (
                                                                    <div
                                                                        key={task.id}
                                                                        className={`p-3.5 rounded-lg border mb-2 text-xs space-y-2 ${
                                                                            overdue
                                                                                ? 'bg-rose-50/50 border-rose-200'
                                                                                : 'bg-white border-slate-200'
                                                                        }`}
                                                                    >
                                                                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                                                                            <div className="space-y-1 flex-1">
                                                                                <div className="flex items-center gap-2 flex-wrap">
                                                                                    <strong className="text-slate-900 text-xs">{task.title}</strong>
                                                                                    <Tag color={statusColorMap[task.status] || 'default'} className="text-[10px] m-0">
                                                                                        {taskStatusOptions.find((opt) => opt.value === task.status)?.label || task.status}
                                                                                    </Tag>
                                                                                    {task.taskType && (
                                                                                        <Tag color="cyan" className="text-[10px] m-0">{task.taskType}</Tag>
                                                                                    )}
                                                                                    {overdue && <Tag color="error" className="text-[10px] m-0">Quá hạn</Tag>}
                                                                                </div>
                                                                                {task.content && (
                                                                                    <p className="text-slate-500 text-xs">{task.content}</p>
                                                                                )}
                                                                                <div className="text-[11px] text-slate-600 flex items-center gap-1 font-mono font-medium">
                                                                                    <ClockCircleOutlined /> Hạn: {dueText}
                                                                                </div>
                                                                                {latestSubmission ? (
                                                                                    <div className="flex gap-2 flex-wrap items-center pt-1">
                                                                                        <span className="text-[11px] text-teal-700 bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                                                                                            Đã nộp: {dayjs(latestSubmission.submittedAt).format('DD/MM HH:mm')}
                                                                                        </span>
                                                                                        {latestSubmission.fileName && (
                                                                                            <span className="text-[11px] text-slate-600 font-mono bg-slate-100 px-2 py-0.5 rounded">
                                                                                                {latestSubmission.fileName}
                                                                                            </span>
                                                                                        )}
                                                                                        {latestSubmission.fileUrl && (
                                                                                            <Button
                                                                                                type="link"
                                                                                                size="small"
                                                                                                icon={<DownloadOutlined />}
                                                                                                onClick={() => handleOpenAssetLink({ assetId: latestSubmission.assetId, fileUrl: latestSubmission.fileUrl })}
                                                                                                className="text-xs p-0 text-[#0F766E]"
                                                                                            >
                                                                                                Tải file
                                                                                            </Button>
                                                                                        )}
                                                                                    </div>
                                                                                ) : (
                                                                                    <span className="text-[11px] text-slate-500 italic font-medium">Chưa có bài nộp</span>
                                                                                )}
                                                                            </div>

                                                                            <Button
                                                                                size="small"
                                                                                type="primary"
                                                                                icon={<CheckCircleOutlined />}
                                                                                loading={updatingTaskId === task.id}
                                                                                onClick={() => openTaskReviewModal(task)}
                                                                                className="!bg-[#0F766E] hover:!bg-[#115E59] font-medium text-xs self-start"
                                                                            >
                                                                                Đánh giá
                                                                            </Button>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            }}
                                                        />
                                                    </div>
                                                ))
                                            )}
                                        </Spin>
                                    </div>
                                ),
                            },
                            {
                                key: 'meetingLogs',
                                label: <span className="font-bold text-xs">Sổ Nhật Ký Buổi Gặp Lab ({meetingLogs.length})</span>,
                                children: (
                                    <div className="space-y-4 pt-2">
                                        <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-slate-100">
                                            <div>
                                                <h4 className="font-bold text-slate-800 text-xs">Lịch sử làm việc & gặp gỡ sinh viên</h4>
                                                <p className="text-[11px] text-slate-500">Minh chứng cho điều kiện thẩm định Phiếu nhận xét trước khi xét duyệt bảo vệ</p>
                                            </div>
                                            {openMeetingModal && (
                                                <Button
                                                    size="small"
                                                    type="primary"
                                                    icon={<PlusOutlined />}
                                                    onClick={() => openMeetingModal(selectedRegistration)}
                                                    className="!bg-[#0F766E] hover:!bg-[#115E59] font-medium text-xs"
                                                >
                                                    Thêm buổi gặp
                                                </Button>
                                            )}
                                        </div>

                                        {meetingLogs.length === 0 ? (
                                            <Empty description="Chưa có buổi làm việc nào được ghi nhận" className="py-6" />
                                        ) : (
                                            <div className="space-y-3">
                                                {meetingLogs.map((log, idx) => (
                                                    <div key={log.id} className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2 text-xs">
                                                        <div className="flex items-center justify-between flex-wrap gap-2">
                                                            <div className="flex items-center gap-2">
                                                                <CalendarOutlined className="text-[#0F766E]" />
                                                                <strong className="text-slate-800">
                                                                    Buổi {log.meetingIndex || (meetingLogs.length - idx)}: {dayjs(log.meetingDate).format('DD/MM/YYYY')}
                                                                </strong>
                                                                <Tag color={log.meetingType === 'LAB' ? 'green' : log.meetingType === 'ONLINE' ? 'blue' : 'orange'} className="text-[10px] m-0">
                                                                    {log.meetingType === 'LAB' ? 'Tại Lab' : log.meetingType === 'ONLINE' ? 'Online Meet' : 'Văn phòng'}
                                                                </Tag>
                                                            </div>
                                                            {handleDeleteMeetingLog && (
                                                                <Popconfirm
                                                                    title="Xóa buổi gặp này?"
                                                                    description="Hành động này sẽ xóa nhật ký buổi làm việc."
                                                                    onConfirm={() => handleDeleteMeetingLog(log.id)}
                                                                    okText="Xóa"
                                                                    cancelText="Hủy"
                                                                >
                                                                    <Button size="small" type="text" danger icon={<DeleteOutlined />} />
                                                                </Popconfirm>
                                                            )}
                                                        </div>

                                                        <div className="bg-white p-3 rounded border border-slate-100 text-xs space-y-1.5 text-slate-700">
                                                            <div><strong>Sinh viên đã báo cáo:</strong> {log.studentWorkSummary}</div>
                                                            {log.nextPlan && (
                                                                <div><strong>Kế hoạch tiếp theo:</strong> {log.nextPlan}</div>
                                                            )}
                                                            {log.supervisorNotes && (
                                                                <div className="text-teal-800 pt-1 border-t border-slate-100">
                                                                    <strong>Góp ý & Dặn dò của GV:</strong> {log.supervisorNotes}
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                ),
                            },
                            {
                                key: 'archive',
                                label: (
                                    <span className="font-bold text-xs">
                                        Hồ Sơ Lưu Chiểu {archiveStatusMeta ? (
                                            <Tag color={archiveStatusMeta.tabColor} className="ml-1 text-[10px]">
                                                {archiveStatusMeta.tabLabel}
                                            </Tag>
                                        ) : ''}
                                    </span>
                                ),
                                children: (
                                    <div className="space-y-4 pt-2">
                                        <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-slate-100">
                                            <div>
                                                <h4 className="font-bold text-slate-800 text-xs">Hồ sơ lưu chiểu toàn khóa sau bảo vệ</h4>
                                                <p className="text-[11px] text-slate-500">Kiểm tra 4 tài liệu bắt buộc (Word, PDF, Slide, Video Demo) và mã nguồn tùy chọn</p>
                                            </div>
                                            <div className="flex items-center gap-2 flex-wrap">
                                                {archiveData && openArchiveReviewModal && ['SUBMITTED', 'ARCHIVE_INCOMPLETE'].includes(archiveData.status) && (
                                                    <Button
                                                        size="small"
                                                        type="primary"
                                                        icon={<CheckOutlined />}
                                                        onClick={() => openArchiveReviewModal(archiveData)}
                                                        className="!bg-[#0F766E] hover:!bg-[#115E59] font-medium text-xs"
                                                    >
                                                        Nghiệm thu lưu chiểu
                                                    </Button>
                                                )}
                                                {archiveData && ['APPROVED', 'COMPLETED'].includes(archiveData.status) && handleOpenCertificate && (
                                                    <Button
                                                        size="small"
                                                        type="primary"
                                                        icon={<SafetyCertificateOutlined />}
                                                        onClick={handleOpenCertificate}
                                                        className="!bg-[#0F766E] hover:!bg-[#115E59] font-bold text-xs"
                                                    >
                                                        Xem Giấy Xác Nhận
                                                    </Button>
                                                )}
                                            </div>
                                        </div>

                                        <Spin spinning={archiveLoading}>
                                        {!archiveData ? (
                                            <Alert
                                                type="info"
                                                showIcon
                                                title="Sinh viên chưa nộp hồ sơ lưu chiểu"
                                                description="Sinh viên sau khi bảo vệ trước Hội đồng cần nộp lưu chiểu trên hệ thống để được cấp Giấy xác nhận tốt nghiệp."
                                                className="text-xs"
                                            />
                                        ) : (
                                            <div className="space-y-3">
                                                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-3">
                                                    <div className="flex items-center justify-between flex-wrap gap-2 text-xs">
                                                        <div>
                                                            <span className="text-slate-500">Trạng thái: </span>
                                                            <Tag
                                                                color={archiveStatusMeta.badgeColor}
                                                                icon={renderArchiveStatusIcon(archiveStatusMeta.iconType)}
                                                                className="font-bold text-[11px] ml-1"
                                                            >
                                                                {archiveStatusMeta.badgeLabel}
                                                            </Tag>
                                                        </div>
                                                        <div className="font-mono text-slate-500 text-[11px]">
                                                            {archiveData.submittedAt ? dayjs(archiveData.submittedAt).format('DD/MM/YYYY HH:mm') : 'Chưa ghi nhận thời gian'}
                                                        </div>
                                                    </div>

                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                                                        {archiveSlots.map((slot) => (
                                                            <div key={slot.key} className="p-3 bg-white rounded border border-slate-200 text-xs space-y-1.5">
                                                                <div className="flex items-center justify-between gap-2">
                                                                    <span className="text-slate-600 font-medium flex items-center gap-1.5">
                                                                        {slot.icon}
                                                                        <span>{slot.label}</span>
                                                                    </span>
                                                                    {slot.versionNumber && (
                                                                        <Tag color="cyan" className="m-0 text-[10px] font-mono">
                                                                            v{slot.versionNumber}
                                                                        </Tag>
                                                                    )}
                                                                </div>
                                                                {slot.hasContent ? (
                                                                    <div className="flex items-center justify-between gap-2">
                                                                        <span className="font-semibold text-slate-800 truncate" title={slot.fileName || slot.fileUrl || ''}>
                                                                            {slot.fileName || (slot.isVideo ? slot.fileUrl : 'Tệp đính kèm')}
                                                                        </span>
                                                                        {(slot.assetId || slot.fileUrl) && (
                                                                            <Button
                                                                                type="link"
                                                                                size="small"
                                                                                icon={slot.isVideo ? <ExportOutlined /> : <EyeOutlined />}
                                                                                onClick={() => handleOpenAssetLink({ assetId: slot.assetId, fileUrl: slot.fileUrl })}
                                                                                className="p-0 h-auto font-semibold text-[#0F766E] shrink-0"
                                                                            >
                                                                                {slot.isVideo ? 'Mở video' : 'Xem tệp'}
                                                                            </Button>
                                                                        )}
                                                                    </div>
                                                                ) : (
                                                                    <div className="text-slate-500 italic font-medium">Chưa tải lên</div>
                                                                )}
                                                            </div>
                                                        ))}

                                                        <div className="md:col-span-2 p-3 bg-white rounded border border-slate-200 text-xs space-y-1">
                                                            <div className="flex items-center justify-between gap-2">
                                                                <span className="text-slate-600 font-medium flex items-center gap-1.5">
                                                                    <GithubOutlined className="text-slate-800" />
                                                                    <span>Kho Mã Nguồn (Tùy chọn)</span>
                                                                </span>
                                                                <Tag color={archiveData.sourceCodeUrl ? 'success' : 'default'} className="m-0 text-[10px]">
                                                                    {archiveData.sourceCodeUrl ? 'Đã cung cấp' : 'Tùy chọn'}
                                                                </Tag>
                                                            </div>
                                                            {archiveData.sourceCodeUrl ? (
                                                                <div className="flex items-center justify-between gap-2">
                                                                    <span className="text-slate-700 truncate" title={archiveData.sourceCodeUrl}>
                                                                        {archiveData.sourceCodeUrl}
                                                                    </span>
                                                                    <Button
                                                                        type="link"
                                                                        size="small"
                                                                        icon={<ExportOutlined />}
                                                                        onClick={() => handleOpenAssetLink({ fileUrl: archiveData.sourceCodeUrl })}
                                                                        className="p-0 h-auto font-semibold text-[#0F766E] shrink-0"
                                                                    >
                                                                        Mở Repository
                                                                    </Button>
                                                                </div>
                                                            ) : (
                                                                <div className="text-slate-500 italic font-medium">Chưa cung cấp (Tùy chọn)</div>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                        </Spin>
                                    </div>
                                ),
                            },
                        ]}
                    />
                </div>
            </div>

            {/* Right Column: Timeline / History */}
            <div className="lg:col-span-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3">
                    <h4 className="font-bold font-display text-slate-900 text-xs tracking-wider uppercase">
                        Nhật Ký Tương Tác
                    </h4>
                    {timelineItems.length ? (
                        <Timeline items={timelineItems} className="text-xs" />
                    ) : (
                        <Empty description="Chưa có tương tác nào" className="py-6" />
                    )}
                </div>
            </div>
        </div>
    );
}

export default StudentProgressDetailPanel;
