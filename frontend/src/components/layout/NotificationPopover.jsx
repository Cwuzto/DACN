import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, Empty, Popover, Tooltip, message } from 'antd';
import {
    ArrowRightOutlined,
    BellOutlined,
    CheckOutlined,
} from '@ant-design/icons';

import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { useMyNotifications, useNotificationMutation } from '../../queries/notificationQueries';
import {
    extractStudentTopicModalIntent,
    formatRelativeTime,
    getNotificationTypeMeta,
    resolveNotificationTarget,
} from '../notifications/notificationVisuals';
import StudentTopicDetailModal from '../topics/StudentTopicDetailModal';
import '../notifications/notificationAnimations.css';

function NotificationPopover({ basePath }) {
    const navigate = useNavigate();
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);

    const [open, setOpen] = useState(false);
    const [topicModalState, setTopicModalState] = useState({
        open: false,
        topicId: null,
        openLatestRejected: false,
    });
    const [filterMode, setFilterMode] = useState('all');

    const notificationsQuery = useMyNotifications(scope, {}, Boolean(user));
    const notificationMutation = useNotificationMutation(scope);

    const notifications = useMemo(
        () => (Array.isArray(notificationsQuery.data) ? notificationsQuery.data : []),
        [notificationsQuery.data]
    );

    const unreadCount = useMemo(() => {
        if (typeof notificationsQuery.data?.unreadCount === 'number') {
            return notificationsQuery.data.unreadCount;
        }
        return notifications.filter((item) => !item.isRead).length;
    }, [notificationsQuery.data, notifications]);

    const visibleItems = useMemo(() => {
        const list = filterMode === 'unread'
            ? notifications.filter((item) => !item.isRead)
            : notifications;
        return list.slice(0, 8);
    }, [notifications, filterMode]);

    const handleMarkRead = async (event, id) => {
        event.stopPropagation();
        try {
            await notificationMutation.mutateAsync({ action: 'markRead', args: [id] });
        } catch (error) {
            message.error(error?.message || 'Không thể đánh dấu đã đọc');
        }
    };

    const handleMarkAllRead = async () => {
        if (unreadCount === 0) return;
        try {
            await notificationMutation.mutateAsync({ action: 'markAllRead', args: [] });
            message.success('Đã đánh dấu tất cả thông báo là đã đọc');
        } catch (error) {
            message.error(error?.message || 'Không thể đánh dấu tất cả đã đọc');
        }
    };

    const handleItemClick = async (notification) => {
        if (!notification?.isRead) {
            notificationMutation
                .mutateAsync({ action: 'markRead', args: [notification.id] })
                .catch(() => {});
        }
        setOpen(false);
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

    const handleViewAll = () => {
        setOpen(false);
        const allNotificationsPath =
            user?.role === 'ADMIN' || basePath === '/admin'
                ? '/admin/my-notifications'
                : `${basePath}/notifications`;
        navigate(allNotificationsPath);
    };

    const popoverContent = (
        <div className="flex flex-col bg-white">
            {/* Gradient Teal Header */}
            <div className="bg-gradient-to-r from-[#0F766E] via-[#0D9488] to-[#0E7490] px-4 py-3.5 text-white">
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-white/15 backdrop-blur-sm border border-white/20 flex items-center justify-center text-base shrink-0">
                            <BellOutlined />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2">
                                <span className="font-bold text-sm tracking-tight text-white">
                                    Thông báo
                                </span>
                                <span
                                    role="status"
                                    aria-live="polite"
                                    aria-atomic="true"
                                    className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white/20 text-white border border-white/25 tabular-nums"
                                >
                                    {unreadCount} mới
                                </span>
                            </div>
                        </div>
                    </div>

                    {unreadCount > 0 && (
                        <Button
                            size="small"
                            icon={<CheckOutlined />}
                            loading={notificationMutation.isPending}
                            onClick={handleMarkAllRead}
                            className="!bg-white/15 hover:!bg-white/25 !text-white !border-white/25 !rounded-lg !text-xs !font-medium !shadow-none"
                        >
                            Đọc tất cả
                        </Button>
                    )}
                </div>
            </div>

            {/* Filter Pill Bar */}
            <div className="px-4 py-2.5 bg-slate-50/90 border-b border-slate-100 flex items-center gap-2">
                <button
                    type="button"
                    onClick={() => setFilterMode('all')}
                    className={`px-3 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer border ${
                        filterMode === 'all'
                            ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-xs'
                            : 'bg-white text-slate-600 border-slate-200 hover:border-teal-300 hover:text-teal-700'
                    }`}
                >
                    Tất cả
                </button>
                <button
                    type="button"
                    onClick={() => setFilterMode('unread')}
                    className={`px-3 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer border tabular-nums ${
                        filterMode === 'unread'
                            ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-xs'
                            : 'bg-white text-slate-600 border-slate-200 hover:border-teal-300 hover:text-teal-700'
                    }`}
                >
                    Chưa đọc ({unreadCount})
                </button>
            </div>

            {/* Notification List */}
            <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-100">
                {visibleItems.length === 0 ? (
                    <div className="py-10 px-4 text-center">
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description={
                                <span className="text-xs text-slate-500">
                                    {filterMode === 'unread'
                                        ? 'Bạn đã đọc hết tất cả thông báo'
                                        : 'Chưa có thông báo nào'}
                                </span>
                            }
                        />
                    </div>
                ) : (
                    visibleItems.map((item, index) => {
                        const meta = getNotificationTypeMeta(item.type, item);
                        const isUnread = !item.isRead;
                        return (
                            <div
                                key={item.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => handleItemClick(item)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        handleItemClick(item);
                                    }
                                }}
                                style={{ animationDelay: `${index * 40}ms` }}
                                className={`notif-item-enter group relative px-4 py-3 flex items-start gap-3 cursor-pointer transition-colors hover:bg-slate-50/90 ${
                                    isUnread ? meta.bgTint : 'bg-white'
                                }`}
                            >
                                {/* Gradient Icon Box */}
                                <div
                                    className={`w-9 h-9 rounded-xl bg-gradient-to-br ${meta.gradient} text-white flex items-center justify-center text-sm shrink-0 shadow-xs mt-0.5`}
                                >
                                    {meta.icon}
                                </div>

                                {/* Content */}
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-start justify-between gap-2">
                                        <p
                                            className={`text-[13px] leading-snug m-0 line-clamp-1 ${
                                                isUnread
                                                    ? 'font-bold text-slate-900'
                                                    : 'font-medium text-slate-700'
                                            }`}
                                        >
                                            {item.title}
                                        </p>
                                        {isUnread && (
                                            <span
                                                className="notif-pulse-dot w-2 h-2 rounded-full shrink-0 mt-1.5"
                                                style={{ backgroundColor: meta.dotColor }}
                                                aria-label="Chưa đọc"
                                            />
                                        )}
                                    </div>

                                    <p className="text-xs text-slate-600 line-clamp-2 mt-0.5 mb-1.5 leading-relaxed">
                                        {item.content}
                                    </p>

                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                            <span
                                                className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold border ${meta.pillClass}`}
                                            >
                                                {meta.label}
                                            </span>
                                            <span className="text-[11px] text-slate-400 truncate">
                                                {formatRelativeTime(item.createdAt)}
                                            </span>
                                        </div>

                                        {isUnread && (
                                            <Tooltip title="Đánh dấu đã đọc">
                                                <Button
                                                    type="text"
                                                    size="small"
                                                    icon={<CheckOutlined />}
                                                    onClick={(e) => handleMarkRead(e, item.id)}
                                                    className="!opacity-100 lg:!opacity-0 lg:group-hover:!opacity-100 focus:!opacity-100 !transition-opacity !text-teal-700 hover:!bg-teal-50 !h-9 !w-9 sm:!h-7 sm:!w-7 !p-0"
                                                    aria-label="Đánh dấu đã đọc"
                                                />
                                            </Tooltip>
                                        )}
                                    </div>
                                </div>
                            </div>
                        );
                    })
                )}
            </div>

            {/* Footer */}
            <div className="px-4 py-2.5 bg-slate-50/90 border-t border-slate-100 flex justify-center">
                <Button
                    type="link"
                    icon={<ArrowRightOutlined />}
                    iconPosition="end"
                    onClick={handleViewAll}
                    className="!text-[#0F766E] hover:!text-[#0D9488] !font-semibold !text-xs !h-8"
                >
                    Xem tất cả thông báo
                </Button>
            </div>
        </div>
    );

    return (
        <>
            <Popover
                content={popoverContent}
                trigger="click"
                placement="bottomRight"
                open={open}
                onOpenChange={(nextOpen) => {
                    setOpen(nextOpen);
                    if (nextOpen) {
                        notificationsQuery.refetch();
                    }
                }}
                arrow={false}
                styles={{
                    container: {
                        padding: 0,
                        borderRadius: 16,
                        overflow: 'hidden',
                        width: 410,
                        maxWidth: 'calc(100vw - 24px)',
                        boxShadow: '0 20px 40px -12px rgba(15, 23, 42, 0.18), 0 0 0 1px rgba(15, 23, 42, 0.06)',
                    },
                }}
            >
                <Badge count={unreadCount} overflowCount={99} size="small" offset={[-2, 2]}>
                    <button
                        type="button"
                        className={`btn btn-secondary btn-sm !min-h-[40px] !min-w-[40px] lg:!min-h-[34px] lg:!min-w-0 justify-center transition-colors ${
                            open ? '!border-teal-500 !text-teal-700 !bg-teal-50/70' : ''
                        }`}
                        title={unreadCount > 0 ? `Có ${unreadCount} thông báo chưa đọc` : 'Thông báo hệ thống'}
                        aria-label="Mở danh sách thông báo"
                    >
                        <BellOutlined
                            className={unreadCount > 0 ? 'notif-bell-ring text-[15px] text-teal-700' : 'text-[15px]'}
                            aria-hidden="true"
                        />
                        <span className="hidden md:inline">Thông báo</span>
                    </button>
                </Badge>
            </Popover>

            <StudentTopicDetailModal
                open={topicModalState.open}
                topicId={topicModalState.topicId}
                openLatestRejected={topicModalState.openLatestRejected}
                userId={user?.id}
                onClose={() => setTopicModalState({ open: false, topicId: null, openLatestRejected: false })}
                onGoToTopics={(url) => navigate(url)}
            />
        </>
    );
}

export default NotificationPopover;
