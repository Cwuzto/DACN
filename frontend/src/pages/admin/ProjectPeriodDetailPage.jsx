import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
    Alert,
    Badge,
    Breadcrumb,
    Button,
    Checkbox,
    Col,
    DatePicker,
    Dropdown,
    Empty,
    Form,
    Input,
    Modal,
    Popconfirm,
    Progress,
    Row,
    Segmented,
    Select,
    Space,
    Switch,
    Table,
    Tabs,
    Tag,
    Tooltip,
    message,
} from 'antd';
import {
    ArrowLeftOutlined,
    ArrowRightOutlined,
    AuditOutlined,
    BookOutlined,
    CalendarOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    CloseOutlined,
    CopyOutlined,
    DeleteOutlined,
    DownloadOutlined,
    EditOutlined,
    ExclamationCircleOutlined,
    EyeOutlined,
    FileAddOutlined,
    FileDoneOutlined,
    FilePdfOutlined,
    FileProtectOutlined,
    FileTextOutlined,
    MoreOutlined,
    PlusOutlined,
    ReloadOutlined,
    SafetyCertificateOutlined,
    ScheduleOutlined,
    SearchOutlined,
    SendOutlined,
    SolutionOutlined,
    TeamOutlined,
    TrophyOutlined,
    UnlockOutlined,
    UserOutlined,
    UsergroupAddOutlined,
    WarningOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useQueryClient } from '@tanstack/react-query';

import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { requireSuccess, useSemesterById, useSemesters } from '../../queries/semesterQueries';
import {
    topicDecisionKeys,
    useDeleteDraftTopicDecisionMutation,
    usePublishTopicDecisionMutation,
    useTopicDecisionsQuery,
} from '../../queries/topicDecisionQueries';
import api from '../../services/api';
import {
    usePeriodMutation,
    usePeriodRegistrations,
    usePeriodTopics,
    usePublicLecturers,
} from '../../queries/periodQueries';
import { useEnrollments } from '../../queries/enrollmentQueries';
import { useLecturerAssignments } from '../../queries/lecturerAssignmentQueries';
import {
    useBm02aMutation,
    useBm02aQueue,
    useDecisionAppendices,
} from '../../queries/bm02aQueries';
import { useDelegationMutation, useDelegations } from '../../queries/delegationQueries';
import { getAssetDownloadUrl } from '../../services/resumableUploadService';
import QueryPanel from '../../components/common/QueryPanel';
import AcademicRoadmapStepper from '../../components/common/AcademicRoadmapStepper';
import { getStatusTagConfig } from '../../components/common/statusMap';
import {
    UNIFIED_ROADMAP_STAGES,
    STAGE_STATUS_BUCKETS,
    countRegistrationsByStage,
    resolveSemesterActiveStep,
    getStageDateText,
    computeRoadmapProgressPercent,
} from '../../utils/academicRoadmap';
import {
    buildSemesterCode,
    extractSemesterMeta,
    formatSemesterLabel,
} from '../../utils/semesterDisplay';
import {
    GRANTABLE_CAPABILITIES,
    buildDetailedPeriodMilestones,
    computePeriodPipelineStats,
    getToggleWindowWarning,
    statusConfig,
} from '../../components/periods/periodUtils';
import PeriodFormModal from '../../components/periods/PeriodFormModal';
import TopicDecisionDetailModal from '../../components/decisions/TopicDecisionDetailModal';
import TopicDecisionEditorModal from '../../components/decisions/TopicDecisionEditorModal';
import ProjectEnrollmentPage from './ProjectEnrollmentPage';

const EMPTY_LIST = [];
const VALID_TABS = new Set(['overview', 'coordination', 'decisions', 'people', 'delegations']);
const MAX_MENTOR_LOAD = 10;

const ROADMAP_STAGE_ICONS = {
    'file-text': <FileTextOutlined />,
    solution: <SolutionOutlined />,
    audit: <AuditOutlined />,
    schedule: <ScheduleOutlined />,
    'file-protect': <FileProtectOutlined />,
    trophy: <TrophyOutlined />,
};

export default function ProjectPeriodDetailPage() {
    const queryClient = useQueryClient();
    const { semesterId } = useParams();
    const numericSemesterId = Number(semesterId);
    const isValidSemesterId = Number.isInteger(numericSemesterId) && numericSemesterId > 0;
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const { user } = useAuthStore();

    const userPermissions = useMemo(() => user?.permissions || [], [user?.permissions]);
    const canManageSemester = useMemo(
        () => userPermissions.includes('SEMESTER_MANAGE'),
        [userPermissions]
    );
    const canViewDelegations = useMemo(
        () =>
            userPermissions.includes('VIEW_ACADEMIC_DELEGATIONS') ||
            userPermissions.includes('PERMISSION_ASSIGN_ACADEMIC'),
        [userPermissions]
    );
    const canAssignAcademic = useMemo(
        () => userPermissions.includes('PERMISSION_ASSIGN_ACADEMIC'),
        [userPermissions]
    );
    const canIssueDecision = useMemo(
        () =>
            userPermissions.includes('TOPIC_ASSIGNMENT_DECISION_ISSUE') ||
            userPermissions.includes('PROJECT_ASSIGNMENT_PUBLISH'),
        [userPermissions]
    );
    const canViewEnrollments = useMemo(
        () =>
            [
                'ENROLLMENT_MANAGE',
                'VIEW_PROJECT_ENROLLMENTS',
                'PERMISSION_ASSIGN_ACADEMIC',
                'MENTOR_ASSIGN',
            ].some((perm) => userPermissions.includes(perm)),
        [userPermissions]
    );
    const canViewLecturerAssignments = useMemo(
        () =>
            [
                'VIEW_PROJECT_ENROLLMENTS',
                'PERMISSION_ASSIGN_ACADEMIC',
                'MENTOR_ASSIGN',
                'LECTURER_DIRECTORY_VIEW',
                'SEMESTER_MANAGE',
                'ENROLLMENT_MANAGE',
            ].some((perm) => userPermissions.includes(perm)),
        [userPermissions]
    );
    const canCoordinate = useMemo(
        () =>
            [
                'VIEW_PROJECT_ENROLLMENTS',
                'ENROLLMENT_MANAGE',
                'PROJECT_CATALOG_MANAGE',
                'PERMISSION_ASSIGN_ACADEMIC',
                'MENTOR_ASSIGN',
                'VIEW_PROJECT_CATALOGS',
                'PROJECT_ASSIGNMENT_PUBLISH',
            ].some((perm) => userPermissions.includes(perm)),
        [userPermissions]
    );

    const scope = queryKeys.scope(user);

    // Tab synced with ?tab=
    const [completeModalOpen, setCompleteModalOpen] = useState(false);
    const [checklistLoading, setChecklistLoading] = useState(false);
    const [checklistData, setChecklistData] = useState(null);
    const [forceCloseEnabled, setForceCloseEnabled] = useState(false);
    const [forceReason, setForceReason] = useState('');
    const [completingPeriod, setCompletingPeriod] = useState(false);

    const [activeTab, setActiveTab] = useState(() => {
        const param = searchParams.get('tab');
        if (param && VALID_TABS.has(param)) {
            if (param === 'delegations' && !canViewDelegations) return 'overview';
            if (param === 'coordination' && !canCoordinate) return 'overview';
            return param;
        }
        return 'overview';
    });

    useEffect(() => {
        const param = searchParams.get('tab');
        if (param && VALID_TABS.has(param)) {
            if (
                (param === 'delegations' && !canViewDelegations) ||
                (param === 'coordination' && !canCoordinate)
            ) {
                setActiveTab('overview');
            } else {
                setActiveTab(param);
            }
        } else if (!param) {
            setActiveTab('overview');
        }
    }, [searchParams, canViewDelegations, canCoordinate]);

    const handleTabChange = useCallback(
        (key) => {
            setActiveTab(key);
            if (key === 'overview') {
                setSearchParams({}, { replace: true });
            } else {
                setSearchParams({ tab: key }, { replace: true });
            }
        },
        [setSearchParams]
    );

    // Queries
    const semesterQuery = useSemesterById(scope, numericSemesterId, isValidSemesterId);
    const allSemestersQuery = useSemesters(scope);
    const registrationsQuery = usePeriodRegistrations(
        scope,
        { semesterId: numericSemesterId, asInstituteDirector: 'true' },
        isValidSemesterId
    );
    const topicsQuery = usePeriodTopics(scope, { semesterId: numericSemesterId }, isValidSemesterId);
    const enrollmentsQuery = useEnrollments(
        scope,
        { semesterId: numericSemesterId },
        isValidSemesterId && canViewEnrollments
    );
    const lecturerAssignmentsQuery = useLecturerAssignments(
        scope,
        { semesterId: numericSemesterId },
        isValidSemesterId && canViewLecturerAssignments
    );
    const delegationsQuery = useDelegations(scope, canViewDelegations);
    const lecturersQuery = usePublicLecturers(
        scope,
        { department: user?.department || undefined },
        canAssignAcademic
    );
    const canViewBm02a = useMemo(
        () =>
            [
                'BM02A_ADVISOR_SIGN',
                'BM02A_FINAL_APPROVE',
                'TITLE_ADJUSTMENT_APPENDIX_ISSUE',
            ].some((perm) => userPermissions.includes(perm)),
        [userPermissions]
    );
    const bm02aQueueQuery = useBm02aQueue(scope, isValidSemesterId && canViewBm02a);
    const topicDecisionsQuery = useTopicDecisionsQuery(
        { semesterId: numericSemesterId },
        { enabled: isValidSemesterId }
    );

    const semester = semesterQuery.data;
    const registrations = useMemo(() => {
        const list = registrationsQuery.data || EMPTY_LIST;
        return list.filter((r) => Number(r.semesterId) === numericSemesterId);
    }, [registrationsQuery.data, numericSemesterId]);

    const topics = useMemo(() => {
        const list = topicsQuery.data || EMPTY_LIST;
        return list.filter((t) => Number(t.semesterId) === numericSemesterId);
    }, [topicsQuery.data, numericSemesterId]);

    const enrollments = enrollmentsQuery.data || EMPTY_LIST;
    const lecturerAssignments = lecturerAssignmentsQuery.data || EMPTY_LIST;
    const allDelegations = delegationsQuery.data || EMPTY_LIST;
    const allSemesters = allSemestersQuery.data || EMPTY_LIST;

    // Decision list for this semester
    const topicDecisions = useMemo(
        () => (Array.isArray(topicDecisionsQuery.data) ? topicDecisionsQuery.data : EMPTY_LIST),
        [topicDecisionsQuery.data]
    );

    const decisionIdByNumber = useMemo(() => {
        const map = new Map();
        for (const dec of topicDecisions) {
            if (dec?.decisionNumber && dec?.id) {
                map.set(dec.decisionNumber, dec.id);
            }
        }
        return map;
    }, [topicDecisions]);

    const eligibleDecisionCandidates = useMemo(
        () =>
            registrations.filter(
                (reg) =>
                    reg.status === 'BM02_APPROVED' &&
                    !reg.decisionNumber &&
                    !reg.topicAssignmentDecisionItem
            ),
        [registrations]
    );

    const periodDecisionList = useMemo(
        () => registrations.filter((reg) => reg.decisionNumber || reg.status === 'DECISION_ISSUED'),
        [registrations]
    );

    const resolvedDecisionId = useMemo(
        () =>
            topicDecisions.find((d) => d.status === 'PUBLISHED')?.id ||
            topicDecisions[0]?.id ||
            semester?.assignmentDecisions?.[0]?.id ||
            semester?.topicAssignmentDecisions?.[0]?.id ||
            periodDecisionList[0]?.assignmentDecisions?.[0]?.id ||
            periodDecisionList[0]?.assignmentDecisionId ||
            periodDecisionList[0]?.decisionId ||
            null,
        [topicDecisions, semester, periodDecisionList]
    );

    const appendicesQuery = useDecisionAppendices(scope, resolvedDecisionId, Boolean(resolvedDecisionId));
    const appendicesList = appendicesQuery.data || EMPTY_LIST;

    // Mutations
    const periodMutation = usePeriodMutation(scope);
    const bm02aMutation = useBm02aMutation(scope, resolvedDecisionId);
    const delegationMutation = useDelegationMutation(scope);
    const publishDecisionMutation = usePublishTopicDecisionMutation();
    const deleteDecisionMutation = useDeleteDraftTopicDecisionMutation();

    // Derived metrics
    const periodMeta = useMemo(() => {
        if (!semester) return null;
        const meta = extractSemesterMeta(semester);
        return {
            ...meta,
            projectName: meta.projectName,
            id: semester.id,
            name: formatSemesterLabel(semester),
            code:
                semester.code ||
                buildSemesterCode({
                    projectCode: 'DATN',
                    term: meta.term,
                    academicYear: meta.academicYear,
                }),
            status: semester.status,
            registrationOpen: Boolean(semester.registrationOpen),
            decisionPublishedAt:
                semester.decisionPublishedAt || periodDecisionList[0]?.decisionPublishedAt || null,
            rawData: semester,
        };
    }, [semester, periodDecisionList]);

    const isCompleted = semester?.status === 'COMPLETED';
    const statusInfo = statusConfig[semester?.status] || statusConfig.UPCOMING;

    const activeEnrollments = useMemo(
        () => enrollments.filter((e) => e.status === 'ACTIVE'),
        [enrollments]
    );
    const activeRegistrations = useMemo(
        () =>
            registrations.filter(
                (r) =>
                    !['REJECTED', 'DROPPED', 'WITHDRAWN'].includes(r.status)
            ),
        [registrations]
    );
    const enrolledWithoutTopicCount = useMemo(() => {
        const regStudentIds = new Set(activeRegistrations.map((r) => r.studentId));
        return activeEnrollments.filter((e) => !regStudentIds.has(e.studentId)).length;
    }, [activeEnrollments, activeRegistrations]);

    const activeLecturerAssignments = useMemo(
        () => lecturerAssignments.filter((a) => a.status !== 'CLOSED' && a.status !== 'INACTIVE'),
        [lecturerAssignments]
    );

    const approvedTopicsCount = useMemo(
        () => topics.filter((t) => t.status === 'APPROVED').length,
        [topics]
    );
    const pendingTopicsCount = useMemo(
        () => topics.filter((t) => t.status === 'PENDING').length,
        [topics]
    );

    const eligibleBm02aRequests = useMemo(() => {
        const queue = bm02aQueueQuery.data || EMPTY_LIST;
        return queue.filter(
            (r) =>
                ['APPROVED_PENDING_APPENDIX', 'ASSIGNED_TO_APPENDIX'].includes(r.status) ||
                r.versions?.length > 0
        );
    }, [bm02aQueueQuery.data]);

    const pendingBm02aForSemesterCount = useMemo(() => {
        const queue = bm02aQueueQuery.data || EMPTY_LIST;
        const filtered = queue.filter((r) => {
            const semId = r.registration?.semesterId || r.semesterId;
            return !semId || Number(semId) === numericSemesterId;
        });
        return filtered.length;
    }, [bm02aQueueQuery.data, numericSemesterId]);

    const pipelineStats = useMemo(
        () => computePeriodPipelineStats(registrations),
        [registrations]
    );

    const detailedMilestones = useMemo(
        () => buildDetailedPeriodMilestones(semester),
        [semester]
    );

    const semesterDelegations = useMemo(
        () =>
            allDelegations.filter(
                (d) => !d.semesterId || Number(d.semesterId) === numericSemesterId
            ),
        [allDelegations, numericSemesterId]
    );

    const activeDelegationsCount = useMemo(
        () => semesterDelegations.filter((d) => d.status === 'ACTIVE').length,
        [semesterDelegations]
    );

    const departmentLecturers = useMemo(
        () => (lecturersQuery.data || EMPTY_LIST).filter((lec) => lec.id !== user?.id),
        [lecturersQuery.data, user?.id]
    );

    // Local UI state
    const [updatingToggle, setUpdatingToggle] = useState(false);
    const [periodFormState, setPeriodFormState] = useState({ open: false, mode: 'edit' });
    const [downloadingTemplate, setDownloadingTemplate] = useState(false);

    // People tab filters
    const [peopleView, setPeopleView] = useState('students');
    const [studentSearch, setStudentSearch] = useState('');
    const [studentStatusFilter, setStudentStatusFilter] = useState('ALL');
    const [stageFilter, setStageFilter] = useState(null);

    // Topic Decision Editor & Detail Modals
    const [decisionEditorState, setDecisionEditorState] = useState({
        open: false,
        draftDecision: null,
    });
    const [decisionDetailState, setDecisionDetailState] = useState({
        open: false,
        decisionId: null,
    });
    const [decisionBusyId, setDecisionBusyId] = useState(null);
    const [editingDraftLoadingId, setEditingDraftLoadingId] = useState(null);

    // Decision Amendment Modal
    const [amendmentModalOpen, setAmendmentModalOpen] = useState(false);
    const [selectedDecisionRecord, setSelectedDecisionRecord] = useState(null);
    const [amendmentSubmitting, setAmendmentSubmitting] = useState(false);
    const [amendmentForm] = Form.useForm();

    // Create Appendix Modal
    const [createAppendixModalOpen, setCreateAppendixModalOpen] = useState(false);
    const [appendixSubmitting, setAppendixSubmitting] = useState(false);
    const [selectedBm02aIds, setSelectedBm02aIds] = useState([]);
    const [appendixForm] = Form.useForm();

    // Create Delegation Modal
    const [delegationModalOpen, setDelegationModalOpen] = useState(false);
    const [delegationSubmitting, setDelegationSubmitting] = useState(false);
    const [delegationForm] = Form.useForm();

    // Handlers
    const handleRefreshAll = () => {
        if (!isValidSemesterId) return;
        Promise.all([
            semesterQuery.refetch(),
            registrationsQuery.refetch(),
            topicsQuery.refetch(),
            topicDecisionsQuery.refetch(),
            canViewEnrollments ? enrollmentsQuery.refetch() : Promise.resolve(),
            canViewLecturerAssignments ? lecturerAssignmentsQuery.refetch() : Promise.resolve(),
            bm02aQueueQuery.refetch(),
            resolvedDecisionId ? appendicesQuery.refetch() : Promise.resolve(),
            canViewDelegations ? delegationsQuery.refetch() : Promise.resolve(),
        ]);
    };

    const executeToggleRegistration = async (checked) => {
        try {
            setUpdatingToggle(true);
            const response = await periodMutation.mutateAsync({
                action: 'toggleRegistration',
                args: [numericSemesterId, checked],
            });
            if (response.success) {
                message.success(
                    checked
                        ? 'Đã mở cổng đăng ký đề tài cho đợt này.'
                        : 'Đã đóng cổng đăng ký đề tài cho đợt này.'
                );
                if (response.warning) {
                    message.warning(response.warning, 4);
                }
            }
        } catch (error) {
            message.error(error?.message || 'Không thể cập nhật trạng thái đăng ký.');
        } finally {
            setUpdatingToggle(false);
        }
    };

    const handleRegistrationToggle = (checked) => {
        if (!semester) return;
        const warning = getToggleWindowWarning(semester);
        if (warning) {
            Modal.confirm({
                title: 'Xác nhận thay đổi ngoài cửa sổ khuyến nghị',
                icon: <ExclamationCircleOutlined />,
                content: `${warning} Bạn có chắc chắn muốn ${checked ? 'mở' : 'đóng'} cổng đăng ký đề tài không?`,
                okText: checked ? 'Vẫn mở đăng ký' : 'Vẫn đóng đăng ký',
                cancelText: 'Hủy',
                centered: true,
                onOk: () => executeToggleRegistration(checked),
            });
            return;
        }
        executeToggleRegistration(checked);
    };

    const handleCompletePeriod = async () => {
        setCompleteModalOpen(true);
        setForceCloseEnabled(false);
        setForceReason('');
        setChecklistLoading(true);
        try {
            const res = await semesterService.getCompletionChecklist(numericSemesterId);
            if (res?.success) {
                setChecklistData(res.data || null);
            } else {
                setChecklistData(null);
                message.error(res?.message || 'Không thể tải bảng kiểm tra điều kiện đóng đợt.');
            }
        } catch (err) {
            setChecklistData(null);
            message.error(err?.message || 'Không thể tải bảng kiểm tra điều kiện đóng đợt.');
        } finally {
            setChecklistLoading(false);
        }
    };

    const handleConfirmCompletePeriod = async () => {
        const needsForce = Boolean(checklistData && !checklistData.canCompleteCleanly);
        if (needsForce && (!forceCloseEnabled || forceReason.trim().length < 5)) {
            message.warning('Vui lòng xác nhận đóng đợt ngoại lệ và nhập lý do tối thiểu 5 ký tự.');
            return;
        }
        try {
            setCompletingPeriod(true);
            const payload = needsForce ? { force: true, forceReason: forceReason.trim() } : {};
            const response = await periodMutation.mutateAsync({
                action: 'complete',
                args: [numericSemesterId, payload],
            });
            if (response.success) {
                message.success(response.message || 'Đã kết thúc đợt đồ án thành công');
                setCompleteModalOpen(false);
            }
        } catch (err) {
            message.error(err?.message || 'Không thể kết thúc đợt đồ án');
        } finally {
            setCompletingPeriod(false);
        }
    };

    const handleDeletePeriod = () => {
        Modal.confirm({
            title: 'Xác nhận xóa đợt đồ án',
            content:
                'Hành động này chỉ xóa được nếu đợt chưa có sinh viên đăng ký đề tài hoặc phân công hội đồng.',
            okText: 'Xóa đợt',
            okType: 'danger',
            cancelText: 'Hủy',
            centered: true,
            onOk: async () => {
                try {
                    const response = await periodMutation.mutateAsync({
                        action: 'delete',
                        args: [numericSemesterId],
                    });
                    if (response.success) {
                        message.success('Đã xóa đợt đồ án');
                        navigate('/admin/project-periods', { replace: true });
                    }
                } catch (error) {
                    message.error(error?.message || 'Có lỗi xảy ra khi xóa đợt đồ án');
                }
            },
        });
    };

    const handleDownloadOutlineTemplate = async () => {
        if (!semester) return;
        if (semester.outlineTemplateAssetId) {
            try {
                setDownloadingTemplate(true);
                const result = await getAssetDownloadUrl(semester.outlineTemplateAssetId);
                const url = result?.downloadUrl || result?.url || semester.outlineTemplateFileUrl;
                if (url) {
                    window.open(url, '_blank', 'noopener,noreferrer');
                } else {
                    message.warning('Không tìm thấy liên kết tải tệp mẫu.');
                }
            } catch (error) {
                message.error(error?.message || 'Không thể tải xuống mẫu đề cương.');
            } finally {
                setDownloadingTemplate(false);
            }
            return;
        }
        if (semester.outlineTemplateFileUrl) {
            window.open(semester.outlineTemplateFileUrl, '_blank', 'noopener,noreferrer');
        }
    };

    // Topic Decision handlers
    const decisionEditorSemester = useMemo(
        () =>
            periodMeta
                ? { id: periodMeta.id, name: periodMeta.name, code: periodMeta.code }
                : semester,
        [periodMeta, semester]
    );

    const handleOpenIssueDecision = () => {
        if (!periodMeta) return;
        setDecisionEditorState({ open: true, draftDecision: null });
    };

    const handleOpenEditDraftDecision = async (decisionOrSummary) => {
        if (!decisionOrSummary?.id) return;
        if (Array.isArray(decisionOrSummary.items)) {
            setDecisionDetailState({ open: false, decisionId: null });
            setDecisionEditorState({ open: true, draftDecision: decisionOrSummary });
            return;
        }
        try {
            setEditingDraftLoadingId(decisionOrSummary.id);
            const fullDecision = await queryClient.fetchQuery({
                queryKey: topicDecisionKeys.detail(decisionOrSummary.id),
                queryFn: async () =>
                    requireSuccess(await api.get(`/topic-decisions/${decisionOrSummary.id}`)).data,
            });
            setDecisionDetailState({ open: false, decisionId: null });
            setDecisionEditorState({ open: true, draftDecision: fullDecision });
        } catch (error) {
            message.error(error?.message || 'Không thể tải chi tiết bản nháp Quyết định.');
        } finally {
            setEditingDraftLoadingId(null);
        }
    };

    const handlePublishTopicDecision = async (decisionId) => {
        try {
            setDecisionBusyId(`publish-${decisionId}`);
            await publishDecisionMutation.mutateAsync({ decisionId });
            message.success('Đã ban hành Quyết định giao đề tài và gửi thông báo tới sinh viên, GVHD.');
            await Promise.all([topicDecisionsQuery.refetch(), registrationsQuery.refetch()]);
        } catch (error) {
            message.error(error?.message || 'Không thể ban hành Quyết định giao đề tài.');
        } finally {
            setDecisionBusyId(null);
        }
    };

    const handleDeleteDraftTopicDecision = async (decisionId) => {
        try {
            setDecisionBusyId(`delete-${decisionId}`);
            await deleteDecisionMutation.mutateAsync(decisionId);
            message.success('Đã xóa bản nháp Quyết định giao đề tài.');
            await Promise.all([topicDecisionsQuery.refetch(), registrationsQuery.refetch()]);
        } catch (error) {
            message.error(error?.message || 'Không thể xóa bản nháp Quyết định.');
        } finally {
            setDecisionBusyId(null);
        }
    };

    // Decision Amendment
    const handleOpenAmendmentModal = (record) => {
        setSelectedDecisionRecord(record);
        amendmentForm.resetFields();
        amendmentForm.setFieldsValue({
            amendmentNumber: `QĐ-ĐC-${record.decisionNumber || record.id}/${dayjs().year()}`,
            reason: '',
            adjustedTitle: record.adjustedTitle || record.topic?.title || '',
            note: '',
            effectiveAt: dayjs(),
        });
        setAmendmentModalOpen(true);
    };

    const handleSubmitDecisionAmendment = async (values) => {
        if (!selectedDecisionRecord) return;
        const targetDecisionId =
            selectedDecisionRecord.assignmentDecisions?.[0]?.id ||
            selectedDecisionRecord.assignmentDecisionId ||
            selectedDecisionRecord.decisionId ||
            selectedDecisionRecord.id;

        const changes = {};
        if (values.adjustedTitle?.trim()) {
            changes.topicTitle = values.adjustedTitle.trim();
            changes.adjustedTitle = values.adjustedTitle.trim();
        }
        if (values.note?.trim()) {
            changes.note = values.note.trim();
        }
        if (Object.keys(changes).length === 0) {
            changes.summary = 'Điều chỉnh thông tin quyết định giao đề tài';
        }

        try {
            setAmendmentSubmitting(true);
            const res = await periodMutation.mutateAsync({
                action: 'createDecisionAmendment',
                args: [
                    targetDecisionId,
                    {
                        amendmentNumber: values.amendmentNumber.trim(),
                        reason: values.reason.trim(),
                        changes,
                        effectiveAt: values.effectiveAt
                            ? values.effectiveAt.toISOString()
                            : new Date().toISOString(),
                    },
                ],
            });
            if (res.success || res.data) {
                message.success('Đã ban hành Quyết định Điều chỉnh thành công!');
                setAmendmentModalOpen(false);
            } else {
                message.error(res.message || 'Không thể tạo Quyết định Điều chỉnh');
            }
        } catch (error) {
            message.error(error?.message || 'Lỗi khi tạo Quyết định Điều chỉnh');
        } finally {
            setAmendmentSubmitting(false);
        }
    };

    // Appendix BM02-A
    const handleOpenCreateAppendix = () => {
        appendixForm.resetFields();
        appendixForm.setFieldsValue({
            signedDate: dayjs(),
            appendixNumber: `PL-${dayjs().year()}-${Date.now().toString().slice(-4)}/PL-VIEN`,
        });
        setSelectedBm02aIds([]);
        setCreateAppendixModalOpen(true);
    };

    const handleCreateAppendixSubmit = async (values) => {
        try {
            setAppendixSubmitting(true);
            const selectedReq = eligibleBm02aRequests.find((r) => selectedBm02aIds.includes(r.id));
            const decId = selectedReq?.decisionId || resolvedDecisionId;
            const res = await bm02aMutation.mutateAsync({
                action: 'createAppendix',
                args: [
                    {
                        decisionId: decId,
                        appendixNumber: values.appendixNumber.trim(),
                        signedDate: values.signedDate.toISOString(),
                        bm02aRequestIds: selectedBm02aIds,
                    },
                ],
            });
            if (res.success) {
                message.success('Tạo dự thảo phụ lục điều chỉnh tên đề tài thành công!');
                setCreateAppendixModalOpen(false);
            } else {
                message.error(res.message || 'Không thể tạo phụ lục.');
            }
        } catch (error) {
            message.error(error?.message || 'Lỗi khi tạo phụ lục');
        } finally {
            setAppendixSubmitting(false);
        }
    };

    const handleIssueAppendixAction = async (appendixId) => {
        try {
            const res = await bm02aMutation.mutateAsync({
                action: 'issueAppendix',
                args: [appendixId, { signedDate: new Date().toISOString() }],
            });
            if (res.success) {
                message.success(
                    'Ban hành phụ lục điều chỉnh tên đề tài thành công! Tên mới đã có hiệu lực chính thức.'
                );
            } else {
                message.error(res.message || 'Không thể ban hành phụ lục.');
            }
        } catch (error) {
            message.error(error?.message || 'Lỗi khi ban hành phụ lục');
        }
    };

    // Delegation
    const handleOpenCreateDelegation = () => {
        delegationForm.resetFields();
        delegationForm.setFieldsValue({
            semesterId: numericSemesterId,
            dateRange: [dayjs(), dayjs().add(30, 'day')],
        });
        setDelegationModalOpen(true);
    };

    const handleSubmitCreateDelegation = async (values) => {
        setDelegationSubmitting(true);
        try {
            const fromDate = values.dateRange[0]?.startOf
                ? values.dateRange[0].startOf('day')
                : values.dateRange[0];
            const toDate = values.dateRange[1]?.endOf
                ? values.dateRange[1].endOf('day')
                : values.dateRange[1];
            const payload = {
                delegateeId: values.delegateeId,
                capabilityCode: values.capabilityCode,
                semesterId: values.semesterId || undefined,
                effectiveFrom: fromDate.toISOString(),
                effectiveTo: toDate.toISOString(),
                reason: values.reason?.trim(),
            };
            const idempotencyKey =
                typeof crypto !== 'undefined' && crypto.randomUUID
                    ? crypto.randomUUID()
                    : `delegation-${Date.now()}`;
            const res = await delegationMutation.mutateAsync({
                action: 'createDelegation',
                args: [payload, idempotencyKey],
            });
            if (res?.success) {
                message.success('Ủy quyền chuyên môn thành công');
                setDelegationModalOpen(false);
                delegationForm.resetFields();
            } else {
                message.error(res?.message || 'Không thể tạo ủy quyền chuyên môn');
            }
        } catch (error) {
            message.error(error?.message || 'Lỗi khi tạo ủy quyền chuyên môn');
        } finally {
            setDelegationSubmitting(false);
        }
    };

    const handleRevokeDelegation = async (id) => {
        try {
            const res = await delegationMutation.mutateAsync({
                action: 'revokeDelegation',
                args: [id],
            });
            if (res?.success) {
                message.success('Thu hồi ủy quyền thành công');
            } else {
                message.error(res?.message || 'Không thể thu hồi ủy quyền');
            }
        } catch (error) {
            message.error(error?.message || 'Lỗi khi thu hồi ủy quyền');
        }
    };

    // Filtered students table
    const uniqueStatusOptions = useMemo(() => {
        const set = new Set(registrations.map((r) => r.status).filter(Boolean));
        return [
            { value: 'ALL', label: 'Tất cả trạng thái' },
            ...Array.from(set).map((st) => ({
                value: st,
                label: getStatusTagConfig(st).label,
            })),
        ];
    }, [registrations]);

    const filteredRegistrations = useMemo(() => {
        const q = studentSearch.trim().toLowerCase();
        return registrations.filter((reg) => {
            if (stageFilter) {
                const allowedStatuses = STAGE_STATUS_BUCKETS[stageFilter];
                if (allowedStatuses) {
                    const regStatus = String(reg.status || reg.workflowState || '').toUpperCase();
                    if (!allowedStatuses.includes(regStatus)) return false;
                }
            }
            if (studentStatusFilter !== 'ALL' && reg.status !== studentStatusFilter) {
                return false;
            }
            if (q) {
                const hay = [
                    reg.student?.fullName,
                    reg.student?.code,
                    reg.student?.email,
                    reg.adjustedTitle,
                    reg.topic?.title,
                    reg.topic?.mentor?.fullName,
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [registrations, stageFilter, studentStatusFilter, studentSearch]);

    const handleStageClick = useCallback((stageKey) => {
        const nextStage = stageFilter === stageKey ? null : stageKey;
        setStageFilter(nextStage);
        setPeopleView('students');
        if (nextStage) {
            handleTabChange('people');
        }
    }, [stageFilter, handleTabChange]);

    const stageCounts = useMemo(() => countRegistrationsByStage(registrations), [registrations]);
    const activeRoadmapStep = useMemo(
        () => resolveSemesterActiveStep(semester, stageCounts),
        [semester, stageCounts]
    );
    const roadmapMilestones = useMemo(
        () =>
            UNIFIED_ROADMAP_STAGES.map((stage) => {
                const count = stageCounts[stage.key] || 0;
                const state =
                    stage.step < activeRoadmapStep
                        ? 'completed'
                        : stage.step === activeRoadmapStep
                          ? 'active'
                          : 'pending';
                return {
                    key: stage.key,
                    stepNumber: stage.step,
                    title: stage.title,
                    count,
                    subText: `${count} Sinh viên`,
                    dateText: getStageDateText(stage.key, semester) || stage.duration,
                    state,
                    icon: ROADMAP_STAGE_ICONS[stage.iconName] || <FileTextOutlined />,
                    styleVars: stage.styleVars,
                    onClick: () => handleStageClick(stage.key),
                };
            }),
        [stageCounts, activeRoadmapStep, semester, handleStageClick]
    );
    const roadmapProgressPercent = useMemo(
        () => computeRoadmapProgressPercent(roadmapMilestones),
        [roadmapMilestones]
    );

    // Dropdown menu items for "Thao tác khác"
    const moreActionItems = useMemo(() => {
        const items = [];
        if (canManageSemester) {
            if (!isCompleted) {
                items.push({
                    key: 'edit',
                    label: 'Chỉnh sửa đợt',
                    icon: <EditOutlined />,
                    onClick: () => setPeriodFormState({ open: true, mode: 'edit' }),
                });
                items.push({
                    key: 'complete',
                    label: 'Kết thúc đợt đồ án',
                    icon: <CheckCircleOutlined />,
                    onClick: handleCompletePeriod,
                });
            }
            items.push({
                key: 'clone',
                label: 'Sao chép cấu hình',
                icon: <CopyOutlined />,
                onClick: () => setPeriodFormState({ open: true, mode: 'clone' }),
            });
            if (!isCompleted) {
                items.push({ type: 'divider' });
                items.push({
                    key: 'delete',
                    label: 'Xóa đợt',
                    icon: <DeleteOutlined />,
                    danger: true,
                    onClick: handleDeletePeriod,
                });
            }
        }
        return items;
    }, [canManageSemester, isCompleted]);

    if (!isValidSemesterId) {
        return (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-8 text-center space-y-4">
                <Empty description="Mã đợt đồ án không hợp lệ." />
                <Button
                    type="primary"
                    icon={<ArrowLeftOutlined />}
                    onClick={() => navigate('/admin/project-periods')}
                    className="!bg-[#0F766E] hover:!bg-[#115E59]"
                >
                    Quay lại danh sách đợt
                </Button>
            </div>
        );
    }

    const hasOutlineTemplate = Boolean(
        semester?.outlineTemplateAssetId || semester?.outlineTemplateFileUrl
    );

    const activeStageMeta = UNIFIED_ROADMAP_STAGES.find((s) => s.key === stageFilter) || null;
    const enrollmentProgressPct =
        activeEnrollments.length > 0
            ? Math.min(100, Math.round((activeRegistrations.length / activeEnrollments.length) * 100))
            : 0;
    const approvedTopicsPct =
        topics.length > 0 ? Math.min(100, Math.round((approvedTopicsCount / topics.length) * 100)) : 0;
    const decisionCoveragePct =
        activeRegistrations.length > 0
            ? Math.min(100, Math.round((periodDecisionList.length / activeRegistrations.length) * 100))
            : periodDecisionList.length > 0
            ? 100
            : 0;
    const completionPct =
        pipelineStats.total > 0
            ? Math.min(100, Math.round((pipelineStats.completedCount / pipelineStats.total) * 100))
            : 0;

    return (
        <QueryPanel query={semesterQuery}>
            <div className="space-y-5 pb-8">
                {/* A. Hero Header điều hướng & Thanh hành động */}
                <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#0F766E] via-[#0D9488] to-[#0E7490] text-white shadow-md p-5 sm:p-6 space-y-4">
                    {/* Subtle ambient radial highlights */}
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-16 -right-12 h-56 w-56 rounded-full bg-white/15 blur-3xl"
                    />
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -bottom-20 left-1/3 h-44 w-64 rounded-full bg-cyan-300/15 blur-3xl"
                    />

                    <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
                        <Breadcrumb
                            separator={<span className="text-teal-100/80">/</span>}
                            items={[
                                {
                                    title: (
                                        <button
                                            type="button"
                                            onClick={() => navigate('/admin/project-periods')}
                                            className="text-teal-50/90 hover:text-white transition-colors cursor-pointer bg-transparent border-0 p-0 text-xs font-medium"
                                        >
                                            Quản lý Đợt Đồ án
                                        </button>
                                    ),
                                },
                                {
                                    title: (
                                        <span className="font-semibold text-white text-xs">
                                            {periodMeta?.name || `Đợt #${numericSemesterId}`}
                                        </span>
                                    ),
                                },
                            ]}
                        />
                        <Button
                            size="small"
                            icon={<ArrowLeftOutlined />}
                            onClick={() => navigate('/admin/project-periods')}
                            className="!bg-white/15 hover:!bg-white/25 !text-white !border-white/30 backdrop-blur-xs font-medium"
                        >
                            Quay lại
                        </Button>
                    </div>

                    <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-3 border-t border-white/20">
                        <div className="space-y-2 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                                <span
                                    className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold border shadow-2xs ${statusInfo.tw}`}
                                >
                                    {statusInfo.label}
                                </span>
                                {periodMeta?.projectName && (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-white/20 text-white border border-white/30 backdrop-blur-xs">
                                        <BookOutlined className="text-xs" aria-hidden="true" />
                                        <span>{periodMeta.projectName}</span>
                                    </span>
                                )}
                                {periodMeta?.registrationOpen && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-50 bg-emerald-500/30 px-2.5 py-0.5 rounded-full border border-emerald-200/50">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-200" aria-hidden="true" />
                                        <span>Đang mở ĐK</span>
                                    </span>
                                )}
                                <span className="text-xs font-mono font-semibold text-teal-50 bg-slate-950/20 px-2.5 py-0.5 rounded-md border border-white/15">
                                    {periodMeta?.code}
                                </span>
                            </div>

                            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white m-0 truncate">
                                {periodMeta?.name}
                            </h1>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-teal-50/95">
                                <span className="inline-flex items-center gap-1.5 font-mono">
                                    <CalendarOutlined className="text-teal-100" />
                                    <span>
                                        {semester?.startDate
                                            ? dayjs(semester.startDate).format('DD/MM/YYYY')
                                            : '—'}{' '}
                                        –{' '}
                                        {semester?.endDate
                                            ? dayjs(semester.endDate).format('DD/MM/YYYY')
                                            : '—'}
                                    </span>
                                </span>
                                {periodMeta?.decisionPublishedAt && (
                                    <span className="inline-flex items-center gap-1.5 text-amber-100 font-medium">
                                        <ClockCircleOutlined />
                                        <span>
                                            Công bố QĐ:{' '}
                                            {dayjs(periodMeta.decisionPublishedAt).format('DD/MM/YYYY HH:mm')}
                                        </span>
                                    </span>
                                )}
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                            <div className="flex items-center gap-2 rounded-xl border border-white/25 bg-white/15 backdrop-blur-xs px-3 py-1.5">
                                <UnlockOutlined className="text-amber-200 text-sm" />
                                <span className="text-xs font-semibold text-white">Cổng đăng ký</span>
                                <Switch
                                    size="small"
                                    aria-label="Bật tắt cổng đăng ký đề tài"
                                    checked={Boolean(semester?.registrationOpen)}
                                    loading={updatingToggle}
                                    disabled={isCompleted || !canManageSemester}
                                    onChange={handleRegistrationToggle}
                                />
                            </div>

                            <Button
                                icon={<ReloadOutlined />}
                                onClick={handleRefreshAll}
                                className="!bg-white/15 hover:!bg-white/25 !text-white !border-white/30 backdrop-blur-xs font-medium"
                            >
                                Làm mới
                            </Button>

                            {!isCompleted && canIssueDecision && (
                                <Button
                                    type="primary"
                                    icon={<FileAddOutlined />}
                                    onClick={handleOpenIssueDecision}
                                    className="!bg-amber-400 hover:!bg-amber-300 !text-slate-950 !border-amber-300 font-bold shadow-sm cursor-pointer"
                                >
                                    Lập Quyết định giao đề tài
                                </Button>
                            )}

                            {moreActionItems.length > 0 && (
                                <Dropdown menu={{ items: moreActionItems }} trigger={['click']} placement="bottomRight">
                                    <Button
                                        icon={<MoreOutlined />}
                                        className="!bg-white/15 hover:!bg-white/25 !text-white !border-white/30 backdrop-blur-xs font-medium"
                                    >
                                        Thao tác khác
                                    </Button>
                                </Dropdown>
                            )}
                        </div>
                    </div>
                </div>

                {/* B. Hàng 4 thẻ KPI sức khỏe của đợt (Bento Grid 4 cột) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    {/* KPI 1: Nhân sự tham gia (Education Teal) */}
                    <div className="overflow-hidden bg-gradient-to-br from-teal-50/90 to-white rounded-2xl border border-teal-200 shadow-xs flex flex-col justify-between">
                        <div className="h-1.5 w-full bg-gradient-to-r from-[#0F766E] to-[#0D9488]" />
                        <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                            <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <div className="text-[11px] font-bold uppercase tracking-wider text-teal-800/85">
                                        Nhân sự tham gia
                                    </div>
                                    <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1.5 tabular-nums">
                                        {activeRegistrations.length}{' '}
                                        <span className="text-sm font-normal text-slate-500">
                                            / {activeEnrollments.length}
                                        </span>
                                    </div>
                                    <div className="text-xs text-slate-600 mt-1">
                                        SV đã ĐK / SV được gán ·{' '}
                                        <strong className="text-teal-900">{activeLecturerAssignments.length}</strong> GVHD
                                    </div>
                                    {enrolledWithoutTopicCount > 0 && (
                                        <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-100/80 border border-amber-300/80 px-2 py-0.5 rounded-full">
                                            <WarningOutlined />
                                            <span>{enrolledWithoutTopicCount} SV chưa có đề tài</span>
                                        </div>
                                    )}
                                </div>
                                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#0F766E] to-[#0D9488] text-white shadow-sm flex items-center justify-center text-lg shrink-0">
                                    <TeamOutlined aria-hidden="true" />
                                </div>
                            </div>
                            <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px] font-medium text-teal-800">
                                    <span>Tỷ lệ SV đã đăng ký</span>
                                    <span className="font-mono font-bold tabular-nums">{enrollmentProgressPct}%</span>
                                </div>
                                <div className="h-1.5 w-full rounded-full bg-teal-100 overflow-hidden">
                                    <div
                                        className="h-full rounded-full bg-[#0F766E] transition-all duration-300"
                                        style={{ width: `${enrollmentProgressPct}%` }}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* KPI 2: Đề tài học vụ (Sky Blue) */}
                    <div className="overflow-hidden bg-gradient-to-br from-sky-50/90 to-white rounded-2xl border border-sky-200 shadow-xs flex flex-col justify-between">
                        <div className="h-1.5 w-full bg-gradient-to-r from-[#0284C7] to-sky-400" />
                        <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                            <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <div className="text-[11px] font-bold uppercase tracking-wider text-sky-800/85">
                                        Đề tài học vụ
                                    </div>
                                    <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1.5 tabular-nums">
                                        {approvedTopicsCount}{' '}
                                        <span className="text-sm font-normal text-slate-500">/ {topics.length}</span>
                                    </div>
                                    <div className="text-xs text-slate-600 mt-1">Đề tài đã duyệt / tổng số</div>
                                    {pendingTopicsCount > 0 && (
                                        <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-sky-800 bg-sky-100/80 border border-sky-300/80 px-2 py-0.5 rounded-full">
                                            <ClockCircleOutlined />
                                            <span>{pendingTopicsCount} đề tài chờ duyệt</span>
                                        </div>
                                    )}
                                </div>
                                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#0284C7] to-sky-500 text-white shadow-sm flex items-center justify-center text-lg shrink-0">
                                    <BookOutlined aria-hidden="true" />
                                </div>
                            </div>
                            <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px] font-medium text-sky-800">
                                    <span>Tỷ lệ đề tài đã duyệt</span>
                                    <span className="font-mono font-bold tabular-nums">{approvedTopicsPct}%</span>
                                </div>
                                <div className="h-1.5 w-full rounded-full bg-sky-100 overflow-hidden">
                                    <div
                                        className="h-full rounded-full bg-[#0284C7] transition-all duration-300"
                                        style={{ width: `${approvedTopicsPct}%` }}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* KPI 3: Văn bản & Điều chỉnh (Academic Violet) */}
                    <div className="overflow-hidden bg-gradient-to-br from-violet-50/90 to-white rounded-2xl border border-violet-200 shadow-xs flex flex-col justify-between">
                        <div className="h-1.5 w-full bg-gradient-to-r from-[#7C3AED] to-violet-400" />
                        <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                            <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <div className="text-[11px] font-bold uppercase tracking-wider text-violet-800/85">
                                        Văn bản &amp; Điều chỉnh
                                    </div>
                                    <div className="text-lg font-extrabold text-slate-900 mt-2 leading-tight">
                                        {periodDecisionList.length > 0 ? (
                                            <span className="text-violet-800">
                                                Đã ban hành ({periodDecisionList.length})
                                            </span>
                                        ) : (
                                            <span className="text-amber-700">Chưa ban hành QĐ</span>
                                        )}
                                    </div>
                                    <div className="text-xs text-slate-600 mt-1.5 tabular-nums">
                                        Phiếu đề nghị điều chỉnh tên đề tài ĐATN chờ xử lý:{' '}
                                        <strong className="text-violet-900">{pendingBm02aForSemesterCount}</strong>
                                    </div>
                                </div>
                                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#7C3AED] to-violet-500 text-white shadow-sm flex items-center justify-center text-lg shrink-0">
                                    <FileDoneOutlined aria-hidden="true" />
                                </div>
                            </div>
                            <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px] font-medium text-violet-800">
                                    <span>Độ phủ Quyết định</span>
                                    <span className="font-mono font-bold tabular-nums">{decisionCoveragePct}%</span>
                                </div>
                                <div className="h-1.5 w-full rounded-full bg-violet-100 overflow-hidden">
                                    <div
                                        className="h-full rounded-full bg-[#7C3AED] transition-all duration-300"
                                        style={{ width: `${decisionCoveragePct}%` }}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* KPI 4: Tiến độ hoàn tất (Grade Green) */}
                    <div className="overflow-hidden bg-gradient-to-br from-emerald-50/90 to-white rounded-2xl border border-emerald-200 shadow-xs flex flex-col justify-between">
                        <div className="h-1.5 w-full bg-gradient-to-r from-[#059669] to-emerald-400" />
                        <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                            <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-800/85">
                                        Tiến độ hoàn tất
                                    </div>
                                    <div className="text-2xl font-extrabold font-mono text-[#059669] mt-1.5 tabular-nums">
                                        {pipelineStats.completedCount}{' '}
                                        <span className="text-sm font-normal text-slate-500">
                                            / {pipelineStats.total}
                                        </span>
                                    </div>
                                    <div className="text-xs text-slate-600 mt-1 tabular-nums">
                                        Phiếu theo dõi tiến độ đạt: <strong className="text-emerald-900">{pipelineStats.defenseEligibleCount}</strong> · Đã chấm:{' '}
                                        <strong className="text-emerald-900">{pipelineStats.scoredCount}</strong>
                                    </div>
                                </div>
                                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#059669] to-emerald-500 text-white shadow-sm flex items-center justify-center text-lg shrink-0">
                                    <TrophyOutlined aria-hidden="true" />
                                </div>
                            </div>
                            <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px] font-medium text-emerald-800">
                                    <span>Tỷ lệ hoàn tất đợt</span>
                                    <span className="font-mono font-bold tabular-nums">{completionPct}%</span>
                                </div>
                                <div className="h-1.5 w-full rounded-full bg-emerald-100 overflow-hidden">
                                    <div
                                        className="h-full rounded-full bg-[#059669] transition-all duration-300"
                                        style={{ width: `${completionPct}%` }}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* C. Thanh Lộ trình 6 chặng thống nhất */}
                <div className="space-y-2">
                    {activeStageMeta && (
                        <div className="flex justify-end">
                            <Button
                                size="small"
                                icon={<CloseOutlined />}
                                onClick={() => setStageFilter(null)}
                            >
                                Bỏ lọc chặng: {activeStageMeta.title}
                            </Button>
                        </div>
                    )}
                    <AcademicRoadmapStepper
                        role="ADMIN"
                        title="Lộ trình 6 chặng của Đợt đồ án"
                        subtitle="Nhấp vào một chặng để lọc nhanh danh sách sinh viên tương ứng ở tab Đề tài & Tiến độ SV."
                        badgeLabel={
                            activeRoadmapStep > 6
                                ? 'Đã hoàn tất 6/6'
                                : `Đang ở chặng ${Math.min(activeRoadmapStep, 6)}/6`
                        }
                        progressPercent={roadmapProgressPercent}
                        milestones={roadmapMilestones}
                    />
                </div>

                {/* D. 4 Tab chi tiết */}
                <Tabs
                    activeKey={activeTab}
                    onChange={handleTabChange}
                    type="card"
                    items={[
                        {
                            key: 'overview',
                            label: (
                                <span className="flex items-center gap-2 font-medium px-1">
                                    <CalendarOutlined />
                                    <span>Tổng quan &amp; Mốc thời gian</span>
                                </span>
                            ),
                            children: (
                                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-1">
                                    {/* Bảng 9 mốc thời gian */}
                                    <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
                                        <div className="flex items-center justify-between gap-2 px-5 py-3.5 bg-gradient-to-r from-teal-50/80 via-white to-white border-b border-slate-100">
                                            <div className="flex items-center gap-2.5">
                                                <div className="w-8 h-8 rounded-lg bg-teal-100 text-[#0F766E] flex items-center justify-center text-sm shrink-0">
                                                    <CalendarOutlined aria-hidden="true" />
                                                </div>
                                                <div>
                                                    <h3 className="text-sm font-bold text-slate-900 m-0">
                                                        Lịch trình 9 mốc học vụ của đợt
                                                    </h3>
                                                    <p className="text-xs text-slate-500 m-0 mt-0.5">
                                                        Trạng thái tự động đối chiếu theo ngày hiện tại ({dayjs().format('DD/MM/YYYY')}).
                                                    </p>
                                                </div>
                                            </div>
                                            {canManageSemester && !isCompleted && (
                                                <Button
                                                    size="small"
                                                    icon={<EditOutlined />}
                                                    onClick={() => setPeriodFormState({ open: true, mode: 'edit' })}
                                                >
                                                    Điều chỉnh mốc
                                                </Button>
                                            )}
                                        </div>

                                        <div className="p-4">
                                        <Table
                                            dataSource={detailedMilestones}
                                            rowKey="key"
                                            size="small"
                                            scroll={{ x: 'max-content' }}
                                            pagination={false}
                                            columns={[
                                                {
                                                    title: 'Mốc học vụ',
                                                    key: 'label',
                                                    render: (_, row) => (
                                                        <div>
                                                            <div className="font-semibold text-slate-800 text-xs">
                                                                {row.label}
                                                            </div>
                                                            <div className="text-[11px] text-slate-500">
                                                                {row.description}
                                                            </div>
                                                        </div>
                                                    ),
                                                },
                                                {
                                                    title: 'Ngày áp dụng',
                                                    dataIndex: 'dateDisplay',
                                                    key: 'dateDisplay',
                                                    width: 130,
                                                    render: (text, row) => (
                                                        <span
                                                            className={`font-mono text-xs tabular-nums ${
                                                                row.rawDate
                                                                    ? 'font-bold text-slate-900'
                                                                    : 'text-slate-400 italic'
                                                            }`}
                                                        >
                                                            {text}
                                                        </span>
                                                    ),
                                                },
                                                {
                                                    title: 'Trạng thái',
                                                    key: 'state',
                                                    width: 120,
                                                    align: 'center',
                                                    render: (_, row) => (
                                                        <Tag color={row.state.color} className="!mr-0">
                                                            {row.state.label}
                                                        </Tag>
                                                    ),
                                                },
                                            ]}
                                        />
                                        </div>
                                    </div>

                                    {/* Cột phải: Cấu hình học vụ + Checklist & Lối tắt */}
                                    <div className="space-y-4">
                                        {/* Cấu hình học vụ */}
                                        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
                                            <div className="flex items-center justify-between gap-2 px-5 py-3.5 bg-gradient-to-r from-sky-50/80 via-white to-white border-b border-slate-100">
                                                <div className="flex items-center gap-2.5">
                                                    <div className="w-8 h-8 rounded-lg bg-sky-100 text-[#0284C7] flex items-center justify-center text-sm shrink-0">
                                                        <FilePdfOutlined aria-hidden="true" />
                                                    </div>
                                                    <h3 className="text-sm font-bold text-slate-900 m-0">
                                                        Cấu hình học vụ
                                                    </h3>
                                                </div>
                                                {canManageSemester && !isCompleted && (
                                                    <Button
                                                        size="small"
                                                        icon={<EditOutlined />}
                                                        onClick={() =>
                                                            setPeriodFormState({ open: true, mode: 'edit' })
                                                        }
                                                    >
                                                        Cập nhật
                                                    </Button>
                                                )}
                                            </div>

                                            <div className="p-5 space-y-2.5 text-xs">
                                                <div className="flex items-center justify-between py-2 border-b border-slate-100">
                                                    <span className="text-slate-600">Quy mô mục tiêu hội đồng</span>
                                                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                                                        {semester?.defenseCouncilTargetSize ?? 22} SV / hội đồng
                                                    </span>
                                                </div>
                                                <div className="flex items-center justify-between py-2 border-b border-slate-100">
                                                    <span className="text-slate-600">Định dạng nộp Đề cương đề tài ĐATN</span>
                                                    <Tag color="teal" className="!mr-0 font-mono font-semibold">
                                                        .pdf (Bắt buộc)
                                                    </Tag>
                                                </div>
                                                <div className="pt-1 space-y-2">
                                                    <div className="text-slate-600 font-medium flex items-center gap-1.5">
                                                        <FilePdfOutlined className="text-[#0F766E]" />
                                                        <span>Mẫu Đề cương đề tài ĐATN</span>
                                                    </div>
                                                    {hasOutlineTemplate ? (
                                                        <div className="flex items-center justify-between gap-2 rounded-xl bg-teal-50/70 border border-teal-200/80 px-3 py-2">
                                                            <span className="text-teal-900 font-medium truncate">
                                                                {semester?.outlineTemplateAsset?.originalName ||
                                                                    'Mẫu Đề cương đề tài ĐATN đã cấu hình'}
                                                            </span>
                                                            <Button
                                                                size="small"
                                                                type="link"
                                                                icon={<DownloadOutlined />}
                                                                loading={downloadingTemplate}
                                                                onClick={handleDownloadOutlineTemplate}
                                                            >
                                                                Tải về
                                                            </Button>
                                                        </div>
                                                    ) : (
                                                        <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 px-3 py-2 text-slate-500">
                                                            Chưa tải lên tệp mẫu Đề cương đề tài ĐATN.
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        {/* Checklist & Lối tắt điều hướng nhanh */}
                                        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
                                            <div className="flex items-center gap-2.5 px-5 py-3.5 bg-gradient-to-r from-emerald-50/80 via-white to-white border-b border-slate-100">
                                                <div className="w-8 h-8 rounded-lg bg-emerald-100 text-[#059669] flex items-center justify-center text-sm shrink-0">
                                                    <CheckCircleOutlined aria-hidden="true" />
                                                </div>
                                                <h3 className="text-sm font-bold text-slate-900 m-0">
                                                    Sẵn sàng vận hành &amp; Lối tắt
                                                </h3>
                                            </div>

                                            <div className="p-5 space-y-3.5">
                                            <div className="space-y-2 text-xs">
                                                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                                                    <span className="text-slate-700">Gán sinh viên vào đợt</span>
                                                    <Tag
                                                        color={activeEnrollments.length > 0 ? 'green' : 'orange'}
                                                        className="!mr-0"
                                                    >
                                                        {activeEnrollments.length > 0
                                                            ? `${activeEnrollments.length} SV`
                                                            : 'Chưa gán'}
                                                    </Tag>
                                                </div>
                                                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                                                    <span className="text-slate-700">Phân công GVHD</span>
                                                    <Tag
                                                        color={activeLecturerAssignments.length > 0 ? 'green' : 'orange'}
                                                        className="!mr-0"
                                                    >
                                                        {activeLecturerAssignments.length > 0
                                                            ? `${activeLecturerAssignments.length} GVHD`
                                                            : 'Chưa phân công'}
                                                    </Tag>
                                                </div>
                                                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                                                    <span className="text-slate-700">Ban hành QĐ giao đề tài</span>
                                                    <Tag
                                                        color={periodDecisionList.length > 0 ? 'green' : 'default'}
                                                        className="!mr-0"
                                                    >
                                                        {periodDecisionList.length > 0
                                                            ? `${periodDecisionList.length} đề tài`
                                                            : 'Chưa ban hành'}
                                                    </Tag>
                                                </div>
                                            </div>

                                            <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
                                                {canCoordinate && (
                                                    <Button
                                                        block
                                                        icon={<UsergroupAddOutlined />}
                                                        onClick={() => handleTabChange('coordination')}
                                                    >
                                                        Điều phối SV và GVHD
                                                    </Button>
                                                )}
                                                <Button
                                                    block
                                                    icon={<FileTextOutlined />}
                                                    onClick={() =>
                                                        navigate(`/admin/oversight?semesterId=${numericSemesterId}`)
                                                    }
                                                >
                                                    Giám sát đề tài
                                                </Button>
                                                <Button
                                                    block
                                                    icon={<TrophyOutlined />}
                                                    onClick={() =>
                                                        navigate(`/admin/grading?semesterId=${numericSemesterId}`)
                                                    }
                                                >
                                                    Hội đồng và Sổ điểm
                                                </Button>
                                            </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            ),
                        },
                        ...(canCoordinate
                            ? [
                                  {
                                      key: 'coordination',
                                      label: (
                                          <span className="flex items-center gap-2 font-medium px-1">
                                              <UsergroupAddOutlined />
                                              <span>Điều phối SV &amp; GVHD</span>
                                          </span>
                                      ),
                                      children: (
                                          <div className="pt-1">
                                              <ProjectEnrollmentPage embeddedSemesterId={semesterId} />
                                          </div>
                                      ),
                                  },
                              ]
                            : []),
                        {
                            key: 'decisions',
                            label: (
                                <span className="flex items-center gap-2 font-medium px-1">
                                    <FileDoneOutlined />
                                    <span>Quyết định &amp; Phụ lục</span>
                                    {pendingBm02aForSemesterCount > 0 && (
                                        <Badge count={pendingBm02aForSemesterCount} overflowCount={99} />
                                    )}
                                </span>
                            ),
                            children: (
                                <div className="space-y-4 pt-1">
                                    {/* Khu vực 1: Quản lý Quyết định giao đề tài */}
                                    <div className="bg-white rounded-2xl border border-[#E4E5E7] shadow-xs overflow-hidden">
                                        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-[#F8FAFC] border-b border-[#E4E5E7]">
                                            <div className="flex items-center gap-2.5">
                                                <div className="w-8 h-8 rounded-lg bg-[#2563EB]/10 text-[#2563EB] flex items-center justify-center text-sm shrink-0">
                                                    <FileDoneOutlined aria-hidden="true" />
                                                </div>
                                                <div>
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <h3 className="text-base font-bold text-[#1E293B] m-0">
                                                            Các đợt Quyết định giao đề tài của học kỳ
                                                        </h3>
                                                        <Tag color="blue" className="m-0 font-mono font-semibold">
                                                            {topicDecisions.length} đợt QĐ
                                                        </Tag>
                                                        {eligibleDecisionCandidates.length > 0 && (
                                                            <Tag color="gold" className="m-0 font-mono font-semibold">
                                                                {eligibleDecisionCandidates.length} SV chờ lập QĐ
                                                            </Tag>
                                                        )}
                                                    </div>
                                                    <p className="text-xs text-[#334155] m-0 mt-0.5">
                                                        Quản lý từng đợt Quyết định giao đề tài (bản nháp &amp; đã ban hành), xem bản in A4 chuẩn hành chính và xuất danh sách Excel.
                                                    </p>
                                                </div>
                                            </div>
                                            {!isCompleted && canIssueDecision && (
                                                <Button
                                                    type="primary"
                                                    icon={<FileAddOutlined />}
                                                    onClick={handleOpenIssueDecision}
                                                    style={{ backgroundColor: '#2563EB', borderColor: '#2563EB' }}
                                                    className="font-semibold cursor-pointer"
                                                >
                                                    Lập Quyết định giao đề tài
                                                </Button>
                                            )}
                                        </div>

                                        <div className="p-5 space-y-5">
                                            {/* Bảng 1: Các đợt Quyết định giao đề tài */}
                                            <Table
                                                dataSource={topicDecisions}
                                                rowKey="id"
                                                size="middle"
                                                scroll={{ x: 'max-content' }}
                                                loading={topicDecisionsQuery.isPending || topicDecisionsQuery.isFetching}
                                                pagination={{
                                                    pageSize: 8,
                                                    hideOnSinglePage: true,
                                                    showTotal: (total) => `Tổng cộng: ${total} đợt Quyết định`,
                                                }}
                                                locale={{
                                                    emptyText: (
                                                        <Empty
                                                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                            description="Chưa có đợt Quyết định giao đề tài nào trong học kỳ này."
                                                        />
                                                    ),
                                                }}
                                                columns={[
                                                    {
                                                        title: 'Số Quyết định',
                                                        dataIndex: 'decisionNumber',
                                                        key: 'decisionNumber',
                                                        width: 220,
                                                        render: (decisionNumber, record) => (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setDecisionDetailState({
                                                                        open: true,
                                                                        decisionId: record.id,
                                                                    })
                                                                }
                                                                className="font-mono font-semibold text-sm text-[#1E293B] hover:text-[#2563EB] bg-transparent border-0 p-0 text-left cursor-pointer transition-colors"
                                                            >
                                                                {decisionNumber || `QĐ #${record.id}`}
                                                            </button>
                                                        ),
                                                    },
                                                    {
                                                        title: 'Trạng thái',
                                                        dataIndex: 'status',
                                                        key: 'status',
                                                        width: 140,
                                                        render: (status) => {
                                                            const isPublished = status === 'PUBLISHED';
                                                            return (
                                                                <Tag
                                                                    color={isPublished ? 'success' : 'warning'}
                                                                    className="m-0 font-semibold"
                                                                >
                                                                    {isPublished ? 'Đã ban hành' : 'Bản nháp'}
                                                                </Tag>
                                                            );
                                                        },
                                                    },
                                                    {
                                                        title: 'Số SV',
                                                        dataIndex: 'itemCount',
                                                        key: 'itemCount',
                                                        width: 100,
                                                        align: 'center',
                                                        render: (count) => (
                                                            <span className="font-mono font-semibold text-[#1E293B] tabular-nums">
                                                                {Number(count ?? 0)} SV
                                                            </span>
                                                        ),
                                                    },
                                                    {
                                                        title: 'Ngày ký',
                                                        dataIndex: 'decisionDate',
                                                        key: 'decisionDate',
                                                        width: 125,
                                                        render: (val) => (
                                                            <span className="font-mono text-xs text-[#334155]">
                                                                {val ? dayjs(val).format('DD/MM/YYYY') : '—'}
                                                            </span>
                                                        ),
                                                    },
                                                    {
                                                        title: 'Ngày công bố',
                                                        dataIndex: 'decisionPublishedAt',
                                                        key: 'decisionPublishedAt',
                                                        width: 155,
                                                        render: (val) => (
                                                            <span className="font-mono text-xs text-[#334155]">
                                                                {val
                                                                    ? dayjs(val).format('DD/MM/YYYY HH:mm')
                                                                    : 'Chưa công bố'}
                                                            </span>
                                                        ),
                                                    },
                                                    {
                                                        title: 'Thao tác',
                                                        key: 'actions',
                                                        width: 310,
                                                        align: 'right',
                                                        render: (_, record) => {
                                                            const isDraft = record.status === 'DRAFT';
                                                            const canManageRow = canIssueDecision && !isCompleted;
                                                            return (
                                                                <Space size="small" wrap className="justify-end">
                                                                    <Button
                                                                        size="small"
                                                                        icon={<EyeOutlined />}
                                                                        onClick={() =>
                                                                            setDecisionDetailState({
                                                                                open: true,
                                                                                decisionId: record.id,
                                                                            })
                                                                        }
                                                                        className="cursor-pointer font-medium text-[#1E293B] border-[#CBD5E1]"
                                                                    >
                                                                        Xem QĐ
                                                                    </Button>
                                                                    {canManageRow && isDraft && (
                                                                        <>
                                                                            <Button
                                                                                size="small"
                                                                                icon={<EditOutlined />}
                                                                                loading={editingDraftLoadingId === record.id}
                                                                                onClick={() =>
                                                                                    handleOpenEditDraftDecision(record)
                                                                                }
                                                                                className="cursor-pointer text-[#334155]"
                                                                            >
                                                                                Chỉnh sửa
                                                                            </Button>
                                                                            <Popconfirm
                                                                                title="Ban hành Quyết định giao đề tài?"
                                                                                description="Quyết định sẽ chính thức có hiệu lực và gửi thông báo tới tất cả sinh viên, GVHD."
                                                                                okText="Ban hành"
                                                                                cancelText="Hủy"
                                                                                okButtonProps={{
                                                                                    style: {
                                                                                        backgroundColor: '#2563EB',
                                                                                        borderColor: '#2563EB',
                                                                                    },
                                                                                }}
                                                                                onConfirm={() =>
                                                                                    handlePublishTopicDecision(record.id)
                                                                                }
                                                                            >
                                                                                <Button
                                                                                    type="primary"
                                                                                    size="small"
                                                                                    icon={<SendOutlined />}
                                                                                    loading={
                                                                                        decisionBusyId ===
                                                                                        `publish-${record.id}`
                                                                                    }
                                                                                    style={{
                                                                                        backgroundColor: '#2563EB',
                                                                                        borderColor: '#2563EB',
                                                                                    }}
                                                                                    className="cursor-pointer font-medium"
                                                                                >
                                                                                    Ban hành
                                                                                </Button>
                                                                            </Popconfirm>
                                                                            <Popconfirm
                                                                                title="Xóa bản nháp Quyết định?"
                                                                                description="Bản nháp sẽ bị xóa vĩnh viễn và các sinh viên sẽ trở lại danh sách chờ lập QĐ."
                                                                                okText="Xóa"
                                                                                cancelText="Hủy"
                                                                                okButtonProps={{ danger: true }}
                                                                                onConfirm={() =>
                                                                                    handleDeleteDraftTopicDecision(
                                                                                        record.id
                                                                                    )
                                                                                }
                                                                            >
                                                                                <Button
                                                                                    danger
                                                                                    size="small"
                                                                                    icon={<DeleteOutlined />}
                                                                                    loading={
                                                                                        decisionBusyId ===
                                                                                        `delete-${record.id}`
                                                                                    }
                                                                                    className="cursor-pointer"
                                                                                >
                                                                                    Xóa
                                                                                </Button>
                                                                            </Popconfirm>
                                                                        </>
                                                                    )}
                                                                </Space>
                                                            );
                                                        },
                                                    },
                                                ]}
                                            />

                                            {/* Bảng 2: Danh sách sinh viên đã được giao đề tài */}
                                            <div className="pt-4 border-t border-[#E4E5E7] space-y-3">
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <div>
                                                        <h4 className="text-sm font-bold text-[#1E293B] m-0">
                                                            Danh sách sinh viên đã được giao đề tài ({periodDecisionList.length})
                                                        </h4>
                                                        <p className="text-xs text-slate-500 m-0 mt-0.5">
                                                            Bấm vào Số Quyết định của từng sinh viên để mở trực tiếp bản in A4 của đúng đợt Quyết định đó.
                                                        </p>
                                                    </div>
                                                    {periodDecisionList.length > 0 && (
                                                        <Tag color="green" className="!mr-0">
                                                            Cửa sổ 7 ngày nộp Phiếu đề nghị điều chỉnh tên đề tài ĐATN
                                                        </Tag>
                                                    )}
                                                </div>

                                                <QueryPanel query={registrationsQuery}>
                                                    <Table
                                                        dataSource={periodDecisionList}
                                                        rowKey="id"
                                                        size="small"
                                                        scroll={{ x: 'max-content' }}
                                                        pagination={{
                                                            pageSize: 10,
                                                            showTotal: (total) => `Tổng cộng: ${total} đề tài`,
                                                        }}
                                                        locale={{ emptyText: 'Chưa có đề tài nào được ban hành Quyết định.' }}
                                                        columns={[
                                                            {
                                                                title: 'STT',
                                                                key: 'stt',
                                                                width: 55,
                                                                align: 'center',
                                                                render: (_, __, index) => index + 1,
                                                            },
                                                            {
                                                                title: 'Sinh viên',
                                                                key: 'student',
                                                                width: 210,
                                                                render: (_, record) => (
                                                                    <div>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() =>
                                                                                navigate(`/admin/students/${record.id}`)
                                                                            }
                                                                            className="font-bold text-slate-900 hover:text-[#0F766E] text-left bg-transparent border-0 p-0 cursor-pointer"
                                                                        >
                                                                            {record.student?.fullName || 'N/A'}
                                                                        </button>
                                                                        <div className="text-[11px] text-slate-600 font-mono font-medium">
                                                                            MSSV: {record.student?.code || 'N/A'}
                                                                        </div>
                                                                    </div>
                                                                ),
                                                            },
                                                            {
                                                                title: 'Tên đề tài',
                                                                key: 'topic',
                                                                render: (_, record) => (
                                                                    <div>
                                                                        <div className="font-semibold text-slate-800 leading-snug">
                                                                            {record.adjustedTitle ||
                                                                                record.topic?.title ||
                                                                                'Chưa có tên'}
                                                                        </div>
                                                                        {record.adjustedTitle &&
                                                                            record.adjustedTitle !== record.topic?.title && (
                                                                                <div className="text-[11px] text-emerald-600 mt-0.5">
                                                                                    (Đã điều chỉnh từ:{' '}
                                                                                    <em>{record.topic?.title}</em>)
                                                                                </div>
                                                                            )}
                                                                    </div>
                                                                ),
                                                            },
                                                            {
                                                                title: 'GVHD',
                                                                key: 'mentor',
                                                                width: 160,
                                                                render: (_, record) => (
                                                                    <span className="text-xs text-slate-700 font-medium">
                                                                        {record.topic?.mentor?.fullName || 'Chưa phân công'}
                                                                    </span>
                                                                ),
                                                            },
                                                            {
                                                                title: 'Số QĐ & Ngày',
                                                                key: 'decisionInfo',
                                                                width: 175,
                                                                render: (_, record) => {
                                                                    const targetDecisionId =
                                                                        record.topicAssignmentDecisionItem?.decisionId ||
                                                                        record.assignmentDecisions?.[0]?.id ||
                                                                        record.assignmentDecisionId ||
                                                                        record.decisionId ||
                                                                        decisionIdByNumber.get(record.decisionNumber) ||
                                                                        null;
                                                                    return (
                                                                        <div>
                                                                            {targetDecisionId && record.decisionNumber ? (
                                                                                <Tooltip title="Mở chi tiết & bản in A4 Quyết định">
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() =>
                                                                                            setDecisionDetailState({
                                                                                                open: true,
                                                                                                decisionId: targetDecisionId,
                                                                                            })
                                                                                        }
                                                                                        className="font-mono text-xs font-bold text-[#2563EB] hover:underline bg-transparent border-0 p-0 text-left cursor-pointer"
                                                                                    >
                                                                                        {record.decisionNumber}
                                                                                    </button>
                                                                                </Tooltip>
                                                                            ) : (
                                                                                <div className="font-mono text-xs font-bold text-[#1E293B]">
                                                                                    {record.decisionNumber || '—'}
                                                                                </div>
                                                                            )}
                                                                            <div className="text-[11px] text-slate-500 font-medium">
                                                                                {record.decisionDate
                                                                                    ? dayjs(record.decisionDate).format('DD/MM/YYYY')
                                                                                    : '—'}
                                                                            </div>
                                                                        </div>
                                                                    );
                                                                },
                                                            },
                                                            {
                                                                title: 'Trạng thái',
                                                                dataIndex: 'status',
                                                                key: 'status',
                                                                width: 155,
                                                                align: 'center',
                                                                render: (status, record) => {
                                                                    const item = getStatusTagConfig(status || record?.status);
                                                                    return <Tag color={item.color}>{item.label}</Tag>;
                                                                },
                                                            },
                                                            {
                                                                title: 'Hành động',
                                                                key: 'actions',
                                                                width: 155,
                                                                align: 'center',
                                                                render: (_, record) => (
                                                                    <Space direction="vertical" size={2} align="center">
                                                                        {canIssueDecision && !isCompleted && (
                                                                            <Button
                                                                                type="primary"
                                                                                size="small"
                                                                                ghost
                                                                                icon={<EditOutlined />}
                                                                                className="!text-purple-700 !border-purple-300 hover:!border-purple-500 text-xs font-medium cursor-pointer"
                                                                                onClick={() => handleOpenAmendmentModal(record)}
                                                                            >
                                                                                Lập QĐ Điều chỉnh
                                                                            </Button>
                                                                        )}
                                                                        {record.assignmentDecisions?.[0]?.amendments?.length >
                                                                            0 && (
                                                                            <Tag color="geekblue" className="!mr-0 text-[10px]">
                                                                                Đã có{' '}
                                                                                {record.assignmentDecisions[0].amendments.length}{' '}
                                                                                lần ĐC
                                                                            </Tag>
                                                                        )}
                                                                    </Space>
                                                                ),
                                                            },
                                                        ]}
                                                    />
                                                </QueryPanel>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Khu vực 2: Phụ lục Phiếu đề nghị điều chỉnh tên đề tài ĐATN */}
                                    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
                                        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-gradient-to-r from-teal-50/80 via-white to-white border-b border-slate-100">
                                            <div className="flex items-center gap-2.5">
                                                <div className="w-8 h-8 rounded-lg bg-teal-100 text-[#0F766E] flex items-center justify-center text-sm shrink-0">
                                                    <FileTextOutlined aria-hidden="true" />
                                                </div>
                                                <div>
                                                    <h3 className="text-base font-bold text-slate-900 m-0">
                                                        Phụ lục Phiếu đề nghị điều chỉnh tên đề tài ĐATN
                                                    </h3>
                                                    <p className="text-xs text-slate-500 m-0 mt-0.5">
                                                        Tổng hợp các Phiếu đề nghị điều chỉnh tên đề tài ĐATN đã được duyệt thành phụ lục điều chỉnh chính thức.
                                                    </p>
                                                </div>
                                            </div>
                                            <Button
                                                type="primary"
                                                icon={<PlusOutlined />}
                                                onClick={handleOpenCreateAppendix}
                                                className="!bg-[#0F766E] hover:!bg-[#115E59] font-medium"
                                            >
                                                Lập dự thảo phụ lục
                                            </Button>
                                        </div>

                                        <div className="p-5 space-y-4">
                                        <QueryPanel query={appendicesQuery}>
                                            {appendicesList.length === 0 ? (
                                                <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-500">
                                                    Chưa có phụ lục điều chỉnh tên đề tài nào cho đợt này.
                                                </div>
                                            ) : (
                                                <div className="space-y-3">
                                                    {appendicesList.map((app) => (
                                                        <div
                                                            key={app.id}
                                                            className="p-4 bg-white border border-slate-200 rounded-xl shadow-2xs space-y-2"
                                                        >
                                                            <div className="flex flex-wrap justify-between items-center gap-2">
                                                                <div className="flex items-center gap-2">
                                                                    <strong className="text-slate-900 font-mono">
                                                                        {app.appendixNumber}
                                                                    </strong>
                                                                    <Tag color={app.status === 'ISSUED' ? 'green' : 'gold'}>
                                                                        {app.status === 'ISSUED'
                                                                            ? 'Đã ban hành'
                                                                            : 'Bản dự thảo'}
                                                                    </Tag>
                                                                </div>
                                                                <div className="flex items-center gap-2.5">
                                                                    <span className="text-xs text-slate-500 font-mono">
                                                                        Ngày ký: {dayjs(app.signedDate).format('DD/MM/YYYY')}
                                                                    </span>
                                                                    {app.status === 'DRAFT' && (
                                                                        <Button
                                                                            type="primary"
                                                                            size="small"
                                                                            icon={<FileDoneOutlined />}
                                                                            className="!bg-emerald-600 hover:!bg-emerald-700"
                                                                            onClick={() => handleIssueAppendixAction(app.id)}
                                                                        >
                                                                            Ban hành phụ lục
                                                                        </Button>
                                                                    )}
                                                                </div>
                                                            </div>

                                                            {app.items && app.items.length > 0 && (
                                                                <div className="mt-2 text-xs border-t border-slate-100 pt-2 space-y-1">
                                                                    {app.items.map((item) => (
                                                                        <div
                                                                            key={item.id}
                                                                            className="flex justify-between bg-slate-50 p-2 rounded-lg"
                                                                        >
                                                                            <span>
                                                                                <strong className="text-slate-700">
                                                                                    {item.oldTitle}
                                                                                </strong>
                                                                                <span className="text-slate-400 mx-2">
                                                                                    thành
                                                                                </span>
                                                                                <strong className="text-teal-700">
                                                                                    {item.newTitle}
                                                                                </strong>
                                                                            </span>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </QueryPanel>
                                        </div>
                                    </div>
                                </div>
                            ),
                        },
                        {
                            key: 'people',
                            label: (
                                <span className="flex items-center gap-2 font-medium px-1">
                                    <TeamOutlined />
                                    <span>Đề tài &amp; Tiến độ SV</span>
                                </span>
                            ),
                            children: (
                                <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
                                    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-gradient-to-r from-sky-50/80 via-white to-white border-b border-slate-100">
                                        <div className="flex items-center gap-2.5 flex-wrap">
                                            <div className="w-8 h-8 rounded-lg bg-sky-100 text-[#0284C7] flex items-center justify-center text-sm shrink-0">
                                                <TeamOutlined aria-hidden="true" />
                                            </div>
                                            <Segmented
                                                value={peopleView}
                                                onChange={setPeopleView}
                                                options={[
                                                    {
                                                        value: 'students',
                                                        label: `Sinh viên & Đề tài (${registrations.length})`,
                                                        icon: <UserOutlined />,
                                                    },
                                                    {
                                                        value: 'lecturers',
                                                        label: `Tải hướng dẫn GVHD (${lecturerAssignments.length})`,
                                                        icon: <TeamOutlined />,
                                                    },
                                                ]}
                                            />
                                        </div>

                                        {canCoordinate && (
                                            <Button
                                                type="primary"
                                                icon={<ArrowRightOutlined />}
                                                onClick={() => handleTabChange('coordination')}
                                                className="!bg-[#0F766E] hover:!bg-[#115E59]"
                                            >
                                                Điều phối SV và GVHD
                                            </Button>
                                        )}
                                    </div>

                                    <div className="p-5 space-y-4">

                                    {peopleView === 'students' ? (
                                        <div className="space-y-3">
                                            <div className="flex flex-wrap items-center gap-2.5">
                                                <Input
                                                    allowClear
                                                    prefix={<SearchOutlined className="text-slate-400" />}
                                                    placeholder="Tìm theo tên SV, MSSV, tên đề tài hoặc GVHD..."
                                                    value={studentSearch}
                                                    onChange={(e) => setStudentSearch(e.target.value)}
                                                    className="w-full sm:w-[320px] max-w-full"
                                                />
                                                <Select
                                                    value={studentStatusFilter}
                                                    onChange={setStudentStatusFilter}
                                                    options={uniqueStatusOptions}
                                                    className="w-full sm:w-[220px] max-w-full"
                                                />
                                                {activeStageMeta && (
                                                    <Tag
                                                        closable
                                                        color="teal"
                                                        onClose={() => setStageFilter(null)}
                                                        className="py-1 px-2.5 text-xs"
                                                    >
                                                        Chặng: {activeStageMeta.title}
                                                    </Tag>
                                                )}
                                                <span className="ml-auto text-xs font-mono text-slate-500 tabular-nums">
                                                    Hiển thị {filteredRegistrations.length} / {registrations.length} hồ sơ
                                                </span>
                                            </div>

                                            <QueryPanel query={registrationsQuery}>
                                                <Table
                                                    dataSource={filteredRegistrations}
                                                    rowKey="id"
                                                    size="small"
                                                    scroll={{ x: 'max-content' }}
                                                    pagination={{
                                                        pageSize: 10,
                                                        showSizeChanger: false,
                                                        showTotal: (total) => `Tổng cộng: ${total} sinh viên`,
                                                    }}
                                                    locale={{
                                                        emptyText: 'Không có sinh viên nào khớp với bộ lọc hiện tại.',
                                                    }}
                                                    columns={[
                                                        {
                                                            title: 'Sinh viên',
                                                            key: 'student',
                                                            width: 210,
                                                            render: (_, record) => (
                                                                <div>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            navigate(`/admin/students/${record.id}`)
                                                                        }
                                                                        className="font-bold text-slate-900 hover:text-[#0F766E] text-left bg-transparent border-0 p-0 cursor-pointer"
                                                                    >
                                                                        {record.student?.fullName || 'N/A'}
                                                                    </button>
                                                                    <div className="text-[11px] text-slate-500 font-mono">
                                                                        {record.student?.code || '—'}
                                                                    </div>
                                                                </div>
                                                            ),
                                                        },
                                                        {
                                                            title: 'Đề tài',
                                                            key: 'topic',
                                                            render: (_, record) => (
                                                                <div className="text-xs">
                                                                    <div className="font-semibold text-slate-800 leading-snug">
                                                                        {record.adjustedTitle ||
                                                                            record.topic?.title ||
                                                                            'Chưa có tên đề tài'}
                                                                    </div>
                                                                    {record.decisionNumber && (
                                                                        <div className="text-[11px] text-purple-700 font-mono mt-0.5">
                                                                            QĐ: {record.decisionNumber}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            ),
                                                        },
                                                        {
                                                            title: 'GVHD',
                                                            key: 'mentor',
                                                            width: 170,
                                                            render: (_, record) => (
                                                                <span className="text-xs text-slate-700 font-medium">
                                                                    {record.topic?.mentor?.fullName || 'Chưa phân công'}
                                                                </span>
                                                            ),
                                                        },
                                                        {
                                                            title: 'Trạng thái quy trình',
                                                            dataIndex: 'status',
                                                            key: 'status',
                                                            width: 185,
                                                            render: (status) => {
                                                                const cfg = getStatusTagConfig(status);
                                                                return <Tag color={cfg.color}>{cfg.label}</Tag>;
                                                            },
                                                        },
                                                        {
                                                            title: 'Điểm / Kết quả',
                                                            key: 'score',
                                                            width: 120,
                                                            align: 'center',
                                                            render: (_, record) => {
                                                                const score = record.defenseResult?.finalScore;
                                                                if (score != null) {
                                                                    return (
                                                                        <span className="font-mono font-bold text-[#0F766E] tabular-nums">
                                                                            {Number(score).toFixed(2)}
                                                                        </span>
                                                                    );
                                                                }
                                                                return <span className="text-xs text-slate-400">—</span>;
                                                            },
                                                        },
                                                    ]}
                                                />
                                            </QueryPanel>
                                        </div>
                                    ) : (
                                        <QueryPanel query={lecturerAssignmentsQuery}>
                                            <Table
                                                dataSource={lecturerAssignments}
                                                rowKey="id"
                                                size="small"
                                                scroll={{ x: 'max-content' }}
                                                pagination={{
                                                    pageSize: 10,
                                                    showSizeChanger: false,
                                                    showTotal: (total) => `Tổng cộng: ${total} giảng viên`,
                                                }}
                                                locale={{
                                                    emptyText: 'Chưa có giảng viên nào được phân công vào đợt này.',
                                                }}
                                                columns={[
                                                    {
                                                        title: 'Giảng viên hướng dẫn',
                                                        key: 'lecturer',
                                                        width: 240,
                                                        render: (_, record) => (
                                                            <div>
                                                                <div className="font-bold text-slate-900">
                                                                    {record.lecturer?.fullName || '—'}
                                                                </div>
                                                                <div className="text-[11px] text-slate-500 font-mono">
                                                                    {record.lecturer?.code || record.lecturer?.email || ''}
                                                                </div>
                                                            </div>
                                                        ),
                                                    },
                                                    {
                                                        title: 'Bộ môn / Khoa',
                                                        key: 'department',
                                                        width: 180,
                                                        render: (_, record) => (
                                                            <span className="text-xs text-slate-700">
                                                                {record.lecturer?.department || '—'}
                                                            </span>
                                                        ),
                                                    },
                                                    {
                                                        title: 'Tải hướng dẫn (Tối đa 10 SV)',
                                                        key: 'load',
                                                        render: (_, record) => {
                                                            const load = Number(record.currentRoundLoad ?? 0);
                                                            const peak = Number(record.peakConcurrentLoad ?? load);
                                                            const percent = Math.min(
                                                                100,
                                                                Math.round((load / MAX_MENTOR_LOAD) * 100)
                                                            );
                                                            const isAtLimit = load >= MAX_MENTOR_LOAD || peak >= MAX_MENTOR_LOAD;
                                                            return (
                                                                <div className="space-y-1 max-w-xs">
                                                                    <div className="flex items-center justify-between text-xs">
                                                                        <span className="font-mono font-bold text-slate-800 tabular-nums">
                                                                            {load} / {MAX_MENTOR_LOAD} SV
                                                                        </span>
                                                                        {isAtLimit && (
                                                                            <Tag color="red" className="!mr-0 text-[10px]">
                                                                                Đạt giới hạn
                                                                            </Tag>
                                                                        )}
                                                                    </div>
                                                                    <Progress
                                                                        percent={percent}
                                                                        size="small"
                                                                        showInfo={false}
                                                                        strokeColor={
                                                                            isAtLimit ? '#DC2626' : '#0F766E'
                                                                        }
                                                                    />
                                                                </div>
                                                            );
                                                        },
                                                    },
                                                    {
                                                        title: 'Chỉ tiêu dự kiến',
                                                        dataIndex: 'plannedQuota',
                                                        key: 'plannedQuota',
                                                        width: 130,
                                                        align: 'center',
                                                        render: (quota) => (
                                                            <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
                                                                {quota != null ? `${quota} SV` : '—'}
                                                            </span>
                                                        ),
                                                    },
                                                    {
                                                        title: 'Trạng thái',
                                                        dataIndex: 'status',
                                                        key: 'status',
                                                        width: 120,
                                                        align: 'center',
                                                        render: (status) => (
                                                            <Tag color={status === 'ACTIVE' ? 'green' : 'default'}>
                                                                {status === 'ACTIVE' ? 'Đang tham gia' : status}
                                                            </Tag>
                                                        ),
                                                    },
                                                ]}
                                            />
                                        </QueryPanel>
                                    )}
                                    </div>
                                </div>
                            ),
                        },
                        ...(canViewDelegations
                            ? [
                                  {
                                      key: 'delegations',
                                      label: (
                                          <span className="flex items-center gap-2 font-medium px-1">
                                              <SafetyCertificateOutlined />
                                              <span>Ủy quyền chuyên môn</span>
                                              {activeDelegationsCount > 0 && (
                                                  <Badge count={activeDelegationsCount} overflowCount={99} />
                                              )}
                                          </span>
                                      ),
                                      children: (
                                          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
                                              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-gradient-to-r from-amber-50/80 via-white to-white border-b border-slate-100">
                                                  <div className="flex items-center gap-2.5">
                                                      <div className="w-8 h-8 rounded-lg bg-amber-100 text-[#D97706] flex items-center justify-center text-sm shrink-0">
                                                          <SafetyCertificateOutlined aria-hidden="true" />
                                                      </div>
                                                      <div>
                                                          <h3 className="text-base font-bold text-slate-900 m-0">
                                                              Ủy quyền chuyên môn áp dụng cho đợt này
                                                          </h3>
                                                          <p className="text-xs text-slate-500 m-0 mt-0.5">
                                                              Bao gồm các ủy quyền gắn riêng đợt này và các ủy quyền phạm vi toàn viện.
                                                          </p>
                                                      </div>
                                                  </div>
                                                  <Space wrap>
                                                      <Button
                                                          icon={<ReloadOutlined />}
                                                          onClick={() => delegationsQuery.refetch()}
                                                          loading={delegationsQuery.isFetching}
                                                      >
                                                          Làm mới
                                                      </Button>
                                                      {canAssignAcademic && (
                                                          <Button
                                                              type="primary"
                                                              icon={<PlusOutlined />}
                                                              className="!bg-[#0F766E] hover:!bg-[#115E59] font-medium"
                                                              onClick={handleOpenCreateDelegation}
                                                          >
                                                              Tạo ủy quyền mới
                                                          </Button>
                                                      )}
                                                  </Space>
                                              </div>

                                              <div className="p-5">
                                              <QueryPanel query={delegationsQuery}>
                                                  <Table
                                                      dataSource={semesterDelegations}
                                                      rowKey="id"
                                                      size="small"
                                                      scroll={{ x: 'max-content' }}
                                                      pagination={{ pageSize: 10, showSizeChanger: false }}
                                                      locale={{
                                                          emptyText: 'Chưa có ủy quyền chuyên môn nào áp dụng cho đợt này.',
                                                      }}
                                                      columns={[
                                                          {
                                                              title: 'Người được ủy quyền',
                                                              key: 'delegatee',
                                                              width: 220,
                                                              render: (_, record) => (
                                                                  <div>
                                                                      <div className="font-semibold text-slate-900">
                                                                          {record.delegatee?.fullName || '—'}
                                                                      </div>
                                                                      <div className="text-xs text-slate-500">
                                                                          {record.delegatee?.code ||
                                                                              record.delegatee?.email ||
                                                                              ''}
                                                                          {record.delegatee?.department
                                                                              ? ` • Khoa ${record.delegatee.department}`
                                                                              : ''}
                                                                      </div>
                                                                  </div>
                                                              ),
                                                          },
                                                          {
                                                              title: 'Quyền ủy quyền',
                                                              dataIndex: 'capabilityCode',
                                                              key: 'capabilityCode',
                                                              width: 210,
                                                              render: (code) => {
                                                                  const capConfig = {
                                                                      OUTLINE_REVIEW: {
                                                                          label: 'Thẩm định đề cương',
                                                                          color: 'cyan',
                                                                      },
                                                                      BM02_REVIEW: {
                                                                          label: 'Duyệt đơn đăng ký đề tài',
                                                                          color: 'blue',
                                                                      },
                                                                      DEFENSE_SCORE_SUBMIT: {
                                                                          label: 'Chấm điểm bảo vệ',
                                                                          color: 'purple',
                                                                      },
                                                                      DEFENSE_RESULT_APPROVE: {
                                                                          label: 'Duyệt kết quả bảo vệ',
                                                                          color: 'magenta',
                                                                      },
                                                                  };
                                                                  const conf = capConfig[code] || {
                                                                      label: code,
                                                                      color: 'default',
                                                                  };
                                                                  return (
                                                                      <div>
                                                                          <Tag color={conf.color}>{conf.label}</Tag>
                                                                          <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                                                                              {code}
                                                                          </div>
                                                                      </div>
                                                                  );
                                                              },
                                                          },
                                                          {
                                                              title: 'Phạm vi',
                                                              key: 'semester',
                                                              width: 150,
                                                              render: (_, record) =>
                                                                  record.semester?.name ? (
                                                                      <Tag color="teal">{record.semester.name}</Tag>
                                                                  ) : (
                                                                      <Tag>Toàn viện</Tag>
                                                                  ),
                                                          },
                                                          {
                                                              title: 'Thời hạn hiệu lực',
                                                              key: 'period',
                                                              width: 170,
                                                              render: (_, record) => (
                                                                  <div className="text-xs font-mono">
                                                                      <div>
                                                                          Từ:{' '}
                                                                          {dayjs(record.effectiveFrom).format(
                                                                              'DD/MM/YYYY'
                                                                          )}
                                                                      </div>
                                                                      <div>
                                                                          Đến:{' '}
                                                                          {dayjs(record.effectiveTo).format(
                                                                              'DD/MM/YYYY'
                                                                          )}
                                                                      </div>
                                                                  </div>
                                                              ),
                                                          },
                                                          {
                                                              title: 'Lý do',
                                                              dataIndex: 'reason',
                                                              key: 'reason',
                                                              render: (reason) => (
                                                                  <span className="text-xs text-slate-700 italic">
                                                                      {reason || '—'}
                                                                  </span>
                                                              ),
                                                          },
                                                          {
                                                              title: 'Trạng thái',
                                                              dataIndex: 'status',
                                                              key: 'status',
                                                              width: 120,
                                                              align: 'center',
                                                              render: (status) => {
                                                                  const map = {
                                                                      ACTIVE: { label: 'Đang hiệu lực', color: 'green' },
                                                                      REVOKED: { label: 'Đã thu hồi', color: 'volcano' },
                                                                      EXPIRED: { label: 'Hết hạn', color: 'default' },
                                                                  };
                                                                  const conf = map[status] || {
                                                                      label: status,
                                                                      color: 'default',
                                                                  };
                                                                  return <Tag color={conf.color}>{conf.label}</Tag>;
                                                              },
                                                          },
                                                          {
                                                              title: 'Thao tác',
                                                              key: 'action',
                                                              width: 110,
                                                              align: 'center',
                                                              render: (_, record) => {
                                                                  if (record.status !== 'ACTIVE' || !canAssignAcademic) {
                                                                      return (
                                                                          <span className="text-slate-400 text-xs">—</span>
                                                                      );
                                                                  }
                                                                  return (
                                                                      <Popconfirm
                                                                          title="Thu hồi ủy quyền"
                                                                          description="Bạn có chắc chắn muốn thu hồi ủy quyền này ngay lập tức?"
                                                                          onConfirm={() =>
                                                                              handleRevokeDelegation(record.id)
                                                                          }
                                                                          okText="Thu hồi"
                                                                          cancelText="Hủy"
                                                                          okButtonProps={{ danger: true }}
                                                                      >
                                                                          <Button
                                                                              danger
                                                                              size="small"
                                                                              icon={<DeleteOutlined />}
                                                                          >
                                                                              Thu hồi
                                                                          </Button>
                                                                      </Popconfirm>
                                                                  );
                                                              },
                                                          },
                                                      ]}
                                                  />
                                              </QueryPanel>
                                              </div>
                                          </div>
                                      ),
                                  },
                              ]
                            : []),
                    ]}
                />

                {/* Modal Sửa / Sao chép đợt dùng chung */}
                <PeriodFormModal
                    open={periodFormState.open}
                    mode={periodFormState.mode}
                    initialPeriod={periodMeta}
                    scope={scope}
                    onClose={() => setPeriodFormState((prev) => ({ ...prev, open: false }))}
                />

                {/* Modal Lập / Chỉnh sửa Quyết định giao đề tài */}
                <TopicDecisionEditorModal
                    open={decisionEditorState.open}
                    semester={decisionEditorSemester}
                    candidates={eligibleDecisionCandidates}
                    draftDecision={decisionEditorState.draftDecision}
                    currentUser={user}
                    onClose={() => setDecisionEditorState({ open: false, draftDecision: null })}
                    onSuccess={async () => {
                        await Promise.all([topicDecisionsQuery.refetch(), registrationsQuery.refetch()]);
                    }}
                />

                {/* Modal Xem & In A4 Quyết định giao đề tài */}
                <TopicDecisionDetailModal
                    open={decisionDetailState.open}
                    decisionId={decisionDetailState.decisionId}
                    canManage={canIssueDecision && !isCompleted}
                    onClose={() => setDecisionDetailState({ open: false, decisionId: null })}
                    onEditDraft={(decision) => handleOpenEditDraftDecision(decision)}
                    onPublished={async () => {
                        await Promise.all([topicDecisionsQuery.refetch(), registrationsQuery.refetch()]);
                    }}
                    onDeleted={async () => {
                        await Promise.all([topicDecisionsQuery.refetch(), registrationsQuery.refetch()]);
                    }}
                />

                {/* Modal Ban hành Quyết định Điều chỉnh */}
                <Modal
                    title={
                        <div className="flex items-center gap-2">
                            <EditOutlined className="text-purple-600 text-lg" />
                            <span className="font-bold text-slate-800">Ban hành Quyết định Điều chỉnh</span>
                        </div>
                    }
                    open={amendmentModalOpen}
                    onCancel={() => setAmendmentModalOpen(false)}
                    footer={[
                        <Button
                            key="cancel"
                            onClick={() => setAmendmentModalOpen(false)}
                            disabled={amendmentSubmitting}
                        >
                            Hủy
                        </Button>,
                        <Button
                            key="submit"
                            type="primary"
                            icon={<CheckCircleOutlined />}
                            loading={amendmentSubmitting}
                            onClick={() => amendmentForm.submit()}
                            className="!bg-purple-600 hover:!bg-purple-700"
                        >
                            Ký Ban Hành QĐ Điều Chỉnh
                        </Button>,
                    ]}
                    centered
                    width={680}
                    destroyOnHidden
                >
                    <div className="py-2 space-y-4">
                        {selectedDecisionRecord && (
                            <div className="bg-purple-50/70 p-3.5 rounded-lg border border-purple-200 text-xs space-y-1.5">
                                <div className="flex justify-between items-center">
                                    <span className="text-purple-900 font-bold">
                                        Hồ sơ: {selectedDecisionRecord.student?.fullName} (
                                        {selectedDecisionRecord.student?.code})
                                    </span>
                                    <Tag color="purple">QĐ gốc: {selectedDecisionRecord.decisionNumber || '—'}</Tag>
                                </div>
                                <div className="text-purple-800">
                                    <strong>Đề tài hiện tại:</strong>{' '}
                                    {selectedDecisionRecord.adjustedTitle || selectedDecisionRecord.topic?.title}
                                </div>
                                <div className="text-purple-700 text-[11px]">
                                    <strong>GVHD:</strong>{' '}
                                    {selectedDecisionRecord.topic?.mentor?.fullName || 'Chưa phân công'}
                                </div>
                            </div>
                        )}

                        <Alert
                            title="Quy chuẩn Học vụ về Quyết định Điều chỉnh"
                            description="Quyết định gốc giữ nguyên tính toàn vẹn. Khi có thay đổi về tên đề tài, thông tin sinh viên hoặc người hướng dẫn, hệ thống ghi nhận Phụ lục điều chỉnh bổ sung theo thẩm quyền phê duyệt."
                            type="info"
                            showIcon
                            className="text-xs"
                        />

                        <Form
                            form={amendmentForm}
                            layout="vertical"
                            onFinish={handleSubmitDecisionAmendment}
                            style={{ marginTop: 12 }}
                        >
                            <Row gutter={16}>
                                <Col xs={24} md={14}>
                                    <Form.Item
                                        name="amendmentNumber"
                                        label="Số Quyết định điều chỉnh"
                                        rules={[
                                            { required: true, message: 'Vui lòng nhập số quyết định điều chỉnh' },
                                        ]}
                                    >
                                        <Input placeholder="VD: QĐ-ĐC-01/2026/QĐ-VIEN" />
                                    </Form.Item>
                                </Col>
                                <Col xs={24} md={10}>
                                    <Form.Item
                                        name="effectiveAt"
                                        label="Ngày ký / Ngày hiệu lực"
                                        rules={[{ required: true, message: 'Chọn ngày hiệu lực' }]}
                                    >
                                        <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} />
                                    </Form.Item>
                                </Col>
                            </Row>

                            <Form.Item
                                name="reason"
                                label="Lý do điều chỉnh (Căn cứ theo văn bản / đề xuất)"
                                rules={[{ required: true, message: 'Vui lòng nhập lý do điều chỉnh quyết định' }]}
                            >
                                <Input.TextArea
                                    rows={3}
                                    placeholder="VD: Căn cứ đề nghị xin điều chỉnh tên đề tài tốt nghiệp của sinh viên đã được GVHD phê duyệt..."
                                />
                            </Form.Item>

                            <Form.Item
                                name="adjustedTitle"
                                label="Tên đề tài mới sau điều chỉnh (Nếu có thay đổi tên)"
                            >
                                <Input placeholder="Nhập tên đề tài mới..." />
                            </Form.Item>

                            <Form.Item name="note" label="Ghi chú nội dung thay đổi khác">
                                <Input.TextArea
                                    rows={2}
                                    placeholder="Ghi chú thêm về nội dung, phạm vi hoặc điều chỉnh khác..."
                                />
                            </Form.Item>
                        </Form>

                        {selectedDecisionRecord?.assignmentDecisions?.[0]?.amendments?.length > 0 && (
                            <div className="mt-4 border-t pt-3">
                                <h4 className="text-xs font-bold text-slate-700 uppercase mb-2">
                                    Lịch sử Quyết định Điều chỉnh đã ban hành (
                                    {selectedDecisionRecord.assignmentDecisions[0].amendments.length})
                                </h4>
                                <div className="space-y-2 max-h-48 overflow-y-auto">
                                    {selectedDecisionRecord.assignmentDecisions[0].amendments.map((amend, idx) => (
                                        <div
                                            key={amend.id || idx}
                                            className="bg-slate-50 p-2.5 rounded border border-slate-200 text-xs"
                                        >
                                            <div className="flex justify-between items-center font-semibold text-slate-800">
                                                <span className="font-mono text-purple-700">
                                                    {amend.amendmentNumber}
                                                </span>
                                                <span className="text-slate-500 font-normal">
                                                    {dayjs(amend.effectiveAt).format('DD/MM/YYYY')}
                                                </span>
                                            </div>
                                            <p className="text-slate-600 mt-1 mb-0.5">
                                                <strong>Lý do:</strong> {amend.reason}
                                            </p>
                                            {amend.changes && (
                                                <p className="text-[11px] text-slate-500 m-0">
                                                    <strong>Thay đổi:</strong>{' '}
                                                    {typeof amend.changes === 'object'
                                                        ? JSON.stringify(amend.changes)
                                                        : amend.changes}
                                                </p>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </Modal>

                {/* Modal Lập dự thảo phụ lục BM02-A */}
                <Modal
                    title="Lập dự thảo phụ lục điều chỉnh tên đề tài"
                    open={createAppendixModalOpen}
                    onCancel={() => setCreateAppendixModalOpen(false)}
                    footer={null}
                    centered
                    width={650}
                    destroyOnHidden
                >
                    <QueryPanel query={bm02aQueueQuery}>
                        <Form
                            form={appendixForm}
                            layout="vertical"
                            onFinish={handleCreateAppendixSubmit}
                            className="pt-2"
                        >
                            <Form.Item
                                name="appendixNumber"
                                label="Số Phụ lục ban hành"
                                rules={[{ required: true, message: 'Vui lòng nhập số phụ lục.' }]}
                            >
                                <Input placeholder="Ví dụ: PL-2026-001/PL-VIEN" />
                            </Form.Item>

                            <Form.Item
                                name="signedDate"
                                label="Ngày ký phụ lục"
                                rules={[{ required: true, message: 'Vui lòng chọn ngày ký.' }]}
                            >
                                <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} />
                            </Form.Item>

                            <div className="mb-4">
                                <label className="text-xs font-semibold text-slate-700 block mb-2">
                                    Chọn các Phiếu đề nghị điều chỉnh tên đề tài ĐATN đưa vào phụ lục ({selectedBm02aIds.length} đã chọn):
                                </label>
                                {eligibleBm02aRequests.length === 0 ? (
                                    <p className="text-xs text-slate-500 italic">
                                        Không có Phiếu đề nghị điều chỉnh tên đề tài ĐATN nào đang chờ đưa vào phụ lục.
                                    </p>
                                ) : (
                                    <div className="max-h-48 overflow-y-auto space-y-1.5 border border-slate-200 rounded p-2">
                                        {eligibleBm02aRequests.map((req) => {
                                            const v = req.versions?.[0];
                                            const isSelected = selectedBm02aIds.includes(req.id);
                                            return (
                                                <div
                                                    key={req.id}
                                                    className={`p-2 rounded border text-xs cursor-pointer flex justify-between items-center ${
                                                        isSelected
                                                            ? 'bg-teal-50 border-teal-300'
                                                            : 'bg-slate-50 border-slate-200'
                                                    }`}
                                                    onClick={() => {
                                                        if (isSelected) {
                                                            setSelectedBm02aIds(
                                                                selectedBm02aIds.filter((id) => id !== req.id)
                                                            );
                                                        } else {
                                                            setSelectedBm02aIds([...selectedBm02aIds, req.id]);
                                                        }
                                                    }}
                                                >
                                                    <div>
                                                        <strong>{req.registration?.student?.fullName}</strong> (
                                                        {req.registration?.student?.code})
                                                        <div className="text-slate-600">
                                                            Đổi thành: <em>&quot;{v?.proposedTitle}&quot;</em>
                                                        </div>
                                                    </div>
                                                    <input
                                                        type="checkbox"
                                                        checked={isSelected}
                                                        readOnly
                                                        className="cursor-pointer"
                                                    />
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                                <Button
                                    icon={<CloseOutlined />}
                                    onClick={() => setCreateAppendixModalOpen(false)}
                                >
                                    Hủy bỏ
                                </Button>
                                <Button
                                    type="primary"
                                    htmlType="submit"
                                    icon={<PlusOutlined />}
                                    loading={appendixSubmitting}
                                    className="!bg-[#0F766E] hover:!bg-[#115E59]"
                                >
                                    Lập dự thảo phụ lục
                                </Button>
                            </div>
                        </Form>
                    </QueryPanel>
                </Modal>

                {/* Modal Tạo Ủy Quyền Chuyên Môn */}
                <Modal
                    title="Tạo Ủy Quyền Chuyên Môn Học Thuật"
                    open={delegationModalOpen}
                    onCancel={() => setDelegationModalOpen(false)}
                    footer={null}
                    centered
                    width={620}
                    destroyOnHidden
                >
                    <QueryPanel query={lecturersQuery}>
                        <div className="mb-4">
                            <Alert
                                type="info"
                                showIcon
                                title="Chính sách ủy quyền chuyên môn"
                                description="Việc ủy quyền chỉ áp dụng cho giảng viên thuộc cùng khoa/viện và có hiệu lực trong khoảng thời gian xác định. Mọi hành động được thực hiện qua ủy quyền sẽ ghi nhận đầy đủ Audit Log."
                            />
                        </div>

                        <Form
                            form={delegationForm}
                            layout="vertical"
                            onFinish={handleSubmitCreateDelegation}
                            initialValues={{
                                semesterId: numericSemesterId,
                                dateRange: [dayjs(), dayjs().add(30, 'day')],
                            }}
                        >
                            <Form.Item
                                name="delegateeId"
                                label="Giảng viên nhận ủy quyền"
                                rules={[{ required: true, message: 'Vui lòng chọn giảng viên nhận ủy quyền' }]}
                            >
                                <Select
                                    aria-label="Chọn giảng viên nhận ủy quyền"
                                    placeholder={`Chọn giảng viên cùng khoa ${
                                        user?.department ? `(${user.department})` : ''
                                    }`}
                                    showSearch
                                    optionFilterProp="label"
                                    options={departmentLecturers.map((lec) => ({
                                        value: lec.id,
                                        label: `${lec.fullName} (${lec.code || lec.email})${
                                            lec.department ? ` - Khoa ${lec.department}` : ''
                                        }`,
                                    }))}
                                />
                            </Form.Item>

                            <Form.Item
                                name="capabilityCode"
                                label="Quyền chuyên môn"
                                rules={[{ required: true, message: 'Vui lòng chọn quyền ủy quyền' }]}
                            >
                                <Select
                                    aria-label="Chọn quyền chuyên môn ủy quyền"
                                    placeholder="Chọn quyền chuyên môn ủy quyền"
                                    options={GRANTABLE_CAPABILITIES}
                                />
                            </Form.Item>

                            <Form.Item
                                name="semesterId"
                                label="Phạm vi Đợt đồ án / Học kỳ (Tùy chọn)"
                            >
                                <Select
                                    aria-label="Chọn phạm vi đợt đồ án ủy quyền"
                                    allowClear
                                    placeholder="Tất cả đợt đồ án thuộc khoa/viện"
                                    options={allSemesters.map((s) => ({
                                        value: s.id,
                                        label: formatSemesterLabel(s),
                                    }))}
                                />
                            </Form.Item>

                            <Form.Item
                                name="dateRange"
                                label="Thời hạn hiệu lực ủy quyền"
                                rules={[{ required: true, message: 'Vui lòng chọn thời hạn ủy quyền' }]}
                            >
                                <DatePicker.RangePicker
                                    style={{ width: '100%' }}
                                    format="DD/MM/YYYY"
                                    placeholder={['Ngày bắt đầu', 'Ngày hết hạn']}
                                />
                            </Form.Item>

                            <Form.Item
                                name="reason"
                                label="Lý do ủy quyền"
                                rules={[{ required: true, message: 'Vui lòng nhập lý do ủy quyền' }]}
                            >
                                <Input.TextArea
                                    rows={3}
                                    placeholder="Nhập lý do ủy quyền chuyên môn (VD: Đi công tác, phân công nhiệm vụ phụ trách đợt...)"
                                />
                            </Form.Item>

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                                <Button
                                    onClick={() => setDelegationModalOpen(false)}
                                    disabled={delegationSubmitting}
                                >
                                    Hủy
                                </Button>
                                <Button
                                    type="primary"
                                    htmlType="submit"
                                    icon={<CheckCircleOutlined />}
                                    loading={delegationSubmitting}
                                    className="!bg-[#0F766E] hover:!bg-[#115E59]"
                                >
                                    Xác nhận ủy quyền
                                </Button>
                            </div>
                        </Form>
                    </QueryPanel>
                </Modal>

                {/* Pre-Close Semester Checklist Modal */}
                <Modal
                    open={completeModalOpen}
                    onCancel={() => !completingPeriod && setCompleteModalOpen(false)}
                    width={640}
                    title={(
                        <div className="flex items-center gap-2">
                            <SafetyCertificateOutlined className="text-teal-700" />
                            <span>Kiểm tra điều kiện kết thúc đợt đồ án</span>
                        </div>
                    )}
                    footer={(
                        <div className="flex justify-end gap-2">
                            <Button onClick={() => setCompleteModalOpen(false)} disabled={completingPeriod}>
                                Hủy
                            </Button>
                            <Button
                                type="primary"
                                loading={completingPeriod}
                                disabled={
                                    checklistLoading
                                    || !checklistData
                                    || (!checklistData.canCompleteCleanly && (!forceCloseEnabled || forceReason.trim().length < 5))
                                }
                                onClick={handleConfirmCompletePeriod}
                                className="!bg-[#0F766E] hover:!bg-[#115E59]"
                            >
                                Xác nhận kết thúc đợt
                            </Button>
                        </div>
                    )}
                >
                    {checklistLoading ? (
                        <div className="py-10 text-center text-sm text-slate-500">
                            Đang kiểm tra trạng thái hồ sơ, biên bản và đơn khiếu nại...
                        </div>
                    ) : checklistData ? (
                        <div className="space-y-4">
                            <Alert
                                type={checklistData.canCompleteCleanly ? 'success' : 'warning'}
                                showIcon
                                title={
                                    checklistData.canCompleteCleanly
                                        ? 'Đợt đồ án đã đủ điều kiện kết thúc sạch'
                                        : 'Còn hạng mục tồn đọng trước khi kết thúc đợt'
                                }
                                description="Sau khi kết thúc, toàn bộ dữ liệu hội đồng, điểm số, biên bản và hồ sơ trong đợt sẽ chuyển sang chế độ chỉ đọc (Read-only)."
                            />

                            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 text-sm">
                                <div className="flex items-center justify-between px-3.5 py-2.5">
                                    <span>1. Hồ sơ sinh viên chưa hoàn tất quy trình</span>
                                    <Tag color={checklistData.unfinishedCount === 0 ? 'success' : 'warning'} className="m-0 font-mono">
                                        {checklistData.unfinishedCount} / {checklistData.totalRegistrations}
                                    </Tag>
                                </div>
                                {checklistData.unfinishedCount > 0 && (
                                    <div className="px-4 py-2 bg-slate-50 text-xs text-slate-600 space-y-1">
                                        <div>• Chờ bảo vệ / phê duyệt / công bố điểm: <strong>{checklistData.pendingDefenseOrApprovalCount}</strong></div>
                                        <div>• Chờ nộp lưu chiểu / cấp Giấy Xác Nhận: <strong>{checklistData.pendingArchivalOrClearanceCount}</strong></div>
                                        <div>• Đang ở giai đoạn đầu (đề cương / tiến độ): <strong>{checklistData.earlyInProgressCount}</strong></div>
                                    </div>
                                )}
                                <div className="flex items-center justify-between px-3.5 py-2.5">
                                    <span>2. Biên bản bảo vệ chưa được Chủ tịch ký duyệt</span>
                                    <Tag color={checklistData.unapprovedDefenseMinutesCount === 0 ? 'success' : 'warning'} className="m-0 font-mono">
                                        {checklistData.unapprovedDefenseMinutesCount}
                                    </Tag>
                                </div>
                                <div className="flex items-center justify-between px-3.5 py-2.5">
                                    <span>3. Đơn phúc khảo điểm đang chờ xử lý</span>
                                    <Tag color={checklistData.pendingGradeAppealsCount === 0 ? 'success' : 'error'} className="m-0 font-mono">
                                        {checklistData.pendingGradeAppealsCount}
                                    </Tag>
                                </div>
                                <div className="flex items-center justify-between px-3.5 py-2.5">
                                    <span>4. Đơn xin vắng mặt bảo vệ đang chờ duyệt</span>
                                    <Tag color={checklistData.pendingAbsenceRequestsCount === 0 ? 'success' : 'error'} className="m-0 font-mono">
                                        {checklistData.pendingAbsenceRequestsCount}
                                    </Tag>
                                </div>
                            </div>

                            <div className="flex flex-wrap gap-2">
                                <Button size="small" onClick={() => { setCompleteModalOpen(false); navigate(`/admin/grading-defense?semesterId=${numericSemesterId}`); }}>
                                    Mở Sổ điểm &amp; Biên bản
                                </Button>
                                <Button size="small" onClick={() => { setCompleteModalOpen(false); navigate('/admin/project-oversight'); }}>
                                    Mở Giám sát đồ án
                                </Button>
                            </div>

                            {!checklistData.canCompleteCleanly && (
                                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2.5">
                                    <Checkbox
                                        checked={forceCloseEnabled}
                                        onChange={(e) => setForceCloseEnabled(e.target.checked)}
                                    >
                                        <span className="font-semibold text-amber-900 text-xs sm:text-sm">
                                            Xác nhận đóng đợt ngoại lệ (bắt buộc ghi rõ lý do vào nhật ký hệ thống)
                                        </span>
                                    </Checkbox>
                                    <div className="space-y-1">
                                        <label className="block text-xs font-medium text-amber-900">
                                            Lý do đóng đợt ngoại lệ (bắt buộc, tối thiểu 5 ký tự):
                                        </label>
                                        <Input.TextArea
                                            rows={3}
                                            value={forceReason}
                                            onChange={(e) => setForceReason(e.target.value)}
                                            placeholder="Nhập lý do đóng đợt ngoại lệ (tối thiểu 5 ký tự)..."
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : (
                        <Alert type="error" showIcon title="Không thể tải dữ liệu kiểm tra." />
                    )}
                </Modal>
            </div>
        </QueryPanel>
    );
}

