import { useEffect, useMemo, useState } from 'react';
import {
    Tag,
    Button,
    Space,
    Modal,
    Radio,
    Popconfirm,
    Typography,
    Segmented,
    Empty,
    message,
} from 'antd';
import {
    CheckCircleOutlined,
    ClockCircleOutlined,
    CloseOutlined,
    DeleteOutlined,
    EditOutlined,
    EyeOutlined,
    FileAddOutlined,
    FileProtectOutlined,
    FileTextOutlined,
    PlusOutlined,
    SafetyCertificateOutlined,
    SendOutlined,
    TeamOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useQueryClient } from '@tanstack/react-query';
import ClearanceCertificateModal from '../forms/ClearanceCertificateModal';
import TopicDecisionDetailModal from '../decisions/TopicDecisionDetailModal';
import TopicDecisionEditorModal from '../decisions/TopicDecisionEditorModal';
import ResponsiveTable from '../common/ResponsiveTable';
import useMobileViewport from '../../hooks/useMobileViewport';
import { invalidateInstituteOperations } from '../../queries/instituteOperationsQueries';
import { useApproveDefenseResult } from '../../queries/gradingQueries';
import { oversightKeys } from '../../queries/oversightQueries';
import { bm02aKeys } from '../../queries/bm02aQueries';
import { dashboardKeys } from '../../queries/dashboardQueries';
import { usePeriodRegistrations } from '../../queries/periodQueries';
import { requireSuccess } from '../../queries/semesterQueries';
import {
    topicDecisionKeys,
    useDeleteDraftTopicDecisionMutation,
    usePublishTopicDecisionMutation,
    useTopicDecisionsQuery,
} from '../../queries/topicDecisionQueries';
import { queryKeys } from '../../query/queryKeys';
import api from '../../services/api';
import bm02aService from '../../services/bm02aService';
import archiveService from '../../services/archiveService';

const { Text } = Typography;

const ACADEMIC_TITLE_MAP = {
    PHO_GIAO_SU: 'PGS.TS',
    GIAO_SU: 'GS.TS',
    TIEN_SI: 'TS',
    THAC_SI: 'ThS',
    CU_NHAN: 'CN',
    KY_SU: 'KS',
};

const KIND_LABELS = {
    ASSIGNMENT_DECISION: { text: 'Quyết định giao đề tài', color: 'blue' },
    TITLE_ADJUSTMENT_APPENDIX: { text: 'Phụ lục điều chỉnh tên đề tài ĐATN', color: 'cyan' },
    CLEARANCE_CERTIFICATE: { text: 'Giấy xác nhận lưu chiểu', color: 'purple' },
    DEFENSE_RESULT_APPROVAL: { text: 'Phê duyệt kết quả bảo vệ', color: 'green' },
};

const STATUS_LABELS = {
    BM02_APPROVED: { text: 'Chờ lập QĐ', color: 'gold' },
    READY_FOR_DECISION: { text: 'Chờ lập QĐ', color: 'gold' },
    DRAFT: { text: 'Bản nháp', color: 'warning' },
    PUBLISHED: { text: 'Đã ban hành', color: 'success' },
    PENDING_DEPARTMENT_APPROVAL: { text: 'Chờ duyệt Phiếu đề nghị điều chỉnh tên đề tài ĐATN', color: 'orange' },
    APPROVED_PENDING_APPENDIX: { text: 'Chờ lập phụ lục', color: 'blue' },
    AWAITING_FINAL_APPROVAL: { text: 'Chờ phê duyệt kết quả', color: 'gold' },
};

function formatAcademicName(user) {
    if (!user) return '';
    const fullName = user.fullName || user.name || '';
    const rawTitle = String(user.academicTitle || '').trim();
    if (!rawTitle) return fullName;
    const mapped = ACADEMIC_TITLE_MAP[rawTitle.toUpperCase()] || rawTitle;
    const cleanTitle = String(mapped).replace(/\.+$/, '');
    return cleanTitle ? `${cleanTitle}. ${fullName}`.trim() : fullName;
}

function extractStudentNameFromQueueTitle(title = '') {
    const cleaned = String(title || '').replace(/^Chờ lập QĐ giao đề tài:\s*/i, '').trim();
    return cleaned || 'Sinh viên';
}

export default function DecisionQueue({
    scope,
    semester = null,
    semesterId,
    currentUser = null,
    canManageDecisions = true,
    canViewRegistrations = false,
    items = [],
    loading = false,
    pagination,
    onPageChange,
    selectedKind,
    selectedResourceId,
    isCrossDepartmentReadOnly = () => false,
}) {
    const queryClient = useQueryClient();
    const { isMobile } = useMobileViewport();
    const approveDefenseMutation = useApproveDefenseResult(scope, semesterId);
    const publishDecisionMutation = usePublishTopicDecisionMutation();
    const deleteDecisionMutation = useDeleteDraftTopicDecisionMutation();

    const [busyId, setBusyId] = useState(null);
    const [editingDraftLoadingId, setEditingDraftLoadingId] = useState(null);
    const [selectedRowKeys, setSelectedRowKeys] = useState([]);
    const [decisionStatusFilter, setDecisionStatusFilter] = useState('ALL');

    // Modals for Topic Decisions
    const [editorState, setEditorState] = useState({
        open: false,
        initialSelectedIds: [],
        draftDecision: null,
    });
    const [detailState, setDetailState] = useState({
        open: false,
        decisionId: null,
    });

    // Clearance certificate modal
    const [certModalOpen, setCertModalOpen] = useState(false);
    const [certData, setCertData] = useState(null);

    // Defense result approval modal
    const [approvalModal, setApprovalModal] = useState({ open: false, item: null });
    const [approvalOutcome, setApprovalOutcome] = useState('PASSED');

    // Phần 2 data: Danh sách Quyết định giao đề tài của học kỳ
    const topicDecisionsQuery = useTopicDecisionsQuery(
        { semesterId },
        { enabled: Boolean(semesterId) },
    );

    // Optional enrichment for candidate metadata (MSSV, Lớp, GVHD)
    const registrationsQuery = usePeriodRegistrations(
        scope,
        { semesterId, asInstituteDirector: 'true' },
        Boolean(semesterId) && Boolean(canViewRegistrations),
    );

    const registrationById = useMemo(() => {
        const map = new Map();
        const list = Array.isArray(registrationsQuery.data) ? registrationsQuery.data : [];
        for (const reg of list) {
            if (reg?.id) {
                map.set(Number(reg.id), reg);
            }
        }
        return map;
    }, [registrationsQuery.data]);

    // Phần 1: Sinh viên đủ điều kiện lập Quyết định
    const eligibleItems = useMemo(() => {
        return (Array.isArray(items) ? items : [])
            .filter((item) => (
                item?.kind === 'ASSIGNMENT_DECISION'
                && (
                    item.status === 'BM02_APPROVED'
                    || item.status === 'READY_FOR_DECISION'
                    || (Array.isArray(item.allowedActions) && item.allowedActions.includes('ISSUE_TOPIC_DECISION'))
                )
                && Number.isInteger(Number(item.registrationId))
                && Number(item.registrationId) > 0
            ))
            .map((item) => {
                const regId = Number(item.registrationId);
                const reg = registrationById.get(regId) || null;
                const student = reg?.student || {};
                const topic = reg?.topic || {};
                const mentor = topic?.mentor || {};
                return {
                    ...item,
                    registrationId: regId,
                    studentName: student.fullName || extractStudentNameFromQueueTitle(item.title),
                    studentCode: student.code || item.studentCode || '—',
                    studentClass: student.studentProfile?.className || student.className || '',
                    topicTitle: reg?.adjustedTitle || topic.title || item.subtitle || '—',
                    mentorName: formatAcademicName(mentor) || mentor.fullName || '',
                    enrichedRegistration: reg,
                };
            });
    }, [items, registrationById]);

    const eligibleCandidates = useMemo(
        () => eligibleItems.map((item) => {
            if (item.enrichedRegistration) {
                return item.enrichedRegistration;
            }
            return {
                id: item.registrationId,
                registrationId: item.registrationId,
                studentCodeSnapshot: item.studentCode,
                studentNameSnapshot: item.studentName,
                studentClassSnapshot: item.studentClass || '—',
                approvedTitleSnapshot: item.topicTitle,
                mentorNameSnapshot: item.mentorName || '—',
            };
        }),
        [eligibleItems],
    );

    // Other non-assignment-decision queue items (Phụ lục, Lưu chiểu, Phê duyệt kết quả)
    const otherQueueItems = useMemo(
        () => (Array.isArray(items) ? items : []).filter((item) => item?.kind !== 'ASSIGNMENT_DECISION'),
        [items],
    );

    // Reset/prune row selection when semester or eligible list changes
    useEffect(() => {
        setSelectedRowKeys([]);
    }, [semesterId]);

    useEffect(() => {
        const validSet = new Set(eligibleItems.map((item) => item.registrationId));
        setSelectedRowKeys((prev) => {
            const next = prev.filter((id) => validSet.has(id));
            return next.length === prev.length ? prev : next;
        });
    }, [eligibleItems]);

    const effectiveSemester = useMemo(() => {
        if (semester?.id) return semester;
        if (semesterId) return { id: Number(semesterId), name: semester?.name || '', code: semester?.code || '' };
        return null;
    }, [semester, semesterId]);

    const allDecisions = useMemo(
        () => (Array.isArray(topicDecisionsQuery.data) ? topicDecisionsQuery.data : []),
        [topicDecisionsQuery.data],
    );

    const decisionCounts = useMemo(() => {
        let draft = 0;
        let published = 0;
        for (const dec of allDecisions) {
            if (dec.status === 'PUBLISHED') published += 1;
            else draft += 1;
        }
        return { all: allDecisions.length, draft, published };
    }, [allDecisions]);

    const filteredDecisions = useMemo(() => {
        if (decisionStatusFilter === 'ALL') return allDecisions;
        return allDecisions.filter((dec) => dec.status === decisionStatusFilter);
    }, [allDecisions, decisionStatusFilter]);

    const refreshDecisionCaches = async () => {
        await Promise.all([
            invalidateInstituteOperations(queryClient, scope),
            queryClient.invalidateQueries({ queryKey: topicDecisionKeys.all }),
            queryClient.invalidateQueries({ queryKey: queryKeys.semesters.all(scope) }),
            queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) }),
            queryClient.invalidateQueries({ queryKey: bm02aKeys.queue(scope) }),
            queryClient.invalidateQueries({ queryKey: oversightKeys.archivesList(scope) }),
            queryClient.invalidateQueries({ queryKey: queryKeys.grading.all(scope) }),
            queryClient.invalidateQueries({ queryKey: dashboardKeys.stats(scope, semesterId) }),
            queryClient.invalidateQueries({ queryKey: dashboardKeys.adminActions(scope, semesterId) }),
            ...(semesterId ? [queryClient.invalidateQueries({ queryKey: dashboardKeys.overview(scope, semesterId) })] : []),
        ]);
    };

    const handleOpenCreateEditor = (initialIds) => {
        setEditorState({
            open: true,
            initialSelectedIds: Array.isArray(initialIds) ? initialIds : [],
            draftDecision: null,
        });
    };

    const handleOpenEditDraft = async (decisionOrSummary) => {
        if (!decisionOrSummary?.id) return;
        if (Array.isArray(decisionOrSummary.items)) {
            setDetailState({ open: false, decisionId: null });
            setEditorState({
                open: true,
                initialSelectedIds: [],
                draftDecision: decisionOrSummary,
            });
            return;
        }

        try {
            setEditingDraftLoadingId(decisionOrSummary.id);
            const fullDecision = await queryClient.fetchQuery({
                queryKey: topicDecisionKeys.detail(decisionOrSummary.id),
                queryFn: async () => requireSuccess(await api.get(`/topic-decisions/${decisionOrSummary.id}`)).data,
            });
            setDetailState({ open: false, decisionId: null });
            setEditorState({
                open: true,
                initialSelectedIds: [],
                draftDecision: fullDecision,
            });
        } catch (error) {
            message.error(error?.message || 'Không thể tải chi tiết bản nháp Quyết định.');
        } finally {
            setEditingDraftLoadingId(null);
        }
    };

    const handlePublishDecision = async (decisionId) => {
        try {
            setBusyId(`publish-${decisionId}`);
            await publishDecisionMutation.mutateAsync({ decisionId });
            message.success('Đã ban hành Quyết định giao đề tài và gửi thông báo tới sinh viên, GVHD.');
            await refreshDecisionCaches();
        } catch (error) {
            message.error(error?.message || 'Không thể ban hành Quyết định giao đề tài.');
        } finally {
            setBusyId(null);
        }
    };

    const handleDeleteDraftDecision = async (decisionId) => {
        try {
            setBusyId(`delete-${decisionId}`);
            await deleteDecisionMutation.mutateAsync(decisionId);
            message.success('Đã xóa bản nháp Quyết định giao đề tài.');
            await refreshDecisionCaches();
        } catch (error) {
            message.error(error?.message || 'Không thể xóa bản nháp Quyết định.');
        } finally {
            setBusyId(null);
        }
    };

    const runAction = async (itemId, fn, successMessage) => {
        try {
            setBusyId(itemId);
            const res = await fn();
            if (res && res.success === false) {
                throw res;
            }
            message.success(successMessage);
            await refreshDecisionCaches();
        } catch (error) {
            message.error(error?.message || 'Thao tác không thành công');
        } finally {
            setBusyId(null);
        }
    };

    const handleOpenCertificate = async (item) => {
        if (!item.registrationId) return;
        try {
            setBusyId(item.id);
            const res = await archiveService.getClearanceCertificate(item.registrationId);
            if (res?.success) {
                setCertData(res.data);
                setCertModalOpen(true);
            }
        } catch (error) {
            message.error(error?.message || 'Không thể tải Giấy xác nhận');
        } finally {
            setBusyId(null);
        }
    };

    const handleApproveResultSubmit = async () => {
        const item = approvalModal.item;
        if (!item?.registrationId) return;
        try {
            await approveDefenseMutation.mutateAsync({
                registrationId: item.registrationId,
                outcome: approvalOutcome,
            });
            message.success('Đã phê duyệt kết quả bảo vệ thành công');
            setApprovalModal({ open: false, item: null });
            await refreshDecisionCaches();
        } catch (error) {
            message.error(error?.message || 'Không thể phê duyệt kết quả bảo vệ');
        }
    };

    const renderEligibleAction = (record, isMobileCard = false) => {
        const canIssueRow = canManageDecisions
            && (!Array.isArray(record.allowedActions)
                || record.allowedActions.length === 0
                || record.allowedActions.includes('ISSUE_TOPIC_DECISION'));
        if (!canIssueRow) {
            return <Text type="secondary">Chỉ xem</Text>;
        }
        return (
            <Button
                type="primary"
                size={isMobileCard ? 'middle' : 'small'}
                icon={<FileAddOutlined />}
                style={{ backgroundColor: '#2563EB', borderColor: '#2563EB' }}
                className={`cursor-pointer font-medium ${isMobileCard ? 'min-h-[40px] w-full' : ''}`}
                onClick={() => handleOpenCreateEditor([record.registrationId])}
            >
                Lập QĐ
            </Button>
        );
    };

    const eligibleColumns = [
        {
            title: 'Sinh viên',
            key: 'student',
            width: 230,
            render: (_, record) => (
                <div>
                    <div className="font-semibold text-[#1E293B]">{record.studentName}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#334155]">
                        {record.studentCode && record.studentCode !== '—' && (
                            <span className="font-mono text-slate-600">{record.studentCode}</span>
                        )}
                        {record.studentClass && (
                            <Tag className="m-0 text-[11px]">{record.studentClass}</Tag>
                        )}
                        {record.department && (
                            <Tag className="m-0 text-[11px]">{record.department}</Tag>
                        )}
                    </div>
                </div>
            ),
        },
        {
            title: 'Đề tài đã duyệt đơn đăng ký',
            key: 'topic',
            render: (_, record) => (
                <div>
                    <div className="font-medium text-[#1E293B] leading-snug">{record.topicTitle}</div>
                    {record.mentorName && (
                        <div className="text-xs text-slate-500 mt-0.5">
                            GVHD: {record.mentorName}
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            width: 140,
            render: (status) => {
                const cfg = STATUS_LABELS[status] || { text: 'Chờ lập QĐ', color: 'gold' };
                return <Tag color={cfg.color}>{cfg.text}</Tag>;
            },
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 140,
            align: 'right',
            render: (_, record) => renderEligibleAction(record, false),
        },
    ];

    const renderDecisionListActions = (record, isMobileCard = false) => {
        const isDraft = record.status === 'DRAFT';
        const isPublishing = busyId === `publish-${record.id}`;
        const isDeleting = busyId === `delete-${record.id}`;
        const isLoadingEdit = editingDraftLoadingId === record.id;
        const btnSize = isMobileCard ? 'middle' : 'small';
        const touchClass = isMobileCard ? 'min-h-[40px]' : '';

        return (
            <Space size="small" wrap className={isMobileCard ? 'w-full' : 'justify-end'}>
                <Button
                    size={btnSize}
                    icon={<EyeOutlined />}
                    onClick={() => setDetailState({ open: true, decisionId: record.id })}
                    className={`cursor-pointer font-medium text-[#1E293B] border-[#CBD5E1] ${touchClass}`}
                >
                    Xem &amp; In A4
                </Button>

                {canManageDecisions && isDraft && (
                    <>
                        <Button
                            size={btnSize}
                            icon={<EditOutlined />}
                            loading={isLoadingEdit}
                            onClick={() => handleOpenEditDraft(record)}
                            className={`cursor-pointer text-[#334155] ${touchClass}`}
                        >
                            Chỉnh sửa
                        </Button>

                        <Popconfirm
                            title="Ban hành Quyết định giao đề tài?"
                            description="Quyết định sẽ chính thức có hiệu lực, gửi thông báo tới sinh viên & GVHD và kích hoạt hạn 07 ngày điều chỉnh tên đề tài."
                            okText="Ban hành"
                            cancelText="Hủy"
                            okButtonProps={{
                                style: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
                            }}
                            onConfirm={() => handlePublishDecision(record.id)}
                        >
                            <Button
                                type="primary"
                                size={btnSize}
                                icon={<SendOutlined />}
                                loading={isPublishing}
                                style={{ backgroundColor: '#2563EB', borderColor: '#2563EB' }}
                                className={`cursor-pointer font-medium ${touchClass}`}
                            >
                                Ban hành
                            </Button>
                        </Popconfirm>

                        <Popconfirm
                            title="Xóa bản nháp Quyết định?"
                            description="Bản nháp sẽ bị xóa vĩnh viễn và các sinh viên sẽ trở lại danh sách chờ lập Quyết định."
                            okText="Xóa"
                            cancelText="Hủy"
                            okButtonProps={{ danger: true }}
                            onConfirm={() => handleDeleteDraftDecision(record.id)}
                        >
                            <Button
                                danger
                                size={btnSize}
                                icon={<DeleteOutlined />}
                                loading={isDeleting}
                                className={`cursor-pointer ${touchClass}`}
                            >
                                Xóa
                            </Button>
                        </Popconfirm>
                    </>
                )}
            </Space>
        );
    };

    const decisionListColumns = [
        {
            title: 'Số Quyết định',
            dataIndex: 'decisionNumber',
            key: 'decisionNumber',
            width: 210,
            render: (decisionNumber, record) => (
                <button
                    type="button"
                    onClick={() => setDetailState({ open: true, decisionId: record.id })}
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
            title: 'Số sinh viên',
            dataIndex: 'itemCount',
            key: 'itemCount',
            width: 120,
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
                    {val ? dayjs(val).format('DD/MM/YYYY HH:mm') : 'Chưa công bố'}
                </span>
            ),
        },
        {
            title: 'Người ký',
            key: 'issuedBy',
            width: 190,
            render: (_, record) => (
                <span className="text-xs font-medium text-[#334155]">
                    {formatAcademicName(record.issuedBy) || 'Chưa cập nhật'}
                </span>
            ),
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 310,
            align: 'right',
            render: (_, record) => renderDecisionListActions(record, false),
        },
    ];

    const renderOtherQueueActions = (record, isMobileCard = false) => {
        const actions = Array.isArray(record.allowedActions) ? record.allowedActions : [];
        const isBusy = busyId === record.id;
        const btnSize = isMobileCard ? 'middle' : 'small';
        const touchClass = isMobileCard ? 'min-h-[40px]' : '';

        return (
            <Space wrap size="small" className={isMobileCard ? 'w-full' : undefined}>
                {record.kind === 'CLEARANCE_CERTIFICATE' && record.registrationId && (
                    <Button
                        size={btnSize}
                        icon={<EyeOutlined />}
                        className={touchClass}
                        onClick={() => handleOpenCertificate(record)}
                    >
                        Xem giấy
                    </Button>
                )}

                {actions.includes('APPROVE_BM02A_DEPARTMENT') && (
                    <Popconfirm
                        title="Phê duyệt Phiếu đề nghị điều chỉnh tên đề tài ĐATN?"
                        okText="Phê duyệt"
                        cancelText="Hủy"
                        onConfirm={() =>
                            runAction(
                                record.id,
                                () => bm02aService.departmentSign(record.resourceId, { decision: 'APPROVED' }),
                                'Đã phê duyệt Phiếu đề nghị điều chỉnh tên đề tài ĐATN',
                            )
                        }
                    >
                        <Button
                            type="primary"
                            size={btnSize}
                            icon={<CheckCircleOutlined />}
                            loading={isBusy}
                            className={touchClass}
                        >
                            Duyệt Phiếu điều chỉnh
                        </Button>
                    </Popconfirm>
                )}

                {actions.includes('CREATE_APPENDIX_DRAFT') && (
                    <Popconfirm
                        title="Tạo dự thảo phụ lục điều chỉnh tên đề tài?"
                        okText="Tạo dự thảo"
                        cancelText="Hủy"
                        onConfirm={() =>
                            runAction(
                                record.id,
                                () =>
                                    bm02aService.createAppendix({
                                        decisionId: record.decisionId,
                                        appendixNumber: record.appendixNumber || `PL-${record.resourceId}`,
                                        bm02aRequestIds: [record.resourceId],
                                        signedDate: new Date().toISOString(),
                                    }),
                                'Đã tạo dự thảo phụ lục',
                            )
                        }
                    >
                        <Button
                            type="primary"
                            size={btnSize}
                            icon={<PlusOutlined />}
                            loading={isBusy}
                            className={touchClass}
                        >
                            Tạo dự thảo phụ lục
                        </Button>
                    </Popconfirm>
                )}

                {actions.includes('ISSUE_APPENDIX') && (
                    <Popconfirm
                        title="Ban hành Phụ lục điều chỉnh tên đề tài?"
                        okText="Ban hành"
                        cancelText="Hủy"
                        onConfirm={() =>
                            runAction(
                                record.id,
                                () =>
                                    bm02aService.issueAppendix(record.resourceId, {
                                        signedDate: new Date().toISOString(),
                                    }),
                                'Đã ban hành phụ lục điều chỉnh',
                            )
                        }
                    >
                        <Button
                            type="primary"
                            size={btnSize}
                            icon={<FileProtectOutlined />}
                            loading={isBusy}
                            className={touchClass}
                        >
                            Ban hành phụ lục
                        </Button>
                    </Popconfirm>
                )}

                {actions.includes('SIGN_CLEARANCE_CERTIFICATE') && (
                    <Popconfirm
                        title="Ký số Giấy xác nhận hoàn thành đồ án?"
                        okText="Ký xác nhận"
                        cancelText="Hủy"
                        onConfirm={() =>
                            runAction(
                                record.id,
                                () => archiveService.signClearanceCertificate(record.resourceId),
                                'Đã ký Giấy xác nhận hoàn thành',
                            )
                        }
                    >
                        <Button
                            type="primary"
                            size={btnSize}
                            icon={<SafetyCertificateOutlined />}
                            loading={isBusy}
                            className={touchClass}
                        >
                            Ký giấy xác nhận
                        </Button>
                    </Popconfirm>
                )}

                {actions.includes('APPROVE_DEFENSE_RESULT') && (
                    <Button
                        type="primary"
                        size={btnSize}
                        icon={<CheckCircleOutlined />}
                        className={touchClass}
                        onClick={() => {
                            setApprovalOutcome('PASSED');
                            setApprovalModal({ open: true, item: record });
                        }}
                    >
                        Phê duyệt kết quả
                    </Button>
                )}

                {actions.length === 0 && record.kind !== 'CLEARANCE_CERTIFICATE' && (
                    <Text type="secondary">Chỉ xem</Text>
                )}
            </Space>
        );
    };

    const otherQueueColumns = [
        {
            title: 'Loại nghiệp vụ',
            dataIndex: 'kind',
            key: 'kind',
            width: 210,
            render: (kind) => {
                const cfg = KIND_LABELS[kind] || { text: kind, color: 'default' };
                return <Tag color={cfg.color}>{cfg.text}</Tag>;
            },
        },
        {
            title: 'Hồ sơ / Nội dung',
            key: 'title',
            render: (_, record) => (
                <div>
                    <div className="font-semibold text-[#1E293B]">{record.title}</div>
                    {record.subtitle && (
                        <Text type="secondary" className="text-xs">
                            {record.subtitle}
                        </Text>
                    )}
                    <div className="mt-1 flex flex-wrap gap-1">
                        {record.department && <Tag>{record.department}</Tag>}
                        {record.kind !== 'DEFENSE_RESULT_APPROVAL' && isCrossDepartmentReadOnly(record.department) && (
                            <Tag color="orange" icon={<EyeOutlined />}>
                                Ngoài ngành · Chỉ xem
                            </Tag>
                        )}
                        {record.councilName && <Tag color="geekblue">{record.councilName}</Tag>}
                    </div>
                </div>
            ),
        },
        {
            title: 'Hạn xử lý',
            dataIndex: 'dueAt',
            key: 'dueAt',
            width: 145,
            render: (dueAt) => {
                if (!dueAt) return <Text type="secondary">Không giới hạn</Text>;
                const parsed = dayjs(dueAt);
                const isOverdue = parsed.isValid() && parsed.isBefore(dayjs());
                return (
                    <Space size={4}>
                        <ClockCircleOutlined className={isOverdue ? 'text-red-500' : 'text-slate-400'} />
                        <Text type={isOverdue ? 'danger' : undefined}>
                            {parsed.isValid() ? parsed.format('DD/MM/YYYY') : dueAt}
                        </Text>
                    </Space>
                );
            },
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            width: 170,
            render: (status) => {
                const cfg = STATUS_LABELS[status] || { text: status, color: 'default' };
                return <Tag color={cfg.color}>{cfg.text}</Tag>;
            },
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 260,
            render: (_, record) => renderOtherQueueActions(record, false),
        },
    ];

    return (
        <div className="space-y-6">
            {/* Phần 1: Sinh viên đủ điều kiện lập Quyết định */}
            <section className="rounded-xl border border-[#E4E5E7] bg-white overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 bg-[#F8FAFC] border-b border-[#E4E5E7]">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2563EB]/10 text-[#2563EB]">
                            <TeamOutlined />
                        </span>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-sm font-bold text-[#1E293B] m-0">
                                    Sinh viên đủ điều kiện lập Quyết định
                                </h3>
                                <Tag color={eligibleItems.length > 0 ? 'blue' : 'default'} className="m-0 font-mono font-semibold">
                                    {eligibleItems.length} sinh viên
                                </Tag>
                            </div>
                            <p className="text-xs text-[#334155] m-0 mt-0.5">
                                Sinh viên đã được duyệt đơn đăng ký và chưa thuộc Quyết định giao đề tài nào. Chọn từng sinh viên hoặc chọn hàng loạt để lập đợt Quyết định.
                            </p>
                        </div>
                    </div>

                    {canManageDecisions && eligibleItems.length > 0 && (
                        <Button
                            type="primary"
                            icon={<FileAddOutlined />}
                            style={{ backgroundColor: '#2563EB', borderColor: '#2563EB' }}
                            className="cursor-pointer font-semibold shrink-0 w-full sm:w-auto min-h-[40px] sm:min-h-0"
                            onClick={() => handleOpenCreateEditor(
                                selectedRowKeys.length > 0
                                    ? selectedRowKeys
                                    : eligibleItems.map((item) => item.registrationId),
                            )}
                        >
                            {selectedRowKeys.length > 0
                                ? `Lập quyết định (${selectedRowKeys.length})`
                                : 'Lập quyết định'}
                        </Button>
                    )}
                </div>

                {canManageDecisions && selectedRowKeys.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-blue-50/70 border-b border-[#2563EB]/20">
                        <span className="text-xs font-semibold text-[#1E293B]">
                            Đã chọn <span className="font-mono text-[#2563EB]">{selectedRowKeys.length}</span> / {eligibleItems.length} sinh viên
                        </span>
                        <Space wrap size="small" className="w-full sm:w-auto">
                            <Button
                                size={isMobile ? 'middle' : 'small'}
                                icon={<CloseOutlined />}
                                onClick={() => setSelectedRowKeys([])}
                                className="cursor-pointer min-h-[40px] sm:min-h-0"
                            >
                                Bỏ chọn
                            </Button>
                            <Button
                                type="primary"
                                size={isMobile ? 'middle' : 'small'}
                                icon={<FileAddOutlined />}
                                style={{ backgroundColor: '#2563EB', borderColor: '#2563EB' }}
                                className="cursor-pointer font-semibold min-h-[40px] sm:min-h-0"
                                onClick={() => handleOpenCreateEditor(selectedRowKeys)}
                            >
                                Lập quyết định ({selectedRowKeys.length})
                            </Button>
                        </Space>
                    </div>
                )}

                <div className="p-3 sm:p-4">
                    {eligibleItems.length === 0 && !loading ? (
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description="Hiện chưa có sinh viên nào chờ lập Quyết định giao đề tài trong học kỳ này."
                        />
                    ) : (
                        <ResponsiveTable
                            rowKey="registrationId"
                            size="middle"
                            columns={eligibleColumns}
                            dataSource={eligibleItems}
                            loading={loading}
                            rowSelection={canManageDecisions ? {
                                selectedRowKeys,
                                onChange: (keys) => setSelectedRowKeys(keys),
                                preserveSelectedRowKeys: true,
                            } : undefined}
                            rowClassName={(record) => (
                                selectedKind === 'ASSIGNMENT_DECISION'
                                && selectedResourceId
                                && String(record.registrationId) === String(selectedResourceId)
                                    ? 'bg-amber-50'
                                    : ''
                            )}
                            pagination={{
                                pageSize: 10,
                                hideOnSinglePage: true,
                                showSizeChanger: false,
                            }}
                            mobileCardRender={(record, { checkbox }) => {
                                const statusCfg = STATUS_LABELS[record.status] || { text: 'Chờ lập QĐ', color: 'gold' };
                                const isHighlighted = Boolean(
                                    selectedKind === 'ASSIGNMENT_DECISION'
                                    && selectedResourceId
                                    && String(record.registrationId) === String(selectedResourceId),
                                );
                                return (
                                    <div className={`space-y-2.5 ${isHighlighted ? 'rounded-lg bg-amber-50/70 -m-1 p-1' : ''}`}>
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="flex items-start gap-2 min-w-0">
                                                {checkbox && <span className="pt-0.5 shrink-0">{checkbox}</span>}
                                                <div className="min-w-0">
                                                    <div className="font-semibold text-sm text-[#1E293B] break-words">
                                                        {record.studentName}
                                                    </div>
                                                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#334155]">
                                                        {record.studentCode && record.studentCode !== '—' && (
                                                            <span className="font-mono text-slate-600">{record.studentCode}</span>
                                                        )}
                                                        {record.studentClass && (
                                                            <Tag className="m-0 text-[11px]">{record.studentClass}</Tag>
                                                        )}
                                                        {record.department && (
                                                            <Tag className="m-0 text-[11px]">{record.department}</Tag>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                            <Tag color={statusCfg.color} className="m-0 shrink-0">{statusCfg.text}</Tag>
                                        </div>

                                        <div className="space-y-1 text-xs">
                                            <div className="font-medium text-[#1E293B] leading-snug break-words">
                                                {record.topicTitle}
                                            </div>
                                            {record.mentorName && (
                                                <div className="text-slate-500">
                                                    GVHD: {record.mentorName}
                                                </div>
                                            )}
                                        </div>

                                        <div className="pt-2 border-t border-slate-100">
                                            {renderEligibleAction(record, true)}
                                        </div>
                                    </div>
                                );
                            }}
                        />
                    )}
                </div>
            </section>

            {/* Phần 2: Danh sách Quyết định đã lập & đã ban hành */}
            <section className="rounded-xl border border-[#E4E5E7] bg-white overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 bg-[#F8FAFC] border-b border-[#E4E5E7]">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1E293B] text-white">
                            <FileTextOutlined />
                        </span>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-sm font-bold text-[#1E293B] m-0">
                                    Danh sách Quyết định đã lập &amp; đã ban hành
                                </h3>
                                <Tag color="default" className="m-0 font-mono font-semibold">
                                    {allDecisions.length} đợt QĐ
                                </Tag>
                            </div>
                            <p className="text-xs text-[#334155] m-0 mt-0.5">
                                Tra cứu toàn bộ bản nháp và Quyết định giao đề tài đã ban hành của học kỳ để xem, in A4 hoặc xuất Excel.
                            </p>
                        </div>
                    </div>

                    <Segmented
                        block={isMobile}
                        size={isMobile ? 'small' : 'middle'}
                        className={isMobile ? 'w-full' : undefined}
                        value={decisionStatusFilter}
                        onChange={setDecisionStatusFilter}
                        options={[
                            { label: `Tất cả (${decisionCounts.all})`, value: 'ALL' },
                            { label: `Bản nháp (${decisionCounts.draft})`, value: 'DRAFT' },
                            { label: `Đã ban hành (${decisionCounts.published})`, value: 'PUBLISHED' },
                        ]}
                    />
                </div>

                <div className="p-3 sm:p-4">
                    <ResponsiveTable
                        rowKey="id"
                        size="middle"
                        columns={decisionListColumns}
                        dataSource={filteredDecisions}
                        loading={topicDecisionsQuery.isPending || topicDecisionsQuery.isFetching}
                        mobileEmptyText="Chưa có Quyết định giao đề tài nào phù hợp với bộ lọc."
                        locale={{
                            emptyText: (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description="Chưa có Quyết định giao đề tài nào phù hợp với bộ lọc."
                                />
                            ),
                        }}
                        rowClassName={(record) => (
                            selectedKind === 'ASSIGNMENT_DECISION'
                            && selectedResourceId
                            && String(record.id) === String(selectedResourceId)
                                ? 'bg-amber-50'
                                : ''
                        )}
                        pagination={{
                            pageSize: 10,
                            hideOnSinglePage: true,
                            showSizeChanger: false,
                        }}
                        mobileCardRender={(record) => {
                            const isPublished = record.status === 'PUBLISHED';
                            const isHighlighted = Boolean(
                                selectedKind === 'ASSIGNMENT_DECISION'
                                && selectedResourceId
                                && String(record.id) === String(selectedResourceId),
                            );
                            return (
                                <div className={`space-y-2.5 ${isHighlighted ? 'rounded-lg bg-amber-50/70 -m-1 p-1' : ''}`}>
                                    <div className="flex items-start justify-between gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setDetailState({ open: true, decisionId: record.id })}
                                            className="font-mono font-semibold text-sm text-[#1E293B] hover:text-[#2563EB] bg-transparent border-0 p-0 text-left cursor-pointer break-all"
                                        >
                                            {record.decisionNumber || `QĐ #${record.id}`}
                                        </button>
                                        <Tag
                                            color={isPublished ? 'success' : 'warning'}
                                            className="m-0 font-semibold shrink-0"
                                        >
                                            {isPublished ? 'Đã ban hành' : 'Bản nháp'}
                                        </Tag>
                                    </div>

                                    <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 px-2.5 py-2 text-xs">
                                        <div>
                                            <span className="text-slate-500">Số sinh viên: </span>
                                            <span className="font-mono font-semibold text-[#1E293B]">
                                                {Number(record.itemCount ?? 0)} SV
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-slate-500">Ngày ký: </span>
                                            <span className="font-mono text-[#334155]">
                                                {record.decisionDate ? dayjs(record.decisionDate).format('DD/MM/YYYY') : '—'}
                                            </span>
                                        </div>
                                        <div className="col-span-2">
                                            <span className="text-slate-500">Công bố: </span>
                                            <span className="font-mono text-[#334155]">
                                                {record.decisionPublishedAt ? dayjs(record.decisionPublishedAt).format('DD/MM/YYYY HH:mm') : 'Chưa công bố'}
                                            </span>
                                        </div>
                                        <div className="col-span-2 truncate">
                                            <span className="text-slate-500">Người ký: </span>
                                            <span className="font-medium text-[#334155]">
                                                {formatAcademicName(record.issuedBy) || 'Chưa cập nhật'}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="pt-1">
                                        {renderDecisionListActions(record, true)}
                                    </div>
                                </div>
                            );
                        }}
                    />
                </div>
            </section>

            {/* Phần 3 (nếu có): Các hồ sơ nghiệp vụ khác trong hàng đợi Quyết định */}
            {otherQueueItems.length > 0 && (
                <section className="rounded-xl border border-[#E4E5E7] bg-white overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 bg-[#F8FAFC] border-b border-[#E4E5E7]">
                        <div className="flex items-center gap-2.5">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-200/80 text-[#1E293B]">
                                <FileProtectOutlined />
                            </span>
                            <div>
                                <h3 className="text-sm font-bold text-[#1E293B] m-0">
                                    Hồ sơ nghiệp vụ khác chờ xử lý ({otherQueueItems.length})
                                </h3>
                                <p className="text-xs text-[#334155] m-0 mt-0.5">
                                    Phụ lục điều chỉnh tên đề tài, Giấy xác nhận lưu chiểu và Phê duyệt kết quả bảo vệ.
                                </p>
                            </div>
                        </div>
                    </div>
                    <div className="p-3 sm:p-4">
                        <ResponsiveTable
                            rowKey="id"
                            size="middle"
                            columns={otherQueueColumns}
                            dataSource={otherQueueItems}
                            loading={loading}
                            rowClassName={(record) => (
                                selectedKind
                                && selectedResourceId
                                && record.kind === selectedKind
                                && String(record.resourceId) === String(selectedResourceId)
                                    ? 'bg-amber-50'
                                    : ''
                            )}
                            pagination={
                                pagination
                                    ? {
                                          current: pagination.page,
                                          pageSize: pagination.pageSize,
                                          total: pagination.total,
                                          onChange: onPageChange,
                                          showSizeChanger: false,
                                          hideOnSinglePage: true,
                                      }
                                    : false
                            }
                            mobileCardRender={(record) => {
                                const kindCfg = KIND_LABELS[record.kind] || { text: record.kind, color: 'default' };
                                const statusCfg = STATUS_LABELS[record.status] || { text: record.status, color: 'default' };
                                const isHighlighted = Boolean(
                                    selectedKind
                                    && selectedResourceId
                                    && record.kind === selectedKind
                                    && String(record.resourceId) === String(selectedResourceId),
                                );
                                const dueParsed = record.dueAt ? dayjs(record.dueAt) : null;
                                const isOverdue = Boolean(dueParsed && dueParsed.isValid() && dueParsed.isBefore(dayjs()));

                                return (
                                    <div className={`space-y-2.5 ${isHighlighted ? 'rounded-lg bg-amber-50/70 -m-1 p-1' : ''}`}>
                                        <div className="flex items-start justify-between gap-2">
                                            <Tag color={kindCfg.color} className="m-0 whitespace-normal">{kindCfg.text}</Tag>
                                            <Tag color={statusCfg.color} className="m-0 shrink-0">{statusCfg.text}</Tag>
                                        </div>

                                        <div className="space-y-1 min-w-0">
                                            <div className="font-semibold text-sm text-[#1E293B] leading-snug break-words">
                                                {record.title}
                                            </div>
                                            {record.subtitle && (
                                                <div className="text-xs text-slate-600 break-words">
                                                    {record.subtitle}
                                                </div>
                                            )}
                                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs">
                                                {record.department && <Tag className="m-0">{record.department}</Tag>}
                                                {record.councilName && <Tag color="geekblue" className="m-0">{record.councilName}</Tag>}
                                                <span className={isOverdue ? 'text-red-600 font-medium' : 'text-slate-500'}>
                                                    Hạn: {record.dueAt ? (dueParsed?.isValid() ? dueParsed.format('DD/MM/YYYY') : record.dueAt) : 'Không giới hạn'}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="pt-2 border-t border-slate-100">
                                            {renderOtherQueueActions(record, true)}
                                        </div>
                                    </div>
                                );
                            }}
                        />
                    </div>
                </section>
            )}

            {/* Modal Lập / Chỉnh sửa Quyết định giao đề tài */}
            <TopicDecisionEditorModal
                open={editorState.open}
                semester={effectiveSemester}
                candidates={eligibleCandidates}
                initialSelectedIds={editorState.initialSelectedIds}
                draftDecision={editorState.draftDecision}
                currentUser={currentUser}
                onClose={() => setEditorState({ open: false, initialSelectedIds: [], draftDecision: null })}
                onSuccess={async () => {
                    setSelectedRowKeys([]);
                    await refreshDecisionCaches();
                }}
            />

            {/* Modal Xem & In A4 Quyết định giao đề tài */}
            <TopicDecisionDetailModal
                open={detailState.open}
                decisionId={detailState.decisionId}
                canManage={canManageDecisions}
                onClose={() => setDetailState({ open: false, decisionId: null })}
                onEditDraft={(decision) => handleOpenEditDraft(decision)}
                onPublished={async () => {
                    await refreshDecisionCaches();
                }}
                onDeleted={async () => {
                    await refreshDecisionCaches();
                }}
            />

            <ClearanceCertificateModal
                open={certModalOpen}
                onClose={() => {
                    setCertModalOpen(false);
                    setCertData(null);
                }}
                certificateData={certData}
            />

            <Modal
                open={approvalModal.open}
                title="Phê duyệt kết quả bảo vệ"
                onCancel={() => setApprovalModal({ open: false, item: null })}
                onOk={handleApproveResultSubmit}
                okText="Xác nhận phê duyệt"
                cancelText="Hủy"
                confirmLoading={approveDefenseMutation.isPending}
            >
                <div className="space-y-4">
                    <Text strong>{approvalModal.item?.title}</Text>
                    <div>
                        <Radio.Group
                            value={approvalOutcome}
                            onChange={(e) => setApprovalOutcome(e.target.value)}
                        >
                            <Space direction="vertical">
                                <Radio value="PASSED">Đạt</Radio>
                                <Radio value="FAILED">Không đạt</Radio>
                            </Space>
                        </Radio.Group>
                    </div>
                </div>
            </Modal>
        </div>
    );
}
