import axios from 'axios';
import useAuthStore from '../stores/authStore.js';
import { normalizeApiError } from '../utils/apiError.js';

const isViteDevBrowser =
    typeof import.meta !== 'undefined' &&
    Boolean(import.meta.env?.DEV) &&
    import.meta.env?.MODE !== 'test' &&
    typeof window !== 'undefined';

export const API_BASE_URL =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL) ||
    (isViteDevBrowser ? '/api' : 'http://localhost:5000/api');

// BroadcastChannel for cross-tab session & permission synchronization
export const authSyncChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('dacn_auth_sync') : null;
if (authSyncChannel?.unref) {
    try {
        authSyncChannel.unref();
    } catch {}
}
export const authChannel = authSyncChannel;

/**
 * Broadcast permission update event across all open tabs.
 * Payload includes canonical { type: 'PERMISSIONS_UPDATED', userId, permissionVersion, reason }.
 */
export const broadcastPermissionsUpdated = ({ userId, permissionVersion, reason } = {}) => {
    if (!authSyncChannel) return;
    try {
        authSyncChannel.postMessage({
            type: 'PERMISSIONS_UPDATED',
            userId,
            permissionVersion,
            reason,
        });
    } catch {}
};

// Cross-tab broadcast receiver for automatic permission refresh
if (authSyncChannel) {
    authSyncChannel.onmessage = (event) => {
        const data = event?.data;
        const type = data?.type;
        if (type === 'AUTH_LOGOUT') {
            try {
                if (typeof sessionStorage !== 'undefined') {
                    sessionStorage.removeItem('token');
                    sessionStorage.removeItem('user');
                }
                if (typeof localStorage !== 'undefined') {
                    localStorage.removeItem('token');
                    localStorage.removeItem('user');
                }
                useAuthStore.setState({ token: null, user: null, isAuthenticated: false });
                if (typeof window !== 'undefined' && window.location?.pathname !== '/') {
                    window.location.replace('/');
                }
            } catch {}
            return;
        }
        if (type === 'AUTH_SESSION_CHANGED') {
            try {
                const store = useAuthStore.getState();
                const currentUserId = store?.user?.id || null;
                if (data?.userId && currentUserId && data.userId !== currentUserId) {
                    const nextToken = typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null;
                    const nextUserRaw = typeof localStorage !== 'undefined' ? localStorage.getItem('user') : null;
                    const nextUser = nextUserRaw ? JSON.parse(nextUserRaw) : null;
                    if (nextToken && nextUser && nextUser.id === data.userId) {
                        useAuthStore.setState({ token: nextToken, user: nextUser, isAuthenticated: true });
                    }
                }
            } catch {}
            return;
        }
        if (type === 'PERMISSIONS_UPDATED' || type === 'PERMISSION_VERSION_UPDATED') {
            try {
                const store = useAuthStore.getState();
                const currentUserId = store?.user?.id;
                if (!data?.userId || data.userId === currentUserId) {
                    if (typeof store.refreshPermissions === 'function') {
                        store.refreshPermissions({
                            reason: data?.reason || 'broadcast_sync',
                            expectedVersion: data?.permissionVersion,
                        }).catch(() => {});
                    } else if (typeof store.refreshSession === 'function') {
                        store.refreshSession().catch(() => {});
                    }
                }
            } catch {}
        }
    };
}

// Single-flight refresh token mutex
let refreshingPromise = null;

// Tạo instance Axios với cấu hình mặc định
const api = axios.create({
    baseURL: API_BASE_URL,
    timeout: 20000,
    headers: {
        'Content-Type': 'application/json',
    },
});

// ============================
// REQUEST INTERCEPTOR
// Tự động gắn JWT Token vào mỗi request
// ============================
api.interceptors.request.use(
    (config) => {
        const token = (typeof localStorage !== 'undefined' && localStorage.getItem('token')) ||
                      (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('token'));
        if (token) {
            config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
    },
    (error) => Promise.reject(error)
);

// ============================
// RESPONSE INTERCEPTOR
// Xử lý lỗi chung (VD: token hết hạn -> đẩy ra login, 409 stale replay, 403 bảo toàn session)
// ============================
api.interceptors.response.use(
    (response) => {
        if (response.config?.responseType === 'blob') {
            return {
                data: response.data,
                headers: response.headers || {},
                status: response.status,
            };
        }
        return response.data?.success === false
            ? Promise.reject(normalizeApiError({ response }))
            : response.data;
    },
    async (error) => {
        if (error?.response?.data && typeof error.response.data.text === 'function') {
            const mime = String(error.response.data.type || '').toLowerCase();
            if (mime.includes('json') || error.response.status >= 400) {
                try {
                    const text = await error.response.data.text();
                    if (text && text.trim().startsWith('{')) {
                        error.response.data = JSON.parse(text);
                    }
                } catch {
                    // Keep original Blob if response body is not valid JSON
                }
            }
        }
        const config = error.config;
        const isLoginRequest = config?.url?.includes('/auth/login');
        const currentPath = typeof window !== 'undefined' && window.location ? window.location.pathname : '';

        // Không bao giờ redirect cứng nếu người dùng đang ở trang chủ '/' hoặc các trang công khai
        const isPublicPath =
            currentPath === '/' ||
            currentPath === '/login' ||
            currentPath === '/forgot-password' ||
            !currentPath;

        // ============================================================
        // 409 Conflict: PERMISSION_VERSION_STALE
        // Single-flight token refresh + Safe Replay Check
        // ============================================================
        const isStaleVersion = error.response?.status === 409 && (
            error.response?.data?.error === 'PERMISSION_VERSION_STALE' ||
            error.response?.data?.message?.includes?.('PERMISSION_VERSION_STALE')
        );

        if (isStaleVersion && config) {
            if (config._retry) {
                return Promise.reject(normalizeApiError(error));
            }
            config._retry = true;

            try {
                if (!refreshingPromise) {
                    const oldToken = (typeof localStorage !== 'undefined' && localStorage.getItem('token')) ||
                                     (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('token'));

                    refreshingPromise = (async () => {
                        try {
                            const res = await axios.get(`${API_BASE_URL}/auth/me`, {
                                headers: oldToken ? { Authorization: `Bearer ${oldToken}` } : {},
                            });
                            const data = res?.data;
                            const newToken = data?.token;
                            const newUser = data?.data;

                            if (newToken) {
                                const hasLocal = typeof localStorage !== 'undefined' && (localStorage.getItem('token') || localStorage.getItem('user'));
                                const hasSession = typeof sessionStorage !== 'undefined' && (sessionStorage.getItem('token') || sessionStorage.getItem('user'));

                                if (hasSession && !hasLocal) {
                                    sessionStorage.setItem('token', newToken);
                                    if (newUser) sessionStorage.setItem('user', JSON.stringify(newUser));
                                } else {
                                    if (typeof localStorage !== 'undefined') {
                                        localStorage.setItem('token', newToken);
                                        if (newUser) localStorage.setItem('user', JSON.stringify(newUser));
                                    }
                                }
                            }

                            try {
                                if (useAuthStore?.getState) {
                                    const store = useAuthStore.getState();
                                    if (typeof store.updateUser === 'function' && newUser) {
                                        store.updateUser(newUser);
                                    }
                                    if (newToken) {
                                        useAuthStore.setState({ token: newToken });
                                    }
                                }
                            } catch {}

                            try {
                                broadcastPermissionsUpdated({
                                    userId: newUser?.id,
                                    permissionVersion: newUser?.permissionVersion,
                                    reason: 'permission_version_stale',
                                });
                            } catch {}

                            return newToken;
                        } finally {
                            refreshingPromise = null;
                        }
                    })();
                }

                const newToken = await refreshingPromise;

                // Safe Replay Check:
                // GET/HEAD or requests with Idempotency-Key are safely replayed.
                const method = (config.method || 'get').toUpperCase();
                const isSafeMethod = method === 'GET' || method === 'HEAD';

                let idempotencyKey = null;
                if (config.headers) {
                    if (typeof config.headers.get === 'function') {
                        idempotencyKey = config.headers.get('Idempotency-Key') || config.headers.get('idempotency-key');
                    }
                    if (!idempotencyKey) {
                        idempotencyKey = config.headers['Idempotency-Key'] || config.headers['idempotency-key'];
                    }
                }

                const effectiveToken = newToken || (typeof localStorage !== 'undefined' && localStorage.getItem('token')) || (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('token'));
                if (isSafeMethod || idempotencyKey) {
                    if (config.headers) {
                        if (typeof config.headers.set === 'function') {
                            config.headers.set('Authorization', `Bearer ${effectiveToken}`);
                        } else {
                            config.headers.Authorization = `Bearer ${effectiveToken}`;
                            config.headers['Authorization'] = `Bearer ${effectiveToken}`;
                        }
                    } else {
                        config.headers = { Authorization: `Bearer ${effectiveToken}` };
                    }
                    return api(config);
                }

                // Mutations WITHOUT Idempotency-Key: Block auto-replay to prevent duplicate writes
                return Promise.reject({
                    ...normalizeApiError(error),
                    requiresUserConfirmation: true,
                    message: 'Quyền hạn vừa được cập nhật trên hệ thống. Vui lòng xác nhận để gửi lại thao tác.',
                });
            } catch (refreshErr) {
                return Promise.reject(normalizeApiError(refreshErr || error));
            }
        }

        // ============================================================
        // 401 Unauthorized or ACCOUNT_DISABLED
        // Xóa sạch storage và điều hướng về trang chủ
        // ============================================================
        const isAccountDisabled = error.response?.data?.error === 'ACCOUNT_DISABLED';
        const isUnauthorized = error.response?.status === 401;

        if ((isUnauthorized || isAccountDisabled) && !isLoginRequest) {
            if (typeof localStorage !== 'undefined') {
                localStorage.removeItem('token');
                localStorage.removeItem('user');
            }
            if (typeof sessionStorage !== 'undefined') {
                sessionStorage.removeItem('token');
                sessionStorage.removeItem('user');
            }

            try {
                if (typeof useAuthStore?.getState === 'function') {
                    useAuthStore.getState().logout?.();
                }
            } catch {}

            // Phiên không còn hợp lệ: rời phân hệ bảo vệ và trở về portal công khai.
            if (!isPublicPath && typeof window !== 'undefined' && window.location?.replace) {
                window.location.replace('/');
            }
        }

        // ============================================================
        // Invariant: 403 Forbidden strictly preserves session and tokens
        // Never logout on 403 (Forbidden, COI, out-of-scope domain guards)
        // ============================================================
        return Promise.reject(normalizeApiError(error));
    }
);

export const apiClient = api;
export default api;
