import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ConfigProvider, message } from 'antd';
import AppQueryProvider from '../src/providers/AppQueryProvider.jsx';
import { createAppQueryClient } from '../src/query/queryClient.js';
import useAuthStore from '../src/stores/authStore.js';
import administrativeDecisionService from '../src/services/administrativeDecisionService.js';
import councilMinutesService from '../src/services/councilMinutesService.js';
import AdministrativeDecisionsTab from '../src/components/oversight/AdministrativeDecisionsTab.jsx';
import CouncilMinutesModal from '../src/components/council/CouncilMinutesModal.jsx';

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
        user: { id: 2, role: 'LECTURER', fullName: 'Thư ký', permissions: ['ADMINISTRATIVE_DECISION_ISSUE'] },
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

test('AdministrativeDecisionsTab enforces GIAM_DOC_CHUONG_TRINH RBAC and opens A4 print preview', async () => {
    const userEv = userEvent.setup();
    vi.spyOn(administrativeDecisionService, 'getAll').mockResolvedValue({
        success: true,
        data: {
            summary: { total: 1, councilEstablishment: 1, graduationRecognition: 0, revoked: 0 },
            items: [
                {
                    id: 1,
                    decisionNumber: '156/QĐ-VCN',
                    decisionType: 'COUNCIL_ESTABLISHMENT',
                    title: 'Thành lập Hội đồng Bảo vệ CNTT-01',
                    signedDate: '2026-12-19T00:00:00Z',
                    signerName: 'PGS.TS Nguyễn Văn A',
                    signerTitle: 'HIỆU TRƯỞNG',
                    status: 'ISSUED',
                    semester: { name: 'HK1 2026' },
                    council: { name: 'HĐ Bảo vệ CNTT-01' },
                    bodySnapshot: {
                        kind: 'COUNCIL_ESTABLISHMENT',
                        councilName: 'HĐ Bảo vệ CNTT-01',
                        members: [{ lecturerId: 2, fullName: 'PGS.TS Nguyễn Văn A', roleInCouncil: 'CHAIRMAN' }],
                        students: [{ registrationId: 101, studentCode: 'SV001', studentName: 'Trần Văn An', topicTitle: 'Đề tài AI' }],
                    },
                },
            ],
        },
    });

    const { rerender } = mount(
        <AdministrativeDecisionsTab semesters={[]} councils={[]} canIssueDecision={false} />,
    );
    await waitFor(() => expect(screen.getByText('156/QĐ-VCN')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /Ban hành Quyết định/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Thu hồi/i })).toBeNull();

    rerender(
        <ConfigProvider theme={{ token: { motion: false } }}>
            <AppQueryProvider client={client}>
                <MemoryRouter>
                    <AdministrativeDecisionsTab semesters={[]} councils={[]} canIssueDecision={true} />
                </MemoryRouter>
            </AppQueryProvider>
        </ConfigProvider>,
    );
    expect(screen.getByRole('button', { name: /Ban hành Quyết định/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Thu hồi/i })).toBeTruthy();

    await userEv.click(screen.getByRole('button', { name: /In mẫu A4/i }));
    await waitFor(() => expect(screen.getAllByText(/HIỆU TRƯỞNG/i).length).toBeGreaterThan(0));
});

test('CouncilMinutesModal loads minutes, renders post-defense revisions, and opens A4 print sheet', async () => {
    const userEv = userEvent.setup();
    vi.spyOn(councilMinutesService, 'get').mockResolvedValue({
        success: true,
        data: {
            council: {
                id: 12,
                name: 'HĐ Bảo vệ CNTT-01',
                councilType: 'DEFENSE',
                room: 'B204',
                semester: { name: 'HK1 2026' },
                members: [{ id: 1, roleInCouncil: 'CHAIRMAN', lecturer: { fullName: 'TS. Chủ tịch' } }],
                registrations: [{ id: 101, student: { code: 'SV001', fullName: 'Trần Văn An' }, topic: { title: 'AI' } }],
            },
            minutes: {
                id: 51,
                location: 'B204',
                summaryText: 'Hội đồng làm việc nghiêm túc.',
                postDefenseRevisions: [
                    { registrationId: 101, studentName: 'Trần Văn An', studentCode: 'SV001', requirement: 'Sửa mục 3.2', confirmed: false },
                ],
            },
        },
    });

    mount(<CouncilMinutesModal open={true} onClose={() => {}} councilId={12} />);
    await waitFor(() => expect(screen.getByText('Sửa mục 3.2')).toBeTruthy());
    expect(screen.getByRole('button', { name: /Xác nhận xong/i })).toBeTruthy();

    await userEv.click(screen.getByRole('button', { name: /In Biên bản A4/i }));
    await waitFor(() => expect(screen.getByText(/BIÊN BẢN HỌP HỘI ĐỒNG BẢO VỆ ĐỒ ÁN TỐT NGHIỆP/i)).toBeTruthy());
});

