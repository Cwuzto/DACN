import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DIRECTOR_WORKSPACE_MODES,
    DIRECTOR_WORKSPACE_STORAGE_KEY,
    isProgramDirectorDualModeUser,
    useDirectorWorkspaceStore,
} from '../src/stores/useDirectorWorkspaceStore.js';

test('isProgramDirectorDualModeUser returns true only for LECTURER in GIAM_DOC_CHUONG_TRINH (excluding QUAN_TRI_VIEN)', () => {
    // Valid Program Director shapes
    assert.equal(
        isProgramDirectorDualModeUser({
            role: 'LECTURER',
            permissionGroups: [{ code: 'GIAM_DOC_CHUONG_TRINH' }],
        }),
        true
    );
    assert.equal(
        isProgramDirectorDualModeUser({
            role: 'LECTURER',
            permissionGroups: ['GIAM_DOC_CHUONG_TRINH'],
        }),
        true
    );
    assert.equal(
        isProgramDirectorDualModeUser({
            role: 'LECTURER',
            groupCodes: ['GIAM_DOC_CHUONG_TRINH', 'GIANG_VIEN_HUONG_DAN'],
        }),
        true
    );

    // Non-Program-Director roles must return false
    assert.equal(
        isProgramDirectorDualModeUser({
            role: 'LECTURER',
            permissionGroups: [{ code: 'THU_KY' }],
        }),
        false
    );
    assert.equal(
        isProgramDirectorDualModeUser({
            role: 'LECTURER',
            permissionGroups: [{ code: 'GIANG_VIEN_HUONG_DAN' }],
        }),
        false
    );
    assert.equal(
        isProgramDirectorDualModeUser({
            role: 'LECTURER',
            permissionGroups: [],
        }),
        false
    );
    assert.equal(
        isProgramDirectorDualModeUser({
            role: 'ADMIN',
            permissionGroups: [{ code: 'QUAN_TRI_VIEN' }],
        }),
        false
    );
    assert.equal(
        isProgramDirectorDualModeUser({
            role: 'LECTURER',
            permissionGroups: [{ code: 'GIAM_DOC_CHUONG_TRINH' }, { code: 'QUAN_TRI_VIEN' }],
        }),
        false
    );
    assert.equal(
        isProgramDirectorDualModeUser({
            role: 'STUDENT',
            permissionGroups: [{ code: 'GIAM_DOC_CHUONG_TRINH' }],
        }),
        false
    );
    assert.equal(isProgramDirectorDualModeUser(null), false);
    assert.equal(isProgramDirectorDualModeUser(undefined), false);
});

test('useDirectorWorkspaceStore switches cleanly between DIRECTOR and MENTOR modes', () => {
    const storageMap = new Map();
    const prevLocalStorage = globalThis.localStorage;
    globalThis.localStorage = {
        getItem: (key) => (storageMap.has(key) ? storageMap.get(key) : null),
        setItem: (key, value) => {
            storageMap.set(key, String(value));
        },
        removeItem: (key) => {
            storageMap.delete(key);
        },
        clear: () => {
            storageMap.clear();
        },
    };

    try {
        useDirectorWorkspaceStore.getState().resetMode();
        assert.equal(useDirectorWorkspaceStore.getState().mode, DIRECTOR_WORKSPACE_MODES.DIRECTOR);
        assert.equal(storageMap.get(DIRECTOR_WORKSPACE_STORAGE_KEY), DIRECTOR_WORKSPACE_MODES.DIRECTOR);

        // Toggle DIRECTOR -> MENTOR
        useDirectorWorkspaceStore.getState().toggleMode();
        assert.equal(useDirectorWorkspaceStore.getState().mode, DIRECTOR_WORKSPACE_MODES.MENTOR);
        assert.equal(storageMap.get(DIRECTOR_WORKSPACE_STORAGE_KEY), DIRECTOR_WORKSPACE_MODES.MENTOR);

        // Toggle MENTOR -> DIRECTOR
        useDirectorWorkspaceStore.getState().toggleMode();
        assert.equal(useDirectorWorkspaceStore.getState().mode, DIRECTOR_WORKSPACE_MODES.DIRECTOR);
        assert.equal(storageMap.get(DIRECTOR_WORKSPACE_STORAGE_KEY), DIRECTOR_WORKSPACE_MODES.DIRECTOR);

        // setMode valid & invalid
        useDirectorWorkspaceStore.getState().setMode(DIRECTOR_WORKSPACE_MODES.MENTOR);
        assert.equal(useDirectorWorkspaceStore.getState().mode, DIRECTOR_WORKSPACE_MODES.MENTOR);

        useDirectorWorkspaceStore.getState().setMode('INVALID_MODE');
        assert.equal(useDirectorWorkspaceStore.getState().mode, DIRECTOR_WORKSPACE_MODES.MENTOR);

        // resetMode returns to DIRECTOR
        useDirectorWorkspaceStore.getState().resetMode();
        assert.equal(useDirectorWorkspaceStore.getState().mode, DIRECTOR_WORKSPACE_MODES.DIRECTOR);
    } finally {
        if (prevLocalStorage === undefined) {
            delete globalThis.localStorage;
        } else {
            globalThis.localStorage = prevLocalStorage;
        }
    }
});
