import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    Button,
    Input,
    Popconfirm,
    Segmented,
    Tooltip,
    message,
} from 'antd';
import {
    ArrowRightOutlined,
    BellOutlined,
    CheckOutlined,
    DeleteOutlined,
    ReloadOutlined,
    SearchOutlined,
    SendOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';

import QueryPanel from '../../components/common/QueryPanel';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { useMyNotifications, useNotificationMutation } from '../../queries/notificationQueries';
import {
    NOTIFICATION_FILTER_GROUPS,
    extractStudentTopicModalIntent,
    formatRelativeTime,
    getNotificationTypeMeta,
    groupNotificationsByDate,
    resolveNotificationTarget,
} from '../../components/notifications/notificationVisuals';
import StudentTopicDetailModal from '../../components/topics/StudentTopicDetailModal';
import '../../components/notifications/notificationAnimations.css';

function NotificationsPage() {
    const navigate = useNavigate();
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const notificationsQuery = useMyNotifications(scope);
    const notificationMutation = useNotificationMutation(scope);
    const [topicModalState, setTopicModalState] = useState({
        open: false,
        topicId: null,
        openLatestRejected: false,
    });

    const notifications = useMemo(
        () => (Array.isArray(notificationsQuery.data) ? notificationsQuery.data : []),
        [notificationsQuery.data]
    );

    const [readFilter, setReadFilter] = useState('all');
    const [typeGroup, setTypeGroup] = useState('ALL');
    const [searchText, setSearchText] = useState('');

    const unreadCount = useMemo(() => {
        if (typeof notificationsQuery.data?.unreadCount === 'number') {
            return notificationsQuery.data.unreadCount;
        }
        return notifications.filter((item) => !item.isRead).length;
    }, [notificationsQuery.data, notifications]);

    const readCount = notifications.length - unreadCount;

    const markAsRead = async (id) => {
        const target = notifications.find((item) => item.id === id);
        if (!target || target.isRead) return;
        try {
            await notificationMutation.mutateAsync({ action: 'markRead', args: [id] });
        } catch (error) {
            message.error(error?.message || 'Không thể đánh dấu đã đọc');
        }
    };

    const markAllRead = async () => {
        if (unreadCount === 0) return;
        try {
            await notificationMutation.mutateAsync({ action: 'markAllRead', args: [] });
            message.success('Đã đánh dấu tất cả thông báo là đã đọc');
        } catch (error) {
            message.error(error?.message || 'Không thể đánh dấu tất cả đã đọc');
        }
    };

    const deleteNotification = async (id) => {
        try {
            await notificationMutation.mutateAsync({ action: 'deleteNotification', args: [id] });
            message.success('Đã xóa thông báo');
        } catch (error) {
            message.error(error?.message || 'Không thể xóa thông báo');
        }
    };

    const handleOpenDetail = async (notification) => {
        if (!notification?.isRead) {
            markAsRead(notification.id);
        }
        const topicModalIntent = extractStudentTopicModalIntent(notification, user?.role);
        if (topicModalIntent?.openModal) {
            setTopicModalState({
                open: true,
                topicId: topicModalIntent.topicId,
                openLatestRejected: Boolean(topicModalIntent.openLatestRejected),
            });
            return;
        }
        const target = resolveNotificationTarget(notification, user?.role, user);
        if (target) {
            navigate(target);
        }
    };

    const canManageNotifications = useMemo(
        () => ['VIEW_NOTIFICATIONS', 'NOTIFICATION_MANAGE'].some((perm) => (user?.permissions || []).includes(perm)),
        [user?.permissions]
    );

    const filteredNotifications = useMemo(() => {
        const activeGroup = NOTIFICATION_FILTER_GROUPS.find((g) => g.key === typeGroup);
        const keyword = searchText.trim().toLowerCase();

        return notifications.filter((item) => {
            if (readFilter === 'unread' && item.isRead) return false;
            if (readFilter === 'read' && !item.isRead) return false;

            if (activeGroup?.types && !activeGroup.types.includes(item.type)) {
                return false;
            }

            if (keyword) {
                const hay = `${item.title || ''} ${item.content || ''}`.toLowerCase();
                if (!hay.includes(keyword)) return false;
            }
            return true;
        });
    }, [notifications, readFilter, typeGroup, searchText]);

    const groupedNotifications = useMemo(
        () => groupNotificationsByDate(filteredNotifications),
        [filteredNotifications]
    );

    const groupCounts = useMemo(() => {
        const counts = {};
        NOTIFICATION_FILTER_GROUPS.forEach((group) => {
            if (!group.types) {
                counts[group.key] = notifications.length;
            } else {
                counts[group.key] = notifications.filter((n) => group.types.includes(n.type)).length;
            }
        });
        return counts;
    }, [notifications]);

    return (
        <div className="space-y-4 sm:space-y-5 pb-6">
            {/* Compact Hero Header */}
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#0F766E] via-[#0D9488] to-[#0E7490] px-4 sm:px-6 py-4 sm:py-5 text-white shadow-md">
                <div className="pointer-events-none absolute -right-8 -top-8 h-36 w-36 rounded-full bg-white/10 blur-2xl" />
                <div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-2xl bg-white/15 backdrop-blur-sm border border-white/25 flex items-center justify-center text-2xl shrink-0 shadow-sm">
                            <BellOutlined className={unreadCount > 0 ? 'notif-bell-ring' : ''} />
                        </div>
                        <div>
                            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight m-0">
                                Hộp thư Thông báo
                            </h1>
                            <div className="flex flex-wrap items-center gap-2 mt-1.5">
                                <span
                                    role="status"
                                    aria-live="polite"
                                    aria-atomic="true"
                                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-white/20 text-white border border-white/25 tabular-nums"
                                >
                                    {unreadCount} chưa đọc
                                </span>
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-black/15 text-teal-50 border border-white/15 tabular-nums">
                                    Tổng {notifications.length} thông báo
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                        {canManageNotifications && (
                            <Button
                                icon={<SendOutlined />}
                                onClick={() => navigate('/admin/notifications')}
                                className="!bg-white/15 hover:!bg-white/25 !text-white !border-white/30 !rounded-xl !font-medium !shadow-none min-h-[40px] sm:min-h-0"
                            >
                                Trung tâm điều phối
                            </Button>
                        )}
                        <Button
                            icon={<ReloadOutlined />}
                            loading={notificationsQuery.isFetching}
                            onClick={() => notificationsQuery.refetch()}
                            className="!bg-white/15 hover:!bg-white/25 !text-white !border-white/30 !rounded-xl !font-medium !shadow-none min-h-[40px] sm:min-h-0"
                        >
                            Làm mới
                        </Button>
                        <Button
                            icon={<CheckOutlined />}
                            onClick={markAllRead}
                            disabled={unreadCount === 0}
                            loading={notificationMutation.isPending}
                            className="!bg-white hover:!bg-teal-50 !text-[#0F766E] !border-white !rounded-xl !font-semibold !shadow-xs disabled:!opacity-55 min-h-[40px] sm:min-h-0"
                        >
                            Đánh dấu tất cả đã đọc
                        </Button>
                    </div>
                </div>
            </div>

            {/* Filter & Search Bar */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 sm:p-4 shadow-xs space-y-3.5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="overflow-x-auto max-w-full">
                        <Segmented
                            value={readFilter}
                            onChange={setReadFilter}
                            options={[
                                { label: `Tất cả (${notifications.length})`, value: 'all' },
                                { label: `Chưa đọc (${unreadCount})`, value: 'unread' },
                                { label: `Đã đọc (${readCount})`, value: 'read' },
                            ]}
                        />
                    </div>

                    <Input
                        allowClear
                        prefix={<SearchOutlined className="text-slate-400" />}
                        placeholder="Tìm kiếm theo tiêu đề, nội dung thông báo..."
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        className="md:max-w-sm"
                    />
                </div>

                {/* Color-Coded Type Filter Chips */}
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                    {NOTIFICATION_FILTER_GROUPS.map((group) => {
                        const isSelected = typeGroup === group.key;
                        const count = groupCounts[group.key] || 0;
                        return (
                            <button
                                key={group.key}
                                type="button"
                                onClick={() => setTypeGroup(group.key)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[40px] sm:min-h-0 rounded-full text-xs font-semibold border transition-all cursor-pointer tabular-nums ${
                                    isSelected
                                        ? group.activeChipClass
                                        : `${group.pillClass} hover:opacity-85`
                                }`}
                            >
                                {!isSelected && (
                                    <span
                                        className="w-2 h-2 rounded-full shrink-0"
                                        style={{ backgroundColor: group.dotColor }}
                                    />
                                )}
                                <span>{group.label}</span>
                                <span
                                    className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                                        isSelected ? 'bg-white/20 text-white' : 'bg-white/80 text-slate-600'
                                    }`}
                                >
                                    {count}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Grouped Notifications List */}
            <QueryPanel
                query={notificationsQuery}
                empty={groupedNotifications.length === 0}
                emptyDescription="Không có thông báo nào phù hợp với bộ lọc hiện tại."
            >
                <div className="space-y-6">
                    {groupedNotifications.map((group) => (
                        <section key={group.key} className="space-y-3">
                            <div className="flex items-center gap-3 px-1">
                                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                    {group.label}
                                </span>
                                <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 tabular-nums">
                                    {group.items.length}
                                </span>
                                <div className="h-px flex-1 bg-slate-200/80" />
                            </div>

                            <div className="space-y-3">
                                {group.items.map((notification, index) => {
                                    const meta = getNotificationTypeMeta(notification.type, notification);
                                    const isUnread = !notification.isRead;
                                    const exactTime = dayjs(notification.createdAt).format('HH:mm DD/MM/YYYY');

                                    return (
                                        <div
                                            key={notification.id}
                                            style={{ animationDelay: `${Math.min(index, 10) * 35}ms` }}
                                            className={`notif-item-enter rounded-2xl border border-slate-200/90 border-l-4 ${meta.borderAccent} p-4 sm:p-5 shadow-xs hover:shadow-md transition-all ${
                                                isUnread ? meta.bgTint : 'bg-white'
                                            }`}
                                        >
                                            <div className="flex flex-col sm:flex-row sm:items-start gap-4">
                                                {/* Gradient Icon Box */}
                                                <div
                                                    className={`w-11 h-11 rounded-2xl bg-gradient-to-br ${meta.gradient} text-white flex items-center justify-center text-lg shrink-0 shadow-sm`}
                                                >
                                                    {meta.icon}
                                                </div>

                                                {/* Body */}
                                                <div className="flex-1 min-w-0 space-y-2">
                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                                                            <span
                                                                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${meta.pillClass}`}
                                                            >
                                                                {meta.icon}
                                                                <span>{meta.label}</span>
                                                            </span>

                                                            {isUnread && (
                                                                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-teal-700">
                                                                    <span
                                                                        className="notif-pulse-dot w-2 h-2 rounded-full"
                                                                        style={{ backgroundColor: meta.dotColor }}
                                                                    />
                                                                    Mới
                                                                </span>
                                                            )}
                                                        </div>

                                                        <Tooltip title={exactTime}>
                                                            <span className="text-xs text-slate-500 font-medium cursor-default tabular-nums">
                                                                {formatRelativeTime(notification.createdAt)}
                                                            </span>
                                                        </Tooltip>
                                                    </div>

                                                    <div>
                                                        <h3
                                                            onClick={() => handleOpenDetail(notification)}
                                                            className={`text-sm sm:text-[15px] m-0 leading-snug cursor-pointer hover:text-teal-700 transition-colors ${
                                                                isUnread ? 'font-bold text-slate-900' : 'font-semibold text-slate-700'
                                                            }`}
                                                        >
                                                            {notification.title}
                                                        </h3>
                                                        <p className="text-sm text-slate-600 mt-1.5 mb-0 leading-relaxed whitespace-pre-line">
                                                            {notification.content}
                                                        </p>
                                                    </div>

                                                    {/* Action Bar */}
                                                    <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200/60">
                                                        <Button
                                                            type="primary"
                                                            size="small"
                                                            icon={<ArrowRightOutlined />}
                                                            iconPosition="end"
                                                            onClick={() => handleOpenDetail(notification)}
                                                            className="!bg-[#0F766E] hover:!bg-[#0D9488] !rounded-lg !font-medium min-h-[40px] sm:min-h-0"
                                                        >
                                                            Xem chi tiết
                                                        </Button>

                                                        {isUnread && (
                                                            <Button
                                                                size="small"
                                                                icon={<CheckOutlined />}
                                                                onClick={() => markAsRead(notification.id)}
                                                                className="!rounded-lg min-h-[40px] sm:min-h-0"
                                                            >
                                                                Đánh dấu đã đọc
                                                            </Button>
                                                        )}

                                                        <Popconfirm
                                                            title="Xóa thông báo này?"
                                                            description="Thông báo sẽ bị xóa vĩnh viễn khỏi hộp thư của bạn."
                                                            okText="Xóa"
                                                            cancelText="Hủy"
                                                            okButtonProps={{ danger: true }}
                                                            onConfirm={() => deleteNotification(notification.id)}
                                                        >
                                                            <Button
                                                                size="small"
                                                                danger
                                                                type="text"
                                                                icon={<DeleteOutlined />}
                                                                className="!rounded-lg min-h-[40px] sm:min-h-0"
                                                            >
                                                                Xóa
                                                            </Button>
                                                        </Popconfirm>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    ))}
                </div>
            </QueryPanel>

            <StudentTopicDetailModal
                open={topicModalState.open}
                topicId={topicModalState.topicId}
                openLatestRejected={topicModalState.openLatestRejected}
                userId={user?.id}
                onClose={() => setTopicModalState({ open: false, topicId: null, openLatestRejected: false })}
                onGoToTopics={(url) => navigate(url)}
            />
        </div>
    );
}

export default NotificationsPage;
