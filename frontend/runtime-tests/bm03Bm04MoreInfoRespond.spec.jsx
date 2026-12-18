import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigProvider } from 'antd';
import AppQueryProvider from '../src/providers/AppQueryProvider.jsx';
import { createAppQueryClient } from '../src/query/queryClient.js';
import useAuthStore from '../src/stores/authStore.js';
import LecturerStudentGuidancePage from '../src/pages/lecturer/LecturerStudentGuidancePage.jsx';
import registrationService from '../src/services/registrationService.js';
import meetingLogService from '../src/services/meetingLogService.js';
import evaluationService from '../src/services/evaluationService.js';
import bm03Service from '../src/services/bm03Service.js';
import bm04Service from '../src/services/bm04Service.js';

let client;

const mentorUser = {
    id: 101,
    fullName: 'TS. Giảng Viên A',
    email: 'gv101@tdmu.edu.vn',
    role: 'LECTURER',
    permissions: ['BM03_STAGE_EVALUATE', 'BM04_CREATE_AND_SIGN'],
};

function makeRegistration(overrides = {}) {
    return {
        id: 500,
        semesterId: 1,
        status: 'STOP_REVIEW_PENDING',
        studentId: 300,
        student: {
            id: 300,
            fullName: 'Nguyễn Văn Sinh',
            code: '2224802010001',
            email: 'sv@tdmu.edu.vn',
            studentProfile: { className: 'D22CNTT01', major: 'CNTT' },
        },
        topic: {
            id: 400,
            title: 'Hệ thống quản lý đồ án tốt nghiệp',
            mentorId: 101,
            mentor: { id: 101, fullName: 'TS. Giảng Viên A' },
            semester: { id: 1, name: 'HK1 2026-2027' },
        },
        guidanceWorkspace: {
            forms: [
                { code: 'BM03', title: 'Phiếu theo dõi tiến độ', status: 'IN_PROGRESS', actions: [] },
                { code: 'BM04', title: 'Phiếu nhận xét', status: 'PENDING_REVIEW', actions: [] },
            ],
            nextAction: null,
        },
        ...overrides,
    };
}

function mountPage(registrationId = 500) {
    return render(
        <ConfigProvider theme={{ token: { motion: false } }}>
            <AppQueryProvider client={client}>
                <MemoryRouter initialEntries={[`/lecturer/students/${registrationId}`]}>
                    <Routes>
                        <Route path="/lecturer/students/:registrationId" element={<LecturerStudentGuidancePage />} />
                    </Routes>
                </MemoryRouter>
            </AppQueryProvider>
        </ConfigProvider>,
    );
}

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
    client.setDefaultOptions({ queries: { retry: false, staleTime: 0 }, mutations: { retry: false } });
    useAuthStore.setState({
        user: mentorUser,
        isAuthenticated: true,
    });

    vi.spyOn(meetingLogService, 'getBM03Record').mockResolvedValue({ success: true, data: null });
    vi.spyOn(evaluationService, 'getBM04Record').mockResolvedValue({ success: true, data: null });
});

afterEach(() => {
    cleanup();
    client.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('LecturerStudentGuidancePage MORE_INFO_REQUIRED response flow', () => {
    it('renders BM03 warning alert with institute note, validates >= 10 chars, and calls bm03Service.respondStopReviewMoreInfo', async () => {
        const user = userEvent.setup();
        vi.spyOn(registrationService, 'getRegistrationById').mockResolvedValue({
            success: true,
            data: makeRegistration({
                status: 'STOP_REVIEW_PENDING',
                bm03Record: {
                    id: 801,
                    stopReviews: [
                        {
                            id: 71,
                            status: 'MORE_INFO_REQUIRED',
                            stage: 'MIDTERM',
                            moreInfoRequestNote: 'Viện yêu cầu bổ sung thêm biên bản họp hướng dẫn.',
                        },
                    ],
                },
            }),
        });
        vi.spyOn(meetingLogService, 'getBM03Record').mockResolvedValue({
            success: true,
            data: {
                id: 801,
                stopReviews: [
                    {
                        id: 71,
                        status: 'MORE_INFO_REQUIRED',
                        stage: 'MIDTERM',
                        moreInfoRequestNote: 'Viện yêu cầu bổ sung thêm biên bản họp hướng dẫn.',
                    },
                ],
            },
        });
        const respondSpy = vi.spyOn(bm03Service, 'respondStopReviewMoreInfo').mockResolvedValue({
            success: true,
            data: { id: 71, status: 'STOP_REVIEW_PENDING' },
        });

        mountPage();

        expect(await screen.findByText(/Viện yêu cầu bổ sung thêm biên bản họp hướng dẫn/i)).toBeInTheDocument();
        const openBtn = screen.getByRole('button', { name: /Gửi phản hồi bổ sung/i });
        await user.click(openBtn);

        const textarea = await screen.findByPlaceholderText(/Nhập nội dung giải trình/i);
        await user.type(textarea, 'quá ngắn');
        const submitBtn = screen.getByRole('button', { name: /Xác nhận gửi phản hồi/i });
        await user.click(submitBtn);

        expect(await screen.findByText(/ít nhất 10 ký tự/i)).toBeInTheDocument();
        expect(respondSpy).not.toHaveBeenCalled();

        await user.clear(textarea);
        await user.type(textarea, 'Đã bổ sung 3 biên bản họp và minh chứng liên hệ sinh viên.');
        await user.click(submitBtn);

        await waitFor(() => {
            expect(respondSpy).toHaveBeenCalledWith(
                71,
                'Đã bổ sung 3 biên bản họp và minh chứng liên hệ sinh viên.',
            );
        });
    });

    it('renders BM04 warning alert when defenseReview requires more info and calls bm04Service.respondDefenseReviewMoreInfo', async () => {
        const user = userEvent.setup();
        vi.spyOn(registrationService, 'getRegistrationById').mockResolvedValue({
            success: true,
            data: makeRegistration({
                status: 'BM04_REVIEW',
                bm04Evaluation: {
                    id: 901,
                    status: 'PENDING_INSTITUTE_REVIEW',
                    instituteDefenseReview: {
                        id: 81,
                        status: 'MORE_INFO_REQUIRED',
                        moreInfoRequestNote: 'Viện đề nghị giải trình lý do không cho bảo vệ.',
                    },
                },
            }),
        });
        vi.spyOn(evaluationService, 'getBM04Record').mockResolvedValue({
            success: true,
            data: {
                id: 901,
                status: 'PENDING_INSTITUTE_REVIEW',
                instituteDefenseReview: {
                    id: 81,
                    status: 'MORE_INFO_REQUIRED',
                    moreInfoRequestNote: 'Viện đề nghị giải trình lý do không cho bảo vệ.',
                },
            },
        });
        const respondSpy = vi.spyOn(bm04Service, 'respondDefenseReviewMoreInfo').mockResolvedValue({
            success: true,
            data: { id: 81, status: 'PENDING_INSTITUTE_REVIEW' },
        });

        mountPage();

        expect(await screen.findByText(/Viện đề nghị giải trình lý do không cho bảo vệ/i)).toBeInTheDocument();
        const openBtn = screen.getByRole('button', { name: /Gửi phản hồi bổ sung/i });
        await user.click(openBtn);

        const textarea = await screen.findByPlaceholderText(/Nhập nội dung giải trình/i);
        await user.type(textarea, 'Sinh viên chưa hoàn thành báo cáo và chưa có sản phẩm demo.');
        await user.click(screen.getByRole('button', { name: /Xác nhận gửi phản hồi/i }));

        await waitFor(() => {
            expect(respondSpy).toHaveBeenCalledWith(
                81,
                'Sinh viên chưa hoàn thành báo cáo và chưa có sản phẩm demo.',
            );
        });
    });
});
