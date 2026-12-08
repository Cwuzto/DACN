import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, afterEach, test, expect, vi } from 'vitest';
import { ConfigProvider } from 'antd';
import BM04EvaluationModal from '../src/components/lecturer/BM04EvaluationModal.jsx';
import AcademicFormPrintModal from '../src/components/prints/AcademicFormPrintModal.jsx';
import BM04PrintSheet from '../src/components/prints/BM04PrintSheet.jsx';
import AppQueryProvider from '../src/providers/AppQueryProvider.jsx';
import { createAppQueryClient } from '../src/query/queryClient.js';
import useAuthStore from '../src/stores/authStore.js';
import evaluationService from '../src/services/evaluationService.js';

let client;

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

    client = createAppQueryClient();
    client.setDefaultOptions({ queries: { retry: false, staleTime: 0 }, mutations: { retry: false } });
    useAuthStore.setState({
        user: { id: 10, fullName: 'TS. Giang', role: 'LECTURER', permissions: [] },
        isAuthenticated: true,
    });
});

afterEach(() => {
    cleanup();
    client.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

test('BM04EvaluationModal: when locked, form fields and action buttons are disabled', async () => {
    const registration = {
        id: 101,
        studentId: 201,
        semesterId: 1,
        status: 'DEFENSE_READY',
        student: { id: 201, fullName: 'Tran Minh Anh', code: '2224802010111' },
        topic: { id: 301, title: 'De tai tot nghiep test', mentorId: 10 },
        bm04Evaluation: {
            id: 88,
            isLocked: true,
            status: 'OFFICIAL',
            conclusion: 'AGREED_FOR_DEFENSE',
            thesisFormatScore: 'Tot',
            researchContentScore: 'Tot',
            applicabilityScore: 'Tot',
            attitudeScore: 'Tot',
            lecturerSignature: 'TS. Giang',
        },
    };

    vi.spyOn(evaluationService, 'getBM04Record').mockResolvedValue({
        success: true,
        data: registration.bm04Evaluation,
    });

    render(
        <ConfigProvider theme={{ token: { motion: false } }}>
            <AppQueryProvider client={client}>
                <MemoryRouter>
                    <BM04EvaluationModal
                        open={true}
                        onClose={vi.fn()}
                        registration={registration}
                        currentLecturerName="TS. Giang"
                    />
                </MemoryRouter>
            </AppQueryProvider>
        </ConfigProvider>
    );

    // Verify alert message for locked form
    expect(await screen.findByText(/Phiếu nhận xét đã được ký và khóa vĩnh viễn/i)).toBeInTheDocument();

    // Verify buttons are disabled
    const saveDraftBtn = screen.getByRole('button', { name: /Lưu nháp/i });
    expect(saveDraftBtn).toBeDisabled();

    const signSubmitBtn = screen.getByRole('button', { name: /Ký và nộp/i });
    expect(signSubmitBtn).toBeDisabled();

    const aiBtn = screen.getByRole('button', { name: /AI gợi ý nhận xét/i });
    expect(aiBtn).toBeDisabled();
});

test('AcademicFormPrintModal: blocks BM04 print when BM04 is only an unsigned draft, allows when locked/signed', async () => {
    const registration = {
        id: 102,
        studentId: 202,
        semesterId: 1,
        status: 'BM03_PASSED',
        student: { id: 202, fullName: 'Nguyen Van B', code: '2224802010222' },
        topic: { id: 302, title: 'De tai test print', mentorId: 10 },
    };

    const draftEvaluation = {
        id: 89,
        isLocked: false,
        status: 'DRAFT',
        conclusion: 'AGREED_FOR_DEFENSE',
        lecturerSignature: '',
    };

    const officialEvaluation = {
        id: 89,
        isLocked: true,
        status: 'OFFICIAL',
        conclusion: 'AGREED_FOR_DEFENSE',
        signedAt: '2026-11-18T10:00:00Z',
        lecturerSignature: 'TS. Giang',
    };

    // Case 1: BM04 is draft and not locked
    render(
        <ConfigProvider theme={{ token: { motion: false } }}>
            <AppQueryProvider client={client}>
                <MemoryRouter>
                    <AcademicFormPrintModal
                        open={true}
                        onClose={vi.fn()}
                        documentCode="BM04"
                        title="Phiếu nhận xét của người hướng dẫn"
                        canPrint={Boolean(draftEvaluation.isLocked && draftEvaluation.status === 'OFFICIAL')}
                        printBlockedReason="Phiếu nhận xét BM04 chưa được ký chính thức"
                    >
                        <BM04PrintSheet evaluation={draftEvaluation} registration={registration} />
                    </AcademicFormPrintModal>
                </MemoryRouter>
            </AppQueryProvider>
        </ConfigProvider>
    );

    expect(await screen.findByText(/Phiếu nhận xét BM04 chưa được ký chính thức/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /In văn bản/i })).toBeDisabled();

    cleanup();
    client.clear();

    // Case 2: BM04 is officially locked & signed
    render(
        <ConfigProvider theme={{ token: { motion: false } }}>
            <AppQueryProvider client={client}>
                <MemoryRouter>
                    <AcademicFormPrintModal
                        open={true}
                        onClose={vi.fn()}
                        documentCode="BM04"
                        title="Phiếu nhận xét của người hướng dẫn"
                        canPrint={Boolean(officialEvaluation.isLocked && officialEvaluation.status === 'OFFICIAL')}
                        printBlockedReason="Phiếu nhận xét BM04 chưa được ký chính thức"
                    >
                        <BM04PrintSheet evaluation={officialEvaluation} registration={registration} />
                    </AcademicFormPrintModal>
                </MemoryRouter>
            </AppQueryProvider>
        </ConfigProvider>
    );

    expect(screen.queryByText(/Phiếu nhận xét BM04 chưa được ký chính thức/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /In văn bản/i })).toBeEnabled();
});
