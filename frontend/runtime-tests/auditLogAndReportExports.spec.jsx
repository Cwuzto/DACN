import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ConfigProvider, message } from 'antd';
import AppQueryProvider from '../src/providers/AppQueryProvider.jsx';
import { createAppQueryClient } from '../src/query/queryClient.js';
import useAuthStore from '../src/stores/authStore.js';
import api from '../src/services/api.js';
import auditLogService from '../src/services/auditLogService.js';
import reportService from '../src/services/reportService.js';
import AuditLogPage from '../src/pages/admin/AuditLogPage.jsx';

let client;

function mount(children) {
    return render(
        <ConfigProvider theme={{ token: { motion: false } }}>
            <AppQueryProvider client={client}>
                <MemoryRouter>{children}</MemoryRouter>
            </AppQueryProvider>
        </ConfigProvider>,
    );
}

beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal('matchMedia', vi.fn(() => ({
        matches: false,
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {},
    })));
    const nativeStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => nativeStyle(element));

    client = createAppQueryClient();
    client.setDefaultOptions({ queries: { retry: false, staleTime: 0 }, mutations: { retry: false } });
    useAuthStore.setState({
        user: {
            id: 1,
            role: 'ADMIN',
            fullName: 'Quản trị viên Hệ thống',
            permissions: ['AUDIT_LOG_VIEW', 'REPORT_VIEW'],
        },
        token: 'mock-jwt',
        isAuthenticated: true,
    });
});

afterEach(() => {
    cleanup();
    client.clear();
    message.destroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

test('AuditLogPage renders KPI cards, filters by entityType, opens JSON detail Drawer, and triggers Excel export', async () => {
    const userEv = userEvent.setup();
    const logItems = [
        {
            id: 501,
            userId: 1,
            action: 'ARCHIVE_WINDOW_REOPENED',
            entityType: 'ProjectArchive',
            entityId: '88',
            ipAddress: '127.0.0.1',
            createdAt: '2026-12-18T10:15:00.000Z',
            details: { reason: 'Gia hạn nộp bổ sung', newClosesAt: '2026-12-25T16:59:00.000Z' },
            user: { id: 1, code: 'AD01', fullName: 'Admin Kỹ Thuật', role: 'ADMIN' },
        },
        {
            id: 502,
            userId: 2,
            action: 'SEMESTER_UPDATED',
            entityType: 'Semester',
            entityId: '1',
            ipAddress: '10.0.0.5',
            createdAt: '2026-12-18T09:00:00.000Z',
            details: { name: 'DATN-HK1-2026' },
            user: { id: 2, code: 'VT01', fullName: 'TS. Huỳnh Nguyễn Thành Luân', role: 'LECTURER' },
        },
    ];

    const getLogsSpy = vi.spyOn(auditLogService, 'getAuditLogs').mockImplementation(async (params = {}) => {
        const filtered = params.entityType
            ? logItems.filter((item) => item.entityType === params.entityType)
            : logItems;
        return {
            success: true,
            data: {
                items: filtered,
                total: filtered.length,
                page: 1,
                limit: 25,
                facets: {
                    entityTypes: ['ProjectArchive', 'Semester'],
                    actions: ['ARCHIVE_WINDOW_REOPENED', 'SEMESTER_UPDATED'],
                },
                summary: {
                    total: filtered.length,
                    distinctActors: 2,
                    entityTypeCount: 2,
                    latestCreatedAt: '2026-12-18T10:15:00.000Z',
                },
            },
        };
    });

    const exportSpy = vi.spyOn(auditLogService, 'exportAuditLogsExcel').mockResolvedValue({
        success: true,
        fileName: 'NhatKyHeThong.xlsx',
    });

    mount(<AuditLogPage />);

    // 4 KPI cards & initial table rows
    expect(await screen.findByText('Nhật ký kiểm toán hệ thống')).toBeInTheDocument();
    expect(await screen.findByText('Admin Kỹ Thuật')).toBeInTheDocument();
    expect(screen.getByText('TS. Huỳnh Nguyễn Thành Luân')).toBeInTheDocument();
    expect(screen.getByText('Tổng sự kiện khớp lọc')).toBeInTheDocument();

    // Open Detail Drawer
    const detailBtns = screen.getAllByRole('button', { name: /Xem chi tiết/i });
    await userEv.click(detailBtns[0]);
    const drawerTitle = await screen.findByText('Chi tiết bản ghi kiểm toán');
    const drawer = drawerTitle.closest('[role="dialog"]');
    expect(within(drawer).getByText('#501')).toBeInTheDocument();
    expect(within(drawer).getByText('Gia hạn nộp bổ sung')).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: /Sao chép JSON/i })).toBeInTheDocument();

    // Close drawer
    await userEv.click(within(drawer).getByRole('button', { name: /Close/i }));

    // Filter by entityType
    const entitySelect = screen.getByLabelText('Lọc loại đối tượng');
    await userEv.click(entitySelect);
    const projectArchiveOption = (await screen.findAllByText('ProjectArchive'))
        .find((el) => el.closest('.ant-select-item-option'));
    await userEv.click(projectArchiveOption);
    await waitFor(() => {
        expect(getLogsSpy).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'ProjectArchive' }));
    });

    // Export Excel
    await userEv.click(screen.getByRole('button', { name: /Xuất Excel/i }));
    await waitFor(() => {
        expect(exportSpy).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'ProjectArchive' }));
    });
});

test('auditLogService and reportService unwrap blob responses and Content-Disposition filenames', async () => {
    const excelBlob = new Blob(['xlsx'], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const getSpy = vi.spyOn(api, 'get').mockImplementation(async (url) => {
        if (url.includes('/audit-logs/export-excel')) {
            return { data: excelBlob, headers: { 'content-disposition': 'attachment; filename="NhatKy_Test.xlsx"' }, status: 200 };
        }
        if (url.includes('/reports/export-lecturer-workload-excel')) {
            return { data: excelBlob, headers: { 'content-disposition': 'attachment; filename="Tai_GV_HK1.xlsx"' }, status: 200 };
        }
        if (url.includes('/reports/export-councils-excel')) {
            return { data: excelBlob, headers: { 'content-disposition': 'attachment; filename="HoiDong_HK1.xlsx"' }, status: 200 };
        }
        if (url.includes('/reports/export-defense-scorebook-excel')) {
            return { data: excelBlob, headers: { 'content-disposition': 'attachment; filename="SoDiem_HK1.xlsx"' }, status: 200 };
        }
        return { data: excelBlob, headers: {}, status: 200 };
    });

    const auditRes = await auditLogService.exportAuditLogsExcel({ entityType: 'Semester' });
    expect(auditRes.fileName).toBe('NhatKy_Test.xlsx');

    const workloadRes = await reportService.exportLecturerWorkloadExcel({ semesterId: 1 });
    expect(workloadRes.fileName).toBe('Tai_GV_HK1.xlsx');

    const councilRes = await reportService.exportCouncilsExcel({ semesterId: 1, councilType: 'DEFENSE_COUNCIL' });
    expect(councilRes.fileName).toBe('HoiDong_HK1.xlsx');

    const scorebookRes = await reportService.exportDefenseScorebookExcel({ semesterId: 1 });
    expect(scorebookRes.fileName).toBe('SoDiem_HK1.xlsx');

    expect(getSpy).toHaveBeenCalledTimes(4);
});
