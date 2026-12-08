import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { beforeEach, afterEach, describe, test, expect, vi } from 'vitest';
import { ConfigProvider, Modal, message } from 'antd';
import AppQueryProvider from '../src/providers/AppQueryProvider.jsx';
import { createAppQueryClient } from '../src/query/queryClient.js';
import useAuthStore from '../src/stores/authStore.js';
import evaluationService from '../src/services/evaluationService.js';
import api from '../src/services/api.js';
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

const buildGradingCenterRow = (overrides = {}) => ({
    id: 201,
    registrationId: 201,
    status: 'AWAITING_FINAL_APPROVAL',
    workflowStage: 'DEFENDED',
    gradingStatus: 'GRADED',
    student: { id: 50, code: '22000501', fullName: 'Nguyễn Minh Tâm' },
    topic: { id: 15, code: 'DT-2026-015', title: 'Ứng dụng AI trong quản lý luận văn' },
    mentor: { id: 9, fullName: 'TS. Hướng Dẫn' },
    council: {
        id: 8,
        name: 'Hội đồng CNTT 08',
        location: 'P.405',
        defenseDate: '2026-11-20',
        allowFourthScoringMember: false,
        members: [
            { lecturerId: 11, roleInCouncil: 'CHAIRMAN', isActive: true, isScoringMember: true },
            { lecturerId: 12, roleInCouncil: 'SECRETARY', isActive: true, isScoringMember: true },
            { lecturerId: 13, roleInCouncil: 'REVIEWER', isActive: true, isScoringMember: true },
        ],
    },
    semester: { id: 12, name: 'HK1 2026-2027' },
    defenseResult: {
        id: 88,
        finalScore: 8.5,
        rawAverageScore: 8.5,
        roundedFinalScore: 8.5,
        attendanceStatus: 'PRESENT',
        absentMinutesText: null,
        scoreLocked: true,
        pdfUrl: null,
    },
    memberScores: [
        { id: 301, evaluatorId: 11, evaluator: { id: 11, fullName: 'TS. Chủ Tịch' }, role: 'Chủ tịch', finalScore: 8.5, scoreLocked: true },
        { id: 302, evaluatorId: 12, evaluator: { id: 12, fullName: 'ThS. Thư Ký' }, role: 'Thư ký', finalScore: 8.5, scoreLocked: true },
        { id: 303, evaluatorId: 13, evaluator: { id: 13, fullName: 'TS. Phản Biện' }, role: 'Phản biện', finalScore: 8.5, scoreLocked: true },
    ],
    finalScore: 8.5,
    rawAverageScore: 8.5,
    roundedFinalScore: 8.5,
    attendanceStatus: 'PRESENT',
    absentMinutesText: null,
    scoreLocked: true,
    isScoreBookLocked: true,
    activeScorerCount: 3,
    lockedScorerCount: 3,
    ...overrides,
});

beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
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

describe('Task 4: ScoreBook Return Contract & Grading Defense Center (P0.19, P1.9)', () => {
    test('1. Grading center renders locked scorebook row and returnScoreBook sends valid numeric registration ID and member score IDs', async () => {
        const row = buildGradingCenterRow();

        vi.spyOn(evaluationService, 'getAdminDefenseCenter').mockResolvedValue({
            success: true,
            data: [row],
            meta: { targetSemester: { id: 12, name: 'HK1 2026-2027' }, counts: {}, total: 1 },
        });

        const postSpy = vi.spyOn(api, 'post').mockResolvedValue({
            success: true,
            message: 'Đã trả sổ điểm thành công',
            data: {},
        });

        mountPage();

        // Grading center displays the locked scorebook row with 3/3 locked scorer badges
        await waitFor(() => {
            expect(screen.getByText('Nguyễn Minh Tâm')).toBeInTheDocument();
        }, { timeout: 5000 });
        expect(screen.getByText('3/3 phiếu đã khóa')).toBeInTheDocument();
        expect(screen.getAllByText('Đã khóa sổ').length).toBeGreaterThan(0);
        expect(screen.getAllByText('8.50').length).toBeGreaterThan(0);

        // Verify evaluationService.returnScoreBook API contract with valid numeric IDs
        const payload = {
            reason: 'Giám khảo cần rà soát lại tiêu chí nghiên cứu',
            reopenMemberScoreIds: row.memberScores.map((m) => m.id),
        };
        const res = await evaluationService.returnScoreBook(row.registrationId, payload);
        expect(res.success).toBe(true);
        expect(postSpy).toHaveBeenCalledWith('/evaluations/201/return-scorebook', {
            reason: 'Giám khảo cần rà soát lại tiêu chí nghiên cứu',
            reopenMemberScoreIds: [301, 302, 303],
        });
        expect(payload.reopenMemberScoreIds).not.toContain(undefined);
    });

    test('2. Absent student displays Vắng mặt tags and Không đạt status without fake numerical scores', async () => {
        const absentRow = buildGradingCenterRow({
            id: 202,
            registrationId: 202,
            student: { id: 51, code: '22000502', fullName: 'Trần Văn Vắng' },
            attendanceStatus: 'ABSENT',
            rawAverageScore: null,
            roundedFinalScore: null,
            finalScore: null,
            defenseResult: {
                id: 89,
                finalScore: null,
                rawAverageScore: null,
                roundedFinalScore: null,
                attendanceStatus: 'ABSENT',
                absentMinutesText: 'Sinh viên vắng mặt có biên bản.',
                scoreLocked: true,
            },
            memberScores: [],
        });

        vi.spyOn(evaluationService, 'getAdminDefenseCenter').mockResolvedValue({
            success: true,
            data: [absentRow],
            meta: { targetSemester: { id: 12, name: 'HK1 2026-2027' }, counts: {}, total: 1 },
        });

        mountPage();

        await waitFor(() => {
            expect(screen.getByText('Trần Văn Vắng')).toBeInTheDocument();
        }, { timeout: 5000 });
        expect(screen.getAllByText('Vắng mặt')).toHaveLength(2);
        expect(screen.getByText('Không đạt')).toBeInTheDocument();
        expect(screen.queryByText('8.50')).not.toBeInTheDocument();
    });
});
