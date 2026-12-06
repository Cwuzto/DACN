import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    Alert,
    AutoComplete,
    Button,
    Checkbox,
    Form,
    Input,
    Modal,
    Progress,
    Select,
    Spin,
    Switch,
    Table,
    Tabs,
    Tag,
    message,
} from 'antd';
import {
    BellOutlined,
    CheckCircleOutlined,
    EditOutlined,
    EyeOutlined,
    FormOutlined,
    HistoryOutlined,
    InfoCircleOutlined,
    LinkOutlined,
    ReloadOutlined,
    SearchOutlined,
    SendOutlined,
    ThunderboltOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { formatSemesterLabel } from '../../utils/semesterDisplay';

import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import notificationService from '../../services/notificationService';
import {
    useNotificationHistory,
    useNotificationMutation,
    useNotificationTemplates,
} from '../../queries/notificationQueries';
import { useSemesters } from '../../queries/semesterQueries';
import { useCouncils } from '../../queries/councilQueries';
import { useUsers } from '../../queries/userQueries';
import AuthorizedAction from '../../components/common/AuthorizedAction';
import { canPerformFeatureAction, getEffectivePermissions } from '../../auth/policyEvaluator';
import {
    LECTURER_DEPARTMENT_OPTIONS,
    STUDENT_MAJOR_OPTIONS,
} from '../../constants/academicUnits';
import QueryPanel from '../../components/common/QueryPanel';
import {
    NOTIFICATION_TYPE_META,
    getNotificationTypeMeta,
} from '../../components/notifications/notificationVisuals';
import '../../components/notifications/notificationAnimations.css';

const AUDIENCE_OPTIONS = [
    {
        label: 'Phạm vi toàn trường',
        options: [
            { value: 'ALL_USERS', label: 'Toàn bộ hệ thống (SV + GV + Quản trị)' },
            { value: 'ALL_STUDENTS', label: 'Toàn bộ Sinh viên' },
            { value: 'ALL_LECTURERS', label: 'Toàn bộ Giảng viên' },
            { value: 'ALL_ADMINS', label: 'Toàn bộ Quản trị viên' },
        ],
    },
    {
        label: 'Theo Đợt đồ án & Hội đồng',
        options: [
            { value: 'SEMESTER_STUDENTS', label: 'Sinh viên trong Đợt đồ án' },
            { value: 'SEMESTER_LECTURERS', label: 'Giảng viên trong Đợt đồ án' },
            { value: 'SEMESTER_ALL', label: 'Toàn bộ SV & GV trong Đợt đồ án' },
            { value: 'SPECIFIC_COUNCIL', label: 'Thành viên Hội đồng bảo vệ cụ thể' },
        ],
    },
    {
        label: 'Theo Đơn vị & Cá nhân',
        options: [
            { value: 'DEPARTMENT_LECTURERS', label: 'Giảng viên theo Khoa / Bộ môn' },
            { value: 'MAJOR_STUDENTS', label: 'Sinh viên theo Chuyên ngành' },
            { value: 'SPECIFIC_USERS', label: 'Chọn cá nhân người dùng cụ thể' },
        ],
    },
];

const AUDIENCE_LABEL_MAP = {
    ALL_USERS: { label: 'Toàn bộ hệ thống', color: 'cyan' },
    ALL_STUDENTS: { label: 'Toàn bộ Sinh viên', color: 'blue' },
    ALL_LECTURERS: { label: 'Toàn bộ Giảng viên', color: 'purple' },
    ALL_ADMINS: { label: 'Quản trị viên', color: 'magenta' },
    SEMESTER_STUDENTS: { label: 'SV theo Đợt đồ án', color: 'geekblue' },
    SEMESTER_LECTURERS: { label: 'GV theo Đợt đồ án', color: 'purple' },
    SEMESTER_ALL: { label: 'SV & GV theo Đợt', color: 'cyan' },
    SPECIFIC_COUNCIL: { label: 'Theo Hội đồng', color: 'gold' },
    DEPARTMENT_LECTURERS: { label: 'GV theo Bộ môn', color: 'volcano' },
    MAJOR_STUDENTS: { label: 'SV theo Chuyên ngành', color: 'blue' },
    SPECIFIC_USERS: { label: 'Cá nhân cụ thể', color: 'green' },
    CUSTOM: { label: 'Nhóm tùy chọn', color: 'default' },
};

const QUICK_ROUTE_OPTIONS = [
    { value: '/student/topics', label: '/student/topics — Đăng ký & Chọn đề tài (SV)' },
    { value: '/student/submissions?work=BM01_INITIAL', label: '/student/submissions?work=BM01_INITIAL — Nộp Đề cương đề tài ĐATN (SV)' },
    { value: '/student/submissions?work=BM02', label: '/student/submissions?work=BM02 — Nộp Đơn đăng ký đề tài ĐATN (SV)' },
    { value: '/student/submissions?work=SUBMIT_ARCHIVE', label: '/student/submissions?work=SUBMIT_ARCHIVE — Nộp hồ sơ lưu chiểu (SV)' },
    { value: '/student/grades', label: '/student/grades — Lịch bảo vệ & Điểm (SV)' },
    { value: '/lecturer/approvals', label: '/lecturer/approvals — Duyệt đăng ký đề tài (GV)' },
    { value: '/lecturer/progress', label: '/lecturer/progress — Quản lý Phiếu theo dõi tiến độ / Phiếu nhận xét (GV)' },
    { value: '/lecturer/grading', label: '/lecturer/grading — Lịch chấm hội đồng (GV)' },
    { value: '/admin/defense-councils', label: '/admin/defense-councils — Hội đồng bảo vệ (Admin)' },
];

const QUICK_TEMPLATES = [
    {
        id: 'reg-deadline',
        label: 'Nhắc hạn đăng ký đề tài',
        type: 'REGISTRATION',
        audience: 'ALL_STUDENTS',
        title: 'Nhắc nhở: Sắp hết hạn đăng ký đề tài đồ án chuyên ngành',
        content: 'Hệ thống nhắc nhở sinh viên khẩn trương hoàn tất đăng ký đề tài và xác nhận giảng viên hướng dẫn trước thời hạn đóng cổng đăng ký của đợt đồ án hiện tại.',
        referenceUrl: '/student/topics',
    },
    {
        id: 'bm01-deadline',
        label: 'Nhắc nộp Đề cương đề tài ĐATN',
        type: 'TASK_REMINDER',
        audience: 'ALL_STUDENTS',
        title: 'Nhắc việc: Hoàn thành và nộp Đề cương đề tài ĐATN',
        content: 'Sinh viên vui lòng kiểm tra lại cấu trúc Đề cương đề tài ĐATN, xin ý kiến góp ý của Giảng viên hướng dẫn và tải bản chính thức lên hệ thống đúng hạn quy định.',
        referenceUrl: '/student/submissions?work=BM01_INITIAL',
    },
    {
        id: 'defense-schedule',
        label: 'Thông báo lịch bảo vệ',
        type: 'DEFENSE_SCHEDULE_PUBLISHED',
        audience: 'ALL_USERS',
        title: 'Công bố lịch bảo vệ đồ án trước Hội đồng đánh giá',
        content: 'Lịch phân bổ Hội đồng bảo vệ, phòng thi và khung giờ trình bày đã được công bố trên hệ thống. Sinh viên và Giảng viên vui lòng kiểm tra chi tiết và chuẩn bị đầy đủ tài liệu.',
        referenceUrl: '/student/grades',
    },
    {
        id: 'archive-deadline',
        label: 'Nhắc hoàn tất lưu chiểu',
        type: 'SUBMISSION',
        audience: 'ALL_STUDENTS',
        title: 'Nhắc nộp hồ sơ lưu chiểu sau bảo vệ (trong hạn 14 ngày)',
        content: 'Sinh viên đã bảo vệ đạt yêu cầu vui lòng hoàn thiện chỉnh sửa theo góp ý Hội đồng và nộp đủ bộ hồ sơ lưu chiểu (báo cáo PDF, mã nguồn, biên bản chỉnh sửa) trong cửa sổ 14 ngày.',
        referenceUrl: '/student/submissions?work=SUBMIT_ARCHIVE',
    },
];

const SEMESTER_AUDIENCES = ['SEMESTER_STUDENTS', 'SEMESTER_LECTURERS', 'SEMESTER_ALL'];

const TEMPLATE_ACCENT_STYLES = [
    { border: 'border-l-[#0D9488]', badgeBg: 'bg-teal-50 text-teal-700 border-teal-200' },
    { border: 'border-l-[#0284C7]', badgeBg: 'bg-sky-50 text-sky-700 border-sky-200' },
    { border: 'border-l-[#7C3AED]', badgeBg: 'bg-violet-50 text-violet-700 border-violet-200' },
    { border: 'border-l-[#059669]', badgeBg: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    { border: 'border-l-[#D97706]', badgeBg: 'bg-amber-50 text-amber-700 border-amber-200' },
    { border: 'border-l-[#4F46E5]', badgeBg: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
];

function NotificationCenterPage() {
    const navigate = useNavigate();
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);

    const historyQuery = useNotificationHistory(scope);
    const templatesQuery = useNotificationTemplates(scope);
    const semestersQuery = useSemesters(scope);
    const notificationMutation = useNotificationMutation(scope);

    const [form] = Form.useForm();
    const [templateForm] = Form.useForm();

    const [activeTab, setActiveTab] = useState('compose');
    const [sending, setSending] = useState(false);
    const [savingTemplate, setSavingTemplate] = useState(false);
    const [togglingKey, setTogglingKey] = useState(null);
    const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
    const [editingTemplate, setEditingTemplate] = useState(null);

    // Search & filter state for History tab
    const [historySearch, setHistorySearch] = useState('');
    const [historyTypeFilter, setHistoryTypeFilter] = useState('ALL');

    // User search state for SPECIFIC_USERS audience (debounced)
    const [userSearch, setUserSearch] = useState('');
    const [debouncedUserSearch, setDebouncedUserSearch] = useState('');

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedUserSearch(userSearch.trim());
        }, 300);
        return () => clearTimeout(timer);
    }, [userSearch]);

    // Watched fields for dynamic controls & live preview
    const watchedAudience = Form.useWatch('audience', form) || 'ALL_USERS';
    const watchedSemesterId = Form.useWatch('semesterId', form);
    const watchedCouncilId = Form.useWatch('councilId', form);
    const watchedDepartment = Form.useWatch('department', form);
    const watchedMajor = Form.useWatch('major', form);
    const watchedTargetUserIds = Form.useWatch('targetUserIds', form);
    const watchedType = Form.useWatch('type', form) || 'SYSTEM';
    const watchedTitle = Form.useWatch('title', form) || '';
    const watchedContent = Form.useWatch('content', form) || '';
    const watchedReferenceUrl = Form.useWatch('referenceUrl', form) || '';

    const [audiencePreview, setAudiencePreview] = useState({
        loading: false,
        count: null,
        sampleUsers: [],
        error: null,
    });

    const effectivePermSet = useMemo(() => getEffectivePermissions(user), [user]);
    const canSendNotification = canPerformFeatureAction(user, 'notifications', 'send');
    const canViewUsersOrNotify = useMemo(
        () =>
            ['VIEW_USERS', 'USER_MANAGE', 'LECTURER_DIRECTORY_VIEW', 'NOTIFICATION_MANAGE', 'VIEW_NOTIFICATIONS'].some((perm) =>
                effectivePermSet.has(perm)
            ),
        [effectivePermSet]
    );
    const personalInboxPath =
        user?.role === 'ADMIN'
            ? '/admin/my-notifications'
            : user?.role === 'LECTURER'
              ? '/lecturer/notifications'
              : '/student/notifications';

    useEffect(() => {
        if (activeTab !== 'compose' || typeof notificationService.previewAudience !== 'function') {
            return undefined;
        }

        const needsSemester = SEMESTER_AUDIENCES.includes(watchedAudience);
        const needsCouncil = watchedAudience === 'SPECIFIC_COUNCIL';
        const needsDepartment = watchedAudience === 'DEPARTMENT_LECTURERS';
        const needsMajor = watchedAudience === 'MAJOR_STUDENTS';
        const needsSpecificUsers = watchedAudience === 'SPECIFIC_USERS';

        if (
            (needsSemester && !watchedSemesterId) ||
            (needsCouncil && !watchedCouncilId) ||
            (needsDepartment && !watchedDepartment) ||
            (needsMajor && !watchedMajor) ||
            (needsSpecificUsers && (!Array.isArray(watchedTargetUserIds) || watchedTargetUserIds.length === 0))
        ) {
            setAudiencePreview({ loading: false, count: null, sampleUsers: [], error: null });
            return undefined;
        }

        let cancelled = false;
        const timer = setTimeout(async () => {
            try {
                setAudiencePreview((prev) => ({ ...prev, loading: true, error: null }));
                const res = await notificationService.previewAudience({
                    targetAudience: watchedAudience,
                    ...(needsSemester ? { semesterId: watchedSemesterId } : {}),
                    ...(needsCouncil ? { councilId: watchedCouncilId } : {}),
                    ...(needsDepartment ? { department: watchedDepartment } : {}),
                    ...(needsMajor ? { major: watchedMajor } : {}),
                    ...(needsSpecificUsers ? { targetUserIds: watchedTargetUserIds } : {}),
                });
                if (!cancelled && res?.success) {
                    setAudiencePreview({
                        loading: false,
                        count: res.data?.recipientCount ?? 0,
                        sampleUsers: Array.isArray(res.data?.sampleUsers) ? res.data.sampleUsers : [],
                        error: null,
                    });
                }
            } catch {
                if (!cancelled) {
                    setAudiencePreview({
                        loading: false,
                        count: null,
                        sampleUsers: [],
                        error: null,
                    });
                }
            }
        }, 250);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [
        activeTab,
        watchedAudience,
        watchedSemesterId,
        watchedCouncilId,
        watchedDepartment,
        watchedMajor,
        watchedTargetUserIds,
    ]);

    const councilsQuery = useCouncils(scope, {}, watchedAudience === 'SPECIFIC_COUNCIL');
    const usersQuery = useUsers(
        scope,
        { search: debouncedUserSearch || undefined, status: 'active', limit: 50 },
        watchedAudience === 'SPECIFIC_USERS' && canViewUsersOrNotify
    );

    const history = useMemo(() => historyQuery.data || [], [historyQuery.data]);
    const templates = useMemo(() => templatesQuery.data || [], [templatesQuery.data]);
    const semesters = useMemo(() => semestersQuery.data || [], [semestersQuery.data]);
    const councils = useMemo(() => councilsQuery.data || [], [councilsQuery.data]);
    const userOptions = useMemo(() => {
        const list = Array.isArray(usersQuery.data?.data) ? usersQuery.data.data : [];
        return list.map((u) => {
            const code = u.code || u.studentCode || u.lecturerCode || u.email || '';
            const roleTag = u.role === 'STUDENT' ? 'SV' : u.role === 'LECTURER' ? 'GV' : 'Admin';
            return {
                value: u.id,
                label: `${u.fullName} (${code}) · ${roleTag}`,
            };
        });
    }, [usersQuery.data]);

    const averageReadRate = useMemo(() => {
        if (!history.length) return 0;
        const totalPercents = history.reduce((acc, item) => {
            const denominator = item.totalAudience || 1;
            return acc + ((item.readCount || 0) / denominator) * 100;
        }, 0);
        return Math.round(totalPercents / history.length);
    }, [history]);

    const activeTemplatesCount = useMemo(
        () => templates.filter((t) => t.isActive).length,
        [templates]
    );

    const filteredHistory = useMemo(() => {
        const q = historySearch.trim().toLowerCase();
        return history.filter((item) => {
            if (historyTypeFilter !== 'ALL' && item.type !== historyTypeFilter) {
                return false;
            }
            if (!q) return true;
            return (
                String(item.title || '').toLowerCase().includes(q)
                || String(item.content || '').toLowerCase().includes(q)
            );
        });
    }, [history, historySearch, historyTypeFilter]);

    const previewMeta = getNotificationTypeMeta(watchedType);
    const audienceBadge = AUDIENCE_LABEL_MAP[watchedAudience] || AUDIENCE_LABEL_MAP.ALL_USERS;

    const handleApplyQuickTemplate = (preset) => {
        form.setFieldsValue({
            audience: preset.audience,
            type: preset.type,
            title: preset.title,
            content: preset.content,
            referenceUrl: preset.referenceUrl,
        });
        message.info(`Đã nạp mẫu nhanh: ${preset.label}`);
    };

    const handleSendBroadcast = async (values) => {
        try {
            setSending(true);
            const payload = {
                title: values.title.trim(),
                content: values.content.trim(),
                targetAudience: values.audience,
                audience: values.audience,
                type: values.type || 'SYSTEM',
                ...(SEMESTER_AUDIENCES.includes(values.audience) ? { semesterId: values.semesterId } : {}),
                ...(values.audience === 'SPECIFIC_COUNCIL' ? { councilId: values.councilId } : {}),
                ...(values.audience === 'DEPARTMENT_LECTURERS' ? { department: values.department } : {}),
                ...(values.audience === 'MAJOR_STUDENTS' ? { major: values.major } : {}),
                ...(values.audience === 'SPECIFIC_USERS' ? { targetUserIds: values.targetUserIds } : {}),
                ...(values.referenceUrl?.trim() ? { referenceUrl: values.referenceUrl.trim() } : {}),
            };

            const response = await notificationMutation.mutateAsync({
                action: 'sendBroadcast',
                args: [payload],
            });

            const sentCount = response?.data?.sentCount || 0;
            message.success(`Đã phát thông báo thành công tới ${sentCount} người nhận`);
            form.resetFields();
            form.setFieldsValue({ audience: 'ALL_USERS', type: 'SYSTEM' });
            setActiveTab('history');
        } catch (error) {
            message.error(error?.message || 'Không thể gửi thông báo');
        } finally {
            setSending(false);
        }
    };

    const handleToggleTemplate = async (template, checked) => {
        try {
            setTogglingKey(template.key);
            await notificationMutation.mutateAsync({
                action: 'updateTemplate',
                args: [
                    template.key,
                    {
                        name: template.name,
                        title: template.title,
                        content: template.content,
                        autoTrigger: template.autoTrigger,
                        isActive: checked,
                    },
                ],
            });
            message.success(checked ? `Đã bật mẫu "${template.name}"` : `Đã tạm tắt mẫu "${template.name}"`);
        } catch (error) {
            message.error(error?.message || 'Không thể cập nhật trạng thái mẫu');
        } finally {
            setTogglingKey(null);
        }
    };

    const handleEditTemplate = (template) => {
        setEditingTemplate(template);
        templateForm.setFieldsValue({
            name: template.name,
            title: template.title,
            content: template.content,
            autoTrigger: template.autoTrigger,
            isActive: Boolean(template.isActive),
        });
        setIsTemplateModalOpen(true);
    };

    const handleSaveTemplate = async () => {
        if (!editingTemplate) return;
        try {
            const values = await templateForm.validateFields();
            setSavingTemplate(true);
            await notificationMutation.mutateAsync({
                action: 'updateTemplate',
                args: [editingTemplate.key, values],
            });
            message.success('Đã cập nhật mẫu thông báo tự động');
            setIsTemplateModalOpen(false);
            setEditingTemplate(null);
        } catch (error) {
            if (error?.errorFields) return;
            message.error(error?.message || 'Không thể cập nhật mẫu thông báo');
        } finally {
            setSavingTemplate(false);
        }
    };

    const columnsHistory = useMemo(
        () => [
            {
                title: 'Phân loại',
                dataIndex: 'type',
                key: 'type',
                width: 155,
                render: (type) => {
                    const meta = getNotificationTypeMeta(type);
                    return (
                        <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${meta.pillClass}`}
                        >
                            {meta.icon}
                            <span>{meta.label}</span>
                        </span>
                    );
                },
            },
            {
                title: 'Tiêu đề & Nội dung',
                dataIndex: 'title',
                key: 'title',
                width: '36%',
                render: (text, record) => (
                    <div className="space-y-1 min-w-0">
                        <div className="font-bold text-slate-900 leading-snug line-clamp-1 text-sm">
                            {text}
                        </div>
                        <div className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                            {record.content}
                        </div>
                    </div>
                ),
            },
            {
                title: 'Nhóm đối tượng',
                dataIndex: 'audience',
                key: 'audience',
                width: 175,
                render: (value) => {
                    const info = AUDIENCE_LABEL_MAP[value] || { label: value || 'Hệ thống', color: 'default' };
                    return (
                        <Tag color={info.color} className="!rounded-full !px-2.5 !font-medium !m-0">
                            {info.label}
                        </Tag>
                    );
                },
            },
            {
                title: 'Hiệu quả đọc',
                key: 'readRate',
                width: 200,
                render: (_, record) => {
                    const total = record.totalAudience || 0;
                    const read = record.readCount || 0;
                    const percent = total > 0 ? Math.round((read / total) * 100) : 0;
                    return (
                        <div className="w-full max-w-[180px]">
                            <div className="flex justify-between text-xs mb-1 tabular-nums">
                                <span className="text-slate-500">
                                    {read} / {total} người
                                </span>
                                <span className="font-bold text-slate-800">{percent}%</span>
                            </div>
                            <Progress
                                percent={percent}
                                showInfo={false}
                                size="small"
                                strokeColor={percent >= 75 ? '#059669' : percent >= 40 ? '#0D9488' : '#D97706'}
                            />
                        </div>
                    );
                },
            },
            {
                title: 'Thời gian gửi',
                dataIndex: 'sentAt',
                key: 'sentAt',
                width: 155,
                render: (time) => (
                    <span className="text-xs font-mono text-slate-600 tabular-nums">
                        {dayjs(time).format('HH:mm DD/MM/YYYY')}
                    </span>
                ),
            },
        ],
        []
    );

    const handleRefreshAll = () => {
        historyQuery.refetch();
        templatesQuery.refetch();
        semestersQuery.refetch();
    };

    return (
        <div className="space-y-6 pb-4">
            {/* Hero Header Banner Gradient Teal */}
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#0F766E] via-[#0D9488] to-[#0E7490] px-6 py-6 text-white shadow-md">
                <div className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-white/10 blur-2xl" />
                <div className="pointer-events-none absolute -bottom-12 left-1/3 h-36 w-36 rounded-full bg-cyan-300/15 blur-2xl" />

                <div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div className="flex items-start gap-4">
                        <div className="w-12 h-12 rounded-2xl bg-white/15 backdrop-blur-sm border border-white/25 flex items-center justify-center text-2xl shrink-0 shadow-sm">
                            <BellOutlined />
                        </div>
                        <div>
                            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight m-0">
                                Trung tâm Điều phối &amp; Quản lý Thông báo
                            </h1>
                            <p className="text-teal-50/90 text-sm mt-1 mb-0 max-w-2xl">
                                Phát thông báo trực tiếp theo 11 nhóm đối tượng học vụ, theo dõi tỷ lệ tiếp cận thực tế và cấu hình mẫu sự kiện tự động.
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                        <Button
                            icon={<BellOutlined />}
                            onClick={() => navigate(personalInboxPath)}
                            className="!bg-white/15 hover:!bg-white/25 !text-white !border-white/30 !rounded-xl !font-medium !shadow-none"
                        >
                            Hộp thư cá nhân
                        </Button>
                        <Button
                            icon={<ReloadOutlined />}
                            loading={historyQuery.isFetching || templatesQuery.isFetching}
                            onClick={handleRefreshAll}
                            className="!bg-white/15 hover:!bg-white/25 !text-white !border-white/30 !rounded-xl !font-medium !shadow-none"
                        >
                            Làm mới
                        </Button>
                    </div>
                </div>
            </div>

            {/* 3 Bento KPI Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Teal KPI */}
                <div className="bg-white rounded-2xl border border-teal-200/80 p-5 shadow-xs hover:shadow-md transition-shadow flex items-start justify-between gap-4">
                    <div className="min-w-0">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-teal-700">
                            Tổng lượt thông báo đã gửi
                        </div>
                        <div className="text-3xl font-extrabold text-slate-900 mt-1.5 tabular-nums">
                            {history.length}
                        </div>
                        <div className="text-xs text-slate-500 mt-1">
                            Đợt phát tin in-app được ghi nhận
                        </div>
                    </div>
                    <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#0F766E] to-[#0D9488] text-white flex items-center justify-center text-lg shrink-0 shadow-sm">
                        <SendOutlined />
                    </div>
                </div>

                {/* Emerald KPI + Mini Progress */}
                <div className="bg-white rounded-2xl border border-emerald-200/80 p-5 shadow-xs hover:shadow-md transition-shadow flex flex-col justify-between gap-2.5">
                    <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                                Tỷ lệ đã đọc trung bình
                            </div>
                            <div className="text-3xl font-extrabold text-emerald-700 mt-1.5 tabular-nums">
                                {averageReadRate}%
                            </div>
                        </div>
                        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#059669] to-[#10B981] text-white flex items-center justify-center text-lg shrink-0 shadow-sm">
                            <CheckCircleOutlined />
                        </div>
                    </div>
                    <Progress
                        percent={averageReadRate}
                        showInfo={false}
                        size="small"
                        strokeColor="#059669"
                        railColor="#D1FAE5"
                        className="!m-0"
                    />
                </div>

                {/* Violet KPI */}
                <div className="bg-white rounded-2xl border border-violet-200/80 p-5 shadow-xs hover:shadow-md transition-shadow flex items-start justify-between gap-4">
                    <div className="min-w-0">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-violet-700">
                            Mẫu thông báo tự động đang bật
                        </div>
                        <div className="text-3xl font-extrabold text-violet-700 mt-1.5 tabular-nums">
                            {activeTemplatesCount}
                            <span className="text-base font-semibold text-slate-400"> / {templates.length}</span>
                        </div>
                        <div className="text-xs text-slate-500 mt-1">
                            Tự động kích hoạt theo sự kiện đào tạo
                        </div>
                    </div>
                    <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#7C3AED] to-[#8B5CF6] text-white flex items-center justify-center text-lg shrink-0 shadow-sm">
                        <ThunderboltOutlined />
                    </div>
                </div>
            </div>

            {/* Main 3 Tabs Card */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                <Tabs
                    activeKey={activeTab}
                    onChange={setActiveTab}
                    className="px-4 sm:px-6 pt-2"
                    tabBarStyle={{ marginBottom: 0, borderBottom: '1px solid #e2e8f0' }}
                    items={[
                        {
                            key: 'compose',
                            label: (
                                <span className="font-semibold flex items-center gap-1.5 py-1">
                                    <SendOutlined /> Soạn &amp; Gửi thông báo tổng
                                </span>
                            ),
                            children: (
                                <div className="py-5">
                                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                                        {/* Left Column: Broadcast Composer Form */}
                                        <div className="lg:col-span-7 bg-slate-50/60 border border-slate-200/80 rounded-2xl p-5">
                                            <div className="text-xs text-teal-800 bg-teal-50/90 p-3 rounded-xl border border-teal-200/80 mb-5 flex items-start gap-2.5">
                                                <InfoCircleOutlined className="text-teal-600 mt-0.5 shrink-0 text-sm" />
                                                <span>
                                                    Thông báo phát từ đây sẽ gửi trực tiếp tới chuông tài khoản của từng người nhận và tự động cập nhật bộ đếm chưa đọc.
                                                </span>
                                            </div>

                                            <Form
                                                form={form}
                                                layout="vertical"
                                                initialValues={{
                                                    audience: 'ALL_USERS',
                                                    type: 'SYSTEM',
                                                }}
                                                onFinish={handleSendBroadcast}
                                            >
                                                <Form.Item
                                                    name="audience"
                                                    label={<span className="text-xs font-bold text-slate-700">Nhóm đối tượng nhận thông báo</span>}
                                                    rules={[{ required: true, message: 'Vui lòng chọn nhóm đối tượng nhận' }]}
                                                >
                                                    <Select
                                                        size="large"
                                                        placeholder="Chọn nhóm đối tượng nhận..."
                                                        options={AUDIENCE_OPTIONS}
                                                        onChange={() => {
                                                            form.setFieldsValue({
                                                                semesterId: undefined,
                                                                councilId: undefined,
                                                                department: undefined,
                                                                major: undefined,
                                                                targetUserIds: undefined,
                                                            });
                                                        }}
                                                    />
                                                </Form.Item>

                                                {/* Dynamic Dependent Selector: Semester */}
                                                {SEMESTER_AUDIENCES.includes(watchedAudience) && (
                                                    <Form.Item
                                                        name="semesterId"
                                                        label={<span className="text-xs font-bold text-slate-700">Chọn Đợt đồ án</span>}
                                                        rules={[{ required: true, message: 'Vui lòng chọn Đợt đồ án' }]}
                                                    >
                                                        <Select
                                                            size="large"
                                                            loading={semestersQuery.isLoading}
                                                            placeholder="Chọn một Đợt đồ án..."
                                                            options={semesters.map((s) => ({
                                                                value: s.id,
                                                                label: `${formatSemesterLabel(s)} (${s.code})`,
                                                            }))}
                                                        />
                                                    </Form.Item>
                                                )}

                                                {/* Dynamic Dependent Selector: Council */}
                                                {watchedAudience === 'SPECIFIC_COUNCIL' && (
                                                    <Form.Item
                                                        name="councilId"
                                                        label={<span className="text-xs font-bold text-slate-700">Chọn Hội đồng bảo vệ</span>}
                                                        rules={[{ required: true, message: 'Vui lòng chọn Hội đồng bảo vệ' }]}
                                                    >
                                                        <Select
                                                            size="large"
                                                            loading={councilsQuery.isLoading}
                                                            placeholder="Chọn một Hội đồng..."
                                                            options={councils.map((c) => ({
                                                                value: c.id,
                                                                label: c.name,
                                                            }))}
                                                        />
                                                    </Form.Item>
                                                )}

                                                {/* Dynamic Dependent Selector: Department */}
                                                {watchedAudience === 'DEPARTMENT_LECTURERS' && (
                                                    <Form.Item
                                                        name="department"
                                                        label={<span className="text-xs font-bold text-slate-700">Chọn Khoa / Bộ môn</span>}
                                                        rules={[{ required: true, message: 'Vui lòng chọn Khoa / Bộ môn' }]}
                                                    >
                                                        <Select
                                                            size="large"
                                                            placeholder="Chọn Khoa / Bộ môn..."
                                                            options={LECTURER_DEPARTMENT_OPTIONS}
                                                        />
                                                    </Form.Item>
                                                )}

                                                {/* Dynamic Dependent Selector: Major */}
                                                {watchedAudience === 'MAJOR_STUDENTS' && (
                                                    <Form.Item
                                                        name="major"
                                                        label={<span className="text-xs font-bold text-slate-700">Chọn Chuyên ngành Sinh viên</span>}
                                                        rules={[{ required: true, message: 'Vui lòng chọn Chuyên ngành' }]}
                                                    >
                                                        <Select
                                                            size="large"
                                                            placeholder="Chọn Chuyên ngành..."
                                                            options={STUDENT_MAJOR_OPTIONS}
                                                        />
                                                    </Form.Item>
                                                )}

                                                {/* Dynamic Dependent Selector: Specific Users */}
                                                {watchedAudience === 'SPECIFIC_USERS' && (
                                                    <Form.Item
                                                        name="targetUserIds"
                                                        label={<span className="text-xs font-bold text-slate-700">Chọn người nhận cụ thể (Tìm theo tên hoặc mã)</span>}
                                                        rules={[{ required: true, message: 'Vui lòng chọn ít nhất một người nhận' }]}
                                                    >
                                                        <Select
                                                            mode="multiple"
                                                            size="large"
                                                            showSearch
                                                            filterOption={false}
                                                            onSearch={(val) => setUserSearch(val)}
                                                            loading={usersQuery.isFetching}
                                                            placeholder="Nhập tên, mã SV/GV hoặc email để tìm kiếm..."
                                                            options={userOptions}
                                                            notFoundContent={
                                                                usersQuery.isFetching
                                                                    ? 'Đang tìm kiếm...'
                                                                    : 'Không tìm thấy tài khoản phù hợp'
                                                            }
                                                        />
                                                    </Form.Item>
                                                )}

                                                {/* Color-coded Notification Type Selector */}
                                                <Form.Item
                                                    name="type"
                                                    label={<span className="text-xs font-bold text-slate-700">Phân loại màu sắc &amp; biểu tượng</span>}
                                                    rules={[{ required: true, message: 'Vui lòng chọn phân loại thông báo' }]}
                                                >
                                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                                        {Object.values(NOTIFICATION_TYPE_META).map((meta) => {
                                                            const isSelected = watchedType === meta.key;
                                                            return (
                                                                <button
                                                                    key={meta.key}
                                                                    type="button"
                                                                    onClick={() => form.setFieldValue('type', meta.key)}
                                                                    className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer text-left ${
                                                                        isSelected
                                                                            ? meta.activeChipClass
                                                                            : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                                                                    }`}
                                                                >
                                                                    <span className="text-sm shrink-0">{meta.icon}</span>
                                                                    <span className="truncate">{meta.label}</span>
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </Form.Item>

                                                <Form.Item
                                                    name="title"
                                                    label={<span className="text-xs font-bold text-slate-700">Tiêu đề thông báo</span>}
                                                    rules={[{ required: true, message: 'Vui lòng nhập tiêu đề thông báo' }]}
                                                >
                                                    <Input
                                                        size="large"
                                                        maxLength={255}
                                                        showCount
                                                        placeholder="VD: Thông báo gia hạn thời gian nộp Đề cương đề tài ĐATN"
                                                    />
                                                </Form.Item>

                                                <Form.Item
                                                    name="content"
                                                    label={<span className="text-xs font-bold text-slate-700">Nội dung chi tiết</span>}
                                                    rules={[{ required: true, message: 'Vui lòng nhập nội dung thông báo' }]}
                                                >
                                                    <Input.TextArea
                                                        rows={5}
                                                        showCount
                                                        maxLength={2000}
                                                        placeholder="Nhập nội dung đầy đủ, rõ ràng để người dùng nắm bắt và thực hiện..."
                                                    />
                                                </Form.Item>

                                                <Form.Item
                                                    name="referenceUrl"
                                                    label={
                                                        <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                                                            <LinkOutlined className="text-teal-600" />
                                                            Đường dẫn điều hướng nhanh (Tùy chọn)
                                                        </span>
                                                    }
                                                >
                                                    <AutoComplete
                                                        size="large"
                                                        options={QUICK_ROUTE_OPTIONS}
                                                        placeholder="Chọn gợi ý hoặc nhập đường dẫn nội bộ (VD: /student/topics)"
                                                        filterOption={(inputValue, option) =>
                                                            option.label.toLowerCase().includes(inputValue.toLowerCase())
                                                        }
                                                        allowClear
                                                    />
                                                </Form.Item>

                                                {/* Live Audience Recipient Preview Banner */}
                                                {(audiencePreview.loading || audiencePreview.count !== null || audiencePreview.error) && (
                                                    <div className="mb-4">
                                                        {audiencePreview.error ? (
                                                            <Alert
                                                                type="warning"
                                                                showIcon
                                                                title={<span className="text-xs">{audiencePreview.error}</span>}
                                                            />
                                                        ) : (
                                                            <div
                                                                className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
                                                                    audiencePreview.count === 0
                                                                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                                                                        : 'bg-teal-50/70 border-teal-200/80 text-teal-900'
                                                                }`}
                                                            >
                                                                <div className="flex items-center gap-2 font-semibold">
                                                                    {audiencePreview.loading ? (
                                                                        <Spin size="small" />
                                                                    ) : (
                                                                        <CheckCircleOutlined className={audiencePreview.count === 0 ? 'text-amber-600' : 'text-teal-600'} />
                                                                    )}
                                                                    <span>
                                                                        {audiencePreview.loading
                                                                            ? 'Đang ước tính danh sách người nhận...'
                                                                            : audiencePreview.count === 0
                                                                              ? 'Hiện chưa có tài khoản nào đang hoạt động khớp điều kiện này.'
                                                                              : `Dự kiến gửi tới ${audiencePreview.count} tài khoản đang hoạt động`}
                                                                    </span>
                                                                </div>
                                                                {!audiencePreview.loading && audiencePreview.sampleUsers.length > 0 && (
                                                                    <div className="flex flex-wrap items-center gap-1">
                                                                        {audiencePreview.sampleUsers.slice(0, 3).map((sample) => (
                                                                            <Tag key={sample.id} className="m-0 text-[11px]">
                                                                                {sample.fullName}{sample.code ? ` (${sample.code})` : ''}
                                                                            </Tag>
                                                                        ))}
                                                                        {audiencePreview.count > 3 && (
                                                                            <span className="text-[11px] text-slate-500">
                                                                                +{audiencePreview.count - 3} người khác
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                <div className="flex items-center justify-end gap-3 pt-2 flex-wrap">
                                                    <Button
                                                        onClick={() => {
                                                            form.resetFields();
                                                            form.setFieldsValue({ audience: 'ALL_USERS', type: 'SYSTEM' });
                                                        }}
                                                    >
                                                        Xóa nháp
                                                    </Button>
                                                    <AuthorizedAction feature="notifications" action="send" mode="disable">
                                                        <Button
                                                            type="primary"
                                                            size="large"
                                                            htmlType="submit"
                                                            icon={<SendOutlined />}
                                                            loading={sending}
                                                            disabled={audiencePreview.count === 0}
                                                            className="!bg-[#0F766E] hover:!bg-[#0D9488] !rounded-xl !font-semibold !px-6"
                                                        >
                                                            Gửi thông báo ngay
                                                        </Button>
                                                    </AuthorizedAction>
                                                </div>
                                            </Form>
                                        </div>

                                        {/* Right Column: Live Preview + Quick 1-Click Templates */}
                                        <div className="lg:col-span-5 space-y-5">
                                            {/* Live Preview Card */}
                                            <div className="rounded-2xl border border-slate-200/90 bg-white shadow-sm overflow-hidden">
                                                <div className="px-4 py-3 bg-slate-50 border-b border-slate-100 flex items-center justify-between flex-wrap gap-2">
                                                    <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                                                        <EyeOutlined className="text-teal-600" />
                                                        Xem trước trực tiếp trên Chuông thông báo
                                                    </span>
                                                    <Tag color={audienceBadge.color} className="!m-0 !rounded-full !text-[11px]">
                                                        {audienceBadge.label}
                                                    </Tag>
                                                </div>

                                                {/* Simulated Popover Header */}
                                                <div className="p-4 bg-slate-100/70">
                                                    <div className="rounded-2xl bg-white shadow-md border border-slate-200/80 overflow-hidden">
                                                        <div className="bg-gradient-to-r from-[#0F766E] via-[#0D9488] to-[#0E7490] px-4 py-2.5 text-white flex items-center justify-between">
                                                            <div className="flex items-center gap-2">
                                                                <BellOutlined />
                                                                <span className="text-xs font-bold">Thông báo</span>
                                                                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-white/20">
                                                                    1 mới
                                                                </span>
                                                            </div>
                                                            <span className="text-[10px] text-teal-100">Mô phỏng hiển thị</span>
                                                        </div>

                                                        {/* Simulated Notification Item */}
                                                        <div className={`p-4 flex items-start gap-3 ${previewMeta.bgTint}`}>
                                                            <div
                                                                className={`w-10 h-10 rounded-xl bg-gradient-to-br ${previewMeta.gradient} text-white flex items-center justify-center text-base shrink-0 shadow-sm`}
                                                            >
                                                                {previewMeta.icon}
                                                            </div>
                                                            <div className="flex-1 min-w-0">
                                                                <div className="flex items-start justify-between gap-2">
                                                                    <p className="text-sm font-bold text-slate-900 m-0 leading-snug">
                                                                        {watchedTitle.trim() || 'Tiêu đề thông báo sẽ hiển thị tại đây...'}
                                                                    </p>
                                                                    <span
                                                                        className="notif-pulse-dot w-2 h-2 rounded-full shrink-0 mt-1.5"
                                                                        style={{ backgroundColor: previewMeta.dotColor }}
                                                                    />
                                                                </div>
                                                                <p className="text-xs text-slate-600 mt-1 mb-2 leading-relaxed whitespace-pre-line line-clamp-3">
                                                                    {watchedContent.trim() || 'Nội dung chi tiết của thông báo sẽ cập nhật theo thời gian thực khi bạn soạn thảo ở cột bên trái.'}
                                                                </p>
                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    <span
                                                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${previewMeta.pillClass}`}
                                                                    >
                                                                        {previewMeta.label}
                                                                    </span>
                                                                    <span className="text-[11px] text-slate-400">Vừa xong</span>
                                                                    {watchedReferenceUrl?.trim() && (
                                                                        <span className="text-[11px] text-teal-700 font-mono truncate max-w-[160px]">
                                                                            {watchedReferenceUrl.trim()}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* 4 Quick 1-Click Presets */}
                                            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
                                                <div className="flex items-center gap-2 mb-3">
                                                    <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center text-sm">
                                                        <ThunderboltOutlined />
                                                    </div>
                                                    <div>
                                                        <div className="text-xs font-bold text-slate-900">
                                                            Mẫu soạn nhanh 1-click
                                                        </div>
                                                        <div className="text-[11px] text-slate-500">
                                                            Tự động điền loại, tiêu đề, nội dung và đường dẫn chuẩn
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                                    {QUICK_TEMPLATES.map((preset) => {
                                                        const meta = getNotificationTypeMeta(preset.type);
                                                        return (
                                                            <button
                                                                key={preset.id}
                                                                type="button"
                                                                onClick={() => handleApplyQuickTemplate(preset)}
                                                                className={`group p-3 rounded-xl border border-slate-200/90 border-l-4 ${meta.borderAccent} bg-slate-50/50 hover:bg-white hover:shadow-sm transition-all text-left cursor-pointer`}
                                                            >
                                                                <div className="flex items-center gap-2 mb-1">
                                                                    <span
                                                                        className={`w-6 h-6 rounded-lg bg-gradient-to-br ${meta.gradient} text-white flex items-center justify-center text-xs shrink-0`}
                                                                    >
                                                                        {meta.icon}
                                                                    </span>
                                                                    <span className="text-xs font-bold text-slate-800 group-hover:text-teal-700 transition-colors line-clamp-1">
                                                                        {preset.label}
                                                                    </span>
                                                                </div>
                                                                <p className="text-[11px] text-slate-500 line-clamp-2 m-0 leading-relaxed">
                                                                    {preset.title}
                                                                </p>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            ),
                        },
                        {
                            key: 'history',
                            label: (
                                <span className="font-semibold flex items-center gap-1.5 py-1">
                                    <HistoryOutlined /> Lịch sử gửi &amp; Hiệu quả ({history.length})
                                </span>
                            ),
                            children: (
                                <div className="py-5 space-y-4 min-h-[420px]">
                                    {/* Search & Filter Toolbar */}
                                    <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                                        <Input
                                            allowClear
                                            prefix={<SearchOutlined className="text-slate-400" />}
                                            placeholder="Tìm kiếm theo tiêu đề hoặc nội dung thông báo..."
                                            value={historySearch}
                                            onChange={(e) => setHistorySearch(e.target.value)}
                                            className="sm:max-w-md"
                                        />
                                        <Select
                                            value={historyTypeFilter}
                                            onChange={setHistoryTypeFilter}
                                            className="sm:w-56"
                                            options={[
                                                { value: 'ALL', label: 'Tất cả phân loại' },
                                                ...Object.values(NOTIFICATION_TYPE_META).map((m) => ({
                                                    value: m.key,
                                                    label: m.label,
                                                })),
                                            ]}
                                        />
                                    </div>

                                    <QueryPanel
                                        query={historyQuery}
                                        empty={filteredHistory.length === 0}
                                        emptyDescription="Chưa có lịch sử gửi thông báo phù hợp"
                                        variant="table"
                                    >
                                        <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                                            <Table
                                                columns={columnsHistory}
                                                dataSource={filteredHistory}
                                                rowKey="id"
                                                pagination={{
                                                    pageSize: 8,
                                                    showTotal: (t) => `Tổng ${t} lượt phát tin`,
                                                }}
                                                size="middle"
                                                scroll={{ x: 860 }}
                                            />
                                        </div>
                                    </QueryPanel>
                                </div>
                            ),
                        },
                        {
                            key: 'templates',
                            label: (
                                <span className="font-semibold flex items-center gap-1.5 py-1">
                                    <FormOutlined /> Mẫu thông báo tự động ({templates.length})
                                </span>
                            ),
                            children: (
                                <div className="py-5 min-h-[420px]">
                                    <QueryPanel
                                        query={templatesQuery}
                                        empty={templates.length === 0}
                                        emptyDescription="Chưa có cấu hình mẫu thông báo tự động"
                                    >
                                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                            {templates.map((template, idx) => {
                                                const accent = TEMPLATE_ACCENT_STYLES[idx % TEMPLATE_ACCENT_STYLES.length];
                                                return (
                                                    <div
                                                        key={template.key}
                                                        className={`bg-white border border-slate-200/90 border-l-4 ${accent.border} p-4 rounded-2xl hover:shadow-md transition-all flex flex-col gap-3`}
                                                    >
                                                        <div className="flex justify-between items-start gap-3 flex-wrap">
                                                            <div className="min-w-0">
                                                                <h3 className="font-bold text-slate-900 text-sm mb-1 leading-snug">
                                                                    {template.name}
                                                                </h3>
                                                                <code className="text-[11px] font-mono text-slate-500 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-200 inline-block">
                                                                    {template.key}
                                                                </code>
                                                            </div>

                                                            <div className="flex items-center gap-2 shrink-0">
                                                                <Switch
                                                                    checked={Boolean(template.isActive)}
                                                                    loading={togglingKey === template.key}
                                                                    disabled={!canSendNotification}
                                                                    onChange={(checked) => handleToggleTemplate(template, checked)}
                                                                    checkedChildren="Bật"
                                                                    unCheckedChildren="Tắt"
                                                                />
                                                                {canSendNotification && (
                                                                    <Button
                                                                        size="small"
                                                                        icon={<EditOutlined />}
                                                                        onClick={() => handleEditTemplate(template)}
                                                                    >
                                                                        Chỉnh sửa mẫu
                                                                    </Button>
                                                                )}
                                                            </div>
                                                        </div>

                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <span
                                                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold border ${accent.badgeBg}`}
                                                            >
                                                                <ThunderboltOutlined />
                                                                {template.autoTrigger}
                                                            </span>
                                                            <Tag
                                                                color={template.isActive ? 'success' : 'default'}
                                                                className="!m-0 !rounded-full !text-[11px] !font-semibold"
                                                            >
                                                                {template.isActive ? 'Đang kích hoạt' : 'Đang tạm tắt'}
                                                            </Tag>
                                                        </div>

                                                        <div className="bg-slate-50/90 p-3 rounded-xl border border-slate-200/70 text-xs flex-1 space-y-1">
                                                            <div className="font-bold text-slate-800">
                                                                {template.title}
                                                            </div>
                                                            <div className="text-slate-600 whitespace-pre-wrap leading-relaxed line-clamp-3">
                                                                {template.content}
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </QueryPanel>
                                </div>
                            ),
                        },
                    ]}
                />
            </div>

            {/* Centered Modal for Editing Auto-Notification Template */}
            <Modal
                title={
                    <div className="flex items-center gap-2 text-base font-bold text-slate-900">
                        <FormOutlined className="text-teal-600" />
                        Chỉnh sửa Mẫu Thông báo Sự kiện Tự động
                    </div>
                }
                open={isTemplateModalOpen}
                onCancel={() => {
                    setIsTemplateModalOpen(false);
                    setEditingTemplate(null);
                }}
                onOk={handleSaveTemplate}
                okText="Lưu thay đổi"
                cancelText="Hủy bỏ"
                confirmLoading={savingTemplate}
                width={620}
                centered
            >
                <div className="bg-teal-50 text-teal-900 p-3 rounded-xl mb-4 text-xs border border-teal-200 flex gap-2.5">
                    <InfoCircleOutlined className="text-teal-600 mt-0.5 shrink-0" />
                    <p className="m-0">
                        Mẫu thông báo được tác vụ nền của hệ thống tự động sử dụng khi nhắc nhiệm vụ sắp đến hạn và cảnh báo nhiệm vụ quá hạn cho sinh viên, giảng viên hướng dẫn.
                    </p>
                </div>
                <Form form={templateForm} layout="vertical">
                    <Form.Item
                        name="name"
                        label={<span className="text-xs font-bold text-slate-700">Tên mẫu hiển thị</span>}
                        rules={[{ required: true, message: 'Vui lòng nhập tên mẫu' }]}
                    >
                        <Input />
                    </Form.Item>
                    <Form.Item
                        name="title"
                        label={<span className="text-xs font-bold text-slate-700">Tiêu đề gửi tới người dùng</span>}
                        rules={[{ required: true, message: 'Vui lòng nhập tiêu đề' }]}
                    >
                        <Input />
                    </Form.Item>
                    <Form.Item
                        name="content"
                        label={<span className="text-xs font-bold text-slate-700">Nội dung mẫu</span>}
                        rules={[{ required: true, message: 'Vui lòng nhập nội dung mẫu' }]}
                    >
                        <Input.TextArea rows={4} />
                    </Form.Item>
                    <Form.Item name="autoTrigger" hidden>
                        <Input />
                    </Form.Item>
                    {editingTemplate?.autoTrigger && (
                        <div className="mb-4 flex items-center gap-2 text-xs text-slate-600">
                            <span className="font-semibold text-slate-700">Sự kiện kích hoạt hệ thống:</span>
                            <Tag color="cyan" className="m-0 font-mono text-[11px]">
                                {editingTemplate.autoTrigger}
                            </Tag>
                        </div>
                    )}
                    <Form.Item name="isActive" valuePropName="checked" className="mb-0">
                        <Checkbox className="text-xs text-slate-800 font-semibold">
                            Bật kích hoạt mẫu thông báo này
                        </Checkbox>
                    </Form.Item>
                </Form>
            </Modal>
        </div>
    );
}

export default NotificationCenterPage;
