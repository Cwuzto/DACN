import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { masterDataService } from '../services/masterDataService';
import { queryKeys } from '../query/queryKeys';
import { requireSuccess } from './semesterQueries';
import { enrollmentKeys } from './enrollmentQueries';

export const useMasterProjectCatalogs = (scope, includeInactive = true, enabled = true) =>
    useQuery({
        queryKey: queryKeys.masterData.projectCatalogs(scope, { includeInactive: Boolean(includeInactive) }),
        queryFn: async () =>
            requireSuccess(
                await masterDataService.getProjectCatalogs({
                    includeInactive: includeInactive ? 'true' : 'false',
                })
            ).data,
        enabled,
    });

export const useMasterAcademicUnits = (scope, type = undefined, includeInactive = true, enabled = true) => {
    const normalizedType = type ? String(type).trim().toUpperCase() : undefined;
    const params = {
        includeInactive: includeInactive ? 'true' : 'false',
    };
    if (normalizedType) {
        params.type = normalizedType;
    }

    return useQuery({
        queryKey: queryKeys.masterData.academicUnits(scope, {
            type: normalizedType || 'ALL',
            includeInactive: Boolean(includeInactive),
        }),
        queryFn: async () => requireSuccess(await masterDataService.getAcademicUnits(params)).data,
        enabled,
    });
};

export const useMasterDataMutation = (scope) => {
    const client = useQueryClient();

    return useMutation({
        mutationFn: async ({ action, args = [] }) => {
            const fn = masterDataService[action];
            if (typeof fn !== 'function') {
                throw new Error(`Thao tác danh mục chuẩn không hợp lệ: ${action}`);
            }
            return requireSuccess(await fn(...args));
        },
        onSuccess: async (_, { action }) => {
            const keysToInvalidate = [queryKeys.masterData.all(scope)];

            if (
                action === 'createProjectCatalog'
                || action === 'updateProjectCatalog'
                || action === 'deleteProjectCatalog'
            ) {
                keysToInvalidate.push(enrollmentKeys.catalogs(scope));
                keysToInvalidate.push([...queryKeys.semesters.all(scope), 'readiness']);
            }

            await Promise.all(
                keysToInvalidate.map((queryKey) => client.invalidateQueries({ queryKey }))
            );
        },
    });
};

