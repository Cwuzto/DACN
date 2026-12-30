import { useCouncilDetail, useCouncilLogs, useCouncils, useCouncilLecturers, useCouncilMutation } from '../../queries/councilQueries';
import { useSemesters } from '../../queries/semesterQueries';
import { usePeriodRegistrations } from '../../queries/periodQueries';
import { queryKeys } from '../../query/queryKeys';
import QueryPanel from '../../components/common/QueryPanel';
import AuthorizedAction from '../../components/common/AuthorizedAction';
import { canPerformFeatureAction } from '../../auth/policyEvaluator';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
    Alert,
    Button,
    DatePicker,
    Form,
    Input,
    InputNumber,
    List,
    Descriptions,
    message,
    Modal,
    Popconfirm,
    Select,
    Space,
    Table,
    Tooltip,
    Tag,
    Segmented,
    Progress,
} from 'antd';
import {
    CalendarOutlined,
    DeleteOutlined,
    EditOutlined,
    LinkOutlined,
    TeamOutlined,
    PlusOutlined,
    HistoryOutlined,
    UserOutlined,
    UserAddOutlined,
    CheckCircleOutlined,
    ExclamationCircleOutlined,
    SearchOutlined,
    AppstoreOutlined,
    BarsOutlined,
    RobotOutlined,
    ClockCircleOutlined,
    EnvironmentOutlined,
    UnlockOutlined,
    DownOutlined,
    UpOutlined,
    EyeOutlined,
    WarningOutlined,
    ReloadOutlined,
    FileTextOutlined,
    AuditOutlined,
    FileExcelOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';

import PageHeader from '../../components/common/PageHeader';
import CouncilAuditLogModal from '../../components/admin/CouncilAuditLogModal';
import DefenseAssignmentPreview from '../../components/admin/DefenseAssignmentPreview';
import EligibleDefenseListModal from '../../components/decisions/EligibleDefenseListModal';
import councilService from '../../services/councilService';
import reportService from '../../services/reportService';
import { PROJECT_NAME, formatSemesterLabel } from '../../utils/semesterDisplay';
import { getStudentMissingRequirements } from '../../utils/studentMissingRequirements';
import useAuthStore from '../../stores/authStore';

const EMPTY_LIST = [];

const DEFENSE_PASSED_OR_BEYOND = new Set([
    'AWAITING_SCORES', 'AWAITING_FINAL_APPROVAL', 'DEFENDED', 'DEFENSE_PASSED', 'DEFENSE_FAILED',
    'PENDING_INSTITUTE_SIGNATURE', 'ARCHIVE_INCOMPLETE', 'ARCHIVE_REJECTED', 'COMPLETED',
]);

const REGISTRATION_STATUS_LABELS = {
    PENDING: 'Chờ GVHD duyệt',
    REGISTERED: 'Đã đăng ký',
    APPROVED: 'Đã duyệt đề tài',
    BM01_SUBMITTED: 'Đã nộp đề cương',
    BM01_RESUBMITTED: 'Đã nộp lại đề cương',
    BM01_NEEDS_REVISION: 'Cần sửa đề cương',
    BM01_REVISION: 'Chỉnh sửa đề cương',
    BM01_APPROVED: 'Đã duyệt đề cương',
    BM01_PASSED: 'Đạt đề cương',
    BM02_OPEN: 'Chờ nộp Đơn đăng ký đề tài ĐATN',
    BM02_SUBMITTED: 'Đã nộp Đơn đăng ký đề tài ĐATN',
    BM02_NEEDS_REVISION: 'Cần sửa Đơn đăng ký đề tài ĐATN',
    BM02_REVISION_REQUIRED: 'Cần sửa Đơn đăng ký đề tài ĐATN',
    BM02_RESUBMITTED: 'Đã nộp lại Đơn đăng ký đề tài ĐATN',
    BM02_APPROVED: 'Đã duyệt Đơn đăng ký đề tài ĐATN',
    IN_PROGRESS: 'Đang thực hiện',
    IN_PROGRESS_BM03: 'Đang đánh giá Phiếu theo dõi tiến độ',
    BM03_SIGNATURE_PENDING: 'Chờ ký Phiếu theo dõi tiến độ',
    BM03_PASSED: 'Đạt Phiếu theo dõi tiến độ',
    BM04_REVIEW: 'Chờ Phiếu nhận xét',
    DEFENSE_READY: 'Đủ điều kiện bảo vệ',
    DEFENSE_ELIGIBLE: 'Đủ điều kiện bảo vệ',
    ELIGIBLE_BY_INSTITUTE: 'Viện duyệt đủ ĐK bảo vệ',
    DEFENSE_PASSED: 'Bảo vệ đạt',
    DEFENSE_FAILED: 'Bảo vệ không đạt',
    COMPLETED: 'Hoàn thành',
};

const getConflictingMentors = (council) => {
    const memberIds = new Set((council?.members || []).map((m) => m.lecturerId));
    const conflicts = new Set();
    const regs = council?.registrations || council?.outlineRegistrations || council?.defenseRegistrations || EMPTY_LIST;
    regs.forEach((reg) => {
        const mentorId = reg.mentorId || reg.topic?.mentorId;
        if (mentorId && memberIds.has(mentorId)) {
            const member = council.members?.find((m) => m.lecturerId === mentorId);
            const name = member?.lecturer?.fullName || reg.topic?.mentor?.fullName || reg.topic?.lecturer?.fullName || `GV #${mentorId}`;
            conflicts.add(name);
        }
    });
    return Array.from(conflicts);
};

function CouncilAssignmentPage({ forcedCouncilType }) {
    const navigate = useNavigate();
    const user = useAuthStore((state) => state.user);
    const canManageOutline = (user?.permissions || []).includes('OUTLINE_COUNCIL_MANAGE');
    const canManageDefense = (user?.permissions || []).includes('DEFENSE_COUNCIL_MANAGE');
    const canManageCouncil = forcedCouncilType === 'OUTLINE_REVIEW'
        ? canManageOutline
        : forcedCouncilType === 'DEFENSE_COUNCIL'
            ? canManageDefense
            : (canManageOutline || canManageDefense);
    const [searchParams] = useSearchParams();
    const [selectedSemester, setSelectedSemester] = useState(() => {
        const raw = searchParams.get('semesterId');
        const parsed = raw ? Number(raw) : null;
        return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
    });
    const [selectedProjectName, setSelectedProjectName] = useState(PROJECT_NAME);
    const [councilTypeFilter, setCouncilTypeFilter] = useState(() => (
        forcedCouncilType || (canManageDefense ? 'DEFENSE_COUNCIL' : 'OUTLINE_REVIEW')
    )); // 'ALL' | 'OUTLINE_REVIEW' | 'DEFENSE_COUNCIL'

    const effectiveCouncilType = forcedCouncilType || (councilTypeFilter !== 'ALL' ? councilTypeFilter : 'DEFENSE_COUNCIL');

    useEffect(() => {
        if (forcedCouncilType) {
            setCouncilTypeFilter(forcedCouncilType);
        }
    }, [forcedCouncilType]);
    const [viewMode, setViewMode] = useState('matcher'); // 'matcher' | 'table'
    const [candidateFilter, setCandidateFilter] = useState('all'); // 'all' | 'unassigned' | 'assigned'
    const [candidateSearch, setCandidateSearch] = useState('');
    const [submitLoading, setSubmitLoading] = useState(false);

    // Modals
    const [isCouncilModalVisible, setIsCouncilModalVisible] = useState(false);
    const [isMemberModalVisible, setIsMemberModalVisible] = useState(false);
    const [isAssignModalVisible, setIsAssignModalVisible] = useState(false);
    const [isDetailModalVisible, setIsDetailModalVisible] = useState(false);
    const [isLogModalVisible, setIsLogModalVisible] = useState(false);
    const [missingModalOpen, setMissingModalOpen] = useState(false);
    const [eligibleListModalOpen, setEligibleListModalOpen] = useState(false);

    const [editingCouncil, setEditingCouncil] = useState(null);
    const [memberCouncil, setMemberCouncil] = useState(null);
    const [assigningCouncil, setAssigningCouncil] = useState(null);
    const [logCouncil, setLogCouncil] = useState(null);
    const [selectedRegistrationsToAssign, setSelectedRegistrationsToAssign] = useState([]);

    // Reopen Outline Council State
    const [isReopenModalVisible, setIsReopenModalVisible] = useState(false);
    const [reopeningCouncil, setReopeningCouncil] = useState(null);
    const [reopenReason, setReopenReason] = useState('');
    const [reopenLoading, setReopenLoading] = useState(false);
    const [reopenBlockingList, setReopenBlockingList] = useState(null);
    const [reopenError, setReopenError] = useState(null);

    // Auto-Assign Outline Review Preview Modal State
    const [isPreviewModalVisible, setIsPreviewModalVisible] = useState(false);
    const [previewProposedCouncils, setPreviewProposedCouncils] = useState([]);
    const [previewSkippedStudents, setPreviewSkippedStudents] = useState([]);
    const [previewWarnings, setPreviewWarnings] = useState([]);
    const [expandedCouncilIds, setExpandedCouncilIds] = useState(new Set());
    const [previewConfirmLoading, setPreviewConfirmLoading] = useState(false);

    // Defense Council Assignment Preview Modal State
    const [isDefensePreviewModalVisible, setIsDefensePreviewModalVisible] = useState(false);
    const [defensePreviewData, setDefensePreviewData] = useState(null);
    const [defensePreviewLoading, setDefensePreviewLoading] = useState(false);
    const [defensePreviewError, setDefensePreviewError] = useState(null);

    const [councilForm] = Form.useForm();
    const [memberForm] = Form.useForm();
    const [defenseForm] = Form.useForm();

    const scope = queryKeys.scope(user);
    const semestersQuery = useSemesters(scope);
    const semesters = semestersQuery.data || EMPTY_LIST;
    const lecturersQuery = useCouncilLecturers(scope);
    const lecturers = lecturersQuery.data || EMPTY_LIST;
    const councilQueryParams = { semesterId: selectedSemester };
    const effectiveType = forcedCouncilType || (councilTypeFilter !== 'ALL' ? councilTypeFilter : undefined);
    if (effectiveType) councilQueryParams.councilType = effectiveType;
    const councilsQuery = useCouncils(scope, councilQueryParams);
    const councils = councilsQuery.data || EMPTY_LIST;
    const registrationsQuery = usePeriodRegistrations(scope, { semesterId: selectedSemester, scope: 'institute' }, Boolean(selectedSemester));
    const allRegistrations = registrationsQuery.data || EMPTY_LIST;
    const unassignedQuery = usePeriodRegistrations(scope, { semesterId: selectedSemester, unassignedCouncilOnly: true, councilType: assigningCouncil?.councilType, scope: 'institute' }, isAssignModalVisible && Boolean(selectedSemester));
    const unassignedRegistrations = unassignedQuery.data || EMPTY_LIST;
    const [detailCouncilId, setDetailCouncilId] = useState(null);
    const detailQuery = useCouncilDetail(scope, detailCouncilId, isDetailModalVisible);
    const detailCouncil = detailQuery.data;
    const logsQuery = useCouncilLogs(scope, logCouncil?.id, isLogModalVisible);
    const councilLogs = logsQuery.data;
    const councilMutation = useCouncilMutation(scope, selectedSemester);
    const loading = councilsQuery.isPending && councilsQuery.fetchStatus !== 'idle';

    const currentSemesterObj = useMemo(() => semesters.find((s) => s.id === selectedSemester), [semesters, selectedSemester]);
    const isSemesterCompleted = currentSemesterObj?.status === 'COMPLETED';
    const isEligiblePublished = Boolean(currentSemesterObj?.defenseEligibleListPublishedAt);

    // Target Size Configuration (Quy mô mục tiêu SV / HĐ)
    const [outlineTargetSize, setOutlineTargetSize] = useState(10);
    const [defenseTargetSize, setDefenseTargetSize] = useState(() => currentSemesterObj?.defenseCouncilTargetSize || 22);

    useEffect(() => {
        if (currentSemesterObj?.defenseCouncilTargetSize) {
            setDefenseTargetSize(currentSemesterObj.defenseCouncilTargetSize);
        }
    }, [currentSemesterObj]);

    const isOutlinePhase = councilTypeFilter === 'OUTLINE_REVIEW';
    const currentTargetSize = isOutlinePhase ? outlineTargetSize : defenseTargetSize;

    const handleTargetSizeChange = (val) => {
        const num = Number(val);
        const clamped = Number.isInteger(num) && num > 0 ? Math.min(30, Math.max(1, num)) : (isOutlinePhase ? 10 : 22);
        if (isOutlinePhase) {
            setOutlineTargetSize(clamped);
        } else {
            setDefenseTargetSize(clamped);
            defenseForm.setFieldValue('targetSize', clamped);
        }
    };

    useEffect(() => {
        const raw = searchParams.get('semesterId');
        const parsed = raw ? Number(raw) : null;
        if (Number.isInteger(parsed) && parsed > 0) {
            setSelectedSemester((prev) => (prev === parsed ? prev : parsed));
        }
    }, [searchParams]);

    useEffect(() => {
        if (!selectedSemester && semesters.length) {
            const activeSem = semesters.find((s) => s.status === 'ONGOING' || s.status === 'DEFENSE' || s.status === 'REGISTRATION' || s.isActive);
            setSelectedSemester(activeSem ? activeSem.id : semesters[0].id);
        }
    }, [selectedSemester, semesters]);

    const handleOpenDefenseConfig = () => {
        const defaultDate = currentSemesterObj?.defenseDate ? dayjs(currentSemesterObj.defenseDate) : null;
        const defaultTarget = defenseTargetSize || currentSemesterObj?.defenseCouncilTargetSize || 22;
        defenseForm.setFieldsValue({
            defenseDate: defaultDate,
            rooms: 'P.301, P.302, P.303, P.304, P.305',
            targetSize: defaultTarget,
        });
        setDefensePreviewData(null);
        setDefensePreviewError(null);
        setIsDefensePreviewModalVisible(true);
    };

    const handleFetchDefensePreview = async () => {
        try {
            const values = await defenseForm.validateFields();
            const rawRooms = values.rooms || '';
            const rooms = (Array.isArray(rawRooms) ? rawRooms : String(rawRooms).split(/[,;\n]+/))
                .map((r) => String(r).trim())
                .filter(Boolean);

            if (rooms.length === 0) {
                message.warning('Vui lòng nhập danh sách ít nhất 1 phòng bảo vệ.');
                return;
            }

            setDefensePreviewLoading(true);
            setDefensePreviewError(null);

            const target = Number(values.targetSize) || defenseTargetSize || 22;
            setDefenseTargetSize(target);

            const payload = {
                semesterId: Number(selectedSemester),
                date: values.defenseDate ? dayjs(values.defenseDate).format('YYYY-MM-DD') : undefined,
                rooms,
                targetSize: target,
            };

            const res = await councilService.getDefenseAssignmentPreview(payload);
            const preview = res?.data || res;
            setDefensePreviewData(preview);
        } catch (err) {
            if (err?.errorFields) return;
            const msg = err?.message || 'Lỗi khi tạo phương án xem trước phân công';
            setDefensePreviewError(msg);
            message.error(msg);
        } finally {
            setDefensePreviewLoading(false);
        }
    };

    const handleDefenseConfirmSuccess = () => {
        setIsDefensePreviewModalVisible(false);
        setDefensePreviewData(null);
        councilsQuery.refetch();
        registrationsQuery.refetch();
    };

    const handleAutoAssign = handleOpenDefenseConfig;

    const handleAutoAssignOutline = async (customTargetSize) => {
        if (!selectedSemester) return;
        const target = customTargetSize !== undefined ? customTargetSize : outlineTargetSize;
        try {
            setSubmitLoading(true);
            const response = await councilMutation.mutateAsync({
                action: 'previewAutoOutlineCouncils',
                args: [selectedSemester, target],
            });
            const previewData = response?.data || response;
            const proposed = previewData?.proposedCouncils || EMPTY_LIST;
            const skipped = previewData?.skippedStudents || EMPTY_LIST;
            const warnings = previewData?.warnings || EMPTY_LIST;

            if (!proposed || proposed.length === 0) {
                message.warning(warnings[0] || 'Không có sinh viên nào đủ điều kiện hoặc cần lập hội đồng đề cương mới.');
                return;
            }

            setPreviewProposedCouncils(
                proposed.map((council, idx) => ({
                    tempId: council.tempId || `temp-council-${idx}`,
                    name: council.name,
                    members: (council.members || []).map((m) => ({
                        roleInCouncil: m.roleInCouncil,
                        lecturerId: m.lecturerId,
                        lecturerName: m.lecturerName,
                    })),
                    excludedMentors: council.excludedMentors || [],
                    registrations: council.registrations || [],
                }))
            );
            setPreviewSkippedStudents(skipped);
            setPreviewWarnings(warnings);
            setExpandedCouncilIds(new Set());
            setIsPreviewModalVisible(true);
        } catch (error) {
            message.error(error.message || 'Lỗi khi xem trước phân công hội đồng đề cương');
        } finally {
            setSubmitLoading(false);
        }
    };

    const handleToggleExpandCouncil = (councilId) => {
        setExpandedCouncilIds((prev) => {
            const next = new Set(prev);
            if (next.has(councilId)) {
                next.delete(councilId);
            } else {
                next.add(councilId);
            }
            return next;
        });
    };

    const handlePreviewMemberChange = (councilIndex, role, newLecturerId) => {
        setPreviewProposedCouncils((prev) => {
            const next = [...prev];
            const council = { ...next[councilIndex] };
            council.members = council.members.map((m) => {
                if (m.roleInCouncil === role) {
                    const foundLecturer = lecturers.find((l) => l.id === newLecturerId);
                    return {
                        ...m,
                        lecturerId: newLecturerId,
                        lecturerName: foundLecturer?.fullName || m.lecturerName,
                    };
                }
                return m;
            });
            next[councilIndex] = council;
            return next;
        });
    };

    const handleConfirmAutoAssignOutline = async () => {
        if (!selectedSemester) return;

        for (let i = 0; i < previewProposedCouncils.length; i++) {
            const c = previewProposedCouncils[i];
            const memberIds = (c.members || []).map((m) => m.lecturerId).filter(Boolean);
            if (memberIds.length !== 3 || new Set(memberIds).size !== 3) {
                message.error(`Hội đồng "${c.name}" phải có đúng 3 giảng viên khác nhau (Chủ tịch, Thư ký, Phản biện viên).`);
                return;
            }
        }

        try {
            setPreviewConfirmLoading(true);
            const payload = previewProposedCouncils.map((c) => ({
                name: c.name,
                members: c.members.map((m) => ({
                    roleInCouncil: m.roleInCouncil,
                    lecturerId: m.lecturerId,
                })),
                registrationIds: (c.registrations || []).map((r) => r.id),
            }));

            const response = await councilMutation.mutateAsync({ action: 'autoAssignOutlineCouncils', args: [selectedSemester, payload, outlineTargetSize] });
            if (response.success) {
                const createdCouncils = response.data?.createdCouncils ?? payload.length;
                const assignedStudents = response.data?.assignedStudents ?? 0;
                const skipped = response.data?.skippedStudents?.length || 0;
                message.success(`Đã tự động phân công HĐ Đề cương: Tạo ${createdCouncils} hội đồng, xếp ${assignedStudents} sinh viên.`);
                if (skipped > 0) {
                    message.warning(`Có ${skipped} sinh viên chưa thể xếp hội đồng (xung đột/không thỏa điều kiện).`);
                }
                setIsPreviewModalVisible(false);
            }
        } catch (error) {
            message.error(error.message || 'Lỗi khi xác nhận phân công hội đồng đề cương');
        } finally {
            setPreviewConfirmLoading(false);
        }
    };

    const handleOpenReopenModal = (council) => {
        setReopeningCouncil(council);
        setReopenReason('');
        setReopenBlockingList(null);
        setReopenError(null);
        setIsReopenModalVisible(true);
    };

    const handleConfirmReopen = async () => {
        if (!reopeningCouncil) return;
        if (!reopenReason.trim()) {
            message.warning('Vui lòng nhập lý do mở khóa kết quả.');
            return;
        }
        try {
            setReopenLoading(true);
            setReopenBlockingList(null);
            setReopenError(null);
            const res = await councilMutation.mutateAsync({ action: 'reopenResults', args: [reopeningCouncil.id, reopenReason.trim()] });
            if (res.success) {
                message.success('Đã mở khóa kết quả hội đồng thành công. Hội đồng chuyển về trạng thái Nháp (DRAFT).');
                setIsReopenModalVisible(false);
                setReopeningCouncil(null);
                setReopenReason('');
            }
        } catch (err) {
            if (err?.blockingRegistrations || err?.error === 'BM02_DEPENDENCY_EXISTS') {
                setReopenBlockingList(err.blockingRegistrations || []);
                setReopenError(err.message || 'Không thể mở khóa do sinh viên đã có Đơn đăng ký đề tài ĐATN / tiến độ kế tiếp gây chặn.');
            } else {
                setReopenError(err?.message || 'Lỗi khi mở khóa kết quả hội đồng.');
                message.error(err?.message || 'Lỗi khi mở khóa kết quả');
            }
        } finally {
            setReopenLoading(false);
        }
    };

    const showCreateModal = () => {
        setEditingCouncil(null);
        councilForm.resetFields();
        councilForm.setFieldsValue({
            councilType: councilTypeFilter === 'ALL' ? 'DEFENSE_COUNCIL' : councilTypeFilter,
        });
        setIsCouncilModalVisible(true);
    };

    const showEditModal = (council) => {
        setEditingCouncil(council);
        councilForm.setFieldsValue({
            name: council.name,
            councilType: council.councilType || 'DEFENSE_COUNCIL',
            location: council.location,
            defenseDate: council.defenseDate ? dayjs(council.defenseDate) : null,
        });
        setIsCouncilModalVisible(true);
    };

    const showMemberModal = (council) => {
        setMemberCouncil(council);
        const chairman = council.members.find((member) => member.roleInCouncil === 'CHAIRMAN')?.lecturerId;
        const secretary = council.members.find((member) => member.roleInCouncil === 'SECRETARY')?.lecturerId;
        const reviewer = council.members.find((member) => member.roleInCouncil === 'REVIEWER')?.lecturerId;
        memberForm.setFieldsValue({ chairman, secretary, reviewer });
        setIsMemberModalVisible(true);
    };

    const handleSaveCouncil = async () => {
        try {
            const values = await councilForm.validateFields();
            setSubmitLoading(true);

            const payload = {
                semesterId: selectedSemester,
                name: values.name,
                councilType: values.councilType || 'DEFENSE_COUNCIL',
                location: values.location,
                defenseDate: values.defenseDate ? values.defenseDate.toISOString() : null,
            };

            if (editingCouncil) {
                const response = await councilMutation.mutateAsync({ action: 'updateCouncil', args: [editingCouncil.id, payload] });
                message.success('Cập nhật hội đồng thành công');
                if (response?.warnings?.length) {
                    response.warnings.forEach((warning) => message.warning({ content: warning, duration: 8 }));
                }
            } else {
                const response = await councilMutation.mutateAsync({ action: 'createCouncil', args: [payload] });
                message.success('Tạo hội đồng thành công. Tiếp theo hãy phân công 3 giảng viên.');
                if (response?.warnings?.length) {
                    response.warnings.forEach((warning) => message.warning({ content: warning, duration: 8 }));
                }
            }

            setIsCouncilModalVisible(false);
        } catch (error) {
            if (error.message) message.error(error.message);
        } finally {
            setSubmitLoading(false);
        }
    };

    const handleSaveMembers = async () => {
        if (!memberCouncil) return;
        try {
            const values = await memberForm.validateFields();
            setSubmitLoading(true);

            const members = [
                { lecturerId: values.chairman, roleInCouncil: 'CHAIRMAN' },
                { lecturerId: values.secretary, roleInCouncil: 'SECRETARY' },
                { lecturerId: values.reviewer, roleInCouncil: 'REVIEWER' },
            ];

            const uniqueLecturers = new Set(members.map((member) => member.lecturerId));
            if (uniqueLecturers.size !== 3) {
                message.warning('3 vai trò phải là 3 giảng viên khác nhau.');
                return;
            }

            const response = await councilMutation.mutateAsync({ action: 'updateCouncil', args: [memberCouncil.id, { members }] });
            message.success('Đã cập nhật thành viên hội đồng');
            if (response?.warnings?.length) response.warnings.forEach((warning) => message.warning(warning));

            setIsMemberModalVisible(false);
        } catch (error) {
            if (error.message) message.error(error.message);
        } finally {
            setSubmitLoading(false);
        }
    };

    const handleDeleteCouncil = async (id) => {
        try {
            const response = await councilMutation.mutateAsync({ action: 'deleteCouncil', args: [id] });
            if (response.success) {
                message.success('Xóa hội đồng thành công');
            }
        } catch (error) {
            message.error(error.message || 'Lỗi khi xóa hội đồng');
        }
    };

    const handlePublishEligibleDefenseList = async () => {
        if (!selectedSemester) {
            message.warning('Vui lòng chọn học kỳ.');
            return;
        }
        try {
            setSubmitLoading(true);
            const res = await councilMutation.mutateAsync({ action: 'publishEligibleDefenseList', args: [selectedSemester] });
            if (res.success) {
                message.success(res.message || 'Đã chốt danh sách sinh viên đủ điều kiện bảo vệ!');
            } else {
                message.error(res.message || 'Không thể chốt danh sách.');
            }
        } catch (err) {
            message.error(err.message || 'Lỗi khi chốt danh sách đủ điều kiện bảo vệ (cần khóa rubric trước)');
        } finally {
            setSubmitLoading(false);
        }
    };

    const showAssignModal = (council) => {
        setAssigningCouncil(council);
        setSelectedRegistrationsToAssign([]);
        setIsAssignModalVisible(true);
    };

    const handleAssignRegistrations = async () => {
        if (!selectedRegistrationsToAssign?.length) return message.warning('Vui lòng chọn ít nhất 1 sinh viên');
        try {
            setSubmitLoading(true);
            await councilMutation.mutateAsync({ action: 'assignRegistrations', args: [assigningCouncil.id, selectedRegistrationsToAssign] });
            message.success('Phân công thành công');
            setIsAssignModalVisible(false);
        } catch (error) {
            message.error(error.message || 'Lỗi phân công');
        } finally {
            setSubmitLoading(false);
        }
    };

    const showDetailModal = (councilId) => {
        setDetailCouncilId(councilId);
        setIsDetailModalVisible(true);
    };

    const handleRemoveRegistration = async (councilId, registrationId) => {
        try {
            await councilMutation.mutateAsync({ action: 'removeRegistration', args: [councilId, registrationId] });
            message.success('Đã gỡ sinh viên khỏi hội đồng');
            if (detailCouncil?.id === councilId) {
                showDetailModal(councilId);
            }
        } catch (error) {
            message.error(error.message || 'Lỗi khi gỡ sinh viên');
        }
    };

    const showLogModal = (council) => {
        setLogCouncil(council);
        setIsLogModalVisible(true);
    };

    const lecturerOptions = useMemo(
        () => lecturers.map((lecturer) => ({ label: `${lecturer.fullName} (${lecturer.code})`, value: lecturer.id })),
        [lecturers],
    );
    const projectOptions = useMemo(
        () => [{ value: PROJECT_NAME, label: PROJECT_NAME }],
        [],
    );
    const semesterOptions = useMemo(
        () => semesters.map((semester) => ({
            value: semester.id,
            label: `${formatSemesterLabel(semester)}${semester.status === 'COMPLETED' ? ' (Đã kết thúc — Chỉ đọc)' : ''}`,
        })),
        [semesters],
    );

    const [exportingCouncils, setExportingCouncils] = useState(false);

    const handleExportCouncilsExcel = async () => {
        if (!selectedSemester) {
            message.warning('Vui lòng chọn học kỳ để xuất danh sách hội đồng');
            return;
        }
        setExportingCouncils(true);
        try {
            await reportService.exportCouncilsExcel({
                semesterId: selectedSemester,
                councilType: councilTypeFilter !== 'ALL' ? councilTypeFilter : undefined,
            });
            message.success('Xuất file Excel danh sách hội đồng thành công');
        } catch (err) {
            message.error(err?.message || 'Không thể xuất file Excel hội đồng');
        } finally {
            setExportingCouncils(false);
        }
    };

    const filteredCouncils = useMemo(() => {
        if (councilTypeFilter === 'ALL') return councils;
        return councils.filter((c) => c.councilType === councilTypeFilter);
    }, [councils, councilTypeFilter]);

    // Check conflict of interest: Lecturer is in council AND is topic supervisor
    const conflictCount = useMemo(() => {
        let count = 0;
        filteredCouncils.forEach((c) => {
            const memberIds = new Set((c.members || []).map((m) => m.lecturerId));
            (c.registrations || []).forEach((r) => {
                const supervisorId = r.topic?.lecturerId;
                if (supervisorId && memberIds.has(supervisorId)) {
                    count++;
                }
            });
        });
        return count;
    }, [filteredCouncils]);

    // Candidate list for current phase
    const candidatesForPhase = useMemo(() => {
        return allRegistrations.filter((r) => {
            if (['DROPPED', 'WITHDRAWN', 'REJECTED'].includes(r.status)) return false;
            if (councilTypeFilter === 'OUTLINE_REVIEW') {
                return getStudentMissingRequirements(r, { phase: 'OUTLINE_REVIEW' }).isEligibleForOutlineCouncil === true;
            }
            if (councilTypeFilter === 'DEFENSE_COUNCIL') {
                return getStudentMissingRequirements(r, { phase: 'DEFENSE_COUNCIL' }).isEligibleForDefenseCouncil === true;
            }
            return true;
        });
    }, [allRegistrations, councilTypeFilter]);

    // Students not yet eligible for current phase with missing requirement details
    const ineligibleCandidates = useMemo(() => {
        if (councilTypeFilter === 'ALL') return EMPTY_LIST;
        return allRegistrations
            .filter((r) => {
                if (['DROPPED', 'WITHDRAWN', 'REJECTED'].includes(r.status)) return false;
                const missingInfo = getStudentMissingRequirements(r, { phase: councilTypeFilter });
                if (councilTypeFilter === 'OUTLINE_REVIEW') {
                    return !missingInfo.isEligibleForOutlineCouncil && !missingInfo.isAlreadyPassedOutline;
                }
                if (councilTypeFilter === 'DEFENSE_COUNCIL') {
                    return !missingInfo.isEligibleForDefenseCouncil
                        && !DEFENSE_PASSED_OR_BEYOND.has(String(r.status || '').toUpperCase());
                }
                return false;
            })
            .map((r) => ({
                ...r,
                missingInfo: getStudentMissingRequirements(r, { phase: councilTypeFilter }),
            }));
    }, [allRegistrations, councilTypeFilter]);

    // Candidate filtering
    const filteredCandidates = useMemo(() => {
        return candidatesForPhase.filter((r) => {
            const isAssigned = councilTypeFilter === 'OUTLINE_REVIEW'
                ? !!r.outlineCouncilId
                : (!!r.defenseCouncilId || !!r.councilId);

            if (candidateFilter === 'unassigned' && isAssigned) return false;
            if (candidateFilter === 'assigned' && !isAssigned) return false;

            if (candidateSearch.trim()) {
                const kw = candidateSearch.toLowerCase().trim();
                const studentName = (r.student?.fullName || '').toLowerCase();
                const studentCode = (r.student?.code || '').toLowerCase();
                const topicTitle = (r.topic?.title || r.adjustedTitle || '').toLowerCase();
                const supervisor = (r.topic?.mentor?.fullName || r.topic?.lecturer?.fullName || '').toLowerCase();
                return studentName.includes(kw) || studentCode.includes(kw) || topicTitle.includes(kw) || supervisor.includes(kw);
            }
            return true;
        });
    }, [candidatesForPhase, councilTypeFilter, candidateFilter, candidateSearch]);

    // Counters for candidates
    const candidateStats = useMemo(() => {
        const total = candidatesForPhase.length;
        const assigned = candidatesForPhase.filter((r) => {
            return councilTypeFilter === 'OUTLINE_REVIEW'
                ? !!r.outlineCouncilId
                : (!!r.defenseCouncilId || !!r.councilId);
        }).length;
        const unassigned = total - assigned;
        return { total, assigned, unassigned };
    }, [candidatesForPhase, councilTypeFilter]);

    const estimatedCouncilsForPhase = useMemo(() => {
        if (!currentTargetSize || currentTargetSize <= 0) return 0;
        return Math.ceil((candidateStats.unassigned || 0) / currentTargetSize);
    }, [candidateStats.unassigned, currentTargetSize]);

    const isCouncilOutlineFinalized = (councilItem) => Boolean(
        councilItem?.councilType === 'OUTLINE_REVIEW'
        && (councilItem?.isOutlineFinalized || (councilItem?.resultBatches || []).some((b) => b.status === 'PUBLISHED'))
    );

    const isOutlinePhaseAllDone = Boolean(
        councilTypeFilter === 'OUTLINE_REVIEW'
        && filteredCouncils.length > 0
        && filteredCouncils.every(isCouncilOutlineFinalized)
        && candidateStats.unassigned === 0
    );

    const unassignedRegistrationOptions = useMemo(
        () => unassignedRegistrations
            .filter((registration) => {
                if (assigningCouncil?.councilType === 'OUTLINE_REVIEW') {
                    return !registration?.outlineCouncilId
                        && getStudentMissingRequirements(registration, { phase: 'OUTLINE_REVIEW' }).isEligibleForOutlineCouncil;
                }
                return !registration?.defenseCouncilId && !registration?.councilId;
            })
            .map((registration) => {
                const statusLabel = REGISTRATION_STATUS_LABELS[registration.status] || registration.status;
                return {
                    value: registration.id,
                    label: `${registration.student?.fullName || 'N/A'} - ${registration.student?.code || 'N/A'} (${statusLabel})`,
                    desc: (
                        <div>
                            <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-slate-800">
                                    {registration.student?.fullName || 'N/A'} - {registration.student?.code || 'N/A'}
                                </span>
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                                    {statusLabel}
                                </span>
                            </div>
                            <span className="text-xs text-slate-500">{registration.adjustedTitle || registration.topic?.title || 'Không có đề tài'}</span>
                        </div>
                    ),
                };
            }),
        [unassignedRegistrations, assigningCouncil],
    );

    // Columns for standard table view
    const columns = [
        {
            title: 'Hội đồng',
            dataIndex: 'name',
            key: 'name',
            render: (text, record) => {
                const conflicts = getConflictingMentors(record);
                return (
                    <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span
                                className="font-bold text-teal-800 hover:text-teal-900 cursor-pointer hover:underline text-sm"
                                onClick={() => navigate(record.councilType === 'OUTLINE_REVIEW' ? `/admin/outline-councils/${record.id}` : `/admin/defense-councils/${record.id}`)}
                            >
                                {text}
                            </span>
                            <Tag
                                color={record.councilType === 'OUTLINE_REVIEW' ? 'purple' : 'teal'}
                                className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
                            >
                                {record.councilType === 'OUTLINE_REVIEW' ? 'Thẩm định Đề cương' : 'Chấm Bảo vệ'}
                            </Tag>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-slate-600 font-medium">
                            <EnvironmentOutlined className="text-slate-500" />
                            <span>{record.location || 'Chưa xếp phòng'}</span>
                        </div>
                        {conflicts.length > 0 && (
                            <span className="inline-flex items-center gap-1 text-amber-950 bg-amber-100 px-2 py-0.5 rounded border border-amber-300 font-bold text-xs">
                                <WarningOutlined className="text-amber-600" /> Có GV {conflicts.join(', ')} là GVHD của sinh viên HĐ này
                            </span>
                        )}
                    </div>
                );
            },
        },
        {
            title: 'Thành phần Hội đồng',
            key: 'members',
            render: (_, record) => {
                const chairman = record.members?.find((member) => member.roleInCouncil === 'CHAIRMAN')?.lecturer?.fullName;
                const secretary = record.members?.find((member) => member.roleInCouncil === 'SECRETARY')?.lecturer?.fullName;
                const reviewer = record.members?.find((member) => member.roleInCouncil === 'REVIEWER')?.lecturer?.fullName;

                return (
                    <div className="text-xs space-y-1">
                        <div className="flex items-center gap-1.5">
                            <span className="bg-teal-100 text-teal-900 border border-teal-200 text-[10px] font-bold px-1.5 py-0.5 rounded">CT</span>
                            <span className={chairman ? 'font-semibold text-slate-800' : 'text-slate-500 italic'}>
                                {chairman || 'Chưa phân công'}
                            </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                            <span className="bg-blue-100 text-blue-900 border border-blue-200 text-[10px] font-bold px-1.5 py-0.5 rounded">TK</span>
                            <span className={secretary ? 'font-semibold text-slate-800' : 'text-slate-500 italic'}>
                                {secretary || 'Chưa phân công'}
                            </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                            <span className="bg-purple-100 text-purple-900 border border-purple-200 text-[10px] font-bold px-1.5 py-0.5 rounded">PB</span>
                            <span className={reviewer ? 'font-semibold text-slate-800' : 'text-slate-500 italic'}>
                                {reviewer || 'Chưa phân công'}
                            </span>
                        </div>
                    </div>
                );
            },
        },
        {
            title: 'Ngày bảo vệ',
            dataIndex: 'defenseDate',
            key: 'defenseDate',
            width: 140,
            render: (value) => (
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                    <CalendarOutlined className="text-slate-400" />
                    <span>{value ? dayjs(value).format('DD/MM/YYYY') : 'Chưa xếp'}</span>
                </div>
            ),
        },
        {
            title: 'Quy mô SV',
            key: 'registrationCount',
            align: 'center',
            width: 130,
            render: (_, record) => {
                const count = record._count?.registrations || record.registrations?.length || record.defenseRegistrations?.length || 0;
                const isDefense = record.councilType === 'DEFENSE_COUNCIL';
                const maxCap = isDefense ? 22 : 10;
                return (
                    <div className="space-y-1">
                        <span className="font-bold text-slate-900 text-sm">{count} / {maxCap} SV</span>
                        <div className="w-16 mx-auto bg-slate-100 rounded-full h-1.5">
                            <div
                                className="bg-[#0F766E] h-1.5 rounded-full"
                                style={{ width: `${Math.min(100, (count / maxCap) * 100)}%` }}
                            />
                        </div>
                    </div>
                );
            },
        },
        {
            title: 'Thao tác',
            key: 'action',
            width: 260,
            align: 'center',
            render: (_, record) => {
                if (!canManageCouncil) {
                    return (
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                            <Button
                                size="small"
                                type="primary"
                                ghost
                                icon={<EyeOutlined />}
                                onClick={() => navigate(record.councilType === 'OUTLINE_REVIEW' ? `/admin/outline-councils/${record.id}` : `/admin/defense-councils/${record.id}`)}
                            >
                                Xem chi tiết
                            </Button>
                            <Button size="small" icon={<HistoryOutlined />} aria-label="Xem nhật ký hội đồng" onClick={() => showLogModal(record)} />
                        </div>
                    );
                }
                const hasEnoughMembers = (record.members?.length || 0) === 3;
                const isOutlineFinalized = Boolean(
                    record.councilType === 'OUTLINE_REVIEW'
                    && (record.isOutlineFinalized || (record.resultBatches || []).some((b) => b.status === 'PUBLISHED'))
                );
                const isRecordLocked = isSemesterCompleted || isOutlineFinalized;
                const lockReason = isSemesterCompleted
                    ? 'Đợt đồ án đã kết thúc (Chỉ đọc)'
                    : 'Hội đồng đề cương đã duyệt & công bố kết quả (Đã khóa)';

                return (
                    <div className="flex items-center justify-center gap-1.5 flex-wrap">
                        <Tooltip title={isRecordLocked ? lockReason : 'Phân công 3 giảng viên vào hội đồng'}>
                            <Button size="small" icon={<TeamOutlined />} onClick={() => showMemberModal(record)} disabled={isRecordLocked}>
                                Đổi thành viên HĐ
                            </Button>
                        </Tooltip>
                        <Tooltip title={isRecordLocked ? lockReason : hasEnoughMembers ? 'Gán sinh viên vào hội đồng' : 'Cần đủ 3 giảng viên trước'}>
                            <Button
                                size="small"
                                type="primary"
                                icon={<LinkOutlined />}
                                onClick={() => showAssignModal(record)}
                                disabled={!hasEnoughMembers || isRecordLocked}
                            >
                                Gán SV
                            </Button>
                        </Tooltip>
                        <Button size="small" icon={<HistoryOutlined />} aria-label="Xem nhật ký hội đồng" onClick={() => showLogModal(record)} />
                        <Tooltip title={isRecordLocked ? lockReason : 'Sửa thông tin hội đồng'}>
                            <Button size="small" icon={<EditOutlined />} aria-label="Sửa thông tin hội đồng" onClick={() => showEditModal(record)} disabled={isRecordLocked} />
                        </Tooltip>
                        {record.councilType === 'OUTLINE_REVIEW' && (
                            <Tooltip title={isSemesterCompleted ? 'Đợt đồ án đã kết thúc' : 'Mở khóa kết quả (Reopen)'}>
                                <Button
                                    size="small"
                                    icon={<UnlockOutlined />}
                                    onClick={() => handleOpenReopenModal(record)}
                                    style={{ color: '#d97706', borderColor: '#fcd34d' }}
                                    disabled={isSemesterCompleted}
                                >
                                    Mở khóa
                                </Button>
                            </Tooltip>
                        )}
                        {!isSemesterCompleted && (
                            <Popconfirm
                                title="Xóa hội đồng này?"
                                description="Chỉ xóa được nếu hội đồng chưa có sinh viên nào."
                                onConfirm={() => handleDeleteCouncil(record.id)}
                                okText="Xóa"
                                cancelText="Hủy"
                                okButtonProps={{ danger: true }}
                                disabled={record._count?.registrations > 0 || isRecordLocked}
                            >
                                <Button size="small" danger icon={<DeleteOutlined />} aria-label="Xóa hội đồng" disabled={record._count?.registrations > 0 || isRecordLocked} />
                            </Popconfirm>
                        )}
                    </div>
                );
            },
        },
    ];

    const pageTitle = forcedCouncilType === 'OUTLINE_REVIEW' || councilTypeFilter === 'OUTLINE_REVIEW'
        ? 'Phân công Hội đồng Xét duyệt Đề cương'
        : forcedCouncilType === 'DEFENSE_COUNCIL' || councilTypeFilter === 'DEFENSE_COUNCIL'
            ? 'Phân công Hội đồng Bảo vệ Khóa luận'
            : 'Phân công Hội đồng & Điều phối Ca thi';

    const pageSubtitle = forcedCouncilType === 'OUTLINE_REVIEW' || councilTypeFilter === 'OUTLINE_REVIEW'
        ? 'Quản lý thành lập hội đồng thẩm định Đề cương đề tài ĐATN, tự động phân bổ sinh viên và xét duyệt đề cương'
        : forcedCouncilType === 'DEFENSE_COUNCIL' || councilTypeFilter === 'DEFENSE_COUNCIL'
            ? 'Quản lý thành lập hội đồng chấm bảo vệ tốt nghiệp, điều phối ca thi và phân công sinh viên'
            : 'Quản lý thành lập hội đồng xét duyệt đề cương và hội đồng chấm bảo vệ khóa luận';

    return (
        <div className="space-y-5">
            <PageHeader
                icon={<TeamOutlined />}
                accent="purple"
                title={pageTitle}
                subtitle={pageSubtitle}
                actions={
                    <div className="flex items-center justify-end gap-2.5 flex-wrap">
                        <Button
                            icon={<FileExcelOutlined />}
                            loading={exportingCouncils}
                            disabled={!selectedSemester}
                            onClick={handleExportCouncilsExcel}
                        >
                            Xuất Excel hội đồng
                        </Button>
                        {councilTypeFilter === 'OUTLINE_REVIEW' ? (
                            canManageOutline && (
                                <Tooltip title={isOutlinePhaseAllDone ? 'Toàn bộ hội đồng đề cương đã duyệt & công bố kết quả' : ''}>
                                    <Button
                                        onClick={handleAutoAssignOutline}
                                        loading={submitLoading}
                                        disabled={!selectedSemester || isSemesterCompleted || isOutlinePhaseAllDone}
                                        icon={<RobotOutlined />}
                                        type="primary"
                                        ghost
                                    >
                                        Tự động phân công HĐ Đề cương
                                    </Button>
                                </Tooltip>
                            )
                        ) : (
                            canManageDefense && (
                                <Button
                                    onClick={handleOpenDefenseConfig}
                                    loading={submitLoading}
                                    disabled={!selectedSemester || isSemesterCompleted}
                                    icon={<RobotOutlined />}
                                    type="primary"
                                    ghost
                                >
                                    Phân công HĐ
                                </Button>
                            )
                        )}
                        {canManageCouncil && (
                            <AuthorizedAction
                                feature={effectiveCouncilType === 'OUTLINE_REVIEW' ? 'outline-councils' : 'defense-councils'}
                                action="manage"
                            >
                                <Tooltip title={isOutlinePhaseAllDone ? 'Toàn bộ hội đồng đề cương đã duyệt & công bố kết quả' : ''}>
                                    <Button
                                        type="primary"
                                        icon={<PlusOutlined />}
                                        onClick={showCreateModal}
                                        disabled={!selectedSemester || isSemesterCompleted || isOutlinePhaseAllDone}
                                    >
                                        Lập Hội đồng
                                    </Button>
                                </Tooltip>
                            </AuthorizedAction>
                        )}
                    </div>
                }
            />

            {/* Thanh công cụ phụ full-width: Xem & Công bố DS đủ ĐK bảo vệ (trái) + Quy mô mục tiêu (phải) */}
            {(councilTypeFilter !== 'ALL' || councilTypeFilter !== 'OUTLINE_REVIEW') && (
                <div className="bg-white border border-slate-200/80 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
                    {councilTypeFilter !== 'OUTLINE_REVIEW' ? (
                        <div className="flex items-center gap-2 flex-wrap">
                            <Button
                                icon={<EyeOutlined />}
                                disabled={!selectedSemester}
                                onClick={() => setEligibleListModalOpen(true)}
                            >
                                Xem &amp; In DS đủ ĐK
                            </Button>
                            {canManageDefense && (
                                isEligiblePublished ? (
                                    <Tooltip title="Danh sách sinh viên đủ điều kiện bảo vệ đã được chốt chính thức">
                                        <Button
                                            icon={<CheckCircleOutlined />}
                                            disabled
                                        >
                                            Đã chốt DS đủ ĐK
                                        </Button>
                                    </Tooltip>
                                ) : (
                                    <Popconfirm
                                        title="Chốt danh sách sinh viên đủ điều kiện bảo vệ?"
                                        description="Hành động này sẽ chốt danh sách đủ điều kiện bảo vệ cho học kỳ đang chọn."
                                        onConfirm={handlePublishEligibleDefenseList}
                                        okText="Chốt danh sách"
                                        cancelText="Hủy"
                                        disabled={!selectedSemester || isSemesterCompleted}
                                    >
                                        <Tooltip title="Chốt danh sách sinh viên đủ điều kiện bảo vệ">
                                            <Button
                                                icon={<CheckCircleOutlined />}
                                                loading={submitLoading}
                                                disabled={!selectedSemester || isSemesterCompleted}
                                            >
                                                Chốt DS bảo vệ
                                            </Button>
                                        </Tooltip>
                                    </Popconfirm>
                                )
                            )}
                            {isEligiblePublished && (
                                <Tag color="green" icon={<CheckCircleOutlined />} className="m-0 py-0.5">
                                    Đã chốt {dayjs(currentSemesterObj.defenseEligibleListPublishedAt).format('DD/MM/YYYY HH:mm')}
                                </Tag>
                            )}
                        </div>
                    ) : <div />}
                    {councilTypeFilter !== 'ALL' && (
                        <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-300" data-testid="target-size-control">
                            <span className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                                Quy mô mục tiêu:
                            </span>
                            <InputNumber
                                min={1}
                                max={30}
                                value={currentTargetSize}
                                onChange={handleTargetSizeChange}
                                size="small"
                                className="w-16 font-bold"
                                disabled={!selectedSemester || isSemesterCompleted}
                            />
                            <span className="text-xs text-slate-500 font-medium whitespace-nowrap">SV/HĐ</span>
                            <Tooltip title={`Ước tính cần lập ~${estimatedCouncilsForPhase} hội đồng cho ${candidateStats.unassigned} sinh viên chưa xếp`}>
                                <Tag color="cyan" className="m-0 text-[11px] font-mono font-bold">
                                    ~{estimatedCouncilsForPhase} HĐ
                                </Tag>
                            </Tooltip>
                        </div>
                    )}
                </div>
            )}

            {/* Empty Semesters Alert */}
            {semesters.length === 0 && !semestersQuery.isPending && (
                <Alert
                    type="warning"
                    showIcon
                    title="Chưa có đợt đồ án nào"
                    description={
                        <div className="space-y-2 mt-1">
                            <p className="text-sm text-slate-600">
                                Hệ thống hiện tại chưa có đợt đồ án nào. Vui lòng tạo đợt đồ án mới tại trang Quản lý Đợt đồ án trước khi lập và phân công hội đồng.
                            </p>
                            <Button type="primary" size="small" onClick={() => navigate('/admin/project-periods')}>
                                Đến trang Quản lý Đợt đồ án
                            </Button>
                        </div>
                    }
                    className="border border-amber-200 bg-amber-50 rounded-xl"
                />
            )}

            {/* Error Alerts */}
            {semestersQuery.isError && (
                <Alert
                    type="error"
                    showIcon
                    title="Lỗi nạp danh sách đợt đồ án"
                    description={semestersQuery.error?.message || 'Không thể kết nối đến máy chủ.'}
                />
            )}
            {councilsQuery.isError && (
                <Alert
                    type="error"
                    showIcon
                    title="Lỗi nạp danh sách hội đồng"
                    description={councilsQuery.error?.message || 'Không thể kết nối đến máy chủ.'}
                />
            )}
            {registrationsQuery.isError && (
                <Alert
                    type="error"
                    showIcon
                    title="Lỗi nạp danh sách sinh viên"
                    description={registrationsQuery.error?.message || 'Không thể kết nối đến máy chủ.'}
                />
            )}

            {/* Read-only Alert Banner for Completed Semesters */}
            {isSemesterCompleted && (
                <Alert
                    type="info"
                    showIcon
                    className="border border-blue-200 bg-blue-50/80 rounded-xl"
                    title={
                        <span className="font-bold text-slate-900 text-sm">
                            Đợt đồ án đã kết thúc — Chế độ chỉ đọc (Read-only)
                        </span>
                    }
                    description={
                        <span className="text-slate-600 text-xs">
                            Đợt đồ án này đã hoàn thành. Toàn bộ thông tin hội đồng, danh sách thành viên và phân công sinh viên được khóa cố định nhằm bảo toàn tính toàn vẹn của dữ liệu học vụ và hồ sơ lưu chiểu. Các thao tác lập hội đồng, gán sinh viên, gỡ sinh viên hoặc xóa hội đồng đã được vô hiệu hóa.
                        </span>
                    }
                />
            )}

            {/* Phase Switcher Navigation & Scope Controls */}
            {!forcedCouncilType ? (
                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm px-4 py-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 flex-wrap w-full xl:w-auto">
                        <Select
                            aria-label="Chọn loại đồ án"
                            value={selectedProjectName}
                            onChange={setSelectedProjectName}
                            className="w-full sm:w-[170px]"
                            options={projectOptions}
                        />
                        <Select
                            aria-label="Chọn đợt đồ án"
                            value={selectedSemester}
                            onChange={setSelectedSemester}
                            className="w-full sm:w-[220px]"
                            options={semesterOptions}
                            loading={semestersQuery.isPending}
                            placeholder={semesters.length === 0 && !semestersQuery.isPending ? "Chưa có đợt đồ án" : "Chọn đợt đồ án"}
                        />
                        <div className="flex items-center gap-2 flex-wrap">
                            {canManageOutline && <button
                                type="button"
                                className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                                    councilTypeFilter === 'OUTLINE_REVIEW'
                                        ? 'bg-purple-50 border-purple-400 text-purple-900 shadow-sm'
                                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 font-semibold'
                                }`}
                                onClick={() => setCouncilTypeFilter('OUTLINE_REVIEW')}
                            >
                                <FileTextOutlined aria-hidden="true" />
                                <span>1. Hội đồng Thẩm định Đề cương</span>
                                <span className={`text-[11px] px-1.5 py-0.5 rounded-full font-mono font-bold ${
                                    councilTypeFilter === 'OUTLINE_REVIEW'
                                        ? 'bg-purple-100 text-purple-900'
                                        : 'bg-slate-100 text-slate-700'
                                }`}>
                                    {councils.filter((c) => c.councilType === 'OUTLINE_REVIEW').length} HĐ
                                </span>
                            </button>}
                            {canManageDefense && <button
                                type="button"
                                className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                                    councilTypeFilter === 'DEFENSE_COUNCIL'
                                        ? 'bg-purple-50 border-purple-400 text-purple-900 shadow-sm'
                                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 font-semibold'
                                }`}
                                onClick={() => setCouncilTypeFilter('DEFENSE_COUNCIL')}
                            >
                                <AuditOutlined aria-hidden="true" />
                                <span>2. Hội đồng Chấm Bảo vệ Khóa luận</span>
                                <span className={`text-[11px] px-1.5 py-0.5 rounded-full font-mono font-bold ${
                                    councilTypeFilter === 'DEFENSE_COUNCIL'
                                        ? 'bg-purple-100 text-purple-900'
                                        : 'bg-slate-100 text-slate-700'
                                }`}>
                                    {councils.filter((c) => c.councilType === 'DEFENSE_COUNCIL').length} HĐ
                                </span>
                            </button>}
                            {canManageOutline && canManageDefense && <button
                                type="button"
                                className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                                    councilTypeFilter === 'ALL'
                                        ? 'bg-purple-50 border-purple-400 text-purple-900 shadow-sm'
                                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                                }`}
                                onClick={() => setCouncilTypeFilter('ALL')}
                            >
                                Tất cả ({councils.length})
                            </button>}
                        </div>
                    </div>

                    {/* View switcher: 2-column Matcher vs Table */}
                    <div className="flex items-center gap-2 shrink-0">
                        <Segmented
                            value={viewMode}
                            onChange={setViewMode}
                            options={[
                                { label: 'Ghép cặp (2 cột)', value: 'matcher', icon: <AppstoreOutlined /> },
                                { label: 'Bảng danh sách', value: 'table', icon: <BarsOutlined /> },
                            ]}
                        />
                    </div>
                </div>
            ) : (
                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 flex-wrap w-full sm:w-auto">
                        <Select
                            aria-label="Chọn loại đồ án"
                            value={selectedProjectName}
                            onChange={setSelectedProjectName}
                            className="w-full sm:w-[170px]"
                            options={projectOptions}
                        />
                        <Select
                            aria-label="Chọn đợt đồ án"
                            value={selectedSemester}
                            onChange={setSelectedSemester}
                            className="w-full sm:w-[220px]"
                            options={semesterOptions}
                            loading={semestersQuery.isPending}
                            placeholder={semesters.length === 0 && !semestersQuery.isPending ? "Chưa có đợt đồ án" : "Chọn đợt đồ án"}
                        />
                        <Tag color="purple" className="px-3 py-1 text-xs font-bold m-0 rounded-full">
                            {councilTypeFilter === 'OUTLINE_REVIEW'
                                ? `Hội đồng Đề cương: ${councils.filter((c) => c.councilType === 'OUTLINE_REVIEW').length} HĐ`
                                : `Hội đồng Bảo vệ: ${councils.filter((c) => c.councilType === 'DEFENSE_COUNCIL').length} HĐ`}
                        </Tag>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <Segmented
                            value={viewMode}
                            onChange={setViewMode}
                            options={[
                                { label: 'Ghép cặp (2 cột)', value: 'matcher', icon: <AppstoreOutlined /> },
                                { label: 'Bảng danh sách', value: 'table', icon: <BarsOutlined /> },
                            ]}
                        />
                    </div>
                </div>
            )}

            {/* Quick Metrics Banner — Aligned with Overview KPI Typography Standards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="bg-white p-4 rounded-2xl border border-purple-200/80 shadow-sm hover:shadow-md transition-shadow flex items-start justify-between gap-2">
                    <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Tổng Hội đồng</div>
                        <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{filteredCouncils.length} <span className="text-xs text-slate-500 font-normal">HĐ</span></div>
                        <div className="text-xs text-slate-500 mt-1">Đã thành lập</div>
                    </div>
                    <span className="text-xs px-2.5 py-1 rounded-full bg-purple-50 text-purple-700 font-semibold border border-purple-200/80 shrink-0">
                        {filteredCouncils.filter((c) => c.members?.length === 3).length} Đủ 3 CB
                    </span>
                </div>
                <div className="bg-white p-4 rounded-2xl border border-sky-200/80 shadow-sm hover:shadow-md transition-shadow flex items-start justify-between gap-2">
                    <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Sinh viên trong đợt</div>
                        <div className="text-2xl font-bold text-sky-700 mt-1 tabular-nums">{candidateStats.total} <span className="text-xs text-slate-500 font-normal">SV</span></div>
                        <div className="text-xs text-slate-500 mt-1">Đủ điều kiện xét</div>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <span className="text-xs px-2.5 py-1 rounded-full bg-sky-50 text-sky-700 font-semibold border border-sky-200/80">
                            Hợp lệ
                        </span>
                        {ineligibleCandidates.length > 0 && (
                            <Button
                                size="small"
                                icon={<ExclamationCircleOutlined />}
                                onClick={() => setMissingModalOpen(true)}
                            >
                                Chưa đủ ĐK ({ineligibleCandidates.length})
                            </Button>
                        )}
                    </div>
                </div>
                <div className="bg-white p-4 rounded-2xl border border-emerald-200/80 shadow-sm hover:shadow-md transition-shadow flex items-start justify-between gap-2">
                    <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Đã xếp vào Hội đồng</div>
                        <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                            {candidateStats.assigned} / {candidateStats.total} <span className="text-xs text-slate-500 font-normal">SV</span>
                        </div>
                        <div className="text-xs text-slate-500 mt-1">Tiến độ phân công</div>
                    </div>
                    <span className={`text-xs px-2.5 py-1 rounded-full font-semibold shrink-0 ${
                        candidateStats.unassigned === 0
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                            : 'bg-amber-50 text-amber-800 border border-amber-200/80'
                    }`}>
                        {candidateStats.unassigned === 0 ? 'Đạt 100%' : `${candidateStats.unassigned} chưa xếp`}
                    </span>
                </div>
                <div className={`bg-white p-4 rounded-2xl border shadow-sm hover:shadow-md transition-shadow flex items-start justify-between gap-2 ${conflictCount === 0 ? 'border-slate-200/80' : 'border-rose-200/80 bg-rose-50/25'}`}>
                    <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Xung đột lợi ích</div>
                        <div className={`text-2xl font-bold mt-1 tabular-nums ${conflictCount === 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            <span className="inline-flex items-center gap-1.5">
                                {conflictCount === 0 ? (
                                    <>
                                        <CheckCircleOutlined className="text-emerald-600 text-lg" />
                                        <span>0</span>
                                    </>
                                ) : (
                                    <>
                                        <WarningOutlined className="text-rose-600 text-lg" />
                                        <span>{conflictCount}</span>
                                    </>
                                )}
                            </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-1">GVHD ≠ Giám khảo</div>
                    </div>
                    <span className={`text-xs px-2.5 py-1 rounded-full font-semibold shrink-0 ${
                        conflictCount === 0
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-300'
                            : 'bg-rose-50 text-rose-800 border border-rose-300'
                    }`}>
                        {conflictCount === 0 ? 'An toàn' : 'Cần sửa'}
                    </span>
                </div>
            </div>

            {/* View Mode 1: TWO-COLUMN MATCHER */}
            {viewMode === 'matcher' ? (
                <div className="matcher-layout">
                    {/* CỘT TRÁI (38%): HÀNG ĐỢI SINH VIÊN */}
                    <div className="matcher-pane">
                        <div className="matcher-pane-header">
                            <div>
                                <h3 className="font-bold text-slate-900 text-sm">Hàng đợi Sinh viên</h3>
                                <span className="text-xs text-slate-600 font-medium">
                                    {councilTypeFilter === 'OUTLINE_REVIEW' ? 'Đề cương đã nộp' : 'Điều phối ca bảo vệ'}
                                </span>
                            </div>
                            <span className="px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 font-mono text-xs font-bold border border-teal-200">
                                {filteredCandidates.length} SV
                            </span>
                        </div>

                        {/* Filter tabs inside candidate pane */}
                        <div className="px-3 py-2 bg-slate-100/90 border-b border-slate-300 flex items-center gap-1.5">
                            <button
                                className={`px-2.5 py-1 text-xs rounded font-medium transition-colors ${
                                    candidateFilter === 'all'
                                        ? 'bg-white text-teal-900 shadow-sm font-bold border border-slate-300'
                                        : 'text-slate-700 hover:text-slate-900 font-medium'
                                }`}
                                onClick={() => setCandidateFilter('all')}
                            >
                                Tất cả ({candidateStats.total})
                            </button>
                            <button
                                className={`px-2.5 py-1 text-xs rounded font-medium transition-colors ${
                                    candidateFilter === 'unassigned'
                                        ? 'bg-white text-amber-800 shadow-sm font-bold border border-amber-300'
                                        : 'text-slate-700 hover:text-slate-900 font-medium'
                                }`}
                                onClick={() => setCandidateFilter('unassigned')}
                            >
                                Chưa xếp ({candidateStats.unassigned})
                            </button>
                            <button
                                className={`px-2.5 py-1 text-xs rounded font-medium transition-colors ${
                                    candidateFilter === 'assigned'
                                        ? 'bg-white text-emerald-800 shadow-sm font-bold border border-emerald-300'
                                        : 'text-slate-700 hover:text-slate-900 font-medium'
                                }`}
                                onClick={() => setCandidateFilter('assigned')}
                            >
                                Đã xếp ({candidateStats.assigned})
                            </button>
                        </div>

                        {/* Search input */}
                        <div className="p-3 border-b border-slate-300 bg-white">
                            <Input
                                aria-label="Tìm kiếm sinh viên theo MSSV, tên sinh viên hoặc GVHD"
                                prefix={<SearchOutlined className="text-slate-500" />}
                                placeholder="Tìm MSSV, tên SV, GVHD..."
                                value={candidateSearch}
                                onChange={(e) => setCandidateSearch(e.target.value)}
                                allowClear
                                size="small"
                            />
                        </div>

                        {/* Candidates List */}
                        <div className="matcher-pane-body">
                            {filteredCandidates.length === 0 ? (
                                <div className="text-center py-8 text-slate-600 font-medium text-xs">
                                    Không có sinh viên nào thỏa mãn bộ lọc.
                                </div>
                            ) : (
                                filteredCandidates.map((reg) => {
                                    const assignedCouncilId = councilTypeFilter === 'OUTLINE_REVIEW'
                                        ? reg.outlineCouncilId
                                        : (reg.defenseCouncilId || reg.councilId);
                                    const assignedCouncil = councils.find((c) => c.id === assignedCouncilId);
                                    const isAssigned = !!assignedCouncilId;

                                    return (
                                        <div
                                            key={reg.id}
                                            className={`candidate-card ${isAssigned ? 'assigned' : ''}`}
                                        >
                                            <div className="flex items-center justify-between mb-1.5">
                                                <span className="font-mono font-bold text-xs text-teal-900 bg-teal-50 px-1.5 py-0.5 rounded border border-teal-200">
                                                    {reg.student?.code || 'SV-N/A'}
                                                </span>
                                                <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-bold border border-slate-200">
                                                    {REGISTRATION_STATUS_LABELS[reg.status] || reg.status}
                                                </span>
                                            </div>
                                            <div className="font-bold text-slate-900 text-xs">
                                                {reg.student?.fullName || 'N/A'}
                                            </div>
                                            <div className="text-xs text-slate-800 line-clamp-2 mt-1 font-medium">
                                                {reg.adjustedTitle || reg.topic?.title || 'Chưa có tên đề tài'}
                                            </div>
                                            <div className="flex items-center justify-between text-[11px] text-slate-600 border-t border-dashed border-slate-300 pt-2 mt-2">
                                                <span>
                                                    GVHD: <strong className="text-slate-900">{reg.topic?.mentor?.fullName || reg.topic?.lecturer?.fullName || 'Chưa phân công'}</strong>
                                                </span>
                                                <span className="font-mono text-emerald-800 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-300">
                                                    Đạt điều kiện
                                                </span>
                                            </div>
                                            <div className="mt-2.5 flex items-center justify-between">
                                                {isAssigned ? (
                                                    <>
                                                        <span className="text-xs text-emerald-800 font-bold inline-flex items-center gap-1">
                                                            <CheckCircleOutlined />
                                                            {assignedCouncil?.name || 'Đã vào HĐ'}
                                                        </span>
                                                        {(() => {
                                                            const hasDefenseScore = Boolean(reg.defenseResult || (reg.defenseMemberScores && reg.defenseMemberScores.length > 0));
                                                            const isDefended = ['DEFENDED', 'DEFENSE_PASSED', 'DEFENSE_FAILED', 'COMPLETED'].includes(reg.status);
                                                            const hasOutlineEval = Boolean(reg.bM01Evaluations?.length || reg.outlineEvaluation);
                                                            const isCouncilLocked = isCouncilOutlineFinalized(assignedCouncil);
                                                            const isGradedOrEvaluated = (assignedCouncil?.councilType === 'DEFENSE_COUNCIL' || councilTypeFilter === 'DEFENSE_COUNCIL')
                                                                ? (hasDefenseScore || isDefended)
                                                                : hasOutlineEval;
                                                            const isRemoveDisabled = isSemesterCompleted || isGradedOrEvaluated || isCouncilLocked;
                                                            const tooltipMsg = isSemesterCompleted
                                                                ? 'Đợt đồ án đã kết thúc (Chỉ đọc)'
                                                                : isCouncilLocked
                                                                    ? 'Hội đồng đề cương đã duyệt & công bố kết quả (Đã khóa)'
                                                                    : isGradedOrEvaluated
                                                                        ? 'Sinh viên đã có điểm hoặc đã được hội đồng thẩm định'
                                                                        : 'Hủy ghép khỏi hội đồng';

                                                            return isRemoveDisabled ? (
                                                                <Tooltip title={tooltipMsg}>
                                                                    <Button
                                                                        size="small"
                                                                        danger
                                                                        type="text"
                                                                        className="text-xs font-bold"
                                                                        disabled
                                                                    >
                                                                        Hủy ghép
                                                                    </Button>
                                                                </Tooltip>
                                                            ) : (
                                                                <Button
                                                                    size="small"
                                                                    danger
                                                                    type="text"
                                                                    className="text-xs font-bold"
                                                                    onClick={() => handleRemoveRegistration(assignedCouncilId, reg.id)}
                                                                >
                                                                    Hủy ghép
                                                                </Button>
                                                            );
                                                        })()}
                                                    </>
                                                ) : (
                                                    <>
                                                        <span className="text-xs text-amber-800 font-bold">
                                                            Chưa gán HĐ
                                                        </span>
                                                        <Tooltip title={isSemesterCompleted ? 'Đợt đồ án đã kết thúc (Chỉ đọc)' : isOutlinePhaseAllDone ? 'Hội đồng đề cương đã duyệt & công bố kết quả (Đã khóa)' : 'Gán vào hội đồng'}>
                                                            <Button
                                                                size="small"
                                                                type="primary"
                                                                icon={<UserAddOutlined />}
                                                                className="text-xs font-bold"
                                                                disabled={isSemesterCompleted || isOutlinePhaseAllDone}
                                                                onClick={() => {
                                                                    if (filteredCouncils.length > 0) {
                                                                        showAssignModal(filteredCouncils[0]);
                                                                    } else {
                                                                        message.info('Vui lòng tạo một hội đồng trước.');
                                                                    }
                                                                }}
                                                            >
                                                                Gán HĐ
                                                            </Button>
                                                        </Tooltip>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>

                    {/* CỘT PHẢI (62%): DANH SÁCH HỘI ĐỒNG */}
                    <div className="matcher-pane">
                        <div className="matcher-pane-header">
                            <div>
                                <h3 className="font-bold text-slate-900 text-sm">Danh sách Hội đồng & Ca thi Chi tiết</h3>
                                <span className="text-xs text-slate-600 font-medium">
                                    Đợt bảo vệ: <strong className="text-slate-900">{semesters.find((s) => s.id === selectedSemester)?.name || 'Hiện tại'}</strong>
                                </span>
                            </div>
                            <span className="px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 font-mono text-xs font-bold border border-teal-200">
                                {filteredCouncils.length} Hội đồng
                            </span>
                        </div>

                        <div className="councils-board p-4">
                            {filteredCouncils.length === 0 ? (
                                <div className="bg-white rounded-xl border border-slate-300 p-8 text-center text-slate-600 font-medium">
                                    <TeamOutlined className="text-4xl mb-2 text-slate-400 block" />
                                    Chưa có hội đồng nào trong đợt này. Nhấp "Lập Hội đồng Mới" ở trên để tạo.
                                </div>
                            ) : (
                                filteredCouncils.map((council) => {
                                    const isDefense = council.councilType === 'DEFENSE_COUNCIL';
                                    const assignedCount = council._count?.registrations || council.registrations?.length || council.defenseRegistrations?.length || 0;
                                    const maxSlots = isDefense ? (defenseTargetSize || 22) : (outlineTargetSize || 10);
                                    const percent = Math.min(100, Math.round((assignedCount / maxSlots) * 100));
                                    const isComplete = (council.members?.length || 0) === 3;
                                    const chairman = council.members?.find((m) => m.roleInCouncil === 'CHAIRMAN')?.lecturer?.fullName;
                                    const secretary = council.members?.find((m) => m.roleInCouncil === 'SECRETARY')?.lecturer?.fullName;
                                    const reviewer = council.members?.find((m) => m.roleInCouncil === 'REVIEWER')?.lecturer?.fullName;
                                    const conflicts = getConflictingMentors(council);

                                    return (
                                        <div key={council.id} className="council-card">
                                            {/* Council Card Header */}
                                            <div className="council-card-header">
                                                <div className="space-y-1.5">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span
                                                            className="font-bold text-teal-900 hover:text-teal-950 cursor-pointer hover:underline text-sm"
                                                            onClick={() => navigate(council.councilType === 'OUTLINE_REVIEW' ? `/admin/outline-councils/${council.id}` : `/admin/defense-councils/${council.id}`)}
                                                        >
                                                            {council.name}
                                                        </span>
                                                        <Tag color={council.councilType === 'OUTLINE_REVIEW' ? 'purple' : 'teal'} className="font-bold border border-slate-300">
                                                            {council.councilType === 'OUTLINE_REVIEW' ? 'Thẩm định Đề cương' : 'Chấm Bảo vệ'}
                                                        </Tag>
                                                        <span className={`text-[10px] px-2 py-0.5 rounded font-bold ${
                                                            isComplete ? 'bg-emerald-50 text-emerald-800 border border-emerald-300' : 'bg-rose-50 text-rose-800 border border-rose-300'
                                                        }`}>
                                                            {isComplete ? '3 Giảng viên (Chuẩn Viện)' : 'Chưa đủ 3 GV'}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center gap-3 text-xs text-slate-600 flex-wrap font-medium">
                                                        <span className="inline-flex items-center gap-1">
                                                            <CalendarOutlined className="text-slate-500" />
                                                            {council.defenseDate ? dayjs(council.defenseDate).format('DD/MM/YYYY') : 'Chưa xếp ngày'}
                                                        </span>
                                                        <span className="inline-flex items-center gap-1">
                                                            <EnvironmentOutlined className="text-slate-500" />
                                                            {council.location || 'Chưa xếp phòng'}
                                                        </span>
                                                        {conflicts.length > 0 && (
                                                            <span className="inline-flex items-center gap-1 text-amber-950 bg-amber-100 px-2 py-0.5 rounded border border-amber-300 font-bold text-xs">
                                                                <WarningOutlined className="text-amber-600" /> Có GV {conflicts.join(', ')} là GVHD của sinh viên HĐ này
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Capacity Meter */}
                                                <div className="flex flex-col items-end gap-1 min-w-[120px]">
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="text-xs text-slate-700 font-bold">Đang nhận:</span>
                                                        <strong className="text-sm font-mono text-slate-950 font-black">{assignedCount} / {maxSlots} SV</strong>
                                                    </div>
                                                    <div className="w-28 bg-slate-200 rounded-full h-2 overflow-hidden">
                                                        <div
                                                            className={`h-full rounded-full ${assignedCount >= maxSlots ? 'bg-rose-600' : 'bg-teal-700'}`}
                                                            style={{ width: `${percent}%` }}
                                                        />
                                                    </div>
                                                    <span className="text-[10px] text-slate-700 font-bold">
                                                        {assignedCount >= maxSlots ? 'Đã đủ slot' : `Còn ${maxSlots - assignedCount} chỗ`}
                                                    </span>
                                                </div>
                                            </div>

                                            {/* Jury Members Row (3 members) */}
                                            <div className="council-jury-grid">
                                                <div className="jury-cell jury-cell-chair bg-teal-50 border-1.5 border-teal-200 rounded-md p-2">
                                                    <span className="text-[10px] font-bold text-teal-900 uppercase tracking-wider">
                                                        1. Chủ tịch Hội đồng
                                                    </span>
                                                    <span className={`text-xs font-bold ${chairman ? 'text-teal-950' : 'text-slate-500 italic'}`}>
                                                        {chairman || 'Chưa phân công'}
                                                    </span>
                                                </div>
                                                <div className="jury-cell jury-cell-sec bg-blue-50 border-1.5 border-blue-200 rounded-md p-2">
                                                    <span className="text-[10px] font-bold text-blue-900 uppercase tracking-wider">
                                                        2. Thư ký Hội đồng
                                                    </span>
                                                    <span className={`text-xs font-bold ${secretary ? 'text-blue-950' : 'text-slate-500 italic'}`}>
                                                        {secretary || 'Chưa phân công'}
                                                    </span>
                                                </div>
                                                <div className="jury-cell jury-cell-rev bg-purple-50 border-1.5 border-purple-200 rounded-md p-2">
                                                    <span className="text-[10px] font-bold text-purple-900 uppercase tracking-wider">
                                                        3. Phản biện viên
                                                    </span>
                                                    <span className={`text-xs font-bold ${reviewer ? 'text-purple-950' : 'text-slate-500 italic'}`}>
                                                        {reviewer || 'Chưa phân công'}
                                                    </span>
                                                </div>
                                            </div>

                                            {/* Council Card Action Footer */}
                                            {(() => {
                                                const isCouncilLocked = isSemesterCompleted || isCouncilOutlineFinalized(council);
                                                const councilLockReason = isSemesterCompleted
                                                    ? 'Đợt đồ án đã kết thúc (Chỉ đọc)'
                                                    : 'Hội đồng đề cương đã duyệt & công bố kết quả (Đã khóa)';
                                                return (
                                                    <div className="flex items-center justify-between pt-2 border-t border-slate-200 flex-wrap gap-2">
                                                        {canManageCouncil ? (
                                                            <div className="flex items-center gap-1.5">
                                                                <Tooltip title={isCouncilLocked ? councilLockReason : ''}>
                                                                    <Button
                                                                        size="small"
                                                                        icon={<TeamOutlined />}
                                                                        onClick={() => showMemberModal(council)}
                                                                        disabled={isCouncilLocked}
                                                                    >
                                                                        Đổi thành viên HĐ
                                                                    </Button>
                                                                </Tooltip>
                                                                <Tooltip title={isCouncilLocked ? councilLockReason : !isComplete ? 'Cần đủ 3 giảng viên trước' : ''}>
                                                                    <Button
                                                                        size="small"
                                                                        type="primary"
                                                                        icon={<LinkOutlined />}
                                                                        onClick={() => showAssignModal(council)}
                                                                        disabled={!isComplete || isCouncilLocked}
                                                                    >
                                                                        Gán Sinh viên
                                                                    </Button>
                                                                </Tooltip>
                                                            </div>
                                                        ) : (
                                                            <Button
                                                                size="small"
                                                                type="primary"
                                                                ghost
                                                                icon={<EyeOutlined />}
                                                                onClick={() => navigate(council.councilType === 'OUTLINE_REVIEW' ? `/admin/outline-councils/${council.id}` : `/admin/defense-councils/${council.id}`)}
                                                            >
                                                                Xem chi tiết hội đồng
                                                            </Button>
                                                        )}

                                                        <div className="flex items-center gap-1">
                                                            {canManageCouncil && council.councilType === 'OUTLINE_REVIEW' && (
                                                                <Button
                                                                    size="small"
                                                                    icon={<UnlockOutlined />}
                                                                    onClick={() => handleOpenReopenModal(council)}
                                                                    style={{ color: '#b45309', borderColor: '#f59e0b', fontWeight: 600 }}
                                                                    title="Mở khóa kết quả (Reopen)"
                                                                    aria-label="Mở khóa kết quả hội đồng"
                                                                    disabled={isSemesterCompleted}
                                                                />
                                                            )}
                                                            <Button
                                                                size="small"
                                                                icon={<HistoryOutlined />}
                                                                onClick={() => showLogModal(council)}
                                                                title="Nhật ký thao tác"
                                                                aria-label="Xem nhật ký thao tác hội đồng"
                                                            />
                                                            {canManageCouncil && (
                                                                <>
                                                                    <Tooltip title={isCouncilLocked ? councilLockReason : 'Sửa thông tin'}>
                                                                        <Button
                                                                            size="small"
                                                                            icon={<EditOutlined />}
                                                                            onClick={() => showEditModal(council)}
                                                                            title="Sửa thông tin"
                                                                            aria-label="Sửa thông tin hội đồng"
                                                                            disabled={isCouncilLocked}
                                                                        />
                                                                    </Tooltip>
                                                                    {!isSemesterCompleted && (
                                                                        <Popconfirm
                                                                            title="Xóa hội đồng này?"
                                                                            description="Chỉ xóa được nếu hội đồng chưa có sinh viên nào."
                                                                            onConfirm={() => handleDeleteCouncil(council.id)}
                                                                            okText="Xóa"
                                                                            cancelText="Hủy"
                                                                            okButtonProps={{ danger: true }}
                                                                            disabled={assignedCount > 0 || isCouncilLocked}
                                                                        >
                                                                            <Button
                                                                                size="small"
                                                                                danger
                                                                                icon={<DeleteOutlined />}
                                                                                disabled={assignedCount > 0 || isCouncilLocked}
                                                                                title={isCouncilLocked ? councilLockReason : 'Xóa hội đồng'}
                                                                                aria-label="Xóa hội đồng"
                                                                            />
                                                                        </Popconfirm>
                                                                    )}
                                                                </>
                                                            )}
                                                        </div>
                                                    </div>
                                                );
                                            })()}
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>
                </div>
            ) : (
                /* View Mode 2: TABLE VIEW */
                <div className="bg-white rounded-lg border border-slate-300 shadow-sm overflow-hidden">
                    <Table
                        dataSource={filteredCouncils}
                        columns={columns}
                        pagination={{ pageSize: 10, showSizeChanger: true }}
                        rowKey="id"
                        loading={loading}
                        scroll={{ x: 'max-content' }}
                        size="middle"
                        locale={{
                            emptyText: (
                                <div className="py-12 text-center text-slate-500 font-medium">
                                    <TeamOutlined className="text-4xl mb-2 text-slate-400 block" />
                                    Chưa có hội đồng nào được tạo trong đợt này.
                                </div>
                            ),
                        }}
                    />
                </div>
            )}

            {/* Modal Tạo/Sửa Hội đồng */}
            <Modal
                title={editingCouncil ? 'Chỉnh sửa thông tin hội đồng' : 'Tạo hội đồng mới'}
                open={isCouncilModalVisible}
                onOk={handleSaveCouncil}
                onCancel={() => setIsCouncilModalVisible(false)}
                confirmLoading={submitLoading}
                width={650}
                destroyOnHidden
            >
                <QueryPanel query={lecturersQuery}>
                <Form form={councilForm} layout="vertical" style={{ marginTop: 16 }}>
                    <div className="grid grid-cols-6 gap-4">
                        <div className="col-span-4">
                            <Form.Item name="name" label="Tên hội đồng" rules={[{ required: true, message: 'Nhập tên hội đồng' }]}>
                                <Input placeholder="VD: Hội đồng KTPM - 01" />
                            </Form.Item>
                        </div>
                        <div className="col-span-2">
                            <Form.Item name="councilType" label="Loại hội đồng" rules={[{ required: true, message: 'Chọn loại hội đồng' }]}>
                                <Select
                                    options={[
                                        ...(canManageDefense ? [{ label: 'Hội đồng chấm bảo vệ', value: 'DEFENSE_COUNCIL' }] : []),
                                        ...(canManageOutline ? [{ label: 'Hội đồng thẩm định đề cương', value: 'OUTLINE_REVIEW' }] : []),
                                    ]}
                                />
                            </Form.Item>
                        </div>
                        <div className="col-span-3">
                            <Form.Item
                                name="location"
                                label="Phòng họp / Phòng bảo vệ"
                                rules={[{ required: true, whitespace: true, message: 'Vui lòng nhập phòng họp / phòng bảo vệ' }]}
                            >
                                <Input placeholder="VD: P.301, Tòa C" />
                            </Form.Item>
                        </div>
                        <div className="col-span-3">
                            <Form.Item
                                name="defenseDate"
                                label="Ngày tổ chức"
                                rules={[{ required: true, message: 'Vui lòng chọn ngày tổ chức' }]}
                            >
                                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
                            </Form.Item>
                        </div>
                    </div>
                </Form>
            </QueryPanel>
            </Modal>

            {/* Modal Phân công 3 Thành viên */}
            <Modal
                title={`Phân công 3 Thành viên - ${memberCouncil?.name || ''}`}
                open={isMemberModalVisible}
                onOk={handleSaveMembers}
                onCancel={() => setIsMemberModalVisible(false)}
                confirmLoading={submitLoading}
                width={720}
                destroyOnHidden
            >
                <QueryPanel query={lecturersQuery}>
                <p className="text-xs text-slate-500 mb-4">
                    Hội đồng theo quy chế gồm 3 giảng viên độc lập (Chủ tịch, Thư ký, Phản biện). Không được trùng lặp.
                </p>
                <Form form={memberForm} layout="vertical">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="bg-teal-50/70 p-2.5 rounded-lg border border-teal-200">
                            <Form.Item name="chairman" label={<span className="text-teal-900 font-bold">1. Chủ tịch HĐ</span>} rules={[{ required: true, message: 'Chọn chủ tịch' }]} className="mb-0">
                                <Select showSearch placeholder="Chọn giảng viên" optionFilterProp="label" options={lecturerOptions} />
                            </Form.Item>
                        </div>
                        <div className="bg-blue-50/70 p-2.5 rounded-lg border border-blue-200">
                            <Form.Item name="secretary" label={<span className="text-blue-900 font-bold">2. Thư ký HĐ</span>} rules={[{ required: true, message: 'Chọn thư ký' }]} className="mb-0">
                                <Select showSearch placeholder="Chọn giảng viên" optionFilterProp="label" options={lecturerOptions} />
                            </Form.Item>
                        </div>
                        <div className="bg-purple-50/70 p-2.5 rounded-lg border border-purple-200">
                            <Form.Item name="reviewer" label={<span className="text-purple-900 font-bold">3. Phản biện HĐ</span>} rules={[{ required: true, message: 'Chọn phản biện' }]} className="mb-0">
                                <Select showSearch placeholder="Chọn giảng viên" optionFilterProp="label" options={lecturerOptions} />
                            </Form.Item>
                        </div>
                    </div>
                </Form>
            </QueryPanel>
            </Modal>

            {/* Modal Gán Sinh viên */}
            <Modal
                title={`Phân công SV vào ${assigningCouncil?.councilType === 'OUTLINE_REVIEW' ? 'HĐ Thẩm định đề cương' : 'HĐ Chấm bảo vệ'} "${assigningCouncil?.name || ''}"`}
                open={isAssignModalVisible}
                onOk={handleAssignRegistrations}
                onCancel={() => setIsAssignModalVisible(false)}
                confirmLoading={submitLoading}
                width={700}
                destroyOnHidden
            >
                <QueryPanel query={unassignedQuery}>
                <div className="mb-4">
                    <p className="text-sm text-slate-700 font-medium">
                        Chọn sinh viên để phân công vào {assigningCouncil?.councilType === 'OUTLINE_REVIEW' ? 'Hội đồng thẩm định đề cương' : 'Hội đồng chấm bảo vệ khóa luận'}.
                    </p>
                    <p className="text-xs text-slate-500 font-medium mt-1">
                        (Chỉ hiển thị sinh viên chưa được phân công vào hội đồng loại này trong học kỳ)
                    </p>
                </div>
                <Select
                    mode="multiple"
                    style={{ width: '100%' }}
                    placeholder="Chọn sinh viên..."
                    value={selectedRegistrationsToAssign}
                    onChange={setSelectedRegistrationsToAssign}
                    optionLabelProp="label"
                    optionFilterProp="label"
                    loading={loading}
                    listHeight={200}
                    placement="topLeft"
                    getPopupContainer={(triggerNode) => triggerNode.parentElement}
                    options={unassignedRegistrationOptions}
                    optionRender={(option) => option.data.desc}
                />
            </QueryPanel>
            </Modal>

            {/* Modal Danh sách Sinh viên trong HĐ */}
            <Modal
                title={`Danh sách sinh viên - ${detailCouncil?.name || ''} (${detailCouncil?.councilType === 'OUTLINE_REVIEW' ? 'Thẩm định đề cương' : 'Chấm bảo vệ'})`}
                open={isDetailModalVisible}
                onCancel={() => setIsDetailModalVisible(false)}
                footer={null}
                width={760}
                destroyOnHidden
            >
                <QueryPanel query={detailQuery}>
                <List
                    dataSource={detailCouncil?.registrations || []}
                    locale={{ emptyText: 'Chưa có sinh viên được phân công vào hội đồng này.' }}
                    renderItem={(registration) => (
                        <List.Item
                            actions={[
                                (() => {
                                    const hasDefenseScore = Boolean(registration.defenseResult || (registration.defenseMemberScores && registration.defenseMemberScores.length > 0));
                                    const isDefended = ['DEFENDED', 'DEFENSE_PASSED', 'DEFENSE_FAILED', 'COMPLETED'].includes(registration.status);
                                    const hasOutlineEval = Boolean(registration.bM01Evaluations?.length || registration.outlineEvaluation);
                                    const isGradedOrEvaluated = detailCouncil?.councilType === 'DEFENSE_COUNCIL'
                                        ? (hasDefenseScore || isDefended)
                                        : hasOutlineEval;
                                    const isRemoveDisabled = isSemesterCompleted || isGradedOrEvaluated;
                                    const tooltipMsg = isSemesterCompleted
                                        ? 'Đợt đồ án đã kết thúc (Chỉ đọc)'
                                        : isGradedOrEvaluated
                                            ? 'Sinh viên đã có điểm hoặc đã được hội đồng thẩm định'
                                            : 'Gỡ sinh viên khỏi hội đồng';

                                    if (isRemoveDisabled) {
                                        return (
                                            <Tooltip key="remove-disabled" title={tooltipMsg}>
                                                <Button size="small" danger disabled>Gỡ</Button>
                                            </Tooltip>
                                        );
                                    }

                                    return (
                                        <Popconfirm
                                            key="remove"
                                            title="Gỡ sinh viên khỏi hội đồng?"
                                            onConfirm={() => handleRemoveRegistration(detailCouncil.id, registration.id)}
                                            okText="Gỡ"
                                            cancelText="Hủy"
                                            okButtonProps={{ danger: true }}
                                        >
                                            <Button size="small" danger>Gỡ</Button>
                                        </Popconfirm>
                                    );
                                })(),
                            ]}
                        >
                            <List.Item.Meta
                                avatar={
                                    <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-800 flex items-center justify-center font-bold text-xs">
                                        {registration.student?.fullName?.[0]?.toUpperCase()}
                                    </div>
                                }
                                title={
                                    <span className="font-bold text-slate-900">
                                        {registration.student?.fullName || 'N/A'}
                                        <span className="text-slate-600 font-medium font-mono ml-2">({registration.student?.code || 'N/A'})</span>
                                    </span>
                                }
                                description={<span className="text-xs text-slate-500">{registration.adjustedTitle || registration.topic?.title || 'Không có đề tài'}</span>}
                            />
                        </List.Item>
                    )}
                />
            </QueryPanel>
            </Modal>

            {/* Modal Lịch sử thao tác */}
            <CouncilAuditLogModal
                open={isLogModalVisible}
                onCancel={() => setIsLogModalVisible(false)}
                council={logCouncil}
                logs={councilLogs}
            />

            {/* Modal Mở khóa kết quả (Reopen) cho HĐ Đề cương */}
            <Modal
                title={
                    <div className="flex items-center gap-2 text-amber-600">
                        <UnlockOutlined />
                        <span>Mở khóa kết quả Hội đồng Đề cương</span>
                    </div>
                }
                open={isReopenModalVisible}
                onCancel={() => {
                    if (!reopenLoading) {
                        setIsReopenModalVisible(false);
                        setReopeningCouncil(null);
                        setReopenBlockingList(null);
                        setReopenError(null);
                    }
                }}
                onOk={handleConfirmReopen}
                okText="Xác nhận mở khóa"
                okButtonProps={{ danger: true, loading: reopenLoading }}
                cancelButtonProps={{ disabled: reopenLoading }}
                destroyOnHidden
            >
                <div className="space-y-4 py-2">
                    <p className="text-sm text-slate-700">
                        Hội đồng: <strong>{reopeningCouncil?.name}</strong>
                    </p>
                    <div className="text-xs text-amber-900 bg-amber-50 p-2.5 rounded border border-amber-200 flex items-start gap-2">
                        <WarningOutlined className="text-amber-600 mt-0.5 flex-shrink-0" />
                        <span>Thao tác mở khóa sẽ hủy hiệu lực của bản công bố kết quả hiện tại và chuyển hội đồng về trạng thái Nháp (DRAFT) để Thư ký và Chủ tịch có thể cập nhật kết quả đánh giá.</span>
                    </div>

                    {reopenError && (
                        <Alert
                            type="error"
                            showIcon
                            title="Không thể mở khóa kết quả"
                            description={
                                <div className="mt-1 space-y-2">
                                    <div>{reopenError}</div>
                                    {reopenBlockingList && reopenBlockingList.length > 0 && (
                                        <div>
                                            <div className="font-semibold text-xs text-rose-800 mb-1">
                                                Danh sách sinh viên gây chặn (đã phát sinh Đơn đăng ký đề tài ĐATN / tiến độ kế tiếp):
                                            </div>
                                            <ul className="list-disc pl-5 text-xs text-rose-700 space-y-1">
                                                {reopenBlockingList.map((item, idx) => (
                                                    <li key={item.registrationId || idx}>
                                                        <strong>{item.studentName}</strong> (Mã ĐK: #{item.registrationId}) - Trạng thái: <Tag color="volcano">{item.bm02Status}</Tag>
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    )}
                                </div>
                            }
                        />
                    )}

                    <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Lý do mở khóa <span className="text-rose-500">*</span>
                        </label>
                        <Input.TextArea
                            rows={3}
                            placeholder="Nhập lý do cần mở khóa kết quả (bắt buộc, ví dụ: Nhập nhầm kết quả đánh giá, Phúc tra theo yêu cầu...)"
                            value={reopenReason}
                            onChange={(e) => setReopenReason(e.target.value)}
                            maxLength={500}
                            showCount
                        />
                    </div>
                </div>
            </Modal>

            {/* Modal Xem trước Phân công Tự động HĐ Đề cương (BM01) */}
            <Modal
                title={
                    <div className="flex items-center gap-2">
                        <RobotOutlined className="text-teal-700 text-lg" />
                        <span className="font-bold text-slate-800 text-base">Xem trước Phân công Tự động HĐ Đề cương đề tài ĐATN</span>
                    </div>
                }
                open={isPreviewModalVisible}
                onCancel={() => setIsPreviewModalVisible(false)}
                width={900}
                footer={[
                    <Button key="cancel" onClick={() => setIsPreviewModalVisible(false)} disabled={previewConfirmLoading}>
                        Hủy bỏ
                    </Button>,
                    <Button
                        key="confirm"
                        type="primary"
                        loading={previewConfirmLoading}
                        disabled={previewProposedCouncils.some((c) => {
                            const memberIds = (c.members || []).map((m) => m.lecturerId).filter(Boolean);
                            return memberIds.length !== 3 || new Set(memberIds).size !== 3;
                        })}
                        onClick={handleConfirmAutoAssignOutline}
                        className="bg-teal-700 hover:bg-teal-800"
                    >
                        Xác nhận tạo {previewProposedCouncils.length} Hội đồng
                    </Button>,
                ]}
            >
                <div className="space-y-4 py-2 max-h-[70vh] overflow-y-auto pr-1">
                    {previewWarnings.length > 0 && (
                        <Alert
                            type="warning"
                            showIcon
                            title="Lưu ý hệ thống"
                            description={
                                <ul className="list-disc pl-4 text-xs space-y-1">
                                    {previewWarnings.map((w, idx) => (
                                        <li key={idx}>{w}</li>
                                    ))}
                                </ul>
                            }
                        />
                    )}

                    <div className="text-xs text-slate-700 bg-slate-100 p-3 rounded-lg border border-slate-300 flex items-center justify-between flex-wrap gap-2">
                        <div>
                            <span>
                                Dự kiến tạo: <strong className="text-teal-900 font-bold">{previewProposedCouncils.length}</strong> hội đồng | Tổng sinh viên: <strong className="text-teal-900 font-bold">{previewProposedCouncils.reduce((sum, c) => sum + (c.registrations?.length || 0), 0)}</strong> SV | Quy mô mục tiêu: <strong className="text-teal-900 font-bold">{outlineTargetSize} SV/HĐ</strong>
                            </span>
                            {previewSkippedStudents.length > 0 && (
                                <span className="text-amber-900 font-bold bg-amber-100 px-2 py-0.5 rounded border border-amber-300 ml-2">
                                    Bỏ qua: {previewSkippedStudents.length} SV chưa đủ điều kiện
                                </span>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-700 text-xs">Đổi quy mô:</span>
                            <InputNumber
                                min={1}
                                max={30}
                                size="small"
                                value={outlineTargetSize}
                                onChange={handleTargetSizeChange}
                                className="w-16 font-bold"
                            />
                            <Button
                                size="small"
                                icon={<ReloadOutlined />}
                                onClick={() => handleAutoAssignOutline(outlineTargetSize)}
                                loading={submitLoading}
                            >
                                Tạo lại
                            </Button>
                        </div>
                    </div>

                    {previewProposedCouncils.map((council, idx) => {
                        const isExpanded = expandedCouncilIds.has(council.tempId);
                        const excludedIds = new Set((council.excludedMentors || []).map((m) => m.id));
                        const memberIds = (council.members || []).map((m) => m.lecturerId).filter(Boolean);
                        const isDuplicate = memberIds.length !== 3 || new Set(memberIds).size !== 3;

                        // Live conflict check
                        const liveConflicts = [];
                        (council.members || []).forEach((m) => {
                            if (m.lecturerId && excludedIds.has(m.lecturerId)) {
                                const mentorObj = (council.excludedMentors || []).find((em) => em.id === m.lecturerId);
                                liveConflicts.push(mentorObj?.fullName || m.lecturerName || `GV #${m.lecturerId}`);
                            }
                        });

                        const chairman = council.members?.find((m) => m.roleInCouncil === 'CHAIRMAN');
                        const secretary = council.members?.find((m) => m.roleInCouncil === 'SECRETARY');
                        const reviewer = council.members?.find((m) => m.roleInCouncil === 'REVIEWER');

                        return (
                            <div key={council.tempId || idx} className="border-1.5 border-slate-300 rounded-xl p-4 bg-white shadow-xs space-y-3">
                                {/* Header */}
                                <div className="flex items-center justify-between flex-wrap gap-2">
                                    <div className="space-y-0.5">
                                        <div className="flex items-center gap-2">
                                            <span className="font-bold text-teal-950 text-sm">{council.name}</span>
                                            <Tag color="purple" className="text-xs font-bold border border-purple-300">
                                                {council.registrations?.length || 0} sinh viên
                                            </Tag>
                                        </div>
                                        {council.excludedMentors?.length > 0 && (
                                            <div className="text-[11px] text-slate-600 font-medium">
                                                GVHD của SV: <span className="font-bold text-slate-900">{council.excludedMentors.map((m) => m.fullName).join(', ')}</span>
                                            </div>
                                        )}
                                    </div>

                                    <Button
                                        size="small"
                                        type="dashed"
                                        icon={isExpanded ? <UpOutlined /> : <DownOutlined />}
                                        onClick={() => handleToggleExpandCouncil(council.tempId)}
                                        className="text-xs font-semibold"
                                    >
                                        {isExpanded
                                            ? `Ẩn SV (${council.registrations?.length || 0})`
                                            : `Xem SV (${council.registrations?.length || 0})`}
                                    </Button>
                                </div>

                                {/* Expandable student list table */}
                                {isExpanded && (
                                    <div className="border border-slate-300 rounded-lg overflow-hidden my-2">
                                        <Table
                                            size="small"
                                            pagination={false}
                                            dataSource={council.registrations || []}
                                            rowKey="id"
                                            scroll={{ x: 'max-content' }}
                                            columns={[
                                                {
                                                    title: 'STT',
                                                    key: 'stt',
                                                    width: 50,
                                                    align: 'center',
                                                    render: (_, __, i) => <span className="font-bold text-slate-700">{i + 1}</span>,
                                                },
                                                {
                                                    title: 'MSSV',
                                                    dataIndex: 'studentCode',
                                                    key: 'studentCode',
                                                    width: 110,
                                                    render: (val, r) => (
                                                        <span className="font-mono font-bold text-teal-900 bg-teal-50 px-1.5 py-0.5 rounded border border-teal-200">
                                                            {val || r.student?.code || '—'}
                                                        </span>
                                                    ),
                                                },
                                                {
                                                    title: 'Họ và tên',
                                                    dataIndex: 'studentName',
                                                    key: 'studentName',
                                                    width: 160,
                                                    render: (val, r) => (
                                                        <span className="font-bold text-slate-900">
                                                            {val || r.student?.fullName || '—'}
                                                        </span>
                                                    ),
                                                },
                                                {
                                                    title: 'Tên đề tài',
                                                    dataIndex: 'topicTitle',
                                                    key: 'topicTitle',
                                                    render: (val, r) => (
                                                        <span className="font-medium text-slate-800">
                                                            {val || r.topic?.title || '—'}
                                                        </span>
                                                    ),
                                                },
                                                {
                                                    title: 'Giảng viên HD',
                                                    dataIndex: 'mentorName',
                                                    key: 'mentorName',
                                                    width: 160,
                                                    render: (val, r) => (
                                                        <span className="font-medium text-slate-700">
                                                            {val || r.topic?.mentor?.fullName || r.topic?.lecturer?.fullName || '—'}
                                                        </span>
                                                    ),
                                                },
                                            ]}
                                        />
                                    </div>
                                )}

                                {/* 3 Select inputs for CHAIRMAN, SECRETARY, REVIEWER */}
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-200">
                                    <div className="bg-teal-50/70 p-2.5 rounded-lg border border-teal-200">
                                        <label className="block text-[11px] font-bold text-teal-900 uppercase tracking-wider mb-1">
                                            1. Chủ tịch Hội đồng
                                        </label>
                                        <Select
                                            size="small"
                                            className="w-full"
                                            placeholder="Chọn Chủ tịch"
                                            value={chairman?.lecturerId}
                                            onChange={(val) => handlePreviewMemberChange(idx, 'CHAIRMAN', val)}
                                            showSearch
                                            optionFilterProp="label"
                                            options={lecturers.map((l) => ({
                                                value: l.id,
                                                label: `${l.fullName} (${l.code || l.email || ''})`,
                                            }))}
                                        />
                                    </div>

                                    <div className="bg-blue-50/70 p-2.5 rounded-lg border border-blue-200">
                                        <label className="block text-[11px] font-bold text-blue-900 uppercase tracking-wider mb-1">
                                            2. Thư ký Hội đồng
                                        </label>
                                        <Select
                                            size="small"
                                            className="w-full"
                                            placeholder="Chọn Thư ký"
                                            value={secretary?.lecturerId}
                                            onChange={(val) => handlePreviewMemberChange(idx, 'SECRETARY', val)}
                                            showSearch
                                            optionFilterProp="label"
                                            options={lecturers.map((l) => ({
                                                value: l.id,
                                                label: `${l.fullName} (${l.code || l.email || ''})`,
                                            }))}
                                        />
                                    </div>

                                    <div className="bg-purple-50/70 p-2.5 rounded-lg border border-purple-200">
                                        <label className="block text-[11px] font-bold text-purple-900 uppercase tracking-wider mb-1">
                                            3. Phản biện viên
                                        </label>
                                        <Select
                                            size="small"
                                            className="w-full"
                                            placeholder="Chọn Phản biện viên"
                                            value={reviewer?.lecturerId}
                                            onChange={(val) => handlePreviewMemberChange(idx, 'REVIEWER', val)}
                                            showSearch
                                            optionFilterProp="label"
                                            options={lecturers.map((l) => ({
                                                value: l.id,
                                                label: `${l.fullName} (${l.code || l.email || ''})`,
                                            }))}
                                        />
                                    </div>
                                </div>

                                {/* Inline duplicate lecturer warning */}
                                {isDuplicate && (
                                    <div className="text-rose-900 bg-rose-100 px-3 py-2 rounded-md border border-rose-300 text-xs font-bold flex items-center gap-1.5">
                                        <ExclamationCircleOutlined className="text-rose-600" />
                                        <span>Mỗi hội đồng phải có đúng 3 giảng viên khác nhau (Chủ tịch, Thư ký, Phản biện viên).</span>
                                    </div>
                                )}

                                {/* Live Conflict Warning */}
                                {liveConflicts.length > 0 && (
                                    <div className="text-amber-950 bg-amber-100 px-3 py-2 rounded-md border border-amber-300 text-xs font-bold flex items-center gap-1.5">
                                        <WarningOutlined className="text-amber-600" />
                                        <span>Có GV {liveConflicts.join(', ')} là GVHD của sinh viên HĐ này</span>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            </Modal>

            {/* Modal Cấu hình & Xem trước Phân công Hội đồng Bảo vệ */}
            <Modal
                title={
                    <div className="flex items-center gap-2">
                        <RobotOutlined className="text-teal-700 text-lg" />
                        <span className="font-bold text-slate-800 text-base">
                            Lập & Xem trước Phương án Phân công Hội đồng Bảo vệ
                        </span>
                    </div>
                }
                open={isDefensePreviewModalVisible}
                onCancel={() => setIsDefensePreviewModalVisible(false)}
                width={1050}
                footer={[
                    <Button key="close" onClick={() => setIsDefensePreviewModalVisible(false)}>
                        Đóng
                    </Button>,
                ]}
            >
                <div className="space-y-5 py-2 max-h-[75vh] overflow-y-auto pr-1">
                    {/* Form cấu hình xem trước */}
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                        <h4 className="text-sm font-bold text-slate-800 mb-3">
                            Cấu hình thông số phân công bảo vệ
                        </h4>
                        <Form
                            form={defenseForm}
                            layout="vertical"
                            className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                        >
                            <Form.Item
                                name="defenseDate"
                                label="Ngày bảo vệ"
                                rules={[{ required: true, message: 'Vui lòng chọn ngày bảo vệ' }]}
                            >
                                <DatePicker
                                    format="DD/MM/YYYY"
                                    className="w-full"
                                    placeholder="Chọn ngày bảo vệ"
                                />
                            </Form.Item>

                            <Form.Item
                                name="rooms"
                                label="Danh sách phòng khả dụng"
                                rules={[{ required: true, message: 'Vui lòng nhập ít nhất 1 phòng' }]}
                                tooltip="Phân cách bởi dấu phẩy, chấm phẩy hoặc xuống dòng (VD: P.301, P.302, P.303)"
                            >
                                <Input
                                    placeholder="Ví dụ: P.301, P.302, P.303"
                                    className="w-full"
                                />
                            </Form.Item>

                            <Form.Item
                                name="targetSize"
                                label="Quy mô mục tiêu (SV/HĐ)"
                                rules={[{ required: true, message: 'Vui lòng nhập quy mô' }]}
                                extra={
                                    <div className="text-xs text-slate-500 mt-1">
                                        Ước tính cần lập ~{Math.ceil((candidateStats.unassigned || 0) / (defenseTargetSize || 22))} hội đồng ({candidateStats.unassigned || 0} sinh viên còn cần xếp).
                                    </div>
                                }
                            >
                                <div className="flex items-center gap-2">
                                    <InputNumber
                                        min={1}
                                        max={30}
                                        className="w-full"
                                        placeholder="Mặc định 22"
                                    />
                                    <Button
                                        type="primary"
                                        icon={<EyeOutlined />}
                                        onClick={handleFetchDefensePreview}
                                        loading={defensePreviewLoading}
                                        className="bg-teal-700 hover:bg-teal-800 shrink-0"
                                    >
                                        Xem trước phương án
                                    </Button>
                                </div>
                            </Form.Item>
                        </Form>
                    </div>

                    {/* Defense Assignment Preview Component */}
                    {defensePreviewData && (
                        <DefenseAssignmentPreview
                            previewData={defensePreviewData}
                            semesterId={selectedSemester}
                            onConfirmSuccess={handleDefenseConfirmSuccess}
                            onRegeneratePreview={handleFetchDefensePreview}
                            loading={defensePreviewLoading}
                        />
                    )}
                </div>
            </Modal>

            {/* Modal: Sinh viên chưa đủ điều kiện & hồ sơ còn thiếu */}
            <Modal
                title="Sinh viên chưa đủ điều kiện & hồ sơ còn thiếu"
                open={missingModalOpen}
                onCancel={() => setMissingModalOpen(false)}
                width={960}
                footer={[
                    <Button key="close" onClick={() => setMissingModalOpen(false)}>
                        Đóng
                    </Button>,
                ]}
            >
                <Table
                    dataSource={ineligibleCandidates}
                    rowKey="id"
                    size="small"
                    scroll={{ x: 'max-content' }}
                    pagination={{ pageSize: 10, showSizeChanger: false }}
                    columns={[
                        {
                            title: 'MSSV & Họ tên',
                            key: 'student',
                            width: 200,
                            render: (_, record) => (
                                <div>
                                    <div className="font-semibold text-slate-900 text-xs">
                                        {record.student?.fullName || 'N/A'}
                                    </div>
                                    <div className="font-mono text-[11px] text-slate-500">
                                        {record.student?.code || 'N/A'}
                                    </div>
                                </div>
                            ),
                        },
                        {
                            title: 'Đề tài',
                            key: 'topic',
                            render: (_, record) => (
                                <span className="text-xs text-slate-700 line-clamp-2">
                                    {record.adjustedTitle || record.topic?.title || 'Chưa có tên đề tài'}
                                </span>
                            ),
                        },
                        {
                            title: 'GVHD',
                            key: 'mentor',
                            width: 160,
                            render: (_, record) => (
                                <span className="text-xs text-slate-700">
                                    {record.topic?.mentor?.fullName || record.topic?.lecturer?.fullName || 'Chưa phân công'}
                                </span>
                            ),
                        },
                        {
                            title: 'Trạng thái hiện tại',
                            key: 'status',
                            width: 150,
                            render: (_, record) => (
                                <Tag className="m-0 text-xs">
                                    {REGISTRATION_STATUS_LABELS[record.status] || record.status}
                                </Tag>
                            ),
                        },
                        {
                            title: 'Đang thiếu gì',
                            key: 'missing',
                            width: 260,
                            render: (_, record) => {
                                const primary = record.missingInfo?.primaryMissing;
                                if (!primary) {
                                    return <span className="text-xs text-slate-400">Chưa rõ</span>;
                                }
                                return (
                                    <div className="space-y-1">
                                        <Tag color={primary.severity === 'error' ? 'error' : 'warning'} className="m-0 text-xs font-medium">
                                            {primary.label}
                                        </Tag>
                                        {primary.detail && (
                                            <div className="text-[11px] text-slate-500 leading-snug">
                                                {primary.detail}
                                            </div>
                                        )}
                                    </div>
                                );
                            },
                        },
                    ]}
                />
            </Modal>
            <EligibleDefenseListModal
                open={eligibleListModalOpen}
                semesterId={selectedSemester}
                onClose={() => setEligibleListModalOpen(false)}
                canPublish={canManageDefense && !isEligiblePublished && !isSemesterCompleted}
                onPublished={() => {
                    semestersQuery.refetch();
                    councilsQuery.refetch();
                    registrationsQuery.refetch();
                }}
            />
        </div>
    );
}

export default CouncilAssignmentPage;
