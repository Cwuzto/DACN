import { render, screen, waitFor, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { beforeEach, afterEach, describe, test, expect, vi } from 'vitest';
import { ConfigProvider, Modal, message } from 'antd';
import AppQueryProvider from '../src/providers/AppQueryProvider.jsx';
import { createAppQueryClient } from '../src/query/queryClient.js';
import useAuthStore from '../src/stores/authStore.js';
import evaluationService from '../src/services/evaluationService.js';
import { semesterService } from '../src/services/semesterService.js';
import { topicService } from '../src/services/topicService.js';
import GradingDefensePage from '../src/pages/admin/GradingDefensePage.jsx';

let client;

const adminUser = {
    id: 1,
    fullName: 'Quản trị viên Đào tạo',
    email: 'admin@tdmu.edu.vn',
    role: 'ADMIN',
    permissions: [
        'VIEW_DEFENSE_LOCK_LEDGER',
        'DEFENSE_SCORE_VIEW',
        'DEFENSE_SCORE_SUBMIT',
        'RESULT_LOCK',
    ],
};

const sampleCategories = [
    {
        code: 'CAT_CONTENT',
        name: 'Nội dung nghiên cứu',
        maxScore: 3.4,
        criteria: [
            {
                code: 'C1',
                label: 'Đặt vấn đề',
                cloCode: 'CLO1',
                description: 'Xác định mục tiêu và tổng quan',
                maxScore: 1.0,
                levelGoodDesc: 'Xuất sắc',
                levelFairDesc: 'Khá rõ',
                levelAverageDesc: 'Trung bình',
                levelPoorDesc: 'Yếu',
            },
            {
                code: 'C2',
                label: 'Phương pháp',
                cloCode: 'CLO2',
                description: 'Phương pháp khoa học',
                maxScore: 1.4,
                levelGoodDesc: 'Tối ưu',
                levelFairDesc: 'Phù hợp',
                levelAverageDesc: 'Cơ bản',
                levelPoorDesc: 'Chưa hợp lý',
            },
            {
                code: 'C3',
                label: 'Kết quả thực nghiệm',
                cloCode: 'CLO3',
                description: 'Độ tin cậy thực nghiệm',
                maxScore: 1.0,
                levelGoodDesc: 'Toàn diện',
                levelFairDesc: 'Đầy đủ',
                levelAverageDesc: 'Sơ sài',
                levelPoorDesc: 'Không có',
            },
        ],
    },
];

const buildLedgerRow = (overrides = {}) => ({
    registrationId: 201,
    status: 'AWAITING_SCORES',
    workflowStage: 'AWAITING_GRADING',
    gradingStatus: 'PENDING',
    student: { id: 50, code: '22000501', fullName: 'Nguyễn Minh Tâm' },
    topic: { id: 15, code: 'DT-2026-015', title: 'Ứng dụng AI trong quản lý luận văn' },
    mentor: { id: 9, fullName: 'TS. Lê Văn Hướng' },
    council: {
        id: 8,
        name: 'Hội đồng CNTT 08',
        location: 'P.405',
        defenseDate: '2026-11-20',
        allowFourthScoringMember: true,
        members: [
            { lecturerId: 11, roleInCouncil: 'CHAIRMAN', isActive: true, isScoringMember: true },
            { lecturerId: 12, roleInCouncil: 'SECRETARY', isActive: true, isScoringMember: true },
            { lecturerId: 13, roleInCouncil: 'REVIEWER', isActive: true, isScoringMember: true },
            { lecturerId: 14, roleInCouncil: 'MEMBER', isActive: true, isScoringMember: true },
            { lecturerId: 15, roleInCouncil: 'MEMBER', isActive: true, isScoringMember: false },
            { lecturerId: 16, roleInCouncil: 'REVIEWER', isActive: false, isScoringMember: true },
        ],
    },
    semester: { id: 12, name: 'HK1 2026-2027' },
    finalScore: null,
    scoreLocked: false,
    memberScores: [
        { evaluatorId: 11, evaluator: { id: 11, fullName: 'TS. Chủ Tịch' }, role: 'Chủ tịch', finalScore: 8.5, scoreLocked: true },
        { evaluatorId: 12, evaluator: { id: 12, fullName: 'ThS. Thư Ký' }, role: 'Thư ký', finalScore: 8.0, scoreLocked: true },
        { evaluatorId: 13, evaluator: { id: 13, fullName: 'TS. Phản Biện' }, role: 'Phản biện', finalScore: 8.2, scoreLocked: true },
        { evaluatorId: 14, evaluator: { id: 14, fullName: 'TS. Ủy Viên 4' }, role: 'Ủy viên', finalScore: null, scoreLocked: false },
        { evaluatorId: 15, evaluator: { id: 15, fullName: 'TS. Quan Sát' }, role: 'Ủy viên', finalScore: 9.9, scoreLocked: true, isScoringMember: false },
        { evaluatorId: 16, evaluator: { id: 16, fullName: 'TS. Đã Thay' }, role: 'Phản biện', finalScore: 7.0, scoreLocked: true, isActive: false },
    ],
    activeScorerCount: 4,
    lockedScorerCount: 3,
    ...overrides,
});

const buildScoreSheetResponse = (overrides = {}) => ({
    success: true,
    data: {
        registration: {
            id: 201,
            status: 'AWAITING_SCORES',
            student: { id: 50, code: '22000501', fullName: 'Nguyễn Minh Tâm' },
            topic: { id: 15, code: 'DT-2026-015', title: 'Ứng dụng AI trong quản lý luận văn' },
            councilId: 8,
        },
        currentEvaluator: { id: 14, fullName: 'TS. Ủy Viên 4', roleInCouncil: 'MEMBER' },
        scoreLocked: false,
        defenseResult: { comments: '' },
        activeScorerCount: 4,
        lockedScorerCount: 3,
        memberScores: [
            { evaluatorId: 11, evaluatorName: 'TS. Chủ Tịch', role: 'Chủ tịch', finalScore: 8.5, scoreLocked: true },
            { evaluatorId: 12, evaluatorName: 'ThS. Thư Ký', role: 'Thư ký', finalScore: 8.0, scoreLocked: true },
            { evaluatorId: 13, evaluatorName: 'TS. Phản Biện', role: 'Phản biện', finalScore: 8.2, scoreLocked: true },
            { evaluatorId: 14, evaluatorName: 'TS. Ủy Viên 4', role: 'Ủy viên', finalScore: null, scoreLocked: false },
            { evaluatorId: 15, evaluatorName: 'TS. Quan Sát', role: 'Ủy viên', finalScore: 9.9, scoreLocked: true, isScoringMember: false },
            { evaluatorId: 16, evaluatorName: 'TS. Đã Thay', role: 'Phản biện', finalScore: 7.0, scoreLocked: true, isEffective: false },
        ],
        rubric: {
            version: 'v3_pinned',
            title: 'Rubric bảo vệ 2026',
            totalMaxScore: 3.4,
            scoreLevelPolicy: {
                good: { minPercent: 85, maxPercent: 100, suggestedPercent: 95 },
                fair: { minPercent: 70, maxPercent: 85, suggestedPercent: 75 },
                average: { minPercent: 50, maxPercent: 70, suggestedPercent: 60 },
                poor: { minPercent: 0, maxPercent: 50, suggestedPercent: 30 },
            },
            categories: sampleCategories,
        },
        scores: [],
        ...overrides,
    },
});

beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    if (typeof BroadcastChannel !== 'undefined') vi.spyOn(BroadcastChannel.prototype, 'postMessage').mockImplementation(() => {});
    vi.stubGlobal('matchMedia', vi.fn(() => ({
        matches: false,
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {},
    })));
    const nativeGetComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => nativeGetComputedStyle(element));

    client = createAppQueryClient();
    client.setDefaultOptions({ queries: { retry: false }, mutations: { retry: false } });
    useAuthStore.setState({ user: adminUser, isAuthenticated: true });
    vi.spyOn(semesterService, 'getAll').mockResolvedValue({
        success: true,
        data: [{ id: 12, name: 'HK1 2026-2027' }],
    });
    vi.spyOn(topicService, 'getCatalogs').mockResolvedValue({
        success: true,
        data: [],
    });
});

afterEach(() => {
    cleanup();
    client.clear();
    Modal.destroyAll();
    message.destroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function mountPage() {
    return render(
        <ConfigProvider theme={{ token: { motion: false } }}>
            <AppQueryProvider client={client}>
                <MemoryRouter initialEntries={['/admin/grading']}>
                    <Routes>
                        <Route path="/admin/grading" element={<GradingDefensePage />} />
                    </Routes>
                </MemoryRouter>
            </AppQueryProvider>
        </ConfigProvider>
    );
}

describe('GradingDefensePage quick rubric scoring and dynamic scorer counters', () => {
    test('displays 3/4 effective scorers (excluding inactive and non-scoring members) and in-progress status badge', async () => {
        vi.spyOn(evaluationService, 'getAdminDefenseCenter').mockResolvedValue({
            success: true,
            data: [buildLedgerRow()],
            meta: { targetSemester: { id: 12, name: 'HK1 2026-2027' }, counts: {}, total: 1 },
        });

        mountPage();

        // Table row counter displays 3/4 (excluding inactive/non-scoring members)
        const rowCounter = await screen.findByTestId('row-scorer-counter-201');
        expect(rowCounter).toHaveTextContent('3/4 phiếu đã khóa');
        expect(screen.queryByText(/TS\. Quan Sát/)).not.toBeInTheDocument();
        expect(screen.queryByText(/TS\. Đã Thay/)).not.toBeInTheDocument();
        expect(screen.getByText('Nguyễn Minh Tâm')).toBeInTheDocument();
        expect(screen.getByText('Hội đồng CNTT 08')).toBeInTheDocument();
        expect(screen.getAllByText('Đang chấm').length).toBeGreaterThanOrEqual(1);
    });

    test('renders 4/4 effective scorers derived from council.members excluding inactive/non-scoring members and locked status', async () => {
        const fullLockedRow = buildLedgerRow({
            activeScorerCount: undefined,
            lockedScorerCount: undefined,
            scoreLocked: true,
            finalScore: 8.3,
            memberScores: [
                { evaluatorId: 11, evaluator: { id: 11, fullName: 'TS. Chủ Tịch' }, role: 'Chủ tịch', finalScore: 8.5, scoreLocked: true },
                { evaluatorId: 12, evaluator: { id: 12, fullName: 'ThS. Thư Ký' }, role: 'Thư ký', finalScore: 8.0, scoreLocked: true },
                { evaluatorId: 13, evaluator: { id: 13, fullName: 'TS. Phản Biện' }, role: 'Phản biện', finalScore: 8.2, scoreLocked: true },
                { evaluatorId: 14, evaluator: { id: 14, fullName: 'TS. Ủy Viên 4' }, role: 'Ủy viên', finalScore: 8.4, scoreLocked: true },
                { evaluatorId: 15, evaluator: { id: 15, fullName: 'TS. Quan Sát' }, role: 'Ủy viên', finalScore: 9.9, scoreLocked: false },
                { evaluatorId: 16, evaluator: { id: 16, fullName: 'TS. Đã Thay' }, role: 'Phản biện', finalScore: 7.0, scoreLocked: false },
            ],
        });

        vi.spyOn(evaluationService, 'getAdminDefenseCenter').mockResolvedValue({
            success: true,
            data: [fullLockedRow],
            meta: { targetSemester: { id: 12, name: 'HK1 2026-2027' }, counts: {}, total: 1 },
        });

        mountPage();

        // Derived from council.members: 4 effective scorers, excluding inactive (16) and non-scoring (15)
        const rowCounter = await screen.findByTestId('row-scorer-counter-201');
        expect(rowCounter).toHaveTextContent('4/4 phiếu đã khóa');
        expect(screen.queryByText(/TS\. Quan Sát/)).not.toBeInTheDocument();
        expect(screen.queryByText(/TS\. Đã Thay/)).not.toBeInTheDocument();
        expect(screen.getAllByText('Đã khóa sổ').length).toBeGreaterThanOrEqual(1);
    });
});
