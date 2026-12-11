import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { beforeEach, afterEach, describe, test, expect, vi } from 'vitest';
import { ConfigProvider, Modal } from 'antd';
import AppQueryProvider from '../src/providers/AppQueryProvider.jsx';
import { createAppQueryClient } from '../src/query/queryClient.js';
import useAuthStore from '../src/stores/authStore.js';
import GradingPage from '../src/pages/lecturer/GradingPage.jsx';
import LecturerGradingSheetPage from '../src/pages/lecturer/LecturerGradingSheetPage.jsx';
import evaluationService from '../src/services/evaluationService.js';

let client;

const lecturerUser = {
    id: 2,
    fullName: 'ThS. Nguyễn Văn An',
    email: 'gv002@tdmu.edu.vn',
    role: 'LECTURER',
    permissions: ['VIEW_DEFENSE_GRADING', 'DEFENSE_SCORE_SUBMIT'],
};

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
    useAuthStore.setState({ user: lecturerUser, isAuthenticated: true });
});

afterEach(() => {
    cleanup();
    client.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('Defense Day UX: GradingPage & LecturerGradingSheetPage', () => {
    test('GradingPage groups students by MORNING and AFTERNOON shifts and filters by shift', async () => {
        const futureDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();

        vi.spyOn(evaluationService, 'getMyCouncilDefenses').mockResolvedValue({
            success: true,
            data: [
                {
                    id: 10,
                    name: 'Hội đồng Bảo vệ CNTT-01',
                    councilType: 'DEFENSE_COUNCIL',
                    defenseDate: futureDate,
                    location: 'Phòng E2.201',
                    myRole: 'CHAIRMAN',
                    semester: { id: 3, name: 'HK1-2026-2027', status: 'ONGOING' },
                    members: [
                        { lecturerId: 2, roleInCouncil: 'CHAIRMAN', lecturer: { fullName: 'ThS. Nguyễn Văn An' } },
                        { lecturerId: 3, roleInCouncil: 'SECRETARY', lecturer: { fullName: 'TS. Trần Bình' } },
                        { lecturerId: 4, roleInCouncil: 'REVIEWER', lecturer: { fullName: 'ThS. Lê Cường' } },
                    ],
                    registrations: [
                        {
                            id: 102,
                            status: 'DEFENSE_SCHEDULED',
                            defenseShift: 'AFTERNOON',
                            orderInShift: 1,
                            advisorScore: 8.2,
                            student: { fullName: 'Phạm Thị Dung', code: '222480201', studentProfile: { className: 'D22CNTT02' } },
                            topic: { title: 'Ứng dụng theo dõi sức khỏe', mentor: { fullName: 'TS. Võ Minh' } },
                            memberScores: [],
                        },
                        {
                            id: 101,
                            status: 'DEFENSE_SCHEDULED',
                            defenseShift: 'MORNING',
                            orderInShift: 1,
                            advisorScore: 8.8,
                            student: { fullName: 'Nguyễn Văn Bảo', code: '222480101', studentProfile: { className: 'D22CNTT01' } },
                            topic: { title: 'Hệ thống phân tích học tập AI', mentor: { fullName: 'TS. Lê Bảo' } },
                            memberScores: [
                                { evaluatorId: 2, scoreLocked: true, finalScore: 8.5 },
                            ],
                        },
                    ],
                },
            ],
        });

        render(
            <ConfigProvider>
                <AppQueryProvider client={client}>
                    <MemoryRouter>
                        <GradingPage />
                    </MemoryRouter>
                </AppQueryProvider>
            </ConfigProvider>
        );

        await waitFor(() => {
            expect(screen.getByText('Hội đồng Bảo vệ CNTT-01')).toBeInTheDocument();
        });

        // Both shift group headers appear
        expect(screen.getByText('Ca Sáng')).toBeInTheDocument();
        expect(screen.getByText('Ca Chiều')).toBeInTheDocument();
        expect(screen.getByText('Nguyễn Văn Bảo')).toBeInTheDocument();
        expect(screen.getByText('Phạm Thị Dung')).toBeInTheDocument();
        expect(screen.getByText('Điểm GVHD (20%): 8.80')).toBeInTheDocument();
        expect(screen.getByText('Điểm GVHD (20%): 8.20')).toBeInTheDocument();

        // Filter to Ca Sáng only
        fireEvent.click(screen.getByText('Ca Sáng (1)'));
        await waitFor(() => {
            expect(screen.getByText('Nguyễn Văn Bảo')).toBeInTheDocument();
            expect(screen.queryByText('Phạm Thị Dung')).not.toBeInTheDocument();
        });
    });

    test('LecturerGradingSheetPage shows shift navigator, BM04 priority card, BM03 summary, and adjusted title banner', async () => {
        vi.spyOn(evaluationService, 'getScoreSheet').mockResolvedValue({
            success: true,
            data: {
                registration: {
                    id: 101,
                    status: 'DEFENSE_READY',
                    defenseSessionShift: 'MORNING',
                    defenseOrderInShift: 1,
                    adjustedTitle: 'Hệ thống phân tích dữ liệu học tập bằng AI (Bản mới)',
                    originalTitle: 'Hệ thống phân tích học tập',
                    student: {
                        id: 50,
                        fullName: 'Nguyễn Văn Bảo',
                        code: '222480101',
                        studentProfile: { className: 'D22CNTT01', major: 'CNTT' },
                    },
                    topic: {
                        id: 20,
                        title: 'Hệ thống phân tích học tập',
                        mentor: { fullName: 'TS. Lê Bảo' },
                    },
                    council: { id: 10, name: 'Hội đồng Bảo vệ CNTT-01', location: 'Phòng E2.201' },
                },
                effectiveTitle: 'Hệ thống phân tích dữ liệu học tập bằng AI (Bản mới)',
                councilQueue: [
                    { id: 101, studentName: 'Nguyễn Văn Bảo', studentCode: '222480101', defenseShift: 'MORNING', orderInShift: 1, myScoreLocked: false },
                    { id: 102, studentName: 'Phạm Thị Dung', studentCode: '222480201', defenseShift: 'AFTERNOON', orderInShift: 1, myScoreLocked: false },
                ],
                dossier: {
                    reportPdf: { fileUrl: 'https://example.com/report.pdf', fileName: 'BaoCao.pdf' },
                    slide: { fileUrl: 'https://example.com/slide.pptx', fileName: 'Slide.pptx' },
                    demoVideo: null,
                    reportWord: null,
                    bm04: {
                        id: 9,
                        advisorScore: 8.75,
                        programOutcome: 'MEETS_PROGRAM_OUTCOMES',
                        defenseRecommendation: 'APPROVE_FOR_DEFENSE',
                        thesisFormatScore: 'Trình bày đúng quy định, bảng biểu rõ ràng.',
                        researchContentScore: 'Hoàn thành tốt mô hình thử nghiệm.',
                        applicabilityScore: 'Triển khai được trong thực tế.',
                        attitudeScore: 'Chủ động, đúng hạn.',
                    },
                    bm03Summary: {
                        meetingCount: 5,
                        midterm: { conclusion: 'CONTINUE', comments: 'Tiến độ ổn định.' },
                        final: { conclusion: 'CONTINUE_TO_BM04', comments: 'Hoàn thành đầy đủ các module.' },
                    },
                },
                rubric: {
                    version: 'v1',
                    totalMaxScore: 10,
                    categories: [
                        {
                            code: 'CAT1',
                            name: 'Nội dung',
                            maxScore: 10,
                            criteria: [{ code: 'C1', name: 'Nội dung chính', maxScore: 10 }],
                        },
                    ],
                },
                scores: [],
                currentEvaluator: { id: 2, fullName: 'ThS. Nguyễn Văn An', roleInCouncil: 'CHAIRMAN' },
                activeScorerCount: 3,
                lockedScorerCount: 0,
                scoreLocked: false,
            },
        });

        render(
            <ConfigProvider>
                <AppQueryProvider client={client}>
                    <MemoryRouter initialEntries={['/lecturer/grading/sheet/101']}>
                        <Routes>
                            <Route path="/lecturer/grading/sheet/:registrationId" element={<LecturerGradingSheetPage />} />
                        </Routes>
                    </MemoryRouter>
                </AppQueryProvider>
            </ConfigProvider>
        );

        await waitFor(() => {
            expect(screen.getByRole('heading', { name: 'Nguyễn Văn Bảo' })).toBeInTheDocument();
        });

        // Shift badge & queue navigator
        expect(screen.getByText(/Ca Sáng \(07:00–11:00\) · #1/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Trước/ })).toBeDisabled();
        expect(screen.getByRole('button', { name: /Tiếp/ })).not.toBeDisabled();

        // Adjusted title comparison
        expect(screen.getByText(/Đề tài đã được điều chỉnh tên/)).toBeInTheDocument();
        expect(screen.getByText('Hệ thống phân tích học tập')).toBeInTheDocument();

        // Prioritized advisor review card & guidance progress summary
        expect(screen.getByText('Phiếu nhận xét của Giảng viên hướng dẫn')).toBeInTheDocument();
        expect(screen.getByText('Điểm GVHD (20%): 8.75 / 10')).toBeInTheDocument();
        expect(screen.getByText('Trình bày đúng quy định, bảng biểu rõ ràng.')).toBeInTheDocument();
        expect(screen.getByText('Tóm tắt quá trình hướng dẫn')).toBeInTheDocument();
        expect(screen.getByText('5 buổi')).toBeInTheDocument();

        // Compact digital documents without always-open inline iframe
        expect(screen.getByText('Tài liệu số bổ trợ')).toBeInTheDocument();
        expect(document.querySelector('iframe')).toBeNull();

        // Entering a score shows live 20/80 weighted final projection (0.2*8.75 + 0.8*9 = 8.95)
        fireEvent.change(screen.getByRole('spinbutton', { name: 'Điểm Nội dung chính' }), { target: { value: '9' } });
        expect(screen.getByText(/Dự kiến tổng kết \(20\/80\)/)).toBeInTheDocument();
        expect(screen.getByText('8.95 / 10')).toBeInTheDocument();
    });

    test('Mobile LecturerGradingSheetPage hides inline left column, renders sticky bottom bar, and opens 3-tab dossier drawer', async () => {
        vi.stubGlobal('matchMedia', vi.fn(() => ({
            matches: true,
            addListener() {},
            removeListener() {},
            addEventListener() {},
            removeEventListener() {},
        })));

        vi.spyOn(evaluationService, 'getScoreSheet').mockResolvedValue({
            success: true,
            data: {
                registration: {
                    id: 101,
                    status: 'DEFENSE_READY',
                    defenseSessionShift: 'MORNING',
                    defenseOrderInShift: 1,
                    student: {
                        id: 50,
                        fullName: 'Nguyễn Văn Bảo',
                        code: '222480101',
                        studentProfile: { className: 'D22CNTT01', major: 'CNTT' },
                    },
                    topic: {
                        id: 20,
                        title: 'Hệ thống phân tích học tập',
                        mentor: { fullName: 'TS. Lê Bảo' },
                    },
                    council: { id: 10, name: 'Hội đồng Bảo vệ CNTT-01', location: 'Phòng E2.201' },
                },
                effectiveTitle: 'Hệ thống phân tích học tập',
                councilQueue: [
                    { id: 101, studentName: 'Nguyễn Văn Bảo', studentCode: '222480101', defenseShift: 'MORNING', orderInShift: 1, myScoreLocked: false },
                ],
                dossier: {
                    reportPdf: { fileUrl: 'https://example.com/report.pdf', fileName: 'BaoCao.pdf' },
                    slide: { fileUrl: 'https://example.com/slide.pptx', fileName: 'Slide.pptx' },
                    demoVideo: null,
                    reportWord: null,
                    bm04: {
                        id: 9,
                        advisorScore: 8.5,
                        defenseRecommendation: 'APPROVE_FOR_DEFENSE',
                        thesisFormatScore: 'Trình bày chuẩn mực.',
                    },
                    bm03Summary: {
                        meetingCount: 4,
                        midterm: { conclusion: 'CONTINUE', comments: 'Đạt tiến độ.' },
                        final: { conclusion: 'CONTINUE_TO_BM04', comments: 'Đủ điều kiện.' },
                    },
                },
                rubric: {
                    version: 'v1',
                    totalMaxScore: 10,
                    categories: [
                        {
                            code: 'CAT1',
                            name: 'Nội dung',
                            maxScore: 10,
                            criteria: [{ code: 'C1', name: 'Nội dung chính', maxScore: 10 }],
                        },
                    ],
                },
                scores: [],
                currentEvaluator: { id: 2, fullName: 'ThS. Nguyễn Văn An', roleInCouncil: 'CHAIRMAN' },
                activeScorerCount: 3,
                lockedScorerCount: 0,
                scoreLocked: false,
            },
        });

        render(
            <ConfigProvider theme={{ token: { motion: false } }}>
                <AppQueryProvider client={client}>
                    <MemoryRouter initialEntries={['/lecturer/grading/sheet/101']}>
                        <Routes>
                            <Route path="/lecturer/grading/sheet/:registrationId" element={<LecturerGradingSheetPage />} />
                        </Routes>
                    </MemoryRouter>
                </AppQueryProvider>
            </ConfigProvider>
        );

        await waitFor(() => {
            expect(screen.getByRole('heading', { name: 'Nguyễn Văn Bảo' })).toBeInTheDocument();
        });

        // Left column is NOT rendered inline on mobile
        expect(screen.queryByText('Tóm tắt quá trình hướng dẫn')).not.toBeInTheDocument();

        // Sticky bottom bar shows live score & empty criterion jump button
        const bottomBar = screen.getByTestId('mobile-grading-bottom-bar');
        expect(bottomBar).toHaveTextContent('0.00đ');
        expect(bottomBar).toHaveTextContent('Còn 1 mục trống');

        // Open Dossier drawer -> shows 3 tabs with advisor review active by default
        fireEvent.click(screen.getByRole('button', { name: /Hồ sơ/i }));
        await waitFor(() => {
            expect(screen.getByText('Trình bày chuẩn mực.')).toBeInTheDocument();
            expect(screen.getByRole('tab', { name: /Tài liệu số/i })).toBeInTheDocument();
            expect(screen.getByRole('tab', { name: /Quá trình hướng dẫn/i })).toBeInTheDocument();
        });
    });

    test('LecturerGradingSheetPage prompts confirmation before navigating away with unsaved scores', async () => {
        vi.spyOn(evaluationService, 'getScoreSheet').mockResolvedValue({
            success: true,
            data: {
                registration: {
                    id: 101,
                    status: 'DEFENSE_READY',
                    defenseSessionShift: 'MORNING',
                    defenseOrderInShift: 1,
                    student: { id: 50, fullName: 'Nguyễn Văn Bảo', code: '222480101' },
                    topic: { id: 20, title: 'Hệ thống phân tích học tập', mentor: { fullName: 'TS. Lê Bảo' } },
                    council: { id: 10, name: 'Hội đồng Bảo vệ CNTT-01', location: 'Phòng E2.201' },
                },
                effectiveTitle: 'Hệ thống phân tích học tập',
                councilQueue: [
                    { id: 101, studentName: 'Nguyễn Văn Bảo', studentCode: '222480101', defenseShift: 'MORNING', orderInShift: 1 },
                    { id: 102, studentName: 'Phạm Thị Dung', studentCode: '222480201', defenseShift: 'MORNING', orderInShift: 2 },
                ],
                rubric: {
                    version: 'v1',
                    totalMaxScore: 10,
                    categories: [
                        {
                            code: 'CAT1',
                            name: 'Nội dung',
                            maxScore: 10,
                            criteria: [{ code: 'C1', name: 'Nội dung chính', maxScore: 10 }],
                        },
                    ],
                },
                scores: [],
                currentEvaluator: { id: 2, fullName: 'ThS. Nguyễn Văn An', roleInCouncil: 'CHAIRMAN' },
                scoreLocked: false,
            },
        });

        const saveSpy = vi.spyOn(evaluationService, 'saveScoreSheet').mockResolvedValue({ success: true, data: {} });
        const confirmSpy = vi.spyOn(Modal, 'confirm').mockImplementation(() => ({ destroy() {}, update() {} }));

        render(
            <ConfigProvider theme={{ token: { motion: false } }}>
                <AppQueryProvider client={client}>
                    <MemoryRouter initialEntries={['/lecturer/grading/sheet/101']}>
                        <Routes>
                            <Route path="/lecturer/grading/sheet/:registrationId" element={<LecturerGradingSheetPage />} />
                        </Routes>
                    </MemoryRouter>
                </AppQueryProvider>
            </ConfigProvider>
        );

        const input = await screen.findByRole('spinbutton', { name: 'Điểm Nội dung chính' });
        fireEvent.change(input, { target: { value: '8.5' } });

        fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));
        expect(confirmSpy).toHaveBeenCalledTimes(1);
        expect(confirmSpy.mock.calls[0][0]).toMatchObject({ title: 'Chưa lưu điểm nháp' });

        // Save draft -> hasUnsavedChanges resets to false -> navigating next does NOT warn again
        fireEvent.click(screen.getByRole('button', { name: /Lưu nháp/i }));
        await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1));

        fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));
        expect(confirmSpy).toHaveBeenCalledTimes(1);
    });
});

