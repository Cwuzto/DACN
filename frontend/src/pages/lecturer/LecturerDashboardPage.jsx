import React, { useState, useEffect, useMemo } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Input, Popconfirm, Segmented, Select, Spin, Tag, message } from 'antd';
import {
    AuditOutlined,
    BellOutlined,
    BookOutlined,
    CalendarOutlined,
    CheckCircleOutlined,
    CheckOutlined,
    ClockCircleOutlined,
    CloseOutlined,
    ControlOutlined,
    FileSearchOutlined,
    FileTextOutlined,
    FormOutlined,
    PlusOutlined,
    ReloadOutlined,
    SafetyCertificateOutlined,
    ScheduleOutlined,
    TeamOutlined,
    TrophyOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useQueryClient } from '@tanstack/react-query';

import notificationService from '../../services/notificationService';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { canViewFeature } from '../../auth/policyEvaluator';
import { useSemesters } from '../../queries/semesterQueries';
import { useBm02aQueue } from '../../queries/bm02aQueries';
import { useMeetingMutation } from '../../queries/meetingQueries';
import { dashboardKeys, useLecturerOverview } from '../../queries/dashboardQueries';
import ContentSkeleton from '../../components/common/ContentSkeleton';
import AcademicRoadmapStepper from '../../components/common/AcademicRoadmapStepper';
import OverviewKpis from '../../components/lecturer/OverviewKpis';
import AttentionQueue from '../../components/lecturer/AttentionQueue';
import SupervisedStudentList from '../../components/lecturer/SupervisedStudentList';
import SecretaryDashboardView from './components/SecretaryDashboardView';
import ProgramDirectorDashboardView from './components/ProgramDirectorDashboardView';
import useDirectorWorkspaceStore, {
    DIRECTOR_WORKSPACE_MODES,
    isProgramDirectorDualModeUser,
} from '../../stores/useDirectorWorkspaceStore';
import { formatSemesterLabel } from '../../utils/semesterDisplay';
import {
    UNIFIED_ROADMAP_STAGES,
    countRegistrationsByStage,
    resolveSemesterActiveStep,
    getStageDateText,
    computeRoadmapProgressPercent,
} from '../../utils/academicRoadmap';
import './lecturer-opendesign.css';

export default function LecturerDashboardPage() {
    const navigate = useNavigate();
    const location = useLocation();
    const [searchParams, setSearchParams] = useSearchParams();
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const queryClient = useQueryClient();

    const [selectedSemesterId, setSelectedSemesterId] = useState(() => {
        const fromQuery = searchParams.get('semesterId');
        if (fromQuery && !Number.isNaN(Number(fromQuery))) return Number(fromQuery);
        return location.state?.semesterId ?? null;
    });

    const isSecretary = useMemo(() => {
        const groups = (user?.permissionGroups || []).map((g) => (typeof g === 'string' ? g : g?.code));
        return groups.includes('THU_KY') && !groups.some((code) => ['GIAM_DOC_CHUONG_TRINH', 'GVHD'].includes(code));
    }, [user]);

    const isProgramDirectorDualMode = useMemo(() => isProgramDirectorDualModeUser(user), [user]);
    const workspaceMode = useDirectorWorkspaceStore((state) => state.mode);
    const setWorkspaceMode = useDirectorWorkspaceStore((state) => state.setMode);
    const isDirectorDashboardActive =
        isProgramDirectorDualMode && workspaceMode === DIRECTOR_WORKSPACE_MODES.DIRECTOR;

    const semestersQuery = useSemesters(scope);
    const overviewQuery = useLecturerOverview(
        scope,
        selectedSemesterId,
        !isSecretary && !isDirectorDashboardActive,
    );
    const titleAdjustmentsQuery = useBm02aQueue(scope);

    // Modals
    const [meetingModalOpen, setMeetingModalOpen] = useState(false);
    const [broadcastModalOpen, setBroadcastModalOpen] = useState(false);

    // Meeting Log Form State
    const [meetingStudentId, setMeetingStudentId] = useState('');
    const [meetingDate, setMeetingDate] = useState(dayjs().format('YYYY-MM-DD'));
    const [meetingLocation, setMeetingLocation] = useState('Tại Lab H2-502');
    const [meetingContent, setMeetingContent] = useState('');
    const [meetingNextTask, setMeetingNextTask] = useState('');
    const [meetingSubmitting, setMeetingSubmitting] = useState(false);

    const meetingMutation = useMeetingMutation(scope, meetingStudentId);

    // Broadcast Form State
    const [broadcastSubject, setBroadcastSubject] = useState('');
    const [broadcastContent, setBroadcastContent] = useState('');
    const [broadcastSubmitting, setBroadcastSubmitting] = useState(false);

    const semesters = useMemo(() => semestersQuery.data || [], [semestersQuery.data]);
    const overview = overviewQuery.data;
    const activeSemester = overview?.activeSemester || null;
    const students = useMemo(() => overview?.students || [], [overview?.students]);
    const attentionItems = useMemo(() => overview?.attentionItems || [], [overview?.attentionItems]);
    const watchItems = useMemo(() => overview?.watchItems || [], [overview?.watchItems]);
    const mentorSummary = overview?.mentorSummary || null;

    useEffect(() => {
        if (students.length > 0) {
            setMeetingStudentId((current) => {
                const exists = students.some((s) => String(s.registrationId) === String(current));
                return exists ? current : String(students[0].registrationId);
            });
        } else {
            setMeetingStudentId('');
        }
    }, [students]);

    const selectedStudent = useMemo(
        () => students.find((s) => String(s.registrationId) === String(meetingStudentId)) || students[0] || null,
        [students, meetingStudentId],
    );

    const semesterOptions = useMemo(
        () => semesters.map((s) => ({ value: s.id, label: formatSemesterLabel(s) })),
        [semesters],
    );

    const lecturerMilestones = useMemo(() => {
        const stageCounts = countRegistrationsByStage(students);
        const activeStep = resolveSemesterActiveStep(activeSemester, stageCounts);

        const stageIcons = {
            REGISTRATION: <FormOutlined />,
            OUTLINE: <FileTextOutlined />,
            BM02_DECISION: <AuditOutlined />,
            PROGRESS: <ScheduleOutlined />,
            PRE_DEFENSE: <SafetyCertificateOutlined />,
            DEFENSE_ARCHIVE: <TrophyOutlined />,
        };

        const getStageOnClick = (stageKey) => {
            switch (stageKey) {
                case 'REGISTRATION':
                    return () => navigate('/lecturer/approvals');
                case 'OUTLINE':
                    return () => navigate('/lecturer/outline-evaluations');
                case 'BM02_DECISION':
                    return () => {
                        const el = document.getElementById('supervised-students-section');
                        if (el) el.scrollIntoView({ behavior: 'smooth' });
                    };
                case 'PROGRESS':
                    return () => navigate('/lecturer/progress?tab=meeting-logs');
                case 'PRE_DEFENSE':
                    return () => navigate('/lecturer/progress?tab=bm04');
                case 'DEFENSE_ARCHIVE':
                    return () => navigate('/lecturer/grading');
                default:
                    return undefined;
            }
        };

        return UNIFIED_ROADMAP_STAGES.map((stage) => {
            const count = stageCounts[stage.key] || 0;
            const state =
                stage.step < activeStep
                    ? 'completed'
                    : stage.step === activeStep
                      ? 'active'
                      : 'pending';
            return {
                key: stage.key,
                stepNumber: stage.step,
                title: stage.title,
                subText: `${count} Sinh viên`,
                count,
                dateText: getStageDateText(stage.key, activeSemester) || stage.duration,
                state,
                icon: stageIcons[stage.key] || <FileTextOutlined />,
                onClick: getStageOnClick(stage.key),
                styleVars: stage.styleVars,
            };
        });
    }, [students, activeSemester, navigate]);

    const progressPercent = useMemo(
        () => computeRoadmapProgressPercent(lecturerMilestones),
        [lecturerMilestones]
    );

    const handleOpenMeetingForStudent = (student) => {
        if (student?.registrationId) {
            setMeetingStudentId(String(student.registrationId));
        }
        setMeetingModalOpen(true);
    };

    const handleOpenGuidance = (student) => {
        if (!student?.registrationId) return;
        const currentSemesterId = selectedSemesterId ?? activeSemester?.id ?? null;
        const returnSearch = currentSemesterId ? `?semesterId=${currentSemesterId}` : '';
        navigate(`/lecturer/students/${student.registrationId}`, {
            state: {
                from: `/lecturer/dashboard${returnSearch}`,
                semesterId: currentSemesterId,
            },
        });
    };

    const handleCreateMeetingLog = async () => {
        if (!meetingStudentId) {
            message.warning('Vui lòng chọn sinh viên');
            return;
        }
        if (!meetingContent.trim()) {
            message.warning('Vui lòng nhập tóm tắt nội dung buổi gặp');
            return;
        }

        try {
            setMeetingSubmitting(true);
            await meetingMutation.mutateAsync({
                action: 'createMeetingLog',
                args: [
                    Number(meetingStudentId),
                    {
                        meetingDate: new Date(meetingDate),
                        meetingMode: meetingLocation.includes('Meet') ? 'ONLINE' : 'IN_PERSON',
                        meetingNote: meetingContent.trim(),
                        nextMilestone: meetingNextTask.trim() || undefined,
                    },
                ],
            });

            await queryClient.invalidateQueries({ queryKey: dashboardKeys.lecturerOverviewRoot(scope) });
            message.success('Đã lưu nhật ký buổi gặp hướng dẫn thành công!');
            setMeetingModalOpen(false);
            setMeetingContent('');
            setMeetingNextTask('');
        } catch (error) {
            message.error(error?.message || 'Không thể lưu nhật ký buổi gặp lúc này.');
        } finally {
            setMeetingSubmitting(false);
        }
    };

    const handleSendBroadcast = async () => {
        if (!broadcastContent.trim()) {
            message.warning('Vui lòng nhập nội dung thông báo');
            return;
        }
        try {
            setBroadcastSubmitting(true);
            const res = await notificationService.sendLecturerBroadcast({
                subject: broadcastSubject.trim() || undefined,
                content: broadcastContent.trim(),
            });
            if (res.success) {
                message.success(res.message || `Đã gửi thông báo đến ${students.length} sinh viên đang hướng dẫn!`);
                setBroadcastModalOpen(false);
                setBroadcastSubject('');
                setBroadcastContent('');
            } else {
                message.error(res.message || 'Không thể gửi thông báo');
            }
        } catch (err) {
            message.error(err?.message || 'Đã xảy ra lỗi khi gửi thông báo');
        } finally {
            setBroadcastSubmitting(false);
        }
    };

    const effectiveSemesterId = selectedSemesterId ?? activeSemester?.id ?? undefined;
    const canViewOutlineReviews = useMemo(() => canViewFeature(user, 'outline-reviews'), [user]);

    const handleSemesterSelectChange = (val) => {
        setSelectedSemesterId(val);
        const nextParams = new URLSearchParams(searchParams);
        if (val) {
            nextParams.set('semesterId', String(val));
        } else {
            nextParams.delete('semesterId');
        }
        setSearchParams(nextParams, { replace: true });
    };

    if (isSecretary) {
        return (
            <SecretaryDashboardView
                user={user}
                scope={scope}
                semesters={semesters}
                selectedSemesterId={selectedSemesterId}
                onSemesterChange={handleSemesterSelectChange}
            />
        );
    }

    const directorWorkspaceSwitcher = isProgramDirectorDualMode ? (
        <div className="rounded-2xl border border-purple-200/80 bg-gradient-to-r from-purple-50/90 via-white to-teal-50/70 px-4 py-3 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
                <div className="text-xs font-bold uppercase tracking-wider text-purple-900">
                    Chế độ làm việc Giám đốc chương trình
                </div>
                <div className="text-xs text-slate-600 mt-0.5">
                    {isDirectorDashboardActive
                        ? 'Đang xem bảng điều hành chương trình, tải GVHD và cảnh báo rủi ro toàn ngành.'
                        : 'Đang xem không gian hướng dẫn cá nhân và danh sách sinh viên bạn trực tiếp hướng dẫn.'}
                </div>
            </div>
            <Segmented
                aria-label="Chuyển chế độ làm việc"
                value={workspaceMode}
                onChange={(val) => setWorkspaceMode(val)}
                options={[
                    {
                        value: DIRECTOR_WORKSPACE_MODES.DIRECTOR,
                        label: 'Điều hành chương trình',
                        icon: <ControlOutlined />,
                    },
                    {
                        value: DIRECTOR_WORKSPACE_MODES.MENTOR,
                        label: 'GVHD cá nhân',
                        icon: <TeamOutlined />,
                    },
                ]}
                className="shrink-0 self-start sm:self-center"
            />
        </div>
    ) : null;

    if (isDirectorDashboardActive) {
        return (
            <div className="space-y-5 min-w-0">
                {directorWorkspaceSwitcher}
                <ProgramDirectorDashboardView
                    user={user}
                    scope={scope}
                    semesters={semesters}
                    selectedSemesterId={selectedSemesterId}
                    onSemesterChange={handleSemesterSelectChange}
                />
            </div>
        );
    }

    if (overviewQuery.isPending && !overview) {
        return <ContentSkeleton variant="dashboard" />;
    }

    return (
        <section id="view-dashboard" className="lecturer-dashboard-scope space-y-5 min-w-0">
            {directorWorkspaceSwitcher}
            {/* 1. Tiêu đề và ngữ cảnh đợt */}
            <header className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 m-0">
                        Tổng quan giảng viên
                    </h1>
                    <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-slate-500">
                        {activeSemester?.name && (
                            <Tag color="teal" className="m-0 font-semibold">
                                Đợt: {activeSemester.name}
                            </Tag>
                        )}
                        {overview?.generatedAt && (
                            <span>
                                Cập nhật lúc {dayjs(overview.generatedAt).format('HH:mm DD/MM/YYYY')}
                            </span>
                        )}
                    </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
                    {semesterOptions.length > 0 && (
                        <Select
                            aria-label="Chọn đợt đồ án"
                            value={effectiveSemesterId}
                            onChange={(val) => {
                                setSelectedSemesterId(val);
                                const nextParams = new URLSearchParams(searchParams);
                                if (val) {
                                    nextParams.set('semesterId', String(val));
                                } else {
                                    nextParams.delete('semesterId');
                                }
                                setSearchParams(nextParams, { replace: true });
                            }}
                            options={semesterOptions}
                            className="w-full sm:w-[230px]"
                            placeholder="Chọn đợt đồ án"
                        />
                    )}
                    <Button
                        icon={<ReloadOutlined />}
                        onClick={() => overviewQuery.refetch()}
                        loading={overviewQuery.isFetching}
                        className="w-full sm:w-auto min-h-[40px] sm:min-h-0"
                    >
                        Làm mới
                    </Button>
                </div>
            </header>

            {titleAdjustmentsQuery.isError && (
                <Alert
                    type="warning"
                    showIcon
                    title={titleAdjustmentsQuery.error?.message || 'Không thể đồng bộ một số dữ liệu phụ.'}
                />
            )}

            {overviewQuery.isError ? (
                <Alert
                    type="error"
                    showIcon
                    title="Không thể tải dữ liệu tổng quan giảng viên"
                    description={overviewQuery.error?.message || 'Vui lòng thử lại sau.'}
                    action={
                        <Button
                            size="small"
                            type="primary"
                            icon={<ReloadOutlined />}
                            onClick={() => overviewQuery.refetch()}
                        >
                            Thử lại
                        </Button>
                    }
                />
            ) : (
                <>
                    {/* 2. KPI ngắn */}
                    <OverviewKpis summary={mentorSummary} watchCount={watchItems.length} />

                    {/* 2b. Lộ trình 6 Mốc Quy Trình Đồ Án Tốt Nghiệp */}
                    <AcademicRoadmapStepper
                        role="LECTURER"
                        title="Lộ trình 6 Mốc Quy Trình Đồ Án Tốt Nghiệp (Theo Chuẩn Viện Công nghệ Số)"
                        subtitle="Theo dõi tiến độ và phân bố sinh viên hướng dẫn qua từng giai đoạn của học kỳ"
                        badgeLabel={`${progressPercent}% Tiến độ TB`}
                        progressPercent={progressPercent}
                        milestones={lecturerMilestones}
                    />

                    {/* 3. Lưới hai vùng cân bằng: Hàng đợi trái, Sinh viên phải (Mobile: hàng đợi trước) */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                        <div className="min-w-0">
                            <AttentionQueue
                                items={attentionItems}
                                summary={mentorSummary}
                                syncKey={overview?.generatedAt}
                                onNavigate={(target) => {
                                    if (
                                        typeof target === 'string'
                                        && (target.includes('#supervised-students-section') || target.includes('#bm02-advisor-sign-section'))
                                    ) {
                                        const el = document.getElementById('supervised-students-section');
                                        if (el) {
                                            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                            return;
                                        }
                                    }
                                    navigate(target);
                                }}
                            />
                        </div>
                        <div id="supervised-students-section" className="min-w-0">
                            <SupervisedStudentList
                                students={students}
                                onOpenGuidance={handleOpenGuidance}
                                onOpenMeetingModal={handleOpenMeetingForStudent}
                            />
                        </div>
                    </div>

                    {/* 4. Tác vụ phụ sau nội dung chính */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200">
                        <div className="flex flex-wrap items-center gap-2">
                            {canViewOutlineReviews && (
                                <Button
                                    icon={<FileSearchOutlined />}
                                    onClick={() => navigate('/lecturer/outline-evaluations')}
                                    className="w-full sm:w-auto min-h-[40px] sm:min-h-0"
                                >
                                    Thẩm định đề cương
                                </Button>
                            )}
                        </div>
                        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
                            <Button
                                icon={<BellOutlined />}
                                onClick={() => setBroadcastModalOpen(true)}
                                disabled={students.filter((s) => s.status !== 'PENDING' && !['TERMINATED_BM01', 'TERMINATED_BM02', 'TERMINATED_BM04', 'TERMINATED_FAILED_PROGRESS', 'AUTO_TERMINATED', 'DEFENSE_FAILED'].includes(s.status)).length === 0}
                                className="w-full sm:w-auto min-h-[40px] sm:min-h-0"
                            >
                                Gửi thông báo nhóm
                            </Button>
                            <Button
                                type="primary"
                                icon={<PlusOutlined />}
                                onClick={() => setMeetingModalOpen(true)}
                                disabled={students.length === 0}
                                className="w-full sm:w-auto min-h-[40px] sm:min-h-0 bg-teal-600 hover:bg-teal-700"
                            >
                                Ghi nhật ký buổi gặp
                            </Button>
                        </div>
                    </div>
                </>
            )}

            {/* MODAL 1: GHI NHẬT KÝ BUỔI GẶP HƯỚNG DẪN */}
            {meetingModalOpen && (
                <div className="modal-overlay open" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <div className="modal-box w-full max-w-[620px] rounded-[14px] overflow-hidden">
                        <div
                            className="modal-head"
                            style={{
                                background: 'linear-gradient(135deg, #0F766E 0%, #0D9488 100%)',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                            }}
                        >
                            <div className="text-white font-bold text-sm sm:text-base min-w-0 pr-2">
                                Ghi nhận buổi gặp hướng dẫn (Phiếu theo dõi tiến độ)
                            </div>
                            <Button
                                type="text"
                                icon={<CloseOutlined style={{ color: '#FFFFFF' }} />}
                                onClick={() => setMeetingModalOpen(false)}
                                aria-label="Đóng"
                                className="min-w-[40px] min-h-[40px] shrink-0"
                            />
                        </div>

                        <div className="modal-body flex flex-col gap-3.5">
                            <div>
                                <label style={{ fontWeight: 700, fontSize: 13, color: '#1E293B', display: 'block', marginBottom: 6 }}>
                                    Sinh viên hướng dẫn:
                                </label>
                                <Select
                                    aria-label="Chọn sinh viên hướng dẫn"
                                    value={meetingStudentId || undefined}
                                    onChange={(val) => setMeetingStudentId(val)}
                                    style={{ width: '100%' }}
                                    placeholder="Chọn sinh viên"
                                    options={students.map((s) => ({
                                        value: String(s.registrationId),
                                        label: `${s.studentName} (${s.studentCode})`,
                                    }))}
                                />
                                {selectedStudent && (
                                    <div className="mt-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
                                        <span className="inline-flex items-center gap-1.5 min-w-0">
                                            <BookOutlined className="text-teal-600 shrink-0" />
                                            <span className="truncate">{selectedStudent.topicTitle || 'Chưa cập nhật đề tài'}</span>
                                        </span>
                                        <Tag color="purple" className="m-0 shrink-0 self-start sm:self-center">Phiếu theo dõi tiến độ</Tag>
                                    </div>
                                )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label style={{ fontWeight: 700, fontSize: 13, color: '#1E293B', display: 'block', marginBottom: 6 }}>
                                        Ngày gặp mặt:
                                    </label>
                                    <Input
                                        type="date"
                                        value={meetingDate}
                                        onChange={(e) => setMeetingDate(e.target.value)}
                                        prefix={<CalendarOutlined className="text-teal-600" />}
                                    />
                                </div>
                                <div>
                                    <label style={{ fontWeight: 700, fontSize: 13, color: '#1E293B', display: 'block', marginBottom: 6 }}>
                                        Hình thức làm việc:
                                    </label>
                                    <Select
                                        aria-label="Chọn hình thức làm việc"
                                        value={meetingLocation}
                                        onChange={setMeetingLocation}
                                        style={{ width: '100%' }}
                                        options={[
                                            { value: 'Tại Lab H2-502', label: 'Tại Lab H2-502 (Trực tiếp)' },
                                            { value: 'Online Google Meet', label: 'Online Google Meet (Trực tuyến)' },
                                            { value: 'Văn phòng Bộ môn', label: 'Văn phòng Bộ môn' },
                                            { value: 'Phòng chuyên đề', label: 'Phòng chuyên đề khoa' },
                                        ]}
                                    />
                                </div>
                            </div>

                            <div>
                                <label style={{ fontWeight: 700, fontSize: 13, color: '#1E293B', display: 'block', marginBottom: 6 }}>
                                    Tóm tắt nội dung sinh viên đã báo cáo:
                                </label>
                                <Input.TextArea
                                    rows={3}
                                    value={meetingContent}
                                    onChange={(e) => setMeetingContent(e.target.value)}
                                    placeholder="Nhập nội dung trao đổi trong buổi hướng dẫn..."
                                    maxLength={500}
                                />
                            </div>

                            <div>
                                <label style={{ fontWeight: 700, fontSize: 13, color: '#1E293B', display: 'block', marginBottom: 6 }}>
                                    Nhiệm vụ giao cho tuần tiếp theo:
                                </label>
                                <Input
                                    value={meetingNextTask}
                                    onChange={(e) => setMeetingNextTask(e.target.value)}
                                    placeholder="Ví dụ: Hoàn thiện phần kiểm thử..."
                                    prefix={<CheckOutlined className="text-teal-600" />}
                                />
                            </div>
                        </div>

                        <div className="modal-foot">
                            <Button onClick={() => setMeetingModalOpen(false)} className="min-h-[40px] sm:min-h-0">Hủy</Button>
                            <Button
                                type="primary"
                                icon={<CheckOutlined />}
                                loading={meetingSubmitting}
                                onClick={handleCreateMeetingLog}
                                className="bg-teal-600 hover:bg-teal-700 min-h-[40px] sm:min-h-0"
                            >
                                Lưu nhật ký buổi gặp
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL 2: GỬI THÔNG BÁO NHÓM */}
            {broadcastModalOpen && (
                <div className="modal-overlay open" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <div className="modal-box w-full max-w-[540px]">
                        <div className="modal-head">
                            <div className="modal-title text-sm sm:text-base min-w-0 pr-2">Gửi thông báo cho nhóm sinh viên hướng dẫn</div>
                            <Button
                                type="text"
                                icon={<CloseOutlined />}
                                onClick={() => setBroadcastModalOpen(false)}
                                aria-label="Đóng"
                                className="min-w-[40px] min-h-[40px] shrink-0"
                            />
                        </div>
                        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                            <div>
                                <label style={{ fontWeight: 600, fontSize: 13, display: 'block', marginBottom: 4 }}>Tiêu đề thông báo:</label>
                                <Input
                                    value={broadcastSubject}
                                    onChange={(e) => setBroadcastSubject(e.target.value)}
                                    placeholder="Ví dụ: Nhắc lịch đánh giá tiến độ..."
                                />
                            </div>
                            <div>
                                <label style={{ fontWeight: 600, fontSize: 13, display: 'block', marginBottom: 4 }}>Nội dung chi tiết:</label>
                                <Input.TextArea
                                    rows={4}
                                    value={broadcastContent}
                                    onChange={(e) => setBroadcastContent(e.target.value)}
                                    placeholder="Nhập nội dung nhắc nhở học vụ..."
                                />
                            </div>
                            <div className="text-xs text-slate-500">
                                Thông báo sẽ được chuyển đến {students.filter((s) => s.status !== 'PENDING' && !['TERMINATED_BM01', 'TERMINATED_BM02', 'TERMINATED_BM04', 'TERMINATED_FAILED_PROGRESS', 'AUTO_TERMINATED', 'DEFENSE_FAILED'].includes(s.status)).length} sinh viên đã được duyệt hướng dẫn trong danh sách.
                            </div>
                        </div>
                        <div className="modal-foot">
                            <Button onClick={() => setBroadcastModalOpen(false)} className="min-h-[40px] sm:min-h-0">Hủy</Button>
                            <Button
                                type="primary"
                                icon={<BellOutlined />}
                                loading={broadcastSubmitting}
                                onClick={handleSendBroadcast}
                                className="min-h-[40px] sm:min-h-0"
                            >
                                Gửi thông báo
                            </Button>
                        </div>
                    </div>
                </div>
            )}

        </section>
    );
}
