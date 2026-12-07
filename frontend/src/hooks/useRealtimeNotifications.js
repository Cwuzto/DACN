import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../query/queryKeys';
import authService from '../services/authService';
import { getErrorStatus } from '../utils/apiError';

const MAX_RECONNECT_DELAY_MS = 30000;
const BASE_RECONNECT_DELAY_MS = 2000;
const INVALIDATE_DEBOUNCE_MS = 250;

function resolveNotificationWsUrl(ticket) {
    const explicitWsUrl = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_WS_URL : '';
    const isViteDevBrowser =
        typeof import.meta !== 'undefined' &&
        Boolean(import.meta.env?.DEV) &&
        import.meta.env?.MODE !== 'test' &&
        typeof window !== 'undefined';
    const apiUrl =
        (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL) ||
        (isViteDevBrowser ? '/api' : 'http://localhost:5000/api');

    if (explicitWsUrl && typeof explicitWsUrl === 'string' && explicitWsUrl.trim()) {
        try {
            const parsedWs = new URL(explicitWsUrl.trim(), typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5000');
            const wsProtocol = parsedWs.protocol === 'https:' || parsedWs.protocol === 'wss:' ? 'wss:' : 'ws:';
            const cleanPath = parsedWs.pathname && parsedWs.pathname !== '/' ? parsedWs.pathname.replace(/\/+$/, '') : '/ws/notifications';
            return `${wsProtocol}//${parsedWs.host}${cleanPath}?ticket=${encodeURIComponent(ticket)}`;
        } catch {
            // Fall through to VITE_API_URL resolution
        }
    }

    try {
        const parsed = new URL(apiUrl, typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5000');
        const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
        return `${wsProtocol}//${parsed.host}/ws/notifications?ticket=${encodeURIComponent(ticket)}`;
    } catch {
        return `ws://localhost:5000/ws/notifications?ticket=${encodeURIComponent(ticket)}`;
    }
}

function getAuthToken() {
    if (typeof window === 'undefined') return null;
    try {
        return localStorage.getItem('token') || sessionStorage.getItem('token') || null;
    } catch {
        return null;
    }
}

/**
 * Xác định các nhóm query domain cần làm mới realtime (chỉ refetch các query đang active trên màn hình)
 * dựa theo loại thông báo (`type`) và đường dẫn tham chiếu (`referenceUrl`).
 */
function resolveAffectedDomains(notification) {
    const domains = new Set(['dashboard', 'student-dashboard', 'oversight']);
    const type = String(notification?.type || '').toUpperCase();
    const refUrl = String(notification?.referenceUrl || '').toLowerCase();

    const isTopicOrRegistration =
        type === 'APPROVAL' ||
        type.includes('TOPIC') ||
        type.includes('REGISTRATION') ||
        type.includes('ENROLLMENT') ||
        refUrl.includes('topic') ||
        refUrl.includes('approval') ||
        refUrl.includes('enrollment') ||
        refUrl.includes('project-period');

    const isProgressOrForms =
        type === 'SUBMISSION' ||
        type === 'TASK_REMINDER' ||
        type.includes('BM01') ||
        type.includes('BM02') ||
        type.includes('BM03') ||
        type.includes('BM04') ||
        refUrl.includes('submission') ||
        refUrl.includes('progress') ||
        refUrl.includes('outline') ||
        refUrl.includes('bm02') ||
        refUrl.includes('title-adjustment') ||
        refUrl.includes('work-hub') ||
        refUrl.includes('institute');

    const isDefenseOrGrading =
        type.includes('DEFENSE') ||
        type.includes('COUNCIL') ||
        type.includes('GRADE') ||
        type.includes('ARCHIVE') ||
        refUrl.includes('council') ||
        refUrl.includes('defense') ||
        refUrl.includes('grading') ||
        refUrl.includes('grade') ||
        refUrl.includes('archive') ||
        refUrl.includes('dossier');

    if (isTopicOrRegistration) {
        domains.add('topics');
        domains.add('registrations');
        domains.add('enrollments');
        domains.add('semesters');
    }

    if (isProgressOrForms) {
        domains.add('registrations');
        domains.add('tasks');
        domains.add('outline');
        domains.add('checkpoints');
        domains.add('meeting-logs');
        domains.add('bm02');
        domains.add('bm02a');
        domains.add('evaluations');
        domains.add('manual-review');
        domains.add('institute-operations');
        domains.add('archives');
    }

    if (isDefenseOrGrading) {
        domains.add('councils');
        domains.add('grading');
        domains.add('archives');
        domains.add('registrations');
        domains.add('evaluations');
        domains.add('institute-operations');
    }

    if (type.includes('DELEGATION') || refUrl.includes('delegation')) {
        domains.add('delegations');
    }

    if (refUrl.includes('announcement')) {
        domains.add('announcements');
    }

    // Fallback cho thông báo SYSTEM / broadcast chung chưa gắn phân loại cụ thể
    if (!isTopicOrRegistration && !isProgressOrForms && !isDefenseOrGrading) {
        domains.add('topics');
        domains.add('registrations');
        domains.add('tasks');
        domains.add('archives');
        domains.add('councils');
        domains.add('grading');
        domains.add('announcements');
        domains.add('delegations');
    }

    return Array.from(domains);
}

/**
 * Kết nối WebSocket nhận thông báo realtime từ backend (/ws/notifications),
 * tự động cập nhật chuông thông báo và làm mới các dữ liệu đang hiển thị trên màn hình
 * mà không cần người dùng tải lại trang.
 */
export default function useRealtimeNotifications(user, scope) {
    const queryClient = useQueryClient();
    const scopeRef = useRef(scope);
    useEffect(() => {
        scopeRef.current = scope;
    }, [scope]);

    const userId = user?.id;

    useEffect(() => {
        if (!userId || typeof WebSocket === 'undefined') return undefined;

        let socket = null;
        let reconnectTimer = null;
        let flushTimer = null;
        let attempt = 0;
        let disposed = false;
        const pendingDomains = new Set();

        const flushInvalidations = () => {
            flushTimer = null;
            const currentScope = scopeRef.current;
            if (!Array.isArray(currentScope)) return;

            // Luôn làm mới cache thông báo (kể cả khi popover đang đóng)
            queryClient.invalidateQueries({
                queryKey: queryKeys.notifications.all(currentScope),
            });

            // Chỉ tự refetch các query nghiệp vụ đang mở (active) trên màn hình hiện tại
            const domainsToRefresh = Array.from(pendingDomains);
            pendingDomains.clear();
            for (const domain of domainsToRefresh) {
                queryClient.invalidateQueries({
                    queryKey: [...currentScope, domain],
                    refetchType: 'active',
                });
            }
        };

        const scheduleInvalidation = (notificationData) => {
            const domains = resolveAffectedDomains(notificationData);
            for (const domain of domains) {
                pendingDomains.add(domain);
            }
            if (!flushTimer) {
                flushTimer = setTimeout(flushInvalidations, INVALIDATE_DEBOUNCE_MS);
            }
        };

        const connect = async () => {
            if (disposed) return;
            const token = getAuthToken();
            if (!token) return;

            let ticket = null;
            try {
                const ticketRes = await authService.issueWsTicket();
                ticket = ticketRes?.data?.ticket || ticketRes?.ticket || null;
            } catch (err) {
                if (disposed) return;
                const status = getErrorStatus(err);
                if (status === 401 || status === 403) {
                    return;
                }
                scheduleReconnect();
                return;
            }

            if (disposed || !ticket) {
                if (!disposed) scheduleReconnect();
                return;
            }

            const wsUrl = resolveNotificationWsUrl(ticket);
            try {
                socket = new WebSocket(wsUrl);
            } catch {
                scheduleReconnect();
                return;
            }

            socket.onopen = () => {
                attempt = 0;
            };

            socket.onmessage = (event) => {
                try {
                    const payload = JSON.parse(event.data);
                    if (payload?.event === 'notification:new') {
                        scheduleInvalidation(payload.data);
                    }
                } catch {
                    // Ignore malformed frames
                }
            };

            socket.onclose = (event) => {
                socket = null;
                if (disposed) return;
                // 4001 = Unauthorized (token hết hạn/không hợp lệ), không tự reconnect vô hạn
                if (event?.code === 4001) return;
                scheduleReconnect();
            };

            socket.onerror = () => {
                try {
                    socket?.close();
                } catch {
                    // Ignore
                }
            };
        };

        const scheduleReconnect = () => {
            if (disposed || reconnectTimer) return;
            const delay = Math.min(BASE_RECONNECT_DELAY_MS * Math.pow(2, attempt), MAX_RECONNECT_DELAY_MS);
            attempt += 1;
            reconnectTimer = setTimeout(() => {
                reconnectTimer = null;
                connect();
            }, delay);
        };

        connect();

        return () => {
            disposed = true;
            if (reconnectTimer) {
                clearTimeout(reconnectTimer);
                reconnectTimer = null;
            }
            if (flushTimer) {
                clearTimeout(flushTimer);
                flushTimer = null;
            }
            pendingDomains.clear();
            if (socket) {
                try {
                    socket.close(1000, 'Client unmounted');
                } catch {
                    // Ignore
                }
                socket = null;
            }
        };
    }, [userId, queryClient]);
}
