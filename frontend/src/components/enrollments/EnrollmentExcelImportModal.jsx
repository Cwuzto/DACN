import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Modal, Select, Table, Tag, Typography, Upload, message } from 'antd';
import {
    CheckCircleOutlined,
    DownloadOutlined,
    FileExcelOutlined,
    InboxOutlined,
    UploadOutlined,
} from '@ant-design/icons';
import projectEnrollmentService from '../../services/projectEnrollmentService';

const { Dragger } = Upload;
const { Text } = Typography;

export default function EnrollmentExcelImportModal({
    open,
    onClose,
    semesterId,
    catalogs = [],
    defaultCatalogId = null,
    onSuccess,
}) {
    const [selectedCatalogId, setSelectedCatalogId] = useState(defaultCatalogId || null);
    const [fileList, setFileList] = useState([]);
    const [downloadingTemplate, setDownloadingTemplate] = useState(false);
    const [checking, setChecking] = useState(false);
    const [importing, setImporting] = useState(false);
    const [preview, setPreview] = useState(null);
    const [errorMessage, setErrorMessage] = useState(null);

    useEffect(() => {
        if (open) {
            setSelectedCatalogId(defaultCatalogId || (catalogs.length === 1 ? catalogs[0]?.id : null));
        } else {
            setFileList([]);
            setPreview(null);
            setErrorMessage(null);
            setChecking(false);
            setImporting(false);
        }
    }, [open, defaultCatalogId, catalogs]);

    const catalogOptions = useMemo(
        () =>
            (catalogs || []).map((c) => ({
                value: c.id,
                label: `${c.code} - ${c.name}`,
            })),
        [catalogs]
    );

    const activeFile = fileList[0]?.originFileObj || fileList[0] || null;

    const alreadyEnrolledCount = useMemo(() => {
        if (!Array.isArray(preview?.rows)) return 0;
        return preview.rows.filter((r) => r.alreadyEnrolled).length;
    }, [preview]);

    const handleDownloadTemplate = async () => {
        setDownloadingTemplate(true);
        try {
            await projectEnrollmentService.downloadEnrollmentTemplate();
            message.success('Đã tải file mẫu import sinh viên.');
        } catch (error) {
            message.error(error?.message || 'Không thể tải file mẫu Excel.');
        } finally {
            setDownloadingTemplate(false);
        }
    };

    const handleCheckData = async () => {
        if (!activeFile) {
            message.warning('Vui lòng chọn tệp Excel (.xlsx hoặc .xls) trước khi kiểm tra.');
            return;
        }
        setChecking(true);
        setErrorMessage(null);
        try {
            const res = await projectEnrollmentService.importEnrollmentsExcelFile({
                file: activeFile,
                semesterId,
                projectCatalogId: selectedCatalogId || undefined,
                dryRun: true,
            });
            setPreview(res?.data || null);
        } catch (error) {
            setPreview(null);
            const errText = error?.message || 'Không thể kiểm tra dữ liệu tệp Excel.';
            setErrorMessage(errText);
            message.error(errText);
        } finally {
            setChecking(false);
        }
    };

    const handleConfirmImport = async () => {
        if (!activeFile || !preview || Number(preview.validCount || 0) <= 0) return;
        setImporting(true);
        setErrorMessage(null);
        try {
            const res = await projectEnrollmentService.importEnrollmentsExcelFile({
                file: activeFile,
                semesterId,
                projectCatalogId: selectedCatalogId || undefined,
                dryRun: false,
            });
            const createdCount = Number(res?.data?.createdCount ?? 0);
            const updatedCount = Number(res?.data?.updatedCount ?? 0);
            const totalImported = createdCount + updatedCount;
            message.success(
                res?.message ||
                    `Đã import thành công ${totalImported} sinh viên (Thêm mới: ${createdCount}, Cập nhật: ${updatedCount}).`
            );
            onSuccess?.(res?.data);
            onClose?.();
        } catch (error) {
            const errText = error?.message || 'Không thể thực hiện import danh sách sinh viên.';
            setErrorMessage(errText);
            message.error(errText);
        } finally {
            setImporting(false);
        }
    };

    const columns = [
        {
            title: 'Dòng',
            dataIndex: 'rowNumber',
            key: 'rowNumber',
            width: 72,
            align: 'center',
            render: (num) => <span className="font-mono text-xs text-slate-600">{num}</span>,
        },
        {
            title: 'MSSV',
            dataIndex: 'studentCode',
            key: 'studentCode',
            width: 140,
            render: (code) => (
                <span className="font-mono text-xs font-semibold text-slate-900">
                    {code || '—'}
                </span>
            ),
        },
        {
            title: 'Họ tên',
            dataIndex: 'fullName',
            key: 'fullName',
            width: 180,
            render: (name) => <span className="text-xs text-slate-800">{name || '—'}</span>,
        },
        {
            title: 'Đồ án',
            dataIndex: 'projectCatalogCode',
            key: 'projectCatalogCode',
            width: 120,
            render: (code) =>
                code ? (
                    <Tag color="blue" className="m-0 text-[11px] font-medium">
                        {code}
                    </Tag>
                ) : (
                    <span className="text-xs text-slate-400">—</span>
                ),
        },
        {
            title: 'Trạng thái',
            key: 'status',
            width: 125,
            align: 'center',
            render: (_, row) => {
                if (!row.valid) {
                    return (
                        <Tag color="red" className="m-0 text-[11px] font-semibold">
                            Dòng lỗi
                        </Tag>
                    );
                }
                if (row.alreadyEnrolled) {
                    return (
                        <Tag color="blue" className="m-0 text-[11px] font-semibold">
                            Đã ghi danh
                        </Tag>
                    );
                }
                return (
                    <Tag color="green" className="m-0 text-[11px] font-semibold">
                        Hợp lệ
                    </Tag>
                );
            },
        },
        {
            title: 'Ghi chú',
            key: 'note',
            render: (_, row) => {
                if (Array.isArray(row.errors) && row.errors.length > 0) {
                    return (
                        <div className="text-xs text-rose-600 space-y-0.5">
                            {row.errors.map((err, i) => (
                                <div key={i}>{err}</div>
                            ))}
                        </div>
                    );
                }
                if (row.alreadyEnrolled) {
                    return (
                        <span className="text-xs text-sky-700">
                            Sinh viên đã có trong đợt (sẽ giữ/cập nhật trạng thái hiệu lực).
                        </span>
                    );
                }
                return <span className="text-xs text-emerald-700">Sẵn sàng import</span>;
            },
        },
    ];

    const canConfirmImport =
        Boolean(preview) && Number(preview.validCount || 0) > 0 && !checking && !importing;

    return (
        <Modal
            open={open}
            onCancel={onClose}
            width={880}
            destroyOnHidden
            title={
                <div className="flex items-center gap-2 pr-6">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                        <FileExcelOutlined />
                    </span>
                    <span className="font-bold text-slate-900">
                        Import Excel sinh viên đủ điều kiện dự đợt
                    </span>
                </div>
            }
            footer={
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                        icon={<DownloadOutlined />}
                        loading={downloadingTemplate}
                        disabled={checking || importing}
                        onClick={handleDownloadTemplate}
                    >
                        Tải file mẫu
                    </Button>
                    <div className="flex items-center gap-2">
                        <Button onClick={onClose} disabled={checking || importing}>
                            Đóng
                        </Button>
                        <Button
                            icon={<CheckCircleOutlined />}
                            loading={checking}
                            disabled={!activeFile || importing}
                            onClick={handleCheckData}
                        >
                            Kiểm tra dữ liệu
                        </Button>
                        <Button
                            type="primary"
                            icon={<UploadOutlined />}
                            loading={importing}
                            disabled={!canConfirmImport}
                            onClick={handleConfirmImport}
                        >
                            Xác nhận Import
                        </Button>
                    </div>
                </div>
            }
        >
            <div className="space-y-4 pt-2">
                {errorMessage && (
                    <Alert
                        type="error"
                        showIcon
                        message="Lỗi xử lý tệp Excel"
                        description={errorMessage}
                    />
                )}

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <label
                            htmlFor="enrollment-excel-default-catalog"
                            className="text-xs font-semibold text-slate-700 shrink-0 sm:w-[140px]"
                        >
                            Đồ án mặc định:
                        </label>
                        <Select
                            id="enrollment-excel-default-catalog"
                            className="w-full sm:max-w-[360px]"
                            allowClear
                            placeholder="Chọn đồ án mặc định (tùy chọn)"
                            options={catalogOptions}
                            value={selectedCatalogId}
                            disabled={checking || importing}
                            onChange={(val) => {
                                setSelectedCatalogId(val || null);
                                setPreview(null);
                            }}
                        />
                    </div>
                    <Text type="secondary" className="block text-xs">
                        Nếu file Excel từ Phòng Đào tạo chỉ có cột MSSV sẽ tự áp dụng đồ án và học kỳ đang chọn.
                    </Text>
                </div>

                <Dragger
                    accept=".xlsx,.xls"
                    maxCount={1}
                    fileList={fileList}
                    disabled={checking || importing}
                    beforeUpload={() => false}
                    onChange={({ fileList: nextList }) => {
                        setFileList(nextList.slice(-1));
                        setPreview(null);
                        setErrorMessage(null);
                    }}
                    onRemove={() => {
                        setFileList([]);
                        setPreview(null);
                        setErrorMessage(null);
                    }}
                >
                    <p className="ant-upload-drag-icon">
                        <InboxOutlined className="text-emerald-600" />
                    </p>
                    <p className="ant-upload-text text-sm font-semibold text-slate-800">
                        Kéo thả tệp Excel vào đây hoặc bấm để chọn tệp
                    </p>
                    <p className="ant-upload-hint text-xs text-slate-500">
                        Hỗ trợ định dạng .xlsx, .xls. Sau khi chọn tệp, bấm &ldquo;Kiểm tra dữ liệu&rdquo; để xem trước trước khi import.
                    </p>
                </Dragger>

                {preview && (
                    <div className="space-y-3">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                    Tổng dòng
                                </div>
                                <div className="text-xl font-bold text-slate-900 mt-0.5 tabular-nums">
                                    {preview.totalRows ?? 0}
                                </div>
                            </div>
                            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                                <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                                    Hợp lệ
                                </div>
                                <div className="text-xl font-bold text-emerald-800 mt-0.5 tabular-nums">
                                    {preview.validCount ?? 0}
                                </div>
                            </div>
                            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3">
                                <div className="text-[11px] font-semibold uppercase tracking-wide text-sky-700">
                                    Đã ghi danh
                                </div>
                                <div className="text-xl font-bold text-sky-800 mt-0.5 tabular-nums">
                                    {alreadyEnrolledCount}
                                </div>
                            </div>
                            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3">
                                <div className="text-[11px] font-semibold uppercase tracking-wide text-rose-700">
                                    Dòng lỗi
                                </div>
                                <div className="text-xl font-bold text-rose-800 mt-0.5 tabular-nums">
                                    {preview.invalidCount ?? 0}
                                </div>
                            </div>
                        </div>

                        <Table
                            rowKey={(row) => `${row.rowNumber}-${row.studentCode || 'empty'}`}
                            size="small"
                            columns={columns}
                            dataSource={Array.isArray(preview.rows) ? preview.rows : []}
                            pagination={{ pageSize: 8, showSizeChanger: true }}
                            scroll={{ x: 'max-content', y: 280 }}
                        />
                    </div>
                )}
            </div>
        </Modal>
    );
}
