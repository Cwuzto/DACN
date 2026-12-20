import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../services/api';
import { requireSuccess } from './semesterQueries';

export const topicDecisionKeys = {
    all: ['topic-decisions'],
    list: (params = {}) => ['topic-decisions', 'list', params],
    detail: (id) => ['topic-decisions', 'detail', id ?? null],
};

const createIdempotencyHeaders = (prefix = 'topic-dec') => ({
    headers: {
        'Idempotency-Key': globalThis.crypto?.randomUUID?.()
            || `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    },
});

const cleanQueryParams = (params = {}) => {
    const cleaned = {};
    if (params?.semesterId !== undefined && params?.semesterId !== null && params?.semesterId !== '') {
        cleaned.semesterId = params.semesterId;
    }
    if (params?.status && params.status !== 'ALL') {
        cleaned.status = params.status;
    }
    return cleaned;
};

const invalidateDecisionRelatedQueries = async (client, decisionId = null) => {
    const tasks = [
        client.invalidateQueries({ queryKey: topicDecisionKeys.all }),
        client.invalidateQueries({ queryKey: ['institute-operations'] }),
        client.invalidateQueries({ queryKey: ['semesters'] }),
        client.invalidateQueries({
            predicate: (query) => (
                Array.isArray(query.queryKey) && (
                    query.queryKey.includes('institute-operations')
                    || query.queryKey.includes('semesters')
                    || query.queryKey.includes('registrations')
                )
            ),
        }),
    ];

    if (decisionId) {
        tasks.push(client.invalidateQueries({ queryKey: topicDecisionKeys.detail(decisionId) }));
    }

    await Promise.all(tasks);
};

export const useTopicDecisionsQuery = (params = {}, options = {}) => {
    const normalizedParams = cleanQueryParams(params);
    return useQuery({
        queryKey: topicDecisionKeys.list(normalizedParams),
        queryFn: async ({ signal }) => requireSuccess(
            await api.get('/topic-decisions', { params: normalizedParams, signal }),
        ).data,
        ...options,
    });
};

export const useTopicDecisionDetailQuery = (decisionId, options = {}) => {
    const { enabled, ...restOptions } = options;
    return useQuery({
        queryKey: topicDecisionKeys.detail(decisionId),
        queryFn: async ({ signal }) => requireSuccess(
            await api.get(`/topic-decisions/${decisionId}`, { signal }),
        ).data,
        enabled: enabled !== undefined ? (Boolean(decisionId) && Boolean(enabled)) : Boolean(decisionId),
        ...restOptions,
    });
};

export const useCreateTopicDecisionMutation = () => {
    const client = useQueryClient();
    return useMutation({
        mutationFn: async (payload) => requireSuccess(
            await api.post('/topic-decisions', payload, createIdempotencyHeaders('topic-dec-create')),
        ).data,
        onSuccess: async (data) => {
            await invalidateDecisionRelatedQueries(client, data?.id ?? null);
        },
    });
};

export const useUpdateDraftTopicDecisionMutation = () => {
    const client = useQueryClient();
    return useMutation({
        mutationFn: async ({ decisionId, id, ...payload }) => {
            const targetId = decisionId ?? id;
            return requireSuccess(
                await api.patch(`/topic-decisions/${targetId}`, payload),
            ).data;
        },
        onSuccess: async (data, variables) => {
            const targetId = data?.id ?? variables?.decisionId ?? variables?.id ?? null;
            await invalidateDecisionRelatedQueries(client, targetId);
        },
    });
};

export const useDeleteDraftTopicDecisionMutation = () => {
    const client = useQueryClient();
    return useMutation({
        mutationFn: async (input) => {
            const targetId = typeof input === 'object' && input !== null
                ? (input.decisionId ?? input.id)
                : input;
            return requireSuccess(
                await api.delete(`/topic-decisions/${targetId}`),
            ).data;
        },
        onSuccess: async (_data, variables) => {
            const targetId = typeof variables === 'object' && variables !== null
                ? (variables.decisionId ?? variables.id)
                : variables;
            await invalidateDecisionRelatedQueries(client, targetId ?? null);
        },
    });
};

export const useAttachTopicDecisionSignedPdfMutation = () => {
    const client = useQueryClient();
    return useMutation({
        mutationFn: async ({ decisionId, id, assetId, fileUrl, fileName }) => {
            const targetId = decisionId ?? id;
            return requireSuccess(
                await api.post(`/topic-decisions/${targetId}/signed-pdf`, {
                    ...(assetId ? { assetId } : {}),
                    ...(fileUrl ? { fileUrl } : {}),
                    ...(fileName ? { fileName } : {}),
                }),
            ).data;
        },
        onSuccess: async (data, variables) => {
            const targetId = data?.id ?? variables?.decisionId ?? variables?.id ?? null;
            await invalidateDecisionRelatedQueries(client, targetId);
        },
    });
};

export const usePublishTopicDecisionMutation = () => {
    const client = useQueryClient();
    return useMutation({
        mutationFn: async (input) => {
            const isObject = typeof input === 'object' && input !== null;
            const targetId = isObject ? (input.decisionId ?? input.id) : input;
            const payload = isObject ? { ...input } : {};
            delete payload.decisionId;
            delete payload.id;
            return requireSuccess(
                await api.post(
                    `/topic-decisions/${targetId}/publish`,
                    payload,
                    createIdempotencyHeaders('topic-dec-publish'),
                ),
            ).data;
        },
        onSuccess: async (data, variables) => {
            const targetId = data?.id
                ?? (typeof variables === 'object' && variables !== null ? (variables.decisionId ?? variables.id) : variables)
                ?? null;
            await invalidateDecisionRelatedQueries(client, targetId);
        },
    });
};
