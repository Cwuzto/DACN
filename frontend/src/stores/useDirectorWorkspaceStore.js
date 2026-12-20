import { create } from 'zustand';

export const DIRECTOR_WORKSPACE_STORAGE_KEY = 'dacn_director_workspace_mode';
export const DIRECTOR_WORKSPACE_MODES = Object.freeze({
    DIRECTOR: 'DIRECTOR',
    MENTOR: 'MENTOR',
});

function isValidMode(value) {
    return value === DIRECTOR_WORKSPACE_MODES.DIRECTOR || value === DIRECTOR_WORKSPACE_MODES.MENTOR;
}

function readStoredWorkspaceMode() {
    try {
        if (typeof localStorage === 'undefined') {
            return DIRECTOR_WORKSPACE_MODES.DIRECTOR;
        }
        const saved = localStorage.getItem(DIRECTOR_WORKSPACE_STORAGE_KEY);
        return isValidMode(saved) ? saved : DIRECTOR_WORKSPACE_MODES.DIRECTOR;
    } catch {
        return DIRECTOR_WORKSPACE_MODES.DIRECTOR;
    }
}

function writeStoredWorkspaceMode(mode) {
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(DIRECTOR_WORKSPACE_STORAGE_KEY, mode);
        }
    } catch {
        // Ignore storage errors in SSR / restricted browser contexts
    }
}

function extractUserGroupCodes(user) {
    if (!user || typeof user !== 'object') return [];
    const fromPermissionGroups = Array.isArray(user.permissionGroups)
        ? user.permissionGroups
            .map((group) => (typeof group === 'string' ? group : group?.code))
            .filter(Boolean)
        : [];
    const fromGroupCodes = Array.isArray(user.groupCodes)
        ? user.groupCodes.filter((code) => typeof code === 'string' && code.trim())
        : [];
    return Array.from(new Set([...fromPermissionGroups, ...fromGroupCodes]));
}

/**
 * Kiểm tra người dùng có phải Giám đốc chương trình hoạt động ở chế độ kép
 * ("Điều hành chương trình" vs "GVHD cá nhân") hay không.
 * Chỉ áp dụng cho giảng viên thuộc nhóm GIAM_DOC_CHUONG_TRINH và không phải QUAN_TRI_VIEN.
 */
export function isProgramDirectorDualModeUser(user) {
    if (!user || user.role !== 'LECTURER') return false;
    const codes = extractUserGroupCodes(user);
    return codes.includes('GIAM_DOC_CHUONG_TRINH') && !codes.includes('QUAN_TRI_VIEN');
}

export const useDirectorWorkspaceStore = create((set, get) => ({
    mode: readStoredWorkspaceMode(),
    setMode: (nextMode) => {
        if (!isValidMode(nextMode)) return;
        writeStoredWorkspaceMode(nextMode);
        set({ mode: nextMode });
    },
    toggleMode: () => {
        const nextMode =
            get().mode === DIRECTOR_WORKSPACE_MODES.DIRECTOR
                ? DIRECTOR_WORKSPACE_MODES.MENTOR
                : DIRECTOR_WORKSPACE_MODES.DIRECTOR;
        writeStoredWorkspaceMode(nextMode);
        set({ mode: nextMode });
    },
    resetMode: () => {
        writeStoredWorkspaceMode(DIRECTOR_WORKSPACE_MODES.DIRECTOR);
        set({ mode: DIRECTOR_WORKSPACE_MODES.DIRECTOR });
    },
}));

export default useDirectorWorkspaceStore;
