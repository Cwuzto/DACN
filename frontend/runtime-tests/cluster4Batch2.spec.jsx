import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ConfigProvider, message } from 'antd';
import AppQueryProvider from '../src/providers/AppQueryProvider.jsx';
import { createAppQueryClient } from '../src/query/queryClient.js';
import useAuthStore from '../src/stores/authStore.js';
import defenseAbsenceService from '../src/services/defenseAbsenceService.js';
import gradeAppealService from '../src/services/gradeAppealService.js';
import DefenseAbsencesTab from '../src/components/oversight/DefenseAbsencesTab.jsx';
import GradeAppealsTab from '../src/components/oversight/GradeAppealsTab.jsx';
import GradeAppealSection from '../src/components/student/GradeAppealSection.jsx';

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
        user: { id: 2, role: 'LECTURER', fullName: 'Giám đốc chương trình', permissions: ['DEFENSE_ABSENCE_MANAGE', 'GRADE_APPEAL_DECIDE'] },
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

test('DefenseAbsencesTab shows approve & supplementary actions when canManageAbsence=true and hides when false', async () => {
    vi.spyOn(defenseAbsenceService, 'getAll').mockResolvedValue({
        success: true,
        data: {
            summary: { pending: 1, approvedExcused: 1, rescheduled: 0, rejected: 0 },
            items: [
                {
                    id: 1,
                    status: 'PENDING',
                    reason: 'Nhập viện cấp cứu đúng ngày bảo vệ',
                    student: { fullName: 'Lê Văn Cường', code: 'SV003' },
                    registration: { topic: { title: 'Đề tài Cloud' } },
                    originalCouncil: { name: 'HĐ 01' },
                },
                {
                    id: 2,
                    status: 'APPROVED_EXCUSED',
                    reason: 'Có quyết định cử đi thi đấu quốc gia',
                    student: { fullName: 'Phạm Thị Dung', code: 'SV004' },
                    registration: { topic: { title: 'Đề tài Security' } },
                    originalCouncil: { name: 'HĐ 02' },
                },
            ],
        },
    });

    const { rerender } = mount(<DefenseAbsencesTab canManageAbsence={false} councils={[]} />);
    await waitFor(() => expect(screen.getByText('Lê Văn Cường')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /Duyệt vắng có phép/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Xếp hội đồng bổ sung/i })).toBeNull();

    rerender(
        <ConfigProvider theme={{ token: { motion: false } }}>
            <AppQueryProvider client={client}>
                <MemoryRouter>
                    <DefenseAbsencesTab canManageAbsence={true} councils={[]} />
                </MemoryRouter>
            </AppQueryProvider>
        </ConfigProvider>,
    );
    expect(screen.getByRole('button', { name: /Duyệt vắng có phép/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Xếp hội đồng bổ sung/i })).toBeTruthy();
});

test('GradeAppealsTab enforces RBAC split between THU_KY and GIAM_DOC_CHUONG_TRINH', async () => {
    vi.spyOn(gradeAppealService, 'getAll').mockResolvedValue({
        success: true,
        data: {
            summary: { pending: 0, underReview: 1, approvedRegrade: 1, resolved: 0, rejected: 0 },
            items: [
                {
                    id: 10,
                    status: 'UNDER_REVIEW',
                    publishedScoreSnapshot: 7.5,
                    reason: 'Xin phúc khảo điểm tổng kết',
                    academicAffairsNote: 'Hồ sơ hợp lệ',
                    student: { fullName: 'Hoàng Minh Đức', code: 'SV005' },
                    registration: { topic: { title: 'Đề tài Data' }, defenseCouncil: { name: 'HĐ 03' } },
                },
                {
                    id: 11,
                    status: 'APPROVED_REGRADE',
                    publishedScoreSnapshot: 6.5,
                    reason: 'Xin phúc khảo tiêu chí 2',
                    student: { fullName: 'Vũ Thị Hoa', code: 'SV006' },
                    registration: { topic: { title: 'Đề tài Web' }, defenseCouncil: { name: 'HĐ 04' } },
                },
            ],
        },
    });

    const { rerender } = mount(<GradeAppealsTab canAcademicReview={true} canFinalDecide={false} />);
    await waitFor(() => expect(screen.getByText('Hoàng Minh Đức')).toBeTruthy());
    expect(screen.getByRole('button', { name: /Thẩm định/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Ra quyết định/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Hoàn tất phúc khảo/i })).toBeNull();

    rerender(
        <ConfigProvider theme={{ token: { motion: false } }}>
            <AppQueryProvider client={client}>
                <MemoryRouter>
                    <GradeAppealsTab canAcademicReview={true} canFinalDecide={true} />
                </MemoryRouter>
            </AppQueryProvider>
        </ConfigProvider>,
    );
    expect(screen.getByRole('button', { name: /Ra quyết định/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Hoàn tất phúc khảo/i })).toBeTruthy();
});

test('GradeAppealSection renders appeal & absence requests and hides open appeal button when one is active', async () => {
    vi.spyOn(gradeAppealService, 'getAll').mockResolvedValue({
        success: true,
        data: {
            items: [
                {
                    id: 51,
                    status: 'UNDER_REVIEW',
                    reason: 'Đề nghị rà soát lại điểm phản biện',
                },
            ],
        },
    });
    vi.spyOn(defenseAbsenceService, 'getAll').mockResolvedValue({
        success: true,
        data: { items: [] },
    });

    mount(
        <GradeAppealSection
            registration={{
                id: 301,
                status: 'DEFENSE_PASSED',
                defenseResult: { finalScore: 7.5 },
            }}
        />,
    );
    await waitFor(() => expect(screen.getByText('Đề nghị rà soát lại điểm phản biện')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /Gửi đơn phúc khảo điểm/i })).toBeNull();
});
