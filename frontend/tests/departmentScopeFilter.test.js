import test from 'node:test';
import assert from 'node:assert/strict';
import {
    normalizeDepartmentName,
    doesDepartmentMatchScope,
    isDepartmentCrossScopeReadOnly,
    extractItemDepartment,
    isProgramDirectorUser,
} from '../src/hooks/useDepartmentScopeFilter.js';

test('normalizeDepartmentName canonicalizes Vietnamese diacritics, prefixes, and common abbreviations', () => {
    assert.equal(normalizeDepartmentName('CNTT'), 'cong nghe thong tin');
    assert.equal(normalizeDepartmentName('Công Nghệ Thông Tin'), 'cong nghe thong tin');
    assert.equal(normalizeDepartmentName('công nghệ thông tin'), 'cong nghe thong tin');
    assert.equal(normalizeDepartmentName('Ngành Công nghệ thông tin'), 'cong nghe thong tin');
    assert.equal(normalizeDepartmentName('Khoa CNTT'), 'cong nghe thong tin');
    assert.equal(normalizeDepartmentName('IT'), 'cong nghe thong tin');

    assert.equal(normalizeDepartmentName('HTTT'), 'he thong thong tin');
    assert.equal(normalizeDepartmentName('Hệ thống thông tin'), 'he thong thong tin');
    assert.equal(normalizeDepartmentName('Bộ môn Hệ thống thông tin'), 'he thong thong tin');

    assert.equal(normalizeDepartmentName('KTPM'), 'ky thuat phan mem');
    assert.equal(normalizeDepartmentName('Kỹ thuật phần mềm'), 'ky thuat phan mem');
    assert.equal(normalizeDepartmentName('Công nghệ phần mềm'), 'ky thuat phan mem');

    assert.equal(normalizeDepartmentName(''), '');
    assert.equal(normalizeDepartmentName(null), '');
    assert.equal(normalizeDepartmentName(undefined), '');
});

test('doesDepartmentMatchScope maps 4 student majors into 2 GDCT departments and allows all in ALL mode', () => {
    assert.equal(
        doesDepartmentMatchScope({
            itemDepartment: 'CNTT',
            myDepartment: 'Công Nghệ Thông Tin',
            scopeMode: 'MY_DEPARTMENT',
        }),
        true
    );
    assert.equal(
        doesDepartmentMatchScope({
            itemDepartment: 'Trí Tuệ Nhân Tạo',
            myDepartment: 'Công Nghệ Thông Tin',
            scopeMode: 'MY_DEPARTMENT',
        }),
        true
    );
    assert.equal(
        doesDepartmentMatchScope({
            itemDepartment: 'Kỹ thuật phần mềm',
            myDepartment: 'Hệ thống Thông tin',
            scopeMode: 'MY_DEPARTMENT',
        }),
        true
    );
    assert.equal(
        doesDepartmentMatchScope({
            itemDepartment: 'Kỹ thuật phần mềm',
            myDepartment: 'Công Nghệ Thông Tin',
            scopeMode: 'MY_DEPARTMENT',
        }),
        false
    );
    assert.equal(
        doesDepartmentMatchScope({
            itemDepartment: 'Trí Tuệ Nhân Tạo',
            myDepartment: 'Hệ thống Thông tin',
            scopeMode: 'MY_DEPARTMENT',
        }),
        false
    );
    // Safe fallback when item has no department metadata
    assert.equal(
        doesDepartmentMatchScope({
            itemDepartment: '',
            myDepartment: 'Công Nghệ Thông Tin',
            scopeMode: 'MY_DEPARTMENT',
        }),
        true
    );
    // ALL mode shows every department
    assert.equal(
        doesDepartmentMatchScope({
            itemDepartment: 'KTPM',
            myDepartment: 'Công Nghệ Thông Tin',
            scopeMode: 'ALL',
        }),
        true
    );
});

test('isDepartmentCrossScopeReadOnly flags only cross-department items for Program Directors', () => {
    assert.equal(
        isDepartmentCrossScopeReadOnly({
            itemDepartment: 'CNTT',
            myDepartment: 'Công Nghệ Thông Tin',
            isProgramDirector: true,
        }),
        false
    );
    assert.equal(
        isDepartmentCrossScopeReadOnly({
            itemDepartment: 'Trí Tuệ Nhân Tạo',
            myDepartment: 'Công Nghệ Thông Tin',
            isProgramDirector: true,
        }),
        false
    );
    assert.equal(
        isDepartmentCrossScopeReadOnly({
            itemDepartment: 'KTPM',
            myDepartment: 'Hệ thống Thông tin',
            isProgramDirector: true,
        }),
        false
    );
    assert.equal(
        isDepartmentCrossScopeReadOnly({
            itemDepartment: 'KTPM',
            myDepartment: 'Công Nghệ Thông Tin',
            isProgramDirector: true,
        }),
        true
    );
    assert.equal(
        isDepartmentCrossScopeReadOnly({
            itemDepartment: 'Trí Tuệ Nhân Tạo',
            myDepartment: 'Hệ thống Thông tin',
            isProgramDirector: true,
        }),
        true
    );
    assert.equal(
        isDepartmentCrossScopeReadOnly({
            itemDepartment: '',
            myDepartment: 'Công Nghệ Thông Tin',
            isProgramDirector: true,
        }),
        false
    );
    assert.equal(
        isDepartmentCrossScopeReadOnly({
            itemDepartment: 'KTPM',
            myDepartment: 'Công Nghệ Thông Tin',
            isProgramDirector: false,
        }),
        false
    );
});

test('extractItemDepartment and isProgramDirectorUser handle common entity shapes', () => {
    assert.equal(extractItemDepartment({ department: 'CNTT' }), 'CNTT');
    assert.equal(extractItemDepartment({ mentor: { department: 'KTPM' } }), 'KTPM');
    assert.equal(
        extractItemDepartment({ registration: { student: { studentProfile: { major: 'HTTT' } } } }),
        'HTTT'
    );
    assert.equal(extractItemDepartment({}), '');

    assert.equal(
        isProgramDirectorUser({
            department: 'Công nghệ thông tin',
            permissionGroups: [{ code: 'GIAM_DOC_CHUONG_TRINH' }],
        }),
        true
    );
    assert.equal(
        isProgramDirectorUser({
            department: '',
            permissionGroups: ['GIAM_DOC_CHUONG_TRINH'],
        }),
        false
    );
    assert.equal(
        isProgramDirectorUser({
            department: 'CNTT',
            permissionGroups: ['THU_KY'],
        }),
        false
    );
});
