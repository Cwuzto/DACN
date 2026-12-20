import { useCouncilDetail, useCouncilLogs, useCouncilAdjustments, useCouncilLecturers, useCouncilMutation } from '../../queries/councilQueries';
import { useArchives } from '../../queries/oversightQueries';

import { usePeriodRegistrations } from '../../queries/periodQueries';
import { queryKeys } from '../../query/queryKeys';
import QueryPanel from '../../components/common/QueryPanel';
import { getStatusTagConfig } from '../../components/common/statusMap';
import AuthorizedAction from '../../components/common/AuthorizedAction';
import { canPerformFeatureAction, getEffectivePermissions } from '../../auth/policyEvaluator';
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
    Alert,
    Avatar,
    Button,
    Card,
    DatePicker,
    Empty,
    Form,
    Input,
    Modal,
    Popconfirm,
    Progress,
    Select,
    Space,
    Spin,
    Table,
    Tag,
    Tooltip,
    message,
} from 'antd';
import {
    ArrowLeftOutlined,
    ArrowRightOutlined,
    EditOutlined,
    ReloadOutlined,
    TeamOutlined,
    UserAddOutlined,
    UnlockOutlined,
    UserOutlined,
    CalendarOutlined,
    EnvironmentOutlined,
    CheckCircleOutlined,
    ExclamationCircleOutlined,
    SearchOutlined,
    HistoryOutlined,
    SwapOutlined,
    WarningOutlined,
    ClockCircleOutlined,
    FileZipOutlined,
    FileExcelOutlined,
    FileTextOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import CouncilAuditLogModal from '../../components/admin/CouncilAuditLogModal';
import ArchivalCrossCheckModal from '../../components/admin/ArchivalCrossCheckModal';
import ClearanceCertificateModal from '../../components/forms/ClearanceCertificateModal';
import ArchiveDetailDrawer from '../../components/archive/ArchiveDetailDrawer';
import ArchiveBulkExportModal from '../../components/archive/ArchiveBulkExportModal';
import CouncilMinutesModal from '../../components/council/CouncilMinutesModal';
import { ARCHIVE_STATUS_TAG_MAP, resolveArchiveStatusKey } from '../../components/archive/archiveConstants';
import archiveService from '../../services/archiveService';
import councilService from '../../services/councilService';
import reportService from '../../services/reportService';
import aiService from '../../services/aiService';

import useAuthStore from '../../stores/authStore';

const EMPTY_LIST = [];

export default function CouncilDetailPage({ forcedCouncilType }) {
    const { id } = useParams();
    const navigate = useNavigate();
    const user = useAuthStore((state) => state.user);

    const canManageOutline = canPerformFeatureAction(user, 'outline-councils', 'manage');
    const canManageDefense = canPerformFeatureAction(user, 'defense-councils', 'manage');
    const scope = queryKeys.scope(user);
    const councilQuery = useCouncilDetail(scope, id);
    const council = councilQuery.data;
    const loading = councilQuery.isPending;
    const lecturersQuery = useCouncilLecturers(scope);
    const lecturers = lecturersQuery.data || EMPTY_LIST;
    const councilMutation = useCouncilMutation(scope, council?.semesterId);
    const effectiveCouncilType = forcedCouncilType || council?.councilType || 'DEFENSE_COUNCIL';
    const canManageCouncil = effectiveCouncilType === 'OUTLINE_REVIEW' ? canManageOutline : canManageDefense;

    const effectivePerms = useMemo(
        () => getEffectivePermissions(user, { semesterId: council?.semesterId }),
        [user, council?.semesterId],
    );
    const canViewCouncilArchives = useMemo(
        () => [
            'FINAL_DOCUMENT_REVIEW',
            'ARCHIVE_ACADEMIC_AFFAIRS_REVIEW',
            'ARCHIVE_WINDOW_MANAGE',
            'ARCHIVE_EXPORT',
            'CLEARANCE_CERTIFICATE_SIGN',
            'VIEW_PROJECT_OVERSIGHT',
            'PROJECT_OVERSIGHT_MANAGE',
        ].some((perm) => effectivePerms.has(perm)),
        [effectivePerms],
    );
    const archivePermissions = useMemo(() => ({
        canReviewAcademicAffairs: effectivePerms.has('ARCHIVE_ACADEMIC_AFFAIRS_REVIEW'),
        canManageArchiveWindow: effectivePerms.has('ARCHIVE_WINDOW_MANAGE'),
        canSignCertificate: effectivePerms.has('CLEARANCE_CERTIFICATE_SIGN'),
        canExport: effectivePerms.has('ARCHIVE_EXPORT'),
    }), [effectivePerms]);

    const [archiveDrawerRegId, setArchiveDrawerRegId] = useState(null);
    const [bulkExportModalOpen, setBulkExportModalOpen] = useState(false);
    const [crossCheckModalOpen, setCrossCheckModalOpen] = useState(false);
    const [crossCheckLoading, setCrossCheckLoading] = useState(false);
    const [crossCheckData, setCrossCheckData] = useState(null);
    const [certModalOpen, setCertModalOpen] = useState(false);
    const [certificateData, setCertificateData] = useState(null);

    const [searchText, setSearchText] = useState('');

    // Modals
    const [isEditModalVisible, setIsEditModalVisible] = useState(false);
    const [isMemberModalVisible, setIsMemberModalVisible] = useState(false);
    const [isAssignModalVisible, setIsAssignModalVisible] = useState(false);
    const [isReopenModalVisible, setIsReopenModalVisible] = useState(false);
    const [isLogModalVisible, setIsLogModalVisible] = useState(false);

    const [submitLoading, setSubmitLoading] = useState(false);
    const [councilForm] = Form.useForm();
    const [memberForm] = Form.useForm();

    // Assign Student state
    const [selectedRegistrationsToAssign, setSelectedRegistrationsToAssign] = useState([]);

    // Reopen state
    const [reopenReason, setReopenReason] = useState('');
    const [reopenLoading, setReopenLoading] = useState(false);
    const [reopenBlockingList, setReopenBlockingList] = useState(null);
    const [reopenError, setReopenError] = useState(null);

    // Adjust schedule modal state
    const [isAdjustModalVisible, setIsAdjustModalVisible] = useState(false);
    const [adjustingReg, setAdjustingReg] = useState(null);
    const [newShift, setNewShift] = useState('MORNING');
    const [newOrderInShift, setNewOrderInShift] = useState(1);
    const [adjustReason, setAdjustReason] = useState('');

    // Schedule adjustment logs modal state
    const [isAdjustmentsModalVisible, setIsAdjustmentsModalVisible] = useState(false);

    // Replace member modal state
    const [isReplaceMemberModalVisible, setIsReplaceMemberModalVisible] = useState(false);
    const [replacingMember, setReplacingMember] = useState(null);
    const [newLecturerId, setNewLecturerId] = useState(null);
    const [replaceReason, setReplaceReason] = useState('');
    const [confirmLockedSheetOverride, setConfirmLockedSheetOverride] = useState(false);

    const logsQuery = useCouncilLogs(scope, id, isLogModalVisible);
    const councilLogs = logsQuery.data;
    const adjustmentsQuery = useCouncilAdjustments(scope, id, isAdjustmentsModalVisible);
    const defenseScheduleAdjustmentLogs = adjustmentsQuery.data || EMPTY_LIST;
    const loadingAdjustments = adjustmentsQuery.isFetching;
    const unassignedQuery = usePeriodRegistrations(scope, { semesterId: council?.semesterId, unassignedCouncilOnly: true, councilType: council?.councilType, scope: 'institute' }, isAssignModalVisible && Boolean(council?.semesterId));
    const unassignedRegistrations = unassignedQuery.data || EMPTY_LIST;
    const loadingUnassigned = unassignedQuery.isFetching;

    const isAssignmentConfirmed = Boolean(council?.assignmentConfirmedAt || council?.scheduleConfirmedAt);
    const isSchedulePublished = Boolean(council?.schedulePublishedAt);

    const effectiveRegistrations = useMemo(() => {
        if (!council) return [];
        if (council.registrations && council.registrations.length > 0) return council.registrations;
        if (council.outlineRegistrations && council.outlineRegistrations.length > 0) return council.outlineRegistrations;
        if (council.defenseRegistrations && council.defenseRegistrations.length > 0) return council.defenseRegistrations;
        return [];
    }, [council]);

    const councilArchivesQuery = useArchives(
        scope,
        { councilId: council?.id, includeUnsubmitted: true, limit: 100 },
        effectiveCouncilType === 'DEFENSE_COUNCIL'
            && Boolean(council?.id)
            && effectiveRegistrations.length > 0
            && canViewCouncilArchives,
    );
    const councilArchiveMap = useMemo(() => {
        const raw = councilArchivesQuery.data;
        const items = raw?.items || (Array.isArray(raw) ? raw : []);
        const map = new Map();
        items.forEach((item) => {
            if (item?.registrationId) map.set(item.registrationId, item);
        });
        return map;
    }, [councilArchivesQuery.data]);

    const handleOpenCrossCheck = async (regId) => {
        if (!regId) return;
        setCrossCheckModalOpen(true);
        setCrossCheckLoading(true);
        try {
            const res = await aiService.crossCheckArchive(regId);
            if (res?.success) {
                setCrossCheckData(res.data);
            } else {
                message.error(res?.message || 'Không thể đối soát hồ sơ lưu chiểu');
            }
        } catch (err) {
            message.error(err?.message || 'Lỗi khi gọi AI đối soát hồ sơ lưu chiểu');
        } finally {
            setCrossCheckLoading(false);
        }
    };

    const handleOpenCertificate = async (regId) => {
        try {
            const res = await archiveService.getClearanceCertificate(regId);
            if (res?.success) {
                setCertificateData(res.data);
                setCertModalOpen(true);
            }
        } catch (err) {
            message.error(err?.message || 'Không thể tải Giấy xác nhận hoàn thành');
        }
    };

    const [exportingCouncilExcel, setExportingCouncilExcel] = useState(false);
    const [exportingScorebookExcel, setExportingScorebookExcel] = useState(false);
    const [downloadingDefensePacket, setDownloadingDefensePacket] = useState(false);
    const [minutesModalOpen, setMinutesModalOpen] = useState(false);

    const handleDownloadDefensePacket = async () => {
        if (!council?.id) return;
        setDownloadingDefensePacket(true);
        try {
            const safeName = String(council?.name || council.id)
                .replace(/[^a-zA-Z0-9-_]+/g, '_')
                .replace(/^_+|_+$/g, '');
            await councilService.exportDefensePacket(
                council.id,
                `Goi_Ho_So_HD_${safeName || council.id}.zip`,
            );
            message.success('Đã tải Gói hồ sơ Hội đồng (.zip).');
        } catch (err) {
            message.error(err?.message || 'Không thể tải Gói hồ sơ Hội đồng.');
        } finally {
            setDownloadingDefensePacket(false);
        }
    };

    const handleExportCouncilExcel = async () => {
        if (!council?.id) return;
        setExportingCouncilExcel(true);
        try {
            await reportService.exportCouncilsExcel({ councilId: council.id });
            message.success('Đã xuất file Excel lịch hội đồng.');
        } catch (err) {
            message.error(err?.message || 'Không thể xuất file Excel hội đồng.');
        } finally {
            setExportingCouncilExcel(false);
        }
    };

    const handleExportScorebookExcel = async () => {
        if (!council?.id) return;
        setExportingScorebookExcel(true);
        try {
            await reportService.exportDefenseScorebookExcel({ councilId: council.id });
            message.success('Đã xuất file Excel sổ điểm hội đồng.');
        } catch (err) {
            message.error(err?.message || 'Không thể xuất file Excel sổ điểm.');
        } finally {
            setExportingScorebookExcel(false);
        }
    };

    const handleExportSingleArchiveZip = async (record) => {
        const regId = record?.registrationId;
        if (!regId) return;
        try {
            const res = await archiveService.exportArchiveZip({
                scope: 'SINGLE',
                registrationIds: [regId],
            });
            if (res?.mode === 'ASYNC') {
                message.info('Yêu cầu xuất gói ZIP đang được xử lý nền.');
            } else {
                message.success('Đã tải xuống gói ZIP hồ sơ.');
            }
        } catch (err) {
            message.error(err?.message || 'Không thể tải gói ZIP hồ sơ.');
        }
    };

    const isSemesterCompleted = council?.semester?.status === 'COMPLETED';

    // Dynamic conflict calculation
    const conflictNames = useMemo(() => {
        if (!council?.members?.length || !effectiveRegistrations?.length) return [];
        const activeMembers = (council.members || []).filter((m) => m.isActive !== false);
        const memberIds = new Set(activeMembers.map((m) => m.lecturerId));
        const conflicts = new Set();
        effectiveRegistrations.forEach((reg) => {
            const mentorId = reg.mentorId || reg.topic?.mentorId;
            if (mentorId && memberIds.has(mentorId)) {
                const m = activeMembers.find((mem) => mem.lecturerId === mentorId);
                conflicts.add(m?.lecturer?.fullName || reg.topic?.mentor?.fullName || reg.topic?.lecturer?.fullName || `GV #${mentorId}`);
            }
        });
        return Array.from(conflicts);
    }, [council?.members, effectiveRegistrations]);

    // Lecturers options for select dropdown
    const lecturerOptions = useMemo(
        () => lecturers.map((lec) => ({ label: `${lec.fullName} (${lec.code || 'GV'})`, value: lec.id })),
        [lecturers]
    );

    // Filtered registrations by search text
    const filteredRegistrations = useMemo(() => {
        if (!searchText.trim()) return effectiveRegistrations;
        const lower = searchText.trim().toLowerCase();
        return effectiveRegistrations.filter((reg) => {
            const studentCode = reg.student?.code?.toLowerCase() || '';
            const studentName = reg.student?.fullName?.toLowerCase() || '';
            const topicTitle = (reg.adjustedTitle || reg.topic?.title || '').toLowerCase();
            const mentorName = (reg.topic?.mentor?.fullName || reg.topic?.lecturer?.fullName || '').toLowerCase();
            return (
                studentCode.includes(lower) ||
                studentName.includes(lower) ||
                topicTitle.includes(lower) ||
                mentorName.includes(lower)
            );
        });
    }, [effectiveRegistrations, searchText]);

    // Unassigned options for assign modal
    const unassignedOptions = useMemo(() => {
        return unassignedRegistrations
            .filter((reg) => {
                if (effectiveCouncilType === 'OUTLINE_REVIEW') {
                    return !reg.outlineCouncilId;
                }
                return !reg.defenseCouncilId && !reg.councilId;
            })
            .map((reg) => {
                const st = getStatusTagConfig(reg.status);
                return {
                    value: reg.id,
                    label: `${reg.student?.fullName || 'N/A'} - ${reg.student?.code || 'N/A'}`,
                    desc: (
                        <div>
                            <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-slate-800">
                                    {reg.student?.fullName || 'N/A'} - {reg.student?.code || 'N/A'}
                                </span>
                                <Tag color={st.color} className="m-0 text-[11px]">
                                    {st.label}
                                </Tag>
                            </div>
                            <span className="text-xs text-slate-500">
                                {reg.adjustedTitle || reg.topic?.title || 'Không có đề tài'}
                            </span>
                        </div>
                    ),
                };
            });
    }, [unassignedRegistrations, effectiveCouncilType]);

    // Edit Council Handlers
    const openEditModal = () => {
        if (!council) return;
        councilForm.setFieldsValue({
            name: council.name,
            location: council.location,
            defenseDate: council.defenseDate ? dayjs(council.defenseDate) : null,
            meetingMode: council.meetingMode || 'IN_PERSON',
        });
        setIsEditModalVisible(true);
    };

    const handleSaveCouncil = async () => {
        try {
            const values = await councilForm.validateFields();
            setSubmitLoading(true);
            const payload = {
                name: values.name,
                location: values.location,
                defenseDate: values.defenseDate ? values.defenseDate.toISOString() : null,
                meetingMode: values.meetingMode,
            };
            const res = await councilMutation.mutateAsync({ action: 'updateCouncil', args: [council.id, payload] });
            if (res.success !== false) {
                message.success('Cập nhật thông tin hội đồng thành công');
                if (res?.warnings?.length) {
                    res.warnings.forEach((warning) => message.warning({ content: warning, duration: 8 }));
                }
                setIsEditModalVisible(false);
            } else {
                message.error(res.message || 'Lỗi khi cập nhật hội đồng');
            }
        } catch (err) {
            if (err.message) message.error(err.message);
        } finally {
            setSubmitLoading(false);
        }
    };

    // Member Handlers
    const openMemberModal = () => {
        if (!council) return;
        const chairId = council.members?.find((m) => m.roleInCouncil === 'CHAIRMAN')?.lecturerId;
        const secId = council.members?.find((m) => m.roleInCouncil === 'SECRETARY')?.lecturerId;
        const revId = council.members?.find((m) => m.roleInCouncil === 'REVIEWER')?.lecturerId;
        memberForm.setFieldsValue({
            chairman: chairId,
            secretary: secId,
            reviewer: revId,
        });
        setIsMemberModalVisible(true);
    };

    const handleSaveMembers = async () => {
        try {
            const values = await memberForm.validateFields();
            setSubmitLoading(true);
            const members = [
                { lecturerId: values.chairman, roleInCouncil: 'CHAIRMAN' },
                { lecturerId: values.secretary, roleInCouncil: 'SECRETARY' },
                { lecturerId: values.reviewer, roleInCouncil: 'REVIEWER' },
            ];
            const uniqueLecturers = new Set(members.map((m) => m.lecturerId));
            if (uniqueLecturers.size !== 3) {
                message.warning('3 vai trò phải là 3 giảng viên khác nhau.');
                setSubmitLoading(false);
                return;
            }

            const res = await councilMutation.mutateAsync({ action: 'updateCouncil', args: [council.id, { members }] });
            if (res.success !== false) {
                message.success('Đã cập nhật thành viên hội đồng');
                if (res?.warnings?.length) {
                    res.warnings.forEach((warning) => message.warning(warning));
                }
                setIsMemberModalVisible(false);
            } else {
                message.error(res.message || 'Lỗi khi cập nhật thành viên');
            }
        } catch (err) {
            if (err.message) message.error(err.message);
        } finally {
            setSubmitLoading(false);
        }
    };

    // Assign Registrations Handlers
    const openAssignModal = () => {
        if (!council) return;
        setSelectedRegistrationsToAssign([]);
        setIsAssignModalVisible(true);
    };

    const handleAssignRegistrations = async () => {
        if (!selectedRegistrationsToAssign.length) {
            return message.warning('Vui lòng chọn ít nhất 1 sinh viên');
        }
        try {
            setSubmitLoading(true);
            const res = await councilMutation.mutateAsync({ action: 'assignRegistrations', args: [council.id, selectedRegistrationsToAssign] });
            if (res.success !== false) {
                message.success('Phân công sinh viên thành công');
                setIsAssignModalVisible(false);
            } else {
                message.error(res.message || 'Lỗi khi phân công sinh viên');
            }
        } catch (err) {
            message.error(err?.message || 'Lỗi khi phân công sinh viên');
        } finally {
            setSubmitLoading(false);
        }
    };

    // Remove Registration
    const handleRemoveRegistration = async (registrationId) => {
        try {
            setSubmitLoading(true);
            const res = await councilMutation.mutateAsync({ action: 'removeRegistration', args: [council.id, registrationId] });
            if (res.success !== false) {
                message.success('Đã gỡ sinh viên khỏi hội đồng thành công');
            } else {
                message.error(res.message || 'Lỗi khi gỡ sinh viên');
            }
        } catch (err) {
            message.error(err?.message || 'Lỗi khi gỡ sinh viên');
        } finally {
            setSubmitLoading(false);
        }
    };

    // Confirm Single Defense Council Assignment
    const handleConfirmCouncilAssignment = async () => {
        try {
            setSubmitLoading(true);
            const res = await councilMutation.mutateAsync({
                action: 'confirmSingleCouncilAssignment',
                args: [council.id],
            });
            if (res.success !== false) {
                message.success(res.message || 'Đã xác nhận phân công hội đồng bảo vệ thành công!');
            } else {
                message.error(res.message || 'Không thể xác nhận phân công hội đồng');
            }
        } catch (err) {
            message.error(err?.message || 'Lỗi khi xác nhận phân công hội đồng bảo vệ');
        } finally {
            setSubmitLoading(false);
        }
    };

    // Confirm & Publish Defense Schedule
    const handleConfirmAndPublishDefenseSchedule = async () => {
        try {
            setSubmitLoading(true);
            const res = await councilMutation.mutateAsync({ action: 'confirmAndPublishDefenseSchedule', args: [council.id] });
            if (res.success) {
                message.success(res.message || 'Đã công bố lịch bảo vệ chia ca Sáng / Chiều thành công!');
            } else {
                message.error(res.message || 'Không thể công bố lịch bảo vệ');
            }
        } catch (err) {
            message.error(err.message || 'Lỗi khi công bố lịch bảo vệ chia ca');
        } finally {
            setSubmitLoading(false);
        }
    };

    // Adjust Student Defense Schedule Handlers
    const openAdjustModal = (reg) => {
        setAdjustingReg(reg);
        setNewShift(reg.defenseSessionShift || reg.defenseShift || 'MORNING');
        setNewOrderInShift(reg.defenseOrderInShift || reg.orderInShift || 1);
        setAdjustReason('');
        setIsAdjustModalVisible(true);
    };

    const handleAdjustStudentSchedule = async () => {
        if (!adjustingReg) return;
        if (!adjustReason.trim()) {
            message.warning('Bắt buộc nhập lý do điều chỉnh lịch bảo vệ.');
            return;
        }
        try {
            setSubmitLoading(true);
            const res = await councilMutation.mutateAsync({ action: 'adjustStudentSchedule', args: [council.id, adjustingReg.id, {
                newShift,
                newOrderInShift: Number(newOrderInShift),
                reason: adjustReason.trim(),
            }] });
            if (res.success) {
                message.success('Đã điều chỉnh ca và thứ tự bảo vệ thành công!');
                setIsAdjustModalVisible(false);
                setAdjustingReg(null);
                setAdjustReason('');
            } else {
                message.error(res.message || 'Không thể điều chỉnh lịch bảo vệ.');
            }
        } catch (err) {
            message.error(err.message || 'Lỗi khi điều chỉnh lịch bảo vệ');
        } finally {
            setSubmitLoading(false);
        }
    };

    // Replace Council Member Handlers
    const openReplaceMemberModal = (member) => {
        setReplacingMember(member);
        setNewLecturerId(null);
        setReplaceReason('');
        setConfirmLockedSheetOverride(false);
        setIsReplaceMemberModalVisible(true);
    };

    const handleReplaceCouncilMember = async () => {
        if (!replacingMember) return;
        if (!newLecturerId) {
            message.warning('Vui lòng chọn giảng viên thay thế.');
            return;
        }
        if (!replaceReason.trim()) {
            message.warning('Bắt buộc nhập lý do thay thế thành viên.');
            return;
        }
        try {
            setSubmitLoading(true);
            const res = await councilMutation.mutateAsync({ action: 'replaceCouncilMember', args: [council.id, {
                oldMemberId: replacingMember.id,
                newLecturerId: Number(newLecturerId),
                reason: replaceReason.trim(),
                confirmLockedSheetOverride,
            }] });
            if (res.success) {
                message.success('Đã thay thế thành viên hội đồng thành công!');
                setIsReplaceMemberModalVisible(false);
                setReplacingMember(null);
                setNewLecturerId(null);
                setReplaceReason('');
                setConfirmLockedSheetOverride(false);
            } else {
                message.error(res.message || 'Không thể thay thế thành viên.');
            }
        } catch (err) {
            message.error(err.message || 'Lỗi khi thay thế thành viên');
        } finally {
            setSubmitLoading(false);
        }
    };

    // Reopen Results Handlers (Outline Review)
    const openReopenModal = () => {
        setReopenReason('');
        setReopenBlockingList(null);
        setReopenError(null);
        setIsReopenModalVisible(true);
    };

    const handleConfirmReopen = async () => {
        if (!reopenReason.trim()) {
            return message.warning('Vui lòng nhập lý do mở khóa kết quả.');
        }
        try {
            setReopenLoading(true);
            setReopenBlockingList(null);
            setReopenError(null);
            const res = await councilMutation.mutateAsync({ action: 'reopenResults', args: [council.id, reopenReason.trim()] });
            if (res.success !== false) {
                message.success('Đã mở khóa kết quả hội đồng thành công');
                setIsReopenModalVisible(false);
                setReopenReason('');
            } else {
                handleReopenFail(res);
            }
        } catch (err) {
            handleReopenFail(err);
        } finally {
            setReopenLoading(false);
        }
    };

    const handleReopenFail = (err) => {
        if (err?.blockingRegistrations) {
            setReopenBlockingList(err.blockingRegistrations);
            setReopenError(err.message || 'Không thể mở khóa do sinh viên đã có Đơn đăng ký đề tài ĐATN / tiến độ kế tiếp gây chặn.');
        } else {
            setReopenError(err?.message || 'Lỗi khi mở khóa kết quả hội đồng.');
        }
    };

    const openLogModal = () => setIsLogModalVisible(true);
    const handleOpenAdjustmentsModal = () => setIsAdjustmentsModalVisible(true);

    const formatShiftPill = (shift, order) => {
        if (!shift) {
            return <Tag color="default" className="m-0">Chưa xếp ca</Tag>;
        }
        const isMorning = shift === 'MORNING';
        return (
            <Tag color={isMorning ? 'gold' : 'blue'} className="m-0 font-medium">
                {isMorning ? 'Ca Sáng' : 'Ca Chiều'} #{order || '—'}
            </Tag>
        );
    };

    const adjustmentColumns = [
        {
            title: 'STT',
            key: 'index',
            width: 54,
            align: 'center',
            render: (_t, _r, index) => (
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">
                    {index + 1}
                </span>
            ),
        },
        {
            title: 'Sinh viên & Đề tài',
            key: 'student',
            width: 260,
            render: (_text, item) => (
                <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-slate-900 text-xs">
                            {item.registration?.student?.fullName || 'N/A'}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                            {item.registration?.student?.studentCode || item.registration?.student?.code || 'N/A'}
                        </span>
                    </div>
                    <Tooltip title={item.registration?.topic?.title || 'Không có đề tài'}>
                        <div className="text-[11px] text-slate-500 truncate max-w-[240px]">
                            {item.registration?.topic?.title || 'Không có đề tài'}
                        </div>
                    </Tooltip>
                </div>
            ),
        },
        {
            title: 'Thay đổi ca thi',
            key: 'shifts',
            width: 240,
            render: (_text, item) => (
                <div className="flex items-center gap-1.5 flex-wrap">
                    {formatShiftPill(item.oldShift, item.oldOrderInShift)}
                    <ArrowRightOutlined className="text-slate-400 text-[11px]" />
                    {formatShiftPill(item.newShift, item.newOrderInShift)}
                </div>
            ),
        },
        {
            title: 'Lý do điều chỉnh',
            dataIndex: 'reason',
            key: 'reason',
            render: (reason) => (
                <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-2.5 py-1.5 text-xs text-slate-700 leading-relaxed">
                    {reason || '—'}
                </div>
            ),
        },
        {
            title: 'Người thực hiện & Thời gian',
            key: 'adjustedBy',
            width: 175,
            render: (_text, item) => (
                <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-slate-800">
                        {item.adjustedBy?.fullName || '—'}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                        {item.createdAt ? dayjs(item.createdAt).format('DD/MM/YYYY HH:mm') : '—'}
                    </div>
                </div>
            ),
        },
    ];

    const renderStatusTag = (status) => {
        const cfg = getStatusTagConfig(status);
        return (
            <Tag color={cfg.color} className="m-0 font-medium">
                {cfg.label}
            </Tag>
        );
    };

    // Member assignments lookup (chỉ lấy thành viên đang hoạt động isActive !== false)
    const activeMembers = useMemo(() => (council?.members || []).filter((m) => m.isActive !== false), [council?.members]);
    const chairman = activeMembers.find((m) => m.roleInCouncil === 'CHAIRMAN');
    const secretary = activeMembers.find((m) => m.roleInCouncil === 'SECRETARY');
    const reviewer = activeMembers.find((m) => m.roleInCouncil === 'REVIEWER');

    const isOutlineCouncil = effectiveCouncilType === 'OUTLINE_REVIEW';

    const columns = [
        {
            title: 'STT',
            key: 'index',
            width: 60,
            align: 'center',
            render: (_text, _record, index) => <span className="text-slate-600 font-bold">{index + 1}</span>,
        },
        {
            title: 'MSSV',
            dataIndex: ['student', 'code'],
            key: 'studentCode',
            width: 120,
            render: (code) => <span className="bg-teal-50 border border-teal-300 text-teal-900 font-mono font-bold px-2 py-0.5 rounded">{code || 'N/A'}</span>,
        },
        {
            title: 'Họ và tên',
            dataIndex: ['student', 'fullName'],
            key: 'studentName',
            width: 200,
            render: (name) => <span className="font-bold text-slate-900">{name || 'N/A'}</span>,
        },
        {
            title: 'Tên đề tài',
            key: 'topicTitle',
            render: (_text, reg) => (
                <span className="text-slate-800 font-medium">
                    {reg.adjustedTitle || reg.topic?.title || 'Không có đề tài'}
                </span>
            ),
        },
        {
            title: 'Giảng viên HD',
            key: 'mentor',
            width: 180,
            render: (_text, reg) => (
                <span className="text-slate-700 font-medium">
                    {reg.topic?.mentor?.fullName || reg.topic?.lecturer?.fullName || 'N/A'}
                </span>
            ),
        },
        ...(!isOutlineCouncil
            ? [
                {
                    title: 'Trạng thái',
                    dataIndex: 'status',
                    key: 'status',
                    width: 140,
                    render: (status) => renderStatusTag(status),
                },
                {
                    title: 'Ca & Thứ tự bảo vệ',
                    key: 'shift',
                    width: 170,
                    render: (_text, reg) => {
                        const shift = reg.defenseSessionShift || reg.defenseShift;
                        const orderInShift = reg.defenseOrderInShift || reg.orderInShift;
                        const isMorning = shift === 'MORNING';
                        const isAfternoon = shift === 'AFTERNOON';
                        return (
                            <div className="space-y-1">
                                {isMorning && (
                                    <Tag color="cyan" className="font-bold">
                                        Ca Sáng (07:00–11:00) #{orderInShift || '--'}
                                    </Tag>
                                )}
                                {isAfternoon && (
                                    <Tag color="orange" className="font-bold">
                                        Ca Chiều (13:00–17:00) #{orderInShift || '--'}
                                    </Tag>
                                )}
                                {!isMorning && !isAfternoon && (
                                    <span className="text-xs text-slate-400 italic">Chưa xếp ca</span>
                                )}
                                {effectiveCouncilType === 'DEFENSE_COUNCIL' && canManageCouncil && (
                                    <div>
                                        <Button
                                            size="small"
                                            type="link"
                                            icon={<EditOutlined />}
                                            onClick={() => openAdjustModal(reg)}
                                            className="p-0 text-xs text-teal-700"
                                        >
                                            Đổi ca/STT
                                        </Button>
                                    </div>
                                )}
                            </div>
                        );
                    },
                },
                ...(canViewCouncilArchives
                    ? [{
                        title: 'Lưu chiểu',
                        key: 'archiveStatus',
                        width: 170,
                        render: (_text, reg) => {
                            const archiveRow = councilArchiveMap.get(reg.id);
                            if (!archiveRow) {
                                return <span className="text-xs text-slate-500">—</span>;
                            }
                            const statusKey = resolveArchiveStatusKey(archiveRow);
                            const cfg = ARCHIVE_STATUS_TAG_MAP[statusKey] || { label: statusKey, color: 'default' };
                            return (
                                <button
                                    type="button"
                                    onClick={() => setArchiveDrawerRegId(reg.id)}
                                    className="inline-flex items-center cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                                >
                                    <Tag color={cfg.color} className="m-0 font-medium">
                                        {cfg.shortLabel || cfg.label}
                                    </Tag>
                                </button>
                            );
                        },
                    }]
                    : []),
            ]
            : []),
        {
            title: 'Thao tác',
            key: 'actions',
            width: 90,
            align: 'center',
            render: (_text, reg) => {
                if (!canManageCouncil) {
                    return <span className="text-xs text-slate-400">---</span>;
                }
                const hasDefenseScore = Boolean(reg.defenseResult || (reg.defenseMemberScores && reg.defenseMemberScores.length > 0));
                const isDefended = ['DEFENDED', 'DEFENSE_PASSED', 'DEFENSE_FAILED', 'COMPLETED'].includes(reg.status);
                const hasOutlineEval = (reg.bM01Evaluations || []).length > 0;
                const isGradedOrEvaluated = effectiveCouncilType === 'DEFENSE_COUNCIL'
                    ? (hasDefenseScore || isDefended)
                    : hasOutlineEval;
                const isRemoveDisabled = isSemesterCompleted || isGradedOrEvaluated || isSchedulePublished;
                const tooltipMsg = isSemesterCompleted
                    ? 'Đợt đồ án đã kết thúc (Chỉ đọc)'
                    : isSchedulePublished
                        ? 'Lịch bảo vệ chính thức đã công bố (Không thể gỡ sinh viên)'
                        : isGradedOrEvaluated
                            ? (effectiveCouncilType === 'DEFENSE_COUNCIL' ? 'Sinh viên đã có điểm bảo vệ hoặc đã bảo vệ' : 'Sinh viên đã được hội đồng thẩm định đề cương')
                            : 'Gỡ sinh viên khỏi hội đồng';

                if (isRemoveDisabled) {
                    return (
                        <Tooltip title={tooltipMsg}>
                            <Button size="small" danger disabled>
                                Gỡ
                            </Button>
                        </Tooltip>
                    );
                }

                return (
                    <Popconfirm
                        title="Gỡ sinh viên khỏi hội đồng?"
                        description="Bạn có chắc muốn gỡ sinh viên này ra khỏi hội đồng không?"
                        onConfirm={() => handleRemoveRegistration(reg.id)}
                        okText="Gỡ"
                        cancelText="Hủy"
                        okButtonProps={{ danger: true }}
                    >
                        <Button size="small" danger>
                            Gỡ
                        </Button>
                    </Popconfirm>
                );
            },
        },
    ];

    if (loading || (councilQuery.isError && !council)) return <QueryPanel query={councilQuery} />;

    if (!council) {
        return (
            <div className="p-6">
                <Button
                    icon={<ArrowLeftOutlined />}
                    onClick={() => navigate(effectiveCouncilType === 'OUTLINE_REVIEW' ? '/admin/outline-councils' : '/admin/defense-councils')}
                    className="mb-4"
                >
                    Quay lại Danh sách HĐ
                </Button>
                <Empty description="Không tìm thấy thông tin hội đồng" />
            </div>
        );
    }

    return (
        <QueryPanel query={councilQuery}>
        <div className="space-y-5">
            {/* Top Back & Refresh Bar */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
                <Button
                    icon={<ArrowLeftOutlined />}
                    onClick={() => navigate(effectiveCouncilType === 'OUTLINE_REVIEW' ? '/admin/outline-councils' : '/admin/defense-councils')}
                >
                    Quay lại Danh sách HĐ
                </Button>
                <Button
                    icon={<ReloadOutlined />}
                    loading={councilQuery.isFetching}
                    onClick={() => councilQuery.refetch()}
                >
                    Làm mới
                </Button>
            </div>

            {/* Read-only Alert Banner for Completed Semesters */}
            {isSemesterCompleted && (
                <Alert
                    type="info"
                    showIcon
                    className="border border-blue-200 bg-blue-50/80 rounded-2xl"
                    title={
                        <span className="font-bold text-slate-900 text-sm">
                            Đợt đồ án đã kết thúc — Chế độ chỉ đọc (Read-only)
                        </span>
                    }
                    description={
                        <span className="text-slate-600 text-xs">
                            Đợt đồ án này đã hoàn thành. Toàn bộ thông tin hội đồng, danh sách thành viên và phân công sinh viên được khóa cố định nhằm bảo toàn tính toàn vẹn của dữ liệu học vụ. Các thao tác điều chỉnh đã được vô hiệu hóa.
                        </span>
                    }
                />
            )}

            {/* Council Header Card — Swiss Style */}
            <div className="bg-white border border-slate-200/80 rounded-2xl shadow-sm p-5">
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                    {/* Left: Identity & Metadata */}
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                        <div
                            className="w-11 h-11 rounded-xl border border-teal-200/80 bg-teal-50 text-teal-700 flex items-center justify-center text-lg shrink-0 mt-0.5 shadow-sm"
                            aria-hidden="true"
                        >
                            <TeamOutlined />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1.5">
                            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight leading-snug m-0 truncate" title={council.name}>
                                {council.name}
                            </h1>
                            <div className="flex items-center gap-2 flex-wrap text-xs text-slate-600">
                                <Tag color={isOutlineCouncil ? 'cyan' : 'geekblue'} className="m-0 font-semibold">
                                    {isOutlineCouncil ? 'Hội đồng xét duyệt đề cương' : 'Hội đồng chấm bảo vệ'}
                                </Tag>
                                <span className="text-slate-300">|</span>
                                <span>
                                    Học kỳ: <strong className="text-slate-800">{council.semester?.name || '---'}</strong>
                                </span>
                                {(council.decisionCode || council.decisionNumber) && (
                                    <>
                                        <span className="text-slate-300">|</span>
                                        <span>
                                            Số QĐ: <strong className="font-mono text-slate-800">{council.decisionCode || council.decisionNumber}</strong>
                                        </span>
                                    </>
                                )}
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                    activeMembers.length === 3 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'
                                }`}>
                                    {activeMembers.length === 3 ? '3 Giảng viên (Chuẩn Viện)' : 'Chưa đủ 3 GV'}
                                </span>
                                {effectiveCouncilType === 'DEFENSE_COUNCIL' && isSchedulePublished && (
                                    <Tag color="success" icon={<CheckCircleOutlined />} className="m-0 font-semibold">
                                        Đã công bố lịch bảo vệ
                                    </Tag>
                                )}
                                {effectiveCouncilType === 'DEFENSE_COUNCIL' && isAssignmentConfirmed && !isSchedulePublished && (
                                    <Tag color="processing" icon={<ClockCircleOutlined />} className="m-0 font-semibold">
                                        Đã xác nhận phân công
                                    </Tag>
                                )}
                            </div>
                            {effectiveCouncilType === 'DEFENSE_COUNCIL' && !isSchedulePublished && (
                                <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/90 px-3 py-2 text-xs">
                                    <span className="font-semibold text-slate-600">Điều kiện công bố lịch:</span>
                                    <Tag
                                        color={council?.semester?.lockedDefenseRubricVersionId ? 'success' : 'warning'}
                                        icon={council?.semester?.lockedDefenseRubricVersionId ? <CheckCircleOutlined /> : <ClockCircleOutlined />}
                                        className="m-0"
                                    >
                                        1. Rubric {council?.semester?.lockedDefenseRubricVersionId ? 'đã khóa' : 'chưa khóa'}
                                    </Tag>
                                    {!council?.semester?.lockedDefenseRubricVersionId && (
                                        <Button
                                            size="small"
                                            type="link"
                                            className="p-0 h-auto text-xs"
                                            onClick={() => navigate('/admin/rubric-management')}
                                        >
                                            Khóa ngay
                                        </Button>
                                    )}
                                    <Tag
                                        color={council?.semester?.defenseEligibleListPublishedAt ? 'success' : 'warning'}
                                        icon={council?.semester?.defenseEligibleListPublishedAt ? <CheckCircleOutlined /> : <ClockCircleOutlined />}
                                        className="m-0"
                                    >
                                        2. DS đủ ĐK {council?.semester?.defenseEligibleListPublishedAt ? 'đã công bố' : 'chưa công bố'}
                                    </Tag>
                                    {!council?.semester?.defenseEligibleListPublishedAt && (
                                        <Button
                                            size="small"
                                            type="link"
                                            className="p-0 h-auto text-xs"
                                            onClick={() => navigate('/admin/defense-councils')}
                                        >
                                            Công bố DS
                                        </Button>
                                    )}
                                    <Tag
                                        color={isAssignmentConfirmed ? 'success' : 'warning'}
                                        icon={isAssignmentConfirmed ? <CheckCircleOutlined /> : <ClockCircleOutlined />}
                                        className="m-0"
                                    >
                                        3. Phân công {isAssignmentConfirmed ? 'đã xác nhận' : 'chưa xác nhận'}
                                    </Tag>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Right: Compact Action Cluster */}
                    <div className="flex items-center gap-2 flex-wrap xl:justify-end shrink-0">
                        {effectiveCouncilType === 'DEFENSE_COUNCIL' && canManageCouncil && !isSchedulePublished && !isAssignmentConfirmed && (
                            <Button
                                type="primary"
                                icon={<CheckCircleOutlined />}
                                onClick={handleConfirmCouncilAssignment}
                                loading={submitLoading}
                                disabled={isSemesterCompleted}
                            >
                                Xác nhận phân công
                            </Button>
                        )}
                        {effectiveCouncilType === 'DEFENSE_COUNCIL' && canManageCouncil && !isSchedulePublished && isAssignmentConfirmed && (
                            <Button
                                type="primary"
                                icon={<CalendarOutlined />}
                                onClick={handleConfirmAndPublishDefenseSchedule}
                                loading={submitLoading}
                                disabled={isSemesterCompleted}
                            >
                                Công bố lịch bảo vệ
                            </Button>
                        )}
                        {effectiveCouncilType === 'DEFENSE_COUNCIL' && (
                            <Button icon={<HistoryOutlined />} onClick={() => handleOpenAdjustmentsModal()}>
                                Nhật ký đổi ca
                            </Button>
                        )}
                        {effectiveCouncilType === 'DEFENSE_COUNCIL' && archivePermissions.canExport && (
                            <Button icon={<FileZipOutlined />} onClick={() => setBulkExportModalOpen(true)}>
                                Tải ZIP lưu chiểu hội đồng
                            </Button>
                        )}
                        <Button
                            icon={<FileTextOutlined />}
                            onClick={() => setMinutesModalOpen(true)}
                        >
                            Biên bản họp HĐ
                        </Button>
                        <Button
                            icon={<FileZipOutlined />}
                            loading={downloadingDefensePacket}
                            onClick={handleDownloadDefensePacket}
                        >
                            Gói hồ sơ HĐ (.zip)
                        </Button>
                        <Button
                            icon={<FileExcelOutlined />}
                            loading={exportingCouncilExcel}
                            onClick={handleExportCouncilExcel}
                        >
                            Xuất Excel hội đồng
                        </Button>
                        {effectiveCouncilType === 'DEFENSE_COUNCIL' && (
                            <Button
                                icon={<FileExcelOutlined />}
                                loading={exportingScorebookExcel}
                                onClick={handleExportScorebookExcel}
                            >
                                Xuất Excel sổ điểm
                            </Button>
                        )}
                        {canManageCouncil && !isSchedulePublished && (
                            <>
                                <Button icon={<TeamOutlined />} onClick={openMemberModal} disabled={isSemesterCompleted}>
                                    Đổi thành viên HĐ
                                </Button>
                                <Button
                                    type="primary"
                                    icon={<UserAddOutlined />}
                                    onClick={openAssignModal}
                                    disabled={isSemesterCompleted}
                                >
                                    Gán thêm Sinh viên
                                </Button>
                            </>
                        )}
                        {isOutlineCouncil && canManageCouncil && (
                            <Button danger icon={<UnlockOutlined />} onClick={openReopenModal} disabled={isSemesterCompleted}>
                                Mở khóa kết quả
                            </Button>
                        )}
                    </div>
                </div>
            </div>

            {/* 2-Column Summary Section */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {/* Left Card: Lịch & Địa điểm (1/3) */}
                <Card
                    title={
                        <div className="flex items-center gap-2 text-slate-900 font-bold text-base">
                            <CalendarOutlined className="text-teal-600" />
                            <span>Thông tin lịch tổ chức</span>
                        </div>
                    }
                    extra={
                        <Space size={4}>
                            <Tooltip title="Lịch sử thay đổi lịch họp">
                                <Button
                                    type="text"
                                    size="small"
                                    icon={<HistoryOutlined />}
                                    onClick={openLogModal}
                                    aria-label="Lịch sử thay đổi lịch họp"
                                    className="text-slate-500 hover:text-teal-700"
                                />
                            </Tooltip>
                            {canManageCouncil && !isSchedulePublished && (
                                <Tooltip title="Sửa thông tin lịch họp">
                                    <Button
                                        type="text"
                                        size="small"
                                        icon={<EditOutlined />}
                                        onClick={openEditModal}
                                        disabled={isSemesterCompleted}
                                        aria-label="Sửa thông tin lịch họp"
                                        className="text-slate-500 hover:text-teal-700"
                                    />
                                </Tooltip>
                            )}
                        </Space>
                    }
                    className="shadow-sm border border-slate-200/80 rounded-2xl"
                >
                    <div className="space-y-4">
                        <div>
                            <span className="text-xs text-slate-500 block mb-0.5 font-semibold">Ngày tổ chức</span>
                            <span className="font-bold text-slate-900 text-sm">
                                {council.defenseDate ? dayjs(council.defenseDate).format('DD/MM/YYYY') : 'Chưa xếp'}
                            </span>
                        </div>

                        <div>
                            <span className="text-xs text-slate-500 block mb-0.5 font-semibold">Hình thức họp</span>
                            <span className="font-bold text-slate-900 text-sm">
                                {council.meetingMode === 'ONLINE' || council.meetingMode === 'MICROSOFT_TEAMS'
                                    ? 'Trực tuyến (Online)'
                                    : council.meetingMode === 'HYBRID'
                                    ? 'Kết hợp'
                                    : 'Trực tiếp'}
                            </span>
                        </div>

                        <div>
                            <span className="text-xs text-slate-500 block mb-0.5 font-semibold">Phòng họp / Link</span>
                            <div className="flex items-center gap-1.5 font-bold text-slate-900 text-sm break-all">
                                <EnvironmentOutlined className="text-teal-600 shrink-0" />
                                <span>{council.location || council.meetingUrl || 'Chưa xếp phòng'}</span>
                            </div>
                        </div>

                        <div className="pt-2 border-t border-slate-200">
                            <div className="flex justify-between items-center mb-1">
                                <span className="text-xs text-slate-500 font-semibold">Quy mô sinh viên</span>
                                <span className="text-xs font-black text-slate-900 tabular-nums">
                                    {effectiveRegistrations.length} / {effectiveCouncilType === 'DEFENSE_COUNCIL' ? 22 : 10} SV
                                </span>
                            </div>
                            <Progress
                                percent={Math.min(100, (effectiveRegistrations.length / (effectiveCouncilType === 'DEFENSE_COUNCIL' ? 22 : 10)) * 100)}
                                showInfo={false}
                                strokeColor={effectiveRegistrations.length > (effectiveCouncilType === 'DEFENSE_COUNCIL' ? 22 : 10) ? '#ef4444' : '#0D9488'}
                                size="small"
                            />
                        </div>
                    </div>
                </Card>

                {/* Right Card: Thành phần Hội đồng (2/3) */}
                <Card
                    title={
                        <div className="flex items-center justify-between flex-wrap gap-2">
                            <div className="flex items-center gap-2 text-slate-900 font-bold text-base">
                                <TeamOutlined className="text-teal-600" />
                                <span>Thành phần Hội đồng</span>
                            </div>
                            {conflictNames.length > 0 && (
                                <span className="inline-flex items-center gap-1 text-amber-950 bg-amber-100 px-2.5 py-1 rounded-lg border border-amber-300 font-bold text-xs">
                                    <WarningOutlined className="text-amber-600" /> Có GV {conflictNames.join(', ')} là GVHD của sinh viên HĐ này
                                </span>
                            )}
                        </div>
                    }
                    className="lg:col-span-2 shadow-sm border border-slate-200/80 rounded-2xl"
                >
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {/* 1. Chairman */}
                        <div className="p-3.5 bg-teal-50/70 rounded-xl border border-teal-200 text-teal-950 flex flex-col justify-between">
                            <div>
                                <span className="text-xs font-bold text-teal-900 block mb-2 uppercase tracking-wider">
                                    1. Chủ tịch Hội đồng
                                </span>
                                {chairman ? (
                                    <div className="flex items-start gap-2.5">
                                        <Avatar icon={<UserOutlined />} className="bg-teal-700 flex-shrink-0" />
                                        <div className="min-w-0">
                                            <div className="font-bold text-teal-950 text-sm truncate">
                                                {chairman.lecturer?.fullName || 'N/A'}
                                            </div>
                                            <div className="text-xs text-teal-800 font-medium">
                                                Mã: {chairman.lecturer?.code || '---'}
                                            </div>
                                            <div className="text-xs text-teal-800 font-medium truncate" title={chairman.lecturer?.email}>
                                                {chairman.lecturer?.email || '---'}
                                            </div>
                                            {effectiveCouncilType === 'DEFENSE_COUNCIL' && canManageCouncil && (
                                                <Button
                                                    size="small"
                                                    type="link"
                                                    icon={<SwapOutlined />}
                                                    onClick={() => openReplaceMemberModal(chairman)}
                                                    className="p-0 text-xs text-teal-700 mt-1"
                                                >
                                                    Thay thế
                                                </Button>
                                            )}
                                        </div>
                                    </div>
                                ) : (
                                    <div className="text-xs text-slate-500 italic py-2">
                                        Chưa phân công
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* 2. Secretary */}
                        <div className="p-3.5 bg-blue-50 rounded-lg border-2 border-blue-200 text-blue-950 flex flex-col justify-between">
                            <div>
                                <span className="text-xs font-bold text-blue-900 block mb-2 uppercase tracking-wider">
                                    2. Thư ký Hội đồng
                                </span>
                                {secretary ? (
                                    <div className="flex items-start gap-2.5">
                                        <Avatar icon={<UserOutlined />} className="bg-blue-600 flex-shrink-0" />
                                        <div className="min-w-0">
                                            <div className="font-bold text-blue-950 text-sm truncate">
                                                {secretary.lecturer?.fullName || 'N/A'}
                                            </div>
                                            <div className="text-xs text-blue-800 font-medium">
                                                Mã: {secretary.lecturer?.code || '---'}
                                            </div>
                                            <div className="text-xs text-blue-800 font-medium truncate" title={secretary.lecturer?.email}>
                                                {secretary.lecturer?.email || '---'}
                                            </div>
                                            {effectiveCouncilType === 'DEFENSE_COUNCIL' && canManageCouncil && (
                                                <Button
                                                    size="small"
                                                    type="link"
                                                    icon={<SwapOutlined />}
                                                    onClick={() => openReplaceMemberModal(secretary)}
                                                    className="p-0 text-xs text-blue-700 mt-1"
                                                >
                                                    Thay thế
                                                </Button>
                                            )}
                                        </div>
                                    </div>
                                ) : (
                                    <div className="text-xs text-slate-500 italic py-2">
                                        Chưa phân công
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* 3. Reviewer */}
                        <div className="p-3.5 bg-purple-50 rounded-lg border-2 border-purple-200 text-purple-950 flex flex-col justify-between">
                            <div>
                                <span className="text-xs font-bold text-purple-900 block mb-2 uppercase tracking-wider">
                                    3. Phản biện viên
                                </span>
                                {reviewer ? (
                                    <div className="flex items-start gap-2.5">
                                        <Avatar icon={<UserOutlined />} className="bg-purple-600 flex-shrink-0" />
                                        <div className="min-w-0">
                                            <div className="font-bold text-purple-950 text-sm truncate">
                                                {reviewer.lecturer?.fullName || 'N/A'}
                                            </div>
                                            <div className="text-xs text-purple-800 font-medium">
                                                Mã: {reviewer.lecturer?.code || '---'}
                                            </div>
                                            <div className="text-xs text-purple-800 font-medium truncate" title={reviewer.lecturer?.email}>
                                                {reviewer.lecturer?.email || '---'}
                                            </div>
                                            {effectiveCouncilType === 'DEFENSE_COUNCIL' && canManageCouncil && (
                                                <Button
                                                    size="small"
                                                    type="link"
                                                    icon={<SwapOutlined />}
                                                    onClick={() => openReplaceMemberModal(reviewer)}
                                                    className="p-0 text-xs text-purple-700 mt-1"
                                                >
                                                    Thay thế
                                                </Button>
                                            )}
                                        </div>
                                    </div>
                                ) : (
                                    <div className="text-xs text-slate-500 italic py-2">
                                        Chưa phân công
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </Card>
            </div>

            {/* Student Table Section */}
            <Card
                title={
                    <div className="flex items-center justify-between flex-wrap gap-4 py-1">
                        <span className="font-bold text-slate-900 text-base">
                            Danh sách Sinh viên thuộc Hội đồng ({effectiveRegistrations.length} SV)
                        </span>
                        <Input
                            placeholder="Tìm kiếm theo MSSV, tên SV, đề tài, GVHD..."
                            prefix={<SearchOutlined className="text-slate-500" />}
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                            allowClear
                            style={{ maxWidth: 360 }}
                        />
                    </div>
                }
                className="shadow-sm border border-slate-300 rounded-lg"
            >
                <Table
                    columns={columns}
                    dataSource={filteredRegistrations}
                    rowKey="id"
                    scroll={{ x: 'max-content' }}
                    pagination={{ pageSize: 10, showSizeChanger: true }}
                    locale={{ emptyText: 'Chưa có sinh viên nào được phân công vào hội đồng này.' }}
                />
            </Card>

            {/* Modal Sửa thông tin Hội đồng */}
            <Modal
                title="Sửa thông tin Hội đồng"
                open={isEditModalVisible}
                onOk={handleSaveCouncil}
                onCancel={() => setIsEditModalVisible(false)}
                confirmLoading={submitLoading}
                destroyOnHidden
            >
                <Form form={councilForm} layout="vertical" className="mt-4">
                    <Form.Item
                        name="name"
                        label="Tên hội đồng"
                        rules={[{ required: true, message: 'Vui lòng nhập tên hội đồng' }]}
                    >
                        <Input placeholder="VD: Hội đồng KTPM - 01" />
                    </Form.Item>
                    <Form.Item name="location" label="Phòng họp / Link meeting">
                        <Input placeholder="VD: P.301 Tòa C hoặc link Google Meet" />
                    </Form.Item>
                    <Form.Item name="defenseDate" label="Ngày tổ chức">
                        <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" placeholder="Chọn ngày" />
                    </Form.Item>
                    <Form.Item name="meetingMode" label="Hình thức họp">
                        <Select
                            options={[
                                { label: 'Trực tiếp (In-person)', value: 'IN_PERSON' },
                                { label: 'Trực tuyến (Online)', value: 'ONLINE' },
                                { label: 'Kết hợp (Hybrid)', value: 'HYBRID' },
                            ]}
                        />
                    </Form.Item>
                </Form>
            </Modal>

            {/* Modal Đổi thành viên HĐ */}
            <Modal
                title={`Đổi thành viên HĐ - ${council.name}`}
                open={isMemberModalVisible}
                onOk={handleSaveMembers}
                onCancel={() => setIsMemberModalVisible(false)}
                confirmLoading={submitLoading}
                width={700}
                destroyOnHidden
            >
                <QueryPanel query={lecturersQuery}>
                <p className="text-xs text-slate-500 mb-4">
                    Quy chuẩn Viện: Hội đồng gồm đúng 3 giảng viên độc lập (Chủ tịch, Thư ký, Phản biện). Không được trùng lặp.
                </p>
                <Form form={memberForm} layout="vertical">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="bg-teal-50/70 p-2.5 rounded-lg border border-teal-200">
                            <Form.Item
                                name="chairman"
                                label={<span className="text-teal-900 font-bold">1. Chủ tịch HĐ</span>}
                                rules={[{ required: true, message: 'Chọn chủ tịch' }]}
                                className="mb-0"
                            >
                                <Select showSearch placeholder="Chọn giảng viên" optionFilterProp="label" options={lecturerOptions} />
                            </Form.Item>
                        </div>
                        <div className="bg-blue-50/70 p-2.5 rounded-lg border border-blue-200">
                            <Form.Item
                                name="secretary"
                                label={<span className="text-blue-900 font-bold">2. Thư ký HĐ</span>}
                                rules={[{ required: true, message: 'Chọn thư ký' }]}
                                className="mb-0"
                            >
                                <Select showSearch placeholder="Chọn giảng viên" optionFilterProp="label" options={lecturerOptions} />
                            </Form.Item>
                        </div>
                        <div className="bg-purple-50/70 p-2.5 rounded-lg border border-purple-200">
                            <Form.Item
                                name="reviewer"
                                label={<span className="text-purple-900 font-bold">3. Phản biện HĐ</span>}
                                rules={[{ required: true, message: 'Chọn phản biện' }]}
                                className="mb-0"
                            >
                                <Select showSearch placeholder="Chọn giảng viên" optionFilterProp="label" options={lecturerOptions} />
                            </Form.Item>
                        </div>
                    </div>
                </Form>
            </QueryPanel>
            </Modal>

            {/* Modal Gán thêm Sinh viên */}
            <Modal
                title={`Gán thêm Sinh viên vào Hội đồng "${council.name}"`}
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
                        Chọn sinh viên để phân công vào hội đồng.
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
                    loading={loadingUnassigned}
                    options={unassignedOptions}
                    optionRender={(option) => option.data.desc}
                />
            </QueryPanel>
            </Modal>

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
                        Hội đồng: <strong>{council.name}</strong>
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

            {/* Modal Lịch sử thao tác */}
            <CouncilAuditLogModal
                open={isLogModalVisible}
                onCancel={() => setIsLogModalVisible(false)}
                council={council}
                logs={councilLogs}
            />

            {/* Modal Nhật ký đổi ca */}
            <Modal
                centered
                title={
                    <div className="flex items-center gap-3 pr-6">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 border border-teal-200 text-teal-700">
                            <HistoryOutlined />
                        </div>
                        <div>
                            <div className="text-sm font-bold text-slate-900">
                                Nhật ký điều chỉnh ca thi
                            </div>
                            <div className="text-xs font-normal text-slate-500">
                                {council.name}
                            </div>
                        </div>
                    </div>
                }
                open={isAdjustmentsModalVisible}
                onCancel={() => setIsAdjustmentsModalVisible(false)}
                footer={[
                    <Button key="close" onClick={() => setIsAdjustmentsModalVisible(false)}>
                        Đóng
                    </Button>,
                ]}
                width={980}
                destroyOnHidden
            >
                <QueryPanel query={adjustmentsQuery}>
                    <div className="space-y-3 pt-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/90 px-4 py-2.5 text-xs">
                            <div className="flex items-center gap-2 text-slate-700">
                                <span className="font-semibold">Tổng số lượt điều chỉnh:</span>
                                <Tag color="blue" className="m-0 font-semibold">
                                    {defenseScheduleAdjustmentLogs.length} lượt
                                </Tag>
                            </div>
                            {defenseScheduleAdjustmentLogs[0]?.createdAt && (
                                <span className="text-slate-500">
                                    Cập nhật gần nhất:{' '}
                                    <strong className="text-slate-700">
                                        {dayjs(defenseScheduleAdjustmentLogs[0].createdAt).format('DD/MM/YYYY HH:mm')}
                                    </strong>
                                </span>
                            )}
                        </div>

                        {defenseScheduleAdjustmentLogs.length === 0 && !loadingAdjustments ? (
                            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 py-10">
                                <Empty description="Chưa có lượt điều chỉnh ca thi nào trong hội đồng này" />
                            </div>
                        ) : (
                            <Table
                                columns={adjustmentColumns}
                                dataSource={defenseScheduleAdjustmentLogs}
                                rowKey="id"
                                loading={loadingAdjustments}
                                pagination={{ pageSize: 8, showSizeChanger: true, hideOnSinglePage: true }}
                                size="middle"
                                scroll={{ x: 820 }}
                                locale={{ emptyText: <Empty description="Chưa có lượt điều chỉnh ca thi nào" /> }}
                            />
                        )}
                    </div>
                </QueryPanel>
            </Modal>

            {/* Modal Điều chỉnh Ca & Thứ tự bảo vệ */}
            <Modal
                title={`Điều chỉnh Lịch bảo vệ cho SV ${adjustingReg?.student?.fullName || ''}`}
                open={isAdjustModalVisible}
                onOk={handleAdjustStudentSchedule}
                onCancel={() => {
                    setIsAdjustModalVisible(false);
                    setAdjustingReg(null);
                }}
                confirmLoading={submitLoading}
                destroyOnHidden
            >
                <div className="space-y-4 py-2">
                    <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Ca bảo vệ <span className="text-rose-500">*</span>
                        </label>
                        <Select
                            value={newShift}
                            onChange={setNewShift}
                            className="w-full"
                            options={[
                                { label: 'Ca Sáng (07:00 – 11:00)', value: 'MORNING' },
                                { label: 'Ca Chiều (13:00 – 17:00)', value: 'AFTERNOON' },
                            ]}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Số thứ tự trong ca <span className="text-rose-500">*</span>
                        </label>
                        <Input
                            type="number"
                            min={1}
                            max={30}
                            value={newOrderInShift}
                            onChange={(e) => setNewOrderInShift(e.target.value)}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Lý do điều chỉnh <span className="text-rose-500">*</span>
                        </label>
                        <Input.TextArea
                            rows={3}
                            placeholder="Nhập lý do điều chỉnh ca/thứ tự bảo vệ (bắt buộc)..."
                            value={adjustReason}
                            onChange={(e) => setAdjustReason(e.target.value)}
                            maxLength={500}
                            showCount
                        />
                    </div>
                </div>
            </Modal>

            {/* Modal Thay thế Thành viên Chấm */}
            <Modal
                title={`Thay thế Thành viên "${replacingMember?.lecturer?.fullName || ''}"`}
                open={isReplaceMemberModalVisible}
                onOk={handleReplaceCouncilMember}
                onCancel={() => {
                    setIsReplaceMemberModalVisible(false);
                    setReplacingMember(null);
                }}
                confirmLoading={submitLoading}
                destroyOnHidden
            >
                <QueryPanel query={lecturersQuery}>
                <div className="space-y-4 py-2">
                    <Alert
                        type="info"
                        title="Thay thế thành viên chấm điểm"
                        description="Thành viên mới sẽ tiếp quản chấm điểm cho các sinh viên trong hội đồng này."
                        showIcon
                    />
                    <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Giảng viên thay thế <span className="text-rose-500">*</span>
                        </label>
                        <Select
                            showSearch
                            placeholder="Chọn giảng viên thay thế"
                            optionFilterProp="label"
                            options={lecturerOptions}
                            value={newLecturerId}
                            onChange={setNewLecturerId}
                            className="w-full"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Lý do thay thế <span className="text-rose-500">*</span>
                        </label>
                        <Input.TextArea
                            rows={3}
                            placeholder="Nhập lý do thay thế thành viên (bắt buộc)..."
                            value={replaceReason}
                            onChange={(e) => setReplaceReason(e.target.value)}
                            maxLength={500}
                            showCount
                        />
                    </div>
                    <div className="pt-2">
                        <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700">
                            <input
                                type="checkbox"
                                checked={confirmLockedSheetOverride}
                                onChange={(e) => setConfirmLockedSheetOverride(e.target.checked)}
                            />
                            <span>Xác nhận ghi đè / mở lại phiếu nếu thành viên cũ đã từng chấm điểm</span>
                        </label>
                    </div>
                </div>
            </QueryPanel>
            </Modal>

            <ArchiveDetailDrawer
                open={Boolean(archiveDrawerRegId)}
                registrationId={archiveDrawerRegId}
                archiveRecord={archiveDrawerRegId ? councilArchiveMap.get(archiveDrawerRegId) : null}
                permissions={archivePermissions}
                onClose={() => setArchiveDrawerRegId(null)}
                onMutated={() => councilArchivesQuery.refetch()}
                onExportSingleZip={archivePermissions.canExport ? handleExportSingleArchiveZip : undefined}
                onOpenAiCrossCheck={handleOpenCrossCheck}
                onOpenCertificate={handleOpenCertificate}
            />

            <ArchiveBulkExportModal
                open={bulkExportModalOpen}
                defaultScope="COUNCIL"
                semesterId={council?.semesterId}
                councilId={council?.id}
                councilName={council?.name}
                onClose={() => setBulkExportModalOpen(false)}
            />

            <ArchivalCrossCheckModal
                open={crossCheckModalOpen}
                onClose={() => setCrossCheckModalOpen(false)}
                data={crossCheckData}
                loading={crossCheckLoading}
            />

            <ClearanceCertificateModal
                open={certModalOpen}
                onCancel={() => setCertModalOpen(false)}
                certificateData={certificateData}
            />

            <CouncilMinutesModal
                open={minutesModalOpen}
                onClose={() => setMinutesModalOpen(false)}
                councilId={council?.id}
            />
        </div>
        </QueryPanel>
    );
}
