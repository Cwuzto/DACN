import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Badge,
    Button,
    Drawer,
    Empty,
    Input,
    Modal,
    Select,
    Space,
    Table,
    Tag,
    Tooltip,
    message,
} from 'antd';
import {
    BellOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    DeleteOutlined,
    DownloadOutlined,
    EyeOutlined,
    FileExcelOutlined,
    FileZipOutlined,
    HistoryOutlined,
    ReloadOutlined,
    SearchOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { useArchives } from '../../queries/oversightQueries';
import archiveService from '../../services/archiveService';
import { formatMentorDisplayName } from '../../utils/academicTitle';
import { openSafeExternalUrl } from '../../utils/portalSafety';
import QueryPanel from '../common/QueryPanel';
import ArchiveDetailDrawer from './ArchiveDetailDrawer';
import ArchiveBulkExportModal from './ArchiveBulkExportModal';
import {
    ARCHIVE_FILTER_STATUS_OPTIONS,
    ARCHIVE_STATUS_TAG_MAP,
    REQUIRED_DOC_SLOTS,
    resolveArchiveStatusKey,
} from './archiveConstants';

const EMPTY_LIST = [];

const getJobStatusTag = (status) => {
    switch (status) {
        case 'COMPLETED':
            return <Tag color="success">Sẵn sàng tải</Tag>;
        case 'RUNNING':
            return <Tag color="processing">Đang xử lý</Tag>;
        case 'PENDING':
            return <Tag color="default">Đang chờ</Tag>;
        case 'FAILED':
            return <Tag color="error">Thất bại</Tag>;
        case 'EXPIRED':
            return <Tag color="warning">Đã hết hạn</Tag>;
        default:
            return <Tag>{status || 'Không rõ'}</Tag>;
    }
};

export default function ArchiveRepositoryTab({
    semesterId = null,
    councils = EMPTY_LIST,
    permissions = {},
    semesters = EMPTY_LIST,
    onSemesterChange,
    onOpenAiCrossCheck,
    onOpenCertificate,
}) {
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const canExport = permissions?.canExport !== false;
    const canRemind = Boolean(
        permissions?.canReviewAcademicAffairs
        || permissions?.canManageArchiveWindow
        || permissions?.canManageWindow
        || permissions?.canSignCertificate
        || permissions?.canBulkRemind,
    );

    const [councilFilter, setCouncilFilter] = useState(null);
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [searchInput, setSearchInput] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(20);
    const [selectedRowKeys, setSelectedRowKeys] = useState([]);

    const [drawerRegistrationId, setDrawerRegistrationId] = useState(null);
    const [bulkModalOpen, setBulkModalOpen] = useState(false);
    const [bulkDefaultScope, setBulkDefaultScope] = useState('SEMESTER');
    const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);

    const [exportingExcel, setExportingExcel] = useState(false);
    const [singleZipLoadingId, setSingleZipLoadingId] = useState(null);
    const [remindModalOpen, setRemindModalOpen] = useState(false);
    const [remindMessage, setRemindMessage] = useState('');
    const [reminding, setReminding] = useState(false);
    const [retryingJobId, setRetryingJobId] = useState(null);

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchInput.trim());
            setPage(1);
        }, 180);
        return () => clearTimeout(timer);
    }, [searchInput]);

    useEffect(() => {
        setPage(1);
        setSelectedRowKeys([]);
    }, [semesterId, councilFilter, statusFilter]);

    const archiveParams = useMemo(() => ({
        semesterId: semesterId || undefined,
        councilId: councilFilter || undefined,
        status: statusFilter !== 'ALL' ? statusFilter : undefined,
        search: debouncedSearch || undefined,
        includeUnsubmitted: true,
        page,
        limit: pageSize,
    }), [semesterId, councilFilter, statusFilter, debouncedSearch, page, pageSize]);

    const archivesQuery = useArchives(scope, archiveParams, true);
    const responseData = archivesQuery.data || {};
    const rows = Array.isArray(responseData.items)
        ? responseData.items
        : (Array.isArray(responseData) ? responseData : EMPTY_LIST);
    const totalCount = responseData.total ?? rows.length;
    const summaryStats = responseData.summaryStats || {};

    const exportJobsQuery = useQuery({
        queryKey: [...scope, 'oversight', 'archive-export-jobs'],
        queryFn: async () => {
            const res = await archiveService.getArchiveExportJobs({ mine: true, limit: 20 });
            return Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
        },
        enabled: canExport,
        staleTime: 10000,
    });
    const exportJobs = exportJobsQuery.data || EMPTY_LIST;
    const activeOrReadyJobsCount = useMemo(
        () => exportJobs.filter((job) => ['PENDING', 'RUNNING', 'COMPLETED'].includes(job.status)).length,
        [exportJobs],
    );

    const councilOptions = useMemo(() => {
        const map = new Map();
        (Array.isArray(councils) ? councils : []).forEach((c) => {
            if (c?.id && !map.has(c.id)) {
                map.set(c.id, { value: c.id, label: c.name || `Hội đồng #${c.id}` });
            }
        });
        rows.forEach((row) => {
            const c = row.defenseCouncil;
            if (c?.id && !map.has(c.id)) {
                map.set(c.id, { value: c.id, label: c.name || `Hội đồng #${c.id}` });
            }
        });
        return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, 'vi'));
    }, [councils, rows]);

    const pendingApprovalCount =
        (summaryStats.pendingMentor ?? 0)
        + (summaryStats.pendingAcademicAffairs ?? 0)
        + (summaryStats.pendingSignature ?? 0);
    const incompleteOrOverdueCount =
        (summaryStats.incomplete ?? 0) + (summaryStats.revisionRequired ?? 0);

    const kpiCards = [
        {
            key: 'ALL',
            label: 'Tổng đạt bảo vệ',
            value: summaryStats.totalEligible ?? totalCount ?? 0,
            active: statusFilter === 'ALL',
            onSelect: () => setStatusFilter('ALL'),
            accentClass: 'text-slate-900',
        },
        {
            key: 'COMPLETED',
            label: 'Hoàn tất lưu chiểu',
            value: summaryStats.completed ?? 0,
            active: statusFilter === 'COMPLETED',
            onSelect: () => setStatusFilter('COMPLETED'),
            accentClass: 'text-emerald-700',
        },
        {
            key: 'PENDING_REVIEW',
            label: 'Chờ duyệt',
            value: pendingApprovalCount,
            active: ['SUBMITTED', 'MENTOR_APPROVED', 'ACADEMIC_AFFAIRS_APPROVED', 'PENDING_INSTITUTE_SIGNATURE'].includes(statusFilter),
            onSelect: () => setStatusFilter('SUBMITTED'),
            accentClass: 'text-blue-700',
        },
        {
            key: 'NOT_SUBMITTED',
            label: 'Chưa nộp',
            value: summaryStats.notSubmitted ?? 0,
            active: statusFilter === 'NOT_SUBMITTED',
            onSelect: () => setStatusFilter('NOT_SUBMITTED'),
            accentClass: 'text-slate-700',
        },
        {
            key: 'INCOMPLETE',
            label: 'Nộp thiếu / Quá hạn',
            value: incompleteOrOverdueCount,
            active: ['PARTIAL', 'ARCHIVE_INCOMPLETE', 'REVISION_REQUIRED'].includes(statusFilter),
            onSelect: () => setStatusFilter('PARTIAL'),
            accentClass: 'text-amber-700',
        },
    ];

    const selectedRecord = useMemo(
        () => rows.find((item) => item.registrationId === drawerRegistrationId) || null,
        [rows, drawerRegistrationId],
    );

    const selectedCouncilName = useMemo(
        () => councilOptions.find((opt) => opt.value === councilFilter)?.label || '',
        [councilOptions, councilFilter],
    );

    const handleExportExcel = async () => {
        setExportingExcel(true);
        try {
            await archiveService.exportArchiveExcel({
                semesterId: semesterId || undefined,
                councilId: councilFilter || undefined,
                status: statusFilter !== 'ALL' ? statusFilter : undefined,
                search: debouncedSearch || undefined,
                includeUnsubmitted: true,
            });
            message.success('Đã xuất file Excel danh mục lưu chiểu.');
        } catch (err) {
            message.error(err?.message || 'Không thể xuất danh mục lưu chiểu Excel.');
        } finally {
            setExportingExcel(false);
        }
    };

    const handleExportSingleZip = useCallback(async (record) => {
        const regId = record?.registrationId;
        if (!regId) return;
        setSingleZipLoadingId(regId);
        try {
            const res = await archiveService.exportArchiveZip({
                scope: 'SINGLE',
                registrationIds: [regId],
            });
            if (res?.mode === 'ASYNC') {
                message.info('Yêu cầu xuất gói ZIP đang được xử lý nền.');
                exportJobsQuery.refetch();
            } else {
                message.success('Đã tải xuống gói ZIP hồ sơ.');
            }
        } catch (err) {
            message.error(err?.message || 'Không thể tải gói ZIP hồ sơ.');
        } finally {
            setSingleZipLoadingId(null);
        }
    }, [exportJobsQuery]);

    const handleJobCreated = useCallback(() => {
        exportJobsQuery.refetch();
    }, [exportJobsQuery.refetch]);

    const openBulkExportModal = (scopeMode) => {
        setBulkDefaultScope(scopeMode);
        setBulkModalOpen(true);
    };

    const handleBulkRemindSubmit = async () => {
        setReminding(true);
        try {
            const res = await archiveService.bulkRemindArchives({
                semesterId: semesterId || undefined,
                councilId: councilFilter || undefined,
                registrationIds: selectedRowKeys.length > 0 ? selectedRowKeys : undefined,
                customMessage: remindMessage.trim() || undefined,
            });
            const count = res?.data?.remindedCount ?? res?.remindedCount ?? 0;
            message.success(`Đã gửi nhắc nộp lưu chiểu tới ${count} sinh viên.`);
            setRemindModalOpen(false);
            setRemindMessage('');
        } catch (err) {
            message.error(err?.message || 'Không thể gửi nhắc nộp hàng loạt.');
        } finally {
            setReminding(false);
        }
    };

    const handleRetryJob = async (jobId) => {
        setRetryingJobId(jobId);
        try {
            await archiveService.retryExportJob(jobId);
            message.success('Đã đưa tác vụ xuất gói ZIP vào hàng đợi chạy lại.');
            await exportJobsQuery.refetch();
        } catch (err) {
            message.error(err?.message || 'Không thể chạy lại tác vụ xuất gói ZIP.');
        } finally {
            setRetryingJobId(null);
        }
    };

    const handleDownloadJob = async (jobId) => {
        try {
            const res = await archiveService.getArchiveExportJob(jobId);
            const data = res?.data ?? res;
            if (data?.downloadUrl && openSafeExternalUrl(data.downloadUrl)) {
                return;
            }
            message.warning('Liên kết tải gói ZIP không khả dụng hoặc đã hết hạn.');
        } catch (err) {
            message.error(err?.message || 'Không thể tải gói ZIP từ lịch sử.');
        }
    };

    const handleDeleteJob = async (jobId) => {
        try {
            await archiveService.deleteArchiveExportJob(jobId);
            message.success('Đã xóa tác vụ xuất gói ZIP.');
            exportJobsQuery.refetch();
        } catch (err) {
            message.error(err?.message || 'Không thể xóa tác vụ xuất gói ZIP.');
        }
    };

    const columns = [
        {
            title: 'Sinh viên',
            key: 'student',
            width: 210,
            render: (_, record) => {
                const student = record.student || record.registration?.student || {};
                const classText = student.className || student.department || '';
                return (
                    <div className="space-y-0.5 min-w-0">
                        <div className="font-semibold text-slate-900 text-sm truncate">
                            {student.fullName || 'Chưa cập nhật'}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded">
                                {student.code || 'N/A'}
                            </span>
                            {classText && (
                                <span className="text-xs text-slate-600 truncate">
                                    {classText}
                                </span>
                            )}
                        </div>
                    </div>
                );
            },
        },
        {
            title: 'Hội đồng bảo vệ',
            key: 'council',
            width: 170,
            render: (_, record) => {
                const council = record.defenseCouncil;
                return council ? (
                    <div className="space-y-0.5">
                        <div className="text-xs font-semibold text-slate-800">{council.name}</div>
                        {council.defenseDate && (
                            <div className="text-[11px] text-slate-500 font-mono">
                                {dayjs(council.defenseDate).format('DD/MM/YYYY')}
                            </div>
                        )}
                    </div>
                ) : (
                    <span className="text-xs text-slate-500">Chưa phân hội đồng</span>
                );
            },
        },
        {
            title: 'Đề tài & GVHD',
            key: 'topic',
            width: 260,
            render: (_, record) => {
                const topicTitle = record.topic?.title || 'Chưa cập nhật';
                const mentor = record.mentor || record.registration?.topic?.mentor;
                return (
                    <div className="space-y-0.5 min-w-0">
                        <div className="text-xs font-semibold text-slate-900 line-clamp-2" title={topicTitle}>
                            {topicTitle}
                        </div>
                        <div className="text-xs text-slate-600">
                            GVHD: {formatMentorDisplayName(mentor)}
                        </div>
                    </div>
                );
            },
        },
        {
            title: 'Điểm',
            key: 'score',
            width: 86,
            align: 'center',
            render: (_, record) => {
                const score = record.defenseResult?.finalScore ?? record.registration?.defenseResult?.finalScore;
                return score !== null && score !== undefined ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-xs font-bold text-slate-900 tabular-nums">
                        {Number(score).toFixed(1)}
                    </span>
                ) : (
                    <span className="text-xs text-slate-500">—</span>
                );
            },
        },
        {
            title: '4 Thành phần tài liệu',
            key: 'documents',
            width: 250,
            render: (_, record) => {
                const docSummary = record.documentSummary || {};
                const slotPresence = {
                    REPORT_PDF: docSummary.hasPdf ?? Boolean(record.reportPdfFileUrl || record.reportFileUrl),
                    REPORT_WORD: docSummary.hasWord ?? Boolean(record.reportWordFileUrl),
                    SLIDE_PPTX: docSummary.hasSlide ?? Boolean(record.slideFileUrl),
                    DEMO_VIDEO: docSummary.hasVideo ?? Boolean(record.demoVideoUrl),
                };
                const hasSource = docSummary.hasSource ?? Boolean(record.sourceCodeUrl);

                return (
                    <div className="flex items-center gap-1 flex-nowrap whitespace-nowrap">
                        {REQUIRED_DOC_SLOTS.map((slot) => {
                            const present = Boolean(slotPresence[slot.key]);
                            return (
                                <span
                                    key={slot.key}
                                    className={`inline-flex items-center justify-center whitespace-nowrap px-2 py-0.5 rounded text-[11px] font-semibold border ${
                                        present
                                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                            : 'bg-slate-50 text-slate-500 border-slate-200'
                                    }`}
                                >
                                    {slot.shortLabel}
                                </span>
                            );
                        })}
                        {hasSource && (
                            <span className="inline-flex items-center justify-center whitespace-nowrap px-2 py-0.5 rounded text-[11px] font-semibold border bg-blue-50 text-blue-700 border-blue-200">
                                Repo
                            </span>
                        )}
                    </div>
                );
            },
        },
        {
            title: 'Tiến trình duyệt (3 tầng)',
            key: 'approvalProgress',
            width: 230,
            render: (_, record) => {
                const statusKey = resolveArchiveStatusKey(record);
                const statusCfg = ARCHIVE_STATUS_TAG_MAP[statusKey] || { label: statusKey, color: 'default' };
                const s1Done = record.mentorReviewStatus === 'APPROVED';
                const s2Done = record.academicAffairsReviewStatus === 'APPROVED';
                const s3Done = Boolean(
                    record.certificateNumber
                    || record.archive?.certificateSignedAt
                    || statusKey === 'COMPLETED',
                );

                const stages = [
                    { label: 'GVHD', done: s1Done },
                    { label: 'Giáo vụ', done: s2Done },
                    { label: 'Viện trưởng', done: s3Done },
                ];

                return (
                    <div className="space-y-1.5">
                        <Tag color={statusCfg.color} className="m-0 font-semibold text-[11px]">
                            {statusCfg.label}
                        </Tag>
                        <div className="flex items-center gap-1 flex-nowrap whitespace-nowrap">
                            {stages.map((st, idx) => (
                                <span key={st.label} className="inline-flex items-center gap-1">
                                    <span
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                            st.done
                                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                                : 'bg-slate-50 text-slate-600 border-slate-200'
                                        }`}
                                    >
                                        {st.done ? <CheckCircleOutlined /> : <ClockCircleOutlined />}
                                        <span>{st.label}</span>
                                    </span>
                                    {idx < stages.length - 1 && (
                                        <span className="text-slate-400 text-[10px]" aria-hidden="true">/</span>
                                    )}
                                </span>
                            ))}
                        </div>
                    </div>
                );
            },
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 195,
            align: 'right',
            render: (_, record) => (
                <Space size={6} className="whitespace-nowrap">
                    <Button
                        size="small"
                        icon={<EyeOutlined />}
                        onClick={() => setDrawerRegistrationId(record.registrationId)}
                    >
                        Xem chi tiết
                    </Button>
                    {canExport && (
                        <Button
                            size="small"
                            icon={<FileZipOutlined />}
                            loading={singleZipLoadingId === record.registrationId}
                            onClick={() => handleExportSingleZip(record)}
                        >
                            Tải ZIP
                        </Button>
                    )}
                </Space>
            ),
        },
    ];

    return (
        <div className="space-y-4 pt-2">
            {/* Row 1: 5 Compact KPI Reconciliation Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {kpiCards.map((card) => (
                    <button
                        key={card.key}
                        type="button"
                        aria-pressed={card.active}
                        onClick={card.onSelect}
                        className={`text-left rounded-xl border p-3.5 cursor-pointer transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1 ${
                            card.active
                                ? 'bg-blue-50/70 border-blue-600 ring-1 ring-blue-600 shadow-xs'
                                : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                    >
                        <div className="text-xs font-semibold text-slate-600 truncate">
                            {card.label}
                        </div>
                        <div className={`text-2xl font-bold mt-1 tabular-nums ${card.accentClass}`}>
                            {card.value}
                        </div>
                    </button>
                ))}
            </div>

            {/* Row 2: Single-line Responsive Filter & Action Toolbar */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                    <div className="flex flex-wrap lg:flex-nowrap items-center gap-2.5 flex-1 min-w-0">
                        <Input
                            aria-label="Tìm kiếm hồ sơ lưu chiểu"
                            placeholder="Tìm MSSV, họ tên, đề tài, GVHD..."
                            prefix={<SearchOutlined className="text-slate-500" />}
                            value={searchInput}
                            onChange={(e) => setSearchInput(e.target.value)}
                            allowClear
                            className="w-full sm:w-64 lg:flex-1 lg:min-w-[200px]"
                        />

                        <Select
                            aria-label="Hội đồng bảo vệ"
                            placeholder="Tất cả hội đồng"
                            allowClear
                            showSearch
                            optionFilterProp="label"
                            value={councilFilter}
                            onChange={(val) => setCouncilFilter(val || null)}
                            options={councilOptions}
                            className="w-full sm:w-52"
                        />

                        <Select
                            aria-label="Trạng thái đối soát"
                            value={statusFilter}
                            onChange={(val) => setStatusFilter(val || 'ALL')}
                            options={ARCHIVE_FILTER_STATUS_OPTIONS}
                            className="w-full sm:w-60"
                        />

                        {Array.isArray(semesters) && semesters.length > 0 && onSemesterChange && (
                            <Select
                                aria-label="Đợt đồ án"
                                placeholder="Tất cả học kỳ"
                                allowClear
                                value={semesterId}
                                onChange={(val) => onSemesterChange(val || null)}
                                options={semesters}
                                className="w-full sm:w-48"
                            />
                        )}
                    </div>

                    {(canExport || canRemind) && (
                        <div className="flex items-center gap-2 flex-wrap shrink-0">
                            {canRemind && (
                                <Button
                                    icon={<BellOutlined />}
                                    onClick={() => setRemindModalOpen(true)}
                                >
                                    Nhắc nộp hàng loạt
                                </Button>
                            )}
                            {canExport && (
                                <>
                                    <Button
                                        icon={<FileExcelOutlined />}
                                        loading={exportingExcel}
                                        onClick={handleExportExcel}
                                    >
                                        Xuất Excel danh mục
                                    </Button>
                                    <Button
                                        type="primary"
                                        icon={<FileZipOutlined />}
                                        onClick={() => openBulkExportModal(councilFilter ? 'COUNCIL' : 'SEMESTER')}
                                    >
                                        Tải chung ZIP
                                    </Button>
                                    <Badge count={activeOrReadyJobsCount} size="small" overflowCount={99}>
                                        <Button
                                            icon={<HistoryOutlined />}
                                            onClick={() => {
                                                setHistoryDrawerOpen(true);
                                                exportJobsQuery.refetch();
                                            }}
                                        >
                                            Lịch sử gói tải
                                        </Button>
                                    </Badge>
                                </>
                            )}
                        </div>
                    )}
                </div>

                {/* Sticky Bulk Action Bar */}
                {selectedRowKeys.length > 0 && (
                    <div className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/95 px-4 py-2.5 shadow-sm transition-all duration-200 motion-reduce:transition-none">
                        <span className="text-sm font-semibold text-blue-900 tabular-nums">
                            Đã chọn {selectedRowKeys.length} hồ sơ
                        </span>
                        <Space size={8}>
                            {canRemind && (
                                <Button
                                    size="small"
                                    icon={<BellOutlined />}
                                    onClick={() => setRemindModalOpen(true)}
                                >
                                    Nhắc nộp đã chọn
                                </Button>
                            )}
                            {canExport && (
                                <Button
                                    type="primary"
                                    size="small"
                                    icon={<DownloadOutlined />}
                                    onClick={() => openBulkExportModal('SELECTED')}
                                >
                                    Tải ZIP đã chọn
                                </Button>
                            )}
                            <Button
                                size="small"
                                onClick={() => setSelectedRowKeys([])}
                            >
                                Bỏ chọn
                            </Button>
                        </Space>
                    </div>
                )}

                {/* Reconciliation Table */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <QueryPanel query={archivesQuery} variant="table">
                        <Table
                            rowKey="registrationId"
                            columns={columns}
                            dataSource={rows}
                            rowSelection={{
                                selectedRowKeys,
                                onChange: (keys) => setSelectedRowKeys(keys),
                            }}
                            scroll={{ x: 'max-content' }}
                            size="middle"
                            pagination={{
                                current: page,
                                pageSize,
                                total: totalCount,
                                showSizeChanger: true,
                                showTotal: (t) => `Tổng ${t} hồ sơ đối soát`,
                                onChange: (nextPage, nextSize) => {
                                    setPage(nextPage);
                                    setPageSize(nextSize);
                                },
                            }}
                            locale={{
                                emptyText: (
                                    <Empty
                                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                                        description="Không có hồ sơ lưu chiểu nào phù hợp với bộ lọc hiện tại"
                                    />
                                ),
                            }}
                        />
                    </QueryPanel>
                </div>
            </div>

            {/* Detail Drawer */}
            <ArchiveDetailDrawer
                open={Boolean(drawerRegistrationId)}
                registrationId={drawerRegistrationId}
                archiveRecord={selectedRecord}
                permissions={permissions}
                onClose={() => setDrawerRegistrationId(null)}
                onMutated={() => archivesQuery.refetch()}
                onExportSingleZip={canExport ? handleExportSingleZip : undefined}
                onOpenAiCrossCheck={onOpenAiCrossCheck}
                onOpenCertificate={onOpenCertificate}
            />

            {/* Bulk ZIP Export Modal */}
            <ArchiveBulkExportModal
                open={bulkModalOpen}
                defaultScope={bulkDefaultScope}
                semesterId={semesterId}
                councilId={councilFilter}
                councilName={selectedCouncilName}
                selectedRegistrationIds={selectedRowKeys}
                estimatedTotalCount={totalCount}
                defaultStatusFilter={statusFilter}
                searchText={debouncedSearch}
                onClose={() => setBulkModalOpen(false)}
                onJobCreated={handleJobCreated}
            />

            {/* Bulk Remind Modal */}
            <Modal
                open={remindModalOpen}
                title="Nhắc nộp hồ sơ lưu chiểu hàng loạt"
                onCancel={() => !reminding && setRemindModalOpen(false)}
                onOk={handleBulkRemindSubmit}
                okText="Gửi thông báo nhắc"
                cancelText="Hủy"
                confirmLoading={reminding}
                destroyOnHidden
            >
                <div className="space-y-3 pt-1">
                    <div className="text-xs text-slate-600">
                        {selectedRowKeys.length > 0
                            ? `Hệ thống sẽ gửi thông báo nhắc tới ${selectedRowKeys.length} hồ sơ đang được chọn.`
                            : 'Hệ thống sẽ tự động lọc và gửi thông báo tới tất cả sinh viên có hồ sơ chưa nộp, nộp thiếu hoặc cần chỉnh sửa trong phạm vi đang xem.'}
                    </div>
                    <div>
                        <label htmlFor="bulk-remind-msg" className="block text-xs font-semibold text-slate-800 mb-1">
                            Nội dung lời nhắc tùy chọn (để trống sẽ dùng mẫu mặc định)
                        </label>
                        <Input.TextArea
                            id="bulk-remind-msg"
                            rows={3}
                            maxLength={500}
                            showCount
                            value={remindMessage}
                            onChange={(e) => setRemindMessage(e.target.value)}
                            placeholder="Ví dụ: Vui lòng hoàn thiện báo cáo PDF/Word và video demo trước 17h00 ngày..."
                        />
                    </div>
                </div>
            </Modal>

            {/* Export Jobs History Drawer */}
            <Drawer
                open={historyDrawerOpen}
                onClose={() => setHistoryDrawerOpen(false)}
                size={520}
                styles={{ wrapper: { maxWidth: '100vw' } }}
                title={
                    <div className="flex items-center justify-between gap-2 pr-4">
                        <span className="font-bold text-slate-900">Lịch sử gói tải ZIP</span>
                        <Button
                            size="small"
                            icon={<ReloadOutlined />}
                            loading={exportJobsQuery.isFetching}
                            onClick={() => exportJobsQuery.refetch()}
                        >
                            Làm mới
                        </Button>
                    </div>
                }
                destroyOnHidden
            >
                {exportJobs.length === 0 ? (
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description="Chưa có tác vụ xuất gói ZIP nền nào."
                    />
                ) : (
                    <div className="space-y-3">
                        {exportJobs.map((job) => (
                            <div
                                key={job.id}
                                className="bg-[#FAFAFA] border border-slate-200 rounded-xl p-3.5 space-y-2"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <Tag color="blue" className="m-0 font-mono text-[11px]">
                                            {job.scope || 'SEMESTER'}
                                        </Tag>
                                        {getJobStatusTag(job.status)}
                                    </div>
                                    <span className="text-xs font-mono text-slate-600 tabular-nums">
                                        {job.processedItems ?? 0} / {job.totalItems ?? 0} hồ sơ
                                    </span>
                                </div>

                                <div className="text-xs text-slate-600 space-y-0.5">
                                    <div>
                                        Tạo lúc: <span className="font-mono">{job.createdAt ? dayjs(job.createdAt).format('DD/MM/YYYY HH:mm') : '—'}</span>
                                    </div>
                                    {job.expiresAt && (
                                        <div>
                                            Hết hạn: <span className="font-mono">{dayjs(job.expiresAt).format('DD/MM/YYYY HH:mm')}</span>
                                        </div>
                                    )}
                                    {job.errorMessage && (
                                        <div className="text-rose-700">{job.errorMessage}</div>
                                    )}
                                </div>

                                <div className="flex items-center justify-end gap-2 pt-1">
                                    {job.status === 'FAILED' && (
                                        <Button
                                            size="small"
                                            type="primary"
                                            ghost
                                            icon={<ReloadOutlined />}
                                            loading={retryingJobId === job.id}
                                            onClick={() => handleRetryJob(job.id)}
                                        >
                                            Thử lại
                                        </Button>
                                    )}
                                    {job.status === 'COMPLETED' && (
                                        <Tooltip title="Tải xuống gói ZIP đã đóng gói">
                                            <Button
                                                size="small"
                                                type="primary"
                                                icon={<DownloadOutlined />}
                                                onClick={() => handleDownloadJob(job.id)}
                                            >
                                                Tải xuống ZIP
                                            </Button>
                                        </Tooltip>
                                    )}
                                    <Button
                                        size="small"
                                        danger
                                        icon={<DeleteOutlined />}
                                        onClick={() => handleDeleteJob(job.id)}
                                    >
                                        Xóa
                                    </Button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </Drawer>
        </div>
    );
}
