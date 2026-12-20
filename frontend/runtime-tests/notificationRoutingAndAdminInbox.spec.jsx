import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigProvider } from 'antd';
import AppQueryProvider from '../src/providers/AppQueryProvider.jsx';
import { createAppQueryClient } from '../src/query/queryClient.js';
import useAuthStore from '../src/stores/authStore.js';
import NotificationPopover from '../src/components/layout/NotificationPopover.jsx';
import { resolveNotificationTarget } from '../src/components/notifications/notificationVisuals.jsx';
import notificationService from '../src/services/notificationService.js';

let client;

function LocationProbe() {
    const location = useLocation();
    return <div data-testid="location-probe">{`${location.pathname}${location.search}`}</div>;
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
    client = createAppQueryClient();
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useAuthStore.setState({ user: null, token: null, isAuthenticated: false });
    client?.clear();
});

describe('resolveNotificationTarget', () => {
    it('honors /student/submissions and /student/submissions?work=... and normalizes BM02_A and defense/dossier', () => {
        expect(resolveNotificationTarget({ referenceUrl: '/student/submissions' }, 'STUDENT')).toBe('/student/submissions');
        expect(resolveNotificationTarget({ referenceUrl: '/student/submissions/' }, 'STUDENT')).toBe('/student/submissions');
        expect(resolveNotificationTarget({ referenceUrl: '/student/submissions?work=BM01' }, 'STUDENT')).toBe('/student/submissions?work=BM01');
        expect(resolveNotificationTarget({ referenceUrl: '/student/submissions?work=BM02_A' }, 'STUDENT')).toBe('/student/submissions?work=BM02A');
        expect(resolveNotificationTarget({ referenceUrl: '/student/submissions?work=BM02A' }, 'STUDENT')).toBe('/student/submissions?work=BM02A');
        expect(resolveNotificationTarget({ referenceUrl: '/student/submissions?work=BM03' }, 'STUDENT')).toBe('/student/submissions?work=BM03');
        expect(resolveNotificationTarget({ referenceUrl: '/student/submissions?work=BM03_ACK' }, 'STUDENT')).toBe('/student/submissions?work=BM03_ACK');
        expect(resolveNotificationTarget({ referenceUrl: '/student/submissions?work=BM04' }, 'STUDENT')).toBe('/student/submissions?work=BM04');
        expect(resolveNotificationTarget({ referenceUrl: '/student/submissions?work=SUBMIT_ARCHIVE' }, 'STUDENT')).toBe('/student/submissions?work=SUBMIT_ARCHIVE');
        expect(resolveNotificationTarget({ referenceUrl: '/student/defense/dossier' }, 'STUDENT')).toBe('/student/submissions?work=SUBMIT_ARCHIVE');
    });

    it('standardizes student fallback query params when referenceUrl is missing', () => {
        expect(resolveNotificationTarget({ title: 'Điều chỉnh tên đề tài' }, 'STUDENT')).toBe('/student/submissions?work=BM02A');
        expect(resolveNotificationTarget({ title: 'Phiếu nhận xét BM04' }, 'STUDENT')).toBe('/student/submissions?work=BM04');
        expect(resolveNotificationTarget({ title: 'Phiếu theo dõi tiến độ BM03' }, 'STUDENT')).toBe('/student/submissions?work=BM03');
        expect(resolveNotificationTarget({ title: 'Ký xác nhận BM03 trong 48h' }, 'STUDENT')).toBe('/student/submissions?work=BM03_ACK');
        expect(resolveNotificationTarget({ title: 'Nộp đề cương BM01' }, 'STUDENT')).toBe('/student/submissions?work=BM01');
        expect(resolveNotificationTarget({ title: 'Nộp hồ sơ lưu chiểu' }, 'STUDENT')).toBe('/student/submissions?work=SUBMIT_ARCHIVE');
    });

    it('routes GIAM_DOC_CHUONG_TRINH and THU_KY lecturers to /lecturer/institute for institute notifications without referenceUrl', () => {
        const programDirectorUser = {
            id: 10,
            role: 'LECTURER',
            permissionGroups: ['GIAM_DOC_CHUONG_TRINH'],
        };
        const secretaryUser = {
            id: 11,
            role: 'LECTURER',
            permissionGroups: [{ code: 'THU_KY' }],
        };
        const gvhdUser = {
            id: 12,
            role: 'LECTURER',
            permissionGroups: ['GVHD'],
        };

        expect(resolveNotificationTarget({ title: 'Hồ sơ lưu chiểu chờ Viện ký giấy xác nhận' }, 'LECTURER', programDirectorUser)).toBe('/lecturer/institute');
        expect(resolveNotificationTarget({ title: 'Đề nghị thẩm định dừng đề tài' }, 'LECTURER', secretaryUser)).toBe('/lecturer/institute');
        expect(resolveNotificationTarget({ title: 'Phê duyệt kết quả bảo vệ' }, 'LECTURER', programDirectorUser)).toBe('/lecturer/institute');
        expect(resolveNotificationTarget({ title: 'Phụ lục điều chỉnh tên đề tài' }, 'LECTURER', secretaryUser)).toBe('/lecturer/institute');

        expect(resolveNotificationTarget({ title: 'Thẩm định đề cương BM01' }, 'LECTURER', programDirectorUser)).toBe('/lecturer/outline-evaluations');
        expect(resolveNotificationTarget({ title: 'Hồ sơ lưu chiểu chờ xác nhận' }, 'LECTURER', gvhdUser)).not.toBe('/lecturer/institute');
    });
});

describe('NotificationPopover admin personal inbox separation', () => {
    it('routes ADMIN "Xem tất cả thông báo" to /admin/my-notifications while keeping STUDENT on /student/notifications', async () => {
        vi.spyOn(notificationService, 'getMyNotifications').mockResolvedValue({
            success: true,
            data: [],
        });

        useAuthStore.setState({
            isAuthenticated: true,
            token: 'test-token',
            user: {
                id: 1,
                role: 'ADMIN',
                fullName: 'Quản trị viên',
                permissions: ['VIEW_NOTIFICATIONS', 'NOTIFICATION_MANAGE'],
            },
        });

        const user = userEvent.setup();

        const { unmount } = render(
            <ConfigProvider>
                <AppQueryProvider client={client}>
                    <MemoryRouter initialEntries={['/admin/dashboard']}>
                        <NotificationPopover basePath="/admin" />
                        <Routes>
                            <Route path="*" element={<LocationProbe />} />
                        </Routes>
                    </MemoryRouter>
                </AppQueryProvider>
            </ConfigProvider>
        );

        await user.click(screen.getByRole('button', { name: 'Mở danh sách thông báo' }));
        const viewAllBtn = await screen.findByRole('button', { name: /Xem tất cả thông báo/i });
        await user.click(viewAllBtn);

        await waitFor(() => {
            expect(screen.getByTestId('location-probe').textContent).toBe('/admin/my-notifications');
        });

        unmount();

        useAuthStore.setState({
            isAuthenticated: true,
            token: 'test-token-2',
            user: {
                id: 2,
                role: 'STUDENT',
                fullName: 'Sinh viên A',
                permissions: ['VIEW_MY_SUBMISSIONS'],
            },
        });

        render(
            <ConfigProvider>
                <AppQueryProvider client={client}>
                    <MemoryRouter initialEntries={['/student/dashboard']}>
                        <NotificationPopover basePath="/student" />
                        <Routes>
                            <Route path="*" element={<LocationProbe />} />
                        </Routes>
                    </MemoryRouter>
                </AppQueryProvider>
            </ConfigProvider>
        );

        await user.click(screen.getByRole('button', { name: 'Mở danh sách thông báo' }));
        const studentViewAllBtn = await screen.findByRole('button', { name: /Xem tất cả thông báo/i });
        await user.click(studentViewAllBtn);

        await waitFor(() => {
            expect(screen.getByTestId('location-probe').textContent).toBe('/student/notifications');
        });
    });
});
