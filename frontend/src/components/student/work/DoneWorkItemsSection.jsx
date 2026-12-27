import React, { useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Button,
    Descriptions,
    Empty,
    Modal,
    Spin,
    Tag,
    Typography,
    message,
} from 'antd';
import {
    CheckCircleFilled,
    DownloadOutlined,
    ExportOutlined,
    EyeOutlined,
    FileOutlined,
    FilePdfOutlined,
    FileWordOutlined,
    FileZipOutlined,
    FolderOpenOutlined,
    HistoryOutlined,
    LeftOutlined,
    PrinterOutlined,
    RightOutlined,
    VideoCameraOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { getAssetDownloadUrl } from '../../../services/resumableUploadService';
import registrationService from '../../../services/registrationService';
import BMSubmissionViewer from '../../forms/BMSubmissionViewer';
import AcademicFormPrintModal from '../../prints/AcademicFormPrintModal';
import ResponsiveTable from '../../common/ResponsiveTable';
import BM02PrintSheet from '../../prints/BM02PrintSheet';
import BM02APrintSheet from '../../prints/BM02APrintSheet';
import BM03PrintSheet from '../../prints/BM03PrintSheet';
import BM04PrintSheet from '../../prints/BM04PrintSheet';

const { Paragraph } = Typography;

const DOSSIER_DOC_LABELS = {
    REPORT_PDF: 'Báo cáo tốt nghiệp (PDF)',
    REPORT_WORD: 'Báo cáo tốt nghiệp (Word)',
    SLIDE: 'Slide thuyết trình',
    SOURCE_CODE: 'Mã nguồn (Source code)',
    DEMO_VIDEO: 'Video demo sản phẩm',
    PLAGIARISM_REPORT: 'Báo cáo kiểm tra đạo văn',
    OTHER: 'Tài liệu bổ sung',
};

const ARCHIVE_DOC_ORDER = [
    'REPORT_PDF',
    'REPORT_WORD',
    'SLIDE',
    'SOURCE_CODE',
    'DEMO_VIDEO',
    'PLAGIARISM_REPORT',
    'OTHER',
];

const formatDateTimeSafe = (value) => {
    if (!value) return '—';
    const parsed = dayjs(value);
    return parsed.isValid() ? parsed.format('DD/MM/YYYY HH:mm') : '—';
};

const isPdfFile = (file) => {
    if (!file) return false;
    if (file.documentType === 'REPORT_PDF') return true;
    const nameOrUrl = `${file.fileName || ''} ${file.fileUrl || ''}`.toLowerCase();
    return nameOrUrl.includes('.pdf');
};

const isImageFile = (file) => {
    if (!file) return false;
    const nameOrUrl = `${file.fileName || ''} ${file.fileUrl || ''}`.toLowerCase();
    return /\.(png|jpe?g|webp|gif)(\?|$)/i.test(nameOrUrl);
};

const getFileIcon = (file) => {
    if (!file) return <FileOutlined />;
    if (isPdfFile(file)) return <FilePdfOutlined className="text-rose-600" />;
    if (file.documentType === 'REPORT_WORD' || /\.(docx?)(\?|$)/i.test(file.fileName || '')) {
        return <FileWordOutlined className="text-blue-600" />;
    }
    if (file.documentType === 'SOURCE_CODE' || /\.(zip|rar|7z)(\?|$)/i.test(file.fileName || '')) {
        return <FileZipOutlined className="text-amber-600" />;
    }
    if (file.documentType === 'DEMO_VIDEO') {
        return <VideoCameraOutlined className="text-purple-600" />;
    }
    return <FileOutlined className="text-slate-600" />;
};

export default function DoneWorkItemsSection({
    doneItems = [],
    expandedDoneKey = null,
    registration = null,
    sources = {},
    formatDateTime = formatDateTimeSafe,
}) {
    const [detailModal, setDetailModal] = useState({
        open: false,
        item: null,
    });

    const [printModal, setPrintModal] = useState({
        open: false,
        loading: false,
        type: null,
        title: '',
        payload: null,
    });

    const [archiveModal, setArchiveModal] = useState({
        open: false,
        activeIndex: 0,
    });
    const [resolvedUrls, setResolvedUrls] = useState({});
    const [resolvingKey, setResolvingKey] = useState(null);

    const tasks = useMemo(() => (Array.isArray(sources?.tasks) ? sources.tasks : []), [sources?.tasks]);
    const outlineData = sources?.outlineData || null;
    const bm02aRequests = useMemo(
        () => (Array.isArray(sources?.bm02aRequests) ? sources.bm02aRequests : []),
        [sources?.bm02aRequests]
    );
    const bm03Record = sources?.bm03Record || null;
    const meetingLogs = useMemo(
        () => (Array.isArray(sources?.meetingLogs) ? sources.meetingLogs : []),
        [sources?.meetingLogs]
    );
    const checkpoints = useMemo(
        () => (Array.isArray(sources?.checkpoints) ? sources.checkpoints : []),
        [sources?.checkpoints]
    );
    const bm04Record = sources?.bm04Record || null;
    const archiveRecord = sources?.archive || null;
    const dossierRecord = sources?.dossier || null;

    const effectiveProgressMeetings = useMemo(() => {
        const fromRecord = Array.isArray(bm03Record?.meetings)
            ? bm03Record.meetings
            : Array.isArray(bm03Record?.meetingEntries)
                ? bm03Record.meetingEntries
                : [];
        const raw = fromRecord.length > 0 ? fromRecord : meetingLogs;
        return (raw || [])
            .filter((entry) => !entry?.supersededBy && !entry?.isSuperseded)
            .sort((a, b) => {
                const dateDiff = new Date(a?.meetingDate || 0) - new Date(b?.meetingDate || 0);
                if (dateDiff !== 0) return dateDiff;
                return (a?.id || 0) - (b?.id || 0);
            });
    }, [bm03Record, meetingLogs]);

    // Gom toàn bộ tệp hồ sơ lưu chiểu / báo cáo trước & sau bảo vệ thành 1 danh sách tuần tự
    const archiveFiles = useMemo(() => {
        const collected = [];
        const seenTypes = new Set();
        const dossierDocs = Array.isArray(dossierRecord?.documents) ? dossierRecord.documents : [];

        const sortedDocs = [...dossierDocs].sort((a, b) => {
            const idxA = ARCHIVE_DOC_ORDER.indexOf(a?.documentType || 'OTHER');
            const idxB = ARCHIVE_DOC_ORDER.indexOf(b?.documentType || 'OTHER');
            if (idxA !== idxB) {
                return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
            }
            return (b?.versionNumber || 1) - (a?.versionNumber || 1);
        });

        sortedDocs.forEach((doc, idx) => {
            if (!doc?.fileUrl && !doc?.assetId && !doc?.demoVideoExternalUrl) return;
            const docType = doc.documentType || 'OTHER';
            const dedupeKey = `${docType}-${doc.assetId || doc.fileUrl || idx}`;
            if (seenTypes.has(dedupeKey)) return;
            seenTypes.add(dedupeKey);

            collected.push({
                key: `dossier-${docType}-${doc.id || idx}`,
                documentType: docType,
                label: DOSSIER_DOC_LABELS[docType] || 'Tài liệu báo cáo đồ án',
                fileName: doc.fileName || (doc.demoVideoExternalUrl ? 'Liên kết video ngoài' : 'Tệp đính kèm'),
                versionLabel: doc.versionNumber ? `v${doc.versionNumber}` : 'v1',
                uploadedAt: doc.uploadedAt || null,
                assetId: doc.assetId || null,
                fileUrl: doc.fileUrl || null,
                externalUrl: doc.demoVideoExternalUrl || null,
                feedback: doc.academicAffairsFeedback || doc.advisorFeedback || '',
            });
        });

        // Fallback từ archiveRecord nếu dossierRecord chưa có đủ trường
        const fallbackFields = [
            {
                type: 'REPORT_PDF',
                url: archiveRecord?.reportPdfFileUrl || archiveRecord?.reportPdfUrl || archiveRecord?.finalReportUrl,
                name: 'Bao_cao_tot_nghiep.pdf',
            },
            {
                type: 'REPORT_WORD',
                url: archiveRecord?.reportWordFileUrl || archiveRecord?.reportWordUrl,
                name: 'Bao_cao_tot_nghiep.docx',
            },
            {
                type: 'SLIDE',
                url: archiveRecord?.slideFileUrl || archiveRecord?.slideUrl,
                name: 'Slide_thuyet_trinh.pdf',
            },
            {
                type: 'SOURCE_CODE',
                url: archiveRecord?.sourceCodeUrl,
                name: 'Ma_nguon_do_an.zip',
            },
            {
                type: 'DEMO_VIDEO',
                url: archiveRecord?.demoVideoUrl,
                name: 'Video_demo',
            },
        ];

        fallbackFields.forEach((entry, idx) => {
            if (!entry.url) return;
            const alreadyHasType = collected.some((f) => f.documentType === entry.type);
            if (alreadyHasType) return;
            collected.push({
                key: `archive-fallback-${entry.type}-${idx}`,
                documentType: entry.type,
                label: DOSSIER_DOC_LABELS[entry.type] || 'Tài liệu lưu chiểu',
                fileName: entry.name,
                versionLabel: archiveRecord?.versionNumber ? `v${archiveRecord.versionNumber}` : 'v1',
                uploadedAt: archiveRecord?.submittedAt || archiveRecord?.updatedAt || null,
                assetId: null,
                fileUrl: entry.url,
                externalUrl: entry.type === 'DEMO_VIDEO' ? entry.url : null,
                feedback: '',
            });
        });

        return collected;
    }, [dossierRecord, archiveRecord]);

    // Gom PRE_DEFENSE và SUBMIT_ARCHIVE thành 1 thẻ "Hồ sơ lưu chiểu & Tài liệu nộp"
    const groupedDoneItems = useMemo(() => {
        const archiveGroupItems = [];
        const regularItems = [];

        (doneItems || []).forEach((item) => {
            if (item.kind === 'PRE_DEFENSE' || item.kind === 'SUBMIT_ARCHIVE') {
                archiveGroupItems.push(item);
            } else {
                regularItems.push(item);
            }
        });

        if (archiveGroupItems.length === 0) {
            return regularItems;
        }

        const latestCompletedAt = archiveGroupItems
            .map((i) => i.completedAt)
            .filter(Boolean)
            .sort((a, b) => new Date(b) - new Date(a))[0] || null;

        const hasFinalArchive = archiveGroupItems.some((i) => i.kind === 'SUBMIT_ARCHIVE');
        const groupedCard = {
            id: 'done-archive-group',
            kind: 'ARCHIVE_GROUP',
            title: 'Hồ sơ lưu chiểu & Tài liệu nộp',
            description: hasFinalArchive
                ? `Đã hoàn tất lưu chiểu (${archiveFiles.length} tệp tài liệu). Nhấn Xem để duyệt lần lượt từng tệp đã nộp.`
                : `Đã hoàn tất nộp báo cáo trước bảo vệ (${archiveFiles.length} tệp tài liệu). Nhấn Xem để duyệt lần lượt từng tệp.`,
            completedAt: latestCompletedAt,
            fileCount: archiveFiles.length,
        };

        return [groupedCard, ...regularItems].sort((a, b) => {
            const timeA = a.completedAt ? new Date(a.completedAt).getTime() : 0;
            const timeB = b.completedAt ? new Date(b.completedAt).getTime() : 0;
            return timeB - timeA;
        });
    }, [doneItems, archiveFiles.length]);

    // Tự động lấy download URL cho file đang xem nếu chỉ có assetId
    const activeArchiveFile = archiveFiles[archiveModal.activeIndex] || null;
    useEffect(() => {
        if (!archiveModal.open || archiveFiles.length <= 1) return;
        const handleKeyDown = (event) => {
            if (event.key === 'ArrowLeft') {
                event.preventDefault();
                setArchiveModal((prev) => ({
                    ...prev,
                    activeIndex: Math.max(0, prev.activeIndex - 1),
                }));
            } else if (event.key === 'ArrowRight') {
                event.preventDefault();
                setArchiveModal((prev) => ({
                    ...prev,
                    activeIndex: Math.min(archiveFiles.length - 1, prev.activeIndex + 1),
                }));
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [archiveModal.open, archiveFiles.length]);

    useEffect(() => {
        if (!archiveModal.open || !activeArchiveFile) return;
        const fileKey = activeArchiveFile.key;
        if (resolvedUrls[fileKey] || activeArchiveFile.fileUrl || activeArchiveFile.externalUrl || !activeArchiveFile.assetId) {
            return;
        }

        let cancelled = false;
        setResolvingKey(fileKey);
        getAssetDownloadUrl(activeArchiveFile.assetId)
            .then((res) => {
                if (cancelled) return;
                const url = res?.downloadUrl || res?.url || null;
                if (url) {
                    setResolvedUrls((prev) => ({ ...prev, [fileKey]: url }));
                }
            })
            .catch(() => {
                // Giữ nguyên fallback nút mở/tải thủ công
            })
            .finally(() => {
                if (!cancelled) setResolvingKey(null);
            });

        return () => {
            cancelled = true;
        };
    }, [archiveModal.open, activeArchiveFile, resolvedUrls]);

    const handleOpenArchiveFileExternal = async (file) => {
        if (!file) return;
        const cached = resolvedUrls[file.key] || file.fileUrl || file.externalUrl || null;
        if (cached) {
            window.open(cached, '_blank', 'noopener,noreferrer');
            return;
        }
        if (!file.assetId) {
            message.warning('Tệp này chưa có đường dẫn tải xuống.');
            return;
        }
        try {
            setResolvingKey(file.key);
            const res = await getAssetDownloadUrl(file.assetId);
            const url = res?.downloadUrl || res?.url || null;
            if (url) {
                setResolvedUrls((prev) => ({ ...prev, [file.key]: url }));
                window.open(url, '_blank', 'noopener,noreferrer');
            } else {
                message.warning('Không thể lấy liên kết tải tệp.');
            }
        } catch (err) {
            message.error(err?.message || 'Không thể mở tệp đính kèm.');
        } finally {
            setResolvingKey(null);
        }
    };

    const buildDetailItem = (workItem) => {
        if (!workItem) return null;

        if (workItem.kind === 'BM01_INITIAL' || workItem.kind === 'BM01_RESUBMIT') {
            const outlineTasks = tasks.filter(
                (t) =>
                    t.taskType === 'BM01' ||
                    t.taskType === 'BM01_INITIAL_SUBMISSION' ||
                    t.taskType === 'BM01_RESUBMISSION'
            );
            const fromTasks = outlineTasks
                .flatMap((t) => (t.submissions || []).map((sub) => ({ ...sub, task: t, isBM01: true })))
                .sort((a, b) => dayjs(b.submittedAt || b.createdAt).valueOf() - dayjs(a.submittedAt || a.createdAt).valueOf());
            const fromApi = Array.isArray(outlineData?.submissions)
                ? outlineData.submissions.map((sub) => ({ ...sub, isBM01: true }))
                : [];
            const submissions = fromTasks.length > 0 ? fromTasks : fromApi;
            const latest = submissions[0] || outlineData?.latestSubmission || {
                id: outlineData?.id || 'outline-latest',
                fileName: outlineData?.fileName || 'De_cuong_de_tai_DATN.pdf',
                fileUrl: outlineData?.fileUrl || registration?.bm01PdfUrl || null,
                assetId: outlineData?.assetId || null,
                submittedAt: outlineData?.submittedAt || workItem.completedAt,
                feedback: outlineData?.feedback || outlineData?.reviewNote,
                content: outlineData?.content || null,
                isBM01: true,
            };

            return {
                kind: 'OUTLINE',
                formName: 'Đề cương đề tài ĐATN',
                viewerSubmission: latest,
                viewerSubmissions: submissions.length > 0 ? submissions : [latest],
                canPrintA4: false,
            };
        }

        if (workItem.kind === 'BM02') {
            const bm02Tasks = tasks.filter(
                (t) => t.taskType === 'BM02' || t.taskType === 'BM02_SUBMISSION'
            );
            const subs = bm02Tasks
                .flatMap((t) => (t.submissions || []).map((sub) => ({ ...sub, task: t, isBM01: false })))
                .sort((a, b) => dayjs(b.submittedAt || b.createdAt).valueOf() - dayjs(a.submittedAt || a.createdAt).valueOf());
            const latest = subs[0] || {
                id: `bm02-${registration?.id || 'latest'}`,
                fileName: 'Don_dang_ky_de_tai_DATN.pdf',
                fileUrl: registration?.bm02PdfUrl || null,
                submittedAt: registration?.bm02SubmittedAt || workItem.completedAt,
                content: registration?.bm02Content || null,
                isBM01: false,
            };

            return {
                kind: 'REGISTRATION_FORM',
                formName: 'Đơn đăng ký đề tài ĐATN',
                viewerSubmission: latest,
                viewerSubmissions: subs.length > 0 ? subs : [latest],
                canPrintA4: true,
                printPayload: { submission: latest },
            };
        }

        if (workItem.kind === 'BM02_A') {
            const req = bm02aRequests[0] || null;
            return {
                kind: 'TITLE_ADJUSTMENT',
                formName: 'Đơn xin điều chỉnh tên đề tài ĐATN',
                detailData: req,
                canPrintA4: Boolean(req),
                printPayload: { request: req },
            };
        }

        if (workItem.kind === 'BM03') {
            const finalized = Boolean(
                bm03Record?.finalSignedAt ||
                bm03Record?.isFinalized ||
                bm03Record?.advisorSignedAt ||
                bm03Record?.status === 'FINALIZED' ||
                bm03Record?.status === 'LOCKED' ||
                bm03Record?.status === 'SIGNED'
            );
            return {
                kind: 'PROGRESS_LOG',
                formName: 'Phiếu theo dõi tiến độ ĐATN',
                detailData: {
                    progressRecord: bm03Record,
                    meetingLogs: effectiveProgressMeetings,
                    checkpoints,
                },
                canPrintA4: finalized,
            };
        }

        if (workItem.kind === 'BM04') {
            return {
                kind: 'ADVISOR_EVALUATION',
                formName: 'Phiếu nhận xét của giảng viên hướng dẫn',
                detailData: {
                    evaluationRecord: bm04Record,
                },
                canPrintA4: Boolean(bm04Record),
            };
        }

        return {
            kind: 'GENERIC_DONE',
            formName: workItem.title,
            description: workItem.description,
            completedAt: workItem.completedAt,
            canPrintA4: false,
        };
    };

    const handleViewDoneItem = (workItem) => {
        if (workItem.kind === 'ARCHIVE_GROUP') {
            if (archiveFiles.length === 0) {
                message.info('Chưa tìm thấy tệp hồ sơ lưu chiểu nào để hiển thị.');
                return;
            }
            setArchiveModal({ open: true, activeIndex: 0 });
            return;
        }

        const detail = buildDetailItem(workItem);
        if (!detail) return;
        setDetailModal({ open: true, item: detail });
    };

    const handleOpenPrint = async (item) => {
        if (!item?.canPrintA4) return;

        if (item.kind === 'REGISTRATION_FORM') {
            const submission = item.printPayload?.submission;
            let verification = submission?.verification || registration?.bm02Verification || null;
            setPrintModal({
                open: true,
                loading: Boolean(submission?.id && !verification),
                type: 'REGISTRATION_FORM',
                title: 'Đơn đăng ký đề tài ĐATN',
                payload: { submission, verification },
            });
            if (submission?.id && !verification) {
                try {
                    const res = await registrationService.getBM02Verification(submission.id);
                    verification = res?.data || res || null;
                } catch {
                    // Fallback gracefully
                } finally {
                    setPrintModal((prev) => ({
                        ...prev,
                        loading: false,
                        payload: { submission, verification },
                    }));
                }
            }
            return;
        }

        if (item.kind === 'TITLE_ADJUSTMENT') {
            setPrintModal({
                open: true,
                loading: false,
                type: 'TITLE_ADJUSTMENT',
                title: 'Phiếu đề nghị điều chỉnh tên đề tài ĐATN',
                payload: { request: item.printPayload?.request || item.detailData },
            });
            return;
        }

        if (item.kind === 'PROGRESS_LOG') {
            setPrintModal({
                open: true,
                loading: false,
                type: 'PROGRESS_LOG',
                title: 'Phiếu theo dõi tiến độ',
                payload: {
                    meetingLogs: effectiveProgressMeetings,
                    checkpoints,
                    bm03Record,
                },
            });
            return;
        }

        if (item.kind === 'ADVISOR_EVALUATION') {
            setPrintModal({
                open: true,
                loading: false,
                type: 'ADVISOR_EVALUATION',
                title: 'Phiếu nhận xét',
                payload: { evaluation: item.detailData?.evaluationRecord || bm04Record || {} },
            });
        }
    };

    const activePreviewUrl = activeArchiveFile
        ? (resolvedUrls[activeArchiveFile.key] || activeArchiveFile.fileUrl || activeArchiveFile.externalUrl || null)
        : null;

    return (
        <section className="region-done" id="region-done">
            <div className="region-header">
                <h3 className="region-title done">
                    <HistoryOutlined /> Đã hoàn thành
                </h3>
                {groupedDoneItems.length > 0 && (
                    <Tag color="success">{groupedDoneItems.length} mục</Tag>
                )}
            </div>

            {groupedDoneItems.length > 0 ? (
                <div className="done-items-list">
                    {groupedDoneItems.map((item) => {
                        const isHighlighted = expandedDoneKey === item.id;
                        const isArchiveGroup = item.kind === 'ARCHIVE_GROUP';
                        return (
                            <div
                                key={item.id}
                                className={`done-item-card ${isHighlighted ? 'highlighted' : ''}`}
                            >
                                <div className="done-item-header">
                                    <h4 className="done-item-title">
                                        {isArchiveGroup ? (
                                            <FolderOpenOutlined style={{ color: '#0284c7' }} />
                                        ) : (
                                            <CheckCircleFilled style={{ color: '#16a34a' }} />
                                        )}
                                        <span>{item.title}</span>
                                    </h4>
                                    <div className="flex items-center gap-2 shrink-0">
                                        {isArchiveGroup && (
                                            <Tag color="blue" className="m-0">
                                                {item.fileCount} tệp
                                            </Tag>
                                        )}
                                        <Tag color="success" className="m-0">
                                            Đã hoàn thành
                                        </Tag>
                                    </div>
                                </div>

                                <p className="done-item-desc">{item.description}</p>

                                <div className="done-item-footer flex items-center justify-between gap-2">
                                    <span>
                                        {item.completedAt
                                            ? `Thời điểm: ${formatDateTime(item.completedAt)}`
                                            : 'Đã hoàn tất'}
                                    </span>
                                    <Button
                                        size="small"
                                        icon={<EyeOutlined />}
                                        onClick={() => handleViewDoneItem(item)}
                                        className="min-h-[40px] sm:min-h-0"
                                    >
                                        Xem
                                    </Button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            ) : (
                <div className="done-empty-note">
                    Chưa có mốc nào được ghi nhận hoàn thành.
                </div>
            )}

            {/* Modal xem chi tiết từng biểu mẫu đã nộp */}
            <Modal
                open={detailModal.open}
                centered
                onCancel={() => setDetailModal({ open: false, item: null })}
                title={detailModal.item?.formName || 'Chi tiết biểu mẫu'}
                width={detailModal.item?.kind === 'OUTLINE' || detailModal.item?.kind === 'REGISTRATION_FORM' ? 880 : 700}
                footer={[
                    detailModal.item?.canPrintA4 ? (
                        <Button
                            key="print"
                            type="primary"
                            icon={<PrinterOutlined />}
                            onClick={() => {
                                const target = detailModal.item;
                                setDetailModal({ open: false, item: null });
                                handleOpenPrint(target);
                            }}
                            className="min-h-[40px] sm:min-h-0"
                        >
                            In bản A4
                        </Button>
                    ) : null,
                    <Button
                        key="close"
                        onClick={() => setDetailModal({ open: false, item: null })}
                        className="min-h-[40px] sm:min-h-0"
                    >
                        Đóng
                    </Button>,
                ]}
                destroyOnHidden
            >
                {detailModal.item &&
                    (detailModal.item.kind === 'OUTLINE' || detailModal.item.kind === 'REGISTRATION_FORM') && (
                        <BMSubmissionViewer
                            submission={detailModal.item.viewerSubmission}
                            submissions={detailModal.item.viewerSubmissions}
                            isBM01={detailModal.item.kind === 'OUTLINE'}
                            showFeedback
                        />
                    )}

                {detailModal.item?.kind === 'TITLE_ADJUSTMENT' && (
                    <Descriptions bordered size="small" column={1}>
                        <Descriptions.Item label="Tên đề tài hiện tại">
                            {detailModal.item.detailData?.oldTitle ||
                                detailModal.item.detailData?.currentTitle ||
                                registration?.topic?.title ||
                                '—'}
                        </Descriptions.Item>
                        <Descriptions.Item label="Tên đề tài đề nghị điều chỉnh">
                            <span className="font-semibold text-slate-900">
                                {detailModal.item.detailData?.proposedTitle ||
                                    detailModal.item.detailData?.newTitle ||
                                    '—'}
                            </span>
                        </Descriptions.Item>
                        <Descriptions.Item label="Lý do điều chỉnh">
                            {detailModal.item.detailData?.reason || '—'}
                        </Descriptions.Item>
                        <Descriptions.Item label="Thời gian gửi">
                            {formatDateTimeSafe(detailModal.item.detailData?.createdAt)}
                        </Descriptions.Item>
                    </Descriptions>
                )}

                {detailModal.item?.kind === 'PROGRESS_LOG' && (
                    <div className="space-y-4">
                        <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }}>
                            <Descriptions.Item label="Số buổi hướng dẫn">
                                {detailModal.item.detailData?.meetingLogs?.length || 0} buổi
                            </Descriptions.Item>
                            <Descriptions.Item label="Số mốc kiểm tra">
                                {detailModal.item.detailData?.checkpoints?.length || 0} mốc
                            </Descriptions.Item>
                            <Descriptions.Item label="Đánh giá cuối kỳ" span={2}>
                                {detailModal.item.detailData?.progressRecord?.finalStageEvaluation?.comments ||
                                    detailModal.item.detailData?.progressRecord?.finalStageEvaluation?.decision ||
                                    'Đã hoàn tất theo dõi tiến độ'}
                            </Descriptions.Item>
                            <Descriptions.Item label="Nhận xét của GVHD" span={2}>
                                {detailModal.item.detailData?.progressRecord?.advisorComment || '—'}
                            </Descriptions.Item>
                        </Descriptions>
                        {Array.isArray(detailModal.item.detailData?.meetingLogs) &&
                            detailModal.item.detailData.meetingLogs.length > 0 && (
                                <ResponsiveTable
                                    size="small"
                                    rowKey={(r, idx) => r.id || `m-${idx}`}
                                    pagination={false}
                                    dataSource={detailModal.item.detailData.meetingLogs}
                                    mobileCardRender={(r, { index }) => {
                                        const isSigned = Boolean(r.advisorSignedAt || r.isLocked);
                                        return (
                                            <div className="space-y-2 text-xs">
                                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-bold text-slate-900">
                                                            Buổi {r.sessionNumber || index + 1}
                                                        </span>
                                                        <span className="text-slate-500 tabular-nums">
                                                            {r.meetingDate ? dayjs(r.meetingDate).format('DD/MM/YYYY') : '—'}
                                                        </span>
                                                    </div>
                                                    <Tag color={isSigned ? 'success' : 'warning'} className="m-0">
                                                        {isSigned ? 'Đã ký khóa' : 'Chưa ký'}
                                                    </Tag>
                                                </div>
                                                <div className="text-slate-800 whitespace-pre-wrap break-words">
                                                    {r.discussionContent || '—'}
                                                </div>
                                                {r.studentCompletedWork && (
                                                    <div className="text-slate-500 break-words">
                                                        Đã làm: {r.studentCompletedWork}
                                                    </div>
                                                )}
                                                {r.nextTasks && (
                                                    <div className="text-slate-500 break-words">
                                                        Tiếp theo: {r.nextTasks}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    }}
                                    columns={[
                                        {
                                            title: 'Buổi',
                                            key: 'idx',
                                            width: 72,
                                            render: (_, r, idx) => `Buổi ${r.sessionNumber || idx + 1}`,
                                        },
                                        {
                                            title: 'Ngày gặp',
                                            key: 'date',
                                            width: 105,
                                            render: (_, r) =>
                                                r.meetingDate ? dayjs(r.meetingDate).format('DD/MM/YYYY') : '—',
                                        },
                                        {
                                            title: 'Nội dung & Kết quả',
                                            key: 'content',
                                            render: (_, r) => (
                                                <div className="space-y-1 text-xs">
                                                    <div>{r.discussionContent || '—'}</div>
                                                    {r.studentCompletedWork && (
                                                        <div className="text-slate-500">
                                                            Đã làm: {r.studentCompletedWork}
                                                        </div>
                                                    )}
                                                    {r.nextTasks && (
                                                        <div className="text-slate-500">Tiếp theo: {r.nextTasks}</div>
                                                    )}
                                                </div>
                                            ),
                                        },
                                        {
                                            title: 'Trạng thái',
                                            key: 'signed',
                                            width: 100,
                                            render: (_, r) => (
                                                <Tag color={r.advisorSignedAt || r.isLocked ? 'success' : 'warning'}>
                                                    {r.advisorSignedAt || r.isLocked ? 'Đã ký khóa' : 'Chưa ký'}
                                                </Tag>
                                            ),
                                        },
                                    ]}
                                />
                            )}
                    </div>
                )}

                {detailModal.item?.kind === 'ADVISOR_EVALUATION' && (
                    <Descriptions bordered size="small" column={1}>
                        <Descriptions.Item label="Kết luận điều kiện bảo vệ">
                            {detailModal.item.detailData?.evaluationRecord?.defenseEligibility === 'ELIGIBLE' ||
                            detailModal.item.detailData?.evaluationRecord?.isEligibleForDefense === true
                                ? 'Đề nghị cho bảo vệ'
                                : detailModal.item.detailData?.evaluationRecord?.defenseEligibility === 'NOT_ELIGIBLE' ||
                                    detailModal.item.detailData?.evaluationRecord?.isEligibleForDefense === false
                                    ? 'Chưa đủ điều kiện bảo vệ'
                                    : 'Đã hoàn tất đánh giá'}
                        </Descriptions.Item>
                        <Descriptions.Item label="Nhận xét chung">
                            <Paragraph className="m-0 whitespace-pre-wrap">
                                {detailModal.item.detailData?.evaluationRecord?.generalComments ||
                                    detailModal.item.detailData?.evaluationRecord?.comments ||
                                    '—'}
                            </Paragraph>
                        </Descriptions.Item>
                        {detailModal.item.detailData?.evaluationRecord?.signedAt && (
                            <Descriptions.Item label="Thời điểm ký xác nhận">
                                {formatDateTimeSafe(detailModal.item.detailData.evaluationRecord.signedAt)}
                            </Descriptions.Item>
                        )}
                    </Descriptions>
                )}

                {detailModal.item?.kind === 'GENERIC_DONE' && (
                    <Alert
                        type="success"
                        showIcon
                        message={detailModal.item.formName}
                        description={
                            <div className="space-y-1 text-sm">
                                <div>{detailModal.item.description || 'Đã hoàn thành nhiệm vụ.'}</div>
                                {detailModal.item.completedAt && (
                                    <div className="text-slate-500">
                                        Thời điểm hoàn thành: {formatDateTimeSafe(detailModal.item.completedAt)}
                                    </div>
                                )}
                            </div>
                        }
                    />
                )}
            </Modal>

            {/* Modal xem lần lượt các tệp trong Hồ sơ lưu chiểu */}
            <Modal
                open={archiveModal.open}
                centered
                width={940}
                onCancel={() => setArchiveModal({ open: false, activeIndex: 0 })}
                title={
                    <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
                        <span className="inline-flex items-center gap-2 font-semibold text-slate-900">
                            <FolderOpenOutlined className="text-sky-600" />
                            <span>Hồ sơ lưu chiểu & Tài liệu đã nộp</span>
                        </span>
                        {archiveFiles.length > 0 && (
                            <Tag color="blue" className="m-0">
                                Tệp {archiveModal.activeIndex + 1} / {archiveFiles.length}
                            </Tag>
                        )}
                    </div>
                }
                footer={
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                            <Button
                                icon={<LeftOutlined />}
                                disabled={archiveModal.activeIndex <= 0}
                                onClick={() =>
                                    setArchiveModal((prev) => ({
                                        ...prev,
                                        activeIndex: Math.max(0, prev.activeIndex - 1),
                                    }))
                                }
                                className="min-h-[40px] sm:min-h-0"
                            >
                                Tệp trước
                            </Button>
                            <Button
                                icon={<RightOutlined />}
                                iconPosition="end"
                                disabled={archiveModal.activeIndex >= archiveFiles.length - 1}
                                onClick={() =>
                                    setArchiveModal((prev) => ({
                                        ...prev,
                                        activeIndex: Math.min(archiveFiles.length - 1, prev.activeIndex + 1),
                                    }))
                                }
                                className="min-h-[40px] sm:min-h-0"
                            >
                                Tệp tiếp theo
                            </Button>
                            {archiveFiles.length > 1 && (
                                <span className="hidden sm:inline text-xs text-slate-400 pl-1">
                                    Phím mũi tên Trái / Phải để chuyển nhanh
                                </span>
                            )}
                        </div>
                        <Button
                            onClick={() => setArchiveModal({ open: false, activeIndex: 0 })}
                            className="min-h-[40px] sm:min-h-0"
                        >
                            Đóng
                        </Button>
                    </div>
                }
                destroyOnHidden
            >
                {archiveFiles.length === 0 ? (
                    <Empty description="Chưa có tệp nào được nộp trong hồ sơ lưu chiểu." />
                ) : (
                    <div className="space-y-4">
                        {/* Thanh chọn nhanh từng tệp */}
                        <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                            {archiveFiles.map((file, idx) => {
                                const isActive = idx === archiveModal.activeIndex;
                                return (
                                    <button
                                        key={file.key}
                                        type="button"
                                        onClick={() => setArchiveModal((prev) => ({ ...prev, activeIndex: idx }))}
                                        className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                                            isActive
                                                ? 'border-sky-600 bg-sky-600 text-white shadow-sm'
                                                : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50'
                                        }`}
                                    >
                                        <span className={isActive ? 'text-white' : ''}>{getFileIcon(file)}</span>
                                        <span>
                                            {idx + 1}. {file.label}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>

                        {/* Thông tin tệp đang chọn */}
                        {activeArchiveFile && (
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
                                <div className="min-w-0 space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        {getFileIcon(activeArchiveFile)}
                                        <span className="font-semibold text-slate-900">
                                            {activeArchiveFile.label}
                                        </span>
                                        <Tag color="geekblue" className="m-0">
                                            {activeArchiveFile.versionLabel}
                                        </Tag>
                                    </div>
                                    <div className="truncate text-xs text-slate-500">
                                        {activeArchiveFile.fileName}
                                        {activeArchiveFile.uploadedAt
                                            ? ` • Nộp lúc ${formatDateTimeSafe(activeArchiveFile.uploadedAt)}`
                                            : ''}
                                    </div>
                                </div>
                                <Button
                                    type="primary"
                                    ghost
                                    icon={<DownloadOutlined />}
                                    loading={resolvingKey === activeArchiveFile.key}
                                    onClick={() => handleOpenArchiveFileExternal(activeArchiveFile)}
                                    className="min-h-[40px] sm:min-h-0 w-full sm:w-auto"
                                >
                                    Tải xuống / Mở
                                </Button>
                            </div>
                        )}

                        {/* Khung xem nội dung tệp */}
                        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                            {resolvingKey === activeArchiveFile?.key && !activePreviewUrl ? (
                                <div className="flex h-[72vh] sm:h-[75vh] min-h-[540px] items-center justify-center">
                                    <Spin description="Đang tải bản xem trước tệp..." />
                                </div>
                            ) : isPdfFile(activeArchiveFile) && activePreviewUrl ? (
                                <iframe
                                    title={activeArchiveFile.fileName}
                                    src={activePreviewUrl}
                                    className="h-[72vh] sm:h-[75vh] min-h-[540px] w-full border-0 bg-white"
                                />
                            ) : isImageFile(activeArchiveFile) && activePreviewUrl ? (
                                <div className="flex h-[72vh] sm:h-[75vh] min-h-[540px] items-center justify-center p-4">
                                    <img
                                        src={activePreviewUrl}
                                        alt={activeArchiveFile.fileName}
                                        className="max-h-full max-w-full rounded-lg object-contain shadow-sm"
                                    />
                                </div>
                            ) : (
                                <div className="flex h-[320px] flex-col items-center justify-center gap-3 p-6 text-center">
                                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-2xl shadow-sm ring-1 ring-slate-200">
                                        {getFileIcon(activeArchiveFile)}
                                    </div>
                                    <div className="space-y-1">
                                        <div className="text-sm font-semibold text-slate-800">
                                            {activeArchiveFile?.fileName}
                                        </div>
                                        <div className="max-w-md text-xs text-slate-500">
                                            Định dạng tệp này không hỗ trợ xem trực tiếp trên trình duyệt. Bạn có thể
                                            tải xuống hoặc mở ở tab mới để kiểm tra chi tiết.
                                        </div>
                                    </div>
                                    <Button
                                        type="primary"
                                        icon={<ExportOutlined />}
                                        loading={resolvingKey === activeArchiveFile?.key}
                                        onClick={() => handleOpenArchiveFileExternal(activeArchiveFile)}
                                    >
                                        Mở / Tải xuống tệp
                                    </Button>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </Modal>

            {/* Modal In bản A4 */}
            <AcademicFormPrintModal
                open={printModal.open}
                onClose={() =>
                    setPrintModal({ open: false, loading: false, type: null, title: '', payload: null })
                }
                title={printModal.title}
                documentCode="A4"
            >
                {printModal.loading ? (
                    <div className="py-12 text-center">
                        <Spin description="Đang tải dữ liệu xác thực bản in..." />
                    </div>
                ) : (
                    <>
                        {printModal.type === 'REGISTRATION_FORM' && (
                            <BM02PrintSheet
                                submission={printModal.payload?.submission}
                                verification={printModal.payload?.verification}
                                registration={registration}
                            />
                        )}
                        {printModal.type === 'TITLE_ADJUSTMENT' && (
                            <BM02APrintSheet
                                request={printModal.payload?.request || {}}
                                registration={registration}
                            />
                        )}
                        {printModal.type === 'PROGRESS_LOG' && (
                            <BM03PrintSheet
                                meetingLogs={printModal.payload?.meetingLogs || []}
                                checkpoints={printModal.payload?.checkpoints || []}
                                registration={registration}
                                bm03Record={printModal.payload?.bm03Record || null}
                            />
                        )}
                        {printModal.type === 'ADVISOR_EVALUATION' && (
                            <BM04PrintSheet
                                evaluation={printModal.payload?.evaluation || {}}
                                registration={registration}
                            />
                        )}
                    </>
                )}
            </AcademicFormPrintModal>
        </section>
    );
}

