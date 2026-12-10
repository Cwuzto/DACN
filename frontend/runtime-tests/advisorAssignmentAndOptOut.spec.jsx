import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, afterEach, describe, test, expect, vi } from 'vitest';
import { ConfigProvider } from 'antd';
import { createAppQueryClient } from '../src/query/queryClient.js';
import AppQueryProvider from '../src/providers/AppQueryProvider.jsx';
import useAuthStore from '../src/stores/authStore.js';
import AdvisorAssignmentTab from '../src/components/coordination/AdvisorAssignmentTab.jsx';
import SemesterOptOutTab from '../src/components/coordination/SemesterOptOutTab.jsx';
import TopicListPage from '../src/pages/student/TopicListPage.jsx';
import advisorAssignmentService from '../src/services/advisorAssignmentService.js';
import semesterOptOutService from '../src/services/semesterOptOutService.js';
import { semesterService } from '../src/services/semesterService.js';
import { topicService } from '../src/services/topicService.js';
import registrationService from '../src/services/registrationService.js';
import projectEnrollmentService from '../src/services/projectEnrollmentService.js';

let client;

const adminUser = {
    id: 1,
    fullName: 'Quản trị Viện',
    role: 'ADMIN',
    permissions: ['MENTOR_ASSIGN', 'ENROLLMENT_MANAGE', 'VIEW_PROJECT_ENROLLMENTS'],
};

const studentUser = {
    id: 11,
    fullName: 'Nguyễn Văn A',
    code: 'SV011',
    role: 'STUDENT',
    permissions: ['VIEW_MY_REGISTRATION', 'REGISTER_TOPIC'],
};

function renderWithProviders(ui, initialEntries = ['/']) {
    return render(
        <ConfigProvider>
            <AppQueryProvider client={client}>
                <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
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
    client = createAppQueryClient();
    client.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } });
});

afterEach(() => {
    cleanup();
    client.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('Registration Phase: Advisor Assignment, Opt-Out & 5-Day Grace Window UI', () => {
    test('AdvisorAssignmentTab suggests balanced assignments and submits confirmed batch', async () => {
        useAuthStore.setState({ user: adminUser, isAuthenticated: true });

        vi.spyOn(advisorAssignmentService, 'getSemesterDashboard').mockResolvedValue({
            success: true,
            data: {
                semester: {
                    id: 5,
                    name: 'HK1 2026-2027',
                    registrationDeadline: '2026-12-01T10:00:00.000Z',
                },
                defaultAssignedDeadline: '2026-12-06T16:59:59.999Z',
                unassignedStudents: [
                    {
                        studentId: 11,
                        projectCatalogId: 10,
                        student: { id: 11, code: 'SV011', fullName: 'Nguyễn Văn A', studentProfile: { className: 'D22CNTT01', major: 'CNTT' } },
                        advisorAssignment: null,
                        optOutStatus: null,
                    },
                ],
                lecturers: [
                    {
                        lecturerId: 50,
                        currentCount: 2,
                        maxCapacity: 10,
                        remainingSlots: 8,
                        lecturer: { id: 50, fullName: 'TS. Lê Văn C', academicTitle: 'TIEN_SI' },
                    },
                ],
                summary: {
                    totalActiveEnrolled: 10,
                    totalUnregisteredStudents: 1,
                    totalAssignedWaitingTopic: 0,
                    totalTopicRegisteredFromAssignment: 0,
                    totalAvailableSlots: 8,
                },
            },
        });

        vi.spyOn(advisorAssignmentService, 'suggestBalanced').mockResolvedValue({
            success: true,
            data: {
                suggestions: [{ studentId: 11, mentorId: 50 }],
                skippedStudents: [],
                unassignableStudents: [],
            },
        });

        const assignSpy = vi.spyOn(advisorAssignmentService, 'assignBatch').mockResolvedValue({
            success: true,
            message: 'Đã phân công GVHD cho 1 sinh viên.',
        });

        renderWithProviders(<AdvisorAssignmentTab semesterId={5} user={adminUser} />);

        await waitFor(() => {
            expect(screen.getByText('Nguyễn Văn A')).toBeTruthy();
        });

        fireEvent.click(screen.getByRole('button', { name: /Gợi ý phân công cân bằng/i }));

        await waitFor(() => {
            expect(screen.getByText(/Xem trước gợi ý phân công: 1 sinh viên/i)).toBeTruthy();
        });

        fireEvent.click(screen.getByRole('button', { name: /Xác nhận phân công \(1\)/i }));

        await waitFor(() => {
            expect(assignSpy).toHaveBeenCalledWith(
                5,
                expect.objectContaining({
                    assignments: [{ studentId: 11, mentorId: 50, projectCatalogId: 10 }],
                }),
            );
        });
    });

    test('SemesterOptOutTab renders requests and exports updated roster', async () => {
        useAuthStore.setState({ user: adminUser, isAuthenticated: true });

        vi.spyOn(semesterOptOutService, 'listBySemester').mockResolvedValue({
            success: true,
            data: {
                semester: { id: 5, name: 'HK1 2026-2027' },
                items: [
                    {
                        id: 301,
                        studentId: 11,
                        reason: 'Hoãn sang học kỳ sau vì chưa đủ tín chỉ.',
                        status: 'PENDING',
                        createdAt: '2026-12-02T09:00:00.000Z',
                        student: { code: 'SV011', fullName: 'Nguyễn Văn A', email: 'sv011@tdmu.edu.vn', studentProfile: { className: 'D22CNTT01' } },
                    },
                ],
                summary: {
                    pendingCount: 1,
                    approvedCount: 0,
                    rejectedCount: 0,
                    totalActiveEnrolled: 20,
                },
            },
        });

        const exportSpy = vi.spyOn(semesterOptOutService, 'exportExcel').mockResolvedValue({ success: true });

        renderWithProviders(<SemesterOptOutTab semesterId={5} user={adminUser} />);

        await waitFor(() => {
            expect(screen.getByText('Hoãn sang học kỳ sau vì chưa đủ tín chỉ.')).toBeTruthy();
        });

        fireEvent.click(screen.getByRole('button', { name: /Xuất DS SV cập nhật/i }));

        await waitFor(() => {
            expect(exportSpy).toHaveBeenCalledWith(5, 'active_roster');
        });
    });

    test('TopicListPage opens 5-day grace window for assigned student and filters to assigned mentor topics', async () => {
        useAuthStore.setState({ user: studentUser, isAuthenticated: true });
        const futureGrace = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
        const pastDeadline = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

        vi.spyOn(semesterService, 'getAll').mockResolvedValue({
            success: true,
            data: [
                {
                    id: 5,
                    name: 'Đợt 1 HK1 2026-2027',
                    status: 'ONGOING',
                    registrationOpen: false,
                    registrationDeadline: pastDeadline,
                },
            ],
        });
        vi.spyOn(projectEnrollmentService, 'getCatalogs').mockResolvedValue({
            success: true,
            data: [{ id: 10, code: 'DATN', name: 'Đồ án tốt nghiệp', isActive: true }],
        });
        vi.spyOn(registrationService, 'getMyProjectEnrollments').mockResolvedValue({
            success: true,
            data: [{ id: 777, status: 'ACTIVE', projectCatalog: { id: 10, code: 'DATN', name: 'Đồ án tốt nghiệp', isActive: true } }],
            meta: { accountRestricted: false },
        });
        vi.spyOn(registrationService, 'getMyRegistration').mockResolvedValue({ success: true, data: null });
        vi.spyOn(topicService, 'getAll').mockResolvedValue({
            success: true,
            data: [
                { id: 201, title: 'Đề tài GV được phân công', status: 'APPROVED', mentorId: 50, mentor: { id: 50, fullName: 'TS. Lê Văn C' }, _count: { registrations: 0 } },
                { id: 202, title: 'Đề tài GV khác', status: 'APPROVED', mentorId: 51, mentor: { id: 51, fullName: 'ThS. Phạm Văn D' }, _count: { registrations: 0 } },
            ],
        });
        vi.spyOn(topicService, 'getMentors').mockResolvedValue({
            success: true,
            data: [{ id: 50, fullName: 'TS. Lê Văn C', currentStudents: 3, maxStudents: 10, remainingSlots: 7, isFull: false }],
        });
        vi.spyOn(advisorAssignmentService, 'getMyAssignment').mockResolvedValue({
            success: true,
            data: {
                assignment: {
                    id: 901,
                    mentorId: 50,
                    status: 'ASSIGNED',
                    registrationDeadline: futureGrace,
                    mentor: { id: 50, fullName: 'TS. Lê Văn C', code: 'GV050', email: 'gv050@tdmu.edu.vn' },
                },
                access: {
                    allowed: true,
                    mode: 'ASSIGNED_GRACE',
                    assignedMentorId: 50,
                    deadline: futureGrace,
                },
            },
        });
        vi.spyOn(semesterOptOutService, 'getMyRequests').mockResolvedValue({ success: true, data: [] });

        renderWithProviders(<TopicListPage />);

        await waitFor(() => {
            expect(screen.getByText(/Viện đã phân công GVHD cho bạn/i)).toBeTruthy();
        });

        expect(screen.getByText('Đề tài GV được phân công')).toBeTruthy();
        expect(screen.queryByText('Đề tài GV khác')).toBeNull();
        expect(screen.getByRole('button', { name: /Đề xuất đề tài đã thống nhất/i })).toBeTruthy();
        expect(screen.getByRole('button', { name: /Báo không tham gia đợt này/i })).toBeTruthy();
    });
});
