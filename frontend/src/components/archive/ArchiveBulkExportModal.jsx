import { useEffect, useRef, useState } from 'react';
import {
    Alert,
    Button,
    Checkbox,
    Modal,
    Progress,
    Radio,
    Space,
    Tag,
    message,
} from 'antd';
import {
    CheckCircleOutlined,
    DownloadOutlined,
    FileZipOutlined,
    LoadingOutlined,
} from '@ant-design/icons';
import archiveService from '../../services/archiveService';
import { openSafeExternalUrl } from '../../utils/portalSafety';
import {
    DEFAULT_EXPORT_DOCUMENT_TYPES,
    EXPORT_DOCUMENT_TYPE_OPTIONS,
} from './archiveConstants';

const POLL_INTERVAL_MS = 3000;

export default function ArchiveBulkExportModal({
    open,
    defaultScope,
    semesterId = null,
    councilId = null,
    selectedRegistrationIds = [],
    estimatedTotalCount = null,
    councilName = '',
    onClose,
    onJobCreated,
}) {
    const resolvedDefaultScope = defaultScope
        || (selectedRegistrationIds.length > 0 ? 'SELECTED' : councilId ? 'COUNCIL' : 'SEMESTER');

    const [scope, setScope] = useState(resolvedDefaultScope);
    const [documentTypes, setDocumentTypes] = useState(DEFAULT_EXPORT_DOCUMENT_TYPES);
    const [includeManifestExcel, setIncludeManifestExcel] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [errorMessage, setErrorMessage] = useState('');
    const [asyncJob, setAsyncJob] = useState(null);

    const intervalRef = useRef(null);
    const pollingRef = useRef(false);

    const stopPolling = () => {
        if (intervalRef.current) {
            clearInterval(intervalRef.current);
            intervalRef.current = null;
        }
        pollingRef.current = false;
    };

    useEffect(() => {
        if (open) {
            setScope(
                defaultScope
                || (selectedRegistrationIds.length > 0 ? 'SELECTED' : councilId ? 'COUNCIL' : 'SEMESTER'),
            );
            setDocumentTypes(DEFAULT_EXPORT_DOCUMENT_TYPES);
            setIncludeManifestExcel(true);
            setErrorMessage('');
            setAsyncJob(null);
            setSubmitting(false);
        } else {
            stopPolling();
        }
        return () => stopPolling();
    }, [open, defaultScope, councilId, selectedRegistrationIds.length]);

    useEffect(() => {
        const jobId = asyncJob?.jobId || asyncJob?.id;
        const jobStatus = asyncJob?.status;
        if (!open || !jobId || ['COMPLETED', 'FAILED', 'EXPIRED'].includes(jobStatus)) {
            stopPolling();
            return undefined;
        }

        stopPolling();
        intervalRef.current = setInterval(async () => {
            if (pollingRef.current) return;
            pollingRef.current = true;
            try {
                const res = await archiveService.getArchiveExportJob(jobId);
                const jobData = res?.data ?? res;
                if (jobData) {
                    setAsyncJob((prev) => ({ ...prev, ...jobData, jobId: jobData.id || jobId }));
                    if (['COMPLETED', 'FAILED', 'EXPIRED'].includes(jobData.status)) {
                        stopPolling();
                        onJobCreated?.(jobData);
                    }
                }
            } catch (err) {
                setErrorMessage(err?.message || 'Không thể kiểm tra tiến độ đóng gói ZIP.');
                stopPolling();
            } finally {
                pollingRef.current = false;
            }
        }, POLL_INTERVAL_MS);

        return () => stopPolling();
    }, [open, asyncJob?.jobId, asyncJob?.id, asyncJob?.status, onJobCreated]);

    const handleStartExport = async () => {
        if (!documentTypes.length) {
            setErrorMessage('Vui lòng chọn ít nhất một loại tài liệu để xuất gói ZIP.');
            return;
        }
        setErrorMessage('');
        setSubmitting(true);
        try {
            const payload = {
                scope,
                semesterId: semesterId || undefined,
                councilId: scope === 'COUNCIL' ? councilId : undefined,
                registrationIds: scope === 'SELECTED' ? selectedRegistrationIds : undefined,
                documentTypes,
                includeManifestExcel,
            };
            const res = await archiveService.exportArchiveZip(payload);
            if (res?.mode === 'ASYNC') {
                const nextJob = {
                    jobId: res.jobId || res.id,
                    status: res.status || 'PENDING',
                    processedItems: res.processedItems ?? 0,
                    totalItems: res.totalItems ?? 0,
                    downloadUrl: res.downloadUrl || null,
                };
                setAsyncJob(nextJob);
                onJobCreated?.(nextJob);
            } else {
                message.success('Đã tải xuống gói ZIP hồ sơ lưu chiểu.');
                onClose?.();
            }
        } catch (err) {
            setErrorMessage(err?.message || 'Không thể xuất gói ZIP hồ sơ lưu chiểu.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleDownloadAsyncResult = () => {
        if (asyncJob?.downloadUrl && openSafeExternalUrl(asyncJob.downloadUrl)) {
            return;
        }
        message.warning('Liên kết tải xuống chưa sẵn sàng hoặc không hợp lệ.');
    };

    const totalItems = asyncJob?.totalItems || 0;
    const processedItems = asyncJob?.processedItems || 0;
    const progressPercent = totalItems > 0
        ? Math.min(100, Math.round((processedItems / totalItems) * 100))
        : (asyncJob?.status === 'COMPLETED' ? 100 : 0);

    const estimatedDisplay = (() => {
        if (scope === 'SELECTED') return `${selectedRegistrationIds.length} hồ sơ đã chọn`;
        if (scope === 'COUNCIL') return councilName ? `Hội đồng ${councilName}` : 'Theo hội đồng đang chọn';
        return estimatedTotalCount !== null ? `Ước tính ${estimatedTotalCount} hồ sơ trong học kỳ` : 'Toàn bộ hồ sơ học kỳ';
    })();

    return (
        <Modal
            open={open}
            onCancel={() => !submitting && onClose?.()}
            width={640}
            styles={{ wrapper: { maxWidth: '100vw' } }}
            title={
                <div className="flex items-center gap-2 text-slate-900 font-bold">
                    <FileZipOutlined className="text-blue-600" />
                    <span>Xuất gói ZIP Hồ sơ Lưu chiểu</span>
                </div>
            }
            destroyOnHidden
            footer={
                asyncJob ? (
                    <Space>
                        {asyncJob.status === 'COMPLETED' ? (
                            <>
                                <Button onClick={onClose}>Đóng</Button>
                                <Button
                                    type="primary"
                                    icon={<DownloadOutlined />}
                                    onClick={handleDownloadAsyncResult}
                                >
                                    Tải gói ZIP ngay
                                </Button>
                            </>
                        ) : (
                            <Button onClick={onClose}>
                                Đóng (chạy nền)
                            </Button>
                        )}
                    </Space>
                ) : (
                    <Space>
                        <Button disabled={submitting} onClick={onClose}>
                            Hủy
                        </Button>
                        <Button
                            type="primary"
                            icon={<FileZipOutlined />}
                            loading={submitting}
                            onClick={handleStartExport}
                        >
                            Bắt đầu xuất gói ZIP
                        </Button>
                    </Space>
                )
            }
        >
            <div className="space-y-4 pt-2">
                {errorMessage && (
                    <Alert
                        type="error"
                        showIcon
                        title="Không thể xuất gói ZIP"
                        description={errorMessage}
                    />
                )}

                {!asyncJob ? (
                    <>
                        <Alert
                            type="info"
                            showIcon
                            title="Cơ chế đóng gói 2 chế độ"
                            description="Tối đa 25 hồ sơ sẽ đóng gói và tải trực tiếp ngay. Trên 25 hồ sơ sẽ tự động chuyển sang đóng gói nền và thông báo khi hoàn tất (tối đa 3 yêu cầu/ngày)."
                        />

                        <div className="bg-[#FAFAFA] border border-slate-200 rounded-xl p-3.5 space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                                    Phạm vi xuất dữ liệu
                                </span>
                                <Tag color="blue" className="m-0 font-medium">
                                    {estimatedDisplay}
                                </Tag>
                            </div>
                            <Radio.Group
                                value={scope}
                                onChange={(e) => setScope(e.target.value)}
                                className="flex flex-col gap-2"
                            >
                                {selectedRegistrationIds.length > 0 && (
                                    <Radio value="SELECTED">
                                        Các hồ sơ đã chọn ({selectedRegistrationIds.length} hồ sơ)
                                    </Radio>
                                )}
                                {councilId && (
                                    <Radio value="COUNCIL">
                                        Hội đồng bảo vệ {councilName ? `(${councilName})` : `#${councilId}`}
                                    </Radio>
                                )}
                                <Radio value="SEMESTER">
                                    Toàn bộ học kỳ hiện tại
                                </Radio>
                            </Radio.Group>
                        </div>

                        <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                            <div className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                                Thành phần tài liệu đóng gói
                            </div>
                            <Checkbox.Group
                                value={documentTypes}
                                onChange={setDocumentTypes}
                                className="grid grid-cols-1 sm:grid-cols-2 gap-2"
                                options={EXPORT_DOCUMENT_TYPE_OPTIONS}
                            />
                            <div className="pt-2 border-t border-slate-100">
                                <Checkbox
                                    checked={includeManifestExcel}
                                    onChange={(e) => setIncludeManifestExcel(e.target.checked)}
                                >
                                    Kèm file Excel danh mục lưu chiểu (DanhMucLuuChieu.xlsx)
                                </Checkbox>
                            </div>
                        </div>
                    </>
                ) : (
                    <div className="bg-[#FAFAFA] border border-slate-200 rounded-xl p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 font-semibold text-slate-900 text-sm">
                                {asyncJob.status === 'COMPLETED' ? (
                                    <CheckCircleOutlined className="text-emerald-600" />
                                ) : (
                                    <LoadingOutlined className="text-blue-600" />
                                )}
                                <span>
                                    {asyncJob.status === 'COMPLETED'
                                        ? 'Gói ZIP đã đóng gói hoàn tất'
                                        : asyncJob.status === 'FAILED'
                                            ? 'Đóng gói nền thất bại'
                                            : 'Đang đóng gói hồ sơ lưu chiểu nền...'}
                                </span>
                            </div>
                            <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
                                {processedItems} / {totalItems} hồ sơ
                            </span>
                        </div>

                        <Progress
                            percent={progressPercent}
                            status={
                                asyncJob.status === 'FAILED'
                                    ? 'exception'
                                    : asyncJob.status === 'COMPLETED'
                                        ? 'success'
                                        : 'active'
                            }
                        />

                        {asyncJob.status === 'FAILED' && asyncJob.errorMessage && (
                            <Alert
                                type="error"
                                showIcon
                                title="Lỗi xử lý gói ZIP"
                                description={asyncJob.errorMessage}
                            />
                        )}
                    </div>
                )}
            </div>
        </Modal>
    );
}

