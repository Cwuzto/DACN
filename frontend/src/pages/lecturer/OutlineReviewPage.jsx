import React, { useState, useMemo, useEffect } from 'react';
import { getSafeAttachmentUrl } from '../../utils/portalSafety';
import { useSearchParams } from 'react-router-dom';
import {
    Avatar,
    Button,
    Card,
    DatePicker,
    Empty,
    Form,
    Input,
    Modal,
    Select,
    Space,
    Tag,
    Tooltip,
    message,
} from 'antd';
import {
    CalendarOutlined,
    CheckCircleOutlined,
    CheckSquareOutlined,
    ClockCircleOutlined,
    CloseCircleOutlined,
    EditOutlined,
    EnvironmentOutlined,
    ExclamationCircleOutlined,
    EyeOutlined,
    FilePdfOutlined,
    HistoryOutlined,
    LinkOutlined,
    ReloadOutlined,
    RobotOutlined,
    SearchOutlined,
    TeamOutlined,
    UserOutlined,
    VideoCameraOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { useRegistrations } from '../../queries/registrationQueries';
import { useCouncilLogs } from '../../queries/councilQueries';
import QueryPanel from '../../components/common/QueryPanel';
import ContentSkeleton from '../../components/common/ContentSkeleton';
import ResponsiveTable from '../../components/common/ResponsiveTable';
import CouncilAuditLogModal from '../../components/admin/CouncilAuditLogModal';
import BM01CopilotDrawer from '../../components/student/BM01CopilotDrawer';
import OutlineReviewModal from '../../components/lecturer/OutlineReviewModal';
import PdfPreviewModal from '../../components/common/PdfPreviewModal';
import aiService from '../../services/aiService';
import councilService from '../../services/councilService';
import { resolveGovernedAssetUrl } from '../../services/resumableUploadService';

function extractBm01Submissions(record) {
    if (!record) return [];

    const collected = [];
    const seen = new Set();
    const pushUnique = (sub) => {
        if (!sub) return;
        const key = sub.id != null ? `id:${sub.id}` : `asset:${sub.assetId || ''}|url:${sub.fileUrl || ''}`;
        if (seen.has(key)) return;
        seen.add(key);
        collected.push(sub);
    };

    if (Array.isArray(record.bm01Submissions) && record.bm01Submissions.length > 0) {
        record.bm01Submissions.forEach(pushUnique);
    }

    if (Array.isArray(record.submissions) && record.submissions.length > 0) {
        const bm01Filtered = record.submissions.filter(
            (sub) =>
                sub?.task?.taskType?.startsWith('BM01') ||
                sub?.formCode === 'BM01' ||
                sub?.isBM01
        );
        (bm01Filtered.length > 0 ? bm01Filtered : record.submissions).forEach(pushUnique);
    }

    if (Array.isArray(record.tasks)) {
        record.tasks
            .filter((task) => task?.taskType?.startsWith('BM01'))
            .forEach((task) => {
                if (Array.isArray(task.submissions)) {
                    task.submissions.forEach((sub) => {
                        pushUnique(sub?.task ? sub : { ...sub, task });
                    });
                }
            });
    }

    if (collected.length > 0) {
        return collected.sort((a, b) => {
            const ta = a?.submittedAt ? new Date(a.submittedAt).getTime() : 0;
            const tb = b?.submittedAt ? new Date(b.submittedAt).getTime() : 0;
            return tb - ta;
        });
    }

    if (record.outlineFileUrl || record.outlineAssetId) {
        return [
            {
                id: `outline-${record.id}`,
                assetId: record.outlineAssetId || null,
                fileUrl: record.outlineFileUrl || null,
                fileName: record.outlineFileName || 'de_cuong_chi_tiet_bm01.pdf',
                content: record.studentNote || null,
                submittedAt: record.updatedAt || null,
                isBM01: true,
            },
        ];
    }

    return [];
}

function formatMeetingMode(mode) {
    if (mode === 'ONLINE' || mode === 'MICROSOFT_TEAMS') return 'Trực tuyến';
    if (mode === 'HYBRID') return 'Kết hợp';
    if (mode === 'IN_PERSON' || mode === 'OFFLINE') return 'Trực tiếp';
    return 'Chưa cập nhật';
}

function formatDefenseDate(dateValue) {
    if (!dateValue) return 'Chưa xếp lịch';
    const d = dayjs(dateValue);
    if (!d.isValid()) return 'Chưa xếp lịch';
    if (d.hour() === 0 && d.minute() === 0) {
        return d.format('DD/MM/YYYY');
    }
    return d.format('DD/MM/YYYY HH:mm');
}

/**
 * OutlineReviewPage — Hội đồng xét duyệt đề cương
 * Thiết kế đồng bộ chuẩn Swiss Style / Teal #0D9488 với CouncilDetailPage.
 * Tuân thủ AGENTS.md Rule 2.1 (TopicRegistration 1 SV/1 đề tài), Rule 2.4 (UTF-8 no BOM),
 * Rule 2.6 (Ant Design Button icons, tiếng Việt thuần túy, không ký tự đồ họa thô/emoji).
 */
export default function OutlineReviewPage() {
    const { user: currentUser } = useAuthStore();
    const scope = queryKeys.scope(currentUser);
    const [searchParams] = useSearchParams();
    const targetRegistrationId = searchParams.get('registrationId');

    // Truy vấn danh sách đề tài phân công cho hội đồng của giảng viên
    const councilRegistrationsQuery = useRegistrations(scope, { asCouncilMember: 'true' });
    const registrations = councilRegistrationsQuery.data || [];

    // Gom nhóm registrations theo outlineCouncil.id
    const councilGroups = useMemo(() => {
        const map = new Map();
        registrations.forEach((reg) => {
            const councilObj = reg.outlineCouncil || null;
            const key = councilObj?.id != null ? String(councilObj.id) : 'unassigned';
            if (!map.has(key)) {
                map.set(key, {
                    key,
                    council: councilObj,
                    semesterName: councilObj?.semester?.name || reg.semester?.name || null,
                    registrations: [],
                });
            }
            map.get(key).registrations.push(reg);
        });
        return Array.from(map.values());
    }, [registrations]);

    const [selectedCouncilKey, setSelectedCouncilKey] = useState(null);

    // Đồng bộ hội đồng đang chọn (mặc định chọn hội đồng đầu tiên)
    useEffect(() => {
        if (!councilGroups.length) {
            setSelectedCouncilKey(null);
            return;
        }
        const exists = councilGroups.some((g) => g.key === selectedCouncilKey);
        if (!exists) {
            setSelectedCouncilKey(councilGroups[0].key);
        }
    }, [councilGroups, selectedCouncilKey]);

    const activeGroup = useMemo(() => {
        if (!councilGroups.length) return null;
        return councilGroups.find((g) => g.key === selectedCouncilKey) || councilGroups[0];
    }, [councilGroups, selectedCouncilKey]);

    const activeCouncil = activeGroup?.council || null;
    const councilRegistrations = activeGroup?.registrations || [];

    // Tìm kiếm trong hội đồng đang chọn
    const [searchText, setSearchText] = useState('');

    // Modals thẩm định & AI Copilot
    const [selectedRecordForReview, setSelectedRecordForReview] = useState(null);
    const [reviewModalOpen, setReviewModalOpen] = useState(false);
    const [openingPdfId, setOpeningPdfId] = useState(null);
    const [pdfPreview, setPdfPreview] = useState({ open: false, url: '', title: '' });

    const [copilotOpen, setCopilotOpen] = useState(false);
    const [copilotLoading, setCopilotLoading] = useState(false);
    const [copilotData, setCopilotData] = useState(null);

    // Modal cập nhật & công bố lịch họp (Chủ tịch / Thư ký)
    const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
    const [scheduleSubmitting, setScheduleSubmitting] = useState(false);
    const [scheduleForm] = Form.useForm();
    const watchedMeetingMode = Form.useWatch('meetingMode', scheduleForm);

    // Modal lịch sử thay đổi lịch họp
    const [logModalOpen, setLogModalOpen] = useState(false);
    const councilLogsQuery = useCouncilLogs(
        scope,
        activeCouncil?.id,
        Boolean(activeCouncil?.id) && logModalOpen
    );

    // Thành viên hoạt động của hội đồng đang chọn
    const activeMembers = useMemo(
        () => (activeCouncil?.members || []).filter((m) => m.isActive !== false),
        [activeCouncil]
    );

    const chairman = useMemo(
        () => activeMembers.find((m) => m.roleInCouncil === 'CHAIRMAN'),
        [activeMembers]
    );
    const secretary = useMemo(
        () => activeMembers.find((m) => m.roleInCouncil === 'SECRETARY'),
        [activeMembers]
    );
    const reviewer = useMemo(
        () => activeMembers.find((m) => m.roleInCouncil === 'REVIEWER' || m.roleInCouncil === 'MEMBER'),
        [activeMembers]
    );

    const currentMembership = useMemo(() => {
        if (!activeMembers.length || !currentUser?.id) return null;
        return activeMembers.find(
            (m) => m.lecturerId === currentUser.id || m.lecturer?.id === currentUser.id
        );
    }, [activeMembers, currentUser]);

    const currentRoleInCouncil = useMemo(() => {
        if (currentMembership?.roleInCouncil) {
            return currentMembership.roleInCouncil;
        }
        if (currentUser?.isCouncilChairman) {
            return 'CHAIRMAN';
        }
        return null;
    }, [currentMembership, currentUser]);

    const isChairman = currentRoleInCouncil === 'CHAIRMAN';
    const isSecretary = currentRoleInCouncil === 'SECRETARY';
    const isChairmanOrSecretary = isChairman || isSecretary;
    const isMember = currentRoleInCouncil === 'MEMBER' || currentRoleInCouncil === 'REVIEWER';

    // Deep link tự động chuyển đúng hội đồng và mở modal khi có registrationId trên URL
    useEffect(() => {
        if (targetRegistrationId && registrations.length > 0) {
            const target = registrations.find((r) => String(r.id) === String(targetRegistrationId));
            if (target) {
                const targetKey = target.outlineCouncil?.id != null ? String(target.outlineCouncil.id) : 'unassigned';
                setSelectedCouncilKey(targetKey);
                setSelectedRecordForReview(target);
                setReviewModalOpen(true);
            }
        }
    }, [targetRegistrationId, registrations]);

    // Lọc danh sách sinh viên theo từ khóa
    const filteredRegistrations = useMemo(() => {
        if (!searchText.trim()) return councilRegistrations;
        const lower = searchText.trim().toLowerCase();
        return councilRegistrations.filter((record) => {
            const studentName = (record.student?.fullName || '').toLowerCase();
            const studentCode = (record.student?.code || '').toLowerCase();
            const topicTitle = (record.adjustedTitle || record.topic?.title || record.customTopicTitle || '').toLowerCase();
            const mentorName = (record.topic?.mentor?.fullName || '').toLowerCase();
            return (
                studentName.includes(lower) ||
                studentCode.includes(lower) ||
                topicTitle.includes(lower) ||
                mentorName.includes(lower)
            );
        });
    }, [councilRegistrations, searchText]);

    // Mở Modal Cập nhật & Công bố lịch họp
    const openScheduleModal = () => {
        if (!activeCouncil?.id) return;
        const normalizedMode =
            activeCouncil.meetingMode === 'ONLINE' || activeCouncil.meetingMode === 'MICROSOFT_TEAMS'
                ? 'MICROSOFT_TEAMS'
                : 'IN_PERSON';
        scheduleForm.setFieldsValue({
            defenseDate: activeCouncil.defenseDate ? dayjs(activeCouncil.defenseDate) : null,
            meetingMode: normalizedMode,
            location: activeCouncil.location || '',
            meetingUrl: activeCouncil.meetingUrl || '',
        });
        setScheduleModalOpen(true);
    };

    const handleSaveSchedule = async () => {
        if (!activeCouncil?.id) return;
        try {
            const values = await scheduleForm.validateFields();
            setScheduleSubmitting(true);
            const isOnline = values.meetingMode === 'MICROSOFT_TEAMS';
            const payload = {
                defenseDate: values.defenseDate.toISOString(),
                meetingMode: values.meetingMode,
                location: isOnline ? null : (values.location || '').trim(),
                meetingUrl: isOnline ? (values.meetingUrl || '').trim() : null,
            };
            const res = await councilService.publishSchedule(activeCouncil.id, payload);
            if (res?.success !== false) {
                message.success('Đã cập nhật và công bố lịch họp hội đồng thành công.');
                setScheduleModalOpen(false);
                councilRegistrationsQuery.refetch();
                councilLogsQuery.refetch();
            } else {
                message.error(res?.message || 'Không thể cập nhật lịch họp hội đồng.');
            }
        } catch (err) {
            if (err?.errorFields) return;
            message.error(err?.message || 'Lỗi khi cập nhật lịch họp hội đồng.');
        } finally {
            setScheduleSubmitting(false);
        }
    };

    // Mở trực tiếp tệp PDF Đề cương
    const handleOpenOutlinePdf = async (record) => {
        const bm01Subs = extractBm01Submissions(record);
        const latestSub = bm01Subs[0] || null;
        const assetId = latestSub?.assetId || record?.outlineAssetId || null;
        const rawUrl = latestSub?.fileUrl || record?.outlineFileUrl || null;

        if (!assetId && !rawUrl) {
            message.warning('Sinh viên chưa nộp tệp PDF đề cương.');
            return;
        }

        try {
            setOpeningPdfId(record.id);
            const targetUrl = await resolveGovernedAssetUrl({
                assetId,
                fileUrl: rawUrl,
                inline: true,
            });
            if (!targetUrl) {
                message.error('Không lấy được đường dẫn tệp PDF đề cương.');
                return;
            }
            const studentName = record?.student?.fullName || record?.student?.code || 'Sinh viên';
            setPdfPreview({
                open: true,
                url: targetUrl,
                title: `Xem trước đề cương — ${studentName}`,
            });
        } catch (error) {
            message.error(error?.message || 'Không thể mở tệp PDF đề cương.');
        } finally {
            setOpeningPdfId(null);
        }
    };

    // Mở Modal Thẩm định đề cương / Xem & Góp ý
    const handleOpenReviewModal = (record) => {
        setSelectedRecordForReview(record);
        setReviewModalOpen(true);
    };

    // Mở trợ lý AI đánh giá đề cương
    const handleOpenCopilot = async (record) => {
        try {
            setCopilotLoading(true);
            setCopilotOpen(true);
            const bm01Subs = extractBm01Submissions(record);
            const latestSub = bm01Subs[0] || record?.submissions?.[0] || null;
            const resolvedTitle = record?.adjustedTitle || record?.topic?.title || record?.customTopicTitle || '';
            const rawSummary = latestSub?.content || record?.studentNote || '';
            const payload = {
                topicTitle: resolvedTitle,
                studentName: record?.student?.fullName || '',
                registrationId: record?.id,
                outlineContent: {
                    topicTitle: resolvedTitle,
                    summary: typeof rawSummary === 'string' ? rawSummary : '',
                    objectives: record?.topic?.description || '',
                },
                assetId: latestSub?.assetId || record?.outlineAssetId || undefined,
                fileUrl: latestSub?.fileUrl || record?.outlineFileUrl || '',
            };
            const res = await aiService.analyzeBM01(payload);
            setCopilotData(res?.data || null);
        } catch (error) {
            message.error(error?.message || 'Không thể phân tích đề cương bằng AI');
        } finally {
            setCopilotLoading(false);
        }
    };

    const renderSubmissionRoundTag = (record) => {
        const submissionCount = record._count?.submissions || record.submissions?.length || 1;
        const isResubmission = submissionCount > 1 || record.status === 'BM01_NEEDS_REVISION' || record.status === 'BM01_RESUBMITTED';
        return isResubmission ? (
            <Tag color="purple" className="m-0 text-xs font-medium">
                Lần 2 (Sửa lại)
            </Tag>
        ) : (
            <Tag color="cyan" className="m-0 text-xs font-medium">
                Lần đầu
            </Tag>
        );
    };

    const renderReviewOutcomeTag = (record) => {
        const st = record.status;
        if (st === 'BM01_SUBMITTED') {
            return (
                <Tag color="gold" icon={<ClockCircleOutlined />} className="m-0 text-xs font-medium">
                    Chờ thẩm định
                </Tag>
            );
        }
        if (st === 'BM01_RESUBMITTED') {
            return (
                <Tag color="blue" icon={<ClockCircleOutlined />} className="m-0 text-xs font-medium">
                    Chờ duyệt bản nộp lại
                </Tag>
            );
        }
        if (st === 'BM01_NEEDS_REVISION') {
            return (
                <Tag color="warning" icon={<ExclamationCircleOutlined />} className="m-0 text-xs font-medium">
                    Yêu cầu chỉnh sửa
                </Tag>
            );
        }
        if (st === 'TERMINATED_BM01') {
            return (
                <Tag color="error" icon={<CloseCircleOutlined />} className="m-0 text-xs font-medium">
                    Không đạt
                </Tag>
            );
        }
        return (
            <Tag color="success" icon={<CheckCircleOutlined />} className="m-0 text-xs font-medium">
                Đã đạt
            </Tag>
        );
    };

    const renderRowActions = (record) => {
        const isReviewable = ['BM01_SUBMITTED', 'BM01_RESUBMITTED'].includes(record.status);
        return (
            <Space size="small" wrap>
                <Tooltip title="Mở tệp PDF đề cương sinh viên đã nộp">
                    <Button
                        size="small"
                        icon={<FilePdfOutlined />}
                        loading={openingPdfId === record.id}
                        onClick={() => handleOpenOutlinePdf(record)}
                    >
                        Xem đề cương
                    </Button>
                </Tooltip>

                <Tooltip title="Phân tích tính khả thi và phạm vi đề cương bằng AI">
                    <Button
                        size="small"
                        icon={<RobotOutlined />}
                        onClick={() => handleOpenCopilot(record)}
                    >
                        Đánh giá AI
                    </Button>
                </Tooltip>

                {isChairman && isReviewable ? (
                    <Button
                        type="primary"
                        size="small"
                        icon={<CheckSquareOutlined />}
                        onClick={() => handleOpenReviewModal(record)}
                    >
                        {record.status === 'BM01_RESUBMITTED' ? 'Duyệt bản nộp lại' : 'Thẩm định đề cương'}
                    </Button>
                ) : (
                    <Button
                        size="small"
                        icon={<EyeOutlined />}
                        onClick={() => handleOpenReviewModal(record)}
                    >
                        {isReviewable ? 'Xem & Góp ý' : 'Xem kết quả'}
                    </Button>
                )}
            </Space>
        );
    };

    // Bảng sinh viên (đã bỏ cột Trạng thái BM01_SUBMITTED)
    const columns = [
        {
            title: 'STT',
            key: 'index',
            width: 56,
            align: 'center',
            render: (_text, _record, index) => (
                <span className="text-slate-600 font-semibold tabular-nums">{index + 1}</span>
            ),
        },
        {
            title: 'MSSV',
            key: 'studentCode',
            width: 118,
            render: (_text, record) => (
                <span className="bg-teal-50 border border-teal-200 text-teal-900 font-mono text-xs font-bold px-2 py-0.5 rounded">
                    {record.student?.code || 'N/A'}
                </span>
            ),
        },
        {
            title: 'Sinh viên & Tên đề tài',
            key: 'topicAndStudent',
            render: (_text, record) => {
                const title = record.adjustedTitle || record.topic?.title || record.customTopicTitle || 'Chưa cập nhật tên đề tài';
                const student = record.student;
                const className = student?.studentProfile?.className || student?.class || '';
                return (
                    <div className="space-y-1">
                        <div className="font-semibold text-slate-900 text-sm leading-snug">
                            {title}
                        </div>
                        <div className="text-xs text-slate-500 flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-slate-700">
                                {student?.fullName || 'Sinh viên'}
                            </span>
                            {className && (
                                <>
                                    <span className="text-slate-300">|</span>
                                    <span>Lớp: {className}</span>
                                </>
                            )}
                        </div>
                    </div>
                );
            },
        },
        {
            title: 'Giảng viên HD',
            key: 'mentor',
            width: 175,
            render: (_text, record) => (
                <span className="text-xs font-medium text-slate-700">
                    {record.topic?.mentor?.fullName || 'Chưa phân công'}
                </span>
            ),
        },
        {
            title: 'Đợt nộp',
            key: 'submissionRound',
            width: 115,
            render: (_text, record) => renderSubmissionRoundTag(record),
        },
        {
            title: 'Kết quả xét duyệt',
            key: 'reviewOutcome',
            width: 175,
            render: (_text, record) => renderReviewOutcomeTag(record),
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 310,
            render: (_text, record) => renderRowActions(record),
        },
    ];

    const isInitialPending = councilRegistrationsQuery.isPending && !councilRegistrationsQuery.data;

    if (isInitialPending) {
        return <ContentSkeleton variant="table" />;
    }

    const isOnlineMeeting =
        activeCouncil?.meetingMode === 'ONLINE' || activeCouncil?.meetingMode === 'MICROSOFT_TEAMS';
    const isSchedulePublished = Boolean(activeCouncil?.schedulePublishedAt);

    const roleBadge = isChairman ? (
        <Tag color="teal" className="m-0 font-semibold border-teal-200 bg-teal-50 text-teal-800">
            Vai trò: Chủ tịch Hội đồng
        </Tag>
    ) : isSecretary ? (
        <Tag color="blue" className="m-0 font-semibold">
            Vai trò: Thư ký Hội đồng
        </Tag>
    ) : isMember ? (
        <Tag color="default" className="m-0 font-semibold">
            Vai trò: Phản biện viên
        </Tag>
    ) : null;

    const renderMemberRow = (roleLabel, member, accentClasses) => {
        const isCurrent =
            member && (member.lecturerId === currentUser?.id || member.lecturer?.id === currentUser?.id);
        return (
            <div className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60">
                <Avatar size={34} icon={<UserOutlined />} className={`${accentClasses} shrink-0`} />
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            {roleLabel}
                        </span>
                        {isCurrent && (
                            <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-semibold bg-teal-50 text-teal-700 border border-teal-200">
                                Bạn
                            </span>
                        )}
                    </div>
                    <div className="font-semibold text-slate-900 text-sm truncate">
                        {member?.lecturer?.fullName || 'Chưa phân công'}
                    </div>
                    {member?.lecturer?.email && (
                        <div className="text-xs text-slate-500 truncate" title={member.lecturer.email}>
                            {member.lecturer.email}
                        </div>
                    )}
                </div>
            </div>
        );
    };

    return (
        <section id="view-outline-evaluations" className="space-y-5">
            {/* Header Card — Minimalism & Swiss Style, Teal #0D9488 */}
            <div className="bg-white border border-slate-200/80 rounded-2xl shadow-sm p-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                        <div
                            className="w-11 h-11 rounded-xl border border-teal-200/80 bg-teal-50 text-teal-700 flex items-center justify-center text-lg shrink-0 mt-0.5 shadow-sm"
                            aria-hidden="true"
                        >
                            <TeamOutlined />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="text-xs font-semibold uppercase tracking-wider text-teal-700">
                                Hội đồng xét duyệt đề cương
                            </div>
                            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight leading-snug m-0 break-words">
                                {activeCouncil?.name || 'Hội đồng xét duyệt đề cương'}
                            </h1>
                            <div className="flex items-center gap-2 flex-wrap text-xs text-slate-600">
                                {activeGroup?.semesterName && (
                                    <span>
                                        Học kỳ: <strong className="text-slate-800">{activeGroup.semesterName}</strong>
                                    </span>
                                )}
                                {(activeCouncil?.decisionCode || activeCouncil?.decisionNumber) && (
                                    <>
                                        {activeGroup?.semesterName && <span className="text-slate-300">|</span>}
                                        <span>
                                            Số QĐ:{' '}
                                            <strong className="font-mono text-slate-800">
                                                {activeCouncil.decisionCode || activeCouncil.decisionNumber}
                                            </strong>
                                        </span>
                                    </>
                                )}
                                {(activeGroup?.semesterName || activeCouncil?.decisionCode || activeCouncil?.decisionNumber) && (
                                    <span className="text-slate-300">|</span>
                                )}
                                {roleBadge}
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-2.5 flex-wrap lg:justify-end shrink-0 w-full lg:w-auto">
                        {councilGroups.length > 1 && (
                            <Select
                                value={activeGroup?.key}
                                onChange={(val) => {
                                    setSelectedCouncilKey(val);
                                    setSearchText('');
                                }}
                                className="w-full sm:w-auto sm:min-w-[240px]"
                                options={councilGroups.map((group) => ({
                                    value: group.key,
                                    label: `${group.council?.name || 'Hội đồng đề cương'} (${group.registrations.length} SV)`,
                                }))}
                            />
                        )}
                        <Button
                            icon={<ReloadOutlined />}
                            loading={councilRegistrationsQuery.isFetching}
                            onClick={() => councilRegistrationsQuery.refetch()}
                        >
                            Làm mới
                        </Button>
                    </div>
                </div>
            </div>

            {/* 2 Khối thông tin ngang: 7 cột Thông tin lịch + 5 cột Thành phần Hội đồng */}
            {activeCouncil && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    {/* Left (7 cols): Thông tin lịch họp */}
                    <Card
                        title={
                            <div className="flex items-center gap-2 text-slate-900 font-bold text-base">
                                <CalendarOutlined className="text-teal-600" />
                                <span>Thông tin lịch họp</span>
                            </div>
                        }
                        extra={
                            <Space size={4}>
                                <Tooltip title="Lịch sử thay đổi lịch họp">
                                    <Button
                                        type="text"
                                        size="small"
                                        icon={<HistoryOutlined />}
                                        onClick={() => setLogModalOpen(true)}
                                        aria-label="Lịch sử thay đổi lịch họp"
                                        className="text-slate-500 hover:text-teal-700"
                                    />
                                </Tooltip>
                                {isChairmanOrSecretary && (
                                    <Tooltip title="Cập nhật lịch họp">
                                        <Button
                                            type="text"
                                            size="small"
                                            icon={<EditOutlined />}
                                            onClick={openScheduleModal}
                                            aria-label="Cập nhật lịch họp"
                                            className="text-slate-500 hover:text-teal-700"
                                        />
                                    </Tooltip>
                                )}
                            </Space>
                        }
                        className="lg:col-span-7 shadow-sm border border-slate-200/80 rounded-2xl"
                    >
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200/70">
                                <span className="text-xs font-semibold text-slate-500 block mb-1">
                                    Ngày tổ chức
                                </span>
                                <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                                    <CalendarOutlined className="text-teal-600 shrink-0" />
                                    <span>{formatDefenseDate(activeCouncil.defenseDate)}</span>
                                </div>
                            </div>

                            <div className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200/70">
                                <span className="text-xs font-semibold text-slate-500 block mb-1">
                                    Hình thức họp
                                </span>
                                <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                                    <VideoCameraOutlined className="text-teal-600 shrink-0" />
                                    <span>{formatMeetingMode(activeCouncil.meetingMode)}</span>
                                </div>
                            </div>

                            <div className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200/70">
                                <span className="text-xs font-semibold text-slate-500 block mb-1">
                                    {isOnlineMeeting ? 'Link họp trực tuyến' : 'Phòng họp'}
                                </span>
                                <div className="flex items-center gap-2 font-semibold text-slate-900 text-sm break-all">
                                    {isOnlineMeeting && getSafeAttachmentUrl(activeCouncil.meetingUrl) ? (
                                        <>
                                            <LinkOutlined className="text-teal-600 shrink-0" />
                                            <a
                                                href={getSafeAttachmentUrl(activeCouncil.meetingUrl)}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="text-teal-700 hover:text-teal-800 underline"
                                            >
                                                {activeCouncil.meetingUrl}
                                            </a>
                                        </>
                                    ) : (
                                        <>
                                            <EnvironmentOutlined className="text-teal-600 shrink-0" />
                                            <span>{activeCouncil.location || activeCouncil.meetingUrl || 'Chưa cập nhật'}</span>
                                        </>
                                    )}
                                </div>
                            </div>

                            <div className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200/70">
                                <span className="text-xs font-semibold text-slate-500 block mb-1">
                                    Trạng thái công bố lịch
                                </span>
                                <div className="flex items-center gap-2 flex-wrap">
                                    {isSchedulePublished ? (
                                        <>
                                            <Tag color="success" icon={<CheckCircleOutlined />} className="m-0 font-semibold">
                                                Đã công bố lịch
                                            </Tag>
                                            <span className="text-xs text-slate-500">
                                                {dayjs(activeCouncil.schedulePublishedAt).format('DD/MM/YYYY HH:mm')}
                                            </span>
                                        </>
                                    ) : (
                                        <Tag color="default" icon={<ClockCircleOutlined />} className="m-0 font-medium">
                                            Chưa công bố lịch
                                        </Tag>
                                    )}
                                </div>
                            </div>
                        </div>
                    </Card>

                    {/* Right (5 cols): Thành phần Hội đồng (3 thành viên) */}
                    <Card
                        title={
                            <div className="flex items-center gap-2 text-slate-900 font-bold text-base">
                                <TeamOutlined className="text-teal-600" />
                                <span>Thành phần Hội đồng</span>
                            </div>
                        }
                        className="lg:col-span-5 shadow-sm border border-slate-200/80 rounded-2xl"
                    >
                        <div className="space-y-2.5">
                            {renderMemberRow('1. Chủ tịch Hội đồng', chairman, 'bg-teal-600')}
                            {renderMemberRow('2. Thư ký Hội đồng', secretary, 'bg-sky-600')}
                            {renderMemberRow('3. Phản biện viên', reviewer, 'bg-slate-600')}
                        </div>
                    </Card>
                </div>
            )}

            {/* Bảng danh sách sinh viên thuộc Hội đồng */}
            <Card
                title={
                    <div className="flex items-center justify-between flex-wrap gap-3 py-1">
                        <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900 text-base">
                                Danh sách sinh viên xét duyệt đề cương
                            </span>
                            <Tag color="cyan" className="m-0 font-semibold">
                                {councilRegistrations.length} SV
                            </Tag>
                        </div>
                        <Input
                            placeholder="Tìm kiếm theo MSSV, tên sinh viên, đề tài, GVHD..."
                            prefix={<SearchOutlined className="text-slate-400" />}
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                            allowClear
                            className="w-full sm:max-w-[360px]"
                        />
                    </div>
                }
                className="shadow-sm border border-slate-200/80 rounded-2xl"
            >
                <QueryPanel query={councilRegistrationsQuery}>
                    <ResponsiveTable
                        columns={columns}
                        dataSource={filteredRegistrations}
                        rowKey="id"
                        pagination={{
                            pageSize: 10,
                            showSizeChanger: true,
                            pageSizeOptions: ['10', '20', '50'],
                            showTotal: (total) => `Tổng cộng ${total} sinh viên`,
                        }}
                        mobileEmptyText="Chưa có sinh viên nào được phân công cho hội đồng này."
                        mobileCardRender={(record, { index }) => {
                            const title = record.adjustedTitle || record.topic?.title || record.customTopicTitle || 'Chưa cập nhật tên đề tài';
                            const student = record.student;
                            const className = student?.studentProfile?.className || student?.class || '';
                            const mentorName = record.topic?.mentor?.fullName || 'Chưa phân công';
                            return (
                                <div className="space-y-2.5">
                                    <div className="flex items-start justify-between gap-2 flex-wrap">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="text-xs font-semibold text-slate-500 tabular-nums">
                                                #{index + 1}
                                            </span>
                                            <span className="bg-teal-50 border border-teal-200 text-teal-900 font-mono text-xs font-bold px-2 py-0.5 rounded">
                                                {student?.code || 'N/A'}
                                            </span>
                                            {renderSubmissionRoundTag(record)}
                                        </div>
                                        {renderReviewOutcomeTag(record)}
                                    </div>

                                    <div>
                                        <div className="font-semibold text-slate-900 text-sm leading-snug">
                                            {title}
                                        </div>
                                        <div className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-1.5">
                                            <span className="font-semibold text-slate-800">
                                                {student?.fullName || 'Sinh viên'}
                                            </span>
                                            {className && (
                                                <>
                                                    <span className="text-slate-300">|</span>
                                                    <span>Lớp: {className}</span>
                                                </>
                                            )}
                                        </div>
                                        <div className="text-xs text-slate-500 mt-0.5">
                                            GVHD: <strong className="text-slate-700">{mentorName}</strong>
                                        </div>
                                    </div>

                                    <div className="pt-2 border-t border-slate-100">
                                        {renderRowActions(record)}
                                    </div>
                                </div>
                            );
                        }}
                        locale={{
                            emptyText: (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description="Chưa có sinh viên nào được phân công cho hội đồng này."
                                />
                            ),
                        }}
                    />
                </QueryPanel>
            </Card>

            {/* Modal Cập nhật & Công bố lịch họp (Chủ tịch / Thư ký) */}
            <Modal
                title="Cập nhật và công bố lịch họp hội đồng"
                open={scheduleModalOpen}
                onOk={handleSaveSchedule}
                onCancel={() => {
                    if (!scheduleSubmitting) setScheduleModalOpen(false);
                }}
                okText="Lưu và công bố lịch"
                cancelText="Hủy"
                confirmLoading={scheduleSubmitting}
                destroyOnHidden
            >
                <Form form={scheduleForm} layout="vertical" className="mt-4">
                    <Form.Item
                        name="defenseDate"
                        label="Ngày giờ tổ chức"
                        rules={[{ required: true, message: 'Vui lòng chọn ngày tổ chức họp hội đồng.' }]}
                    >
                        <DatePicker
                            showTime={{ format: 'HH:mm' }}
                            format="DD/MM/YYYY HH:mm"
                            placeholder="Chọn ngày và giờ họp"
                            style={{ width: '100%' }}
                        />
                    </Form.Item>

                    <Form.Item
                        name="meetingMode"
                        label="Hình thức họp"
                        rules={[{ required: true, message: 'Vui lòng chọn hình thức họp.' }]}
                    >
                        <Select
                            options={[
                                { label: 'Trực tiếp', value: 'IN_PERSON' },
                                { label: 'Trực tuyến', value: 'MICROSOFT_TEAMS' },
                            ]}
                        />
                    </Form.Item>

                    {watchedMeetingMode === 'MICROSOFT_TEAMS' ? (
                        <Form.Item
                            name="meetingUrl"
                            label="Đường dẫn họp trực tuyến"
                            rules={[
                                { required: true, message: 'Vui lòng nhập đường dẫn phòng họp trực tuyến.' },
                                {
                                    validator: (_rule, value) => {
                                        if (!value || String(value).trim().toLowerCase().startsWith('https://')) {
                                            return Promise.resolve();
                                        }
                                        return Promise.reject(new Error('Đường dẫn phải bắt đầu bằng https://'));
                                    },
                                },
                            ]}
                        >
                            <Input placeholder="https://teams.microsoft.com/..." />
                        </Form.Item>
                    ) : (
                        <Form.Item
                            name="location"
                            label="Phòng họp"
                            rules={[{ required: true, message: 'Vui lòng nhập địa điểm / phòng họp.' }]}
                        >
                            <Input placeholder="VD: P.301 Tòa C" />
                        </Form.Item>
                    )}
                </Form>
            </Modal>

            {/* Cửa sổ thẩm định đề cương (OutlineReviewModal) */}
            {reviewModalOpen && selectedRecordForReview && (
                <OutlineReviewModal
                    open={reviewModalOpen}
                    onClose={() => {
                        setReviewModalOpen(false);
                        setSelectedRecordForReview(null);
                    }}
                    onSuccess={() => {
                        councilRegistrationsQuery.refetch();
                    }}
                    registration={selectedRecordForReview}
                    currentRoleInCouncil={currentRoleInCouncil}
                    readOnly={isMember || !['BM01_SUBMITTED', 'BM01_RESUBMITTED'].includes(selectedRecordForReview?.status)}
                />
            )}

            {/* Trợ lý AI rà soát đề cương (BM01CopilotDrawer) */}
            <BM01CopilotDrawer
                open={copilotOpen}
                onClose={() => {
                    setCopilotOpen(false);
                    setCopilotData(null);
                }}
                data={copilotData}
                loading={copilotLoading}
            />

            {/* Modal Lịch sử thay đổi lịch họp */}
            <CouncilAuditLogModal
                open={logModalOpen}
                onCancel={() => setLogModalOpen(false)}
                council={activeCouncil}
                logs={councilLogsQuery.data || []}
                loading={councilLogsQuery.isLoading}
            />

            {/* Modal Xem trước PDF đề cương */}
            <PdfPreviewModal
                open={pdfPreview.open}
                url={pdfPreview.url}
                title={pdfPreview.title}
                onCancel={() => setPdfPreview({ open: false, url: '', title: '' })}
            />
        </section>
    );
}
