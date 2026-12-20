import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import userService from '../services/userService';
import authService from '../services/authService';
import { queryKeys } from '../query/queryKeys';
import { requireSuccess } from './semesterQueries';
import { broadcastPermissionsUpdated } from '../services/api';
import useAuthStore from '../stores/authStore';

export const userKeys = {
    counts: scope => [...queryKeys.users.all(scope), 'counts'],
    permissions: (scope, id) => [...queryKeys.users.detail(scope, id), 'permissions'],
    publicLecturers: (scope) => [...queryKeys.users.all(scope), 'public-lecturers'],
    programDirectors: (scope) => [...queryKeys.users.all(scope), 'program-directors'],
    currentUser: (scope) => [...queryKeys.users.detail(scope, 'me')],
};
export const useUsers = (scope, filters, enabled = true) => useQuery({
    queryKey: queryKeys.users.list(scope, filters),
    queryFn: async () => requireSuccess(await userService.getUsers(filters)),
    enabled,
});
export const usePublicLecturers = (scope, enabled = true) => useQuery({
    queryKey: userKeys.publicLecturers(scope),
    queryFn: async () => requireSuccess(await userService.getPublicLecturers()).data,
    enabled,
});
export const useCurrentUser = (scope, enabled = true) => useQuery({
    queryKey: userKeys.currentUser(scope),
    queryFn: async () => requireSuccess(await authService.getMe()).data,
    enabled,
});
export const useUserRoleCounts = scope => useQuery({
    queryKey: userKeys.counts(scope),
    queryFn: async () => {
        const roles = ['ADMIN', 'LECTURER', 'STUDENT'];
        const results = {};
        for (const role of roles) {
            const res = await userService.getUsers({ role, page: 1, limit: 1 }).then(requireSuccess);
            results[role] = res.pagination.total;
        }
        return results;
    },
});
export const useUserPermissions = (scope, id) => useQuery({
    queryKey: userKeys.permissions(scope, id),
    queryFn: async () => requireSuccess(await userService.getUserPermissions(id)).data,
    enabled: Boolean(id),
});

export const useDepartmentProgramDirectors = (scope, enabled = true) => useQuery({
    queryKey: userKeys.programDirectors(scope),
    queryFn: async () => requireSuccess(await userService.getDepartmentProgramDirectors()).data || [],
    enabled,
});

export const useAssignDepartmentProgramDirector = (scope) => {
    const client = useQueryClient();
    return useMutation({
        mutationFn: async (payload) => requireSuccess(await userService.assignDepartmentProgramDirector(payload)),
        onSuccess: async () => {
            await Promise.all([
                client.invalidateQueries({ queryKey: userKeys.programDirectors(scope) }),
                client.invalidateQueries({ queryKey: queryKeys.users.lists(scope) }),
                client.invalidateQueries({ queryKey: userKeys.counts(scope) }),
                client.invalidateQueries({ queryKey: queryKeys.permissions.list(scope, { resource: 'groups' }) }),
            ]);
            broadcastPermissionsUpdated({ reason: 'department_program_director_assigned' });
        },
    });
};

export const useUserMutation = scope => {
    const client = useQueryClient();
    return useMutation({
        mutationFn: async ({ action, id, data }) => {
            const request = {
                create: () => userService.createUser(data),
                update: () => userService.updateUser(id, data),
                delete: () => userService.deleteUser(id),
                toggleActive: () => userService.toggleActive(id),
                resetPassword: () => userService.resetPassword(id),
                permissionGroups: () => userService.updateUserPermissionGroups(id, data),
                import: () => userService.importUsersExcel(data),
            }[action];
            return requireSuccess(await request());
        },
        onSuccess: async (_, { action, id }) => {
            if (action === 'resetPassword') return;
            const keys = [queryKeys.users.lists(scope), userKeys.programDirectors(scope)];
            if (action !== 'permissionGroups') keys.push(userKeys.counts(scope));
            if (id) keys.push(queryKeys.users.detail(scope, id));
            if (action === 'permissionGroups') keys.push(queryKeys.permissions.list(scope, { resource: 'groups' }));
            keys.forEach(queryKey => {
                client.invalidateQueries({ queryKey });
            });

            if (action === 'permissionGroups') {
                broadcastPermissionsUpdated({
                    userId: id,
                    reason: 'user_permission_groups_updated',
                });
                const currentUser = useAuthStore.getState().user;
                if (currentUser?.id === id && typeof useAuthStore.getState().refreshPermissions === 'function') {
                    useAuthStore.getState().refreshPermissions({ reason: 'user_permission_groups_updated' }).catch(() => {});
                }
            }
        },
    });
};
