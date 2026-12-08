import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeApiError, getErrorStatus, shouldRetryQuery } from '../apiError.js';

const withNavigatorOnline = async (onlineValue, fn) => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { onLine: onlineValue },
    });
    try {
        return await fn();
    } finally {
        if (descriptor) {
            Object.defineProperty(globalThis, 'navigator', descriptor);
        } else {
            delete globalThis.navigator;
        }
    }
};

test('normalizeApiError maps Axios Network Error when online to friendly Vietnamese message', async () => {
    await withNavigatorOnline(true, () => {
        const axiosErr = Object.assign(new Error('Network Error'), {
            code: 'ERR_NETWORK',
            request: {},
        });
        const normalized = normalizeApiError(axiosErr);
        assert.equal(normalized.success, false);
        assert.equal(normalized.code, 'ERR_NETWORK');
        assert.equal(
            normalized.message,
            'Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng hoặc thử lại sau ít phút.'
        );
        assert.equal(normalized.technicalMessage, 'Network Error');
        assert.equal(shouldRetryQuery(0, normalized), true);
    });
});

test('normalizeApiError maps network error when browser is offline to offline message', async () => {
    await withNavigatorOnline(false, () => {
        const axiosErr = Object.assign(new Error('Network Error'), {
            code: 'ERR_NETWORK',
            request: {},
        });
        const normalized = normalizeApiError(axiosErr);
        assert.equal(normalized.code, 'ERR_NETWORK');
        assert.equal(
            normalized.message,
            'Thiết bị đang mất kết nối Internet. Vui lòng kiểm tra mạng và thử lại.'
        );
    });
});

test('normalizeApiError maps timeout errors to friendly Vietnamese message', async () => {
    await withNavigatorOnline(true, () => {
        const axiosErr = Object.assign(new Error('timeout of 20000ms exceeded'), {
            code: 'ECONNABORTED',
            request: {},
        });
        const normalized = normalizeApiError(axiosErr);
        assert.equal(normalized.code, 'ECONNABORTED');
        assert.equal(
            normalized.message,
            'Máy chủ phản hồi quá lâu. Vui lòng thử lại sau giây lát.'
        );
        assert.equal(normalized.technicalMessage, 'timeout of 20000ms exceeded');
    });
});

test('normalizeApiError preserves backend response message untouched', () => {
    const axiosErr = Object.assign(new Error('Request failed with status code 400'), {
        response: {
            status: 400,
            data: {
                success: false,
                code: 'VALIDATION_ERROR',
                message: 'Dữ liệu biểu mẫu chưa hợp lệ',
            },
        },
    });
    const normalized = normalizeApiError(axiosErr);
    assert.equal(normalized.status, 400);
    assert.equal(normalized.code, 'VALIDATION_ERROR');
    assert.equal(normalized.message, 'Dữ liệu biểu mẫu chưa hợp lệ');
    assert.equal(normalized.technicalMessage, undefined);
});

test('normalization retains HTTP and backend metadata, including legacy error fields', () => {
    for (const status of [403, 409, 500]) {
        const error = normalizeApiError({
            message: 'Axios message',
            code: 'ERR_BAD_RESPONSE',
            request: {},
            response: {
                status,
                data: { message: 'Backend message', error: 'DOMAIN_ERROR', details: { id: 'r1' }, errors: ['invalid'] },
            },
        });
        assert.deepEqual(error, {
            success: false,
            message: 'Backend message',
            status,
            code: 'DOMAIN_ERROR',
            error: 'DOMAIN_ERROR',
            details: { id: 'r1' },
            errors: ['invalid'],
        });
        assert.equal(getErrorStatus(error), status);
        assert.deepEqual(normalizeApiError(error), error);
    }
});

test('normalization retains already normalized confirmation envelopes and maps transport errors', async () => {
    const confirmError = { success: false, message: 'Confirm', status: 409, requiresUserConfirmation: true };
    assert.deepEqual(normalizeApiError(confirmError), confirmError);
    assert.equal(typeof normalizeApiError(null).message, 'string');
    assert.equal(normalizeApiError(null).success, false);

    await withNavigatorOnline(true, () => {
        const transportError = Object.assign(new Error('Offline'), { request: {}, config: { url: '/offline' } });
        assert.deepEqual(normalizeApiError(transportError), {
            success: false,
            message: 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng hoặc thử lại sau ít phút.',
            technicalMessage: 'Offline',
            code: 'ERR_NETWORK',
        });
    });
});

test('getErrorStatus handles Axios and normalized errors without inventing status', () => {
    assert.equal(getErrorStatus({ response: { status: 422 } }), 422);
    assert.equal(getErrorStatus({ status: 403 }), 403);
    assert.equal(getErrorStatus({ code: 'ERR_NETWORK' }), undefined);
    assert.equal(getErrorStatus({ status: NaN }), undefined);
    assert.equal(getErrorStatus(null), undefined);
});

test('enriched native Errors preserve metadata and confirmation through repeated normalization', () => {
    for (const response of [undefined, { status: 503, data: { message: 'Backend unavailable' } }]) {
        const error = Object.assign(new Error('Unavailable'), {
            status: 503,
            code: 'ERR_BAD_RESPONSE',
            details: { id: 'r1' },
            errors: ['confirm first'],
            requiresUserConfirmation: true,
            request: {},
            config: { url: '/protected' },
            ...(response ? { response } : {}),
        });
        const normalized = normalizeApiError(error);
        assert.deepEqual(normalized, {
            success: false,
            message: response ? 'Backend unavailable' : 'Unavailable',
            status: 503,
            code: 'ERR_BAD_RESPONSE',
            details: { id: 'r1' },
            errors: ['confirm first'],
            requiresUserConfirmation: true,
        });
        assert.deepEqual(normalizeApiError(normalizeApiError(normalized)), normalized);
        assert.equal(shouldRetryQuery(0, error), false);
        assert.equal(shouldRetryQuery(0, normalized), false);
    }
});

test('response metadata takes precedence over enriched native Error fields', () => {
    const error = Object.assign(new Error('Unavailable'), {
        details: { id: 'fallback' },
        errors: ['fallback'],
        requiresUserConfirmation: true,
        response: {
            status: 503,
            data: { details: null, errors: ['backend'], requiresUserConfirmation: false },
        },
    });
    const normalized = normalizeApiError(error);
    assert.equal(normalized.details, null);
    assert.deepEqual(normalized.errors, ['backend']);
    assert.equal(normalized.requiresUserConfirmation, false);
    assert.equal(shouldRetryQuery(0, normalized), true);
});

test('query retries once only for network errors and server failures', () => {
    for (const error of [
        { code: 'ERR_NETWORK' },
        { code: 'ECONNABORTED' },
        { code: 'ETIMEDOUT' },
        { request: {}, message: 'Connection failed' },
        { status: 500 },
        { response: { status: 503 } },
        { status: 599 },
    ]) {
        assert.equal(shouldRetryQuery(0, error), true);
        assert.equal(shouldRetryQuery(1, error), false);
        assert.equal(shouldRetryQuery(2, normalizeApiError(error)), false);
        assert.equal(shouldRetryQuery(0, normalizeApiError(error)), true);
    }
});

test('query never retries cancellation, client failures, confirmation, or unknown application failures', () => {
    for (const error of [
        ...[400, 401, 403, 404, 409, 422, 429].map((status) => ({ status })),
        { code: 'ERR_CANCELED' },
        { name: 'AbortError' },
        { __CANCEL__: true },
        { name: 'CanceledError', code: 'ERR_NETWORK' },
        { status: 503, requiresUserConfirmation: true },
        { success: false, message: 'Business rule failed' },
        new Error('Programming error'),
        null,
    ]) {
        assert.equal(shouldRetryQuery(0, error), false);
        assert.equal(shouldRetryQuery(0, normalizeApiError(error)), false);
    }
});

