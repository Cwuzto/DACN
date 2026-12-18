import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ConfigProvider, message } from 'antd';
import dayjs from 'dayjs';
import AppQueryProvider from '../src/providers/AppQueryProvider.jsx';
import { createAppQueryClient } from '../src/query/queryClient.js';
import useAuthStore from '../src/stores/authStore.js';
import api from '../src/services/api.js';
import archiveService from '../src/services/archiveService.js';
import ArchiveRepositoryTab from '../src/components/archive/ArchiveRepositoryTab.jsx';
import ArchiveDetailDrawer from '../src/components/archive/ArchiveDetailDrawer.jsx';
import ArchiveBulkExportModal from '../src/components/archive/ArchiveBulkExportModal.jsx';
import CouncilDetailPage from '../src/pages/admin/CouncilDetailPage.jsx';
import councilService from '../src/services/councilService.js';
import userService from '../src/services/userService.js';
import { Route, Routes } from 'react-router-dom';

let client;

const defaultUser = {
    id: 10,
    role: 'LECTURER',
    fullName: 'Giáo vụ Khoa',
    permissions: [
        'ARCHIVE_ACADEMIC_AFFAIRS_REVIEW',
        'ARCHIVE_WINDOW_MANAGE',
        'ARCHIVE_EXPORT',
        'CLEARANCE_CERTIFICATE_SIGN',
        'VIEW_PROJECT_OVERSIGHT',
    ],
};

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
    useAuthStore.setState({ user: defaultUser, token: 'mock-jwt', isAuthenticated: true });
});

afterEach(() => {
    vi.useRealTimers();
    cleanup();
    client.clear();
    message.destroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

test('api preserves response headers for responseType blob and parses JSON error blobs (429)', async () => {
    const originalAdapter = api.defaults.adapter;
    try {
        // 1. Blob success preserves Content-Disposition header
        const excelBlob = new Blob(['xlsx-bytes'], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
        api.defaults.adapter = async (config) => ({
            data: excelBlob,
            status: 200,
            statusText: 'OK',
            headers: {
                'content-disposition': 'attachment; filename="DanhMucLuuChieu_HK1.xlsx"',
            },
            config,
            request: {},
        });

        const blobRes = await api.get('/archives/export-excel', { responseType: 'blob' });
        expect(blobRes.data).toBeInstanceOf(Blob);
        expect(blobRes.headers['content-disposition']).toContain('DanhMucLuuChieu_HK1.xlsx');
        expect(blobRes.status).toBe(200);

        // 2. Non-blob JSON success remains unchanged
        api.defaults.adapter = async (config) => ({
            data: { success: true, data: { ok: 1 } },
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            request: {},
        });
        const jsonRes = await api.get('/archives');
        expect(jsonRes).toEqual({ success: true, data: { ok: 1 } });

        // 3. Blob error 429 parses JSON payload inside error Blob
        const errorPayload = {
            success: false,
            code: 'ARCHIVE_EXPORT_RATE_LIMIT',
            message: 'Bạn đã vượt quá giới hạn tối đa 3 yêu cầu xuất gói ZIP trong ngày hoặc đang xử lý.',
        };
        const errBlob = new Blob([JSON.stringify(errorPayload)], { type: 'application/json' });
        api.defaults.adapter = async (config) => {
            const err = new Error('Request failed with status code 429');
            err.config = config;
            err.response = {
                data: errBlob,
                status: 429,
                statusText: 'Too Many Requests',
                headers: { 'content-type': 'application/json' },
                config,
            };
            throw err;
        };

        await expect(api.post('/archives/export-zip', { scope: 'SEMESTER' }, { responseType: 'blob' }))
            .rejects.toMatchObject({
                status: 429,
                code: 'ARCHIVE_EXPORT_RATE_LIMIT',
                message: 'Bạn đã vượt quá giới hạn tối đa 3 yêu cầu xuất gói ZIP trong ngày hoặc đang xử lý.',
            });
    } finally {
        api.defaults.adapter = originalAdapter;
    }
});

test('ArchiveRepositoryTab renders 5 KPI cards, filters by councilId & NOT_SUBMITTED, excludes invalid statuses, and shows sticky bulk action bar', async () => {
    const userEv = userEvent.setup();
    const archiveRows = [
        {
            id: 101,
            registrationId: 101,
            student: { id: 1, code: '2224802010001', fullName: 'Nguyễn Văn An', className: 'D22KTPM01' },
            topic: { id: 11, title: 'Hệ thống AI phân tích văn bản' },
            mentor: { id: 5, fullName: 'Nguyễn Văn Thầy', academicTitle: 'TIEN_SI' },
            defenseCouncil: { id: 7, name: 'Hội đồng KTPM 01' },
            defenseResult: { finalScore: 8.8 },
            submissionState: 'SUBMITTED',
            status: 'SUBMITTED',
            mentorReviewStatus: 'APPROVED',
            academicAffairsReviewStatus: 'PENDING',
            documentSummary: { hasPdf: true, hasWord: true, hasSlide: true, hasVideo: true, hasSource: true },
        },
        {
            id: 'reg-102',
            registrationId: 102,
            student: { id: 2, code: '2224802010002', fullName: 'Trần Thị Bình', className: 'D22KTPM02' },
            topic: { id: 12, title: 'Nền tảng thương mại điện tử' },
            mentor: { id: 6, fullName: 'Lê Thị Cô', academicTitle: 'THAC_SI' },
            defenseCouncil: { id: 8, name: 'Hội đồng HTTT 02' },
            defenseResult: { finalScore: 7.5 },
            submissionState: 'NOT_SUBMITTED',
            status: 'NOT_SUBMITTED',
            mentorReviewStatus: null,
            academicAffairsReviewStatus: null,
            documentSummary: { hasPdf: false, hasWord: false, hasSlide: false, hasVideo: false, hasSource: false },
        },
    ];

    const getAllSpy = vi.spyOn(archiveService, 'getAllArchives').mockImplementation(async (params = {}) => {
        let items = archiveRows;
        if (params.councilId) {
            items = items.filter((r) => r.defenseCouncil?.id === Number(params.councilId));
        }
        if (params.status && params.status !== 'ALL') {
            items = items.filter((r) => r.submissionState === params.status || r.status === params.status);
        }
        return {
            success: true,
            data: {
                total: items.length,
                items,
                summaryStats: {
                    totalEligible: 20,
                    completed: 8,
                    pendingMentor: 3,
                    pendingAcademicAffairs: 2,
                    pendingSignature: 1,
                    notSubmitted: 4,
                    incomplete: 2,
                    revisionRequired: 1,
                    rejected: 0,
                },
            },
        };
    });
    vi.spyOn(archiveService, 'getArchiveExportJobs').mockResolvedValue({ success: true, data: [] });

    mount(
        <ArchiveRepositoryTab
            semesterId={1}
            councils={[
                { id: 7, name: 'Hội đồng KTPM 01' },
                { id: 8, name: 'Hội đồng HTTT 02' },
            ]}
            permissions={{
                canReviewAcademicAffairs: true,
                canSignCertificate: true,
                canManageArchiveWindow: true,
                canExport: true,
            }}
        />,
    );

    // 5 KPI cards
    expect(await screen.findByText('Tổng đạt bảo vệ')).toBeInTheDocument();
    expect(await screen.findByText('20')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Hoàn tất lưu chiểu/i })).toBeInTheDocument();
    expect(screen.getByText('8')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Chờ duyệt/i })).toBeInTheDocument();
    expect(screen.getByText('6')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Chưa nộp/i })).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nộp thiếu \/ Quá hạn/i })).toBeInTheDocument();

    // Wait for table rows
    expect(await screen.findByText('Nguyễn Văn An')).toBeInTheDocument();
    expect(screen.getByText('Trần Thị Bình')).toBeInTheDocument();

    // Filter by councilId
    const councilSelect = screen.getByLabelText('Hội đồng bảo vệ');
    await userEv.click(councilSelect);
    const councilOption = (await screen.findAllByText('Hội đồng KTPM 01'))
        .find((el) => el.closest('.ant-select-item-option'));
    await userEv.click(councilOption);
    await waitFor(() => {
        expect(getAllSpy).toHaveBeenCalledWith(expect.objectContaining({ councilId: 7 }));
    });

    // Check status filter options exclude DEFENSE_PASSED / DEFENSE_FAILED and support NOT_SUBMITTED
    const statusSelect = screen.getByLabelText('Trạng thái đối soát');
    await userEv.click(statusSelect);
    expect(screen.queryByText(/Đã bảo vệ đạt|Bảo vệ không đạt|DEFENSE_PASSED|DEFENSE_FAILED/i)).not.toBeInTheDocument();
    const notSubmittedOption = await screen.findByText('Chưa nộp hồ sơ');
    await userEv.click(notSubmittedOption);

    await waitFor(() => {
        expect(getAllSpy).toHaveBeenCalledWith(expect.objectContaining({ status: 'NOT_SUBMITTED', includeUnsubmitted: true }));
    });

    // Reset filter to ALL by clicking KPI card 'Tổng đạt bảo vệ'
    await userEv.click(screen.getByRole('button', { name: /Tổng đạt bảo vệ/i }));
    await waitFor(() => {
        expect(screen.getByText('Nguyễn Văn An')).toBeInTheDocument();
    });

    // Select a row -> Sticky Bulk Action Bar appears
    const checkboxes = screen.getAllByRole('checkbox');
    await userEv.click(checkboxes[1]);
    expect(await screen.findByText('Đã chọn 1 hồ sơ')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Tải ZIP đã chọn/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Bỏ chọn/i })).toBeInTheDocument();
});

test('ArchiveDetailDrawer displays 4 documents + version history, requires reason for revision, and validates reopenArchiveWindow', async () => {
    const userEv = userEvent.setup();
    vi.spyOn(archiveService, 'getDefenseDossier').mockResolvedValue({
        success: true,
        data: {
            registrationId: 101,
            effectiveTitle: 'Hệ thống AI phân tích văn bản',
            student: { id: 1, code: '2224802010001', fullName: 'Nguyễn Văn An', department: 'D22KTPM01' },
            defenseCouncil: { id: 7, name: 'Hội đồng KTPM 01' },
            windows: { windowClosesAt: '2026-12-01T16:59:59.000Z' },
            isWindowClosed: true,
            currentFiles: {
                REPORT_PDF: { id: 501, assetId: 'asset-pdf-2', fileName: 'BaoCao_v2.pdf', versionNumber: 2, uploadedAt: '2026-11-20T10:00:00.000Z' },
                REPORT_WORD: { id: 502, assetId: 'asset-doc-1', fileName: 'BaoCao_v1.docx', versionNumber: 1, uploadedAt: '2026-11-19T10:00:00.000Z' },
                SLIDE_PPTX: { id: 503, assetId: 'asset-ppt-1', fileName: 'Slide_v1.pptx', versionNumber: 1, uploadedAt: '2026-11-19T10:00:00.000Z' },
                DEMO_VIDEO: { id: 504, demoVideoExternalUrl: 'https://youtu.be/demo123', fileName: 'Video Demo', versionNumber: 1, uploadedAt: '2026-11-19T10:00:00.000Z' },
            },
            versionHistory: [
                { id: 501, documentType: 'REPORT_PDF', versionNumber: 2, fileName: 'BaoCao_v2.pdf', uploadedAt: '2026-11-20T10:00:00.000Z' },
                { id: 500, documentType: 'REPORT_PDF', versionNumber: 1, fileName: 'BaoCao_v1.pdf', uploadedAt: '2026-11-18T10:00:00.000Z', academicAffairsFeedback: 'Thiếu chữ ký trang bìa' },
                { id: 502, documentType: 'REPORT_WORD', versionNumber: 1, fileName: 'BaoCao_v1.docx', uploadedAt: '2026-11-19T10:00:00.000Z' },
                { id: 503, documentType: 'SLIDE_PPTX', versionNumber: 1, fileName: 'Slide_v1.pptx', uploadedAt: '2026-11-19T10:00:00.000Z' },
                { id: 504, documentType: 'DEMO_VIDEO', versionNumber: 1, demoVideoExternalUrl: 'https://youtu.be/demo123', fileName: 'Video Demo', uploadedAt: '2026-11-19T10:00:00.000Z' },
            ],
            linkedBm03: { id: 31, finalPdfFileUrl: '/api/assets/bm03/download', advisorSignedAt: '2026-11-01T10:00:00.000Z' },
            linkedBm04: { id: 41, finalPdfFileUrl: '/api/assets/bm04/download', signedAt: '2026-11-05T10:00:00.000Z' },
        },
    });

    const reviewSpy = vi.spyOn(archiveService, 'reviewArchiveByAcademicAffairs').mockResolvedValue({
        success: true,
        data: { id: 88, status: 'REVISION_REQUIRED', academicAffairsReviewStatus: 'REVISION_REQUIRED' },
    });
    const reopenSpy = vi.spyOn(archiveService, 'reopenArchiveWindow').mockResolvedValue({
        success: true,
        data: { id: 88, windowClosesAt: dayjs().add(5, 'day').toISOString(), windowReopenedCount: 1 },
    });

    mount(
        <ArchiveDetailDrawer
            open
            registrationId={101}
            archiveRecord={{
                id: 88,
                registrationId: 101,
                status: 'MENTOR_APPROVED',
                archive: {
                    id: 88,
                    status: 'MENTOR_APPROVED',
                    mentorReviewStatus: 'APPROVED',
                    mentorReviewedBy: { fullName: 'TS. Nguyễn Văn Thầy' },
                    mentorReviewedAt: '2026-11-21T09:00:00.000Z',
                    academicAffairsReviewStatus: 'PENDING',
                    windowClosesAt: '2026-12-01T16:59:59.000Z',
                    windowReopenedCount: 0,
                },
            }}
            permissions={{
                canReviewAcademicAffairs: true,
                canManageArchiveWindow: true,
                canSignCertificate: true,
            }}
            onClose={vi.fn()}
            onMutated={vi.fn()}
        />,
    );

    expect(await screen.findByText('BaoCao_v2.pdf')).toBeInTheDocument();
    expect(screen.getByText('BaoCao_v1.docx')).toBeInTheDocument();
    expect(screen.getByText('Slide_v1.pptx')).toBeInTheDocument();

    // Expand version history for PDF (shows v2 & v1)
    const historyButtons = screen.getAllByRole('button', { name: /Lịch sử phiên bản/i });
    await userEv.click(historyButtons[0]);
    expect(await screen.findByText('BaoCao_v1.pdf')).toBeInTheDocument();
    expect(screen.getByText(/Thiếu chữ ký trang bìa/)).toBeInTheDocument();

    // Yêu cầu nộp lại -> requires non-empty reason
    await userEv.click(screen.getByRole('button', { name: /Yêu cầu nộp lại/i }));
    const revisionTitle = await screen.findByText('Yêu cầu nộp lại hồ sơ lưu chiểu');
    const revisionDialog = revisionTitle.closest('[role="dialog"]');
    await userEv.click(within(revisionDialog).getByRole('button', { name: /Xác nhận yêu cầu nộp lại/i }));
    expect(reviewSpy).not.toHaveBeenCalled();
    expect(await within(revisionDialog).findByText(/Vui lòng nhập lý do/i)).toBeInTheDocument();

    const reasonInput = within(revisionDialog).getByLabelText(/Lý do/i);
    await userEv.type(reasonInput, 'Cần bổ sung phụ lục chữ ký xác nhận ở trang bìa PDF');
    await userEv.click(within(revisionDialog).getByRole('button', { name: /Xác nhận yêu cầu nộp lại/i }));

    await waitFor(() => {
        expect(reviewSpy).toHaveBeenCalledWith(88, expect.objectContaining({
            status: 'REVISION_REQUIRED',
            notes: 'Cần bổ sung phụ lục chữ ký xác nhận ở trang bìa PDF',
        }));
    });

    // Mở gia hạn cổng -> validates reason >= 10 chars & calls reopenArchiveWindow
    await userEv.click(screen.getByRole('button', { name: /Mở gia hạn cổng/i }));
    const reopenTitle = await screen.findByText('Mở gia hạn cổng nộp hồ sơ lưu chiểu');
    const reopenDialog = reopenTitle.closest('[role="dialog"]');

    const reopenReasonInput = within(reopenDialog).getByLabelText(/Lý do gia hạn/i);
    await userEv.type(reopenReasonInput, 'Ngắn');
    await userEv.click(within(reopenDialog).getByRole('button', { name: /Xác nhận gia hạn/i }));
    expect(reopenSpy).not.toHaveBeenCalled();
    expect(await within(reopenDialog).findByText(/tối thiểu 10 ký tự/i)).toBeInTheDocument();

    await userEv.clear(reopenReasonInput);
    await userEv.type(reopenReasonInput, 'Sinh viên đã được phê duyệt bổ sung tài liệu sau bảo vệ');

    const dateInput = within(reopenDialog).getByLabelText(/Hạn đóng cổng mới/i);
    const futureDateStr = dayjs().add(5, 'day').format('DD/MM/YYYY HH:mm');
    fireEvent.mouseDown(dateInput);
    await userEv.clear(dateInput);
    await userEv.type(dateInput, `${futureDateStr}{enter}`);

    await userEv.click(within(reopenDialog).getByRole('button', { name: /Xác nhận gia hạn/i }));
    await waitFor(() => {
        expect(reopenSpy).toHaveBeenCalledWith(101, expect.objectContaining({
            reason: 'Sinh viên đã được phê duyệt bổ sung tài liệu sau bảo vệ',
            newClosesAt: expect.any(String),
        }));
    });
});

test('ArchiveBulkExportModal handles SYNC download, ASYNC 3s polling to COMPLETED, and 429 error alert', async () => {
    const userEv = userEvent.setup();
    const onClose = vi.fn();

    // 1. SYNC mode (<= 25)
    const exportSpy = vi.spyOn(archiveService, 'exportArchiveZip').mockResolvedValueOnce({
        success: true,
        mode: 'SYNC',
        blob: new Blob(['zip'], { type: 'application/zip' }),
        fileName: 'LuuChieu_HK1.zip',
    });

    const view = mount(
        <ArchiveBulkExportModal
            open
            defaultScope="SELECTED"
            semesterId={1}
            selectedRegistrationIds={[101, 102]}
            onClose={onClose}
        />,
    );

    expect(await screen.findByText(/Tối đa 25 hồ sơ/i)).toBeInTheDocument();
    await userEv.click(screen.getByRole('button', { name: /Bắt đầu xuất gói ZIP/i }));

    await waitFor(() => {
        expect(exportSpy).toHaveBeenCalledWith(expect.objectContaining({
            scope: 'SELECTED',
            semesterId: 1,
            registrationIds: [101, 102],
        }));
        expect(onClose).toHaveBeenCalled();
    });

    // 2. ASYNC mode (> 25) with 3000ms polling
    view.unmount();
    cleanup();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fakeUser = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    exportSpy.mockResolvedValueOnce({
        success: true,
        mode: 'ASYNC',
        jobId: 'job-99',
        status: 'PENDING',
        totalItems: 40,
    });
    const getJobSpy = vi.spyOn(archiveService, 'getArchiveExportJob')
        .mockResolvedValueOnce({
            success: true,
            data: { id: 'job-99', status: 'RUNNING', processedItems: 20, totalItems: 40 },
        })
        .mockResolvedValueOnce({
            success: true,
            data: {
                id: 'job-99',
                status: 'COMPLETED',
                processedItems: 40,
                totalItems: 40,
                downloadUrl: 'https://example.com/export-99.zip',
            },
        });

    mount(
        <ArchiveBulkExportModal
            open
            defaultScope="SEMESTER"
            semesterId={1}
            onClose={vi.fn()}
        />,
    );

    await fakeUser.click(screen.getByRole('button', { name: /Bắt đầu xuất gói ZIP/i }));
    expect(await screen.findByText(/0 \/ 40 hồ sơ/)).toBeInTheDocument();

    await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
    });
    await waitFor(() => expect(getJobSpy).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/20 \/ 40 hồ sơ/)).toBeInTheDocument();

    await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
    });
    await waitFor(() => expect(getJobSpy).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('button', { name: /Tải gói ZIP ngay/i })).toBeInTheDocument();

    // 3. 429 rate-limit error alert
    cleanup();
    vi.useRealTimers();
    const realUser = userEvent.setup();
    exportSpy.mockRejectedValueOnce({
        status: 429,
        code: 'ARCHIVE_EXPORT_RATE_LIMIT',
        message: 'Bạn đã vượt quá giới hạn tối đa 3 yêu cầu xuất gói ZIP trong ngày hoặc đang xử lý.',
    });

    mount(
        <ArchiveBulkExportModal
            open
            defaultScope="SEMESTER"
            semesterId={1}
            onClose={vi.fn()}
        />,
    );

    await realUser.click(screen.getByRole('button', { name: /Bắt đầu xuất gói ZIP/i }));
    expect(await screen.findByText('Bạn đã vượt quá giới hạn tối đa 3 yêu cầu xuất gói ZIP trong ngày hoặc đang xử lý.')).toBeInTheDocument();
});

test('CouncilDetailPage shows archive status column, opens ArchiveDetailDrawer, and opens council-scoped ArchiveBulkExportModal', async () => {
    const userEv = userEvent.setup();
    vi.spyOn(userService, 'getUsers').mockResolvedValue({ success: true, data: [] });
    vi.spyOn(councilService, 'getCouncilById').mockResolvedValue({
        success: true,
        data: {
            id: 7,
            name: 'Hội đồng KTPM 01',
            semesterId: 1,
            councilType: 'DEFENSE_COUNCIL',
            members: [],
            registrations: [
                {
                    id: 101,
                    status: 'DEFENSE_PASSED',
                    student: { id: 1, code: '2224802010001', fullName: 'Nguyễn Văn An' },
                    topic: { id: 11, title: 'Hệ thống AI', mentor: { id: 5, fullName: 'GV A' } },
                },
            ],
        },
    });
    vi.spyOn(archiveService, 'getAllArchives').mockResolvedValue({
        success: true,
        data: {
            total: 1,
            items: [
                {
                    id: 88,
                    registrationId: 101,
                    submissionState: 'MENTOR_APPROVED',
                    status: 'MENTOR_APPROVED',
                    archive: { id: 88, status: 'MENTOR_APPROVED', mentorReviewStatus: 'APPROVED' },
                },
            ],
        },
    });
    vi.spyOn(archiveService, 'getDefenseDossier').mockResolvedValue({
        success: true,
        data: {
            registrationId: 101,
            effectiveTitle: 'Hệ thống AI',
            student: { id: 1, code: '2224802010001', fullName: 'Nguyễn Văn An' },
            defenseCouncil: { id: 7, name: 'Hội đồng KTPM 01' },
            currentFiles: { REPORT_PDF: null, REPORT_WORD: null, SLIDE_PPTX: null, DEMO_VIDEO: null },
            versionHistory: [],
        },
    });

    render(
        <ConfigProvider theme={{ token: { motion: false } }}>
            <AppQueryProvider client={client}>
                <MemoryRouter initialEntries={['/councils/7']}>
                    <Routes>
                        <Route path="/councils/:id" element={<CouncilDetailPage />} />
                    </Routes>
                </MemoryRouter>
            </AppQueryProvider>
        </ConfigProvider>,
    );

    expect(await screen.findByText('Hội đồng KTPM 01')).toBeInTheDocument();
    const statusButton = await screen.findByRole('button', { name: /Chờ Giáo vụ/i });
    await userEv.click(statusButton);
    expect(await screen.findByText('Chi tiết Hồ sơ Lưu chiểu')).toBeInTheDocument();

    await userEv.click(screen.getByRole('button', { name: /Tải ZIP lưu chiểu hội đồng/i }));
    expect(await screen.findByText('Xuất gói ZIP Hồ sơ Lưu chiểu')).toBeInTheDocument();
    expect(screen.getByText(/Hội đồng bảo vệ \(Hội đồng KTPM 01\)/)).toBeInTheDocument();
});
