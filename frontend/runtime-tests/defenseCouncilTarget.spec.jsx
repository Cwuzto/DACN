import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, afterEach, test, expect, vi, describe } from 'vitest';
import { ConfigProvider } from 'antd';
import AppQueryProvider from '../src/providers/AppQueryProvider.jsx';
import { createAppQueryClient } from '../src/query/queryClient.js';
import useAuthStore from '../src/stores/authStore.js';
import ProjectPeriodPage from '../src/pages/admin/ProjectPeriodPage.jsx';
import PeriodFormModal from '../src/components/periods/PeriodFormModal.jsx';
import { semesterService } from '../src/services/semesterService.js';
import { topicService } from '../src/services/topicService.js';
import registrationService from '../src/services/registrationService.js';

let client;
const adminUser = {
    id: 1,
    role: 'ADMIN',
    fullName: 'Admin User',
    permissions: ['SEMESTER_MANAGE', 'PROJECT_ASSIGNMENT_PUBLISH'],
};

const mockSemesters = [
    {
        id: 10,
        name: 'Đợt 1 Học kỳ 1 2026-2027',
        code: 'DATN-HK1-2026-27',
        startDate: '2026-09-01T00:00:00.000Z',
        endDate: '2027-01-15T00:00:00.000Z',
        registrationDeadline: '2026-09-20T00:00:00.000Z',
        outlineSubmissionOpenAt: '2026-09-21T00:00:00.000Z',
        outlineSubmissionDeadline: '2026-10-05T00:00:00.000Z',
        bm03MidtermEvaluationOpenAt: '2026-11-01T00:00:00.000Z',
        midtermReportDate: '2026-11-15T00:00:00.000Z',
        bm03FinalizationOpenAt: '2026-12-20T00:00:00.000Z',
        defenseDate: '2027-01-10T00:00:00.000Z',
        defenseCouncilTargetSize: 22,
        registrationOpen: true,
        status: 'ONGOING',
    },
];

// Generate 100 eligible unassigned students for semester 10
const mock100EligibleRegistrations = Array.from({ length: 100 }, (_, i) => ({
    id: 1000 + i,
    semesterId: 10,
    status: 'DEFENSE_READY',
    studentId: 2000 + i,
    student: { id: 2000 + i, fullName: `Sinh vien ${i + 1}`, code: `SV${1000 + i}` },
    topicId: 3000 + i,
    topic: { id: 3000 + i, title: `De tai ${i + 1}` },
    defenseCouncilId: null,
    councilId: null,
}));

beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class {
        observe() {}
        unobserve() {}
        disconnect() {}
    });
    vi.stubGlobal('matchMedia', vi.fn(() => ({
        matches: false,
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {},
    })));
    const native = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => native(el));

    client = createAppQueryClient();
    client.setDefaultOptions({
        queries: { retry: false, staleTime: 60000 },
        mutations: { retry: false },
    });

    useAuthStore.setState({ user: adminUser, isAuthenticated: true });

    vi.spyOn(semesterService, 'getAll').mockResolvedValue({
        success: true,
        data: mockSemesters,
    });
    vi.spyOn(semesterService, 'getReadiness').mockResolvedValue({
        success: true,
        data: { ready: true, checks: { rubric: { passed: true, activeRubric: { title: 'Rubric 2026', version: 'v1' } } } },
    });
    vi.spyOn(topicService, 'getAll').mockResolvedValue({
        success: true,
        data: [],
    });
    vi.spyOn(topicService, 'getCatalogs').mockResolvedValue({
        success: true,
        data: [],
    });
    vi.spyOn(registrationService, 'getAllRegistrations').mockResolvedValue({
        success: true,
        data: mock100EligibleRegistrations,
    });
    vi.spyOn(semesterService, 'create').mockResolvedValue({
        success: true,
        data: { id: 20, name: 'New Semester', defenseCouncilTargetSize: 22 },
    });
    vi.spyOn(semesterService, 'update').mockResolvedValue({
        success: true,
        data: { id: 10, name: 'Updated Semester', defenseCouncilTargetSize: 25 },
    });
});

afterEach(() => {
    cleanup();
    client.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function mount(children, url = '/') {
    return render(
        <ConfigProvider theme={{ token: { motion: false } }}>
            <AppQueryProvider client={client}>
                <MemoryRouter initialEntries={[url]}>
                    {children}
                </MemoryRouter>
            </AppQueryProvider>
        </ConfigProvider>
    );
}

describe('Frontend - Defense Council Target Size and Estimate', () => {
    const scope = ['admin', String(adminUser.id)];

    test('create modal opens with default target size 22', async () => {
        mount(<ProjectPeriodPage />);

        const createButton = await screen.findByRole('button', { name: /Khởi tạo Đợt Đồ án mới/i });
        fireEvent.click(createButton);

        await waitFor(() => {
            expect(screen.getByRole('dialog')).toBeInTheDocument();
        });

        const targetInput = screen.getByLabelText(/Quy mô hội đồng \(SV\)/i);
        expect(targetInput).toBeInTheDocument();
        expect(targetInput).toHaveValue('22');
        expect(targetInput).toHaveAttribute('aria-valuemin', '1');
        expect(targetInput).toHaveAttribute('aria-valuemax', '30');
    });

    test('edit modal loads existing target size from semester configuration', async () => {
        mount(
            <PeriodFormModal
                open
                mode="edit"
                initialPeriod={mockSemesters[0]}
                scope={scope}
                onClose={vi.fn()}
            />
        );

        await waitFor(() => {
            expect(screen.getByRole('dialog')).toBeInTheDocument();
        });

        const targetInput = screen.getByLabelText(/Quy mô hội đồng \(SV\)/i);
        expect(targetInput).toBeInTheDocument();
        expect(targetInput).toHaveValue('22');
        expect(targetInput).toHaveAttribute('aria-valuemin', '1');
        expect(targetInput).toHaveAttribute('aria-valuemax', '30');
    });

    test('changing target size accepts values within allowed bounds 1..30', async () => {
        mount(
            <PeriodFormModal
                open
                mode="edit"
                initialPeriod={mockSemesters[0]}
                scope={scope}
                onClose={vi.fn()}
            />
        );

        await waitFor(() => {
            expect(screen.getByRole('dialog')).toBeInTheDocument();
        });

        const targetInput = screen.getByLabelText(/Quy mô hội đồng \(SV\)/i);

        fireEvent.change(targetInput, { target: { value: '25' } });
        expect(targetInput).toHaveValue('25');

        fireEvent.change(targetInput, { target: { value: '1' } });
        expect(targetInput).toHaveValue('1');

        fireEvent.change(targetInput, { target: { value: '30' } });
        expect(targetInput).toHaveValue('30');
    });

    test('saving edit form submits defenseCouncilTargetSize', async () => {
        mount(
            <PeriodFormModal
                open
                mode="edit"
                initialPeriod={mockSemesters[0]}
                scope={scope}
                onClose={vi.fn()}
            />
        );

        await waitFor(() => {
            expect(screen.getByRole('dialog')).toBeInTheDocument();
        });

        const targetInput = screen.getByLabelText(/Quy mô hội đồng \(SV\)/i);
        await waitFor(() => {
            expect(targetInput).toHaveValue('22');
        });
        fireEvent.change(targetInput, { target: { value: '25' } });
        fireEvent.blur(targetInput);
        await waitFor(() => {
            expect(targetInput).toHaveValue('25');
        });

        const submitButton = screen.getByRole('button', { name: /Cập nhật/i });
        await waitFor(() => {
            expect(submitButton).toBeEnabled();
        });
        fireEvent.click(submitButton);

        await waitFor(() => {
            expect(semesterService.update).toHaveBeenCalledWith(
                10,
                expect.objectContaining({
                    defenseCouncilTargetSize: 25,
                })
            );
        });
    });
});
