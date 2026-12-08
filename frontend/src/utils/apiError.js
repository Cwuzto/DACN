const NETWORK_CODES = new Set([
    'ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED',
    'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'EPIPE',
]);

const isCancellation = (error) => error?.code === 'ERR_CANCELED'
    || error?.__CANCEL__ === true
    || error?.name === 'AbortError'
    || error?.name === 'CanceledError';

export const getErrorStatus = (error) => {
    const status = error?.response?.status ?? error?.status;
    return typeof status === 'number' && Number.isFinite(status) ? status : undefined;
};

const TIMEOUT_MESSAGE_REGEX = /^timeout of \d+ms exceeded$/i;

const resolveFriendlyMessage = ({ error, payload, code, status }) => {
    if (payload.message) {
        return { message: payload.message };
    }

    const rawMessage = error?.message || (typeof error === 'string' ? error : '');

    if (code === 'ERR_CANCELED') {
        return {
            message: 'Yêu cầu đã được hủy.',
            ...(rawMessage && rawMessage !== 'Yêu cầu đã được hủy.' ? { technicalMessage: rawMessage } : {}),
        };
    }

    const isNetworkOrNoResponse =
        status === undefined && (
            NETWORK_CODES.has(code)
            || rawMessage === 'Network Error'
            || TIMEOUT_MESSAGE_REGEX.test(rawMessage)
            || Boolean(error?.request && !error?.response)
        );

    if (isNetworkOrNoResponse) {
        const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
        let friendlyMessage;
        if (isOffline) {
            friendlyMessage = 'Thiết bị đang mất kết nối Internet. Vui lòng kiểm tra mạng và thử lại.';
        } else if (code === 'ECONNABORTED' || code === 'ETIMEDOUT' || TIMEOUT_MESSAGE_REGEX.test(rawMessage)) {
            friendlyMessage = 'Máy chủ phản hồi quá lâu. Vui lòng thử lại sau giây lát.';
        } else {
            friendlyMessage = 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng hoặc thử lại sau ít phút.';
        }
        return {
            message: friendlyMessage,
            ...(rawMessage ? { technicalMessage: rawMessage } : {}),
        };
    }

    return {
        message: rawMessage || 'Đã xảy ra lỗi. Vui lòng thử lại.',
    };
};

export const normalizeApiError = (error) => {
    const data = error?.response ? error.response.data : error;
    // Keep backend envelope fields used by existing callers, without leaking Axios internals.
    const payload = data && typeof data === 'object' && !(data instanceof Error)
        && (error?.response || !error?.request) ? data : {};
    const status = getErrorStatus(error);
    const code = isCancellation(error) ? 'ERR_CANCELED'
        : payload.code ?? (typeof payload.error === 'string' ? payload.error : undefined)
            ?? error?.code ?? (error?.request && !error?.response ? 'ERR_NETWORK' : undefined);
    const metadata = {};
    for (const field of ['details', 'errors', 'requiresUserConfirmation']) {
        const value = payload[field] !== undefined ? payload[field] : error?.[field];
        if (value !== undefined) metadata[field] = value;
    }
    const { message, technicalMessage } = resolveFriendlyMessage({ error, payload, code, status });

    return {
        ...payload,
        ...metadata,
        success: false,
        message,
        ...(technicalMessage !== undefined ? { technicalMessage } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(code !== undefined ? { code } : {}),
    };
};

export const shouldRetryQuery = (failureCount, error) => {
    const normalized = normalizeApiError(error);
    if (failureCount >= 1 || normalized.code === 'ERR_CANCELED' || normalized.requiresUserConfirmation) {
        return false;
    }
    const status = getErrorStatus(normalized);
    if (status !== undefined) return status >= 500 && status < 600;
    return NETWORK_CODES.has(normalized.code);
};
