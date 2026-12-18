import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Spin, Alert, Tag, Button, Tooltip, Progress, message } from 'antd';
import {
    CalendarOutlined,
    ClockCircleOutlined,
    CheckCircleOutlined,
    EditOutlined,
    ExclamationCircleOutlined,
    HourglassOutlined,
    InfoCircleOutlined,
    ReloadOutlined,
    ThunderboltOutlined,
    UserOutlined,
    BookOutlined,
    ApartmentOutlined,
    IdcardOutlined,
} from '@ant-design/icons';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { useStudentDashboard, dashboardKeys } from '../../queries/dashboardQueries';
import { useStudentRegistration } from '../../queries/registrationQueries';
import { useRegistrationTasks } from '../../queries/taskQueries';
import { useRegistrationMeetingLogs, useBM03Record } from '../../queries/meetingQueries';
import { useRegistrationCheckpoints } from '../../queries/checkpointQueries';
import { useBM04Record } from '../../queries/gradingQueries';
import { useStudentArchive, useDefenseDossier } from '../../queries/archiveQueries';
import { useMyOutline } from '../../queries/outlineQueries';
import { useRegistrationBm02aRequests } from '../../queries/bm02aQueries';
import { useQueryClient } from '@tanstack/react-query';
import StudentWorkActions from '../../components/student/work/StudentWorkActions';
import DoneWorkItemsSection from '../../components/student/work/DoneWorkItemsSection';
import StudentExceptionRequestsPanel from '../../components/student/StudentExceptionRequestsPanel';
import { getStatusTagConfig } from '../../components/common/statusMap';
import dayjs from 'dayjs';
import './student-work-hub.css';

/**
 * Định dạng thời gian hiển thị: ngày/tháng/năm
 */
const formatDate = (dateValue) => {
    if (!dateValue) return null;
    const parsed = dayjs(dateValue);
    return parsed.isValid() ? parsed.format('DD/MM/YYYY') : null;
};

/**
 * Định dạng thời gian hiển thị: giờ:phút ngày/tháng/năm
 */
const formatDateTime = (dateValue) => {
    if (!dateValue) return null;
    const parsed = dayjs(dateValue);
    return parsed.isValid() ? parsed.format('DD/MM/YYYY HH:mm') : null;
};

/**
 * Phân loại mức độ khẩn cấp của việc Cần làm ngay (READY):
 * - Quá hạn: Đỏ (error)
 * - 48h xác nhận BM03: Tím (purple)
 * - Sắp hết hạn (<= 48h): Vàng/Hổ phách (warning)
 * - Thường: Teal (cyan)
 */
const getItemUrgencyBadge = (item) => {
    if (!item) return null;
    if (item.isOptional) {
        return {
            type: 'optional',
            color: 'default',
            label: 'Tùy chọn (Không bắt buộc)',
            className: 'badge-normal',
            icon: <InfoCircleOutlined />,
        };
    }
    const now = dayjs();
    const due = item.dueAt ? dayjs(item.dueAt) : null;
    const isOverdue = Boolean(due && due.isBefore(now));
    const hoursLeft = due && !isOverdue ? due.diff(now, 'hour') : null;
    const isUnder48h = due && !isOverdue && hoursLeft !== null && hoursLeft <= 48;

    if (isOverdue) {
        return {
            type: 'overdue',
            color: 'error',
            label: 'Đã quá hạn',
            className: 'badge-overdue',
            icon: <ClockCircleOutlined />,
        };
    }
    if (item.kind === 'BM03_ACK') {
        return {
            type: 'ack_48h',
            color: 'purple',
            label: 'Xác nhận trong 48 giờ',
            className: 'badge-ack-48h',
            icon: <ExclamationCircleOutlined />,
        };
    }
    if (isUnder48h) {
        return {
            type: 'urgent',
            color: 'warning',
            label: `Sắp hết hạn (${hoursLeft} giờ còn lại)`,
            className: 'badge-urgent',
            icon: <ClockCircleOutlined />,
        };
    }
    return {
        type: 'normal',
        color: 'cyan',
        label: 'Đang mở',
        className: 'badge-normal',
        icon: <CalendarOutlined />,
    };
};

const EMPTY_WORK_ITEMS = [];

const WORK_KIND_ALIASES = {
    BM02A: ['BM02A', 'BM02_A'],
    BM02_A: ['BM02_A', 'BM02A'],
    BM01: ['BM01', 'BM01_INITIAL', 'BM01_RESUBMIT'],
    BM03: ['BM03', 'BM03_VIEW', 'BM03_ACK', 'BM03_APPEAL'],
};

const matchesWorkTarget = (item, targetKind) => {
    if (!item || !targetKind) return false;
    if (item.kind === targetKind || item.id === targetKind) return true;
    const aliases = WORK_KIND_ALIASES[targetKind];
    if (aliases && aliases.includes(item.kind)) return true;
    return Boolean(item.kind?.includes(targetKind));
};

/**
 * StudentWorkHubPage (Trang "Việc của tôi")
 *
 * Tổ chức theo 3 vùng rõ ràng:
 * 1. Cần làm ngay (Ready): Hero container nổi bật, hiển thị việc ưu tiên và form thao tác.
 *    Khi không có việc: hiển thị khối trạng thái chờ trang nhã, KHÔNG có nút ảo.
 * 2. Sắp tới (Upcoming): Các mốc mở trong 7 ngày tới. Tuyệt đối KHÔNG có nút nộp/mutation.
 * 3. Đã hoàn thành (Done): Lịch sử các mốc/bản nộp hoàn thành, cho phép xem lại hoặc in PDF.
 */
export default function StudentWorkHubPage() {
    const user = useAuthStore((s) => s.user);
    const scope = queryKeys.scope(user);
    const queryClient = useQueryClient();
    const [searchParams, setSearchParams] = useSearchParams();

    // Việc READY đang được chọn để xử lý trong hero card
    const [selectedReadyItem, setSelectedReadyItem] = useState(null);

    // Thông báo trạng thái khi mở qua deep link (?work=... hoặc ?tab=archive)
    const [deeplinkNotice, setDeeplinkNotice] = useState(null);

    // Khóa của mục hoàn thành được mở rộng
    const [expandedDoneKey, setExpandedDoneKey] = useState(null);

    // Query nguồn chính: Student Dashboard (đã chuẩn hóa workItems, waitingStatus, nextAction)
    const studentDashboardQuery = useStudentDashboard(scope);
    const {
        data: dashboardData,
        isLoading,
        isError,
        error,
        refetch,
    } = studentDashboardQuery;

    const {
        registrationDetails,
        activeSemester,
        workItems: rawWorkItems = EMPTY_WORK_ITEMS,
        waitingStatus = null,
    } = dashboardData || {};

    const regId = registrationDetails?.registrationId || registrationDetails?.id;

    // Query đăng ký đề tài (TopicRegistration 1 SV / 1 đề tài)
    const registrationQuery = useStudentRegistration(scope, {}, Boolean(user?.id));
    const registration = registrationQuery.data?.data || null;
    const effectiveRegId = regId || registration?.id;

    // Các query phụ trợ cung cấp nguồn dữ liệu thực tế cho StudentWorkActions
    const tasksQuery = useRegistrationTasks(scope, effectiveRegId, Boolean(effectiveRegId));
    const meetingLogsQuery = useRegistrationMeetingLogs(scope, effectiveRegId, Boolean(effectiveRegId));
    const checkpointsQuery = useRegistrationCheckpoints(scope, effectiveRegId, Boolean(effectiveRegId));
    const outlineQuery = useMyOutline(scope, Boolean(effectiveRegId));
    const bm02aQuery = useRegistrationBm02aRequests(scope, effectiveRegId, Boolean(effectiveRegId));
    const bm03Query = useBM03Record(scope, effectiveRegId, Boolean(effectiveRegId));
    const bm04Query = useBM04Record(scope, effectiveRegId, Boolean(effectiveRegId));
    const archiveQuery = useStudentArchive(scope, effectiveRegId);
    const dossierQuery = useDefenseDossier(scope, effectiveRegId);

    // Đăng ký đề tài hoàn chỉnh (gộp registrationDetails và registration query)
    const effectiveRegistration = useMemo(() => {
        const reg = registration || registrationDetails;
        if (!reg) return null;
        const decisionId =
            reg.decisionId ||
            reg.topicDecision?.decisionId ||
            registrationDetails?.decisionId ||
            registrationDetails?.topicDecision?.decisionId ||
            null;
        const decisionNumber =
            reg.decisionNumber ||
            reg.topicDecision?.decisionNumber ||
            registrationDetails?.decisionNumber ||
            registrationDetails?.topicDecision?.decisionNumber ||
            null;
        const decisionDate =
            reg.decisionDate ||
            reg.topicDecision?.decisionDate ||
            registrationDetails?.decisionDate ||
            registrationDetails?.topicDecision?.decisionDate ||
            null;
        const decisionPublishedAt =
            reg.decisionPublishedAt ||
            reg.topicDecision?.decisionPublishedAt ||
            registrationDetails?.decisionPublishedAt ||
            registrationDetails?.topicDecision?.decisionPublishedAt ||
            null;
        return {
            ...registrationDetails,
            ...reg,
            id: reg.id || reg.registrationId || effectiveRegId,
            decisionId,
            decisionNumber,
            decisionDate,
            decisionPublishedAt,
            adjustedTitle: reg.adjustedTitle || registrationDetails?.adjustedTitle || null,
            topic: reg.topic || (registrationDetails?.topic ? {
                title: registrationDetails.topic.title,
                mentor: { fullName: registrationDetails.mentorFullName },
            } : null),
        };
    }, [registration, registrationDetails, effectiveRegId]);

    // Gom dữ liệu phụ trợ cho `sources`
    const sources = useMemo(() => ({
        tasks: tasksQuery.data || registrationDetails?.tasks || [],
        meetingLogs: meetingLogsQuery.data || [],
        checkpoints: checkpointsQuery.data || [],
        outlineData: outlineQuery.data || null,
        bm02aRequests: Array.isArray(bm02aQuery.data) ? bm02aQuery.data : [],
        bm03Record: bm03Query.data || null,
        bm04Record: bm04Query.data || null,
        archive: archiveQuery.data?.data?.archive || archiveQuery.data || null,
        dossier: dossierQuery.data?.data || dossierQuery.data || null,
    }), [
        tasksQuery.data,
        registrationDetails,
        meetingLogsQuery.data,
        checkpointsQuery.data,
        outlineQuery.data,
        bm02aQuery.data,
        bm03Query.data,
        bm04Query.data,
        archiveQuery.data,
        dossierQuery.data,
    ]);

    // 1. Vùng Cần làm ngay: việc có bucket READY (tách việc chính vs việc tùy chọn)
    const readyItems = useMemo(() => {
        return (rawWorkItems || []).filter((item) => item.bucket === 'READY');
    }, [rawWorkItems]);

    const primaryReadyItems = useMemo(
        () => readyItems.filter((item) => !item.isOptional),
        [readyItems]
    );
    const optionalReadyItems = useMemo(
        () => readyItems.filter((item) => Boolean(item.isOptional)),
        [readyItems]
    );

    // Tiến độ tài liệu cho thẻ PRE_DEFENSE / SUBMIT_ARCHIVE ngay ngoài danh sách Cần làm ngay
    const archiveProgressMeta = useMemo(() => {
        if (
            selectedReadyItem?.kind !== 'PRE_DEFENSE' &&
            selectedReadyItem?.kind !== 'SUBMIT_ARCHIVE'
        ) {
            return null;
        }
        const docs = Array.isArray(sources?.dossier?.documents) ? sources.dossier.documents : [];
        const arch = sources?.archive || null;
        const hasPdf = Boolean(
            docs.some((d) => d.documentType === 'REPORT_PDF') || arch?.reportPdfFileUrl || arch?.reportPdfUrl
        );
        const hasWord = Boolean(
            docs.some((d) => d.documentType === 'REPORT_WORD') || arch?.reportWordFileUrl || arch?.reportWordUrl
        );
        const hasSlide = Boolean(
            docs.some((d) => d.documentType === 'SLIDE_PPTX' || d.documentType === 'SLIDE') || arch?.slideFileUrl || arch?.slideUrl
        );
        const hasVideo = Boolean(
            docs.some((d) => d.documentType === 'DEMO_VIDEO' && (d.demoVideoExternalUrl || d.fileUrl)) || arch?.demoVideoUrl
        );
        const hasSource = Boolean(arch?.sourceCodeUrl);

        const checks = selectedReadyItem.kind === 'PRE_DEFENSE'
            ? [
                { key: 'REPORT_PDF', label: 'Báo cáo tốt nghiệp (PDF)', done: hasPdf },
                { key: 'REPORT_WORD', label: 'Báo cáo tốt nghiệp (Word)', done: hasWord },
            ]
            : [
                { key: 'REPORT_PDF', label: 'Báo cáo tốt nghiệp (PDF)', done: hasPdf },
                { key: 'REPORT_WORD', label: 'Báo cáo tốt nghiệp (Word)', done: hasWord },
                { key: 'SLIDE_PPTX', label: 'Slide thuyết trình', done: hasSlide },
                { key: 'DEMO_VIDEO', label: 'Video Demo', done: hasVideo },
                { key: 'SOURCE_CODE', label: 'Mã nguồn', done: hasSource },
            ];

        const completedCount = checks.filter((c) => c.done).length;
        const missingLabels = checks.filter((c) => !c.done).map((c) => c.label);
        const percent = checks.length > 0 ? Math.round((completedCount / checks.length) * 100) : 0;

        return {
            total: checks.length,
            completedCount,
            missingLabels,
            percent,
        };
    }, [selectedReadyItem?.kind, sources?.dossier, sources?.archive]);

    // 2. Vùng Sắp tới (trong 7 ngày): việc có bucket UPCOMING
    const upcomingItems = useMemo(() => {
        return (rawWorkItems || []).filter((item) => item.bucket === 'UPCOMING');
    }, [rawWorkItems]);

    // 3. Vùng Đã hoàn thành: việc có bucket DONE
    const doneItems = useMemo(() => {
        return (rawWorkItems || []).filter((item) => item.bucket === 'DONE');
    }, [rawWorkItems]);

    const activeBm03Meetings = useMemo(() => {
        const fromRecord = Array.isArray(sources.bm03Record?.meetings)
            ? sources.bm03Record.meetings
            : (Array.isArray(sources.bm03Record?.meetingEntries) ? sources.bm03Record.meetingEntries : []);
        const raw = fromRecord.length > 0 ? fromRecord : (sources.meetingLogs || []);
        return raw
            .filter((entry) => !entry?.supersededBy && !entry?.isSuperseded)
            .sort((a, b) => {
                const dateDiff = new Date(a?.meetingDate || 0) - new Date(b?.meetingDate || 0);
                if (dateDiff !== 0) return dateDiff;
                return (a?.id || 0) - (b?.id || 0);
            });
    }, [sources.bm03Record, sources.meetingLogs]);

    // Khi "Sắp tới (trong 7 ngày)" trống nhưng đã có buổi gặp hướng dẫn, ưu tiên thế chỗ bằng card Buổi gặp BM03
    const showMeetingsInLeftColumn = upcomingItems.length === 0 && activeBm03Meetings.length > 0;
    const bm03ReadyItem = useMemo(
        () => readyItems.find((i) => ['BM03_VIEW', 'BM03_ACK', 'BM03'].includes(i.kind)) || null,
        [readyItems]
    );

    // Xử lý deep link `?work=<KIND>` và route cũ `?tab=archive`
    useEffect(() => {
        if (isLoading && !dashboardData) return;

        const updateNotice = (nextNotice) => {
            setDeeplinkNotice((prev) => {
                if (!nextNotice) return prev === null ? prev : null;
                if (prev?.type === nextNotice.type && prev?.message === nextNotice.message) return prev;
                return nextNotice;
            });
        };

        const workParam = searchParams.get('work');
        const tabParam = searchParams.get('tab');
        const targetKind = tabParam === 'archive' ? 'SUBMIT_ARCHIVE' : workParam;

        if (!targetKind) {
            if (readyItems.length > 0 && !selectedReadyItem) {
                setSelectedReadyItem(readyItems[0]);
            }
            return;
        }

        // 1. Tìm trong readyItems
        const matchReady = readyItems.find((i) => matchesWorkTarget(i, targetKind));
        if (matchReady) {
            setSelectedReadyItem((prev) => (prev?.id === matchReady.id ? prev : matchReady));
            updateNotice(null);
            return;
        }

        // 2. Tìm trong doneItems
        const matchDone = doneItems.find((i) => matchesWorkTarget(i, targetKind));
        if (matchDone) {
            setExpandedDoneKey(matchDone.id);
            updateNotice({
                type: 'info',
                message: `Nhiệm vụ "${matchDone.title}" đã hoàn tất và đang được hiển thị trong mục Đã hoàn thành.`,
            });
            if (readyItems.length > 0 && !selectedReadyItem) {
                setSelectedReadyItem(readyItems[0]);
            }
            return;
        }

        // 3. Tìm trong upcomingItems
        const matchUpcoming = upcomingItems.find((i) => matchesWorkTarget(i, targetKind));
        if (matchUpcoming) {
            updateNotice({
                type: 'warning',
                message: `Nhiệm vụ "${matchUpcoming.title}" chưa mở cổng thực hiện (dự kiến mở: ${matchUpcoming.openAt ? formatDate(matchUpcoming.openAt) : 'trong 7 ngày tới'}).`,
            });
            if (readyItems.length > 0 && !selectedReadyItem) {
                setSelectedReadyItem(readyItems[0]);
            }
            return;
        }

        // 3.5. Fallback cho BM03 / BM03_ACK khi không còn ở trạng thái chờ xác nhận
        if (targetKind === 'BM03_ACK' || targetKind === 'BM03') {
            const matchBm03Ready = readyItems.find((i) => i.kind === 'BM03' || i.kind?.startsWith('BM03'));
            if (matchBm03Ready) {
                setSelectedReadyItem((prev) => (prev?.id === matchBm03Ready.id ? prev : matchBm03Ready));
                updateNotice(null);
                return;
            }
            const matchBm03Done = doneItems.find((i) => i.kind === 'BM03' || i.kind?.startsWith('BM03'));
            if (matchBm03Done) {
                setExpandedDoneKey(matchBm03Done.id);
                updateNotice({
                    type: 'info',
                    message: `Nhiệm vụ "${matchBm03Done.title}" đã hoàn tất và đang được hiển thị trong mục Đã hoàn thành.`,
                });
                if (readyItems.length > 0 && !selectedReadyItem) {
                    setSelectedReadyItem(readyItems[0]);
                }
                return;
            }
            const matchBm03Upcoming = upcomingItems.find((i) => i.kind === 'BM03' || i.kind?.startsWith('BM03'));
            if (matchBm03Upcoming) {
                updateNotice({
                    type: 'warning',
                    message: `Nhiệm vụ "${matchBm03Upcoming.title}" chưa mở cổng thực hiện (dự kiến mở: ${matchBm03Upcoming.openAt ? formatDate(matchBm03Upcoming.openAt) : 'trong 7 ngày tới'}).`,
                });
                if (readyItems.length > 0 && !selectedReadyItem) {
                    setSelectedReadyItem(readyItems[0]);
                }
                return;
            }
            // Thông báo xem lại ở mục Đã hoàn thành bên dưới
            updateNotice({
                type: 'info',
                message: 'Phiếu theo dõi tiến độ hiện không còn ở trạng thái chờ xác nhận. Bạn có thể xem lại chi tiết ở mục Đã hoàn thành bên dưới.',
            });
            if (readyItems.length > 0 && !selectedReadyItem) {
                setSelectedReadyItem(readyItems[0]);
            }
            return;
        }

        // 3.6. Fallback cho BM04 nếu không nằm trong ready/done/upcoming (xem tại Đã hoàn thành bên dưới)
        if (targetKind === 'BM04') {
            updateNotice({
                type: 'info',
                message: 'Phiếu nhận xét (BM04) chưa hoàn tất ký xác nhận hoặc có thể xem chi tiết tại mục Đã hoàn thành bên dưới.',
            });
            if (readyItems.length > 0 && !selectedReadyItem) {
                setSelectedReadyItem(readyItems[0]);
            }
            return;
        }

        // 4. Không tìm thấy mục hợp lệ
        updateNotice({
            type: 'warning',
            message: 'Yêu cầu công việc trong liên kết không còn hiệu lực hoặc đã thay đổi theo tiến độ hiện tại.',
        });
        if (readyItems.length > 0 && !selectedReadyItem) {
            setSelectedReadyItem(readyItems[0]);
        }
    }, [isLoading, dashboardData, searchParams, readyItems, doneItems, upcomingItems, selectedReadyItem]);

    // Khi danh sách readyItems thay đổi hoặc item đang chọn bị xóa sau hoàn thành
    useEffect(() => {
        if (readyItems.length > 0) {
            const exists = readyItems.some((i) => i.id === selectedReadyItem?.id);
            if (!exists) {
                setSelectedReadyItem(readyItems[0]);
            }
        } else {
            setSelectedReadyItem(null);
        }
    }, [readyItems, selectedReadyItem]);

    // Xử lý chuyển đổi giữa các việc READY (khi có nhiều hơn 1 việc cần làm)
    const handleSelectReadyItem = (item) => {
        setSelectedReadyItem(item);
        setDeeplinkNotice(null);
        setSearchParams({ work: item.kind });
    };

    // Callback sau khi hoàn thành một tác vụ (nộp đề cương, xác nhận BM03, nộp hồ sơ...)
    const handleActionCompleted = async () => {
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: dashboardKeys.studentDashboard(scope) }),
            queryClient.invalidateQueries({ queryKey: ['registration'] }),
        ]);
        await studentDashboardQuery.refetch();
        if (registrationQuery.refetch) {
            await registrationQuery.refetch();
        }
    };

    // Nút làm mới dữ liệu
    const handleRefetch = async () => {
        await Promise.all([
            studentDashboardQuery.refetch(),
            registrationQuery.refetch(),
        ]);
        message.success('Đã cập nhật dữ liệu việc mới nhất.');
    };

    // Trạng thái tải dữ liệu
    if (isLoading && !dashboardData) {
        return (
            <div className="student-work-hub-container">
                <div style={{ textAlign: 'center', padding: '80px 0' }}>
                    <Spin size="large" description="Đang tải danh sách việc cần làm..." />
                </div>
            </div>
        );
    }

    // Trạng thái lỗi tải dữ liệu
    if (isError && !dashboardData) {
        return (
            <div className="student-work-hub-container">
                <Alert
                    type="error"
                    showIcon
                    title="Lỗi tải dữ liệu công việc"
                    description={error?.message || 'Không thể tải danh sách việc cần làm của sinh viên. Vui lòng thử lại.'}
                    action={
                        <Button type="primary" icon={<ReloadOutlined />} onClick={() => refetch()}>
                            Thử lại
                        </Button>
                    }
                />
            </div>
        );
    }

    // Dữ liệu hiển thị Header
    const topicTitle =
        registrationDetails?.topic?.title ||
        registration?.topic?.title ||
        'Chưa đăng ký đề tài';
    const topicCode =
        registrationDetails?.topic?.topicCode ||
        (registration?.topic?.id ? `DT-${String(registration.topic.id).padStart(3, '0')}` : null);
    const mentorName =
        registrationDetails?.mentorFullName ||
        registration?.topic?.mentor?.fullName ||
        'Chưa phân công';
    const semesterName = activeSemester?.name || 'Học kỳ hiện tại';
    const studentCode =
        user?.code ||
        registrationDetails?.members?.[0]?.code ||
        registration?.student?.code ||
        '';
    const statusConfig = getStatusTagConfig(registration?.status || registrationDetails?.status);

    const activeUrgency = getItemUrgencyBadge(selectedReadyItem);

    return (
        <div className="student-work-hub-container hub-animate-in">
            {/* Header Bento Card */}
            <header className="work-hub-header">
                <div className="work-hub-header-main">
                    <div className="work-hub-eyebrow">
                        <span className="work-hub-page-tag">
                            <ThunderboltOutlined /> Việc của tôi
                        </span>
                        {topicCode && (
                            <Tag color="cyan">
                                <BookOutlined /> {topicCode}
                            </Tag>
                        )}
                        <Tag color={statusConfig.color || 'default'}>
                            {statusConfig.label}
                        </Tag>
                    </div>

                    <h1 className="work-hub-topic-title">{topicTitle}</h1>

                    <div className="work-hub-meta-grid">
                        <div className="work-hub-meta-item">
                            <UserOutlined />
                            <span>GVHD: <strong>{mentorName}</strong></span>
                        </div>
                        <div className="work-hub-meta-item">
                            <ApartmentOutlined />
                            <span>Đợt: <strong>{semesterName}</strong></span>
                        </div>
                        {studentCode && (
                            <div className="work-hub-meta-item">
                                <IdcardOutlined />
                                <span>Mã sinh viên: <strong>{studentCode}</strong></span>
                            </div>
                        )}
                    </div>
                </div>

                <div className="work-hub-header-actions">
                    <Button
                        icon={<ReloadOutlined />}
                        onClick={handleRefetch}
                        loading={isLoading}
                        className="min-h-[40px] sm:min-h-0"
                    >
                        Làm mới
                    </Button>
                </div>
            </header>

            {/* Thông báo điều hướng deep link (nếu có) */}
            {deeplinkNotice && (
                <Alert
                    className="work-hub-notice"
                    type={deeplinkNotice.type}
                    showIcon
                    closable
                    onClose={() => setDeeplinkNotice(null)}
                    title={deeplinkNotice.message}
                />
            )}

            {/* VÙNG 1: CẦN LÀM NGAY (READY) */}
            <section className="region-ready" id="region-ready">
                {readyItems.length > 0 && selectedReadyItem ? (
                    <div className="work-hero-card">
                        <div className="work-hero-header">
                            <div>
                                <div className="work-hero-badge-group">
                                    <Tag color={activeUrgency?.color} icon={activeUrgency?.icon}>
                                        {activeUrgency?.label}
                                    </Tag>
                                    {selectedReadyItem.isOptional && primaryReadyItems.length > 0 ? (
                                        <Tag color="default">Tác vụ tùy chọn</Tag>
                                    ) : (
                                        <Tag color="default">
                                            Nhiệm vụ {(primaryReadyItems.length > 0 ? primaryReadyItems : readyItems).indexOf(selectedReadyItem) + 1} / {(primaryReadyItems.length > 0 ? primaryReadyItems : readyItems).length}
                                        </Tag>
                                    )}
                                </div>
                                <h2 className="work-hero-title">{selectedReadyItem.title}</h2>
                            </div>

                            {selectedReadyItem.dueAt && (
                                <div className={`work-hero-due ${activeUrgency?.type === 'overdue' ? 'overdue' : activeUrgency?.type === 'urgent' ? 'urgent' : ''}`}>
                                    <ClockCircleOutlined />
                                    <span>
                                        {selectedReadyItem.isOptional ? 'Hạn đề xuất tùy chọn' : 'Hạn chót'}: {formatDateTime(selectedReadyItem.dueAt)}
                                    </span>
                                </div>
                            )}
                        </div>

                        {/* Danh sách chọn chỉ hiện các việc chính (tách việc tùy chọn xuống thanh phụ bên dưới) */}
                        {(primaryReadyItems.length > 1 || (selectedReadyItem.isOptional && primaryReadyItems.length > 0)) && (
                            <div className="work-ready-pills">
                                {primaryReadyItems.map((item) => {
                                    const isSelected = selectedReadyItem?.id === item.id;
                                    const badge = getItemUrgencyBadge(item);
                                    return (
                                        <button
                                            key={item.id}
                                            type="button"
                                            className={`work-item-pill ${isSelected ? 'active' : ''}`}
                                            onClick={() => handleSelectReadyItem(item)}
                                        >
                                            <span>{item.title}</span>
                                            {badge?.type === 'overdue' && (
                                                <Tag color="error" style={{ margin: 0, padding: '0 4px', fontSize: 10 }}>
                                                    Quá hạn
                                                </Tag>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        )}

                        <p className="work-hero-desc">{selectedReadyItem.description}</p>
                        {archiveProgressMeta && (
                            <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50/90 px-3.5 py-2.5 space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span className="font-semibold text-slate-700">
                                        Tiến độ tài liệu: {archiveProgressMeta.completedCount}/{archiveProgressMeta.total} tệp bắt buộc
                                    </span>
                                    {archiveProgressMeta.missingLabels.length > 0 ? (
                                        <Tag color="warning" className="m-0 !whitespace-normal !h-auto !py-0.5 max-w-full">
                                            Còn thiếu: {archiveProgressMeta.missingLabels.join(', ')}
                                        </Tag>
                                    ) : (
                                        <Tag color="success" className="m-0 !whitespace-normal !h-auto !py-0.5 max-w-full">
                                            Đã đủ {archiveProgressMeta.total}/{archiveProgressMeta.total} tệp bắt buộc
                                        </Tag>
                                    )}
                                </div>
                                <Progress
                                    percent={archiveProgressMeta.percent}
                                    size="small"
                                    status={archiveProgressMeta.missingLabels.length === 0 ? 'success' : 'active'}
                                    strokeColor={archiveProgressMeta.missingLabels.length === 0 ? '#16a34a' : '#0f766e'}
                                    showInfo={false}
                                />
                            </div>
                        )}
                        {selectedReadyItem.isOptional && (
                            <Alert
                                className="mb-3"
                                type="info"
                                showIcon
                                title="Nhiệm vụ tùy chọn — bạn không cần nộp nếu giữ nguyên tên đề tài"
                                description="Việc thực hiện đề tài và theo dõi tiến độ vẫn diễn ra bình thường mà không phụ thuộc vào phiếu đề nghị điều chỉnh này."
                            />
                        )}

                        {/* Nhúng component xử lý nghiệp vụ cho việc đang chọn */}
                        <div className="work-hero-action-box">
                            <StudentWorkActions
                                item={selectedReadyItem}
                                registration={effectiveRegistration}
                                sources={sources}
                                onCompleted={handleActionCompleted}
                            />
                        </div>

                        {/* Thanh thao tác tùy chọn thu gọn khi có nhiệm vụ chính */}
                        {primaryReadyItems.length > 0 && optionalReadyItems.length > 0 && (
                            <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                                <span>Thao tác bổ sung (không bắt buộc):</span>
                                <div className="flex flex-wrap items-center gap-2">
                                    {optionalReadyItems.map((optItem) => {
                                        const isOptSelected = selectedReadyItem?.id === optItem.id;
                                        return (
                                            <Button
                                                key={optItem.id}
                                                size="small"
                                                type={isOptSelected ? 'primary' : 'default'}
                                                ghost={isOptSelected}
                                                icon={<EditOutlined />}
                                                onClick={() => handleSelectReadyItem(optItem)}
                                                className="min-h-[40px] sm:min-h-0"
                                            >
                                                {optItem.title}
                                            </Button>
                                        );
                                    })}
                                    {selectedReadyItem.isOptional && (
                                        <Button
                                            size="small"
                                            type="link"
                                            onClick={() => handleSelectReadyItem(primaryReadyItems[0])}
                                            className="min-h-[40px] sm:min-h-0"
                                        >
                                            Quay lại việc chính
                                        </Button>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                ) : waitingStatus ? (
                    /* Trạng thái chờ trang nhã khi không có việc READY và có waitingStatus */
                    <div className="work-waiting-card">
                        <div className="work-waiting-icon-box">
                            <HourglassOutlined />
                        </div>
                        <div className="work-waiting-content">
                            <h3 className="work-waiting-title">{waitingStatus.title}</h3>
                            <p className="work-waiting-desc">{waitingStatus.description}</p>
                        </div>
                    </div>
                ) : (
                    /* Trạng thái hoàn thành / chưa có việc khi không có việc READY lẫn waitingStatus */
                    <div className="work-empty-card">
                        <CheckCircleOutlined className="work-empty-icon" />
                        <h3 className="work-empty-title">Hiện chưa có việc cần làm</h3>
                        <p className="work-empty-desc">
                            Bạn đã hoàn thành các nhiệm vụ trong giai đoạn này hoặc hệ thống chưa mở đợt tiếp theo.
                        </p>
                    </div>
                )}
            </section>

            {/* BỐ CỤC PHỤ: LƯỚI 2 CỘT THÍCH ỨNG (SẮP TỚI hoặc NHẬT KÝ BUỔI GẶP) & ĐÃ HOÀN THÀNH */}
            <div className="work-hub-secondary-grid">
                {showMeetingsInLeftColumn ? (
                    <section className="region-meetings" id="region-meetings">
                        <div className="region-header">
                            <h3 className="region-title meetings">
                                <CalendarOutlined /> Nhật ký buổi gặp hướng dẫn
                            </h3>
                            <div className="flex items-center gap-2">
                                <Tag color="cyan">{activeBm03Meetings.length} buổi</Tag>
                                {bm03ReadyItem && !['BM03_VIEW', 'BM03_ACK'].includes(selectedReadyItem?.kind) && (
                                    <Button
                                        size="small"
                                        type="link"
                                        onClick={() => handleSelectReadyItem(bm03ReadyItem)}
                                    >
                                        Mở ở vùng làm việc
                                    </Button>
                                )}
                            </div>
                        </div>

                        <div className="meeting-summary-list">
                            {activeBm03Meetings.map((entry, idx) => {
                                const isSigned = Boolean(entry.advisorSignedAt || entry.isLocked);
                                return (
                                    <div key={entry.id || `m-${idx}`} className="meeting-summary-card">
                                        <div className="meeting-summary-header">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <Tag color="cyan" className="m-0 font-semibold">
                                                    Buổi {entry.sessionNumber || idx + 1}
                                                </Tag>
                                                <span className="text-xs font-medium text-slate-600 tabular-nums">
                                                    {entry.meetingDate ? formatDate(entry.meetingDate) : '---'}
                                                </span>
                                            </div>
                                            <Tag color={isSigned ? 'success' : 'warning'} className="m-0">
                                                {isSigned ? 'Đã ký khóa' : 'Chưa ký'}
                                            </Tag>
                                        </div>
                                        <p className="meeting-summary-content">
                                            {entry.discussionContent || entry.studentCompletedWork || entry.content || '---'}
                                        </p>
                                        {entry.nextTasks && (
                                            <div className="meeting-summary-next">
                                                <strong>Nhiệm vụ tiếp theo: </strong>
                                                {entry.nextTasks}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </section>
                ) : (
                    /* VÙNG 2: SẮP TỚI (UPCOMING - TRONG 7 NGÀY) */
                    <section className="region-upcoming" id="region-upcoming">
                        <div className="region-header">
                            <h3 className="region-title upcoming">
                                <CalendarOutlined /> Sắp tới (trong 7 ngày)
                            </h3>
                            {upcomingItems.length > 0 && (
                                <Tag color="blue">{upcomingItems.length} mốc</Tag>
                            )}
                        </div>

                        {upcomingItems.length > 0 ? (
                            upcomingItems.map((item) => (
                                <div key={item.id} className="upcoming-item-card">
                                    <div className="upcoming-item-header">
                                        <h4 className="upcoming-item-title">{item.title}</h4>
                                        <Tag color="blue" icon={<InfoCircleOutlined />}>
                                            Chưa mở cổng
                                        </Tag>
                                    </div>

                                    <p className="upcoming-item-desc">{item.description}</p>

                                    <div className="upcoming-item-meta">
                                        {item.openAt && (
                                            <span>
                                                Dự kiến mở: <strong>{formatDateTime(item.openAt)}</strong>
                                            </span>
                                        )}
                                        {item.dueAt && (
                                            <span>
                                                Hạn nộp: <strong>{formatDateTime(item.dueAt)}</strong>
                                            </span>
                                        )}
                                    </div>
                                </div>
                            ))
                        ) : (
                            <div className="upcoming-empty-note">
                                Không có mốc nào sắp mở trong 7 ngày tới.
                            </div>
                        )}
                    </section>
                )}

                {/* VÙNG 3: ĐÃ HOÀN THÀNH (DONE / HISTORY) */}
                <DoneWorkItemsSection
                    doneItems={doneItems}
                    expandedDoneKey={expandedDoneKey}
                    registration={effectiveRegistration}
                    sources={sources}
                    formatDateTime={formatDateTime}
                />
            </div>

            {showMeetingsInLeftColumn && (
                <section className="region-upcoming region-upcoming-compact" id="region-upcoming">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-2 font-semibold text-slate-700">
                            <CalendarOutlined className="text-sky-600" />
                            Sắp tới (trong 7 ngày)
                        </span>
                        <Tag color="default" className="m-0">
                            Chưa mở cổng mới trong 7 ngày tới
                        </Tag>
                    </div>
                </section>
            )}

            <StudentExceptionRequestsPanel registration={effectiveRegistration} />
        </div>
    );
}
