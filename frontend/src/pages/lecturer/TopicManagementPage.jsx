import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Empty, message, Modal, Popconfirm, Select, Progress, Tag, Tooltip } from 'antd';
import {
    CopyOutlined,
    PlusOutlined,
    EditOutlined,
    DeleteOutlined,
    AuditOutlined,
    CloseOutlined,
    SearchOutlined,
    CalendarOutlined,
    BookOutlined,
    ExclamationCircleOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    UserOutlined,
    FilterOutlined,
    ReloadOutlined,
} from '@ant-design/icons';
import { topicService } from '../../services/topicService';
import aiService from '../../services/aiService';
import TopicSimilarityModal from '../../components/topics/TopicSimilarityModal';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { useSemesters } from '../../queries/semesterQueries';
import { useTopics, useTopicMutation, useCloneableTopics, useProjectCatalogs } from '../../queries/topicQueries';
import { useBm02aQueue } from '../../queries/bm02aQueries';
import { getEffectivePermissions } from '../../auth/policyEvaluator';
import QueryPanel from '../../components/common/QueryPanel';
import ContentSkeleton from '../../components/common/ContentSkeleton';
import AuthorizedAction from '../../components/common/AuthorizedAction';
import ResponsiveTable from '../../components/common/ResponsiveTable';
import useMobileViewport from '../../hooks/useMobileViewport';
import { formatSemesterLabel } from '../../utils/semesterDisplay';

/**
 * TopicManagementPage — 100% OpenDesign Golden Standard
 * Replicates the exact layout, DOM hierarchy, and CSS classes from lecturer-dacn-prototype.html (view-topics):
 * - Segmented tabs: Tất cả, Đã duyệt, Đang tuyển, Chờ duyệt BCN
 * - Search bar with instant filtering
 * - Strict 1 SV / 1 Đề tài quota visualization
 * - Modal propose new topic & clone topics from previous semesters
 */
export default function TopicManagementPage() {
    const user = useAuthStore((s) => s.user);
    const { isMobile } = useMobileViewport();
    const scope = queryKeys.scope(user);
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const VALID_TABS = ['all', 'in_progress', 'open', 'rejected', 'warning', 'pending'];

    const semestersQuery = useSemesters(scope);
    const semesters = semestersQuery.data || [];
    const catalogsQuery = useProjectCatalogs(scope);
    const catalogs = catalogsQuery.data || [];
    const topicsQuery = useTopics(scope, { mentorId: user?.id });
    const topicMutation = useTopicMutation(scope);
    const canSignBm02a = useMemo(
        () => getEffectivePermissions(user).has('BM02A_ADVISOR_SIGN'),
        [user],
    );
    const bm02aQueueQuery = useBm02aQueue(scope, canSignBm02a);
    const bm02aByRegistrationId = useMemo(() => {
        const map = {};
        const queue = Array.isArray(bm02aQueueQuery.data) ? bm02aQueueQuery.data : [];
        for (const req of queue) {
            if (req?.status !== 'PENDING_ADVISOR') continue;
            const regId = req.registrationId ?? req.registration?.id;
            if (regId && req.id && !map[regId]) {
                map[regId] = req.id;
            }
        }
        return map;
    }, [bm02aQueueQuery.data]);

    const [searchText, setSearchText] = useState('');
    const initialTabParam = searchParams.get('tab');
    const [activeTab, setActiveTabState] = useState(
        VALID_TABS.includes(initialTabParam) ? initialTabParam : 'all',
    );

    useEffect(() => {
        const tabParam = searchParams.get('tab');
        if (tabParam && VALID_TABS.includes(tabParam) && tabParam !== activeTab) {
            setActiveTabState(tabParam);
        }
    }, [searchParams]);

    const setActiveTab = (nextTab) => {
        setActiveTabState(nextTab);
        const nextParams = new URLSearchParams(searchParams);
        if (nextTab === 'all') {
            nextParams.delete('tab');
        } else {
            nextParams.set('tab', nextTab);
        }
        setSearchParams(nextParams, { replace: true });
    };

    // Modals
    const [newTopicModalOpen, setNewTopicModalOpen] = useState(false);
    const [editingTopic, setEditingTopic] = useState(null);
    const [deletingId, setDeletingId] = useState(null);
    const [cloneModalOpen, setCloneModalOpen] = useState(false);
    const cloneableQuery = useCloneableTopics(scope, undefined, cloneModalOpen);
    const cloneableTopics = cloneableQuery.data || [];
    const loadingCloneable = cloneableQuery.isFetching;
    const [selectedTopicIds, setSelectedTopicIds] = useState([]);
    const [cloning, setCloning] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [reviewModalOpen, setReviewModalOpen] = useState(false);
    const [selectedPendingTopic, setSelectedPendingTopic] = useState(null);
    const [reviewRejectReason, setReviewRejectReason] = useState('');
    const [reviewSubmitting, setReviewSubmitting] = useState(false);

    // AI Similarity Checker state
    const [similarityModalOpen, setSimilarityModalOpen] = useState(false);
    const [similarityLoading, setSimilarityLoading] = useState(false);
    const [similarityData, setSimilarityData] = useState(null);

    const handleCheckSimilarity = async () => {
        if (!title.trim()) {
            message.warning('Vui lòng nhập tên đề tài trước khi kiểm tra tính mới với AI.');
            return;
        }
        setSimilarityModalOpen(true);
        setSimilarityLoading(true);
        try {
            const res = await aiService.checkTopicSimilarity({
                title: title.trim(),
                summary: description.trim(),
                semesterId: selectedSemesterId || null,
                excludeTopicId: editingTopic?.id || undefined,
            });
            if (res.success) {
                setSimilarityData(res.data);
            } else {
                message.error(res.message || 'Không thể kiểm tra tính mới đề tài');
            }
        } catch (err) {
            message.error(err?.message || 'Lỗi khi gọi AI kiểm tra tính mới');
        } finally {
            setSimilarityLoading(false);
        }
    };

    const handleSelectSuggestedTitle = (newTitle) => {
        setTitle(newTitle);
        setSimilarityModalOpen(false);
        message.success('Đã áp dụng tên đề tài gợi ý!');
    };

    // Semesters & Filter State
    const [selectedSemesterId, setSelectedSemesterId] = useState(null);
    const [filterSemesterId, setFilterSemesterId] = useState('ALL');
    const [filterCatalog, setFilterCatalog] = useState(null);
    const [sortBy, setSortBy] = useState('attention');

    // New Topic Form State
    const [title, setTitle] = useState('');
    const [selectedProjectCatalogId, setSelectedProjectCatalogId] = useState(null);
    const [tags, setTags] = useState('');
    const [description, setDescription] = useState('');
    const [requirements, setRequirements] = useState('');

    useEffect(() => {
        if (catalogs.length > 0 && !selectedProjectCatalogId) {
            setSelectedProjectCatalogId(catalogs[0].id);
        }
    }, [catalogs, selectedProjectCatalogId]);

    const ongoingSemester = useMemo(() => {
        return (
            semesters.find((s) => s.status === 'ONGOING' || s.isActive) ||
            semesters.find((s) => s.status === 'REGISTRATION') ||
            semesters[0] ||
            null
        );
    }, [semesters]);

    const targetSemester = useMemo(() => {
        if (filterSemesterId !== 'ALL') {
            return semesters.find((s) => s.id === Number(filterSemesterId)) || ongoingSemester;
        }
        return ongoingSemester;
    }, [filterSemesterId, semesters, ongoingSemester]);

    const { isRegistrationPhase, registrationPhaseBlockReason } = useMemo(() => {
        if (!targetSemester) {
            return {
                isRegistrationPhase: false,
                registrationPhaseBlockReason: 'Chưa có đợt đồ án khả dụng để đề xuất đề tài mới.',
            };
        }

        const statusMap = {
            UPCOMING: 'Sắp diễn ra',
            ONGOING: 'Đang thực hiện',
            DEFENSE: 'Bảo vệ đồ án',
            COMPLETED: 'Đã kết thúc',
        };

        if (targetSemester.status === 'COMPLETED') {
            return {
                isRegistrationPhase: false,
                registrationPhaseBlockReason: 'Đợt đồ án đã kết thúc, không thể đề xuất đề tài mới.',
            };
        }

        const hasWindow = targetSemester.startDate && targetSemester.registrationDeadline;
        if (hasWindow) {
            const now = Date.now();
            const start = new Date(targetSemester.startDate).getTime();
            const deadline = new Date(targetSemester.registrationDeadline).getTime();
            const inWindow = !Number.isNaN(start) && !Number.isNaN(deadline) && now >= start && now < deadline;
            if (!inWindow) {
                const phaseLabel = statusMap[targetSemester.status] || 'Ngoài giai đoạn đăng ký';
                return {
                    isRegistrationPhase: false,
                    registrationPhaseBlockReason: `Chỉ được đề xuất đề tài mới trong giai đoạn đăng ký (Hiện tại: ${phaseLabel}).`,
                };
            }
            return { isRegistrationPhase: true, registrationPhaseBlockReason: '' };
        }

        if (targetSemester.status && targetSemester.status !== 'REGISTRATION') {
            const phaseLabel = statusMap[targetSemester.status] || targetSemester.status;
            return {
                isRegistrationPhase: false,
                registrationPhaseBlockReason: `Chỉ được đề xuất đề tài mới trong giai đoạn đăng ký (Hiện tại: ${phaseLabel}).`,
            };
        }

        return { isRegistrationPhase: true, registrationPhaseBlockReason: '' };
    }, [targetSemester]);

    useEffect(() => {
        if (ongoingSemester) {
            if (!selectedSemesterId) {
                setSelectedSemesterId(ongoingSemester.id);
            }
            if (filterSemesterId === 'ALL') {
                setFilterSemesterId(ongoingSemester.id);
            }
        }
    }, [ongoingSemester, selectedSemesterId]);

    const rawTopics = topicsQuery.data || [];
    const topics = useMemo(() => {
        return rawTopics.filter((topic) => {
            const isMine =
                topic.proposedById === user?.id ||
                topic.proposedBy?.id === user?.id ||
                topic.mentorId === user?.id ||
                topic.mentor?.id === user?.id;
            if (!isMine) return false;
            const isUnapprovedStudentProposal =
                topic.proposedBy?.role === 'STUDENT' && topic.status !== 'APPROVED';
            return !isUnapprovedStudentProposal;
        });
    }, [rawTopics, user?.id]);

    const effectiveFilterCatalog = filterCatalog || catalogs[0]?.code || null;

    // Base topics filtered by selected Semester & Project Catalog
    const periodBaseTopics = useMemo(() => {
        let list = [...topics];
        if (filterSemesterId !== 'ALL') {
            list = list.filter((t) => t.semesterId === Number(filterSemesterId));
        }
        if (effectiveFilterCatalog) {
            list = list.filter(
                (t) =>
                    t.projectCatalog?.code === effectiveFilterCatalog ||
                    t.projectCatalogId === Number(effectiveFilterCatalog)
            );
        }
        return list;
    }, [topics, filterSemesterId, effectiveFilterCatalog]);

    // Computed Counts for Segmented Tabs (bám theo đợt đang lọc)
    const counts = useMemo(() => {
        const rejected = periodBaseTopics.filter((t) => t.status === 'REJECTED');
        const inProgress = periodBaseTopics.filter((t) => {
            const regStatus = t.registrations?.[0]?.status;
            return regStatus === 'IN_PROGRESS_BM03' || regStatus === 'IN_PROGRESS';
        });
        const open = periodBaseTopics.filter(
            (t) => t.status === 'APPROVED' && (!t._count?.registrations || t._count.registrations === 0)
        );
        const warning = periodBaseTopics.filter((t) => {
            const regStatus = t.registrations?.[0]?.status;
            return (
                regStatus === 'STOP_REVIEW_PENDING' ||
                regStatus === 'AUTO_NOT_ELIGIBLE' ||
                regStatus === 'TERMINATED_FAILED_PROGRESS'
            );
        });
        const pending = periodBaseTopics.filter((t) => t.status === 'PENDING');
        return {
            all: periodBaseTopics.length,
            inProgress: inProgress.length,
            rejected: rejected.length,
            open: open.length,
            warning: warning.length,
            pending: pending.length,
        };
    }, [periodBaseTopics]);

    // Capacity metrics for the currently filtered semester
    const capacityMetrics = useMemo(() => {
        const EXCLUDED_LOAD_STATUSES = new Set(['PENDING', 'REJECTED', 'DROPPED', 'WITHDRAWN', 'CANCELLED']);
        const activeCount = periodBaseTopics.reduce((sum, topic) => {
            const regs = Array.isArray(topic.registrations) ? topic.registrations : [];
            const approvedRegs = regs.filter((r) => r && !EXCLUDED_LOAD_STATUSES.has(r.status));
            return sum + approvedRegs.length;
        }, 0);
        const maxSlots = 10;
        const percent = Math.min(100, Math.round((activeCount / maxSlots) * 100));
        const remainingSlots = Math.max(0, maxSlots - activeCount);
        const warningCount = counts.warning;
        return {
            activeCount,
            maxSlots,
            remainingSlots,
            percent,
            warningCount,
        };
    }, [periodBaseTopics, counts]);

    // Filtered & Sorted Topics for the table
    const filteredTopics = useMemo(() => {
        let list = [...periodBaseTopics];

        if (activeTab === 'rejected') {
            list = list.filter((t) => t.status === 'REJECTED');
        } else if (activeTab === 'in_progress') {
            list = list.filter((t) => {
                const regStatus = t.registrations?.[0]?.status;
                return regStatus === 'IN_PROGRESS_BM03' || regStatus === 'IN_PROGRESS';
            });
        } else if (activeTab === 'open') {
            list = list.filter((t) => t.status === 'APPROVED' && (!t._count?.registrations || t._count.registrations === 0));
        } else if (activeTab === 'warning') {
            list = list.filter((t) => {
                const regStatus = t.registrations?.[0]?.status;
                return (
                    regStatus === 'STOP_REVIEW_PENDING' ||
                    regStatus === 'AUTO_NOT_ELIGIBLE' ||
                    regStatus === 'TERMINATED_FAILED_PROGRESS'
                );
            });
        } else if (activeTab === 'pending') {
            list = list.filter((t) => t.status === 'PENDING');
        }

        if (searchText.trim()) {
            const q = searchText.trim().toLowerCase();
            list = list.filter((t) =>
                (t.title && t.title.toLowerCase().includes(q)) ||
                (t.code && t.code.toLowerCase().includes(q)) ||
                (t.registrations?.[0]?.student?.fullName && t.registrations[0].student.fullName.toLowerCase().includes(q)) ||
                (t.registrations?.[0]?.student?.code && t.registrations[0].student.code.toLowerCase().includes(q))
            );
        }

        // Sorting
        list.sort((a, b) => {
            const regA = a.registrations?.[0];
            const regB = b.registrations?.[0];
            const studentNameA = regA?.student?.fullName || '';
            const studentNameB = regB?.student?.fullName || '';

            if (sortBy === 'attention') {
                const isWarningA = regA?.status === 'STOP_REVIEW_PENDING' || a.status === 'PENDING';
                const isWarningB = regB?.status === 'STOP_REVIEW_PENDING' || b.status === 'PENDING';
                if (isWarningA && !isWarningB) return -1;
                if (!isWarningA && isWarningB) return 1;
                return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
            }
            if (sortBy === 'latest') {
                return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
            }
            if (sortBy === 'studentNameAsc') {
                return studentNameA.localeCompare(studentNameB, 'vi');
            }
            if (sortBy === 'topicTitleAsc') {
                return (a.title || '').localeCompare(b.title || '', 'vi');
            }
            return 0;
        });

        return list;
    }, [periodBaseTopics, activeTab, searchText, sortBy]);

    const openNewTopicModal = () => {
        if (!isRegistrationPhase) {
            message.warning(registrationPhaseBlockReason || 'Chỉ được đề xuất đề tài mới trong giai đoạn đăng ký.');
            return;
        }
        setEditingTopic(null);
        setTitle('');
        setDescription('');
        setRequirements('');
        setSelectedSemesterId(targetSemester?.id || ongoingSemester?.id || semesters[0]?.id || null);
        setSelectedProjectCatalogId(catalogs[0]?.id || null);
        setNewTopicModalOpen(true);
    };

    const openEditTopicModal = (topic) => {
        setEditingTopic(topic);
        setTitle(topic.title || '');
        setDescription(topic.description || '');
        setRequirements(topic.requirements || '');
        setSelectedSemesterId(topic.semesterId || ongoingSemester?.id || null);
        setSelectedProjectCatalogId(topic.projectCatalogId || catalogs[0]?.id || null);
        setNewTopicModalOpen(true);
    };

    const handleDeleteTopic = async (topicId) => {
        try {
            setDeletingId(topicId);
            await topicMutation.mutateAsync({
                action: 'delete',
                args: [topicId],
            });
            message.success('Đã xóa đề tài thành công!');
        } catch (error) {
            message.error(error?.message || 'Không thể xóa đề tài.');
        } finally {
            setDeletingId(null);
        }
    };

    const handleCreateTopic = async () => {
        if (!title.trim()) {
            message.warning('Vui lòng nhập tên đề tài');
            return;
        }

        try {
            setSubmitting(true);
            if (editingTopic) {
                await topicMutation.mutateAsync({
                    action: 'update',
                    args: [editingTopic.id, {
                        title: title.trim(),
                        description: description.trim() || undefined,
                        requirements: requirements.trim() || undefined,
                        semesterId: selectedSemesterId,
                        projectCatalogId: selectedProjectCatalogId || catalogs[0]?.id,
                    }],
                });
                message.success('Đã cập nhật đề tài thành công!');
            } else {
                await topicMutation.mutateAsync({
                    action: 'create',
                    args: [{
                        title: title.trim(),
                        description: description.trim() || undefined,
                        requirements: requirements.trim() || undefined,
                        semesterId: selectedSemesterId,
                        projectCatalogId: selectedProjectCatalogId || catalogs[0]?.id,
                        maxStudents: 1, // Rule 1: 1 SV / 1 đề tài
                    }],
                });
                message.success('Đã gửi đề xuất đề tài mới thành công!');
            }

            setNewTopicModalOpen(false);
            setEditingTopic(null);
            setTitle('');
            setDescription('');
            setRequirements('');
            setSelectedProjectCatalogId(catalogs[0]?.id || null);
        } catch (error) {
            message.error(error?.message || (editingTopic ? 'Không thể cập nhật đề tài' : 'Không thể tạo đề tài mới'));
        } finally {
            setSubmitting(false);
        }
    };

    const handleApproveTopic = async (topicId) => {
        try {
            setReviewSubmitting(true);
            await topicMutation.mutateAsync({
                action: 'changeStatus',
                args: [topicId, { status: 'APPROVED' }],
            });
            message.success('Đã chấp thuận hướng dẫn đề tài của sinh viên!');
            setReviewModalOpen(false);
            setSelectedPendingTopic(null);
        } catch (error) {
            message.error(error?.message || 'Không thể chấp thuận đề tài.');
        } finally {
            setReviewSubmitting(false);
        }
    };

    const handleRejectTopic = async (topicId) => {
        if (!reviewRejectReason.trim()) {
            message.warning('Vui lòng nhập lý do từ chối hướng dẫn đề tài.');
            return;
        }
        try {
            setReviewSubmitting(true);
            await topicMutation.mutateAsync({
                action: 'changeStatus',
                args: [topicId, {
                    status: 'REJECTED',
                    rejectReason: reviewRejectReason.trim(),
                }],
            });
            message.success('Đã từ chối đề xuất đề tài.');
            setReviewModalOpen(false);
            setSelectedPendingTopic(null);
            setReviewRejectReason('');
        } catch (error) {
            message.error(error?.message || 'Không thể từ chối đề tài.');
        } finally {
            setReviewSubmitting(false);
        }
    };

    // Cloned topics via topicService.getCloneableTopics and topicService.cloneTopics
    const handleCloneTopics = async () => {
        if (!selectedTopicIds.length) {
            message.warning('Vui lòng chọn ít nhất một đề tài để sao chép.');
            return;
        }
        try {
            setCloning(true);
            const res = await topicMutation.mutateAsync({
                action: 'cloneTopics',
                args: [{ topicIds: selectedTopicIds }],
            });
            message.success(res?.message || 'Đã sao chép đề tài thành công!');
            setCloneModalOpen(false);
            setSelectedTopicIds([]);
        } catch (error) {
            message.error(error?.message || 'Không thể sao chép đề tài.');
        } finally {
            setCloning(false);
        }
    };

    const cloneColumns = [
        {
            title: 'Mã / Tên Đề tài',
            dataIndex: 'title',
            key: 'title',
            render: (text, record) => (
                <div>
                    <div style={{ fontWeight: 600, color: '#0F172A' }}>{text}</div>
                    {record.code && (
                        <div style={{ fontSize: 12, color: '#64748B' }}>Mã: {record.code}</div>
                    )}
                </div>
            ),
        },
        {
            title: 'Học kỳ cũ',
            dataIndex: 'semester',
            key: 'semester',
            width: 140,
            render: (sem) => sem?.name || 'Học kỳ trước',
        },
        {
            title: 'Mô tả',
            dataIndex: 'description',
            key: 'description',
            ellipsis: true,
            render: (desc) => desc || '—',
        },
    ];

    const cloneRowSelection = {
        selectedRowKeys: selectedTopicIds,
        onChange: (selectedRowKeys) => {
            setSelectedTopicIds(selectedRowKeys);
        },
    };

    if (topicsQuery.isPending && !topicsQuery.data) {
        return <ContentSkeleton variant="table" />;
    }

    return (
        <section id="view-topics" className="view-pane active" style={{ display: 'block' }}>
            {/* Header Toolbar */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }} className="flex-wrap gap-4">
                <div>
                    <h1 style={{ fontSize: 22, fontWeight: 700 }} className="font-display text-slate-900 m-0">
                        Quản Lý Đề Tài Của Tôi
                    </h1>
                    <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 2, marginBottom: 0 }}>
                        Danh mục các đề tài nghiên cứu do bạn phụ trách hướng dẫn qua các học kỳ.
                    </p>
                </div>
                <div style={{ display: 'flex', gap: 8 }} className="flex-wrap">
                    <AuthorizedAction feature="my-topics" action="create">
                        <Tooltip title={isRegistrationPhase ? '' : registrationPhaseBlockReason}>
                            <span>
                                <Button
                                    type="primary"
                                    icon={<PlusOutlined />}
                                    onClick={openNewTopicModal}
                                    disabled={!isRegistrationPhase}
                                >
                                    Đề xuất Đề tài mới
                                </Button>
                            </span>
                        </Tooltip>
                    </AuthorizedAction>
                </div>
            </div>

            {/* Cohort & Filter Toolbar */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm mb-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto">
                        {/* Semester Select */}
                        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
                            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider shrink-0">
                                Học kỳ:
                            </span>
                            <Select
                                value={filterSemesterId}
                                onChange={(val) => setFilterSemesterId(val)}
                                className="w-full sm:w-56"
                                size="middle"
                                options={[
                                    { value: 'ALL', label: 'Tất cả các học kỳ' },
                                    ...semesters.map((s) => ({
                                        value: s.id,
                                        label: `${formatSemesterLabel(s)} ${['ONGOING', 'REGISTRATION', 'DEFENSE'].includes(s.status) ? '(Hiện tại)' : ''}`,
                                    })),
                                ]}
                            />
                        </div>

                        {/* Project Catalog Select */}
                        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
                            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider shrink-0">
                                Loại đồ án:
                            </span>
                            <Select
                                value={effectiveFilterCatalog}
                                onChange={(val) => setFilterCatalog(val)}
                                className="w-full sm:w-56"
                                size="middle"
                                options={catalogs.map((c) => ({
                                    value: c.code,
                                    label: `${c.code} · ${c.name}`,
                                }))}
                            />
                        </div>

                        {/* Sort Select */}
                        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
                            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider shrink-0">
                                Sắp xếp:
                            </span>
                            <Select
                                value={sortBy}
                                onChange={(val) => setSortBy(val)}
                                className="w-full sm:w-48 text-xs"
                                size="middle"
                                options={[
                                    { value: 'attention', label: 'Cần chú ý trước (Mặc định)' },
                                    { value: 'latest', label: 'Mới nhất theo ngày tạo' },
                                    { value: 'studentNameAsc', label: 'Tên sinh viên: A → Z' },
                                    { value: 'topicTitleAsc', label: 'Tên đề tài: A → Z' },
                                ]}
                            />
                        </div>
                    </div>

                    {/* Search Input & Reload */}
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                        <div className="w-full sm:w-64">
                            <input
                                type="text"
                                className="input-field"
                                placeholder="Tìm tên đề tài, SV, MSSV..."
                                style={{ width: '100%' }}
                                value={searchText}
                                onChange={(e) => setSearchText(e.target.value)}
                            />
                        </div>
                        <Button
                            icon={<ReloadOutlined />}
                            loading={topicsQuery.isFetching}
                            onClick={() => {
                                topicsQuery.refetch();
                                bm02aQueueQuery?.refetch?.();
                            }}
                        >
                            Làm mới
                        </Button>
                    </div>
                </div>

                {/* Capacity Summary Bar */}
                <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-4 text-slate-600">
                        <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                            <CalendarOutlined className="text-blue-600" />
                            Học kỳ đang xem: {filterSemesterId === 'ALL' ? 'Tất cả các học kỳ' : (() => {
                                const matched = semesters.find(s => s.id === Number(filterSemesterId));
                                return matched ? formatSemesterLabel(matched) : 'Học kỳ';
                            })()}
                        </span>
                        <span>
                            Số lượng: <strong className="text-slate-900">{capacityMetrics.activeCount}</strong>/{capacityMetrics.maxSlots} sinh viên
                        </span>
                        <span>
                            Chỉ tiêu còn lại: <strong className="text-emerald-600">{capacityMetrics.remainingSlots} chỗ</strong>
                        </span>
                        {capacityMetrics.warningCount > 0 && (
                            <span className="text-red-600 font-semibold flex items-center gap-1">
                                <ExclamationCircleOutlined />
                                {capacityMetrics.warningCount} SV đề xuất dừng
                            </span>
                        )}
                    </div>
                    <div className="w-full sm:w-48">
                        <Progress
                            percent={capacityMetrics.percent}
                            size="small"
                            status={capacityMetrics.percent >= 100 ? 'exception' : 'active'}
                            strokeColor={capacityMetrics.percent >= 100 ? '#ef4444' : capacityMetrics.percent >= 80 ? '#f59e0b' : '#2563eb'}
                        />
                    </div>
                </div>
            </div>

            {/* Main Topics Card */}
            <div className="card">
                <div className="card-head flex-wrap gap-3">
                    <div className="segmented-tabs flex-wrap">
                        <div
                            className={`seg-tab ${activeTab === 'all' ? 'active' : ''}`}
                            onClick={() => setActiveTab('all')}
                        >
                            Tất cả ({counts.all})
                        </div>
                        <div
                            className={`seg-tab ${activeTab === 'in_progress' ? 'active' : ''}`}
                            onClick={() => setActiveTab('in_progress')}
                        >
                            Đang làm ({counts.inProgress})
                        </div>
                        <div
                            className={`seg-tab ${activeTab === 'open' ? 'active' : ''}`}
                            onClick={() => setActiveTab('open')}
                        >
                            Đang tuyển ({counts.open})
                        </div>
                        <div
                            className={`seg-tab ${activeTab === 'rejected' ? 'active' : ''}`}
                            onClick={() => setActiveTab('rejected')}
                        >
                            Đã từ chối ({counts.rejected})
                        </div>
                        {counts.warning > 0 && (
                            <div
                                className={`seg-tab ${activeTab === 'warning' ? 'active text-red-600 font-bold' : 'text-red-500'}`}
                                onClick={() => setActiveTab('warning')}
                            >
                                Cảnh báo / Dừng ({counts.warning})
                            </div>
                        )}
                        <div
                            className={`seg-tab ${activeTab === 'pending' ? 'active' : ''}`}
                            onClick={() => setActiveTab('pending')}
                        >
                            Sinh viên đề xuất chờ duyệt ({counts.pending})
                        </div>
                    </div>
                </div>

                <QueryPanel query={topicsQuery} variant="table">
                    {(() => {
                        const mapTopicDisplay = (topic) => {
                            const reg = topic.registrations?.[0] || topic.registration;
                            const isStudentProposal = topic.proposedBy?.role === 'STUDENT';
                            const studentName = reg?.student?.fullName || (isStudentProposal ? topic.proposedBy?.fullName : null);
                            const studentCode = reg?.student?.code || (isStudentProposal ? topic.proposedBy?.code : null);
                            const hasStudent = Boolean(reg?.student?.fullName);
                            const displayStudent = Boolean(studentName);
                            const isApproved = topic.status === 'APPROVED';
                            const isPending = topic.status === 'PENDING';
                            const regStatus = reg?.status;
                            const isWarning = regStatus === 'STOP_REVIEW_PENDING' || regStatus === 'AUTO_NOT_ELIGIBLE';
                            const isCompleted = regStatus === 'COMPLETED' || regStatus === 'DEFENDED' || regStatus === 'DEFENSE_PASSED';
                            const isInProgress = regStatus === 'IN_PROGRESS_BM03' || regStatus === 'IN_PROGRESS';
                            const pendingBm02aId = reg?.id ? bm02aByRegistrationId[reg.id] : null;
                            return {
                                reg,
                                studentName,
                                studentCode,
                                hasStudent,
                                displayStudent,
                                isApproved,
                                isPending,
                                isWarning,
                                isCompleted,
                                isInProgress,
                                pendingBm02aId,
                            };
                        };

                        const renderTopicStatus = (topic, meta) => {
                            if (meta.isWarning) {
                                return <span className="tag red font-semibold">Cảnh báo đề xuất dừng</span>;
                            }
                            if (meta.isCompleted) {
                                return <span className="tag purple">Đã bảo vệ & Lưu chiểu</span>;
                            }
                            if (meta.isInProgress) {
                                return <span className="tag green font-semibold">Đang làm đồ án (Phiếu theo dõi tiến độ)</span>;
                            }
                            if (meta.hasStudent) {
                                return <span className="tag green">Đã tiếp nhận</span>;
                            }
                            if (meta.isApproved) {
                                return <span className="tag teal">Sẵn sàng</span>;
                            }
                            if (meta.isPending) {
                                return (
                                    <span className="tag yellow">
                                        {topic.proposedBy?.role === 'STUDENT' ? 'Sinh viên đề xuất' : 'Chờ duyệt'}
                                    </span>
                                );
                            }
                            if (topic.status === 'CANCELLED') {
                                return <span className="tag gray">Đã bị hủy</span>;
                            }
                            return <span className="tag red">Bị từ chối</span>;
                        };

                        const renderTopicActions = (topic, meta, justifyClass = 'justify-end') => (
                            <div className={`inline-flex flex-wrap items-center ${justifyClass} gap-1.5`}>
                                {meta.pendingBm02aId && (
                                    <Button
                                        size="small"
                                        type="primary"
                                        ghost
                                        icon={<EditOutlined />}
                                        style={{ borderColor: '#4F46E5', color: '#4F46E5' }}
                                        onClick={() => navigate(`/lecturer/title-adjustments?requestId=${meta.pendingBm02aId}`)}
                                    >
                                        Duyệt đổi tên
                                    </Button>
                                )}
                                {meta.hasStudent ? (
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        style={{
                                            background: '#F0FDFA',
                                            borderColor: '#99F6E4',
                                            color: '#0F766E',
                                            fontWeight: 600,
                                        }}
                                        onClick={() => navigate(`/lecturer/progress?registrationId=${meta.reg.id}`)}
                                    >
                                        Sổ nhật ký
                                    </button>
                                ) : meta.isApproved ? (
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        style={{
                                            background: '#2563EB',
                                            borderColor: '#2563EB',
                                            color: '#FFFFFF',
                                            fontWeight: 600,
                                        }}
                                        onClick={() => navigate('/lecturer/approvals')}
                                    >
                                        Xem đơn đăng ký
                                    </button>
                                ) : meta.isPending ? (
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        style={{
                                            background: '#D97706',
                                            borderColor: '#D97706',
                                            color: '#FFFFFF',
                                            fontWeight: 600,
                                        }}
                                        onClick={() => {
                                            setSelectedPendingTopic(topic);
                                            setReviewRejectReason('');
                                            setReviewModalOpen(true);
                                        }}
                                    >
                                        Xem xét đề xuất
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        style={{
                                            background: '#FFF1F2',
                                            borderColor: '#FECDD3',
                                            color: '#BE123C',
                                            fontWeight: 600,
                                        }}
                                        onClick={() => {
                                            setSelectedPendingTopic(topic);
                                            setReviewRejectReason('');
                                            setReviewModalOpen(true);
                                        }}
                                    >
                                        Xem chi tiết
                                    </button>
                                )}
                                {!meta.hasStudent && topic.proposedBy?.role !== 'STUDENT' && (
                                    <>
                                        <Tooltip title="Chỉnh sửa đề tài">
                                            <Button
                                                size="small"
                                                icon={<EditOutlined />}
                                                onClick={() => openEditTopicModal(topic)}
                                            />
                                        </Tooltip>
                                        <Popconfirm
                                            title="Xóa đề tài này?"
                                            description="Đề tài chưa có sinh viên đăng ký sẽ bị xóa khỏi danh sách."
                                            okText="Xóa"
                                            cancelText="Hủy"
                                            okButtonProps={{ danger: true }}
                                            onConfirm={() => handleDeleteTopic(topic.id)}
                                        >
                                            <Tooltip title="Xóa đề tài">
                                                <Button
                                                    size="small"
                                                    danger
                                                    icon={<DeleteOutlined />}
                                                    loading={deletingId === topic.id}
                                                />
                                            </Tooltip>
                                        </Popconfirm>
                                    </>
                                )}
                            </div>
                        );

                        return (
                            <>
                                {/* Desktop table view */}
                                <div className="table-wrap hidden md:block">
                                    <table id="topics-main-table">
                                        <thead>
                                            <tr>
                                                <th>Mã ĐT</th>
                                                <th>Tên Đề tài Nghiên cứu</th>
                                                <th>Loại đồ án</th>
                                                <th>Đợt đồ án</th>
                                                <th>Sinh viên thực hiện</th>
                                                <th>Chỉ tiêu hướng dẫn</th>
                                                <th>Trạng thái Học vụ</th>
                                                <th style={{ textAlign: 'right' }}>Thao tác</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {filteredTopics.length === 0 ? (
                                                <tr>
                                                    <td colSpan={8} style={{ textAlign: 'center', padding: '36px 16px', color: 'var(--muted)' }}>
                                                        Không tìm thấy đề tài nào phù hợp với bộ lọc hiện tại.
                                                    </td>
                                                </tr>
                                            ) : (
                                                filteredTopics.map((topic) => {
                                                    const meta = mapTopicDisplay(topic);
                                                    return (
                                                        <tr key={topic.id} data-status={topic.status?.toLowerCase()}>
                                                            <td className="mono" style={{ fontWeight: 600, color: 'var(--accent)' }}>
                                                                {topic.code || `DT-${topic.id}`}
                                                            </td>
                                                            <td>
                                                                <div style={{ fontWeight: 600 }}>{topic.title}</div>
                                                            </td>
                                                            <td>
                                                                <span className={`tag ${topic.projectCatalog?.code === 'DATN' ? 'purple' : 'teal'} text-[11px]`}>
                                                                    {topic.projectCatalog ? `${topic.projectCatalog.code} · ${topic.projectCatalog.name}` : 'DATN · Đồ án tốt nghiệp'}
                                                                </span>
                                                            </td>
                                                            <td>
                                                                <span className="tag blue text-[11px]">
                                                                    {topic.semester?.name || 'Học kỳ'}
                                                                </span>
                                                            </td>
                                                            <td>
                                                                {meta.displayStudent ? (
                                                                    <>
                                                                        <strong>{meta.studentName}</strong>
                                                                        <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                                                                            {meta.studentCode || '—'}
                                                                        </div>
                                                                    </>
                                                                ) : (
                                                                    <span style={{ color: 'var(--muted)', fontStyle: 'italic' }}>
                                                                        {meta.isPending ? 'Chờ phê duyệt' : 'Chưa có sinh viên'}
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td>
                                                                <span className={`tag ${meta.hasStudent ? 'blue' : meta.isApproved ? 'green' : 'gray'}`}>
                                                                    {meta.hasStudent ? '1 / 1 sinh viên' : '0 / 1 sinh viên'}
                                                                </span>
                                                            </td>
                                                            <td>{renderTopicStatus(topic, meta)}</td>
                                                            <td style={{ textAlign: 'right' }}>
                                                                {renderTopicActions(topic, meta, 'justify-end')}
                                                            </td>
                                                        </tr>
                                                    );
                                                })
                                            )}
                                        </tbody>
                                    </table>
                                </div>

                                {/* Mobile card view */}
                                <div className="md:hidden p-3 space-y-3">
                                    {filteredTopics.length === 0 ? (
                                        <div className="py-8 text-center text-sm text-slate-500">
                                            Không tìm thấy đề tài nào phù hợp với bộ lọc hiện tại.
                                        </div>
                                    ) : (
                                        filteredTopics.map((topic) => {
                                            const meta = mapTopicDisplay(topic);
                                            return (
                                                <div
                                                    key={topic.id}
                                                    data-status={topic.status?.toLowerCase()}
                                                    className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-2.5"
                                                >
                                                    <div className="flex items-start justify-between gap-2 flex-wrap">
                                                        <span className="mono text-xs font-bold text-blue-600">
                                                            {topic.code || `DT-${topic.id}`}
                                                        </span>
                                                        {renderTopicStatus(topic, meta)}
                                                    </div>

                                                    <div>
                                                        <div className="font-semibold text-sm text-slate-900 leading-snug">
                                                            {topic.title}
                                                        </div>
                                                    </div>

                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className={`tag ${topic.projectCatalog?.code === 'DATN' ? 'purple' : 'teal'} text-[11px]`}>
                                                            {topic.projectCatalog ? `${topic.projectCatalog.code} · ${topic.projectCatalog.name}` : 'DATN · Đồ án tốt nghiệp'}
                                                        </span>
                                                        <span className="tag blue text-[11px]">
                                                            {topic.semester?.name || 'Học kỳ'}
                                                        </span>
                                                        <span className={`tag ${meta.hasStudent ? 'blue' : meta.isApproved ? 'green' : 'gray'} text-[11px]`}>
                                                            {meta.hasStudent ? '1 / 1 sinh viên' : '0 / 1 sinh viên'}
                                                        </span>
                                                    </div>

                                                    <div className="text-xs text-slate-600 pt-1 border-t border-slate-100">
                                                        <span className="text-slate-500">Sinh viên: </span>
                                                        {meta.displayStudent ? (
                                                            <>
                                                                <strong className="text-slate-800">{meta.studentName}</strong>
                                                                {meta.studentCode && (
                                                                    <span className="mono text-slate-500 ml-1">({meta.studentCode})</span>
                                                                )}
                                                            </>
                                                        ) : (
                                                            <span className="italic text-slate-400">
                                                                {meta.isPending ? 'Chờ phê duyệt' : 'Chưa có sinh viên'}
                                                            </span>
                                                        )}
                                                    </div>

                                                    <div className="pt-2 border-t border-slate-100 flex justify-end">
                                                        {renderTopicActions(topic, meta, 'justify-end w-full')}
                                                    </div>
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            </>
                        );
                    })()}
                </QueryPanel>
            </div>

            {/* MODAL 1: ĐỀ XUẤT ĐỀ TÀI MỚI */}
            {newTopicModalOpen && (
                <div className="modal-overlay open" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <div className="modal-box" style={{ maxWidth: 600 }}>
                        <div className="modal-head">
                            <div className="modal-title">{editingTopic ? 'Chỉnh Sửa Đề Tài Hướng Dẫn' : 'Đề Xuất Đề Tài Nghiên Cứu Mới'}</div>
                            <button type="button" className="modal-close" onClick={() => { setNewTopicModalOpen(false); setEditingTopic(null); }} aria-label="Đóng"><CloseOutlined /></button>
                        </div>
                        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                            <div>
                                <label style={{ fontWeight: 600, fontSize: 13, display: 'block', marginBottom: 4 }}>
                                    Đợt đồ án / Học kỳ (*):
                                </label>
                                <select
                                    className="input-field"
                                    style={{ width: '100%' }}
                                    value={selectedSemesterId || ''}
                                    onChange={(e) => setSelectedSemesterId(parseInt(e.target.value, 10))}
                                >
                                    {semestersQuery.isPending && <option value="">Đang tải đợt đồ án...</option>}
                                    {!semestersQuery.isPending && semesters.length === 0 && <option value="">Chưa có đợt đồ án</option>}
                                    {semesters.map((s) => (
                                        <option key={s.id} value={s.id}>
                                            {s.name} ({s.academicYear || ''}) {s.isActive || s.status === 'ACTIVE' ? '· [Đang diễn ra]' : ''}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label style={{ fontWeight: 600, fontSize: 13, display: 'block', marginBottom: 4 }}>
                                    Loại đồ án (*):
                                </label>
                                <select
                                    className="input-field"
                                    style={{ width: '100%' }}
                                    value={selectedProjectCatalogId || ''}
                                    onChange={(e) => setSelectedProjectCatalogId(parseInt(e.target.value, 10))}
                                >
                                    {catalogsQuery.isPending && <option value="">Đang tải loại đồ án...</option>}
                                    {!catalogsQuery.isPending && catalogs.length === 0 && <option value="">Chưa có loại đồ án</option>}
                                    {catalogs.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.code} · {c.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <div className="flex flex-wrap justify-between items-center gap-2 mb-1">
                                    <label htmlFor="lecturer-topic-title-input" style={{ fontWeight: 600, fontSize: 13, margin: 0 }}>
                                        Tên đề tài (*):
                                    </label>
                                    <Button
                                        size="small"
                                        type="dashed"
                                        icon={<AuditOutlined />}
                                        onClick={handleCheckSimilarity}
                                        loading={similarityLoading}
                                        className="text-teal-700 border-teal-500 hover:border-teal-700"
                                    >
                                        Kiểm tra tính mới AI
                                    </Button>
                                </div>
                                <input
                                    id="lecturer-topic-title-input"
                                    type="text"
                                    className="input-field"
                                    placeholder="Ví dụ: Nghiên cứu và xây dựng hệ thống phát hiện gian lận giao dịch..."
                                    style={{ width: '100%' }}
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                />
                            </div>
                            <div>
                                <label style={{ fontWeight: 600, fontSize: 13, display: 'block', marginBottom: 4 }}>Định mức sinh viên:</label>
                                <input
                                    type="text"
                                    className="input-field"
                                    value="1 Sinh viên / 1 Đề tài — Cố định theo quy định"
                                    disabled
                                    style={{ width: '100%', background: '#F1F5F9', color: '#334155', fontWeight: 600 }}
                                />
                            </div>
                            <div>
                                <label style={{ fontWeight: 600, fontSize: 13, display: 'block', marginBottom: 4 }}>Mục tiêu & Phạm vi nghiên cứu:</label>
                                <textarea
                                    className="input-field"
                                    rows={3}
                                    placeholder="Mô tả tóm tắt mục tiêu, phương pháp tiếp cận và sản phẩm dự kiến..."
                                    style={{ width: '100%' }}
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                />
                            </div>
                            <div>
                                <label style={{ fontWeight: 600, fontSize: 13, display: 'block', marginBottom: 4 }}>Yêu cầu đối với sinh viên:</label>
                                <input
                                    type="text"
                                    className="input-field"
                                    placeholder="Ví dụ: Điểm GPA >= 3.0, thành thạo Python / React / Docker..."
                                    style={{ width: '100%' }}
                                    value={requirements}
                                    onChange={(e) => setRequirements(e.target.value)}
                                />
                            </div>
                        </div>
                        <div className="modal-foot">
                            <button type="button" className="btn btn-secondary" onClick={() => { setNewTopicModalOpen(false); setEditingTopic(null); }}>Hủy</button>
                            <button
                                type="button"
                                className="btn btn-primary"
                                disabled={submitting}
                                onClick={handleCreateTopic}
                            >
                                {submitting ? 'Đang lưu...' : (editingTopic ? 'Lưu thay đổi' : 'Lưu đề tài')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL 2: SAO CHÉP TỪ KỲ TRƯỚC */}
            <Modal
                open={cloneModalOpen}
                onCancel={() => {
                    setCloneModalOpen(false);
                    setSelectedTopicIds([]);
                }}
                title="Sao Chép Đề Tài Từ Học Kỳ Trước"
                width={isMobile ? 'calc(100vw - 16px)' : 720}
                footer={[
                    <Button
                        key="cancel"
                        onClick={() => {
                            setCloneModalOpen(false);
                            setSelectedTopicIds([]);
                        }}
                    >
                        Hủy
                    </Button>,
                    <Button
                        key="submit"
                        type="primary"
                        icon={<CopyOutlined />}
                        loading={cloning}
                        disabled={selectedTopicIds.length === 0}
                        onClick={handleCloneTopics}
                    >
                        Sao chép sang kỳ này
                    </Button>,
                ]}
            >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 8 }}>
                    <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                        Chọn các đề tài đã thực hiện tốt trong học kỳ trước để sao chép sang đợt mới. Hệ thống sẽ tự động gán trạng thái <strong>Bản nháp</strong> (DRAFT) với chỉ tiêu 1 SV / đề tài để bạn chỉnh sửa trước khi gửi duyệt.
                    </div>
                    {cloneableTopics.length === 0 && !loadingCloneable ? (
                        <Empty description="Không có đề tài từ các học kỳ trước để sao chép" />
                    ) : (
                        <ResponsiveTable
                            rowKey="id"
                            rowSelection={cloneRowSelection}
                            columns={cloneColumns}
                            dataSource={cloneableTopics}
                            loading={loadingCloneable}
                            pagination={{ pageSize: 5 }}
                            size="small"
                            mobileCardRender={(record, { checkbox }) => (
                                <div className="space-y-1.5">
                                    <div className="flex items-start gap-2.5">
                                        <div className="pt-0.5">{checkbox}</div>
                                        <div className="min-w-0 flex-1">
                                            <div className="font-semibold text-sm text-slate-900 leading-snug">
                                                {record.title}
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                                {record.code && (
                                                    <span className="mono text-[11px] text-slate-500">
                                                        Mã: {record.code}
                                                    </span>
                                                )}
                                                <Tag color="blue" className="m-0 text-[11px]">
                                                    {record.semester?.name || 'Học kỳ trước'}
                                                </Tag>
                                            </div>
                                            {record.description && (
                                                <p className="text-xs text-slate-600 mt-1.5 mb-0 line-clamp-2">
                                                    {record.description}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}
                        />
                    )}
                </div>
            </Modal>

            {/* MODAL 3: XEM XÉT ĐỀ XUẤT ĐỀ TÀI CỦA SINH VIÊN */}
            {reviewModalOpen && selectedPendingTopic && (
                <div className="modal-overlay open" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <div className="modal-box" style={{ maxWidth: 620 }}>
                        <div className="modal-head">
                            <div className="modal-title">Xem Xét Đề Xuất Đề Tài Của Sinh Viên</div>
                            <button type="button" className="modal-close" onClick={() => setReviewModalOpen(false)} aria-label="Đóng"><CloseOutlined /></button>
                        </div>
                        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                            <div style={{ background: '#F8FAFC', padding: 12, borderRadius: 8, border: '1px solid #E2E8F0' }}>
                                <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>
                                    Sinh viên gửi đề xuất:
                                </div>
                                <div style={{ fontSize: 14, marginTop: 4, color: '#0F766E', fontWeight: 600 }}>
                                    {selectedPendingTopic.proposedBy?.fullName || 'Sinh viên'}
                                    {selectedPendingTopic.proposedBy?.code && ` (${selectedPendingTopic.proposedBy.code})`}
                                </div>
                                {selectedPendingTopic.proposedBy?.email && (
                                    <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>
                                        Email: {selectedPendingTopic.proposedBy.email}
                                    </div>
                                )}
                                {selectedPendingTopic.semester?.name && (
                                    <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>
                                        Đợt đồ án: {selectedPendingTopic.semester.name}
                                    </div>
                                )}
                            </div>

                            <div>
                                <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginBottom: 4, color: '#0F172A' }}>
                                    Tên đề tài sinh viên đề xuất:
                                </label>
                                <div style={{ fontSize: 15, fontWeight: 600, color: '#0F172A', background: '#FFFFFF', border: '1px solid #E2E8F0', padding: '10px 12px', borderRadius: 6 }}>
                                    {selectedPendingTopic.title}
                                </div>
                            </div>

                            {selectedPendingTopic.description && (
                                <div>
                                    <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginBottom: 4, color: '#0F172A' }}>
                                        Mục tiêu nghiên cứu &amp; Phạm vi dự kiến:
                                    </label>
                                    <div style={{ fontSize: 13, color: '#334155', whiteSpace: 'pre-line', background: '#F8FAFC', border: '1px solid #E2E8F0', padding: 10, borderRadius: 6 }}>
                                        {selectedPendingTopic.description}
                                    </div>
                                </div>
                            )}

                            <div>
                                <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginBottom: 6, color: '#0F172A' }}>
                                    Ý kiến phản hồi / Lý do từ chối (nếu không nhận hướng dẫn):
                                </label>
                                <textarea
                                    className="input-field"
                                    rows={3}
                                    placeholder="Nêu rõ lý do hoặc định hướng thêm cho sinh viên nếu từ chối..."
                                    style={{ width: '100%', resize: 'none' }}
                                    value={reviewRejectReason}
                                    onChange={(e) => setReviewRejectReason(e.target.value)}
                                />
                            </div>
                        </div>
                        <div className="modal-foot flex flex-wrap justify-between items-center gap-2">
                            <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => setReviewModalOpen(false)}
                            >
                                Đóng
                            </button>
                            <div className="flex flex-wrap gap-2">
                                <button
                                    type="button"
                                    className="btn btn-danger"
                                    style={{ background: '#DC2626', color: '#FFFFFF', border: 'none' }}
                                    disabled={reviewSubmitting}
                                    onClick={() => handleRejectTopic(selectedPendingTopic.id)}
                                >
                                    {reviewSubmitting ? 'Đang xử lý...' : 'Từ chối hướng dẫn'}
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-primary"
                                    disabled={reviewSubmitting}
                                    onClick={() => handleApproveTopic(selectedPendingTopic.id)}
                                >
                                    {reviewSubmitting ? 'Đang xử lý...' : 'Đồng ý hướng dẫn'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            {/* AI Topic Similarity Modal */}
            <TopicSimilarityModal
                open={similarityModalOpen}
                onClose={() => setSimilarityModalOpen(false)}
                data={similarityData}
                loading={similarityLoading}
                onSelectTitle={handleSelectSuggestedTitle}
            />
        </section>
    );
}
