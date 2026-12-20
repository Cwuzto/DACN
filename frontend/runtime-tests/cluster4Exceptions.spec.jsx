import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ConfigProvider, message } from 'antd';
import AppQueryProvider from '../src/providers/AppQueryProvider.jsx';
import { createAppQueryClient } from '../src/query/queryClient.js';
import useAuthStore from '../src/stores/authStore.js';
import deadlineExtensionService from '../src/services/deadlineExtensionService.js';
import postDecisionWithdrawalService from '../src/services/postDecisionWithdrawalService.js';
import registrationService from '../src/services/registrationService.js';
import DeadlineExtensionsTab from '../src/components/oversight/DeadlineExtensionsTab.jsx';
import PostDecisionWithdrawalsTab from '../src/components/oversight/PostDecisionWithdrawalsTab.jsx';
import StudentExceptionRequestsPanel from '../src/components/student/StudentExceptionRequestsPanel.jsx';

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
        user: { id: 2, role: 'LECTURER', fullName: 'Giám đốc chương trình', permissions: ['DEADLINE_EXTENSION_MANAGE', 'POST_DECISION_WITHDRAWAL_APPROVE'] },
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

test('DeadlineExtensionsTab renders KPIs and hides action buttons when canManageExtensions=false', async () => {
    vi.spyOn(deadlineExtensionService, 'getAll').mockResolvedValue({
        success: true,
        data: {
            summary: { pending: 1, approved: 2, rejectedOrRevoked: 0 },
            items: [
                {
                    id: 11,
                    milestoneType: 'BM01_OUTLINE',
                    requestedDeadline: '2026-12-25T10:00:00Z',
                    reason: 'Xin gia hạn do sự cố sức khỏe',
                    status: 'PENDING',
                    registration: {
                        student: { fullName: 'Nguyễn Văn An', code: 'SV001' },
                        topic: { title: 'Đề tài IoT', mentor: { fullName: 'TS. Bình' } },
                    },
                },
            ],
        },
    });

    const { rerender } = mount(<DeadlineExtensionsTab canManageExtensions={false} registrations={[]} />);
    await waitFor(() => expect(screen.getByText('Nguyễn Văn An')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /Cấp gia hạn trực tiếp/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Duyệt$/i })).toBeNull();

    rerender(
        <ConfigProvider theme={{ token: { motion: false } }}>
            <AppQueryProvider client={client}>
                <MemoryRouter>
                    <DeadlineExtensionsTab canManageExtensions={true} registrations={[]} />
                </MemoryRouter>
            </AppQueryProvider>
        </ConfigProvider>,
    );
    expect(screen.getByRole('button', { name: /Cấp gia hạn trực tiếp/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Duyệt/i })).toBeTruthy();
});

test('PostDecisionWithdrawalsTab enforces RBAC between THU_KY and GIAM_DOC_CHUONG_TRINH', async () => {
    vi.spyOn(postDecisionWithdrawalService, 'getAll').mockResolvedValue({
        success: true,
        data: {
            summary: { pendingAdvisor: 0, pendingInstitute: 1, approved: 0, rejected: 0 },
            items: [
                {
                    id: 22,
                    requestType: 'DEFER',
                    reason: 'Bảo lưu vì lý do gia đình đặc biệt',
                    status: 'PENDING_INSTITUTE',
                    advisorComment: 'GVHD đồng ý',
                    student: { fullName: 'Trần Thị Bích', code: 'SV002' },
                    advisor: { fullName: 'TS. Cường' },
                    registration: { topic: { title: 'Hệ thống AI' } },
                },
            ],
        },
    });

    const { rerender } = mount(
        <PostDecisionWithdrawalsTab canAcademicAffairsReview={true} canFinalApprove={false} />,
    );
    await waitFor(() => expect(screen.getByText('Trần Thị Bích')).toBeTruthy());
    expect(screen.getByRole('button', { name: /Thẩm định/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Ra quyết định/i })).toBeNull();

    rerender(
        <ConfigProvider theme={{ token: { motion: false } }}>
            <AppQueryProvider client={client}>
                <MemoryRouter>
                    <PostDecisionWithdrawalsTab canAcademicAffairsReview={true} canFinalApprove={true} />
                </MemoryRouter>
            </AppQueryProvider>
        </ConfigProvider>,
    );
    expect(screen.getByRole('button', { name: /Ra quyết định/i })).toBeTruthy();
});

test('StudentExceptionRequestsPanel renders active extension, transfer alert, and hides withdrawal button before decision', async () => {
    vi.spyOn(deadlineExtensionService, 'getAll').mockResolvedValue({
        success: true,
        data: {
            items: [
                {
                    id: 31,
                    milestoneType: 'BM01_OUTLINE',
                    requestedDeadline: '2026-12-28T10:00:00Z',
                    approvedDeadline: '2026-12-28T10:00:00Z',
                    status: 'APPROVED',
                },
            ],
        },
    });
    vi.spyOn(postDecisionWithdrawalService, 'getAll').mockResolvedValue({
        success: true,
        data: { items: [] },
    });
    vi.spyOn(registrationService, 'getMentorTransferHistory').mockResolvedValue({
        success: true,
        data: [
            {
                id: 41,
                previousMentor: { fullName: 'GV Cũ' },
                newMentor: { fullName: 'GV Mới' },
                reason: 'Điều chuyển công tác',
            },
        ],
    });

    mount(<StudentExceptionRequestsPanel registration={{ id: 101, status: 'APPROVED' }} />);
    await waitFor(() => expect(screen.getByText(/Bạn đang có gia hạn hạn nộp cá nhân được phê duyệt/i)).toBeTruthy());
    expect(screen.getByText(/Đề tài đã từng điều chuyển GVHD \(1 lần\)/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Xin gia hạn hạn nộp/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Xin rút \/ bảo lưu đề tài/i })).toBeNull();
});

