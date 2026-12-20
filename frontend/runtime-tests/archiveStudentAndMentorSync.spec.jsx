import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ConfigProvider, message } from 'antd';
import ArchiveSubmissionModal from '../src/components/forms/ArchiveSubmissionModal.jsx';
import StudentProgressDetailPanel from '../src/pages/lecturer/components/StudentProgressDetailPanel.jsx';
import AppQueryProvider from '../src/providers/AppQueryProvider.jsx';
import { createAppQueryClient } from '../src/query/queryClient.js';
import useAuthStore from '../src/stores/authStore.js';
import api from '../src/services/api.js';
import archiveService from '../src/services/archiveService.js';
import * as resumableUploadService from '../src/services/resumableUploadService.js';

let client;

beforeEach(() => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({
        matches: false,
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {},
    })));
    vi.stubGlobal('ResizeObserver', class {
        observe() {}
        unobserve() {}
        disconnect() {}
    });
    const nativeStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation(element => nativeStyle(element));
    client = createAppQueryClient();
    client.setDefaultOptions({ queries: { retry: false, staleTime: 30000 }, mutations: { retry: false } });
    useAuthStore.setState({ user: { id: 6, role: 'STUDENT', permissions: [] }, isAuthenticated: true });
});

afterEach(() => {
    cleanup();
    client.clear();
    message.destroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function mountWithProviders(children) {
    return render(
        <ConfigProvider theme={{ token: { motion: false } }}>
            <AppQueryProvider client={client}>
                <MemoryRouter>{children}</MemoryRouter>
            </AppQueryProvider>
        </ConfigProvider>
    );
}

test('ArchiveSubmissionModal allows submitting 4 required documents when sourceCodeUrl is empty (optional)', async () => {
    const registration = { id: 101, status: 'DEFENSE_PASSED', topic: { title: 'Đề tài lưu chiểu' } };
    const dossier = {
        registrationId: 101,
        windows: { windowClosesAt: '2026-12-30T23:59:59.000Z' },
        currentFiles: {
            REPORT_PDF: { id: 1, assetId: 'asset-pdf', fileName: 'report.pdf', fileUrl: '/api/assets/asset-pdf/download', versionNumber: 1 },
            REPORT_WORD: { id: 2, assetId: 'asset-word', fileName: 'report.docx', fileUrl: '/api/assets/asset-word/download', versionNumber: 1 },
            SLIDE_PPTX: { id: 3, assetId: 'asset-slide', fileName: 'slides.pptx', fileUrl: '/api/assets/asset-slide/download', versionNumber: 1 },
            DEMO_VIDEO: { id: 4, demoVideoExternalUrl: 'https://youtu.be/demo123', fileUrl: 'https://youtu.be/demo123', fileName: 'Video Demo', versionNumber: 1 },
        },
        linkedBm03: null,
        linkedBm04: null,
        isWindowClosed: false,
    };

    vi.spyOn(api, 'get').mockImplementation(async (url) => {
        if (url.endsWith('/dossier')) return { success: true, data: dossier };
        if (url.endsWith('/archives/registrations/101')) return { success: true, data: { archive: { id: 10, status: 'DRAFT', sourceCodeUrl: null } } };
        throw new Error(`Unexpected GET ${url}`);
    });
    const submitSpy = vi.spyOn(archiveService, 'submitArchive').mockResolvedValue({ success: true, data: { id: 10, status: 'SUBMITTED' } });

    mountWithProviders(<ArchiveSubmissionModal open registration={registration} />);

    const dialog = await screen.findByRole('dialog', {}, { timeout: 5000 });
    expect(await within(dialog).findByText('4 / 4 mục bắt buộc')).toBeInTheDocument();
    expect(within(dialog).getByText(/Đường dẫn Mã nguồn.*\(Tùy chọn\)/i)).toBeInTheDocument();

    const submitBtn = within(dialog).getByRole('button', { name: /Hoàn tất nộp hồ sơ/ });
    expect(submitBtn).toBeEnabled();

    await userEvent.click(submitBtn);

    await waitFor(() => {
        expect(submitSpy).toHaveBeenCalledTimes(1);
    });
    expect(submitSpy).toHaveBeenCalledWith(101, expect.objectContaining({
        reportPdfFileUrl: '/api/assets/asset-pdf/download',
        reportWordFileUrl: '/api/assets/asset-word/download',
        slideFileUrl: '/api/assets/asset-slide/download',
        demoVideoUrl: 'https://youtu.be/demo123',
    }));
});

test('StudentProgressDetailPanel archive tab shows 4 documents, modern statuses, and uses openGovernedAsset without raw download anchors', async () => {
    const openAssetSpy = vi.spyOn(resumableUploadService, 'openGovernedAsset').mockResolvedValue(true);
    const handleOpenCertificate = vi.fn();

    const selectedRegistration = {
        id: 202,
        status: 'COMPLETED',
        student: { id: 11, fullName: 'Nguyễn Văn A', code: '222480001' },
        topic: { id: 5, code: 'DT-005', title: 'Hệ thống quản lý đồ án' },
        semester: { name: 'HK1 2026-2027' },
    };

    const archiveData = {
        id: 77,
        status: 'PENDING_INSTITUTE_SIGNATURE',
        submittedAt: '2026-12-10T10:00:00.000Z',
        reportWordFileUrl: '/api/assets/word-asset-1/download',
        reportWordFileName: 'BaoCao.docx',
        reportPdfFileUrl: '/api/assets/pdf-asset-2/download',
        reportPdfFileName: 'BaoCao.pdf',
        slideFileUrl: '/api/assets/slide-asset-3/download',
        slideFileName: 'Slide.pptx',
        demoVideoUrl: 'https://youtu.be/demo-video',
        sourceCodeUrl: null,
        dossierFiles: [
            { documentType: 'REPORT_WORD', assetId: 'word-asset-1', fileUrl: '/api/assets/word-asset-1/download', fileName: 'BaoCao.docx', versionNumber: 2 },
            { documentType: 'REPORT_PDF', assetId: 'pdf-asset-2', fileUrl: '/api/assets/pdf-asset-2/download', fileName: 'BaoCao.pdf', versionNumber: 1 },
            { documentType: 'SLIDE_PPTX', assetId: 'slide-asset-3', fileUrl: '/api/assets/slide-asset-3/download', fileName: 'Slide.pptx', versionNumber: 1 },
            { documentType: 'DEMO_VIDEO', demoVideoExternalUrl: 'https://youtu.be/demo-video', fileUrl: 'https://youtu.be/demo-video', fileName: 'Video Demo', versionNumber: 1 },
        ],
    };

    const baseProps = {
        selectedRegistration,
        taskOverview: { progress: 100, total: 1, submitted: 1, completed: 1, overdue: 0 },
        taskLoading: false,
        weekScopeFilter: 'ALL',
        setWeekScopeFilter: vi.fn(),
        taskViewerFilter: 'ALL',
        setTaskViewerFilter: vi.fn(),
        remindLoading: false,
        remindableTaskIds: [],
        handleBulkRemind: vi.fn(),
        visibleTasks: [],
        tasksByWeek: {},
        isOverdueTask: () => false,
        updatingTaskId: null,
        openTaskReviewModal: vi.fn(),
        openTaskModal: vi.fn(),
        timelineItems: [],
        meetingLogs: [],
        archiveData,
        openArchiveReviewModal: vi.fn(),
        handleOpenCertificate,
    };

    const { rerender } = mountWithProviders(<StudentProgressDetailPanel {...baseProps} />);

    await userEvent.click(screen.getByRole('tab', { name: /Hồ Sơ Lưu Chiểu/i }));

    expect(await screen.findByText('CHỜ GIÁM ĐỐC CHƯƠNG TRÌNH KÝ')).toBeInTheDocument();
    expect(screen.getByText('BaoCao.docx')).toBeInTheDocument();
    expect(screen.getByText('BaoCao.pdf')).toBeInTheDocument();
    expect(screen.getByText('Slide.pptx')).toBeInTheDocument();
    expect(screen.getByText('Video Demo')).toBeInTheDocument();
    expect(screen.getByText('Chưa cung cấp (Tùy chọn)')).toBeInTheDocument();

    // Must not expose raw <a href="/api/assets/..."> links in the archive tab
    const rawAssetAnchors = document.querySelectorAll('a[href*="/api/assets/"]');
    expect(rawAssetAnchors.length).toBe(0);

    const viewButtons = screen.getAllByRole('button', { name: /Xem tệp|Mở video/i });
    expect(viewButtons.length).toBeGreaterThanOrEqual(4);
    await userEvent.click(viewButtons[0]);

    await waitFor(() => {
        expect(openAssetSpy).toHaveBeenCalledWith(expect.objectContaining({
            assetId: 'word-asset-1',
            fileUrl: '/api/assets/word-asset-1/download',
        }));
    });

    // Verify MENTOR_APPROVED and COMPLETED statuses render properly and COMPLETED exposes certificate button
    rerender(
        <ConfigProvider theme={{ token: { motion: false } }}>
            <AppQueryProvider client={client}>
                <MemoryRouter>
                    <StudentProgressDetailPanel
                        {...baseProps}
                        archiveData={{ ...archiveData, status: 'MENTOR_APPROVED' }}
                    />
                </MemoryRouter>
            </AppQueryProvider>
        </ConfigProvider>
    );
    expect(await screen.findByText('GVHD ĐÃ DUYỆT')).toBeInTheDocument();

    rerender(
        <ConfigProvider theme={{ token: { motion: false } }}>
            <AppQueryProvider client={client}>
                <MemoryRouter>
                    <StudentProgressDetailPanel
                        {...baseProps}
                        archiveData={{ ...archiveData, status: 'COMPLETED' }}
                    />
                </MemoryRouter>
            </AppQueryProvider>
        </ConfigProvider>
    );
    expect(await screen.findByText('ĐÃ HOÀN TẤT LƯU CHIỂU')).toBeInTheDocument();
    const certBtn = screen.getByRole('button', { name: /Xem Giấy Xác Nhận/ });
    await userEvent.click(certBtn);
    expect(handleOpenCertificate).toHaveBeenCalledTimes(1);
});

test('archiveService exports reopenArchiveWindow, exportArchiveExcel, exportArchiveZip (SYNC + ASYNC), and export job methods', async () => {
    const createObjectUrlSpy = vi.fn(() => 'blob:mock-url');
    const revokeObjectUrlSpy = vi.fn();
    vi.stubGlobal('URL', {
        ...URL,
        createObjectURL: createObjectUrlSpy,
        revokeObjectURL: revokeObjectUrlSpy,
    });
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    // 1. reopenArchiveWindow
    const postSpy = vi.spyOn(api, 'post').mockResolvedValueOnce({
        success: true,
        data: { id: 10, windowClosesAt: '2026-12-31T23:59:59.000Z' },
    });
    const reopenRes = await archiveService.reopenArchiveWindow(101, {
        newClosesAt: '2026-12-31T23:59:59.000Z',
        reason: 'Gia hạn do sinh viên cần bổ sung phụ lục chữ ký',
    });
    expect(postSpy).toHaveBeenCalledWith('/archives/registrations/101/reopen-window', {
        newClosesAt: '2026-12-31T23:59:59.000Z',
        reason: 'Gia hạn do sinh viên cần bổ sung phụ lục chữ ký',
    });
    expect(reopenRes.success).toBe(true);

    // 2. exportArchiveExcel
    const excelBlob = new Blob(['xlsx-binary'], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const getSpy = vi.spyOn(api, 'get').mockResolvedValueOnce(excelBlob);
    const excelRes = await archiveService.exportArchiveExcel({ semesterId: 1, status: 'COMPLETED' });
    expect(getSpy).toHaveBeenCalledWith('/archives/export-excel', {
        params: { semesterId: 1, status: 'COMPLETED' },
        responseType: 'blob',
    });
    expect(excelRes.success).toBe(true);
    expect(excelRes.fileName).toMatch(/\.xlsx$/);
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);

    // 3a. exportArchiveZip - SYNC 200 application/zip blob
    const zipBlob = new Blob(['PK\x03\x04zipdata'], { type: 'application/zip' });
    postSpy.mockResolvedValueOnce(zipBlob);
    const syncZipRes = await archiveService.exportArchiveZip({ scope: 'SEMESTER', semesterId: 1 });
    expect(postSpy).toHaveBeenCalledWith('/archives/export-zip', { scope: 'SEMESTER', semesterId: 1 }, { responseType: 'blob' });
    expect(syncZipRes.mode).toBe('SYNC');
    expect(syncZipRes.blob).toBeInstanceOf(Blob);
    expect(syncZipRes.fileName).toMatch(/\.zip$/);
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(2);
    expect(anchorClickSpy).toHaveBeenCalledTimes(2);

    // 3b. exportArchiveZip - ASYNC 202 application/json blob
    const asyncPayload = {
        success: true,
        mode: 'ASYNC',
        jobId: 'job-async-42',
        status: 'PENDING',
        totalItems: 35,
    };
    const jsonBlob = new Blob([JSON.stringify(asyncPayload)], { type: 'application/json' });
    postSpy.mockResolvedValueOnce(jsonBlob);
    const asyncZipRes = await archiveService.exportArchiveZip({ scope: 'SEMESTER', semesterId: 1 });
    expect(asyncZipRes.mode).toBe('ASYNC');
    expect(asyncZipRes.jobId).toBe('job-async-42');
    expect(asyncZipRes.status).toBe('PENDING');
    expect(asyncZipRes.totalItems).toBe(35);
    // Must NOT trigger a blob download for ASYNC 202 JSON response
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(2);

    // 4. getArchiveExportJobs, getArchiveExportJob, deleteArchiveExportJob
    getSpy.mockResolvedValueOnce({ success: true, data: [{ id: 'job-async-42', status: 'COMPLETED' }] });
    const jobsRes = await archiveService.getArchiveExportJobs({ mine: true });
    expect(getSpy).toHaveBeenCalledWith('/archives/export-jobs', { params: { mine: true } });
    expect(jobsRes.data).toHaveLength(1);

    getSpy.mockResolvedValueOnce({ success: true, data: { id: 'job-async-42', status: 'COMPLETED', downloadUrl: '/api/assets/zip-1/download' } });
    const jobRes = await archiveService.getArchiveExportJob('job-async-42');
    expect(getSpy).toHaveBeenCalledWith('/archives/export-jobs/job-async-42');
    expect(jobRes.data.id).toBe('job-async-42');

    const deleteSpy = vi.spyOn(api, 'delete').mockResolvedValueOnce({ success: true, data: { status: 'DELETED' } });
    const delRes = await archiveService.deleteArchiveExportJob('job-async-42');
    expect(deleteSpy).toHaveBeenCalledWith('/archives/export-jobs/job-async-42');
    expect(delRes.success).toBe(true);
});
