import { useEffect, useMemo, useState, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Drawer, Dropdown, Empty, Popconfirm, Spin, Tag, Tooltip, message } from 'antd';
import {
    ArrowLeftOutlined,
    BulbOutlined,
    CloseOutlined,
    CopyOutlined,
    DownloadOutlined,
    EyeOutlined,
    FilePdfOutlined,
    FilePptOutlined,
    FileTextOutlined,
    FileWordOutlined,
    LockOutlined,
    MoreOutlined,
    PlayCircleOutlined,
    PrinterOutlined,
    QuestionCircleOutlined,
    SafetyCertificateOutlined,
    SaveOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import evaluationService from '../../services/evaluationService';
import archiveService from '../../services/archiveService';
import aiService from '../../services/aiService';
import { getAssetDownloadUrl } from '../../services/resumableUploadService';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { useScoreSheet, useScoreSheetMutation } from '../../queries/gradingQueries';
import QueryPanel from '../../components/common/QueryPanel';
import RubricQuickScore from '../../components/grading/RubricQuickScore';
import useMobileViewport from '../../hooks/useMobileViewport';
import {
    DEFAULT_RUBRIC_LEVEL_POLICY,
    isScoredValue,
    roundScore2,
} from '../../utils/rubricLevelPolicy';
import { formatAcademicTitle } from '../../utils/academicTitle';

const ROLE_LABELS = {
    CHAIRMAN: 'Chủ tịch Hội đồng',
    SECRETARY: 'Thư ký Hội đồng',
    REVIEWER: 'Phản biện viên',
    MEMBER: 'Phản biện viên',
};

const LEVEL_CONFIG = {
    FOUNDATION: {
        label: 'Kiến thức nền tảng',
        color: 'blue',
    },
    TECHNICAL_CHALLENGE: {
        label: 'Thách thức kỹ thuật',
        color: 'orange',
    },
    FUTURE_EXPANSION: {
        label: 'Hướng phát triển & Ứng dụng',
        color: 'purple',
    },
};

const BM04_RECOMMENDATION_LABELS = {
    APPROVED: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    ALLOW_DEFENSE: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    PASS: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    REJECTED: { label: 'Không đồng ý cho bảo vệ', color: 'error' },
    NOT_ALLOWED: { label: 'Không đồng ý cho bảo vệ', color: 'error' },
    FAIL: { label: 'Không đồng ý cho bảo vệ', color: 'error' },
};

const getGradeClassification = (score) => {
    if (score >= 9.0) return { label: 'XUẤT SẮC (A+)', color: 'var(--success)' };
    if (score >= 8.5) return { label: 'GIỎI (A)', color: '#0F766E' };
    if (score >= 8.0) return { label: 'KHÁ GIỎI (B+)', color: 'var(--accent)' };
    if (score >= 7.0) return { label: 'KHÁ (B)', color: 'var(--accent)' };
    if (score >= 6.0) return { label: 'TRUNG BÌNH KHÁ (C+)', color: 'var(--warning)' };
    if (score >= 5.0) return { label: 'TRUNG BÌNH (C)', color: 'var(--warning)' };
    if (score >= 4.0) return { label: 'YẾU (D)', color: '#EA580C' };
    return { label: 'KÉM / KHÔNG ĐẠT (F)', color: 'var(--danger)' };
};

const appendPdfViewerParams = (url) => {
    if (!url) return '';
    return url.includes('#') ? url : `${url}#navpanes=0&zoom=90`;
};

const resolveFileAccessUrl = async (file) => {
    if (!file) return '';
    if (file.assetId) {
        try {
            const dl = await getAssetDownloadUrl(file.assetId);
            if (dl?.downloadUrl || dl?.url) {
                return dl.downloadUrl || dl.url;
            }
        } catch (err) {
            console.error('Failed to get asset download url:', err);
        }
    }
    return file.demoVideoExternalUrl || file.fileUrl || '';
};

export default function LecturerGradingSheetPage() {
    const { registrationId } = useParams();
    const navigate = useNavigate();
    const { isMobile } = useMobileViewport();
    const currentUser = useAuthStore((s) => s.user);
    const scope = useMemo(() => queryKeys.scope(currentUser), [currentUser]);

    const scoreSheetQuery = useScoreSheet(scope, registrationId);
    const scoreSheetMutation = useScoreSheetMutation(scope, registrationId);

    const [saving, setSaving] = useState(false);
    const [locking, setLocking] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [scoreLocked, setScoreLocked] = useState(false);
    const [registration, setRegistration] = useState(null);
    const [currentEvaluator, setCurrentEvaluator] = useState(null);
    const [rubricInfo, setRubricInfo] = useState(null);
    const [categories, setCategories] = useState([]);
    const [scoresMap, setScoresMap] = useState({});
    const [commentsMap, setCommentsMap] = useState({});
    const [generalComment, setGeneralComment] = useState('');
    const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
    const [aiFeedbackLoading, setAiFeedbackLoading] = useState(false);
    const [aiQuestionsLoading, setAiQuestionsLoading] = useState(false);
    const [defenseQuestions, setDefenseQuestions] = useState([]);

    // Dossier Drawer state
    const [dossierDrawerOpen, setDossierDrawerOpen] = useState(false);
    const [dossierFallbackLoading, setDossierFallbackLoading] = useState(false);
    const [fallbackDossier, setFallbackDossier] = useState(null);
    const [inlinePdfUrl, setInlinePdfUrl] = useState('');
    const [inlinePdfTitle, setInlinePdfTitle] = useState('Báo cáo khóa luận (PDF)');

    const initializedRef = useRef(false);
    const prevLockedRef = useRef(null);

    useEffect(() => {
        initializedRef.current = false;
        prevLockedRef.current = null;
        setFallbackDossier(null);
        setInlinePdfUrl('');
    }, [registrationId]);

    useEffect(() => {
        if (!scoreSheetQuery.data) return;

        const payload = scoreSheetQuery.data;
        const serverLocked = Boolean(payload.scoreLocked);

        // Always keep server metadata & lock state synchronized after refetch
        setRegistration(payload.registration || null);
        setCurrentEvaluator(payload.currentEvaluator || null);
        setScoreLocked(serverLocked);

        const rubric = payload.rubric || {};
        setRubricInfo({
            version: rubric.version || 'v1',
            title: rubric.title || 'Barem đánh giá bảo vệ đồ án',
            totalMaxScore: rubric.totalMaxScore || 10.0,
            scoreLevelPolicy: rubric.scoreLevelPolicy || DEFAULT_RUBRIC_LEVEL_POLICY,
        });

        let rawCategories = rubric.categories || [];
        if (!rawCategories.length && rubric.criteria?.length) {
            rawCategories = [
                {
                    code: 'DEFAULT_CAT',
                    name: 'Tiêu chuẩn đánh giá',
                    maxScore: rubric.totalMaxScore || 10.0,
                    criteria: rubric.criteria,
                },
            ];
        }
        setCategories(rawCategories.map((cat) => ({
            ...cat,
            criteria: (cat.criteria || []).map((cri) => ({
                ...cri,
                cloCode: cri.cloCode || null,
            })),
        })));

        const lockStateChanged = prevLockedRef.current !== null && prevLockedRef.current !== serverLocked;
        prevLockedRef.current = serverLocked;

        // Sync editable draft fields on first load, when locked on server, or when lock state flips (e.g., Admin reopens)
        if (!initializedRef.current || serverLocked || lockStateChanged) {
            initializedRef.current = true;
            setGeneralComment(payload.defenseResult?.comments || '');

            const sMap = {};
            const cMap = {};
            (payload.scores || []).forEach((item) => {
                if (item?.criterionCode) {
                    sMap[item.criterionCode] = isScoredValue(item.score) ? Number(item.score) : null;
                    cMap[item.criterionCode] = item.comment || '';
                }
            });
            setScoresMap(sMap);
            setCommentsMap(cMap);
        }
    }, [scoreSheetQuery.data]);

    const effectiveTitle = useMemo(() => {
        return scoreSheetQuery.data?.effectiveTitle
            || registration?.effectiveTitle
            || registration?.adjustedTitle
            || registration?.topic?.title
            || 'Chưa có tên đề tài';
    }, [scoreSheetQuery.data?.effectiveTitle, registration]);

    const councilInfo = useMemo(() => {
        const council = registration?.council || registration?.defenseCouncil || null;
        return {
            name: council?.name || 'Hội đồng Bảo vệ',
            location: council?.location || 'Chưa cập nhật',
            defenseDate: council?.defenseDate || null,
        };
    }, [registration]);

    const resolvedDossier = useMemo(() => {
        const fromSheet = scoreSheetQuery.data?.dossier || null;
        if (fromSheet && (fromSheet.reportPdf || fromSheet.reportWord || fromSheet.slide || fromSheet.demoVideo || fromSheet.bm04)) {
            return fromSheet;
        }
        if (fallbackDossier) {
            const current = fallbackDossier.currentFiles || {};
            const archive = fallbackDossier.archive || null;
            return {
                reportPdf: current.REPORT_PDF || (archive?.reportPdfFileUrl || archive?.reportFileUrl
                    ? { fileUrl: archive.reportPdfFileUrl || archive.reportFileUrl, fileName: archive.reportPdfFileName || archive.reportFileName || 'Bao_cao.pdf' }
                    : null),
                reportWord: current.REPORT_WORD || (archive?.reportWordFileUrl
                    ? { fileUrl: archive.reportWordFileUrl, fileName: archive.reportWordFileName || 'Bao_cao.docx' }
                    : null),
                slide: current.SLIDE_PPTX || (archive?.slideFileUrl
                    ? { fileUrl: archive.slideFileUrl, fileName: archive.slideFileName || 'Slide.pptx' }
                    : null),
                demoVideo: current.DEMO_VIDEO || (archive?.demoVideoUrl
                    ? { fileUrl: archive.demoVideoUrl, demoVideoExternalUrl: archive.demoVideoUrl, fileName: 'Video Demo' }
                    : null),
                bm04: fallbackDossier.bm04Detail || fallbackDossier.linkedBm04 || null,
            };
        }
        return fromSheet;
    }, [scoreSheetQuery.data?.dossier, fallbackDossier]);

    const scoreLevelPolicy = scoreSheetQuery.data?.rubric?.scoreLevelPolicy
        || rubricInfo?.scoreLevelPolicy
        || DEFAULT_RUBRIC_LEVEL_POLICY;

    const allCriteria = useMemo(() => {
        return categories.flatMap((cat) => cat.criteria || []);
    }, [categories]);

    const handleScoresChange = (nextScoresMap) => {
        if (scoreLocked) return;
        setScoresMap(nextScoresMap);
    };

    const handleCommentChange = (criterionCode, value) => {
        if (scoreLocked) return;
        setCommentsMap((prev) => ({ ...prev, [criterionCode]: value }));
    };

    const totalScore = useMemo(() => {
        const sum = allCriteria.reduce((acc, cri) => {
            const val = scoresMap[cri.code];
            return acc + (isScoredValue(val) ? Number(val) : 0);
        }, 0);
        return roundScore2(sum);
    }, [allCriteria, scoresMap]);

    const isCompleted = useMemo(() => {
        if (!allCriteria.length) return false;
        return allCriteria.every((cri) => isScoredValue(scoresMap[cri.code]));
    }, [allCriteria, scoresMap]);

    const gradeInfo = useMemo(() => getGradeClassification(totalScore), [totalScore]);

    const handleOpenDossierDrawer = async () => {
        setDossierDrawerOpen(true);

        const existingPdf = resolvedDossier?.reportPdf;
        if (existingPdf) {
            const url = await resolveFileAccessUrl(existingPdf);
            if (url) {
                setInlinePdfUrl(appendPdfViewerParams(url));
                setInlinePdfTitle(existingPdf.fileName || 'Báo cáo khóa luận (PDF)');
            }
            return;
        }

        // Fallback fetch if getScoreSheet did not include dossier files
        if (!fallbackDossier && registrationId) {
            try {
                setDossierFallbackLoading(true);
                const [dossierRes, bm04Res] = await Promise.allSettled([
                    archiveService.getDefenseDossier(registrationId),
                    evaluationService.getBM04Record(registrationId),
                ]);
                const dossierData = dossierRes.status === 'fulfilled' && dossierRes.value?.success ? dossierRes.value.data : null;
                const bm04Detail = bm04Res.status === 'fulfilled' && bm04Res.value?.success ? bm04Res.value.data : null;
                if (dossierData || bm04Detail) {
                    const merged = { ...(dossierData || {}), bm04Detail };
                    setFallbackDossier(merged);
                    const pdfObj = dossierData?.currentFiles?.REPORT_PDF;
                    if (pdfObj) {
                        const url = await resolveFileAccessUrl(pdfObj);
                        if (url) {
                            setInlinePdfUrl(appendPdfViewerParams(url));
                            setInlinePdfTitle(pdfObj.fileName || 'Báo cáo khóa luận (PDF)');
                        }
                    }
                }
            } catch (err) {
                console.error('Fallback dossier load failed:', err);
            } finally {
                setDossierFallbackLoading(false);
            }
        }
    };

    const handleDownloadDossierFile = async (file) => {
        const url = await resolveFileAccessUrl(file);
        if (!url) {
            message.warning('Không tìm thấy đường dẫn tệp để mở hoặc tải xuống.');
            return;
        }
        window.open(url, '_blank', 'noopener,noreferrer');
    };

    const handleSwitchInlinePdf = async (file, title) => {
        const url = await resolveFileAccessUrl(file);
        if (!url) {
            message.warning('Không tìm thấy đường dẫn tệp PDF để xem trực tiếp.');
            return;
        }
        setInlinePdfUrl(appendPdfViewerParams(url));
        setInlinePdfTitle(title || file?.fileName || 'Xem trước tài liệu PDF');
    };

    const handleSave = async () => {
        try {
            setSaving(true);
            const scoredCriteria = allCriteria.filter((cri) => isScoredValue(scoresMap[cri.code]));
            const payload = {
                scores: scoredCriteria.map((cri) => ({
                    criterionCode: cri.code,
                    score: Number(scoresMap[cri.code]),
                    comment: commentsMap[cri.code] || null,
                })),
                generalComment: generalComment ? generalComment.trim() : '',
            };

            await scoreSheetMutation.mutateAsync({
                action: 'saveScoreSheet',
                args: [registrationId, payload],
            });
            message.success(`Đã lưu nháp phiếu chấm (${totalScore.toFixed(2)} điểm). Bấm "Nộp & Khóa phiếu" khi hoàn tất.`);
        } catch (e) {
            message.error(e.message || 'Lưu phiếu chấm thất bại');
        } finally {
            setSaving(false);
        }
    };

    const handleLockMemberScore = async () => {
        if (!isCompleted) {
            message.warning('Vui lòng nhập đầy đủ điểm cho tất cả các tiêu chí trong barem trước khi khóa.');
            return;
        }

        try {
            setLocking(true);
            const payload = {
                registrationId: Number(registrationId),
                scores: allCriteria.map((cri) => ({
                    criterionCode: cri.code,
                    score: Number(scoresMap[cri.code]),
                    comment: commentsMap[cri.code] || null,
                })),
                generalComment: generalComment ? generalComment.trim() : '',
                targetRubricVersion: rubricInfo?.version || 'v1',
            };

            await scoreSheetMutation.mutateAsync({
                action: 'lockMemberScoreSheet',
                args: [payload],
            });
            setScoreLocked(true);
            message.success('Đã nộp và khóa phiếu chấm cá nhân thành công!');
        } catch (e) {
            message.error(e.message || 'Khóa phiếu chấm thất bại');
        } finally {
            setLocking(false);
        }
    };

    const handleExportPdf = async () => {
        try {
            setExporting(true);
            const res = await evaluationService.exportScoreSheetPdf(registrationId);
            if (res.success) {
                message.success('Đã xuất PDF phiếu chấm');
                if (res.data?.pdfUrl) window.open(res.data.pdfUrl, '_blank', 'noopener,noreferrer');
            }
        } catch (e) {
            message.error(e.message || 'Không thể xuất PDF');
        } finally {
            setExporting(false);
        }
    };

    const handleGenerateFeedback = async () => {
        try {
            setAiFeedbackLoading(true);
            const scoresObj = {};
            allCriteria.forEach((c) => {
                if (isScoredValue(scoresMap[c.code])) {
                    const label = c.name || c.title || c.code;
                    scoresObj[label] = `${Number(scoresMap[c.code])}/${c.maxScore ?? 10}`;
                }
            });
            scoresObj['Tổng điểm'] = `${totalScore}/10`;
            scoresObj['Xếp loại'] = gradeInfo.label;

            const res = await aiService.generateFeedback({
                contextType: 'DEFENSE',
                registrationId: Number(registrationId) || undefined,
                topicTitle: effectiveTitle,
                studentName: registration?.student?.fullName,
                scores: scoresObj,
                notes: generalComment,
            });

            const feedbackText = res?.data?.feedback || res?.feedback || (typeof res?.data === 'string' ? res?.data : '');
            if (feedbackText) {
                setGeneralComment(feedbackText);
                message.success('AI đã gợi ý nhận xét thành công!');
            } else {
                message.warning('Không nhận được gợi ý nhận xét từ AI.');
            }
        } catch (error) {
            message.error(error.message || 'Không thể tạo gợi ý nhận xét với AI');
        } finally {
            setAiFeedbackLoading(false);
        }
    };

    const handleGenerateQuestions = async () => {
        try {
            setAiQuestionsLoading(true);
            const res = await aiService.generateDefenseQuestions({
                registrationId: Number(registrationId) || undefined,
                topicTitle: effectiveTitle,
                description: registration?.topic?.description || '',
                major: registration?.student?.studentProfile?.major || registration?.student?.major || 'Công nghệ thông tin',
            });

            const questions = res?.data?.questions || res?.questions || [];
            if (Array.isArray(questions) && questions.length > 0) {
                setDefenseQuestions(questions);
                message.success('Đã tạo bộ câu hỏi phản biện AI thành công!');
            } else {
                message.warning('Không nhận được danh sách câu hỏi từ AI.');
            }
        } catch (error) {
            message.error(error.message || 'Không thể tạo câu hỏi phản biện với AI');
        } finally {
            setAiQuestionsLoading(false);
        }
    };

    const copyQuestion = (text) => {
        if (!text) return;
        navigator.clipboard.writeText(text);
        message.success('Đã sao chép câu hỏi vào clipboard!');
    };

    const activeScorerCount = scoreSheetQuery.data?.activeScorerCount ?? 3;
    const lockedScorerCount = scoreSheetQuery.data?.lockedScorerCount ?? 0;

    const mobileOverflowMenuItems = [
        {
            key: 'print',
            icon: <PrinterOutlined />,
            label: 'In phiếu',
            onClick: () => setIsPrintModalOpen(true),
        },
        {
            key: 'export-pdf',
            icon: <FilePdfOutlined />,
            label: exporting ? 'Đang xuất PDF...' : 'Xuất PDF',
            disabled: exporting,
            onClick: handleExportPdf,
        },
    ];

    return (
        <QueryPanel query={scoreSheetQuery}>
            <section id="view-grading-sheet" className="view-pane active space-y-5 pb-24 md:pb-0">
                {/* Top Action Bar */}
                <div className="sticky top-2 z-20 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3 rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur px-3 py-2.5 sm:px-4 sm:py-3 shadow-sm">
                    {isMobile ? (
                        <div className="flex items-center justify-between gap-2 w-full">
                            <Button
                                icon={<ArrowLeftOutlined />}
                                onClick={() => navigate('/lecturer/grading')}
                                className="min-h-[40px] shrink-0"
                            >
                                Quay lại
                            </Button>
                            <Button
                                icon={<FileTextOutlined />}
                                onClick={handleOpenDossierDrawer}
                                className="border-teal-600 text-teal-700 hover:border-teal-700 min-h-[40px] flex-1 min-w-0"
                            >
                                <span className="truncate">Tài liệu & Nhận xét</span>
                            </Button>
                            <Dropdown
                                menu={{ items: mobileOverflowMenuItems }}
                                trigger={['click']}
                                placement="bottomRight"
                            >
                                <Button
                                    icon={<MoreOutlined />}
                                    aria-label="In phiếu hoặc xuất PDF"
                                    className="min-h-[40px] min-w-[40px] shrink-0"
                                />
                            </Dropdown>
                        </div>
                    ) : (
                        <>
                            <div className="flex items-center gap-2 flex-wrap">
                                <Button
                                    icon={<ArrowLeftOutlined />}
                                    onClick={() => navigate('/lecturer/grading')}
                                >
                                    Quay lại
                                </Button>
                                <Button
                                    icon={<FileTextOutlined />}
                                    onClick={handleOpenDossierDrawer}
                                    className="border-teal-600 text-teal-700 hover:border-teal-700"
                                >
                                    Tài liệu & Nhận xét
                                </Button>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                                <Button
                                    icon={<PrinterOutlined />}
                                    onClick={() => setIsPrintModalOpen(true)}
                                >
                                    In phiếu
                                </Button>
                                <Button
                                    icon={<FilePdfOutlined />}
                                    onClick={handleExportPdf}
                                    loading={exporting}
                                >
                                    Xuất PDF
                                </Button>
                                <Button
                                    icon={<SaveOutlined />}
                                    onClick={handleSave}
                                    loading={saving}
                                    disabled={scoreLocked}
                                >
                                    Lưu nháp
                                </Button>
                                <Popconfirm
                                    title="Khóa phiếu chấm cá nhân"
                                    description="Sau khi khóa phiếu, điểm số cá nhân của bạn sẽ được chốt và nộp vào hội đồng. Bạn sẽ không thể chỉnh sửa thêm. Bạn có chắc chắn muốn nộp và khóa phiếu?"
                                    onConfirm={handleLockMemberScore}
                                    okText="Xác nhận khóa"
                                    cancelText="Hủy"
                                    disabled={scoreLocked || !isCompleted || locking}
                                >
                                    <Tooltip title={!isCompleted && !scoreLocked ? 'Vui lòng chấm đủ tất cả các tiêu chí trước khi khóa' : undefined}>
                                        <Button
                                            type="primary"
                                            icon={<LockOutlined />}
                                            loading={locking}
                                            disabled={scoreLocked || !isCompleted}
                                            style={{ background: scoreLocked || !isCompleted ? undefined : '#0F766E', borderColor: scoreLocked || !isCompleted ? undefined : '#0F766E' }}
                                        >
                                            Nộp & Khóa phiếu
                                        </Button>
                                    </Tooltip>
                                </Popconfirm>
                            </div>
                        </>
                    )}
                </div>

                {/* Locked Warning */}
                {scoreLocked && (
                    <div className="bg-amber-50/90 border border-amber-200 rounded-2xl px-4 py-3 flex items-start gap-3 text-amber-900">
                        <LockOutlined className="text-amber-600 text-base mt-0.5 shrink-0" />
                        <div className="text-xs sm:text-sm leading-relaxed">
                            <strong>Đã nộp và khóa phiếu chấm cá nhân:</strong> Điểm số đã nộp vào biên bản Hội đồng và không thể thay đổi trực tiếp.
                        </div>
                    </div>
                )}

                {/* Student & Topic Bento Banner */}
                <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                    <div className="h-1.5 w-full bg-gradient-to-r from-teal-600 via-teal-500 to-sky-500" />
                    <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-5">
                        <div className="space-y-2 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                <h2 className="text-xl font-bold text-slate-900 m-0" id="sheet-student-name">
                                    {registration?.student?.fullName || 'Sinh viên'}
                                </h2>
                                <span className="mono text-xs font-semibold text-slate-700 bg-slate-100 px-2.5 py-0.5 rounded-md border border-slate-200" id="sheet-student-mssv">
                                    MSSV: {registration?.student?.code || '—'}
                                </span>
                                {registration?.student?.studentProfile?.className && (
                                    <span className="text-xs text-slate-600 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-200/80">
                                        Lớp: <strong>{registration.student.studentProfile.className}</strong>
                                    </span>
                                )}
                                {registration?.student?.department && (
                                    <span className="text-xs text-slate-500">
                                        · {registration.student.department}
                                    </span>
                                )}
                            </div>

                            <div className="text-sm font-semibold text-slate-800 leading-relaxed" id="sheet-topic-title">
                                {effectiveTitle}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 pt-1">
                                <Tag color="blue" className="m-0 font-medium">
                                    {councilInfo.name} · Phòng: {councilInfo.location}
                                    {councilInfo.defenseDate ? ` · ${dayjs(councilInfo.defenseDate).format('DD/MM/YYYY')}` : ''}
                                </Tag>
                                <Tag color="cyan" className="m-0 font-medium">
                                    Vai trò: {ROLE_LABELS[currentEvaluator?.roleInCouncil] || currentEvaluator?.roleInCouncil || 'Thành viên Hội đồng'}
                                </Tag>
                                {registration?.topic?.mentor?.fullName && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-50 border border-slate-200/80 px-2.5 py-0.5 text-slate-700">
                                        GVHD:{' '}
                                        <strong>
                                            {registration.topic.mentor.academicTitle
                                                ? `${formatAcademicTitle(registration.topic.mentor.academicTitle)} `
                                                : ''}
                                            {registration.topic.mentor.fullName}
                                        </strong>
                                    </span>
                                )}
                                <span className="inline-flex items-center gap-1 rounded-md bg-slate-50 border border-slate-200/80 px-2.5 py-0.5 text-slate-700">
                                    Tiến độ HĐ: <strong>{lockedScorerCount}/{activeScorerCount}</strong> thành viên đã khóa
                                </span>
                            </div>
                        </div>

                        <div className="text-left lg:text-right bg-gradient-to-br from-teal-50 to-emerald-50/70 px-4 sm:px-5 py-3.5 rounded-xl border border-teal-200/90 shrink-0 w-full lg:w-auto lg:min-w-[195px]">
                            <div className="text-[11px] font-bold text-teal-800 uppercase tracking-wider">Tổng Điểm Đánh Giá</div>
                            <div className="mono text-3xl font-black text-teal-800 leading-tight mt-0.5" id="sheet-total-score">
                                {totalScore.toFixed(2)}
                            </div>
                            <div className="text-xs font-bold mt-1" style={{ color: gradeInfo.color }} id="sheet-grade-text">
                                XẾP LOẠI: {gradeInfo.label}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Tiêu Chí Đánh Giá Khóa Luận */}
                <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                    <div className="px-5 py-4 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
                        <div>
                            <div className="text-sm font-bold text-slate-900">Phiếu Đánh Giá Điểm Bảo Vệ Theo Tiêu Chí</div>
                            <div className="text-xs text-slate-500 mt-0.5">Chọn mức đánh giá nhanh hoặc nhập điểm trực tiếp (0.01đ) cho từng tiêu chí</div>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="tag teal" id="rubric-total-scale-tag">
                                Thang điểm chuẩn Viện: {rubricInfo?.totalMaxScore || 10.0}đ
                            </span>
                            <Tag icon={<SafetyCertificateOutlined />} className="m-0 text-slate-600 bg-white border-slate-200">
                                Tiêu chí chuẩn do Quản trị viên ban hành
                            </Tag>
                        </div>
                    </div>

                    <div className="p-4 sm:p-5">
                        <RubricQuickScore
                            categories={categories}
                            policy={scoreLevelPolicy}
                            scoresMap={scoresMap}
                            commentsMap={commentsMap}
                            disabled={scoreLocked}
                            onScoresChange={handleScoresChange}
                            onCommentChange={handleCommentChange}
                        />

                        {/* General Comment */}
                        <div className="mt-5 pt-4 border-t border-slate-200/80">
                            <div className="flex justify-between items-center mb-2 flex-wrap gap-2">
                                <label className="block font-semibold text-xs sm:text-sm text-slate-800 m-0">
                                    Nhận xét chung của Giám khảo đối với Khóa luận & Buổi bảo vệ:
                                </label>
                                <Button
                                    type="dashed"
                                    size="small"
                                    icon={<BulbOutlined />}
                                    onClick={handleGenerateFeedback}
                                    loading={aiFeedbackLoading}
                                    disabled={scoreLocked}
                                    className="text-amber-700 border-amber-400 hover:border-amber-600"
                                >
                                    AI Gợi ý nhận xét
                                </Button>
                            </div>
                            <textarea
                                className="input-field rounded-xl border-slate-300 focus:border-teal-600"
                                rows={3}
                                style={{ width: '100%', resize: 'none' }}
                                placeholder="Nhập nhận xét về tính thực tiễn, ưu nhược điểm, phong cách thuyết trình..."
                                value={generalComment}
                                disabled={scoreLocked}
                                onChange={(e) => setGeneralComment(e.target.value)}
                            />
                        </div>
                    </div>
                </div>

                {/* Gợi ý câu hỏi phản biện AI */}
                <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                    <div className="px-5 py-4 bg-slate-50/80 border-b border-slate-200 flex justify-between items-center flex-wrap gap-2">
                        <div>
                            <div className="text-sm font-bold text-slate-900">Gợi ý câu hỏi phản biện AI</div>
                            <div className="text-xs text-slate-500 mt-0.5">Hỗ trợ Cán bộ chấm thi đặt câu hỏi chất vấn sinh viên theo 3 cấp độ tư duy</div>
                        </div>
                        <Button
                            size="small"
                            icon={<QuestionCircleOutlined />}
                            onClick={handleGenerateQuestions}
                            loading={aiQuestionsLoading}
                            className="text-teal-700 border-teal-500 hover:border-teal-700 min-h-[40px] sm:min-h-0"
                        >
                            Gợi ý câu hỏi AI
                        </Button>
                    </div>

                    <div className="p-4 sm:p-5">
                        {defenseQuestions.length === 0 ? (
                            <div className="text-center py-6 px-4 text-slate-500 text-xs sm:text-sm">
                                Chưa có câu hỏi phản biện. Bấm <strong>Gợi ý câu hỏi AI</strong> để nhận gợi ý câu hỏi chất vấn theo đề tài.
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                {defenseQuestions.map((q, idx) => {
                                    const conf = LEVEL_CONFIG[q.level] || {
                                        label: q.levelLabel || q.level,
                                        color: 'default',
                                    };
                                    return (
                                        <div
                                            key={idx}
                                            className="border border-slate-200 rounded-lg p-4 flex flex-col justify-between bg-slate-50/70"
                                        >
                                            <div>
                                                <div className="flex justify-between items-center gap-2 mb-2 flex-wrap">
                                                    <Tag color={conf.color} style={{ marginInlineEnd: 0 }}>{q.levelLabel || conf.label}</Tag>
                                                    <span className="mono text-[11px] text-slate-500">
                                                        {q.level === 'FOUNDATION' && 'Cấp 1: Nền tảng'}
                                                        {q.level === 'TECHNICAL_CHALLENGE' && 'Cấp 2: Kỹ thuật'}
                                                        {q.level === 'FUTURE_EXPANSION' && 'Cấp 3: Mở rộng'}
                                                    </span>
                                                </div>
                                                <div className="text-xs sm:text-sm font-semibold text-slate-900 mb-2 leading-relaxed">
                                                    "{q.question}"
                                                </div>
                                                {q.purpose && (
                                                    <div className="text-xs text-slate-600 italic mb-3 leading-relaxed">
                                                        <span className="font-semibold not-italic">Mục đích:</span> {q.purpose}
                                                    </div>
                                                )}
                                            </div>
                                            <div className="flex justify-end pt-2 border-t border-dashed border-slate-200">
                                                <Button
                                                    size="small"
                                                    icon={<CopyOutlined />}
                                                    onClick={() => copyQuestion(q.question)}
                                                >
                                                    Sao chép câu hỏi
                                                </Button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>

                {/* Drawer: Xem Báo cáo PDF, Tài liệu & Phiếu nhận xét GVHD ngay khi chấm */}
                <Drawer
                    title="Tài liệu Báo cáo & Phiếu nhận xét GVHD"
                    placement="right"
                    size={isMobile ? '100vw' : 860}
                    styles={{ body: { padding: isMobile ? 12 : 24 } }}
                    open={dossierDrawerOpen}
                    onClose={() => setDossierDrawerOpen(false)}
                    destroyOnHidden={false}
                >
                    {dossierFallbackLoading ? (
                        <div className="py-12 text-center">
                            <Spin description="Đang tải hồ sơ tài liệu bảo vệ...">
                                <div className="h-12" />
                            </Spin>
                        </div>
                    ) : (
                        <div className="space-y-5 text-xs">
                            {/* Document Links Row */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                {[
                                    {
                                        key: 'pdf',
                                        label: 'Báo cáo toàn văn (PDF)',
                                        file: resolvedDossier?.reportPdf,
                                        icon: <FilePdfOutlined className="text-rose-600 text-base" />,
                                        canPreview: true,
                                    },
                                    {
                                        key: 'word',
                                        label: 'Báo cáo toàn văn (Word)',
                                        file: resolvedDossier?.reportWord,
                                        icon: <FileWordOutlined className="text-blue-600 text-base" />,
                                        canPreview: false,
                                    },
                                    {
                                        key: 'slide',
                                        label: 'Slide trình bày',
                                        file: resolvedDossier?.slide,
                                        icon: <FilePptOutlined className="text-amber-600 text-base" />,
                                        canPreview: false,
                                    },
                                    {
                                        key: 'video',
                                        label: 'Video Demo sản phẩm',
                                        file: resolvedDossier?.demoVideo,
                                        icon: <PlayCircleOutlined className="text-teal-600 text-base" />,
                                        canPreview: false,
                                    },
                                ].map((item) => {
                                    const hasFile = Boolean(item.file && (item.file.assetId || item.file.fileUrl || item.file.demoVideoExternalUrl));
                                    return (
                                        <div
                                            key={item.key}
                                            className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-2"
                                        >
                                            <div className="flex items-center gap-2 min-w-0">
                                                {item.icon}
                                                <div className="min-w-0">
                                                    <div className="font-semibold text-slate-800">{item.label}</div>
                                                    <div className="text-[11px] text-slate-500 truncate">
                                                        {hasFile ? (item.file.fileName || 'Đã nộp') : 'Chưa nộp'}
                                                    </div>
                                                </div>
                                            </div>
                                            {hasFile ? (
                                                <div className="flex items-center gap-1 shrink-0">
                                                    {item.canPreview && (
                                                        <Button
                                                            size="small"
                                                            type="primary"
                                                            icon={<EyeOutlined />}
                                                            onClick={() => handleSwitchInlinePdf(item.file, item.file.fileName || item.label)}
                                                        >
                                                            Xem
                                                        </Button>
                                                    )}
                                                    <Button
                                                        size="small"
                                                        icon={<DownloadOutlined />}
                                                        onClick={() => handleDownloadDossierFile(item.file)}
                                                    >
                                                        {item.key === 'video' ? 'Mở' : 'Tải'}
                                                    </Button>
                                                </div>
                                            ) : (
                                                <Tag color="default" style={{ marginInlineEnd: 0 }}>Chưa nộp</Tag>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Inline PDF Reader */}
                            <div>
                                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                                    <span className="font-bold text-slate-800 text-sm truncate min-w-0">{inlinePdfTitle}</span>
                                    {inlinePdfUrl && (
                                        <Button
                                            size="small"
                                            type="link"
                                            icon={<DownloadOutlined />}
                                            onClick={() => window.open(inlinePdfUrl.split('#')[0], '_blank', 'noopener,noreferrer')}
                                            className="shrink-0"
                                        >
                                            Mở tab mới
                                        </Button>
                                    )}
                                </div>
                                {inlinePdfUrl ? (
                                    <iframe
                                        title={inlinePdfTitle}
                                        src={inlinePdfUrl}
                                        className="w-full h-[54vh] border border-slate-200 rounded-lg bg-white"
                                    />
                                ) : (
                                    <div className="p-6 border border-dashed border-slate-300 rounded-lg bg-slate-50 text-center">
                                        <Empty
                                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                                            description="Sinh viên chưa nộp tệp Báo cáo PDF để xem trực tiếp"
                                        />
                                    </div>
                                )}
                            </div>

                            {/* BM04 Mentor Review */}
                            <div>
                                <div className="font-bold text-slate-800 text-sm mb-2 flex items-center gap-1.5">
                                    <SafetyCertificateOutlined className="text-teal-700" />
                                    <span>Phiếu nhận xét của Giảng viên hướng dẫn (BM04)</span>
                                </div>
                                {resolvedDossier?.bm04 ? (
                                    <div className="p-3.5 bg-white border border-slate-200 rounded-lg space-y-2.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="font-semibold text-slate-700">Đề xuất:</span>
                                                {(() => {
                                                    const recKey = resolvedDossier.bm04.defenseRecommendation || resolvedDossier.bm04.conclusion || resolvedDossier.bm04.status;
                                                    const recCfg = BM04_RECOMMENDATION_LABELS[recKey];
                                                    if (recCfg) {
                                                        return <Tag color={recCfg.color} className="font-semibold">{recCfg.label}</Tag>;
                                                    }
                                                    return <Tag color="blue">{recKey || 'Đã xác nhận'}</Tag>;
                                                })()}
                                                {resolvedDossier.bm04.signedAt && (
                                                    <span className="text-slate-500">
                                                        Ký lúc {dayjs(resolvedDossier.bm04.signedAt).format('DD/MM/YYYY HH:mm')}
                                                    </span>
                                                )}
                                            </div>
                                            {resolvedDossier.bm04.finalPdfFileUrl && (
                                                <Button
                                                    size="small"
                                                    icon={<EyeOutlined />}
                                                    onClick={() => handleSwitchInlinePdf(
                                                        { fileUrl: resolvedDossier.bm04.finalPdfFileUrl },
                                                        'Phiếu nhận xét của Giảng viên hướng dẫn (BM04)'
                                                    )}
                                                >
                                                    Xem PDF BM04
                                                </Button>
                                            )}
                                        </div>

                                        {(resolvedDossier.bm04.thesisFormatScore != null
                                            || resolvedDossier.bm04.researchContentScore != null
                                            || resolvedDossier.bm04.applicabilityScore != null
                                            || resolvedDossier.bm04.attitudeScore != null) && (
                                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                                <div className="p-2 bg-slate-50 rounded border border-slate-200">
                                                    <div className="text-[11px] text-slate-500">Hình thức báo cáo</div>
                                                    <div className="font-bold text-slate-800 mono">{resolvedDossier.bm04.thesisFormatScore ?? '—'}</div>
                                                </div>
                                                <div className="p-2 bg-slate-50 rounded border border-slate-200">
                                                    <div className="text-[11px] text-slate-500">Nội dung nghiên cứu</div>
                                                    <div className="font-bold text-slate-800 mono">{resolvedDossier.bm04.researchContentScore ?? '—'}</div>
                                                </div>
                                                <div className="p-2 bg-slate-50 rounded border border-slate-200">
                                                    <div className="text-[11px] text-slate-500">Tính ứng dụng</div>
                                                    <div className="font-bold text-slate-800 mono">{resolvedDossier.bm04.applicabilityScore ?? '—'}</div>
                                                </div>
                                                <div className="p-2 bg-slate-50 rounded border border-slate-200">
                                                    <div className="text-[11px] text-slate-500">Thái độ làm việc</div>
                                                    <div className="font-bold text-slate-800 mono">{resolvedDossier.bm04.attitudeScore ?? '—'}</div>
                                                </div>
                                            </div>
                                        )}

                                        {resolvedDossier.bm04.generalNotes && (
                                            <div className="p-2.5 bg-slate-50 rounded border border-slate-200 text-slate-700 leading-relaxed">
                                                <div className="font-semibold text-slate-800 mb-0.5">Nhận xét chi tiết của GVHD:</div>
                                                <div>{resolvedDossier.bm04.generalNotes}</div>
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-500">
                                        Chưa có dữ liệu Phiếu nhận xét của Giảng viên hướng dẫn.
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </Drawer>

                {/* Modal: In Phiếu Chấm Cá Nhân (A4) */}
                {isPrintModalOpen && (
                    <div className="modal-overlay open" onClick={(e) => { if (e.target === e.currentTarget) setIsPrintModalOpen(false); }}>
                        <div className="modal-box" style={{ maxWidth: 720 }}>
                            <div className="modal-head">
                                <div className="modal-title">Phiếu Chấm Điểm Cá Nhân Của Thành Viên Hội Đồng</div>
                                <Button
                                    type="text"
                                    size="small"
                                    icon={<CloseOutlined />}
                                    onClick={() => setIsPrintModalOpen(false)}
                                    aria-label="Đóng"
                                />
                            </div>
                            <div className="modal-body bg-[#FAFAFA] p-2.5 sm:p-5">
                                <div className="bg-white border border-slate-200 p-3 sm:p-6 text-[12px] sm:text-[12.5px] leading-relaxed">
                                    <div style={{ textAlign: 'center', marginBottom: 14 }}>
                                        <div style={{ fontWeight: 700, textTransform: 'uppercase' }}>TRƯỜNG ĐẠI HỌC THỦ DẦU MỘT · KHOA CÔNG NGHỆ THÔNG TIN</div>
                                        <div style={{ fontSize: 15, fontWeight: 900, color: '#0F766E', marginTop: 4, textTransform: 'uppercase' }}>
                                            PHIẾU ĐÁNH GIÁ KHÓA LUẬN TỐT NGHIỆP ĐẠI HỌC
                                        </div>
                                        <div style={{ fontSize: '11.5px', color: 'var(--muted)' }}>Dành cho Thành viên Hội đồng chấm bảo vệ</div>
                                    </div>

                                    <div style={{ marginBottom: 12, borderBottom: '1px solid #E2E8F0', paddingBottom: 8 }}>
                                        <p style={{ margin: '4px 0' }}>Họ tên sinh viên: <strong>{registration?.student?.fullName?.toUpperCase() || '—'}</strong> · MSSV: <strong className="mono">{registration?.student?.code || '—'}</strong></p>
                                        <p style={{ margin: '4px 0' }}>Tên đề tài: <strong>{effectiveTitle}</strong></p>
                                        <p style={{ margin: '4px 0' }}>
                                            Hội đồng chấm: <strong>{councilInfo.name}</strong> · Phòng thi: <strong>{councilInfo.location}</strong>
                                            {councilInfo.defenseDate ? <> · Ngày: <strong>{dayjs(councilInfo.defenseDate).format('DD/MM/YYYY')}</strong></> : null}
                                        </p>
                                        <p style={{ margin: '4px 0' }}>Họ tên Giám khảo chấm: <strong>{currentEvaluator?.fullName || '—'}</strong> · Vai trò: <strong>{ROLE_LABELS[currentEvaluator?.roleInCouncil] || currentEvaluator?.roleInCouncil || 'Thành viên Hội đồng'}</strong></p>
                                    </div>

                                    <div className="mb-3.5 overflow-x-auto">
                                        <table className="w-full min-w-[420px] border border-slate-300 text-xs border-collapse">
                                            <thead style={{ background: '#F1F5F9' }}>
                                                <tr>
                                                    <th style={{ border: '1px solid #CBD5E1', padding: 6, textAlign: 'left' }}>Nội dung đánh giá</th>
                                                    <th style={{ border: '1px solid #CBD5E1', padding: 6, textAlign: 'center', width: 90 }}>Điểm tối đa</th>
                                                    <th style={{ border: '1px solid #CBD5E1', padding: 6, textAlign: 'center', width: 90 }}>Điểm chấm</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {categories.map((g, idx) => {
                                                    const gCriteria = g.criteria || [];
                                                    const gMax = gCriteria.reduce((sum, c) => sum + (parseFloat(c.maxScore) || 0), 0);
                                                    const gScore = roundScore2(
                                                        gCriteria.reduce((sum, c) => sum + (isScoredValue(scoresMap[c.code]) ? Number(scoresMap[c.code]) : 0), 0)
                                                    );
                                                    return (
                                                        <tr key={g.code || idx}>
                                                            <td style={{ border: '1px solid #CBD5E1', padding: 6 }}>{g.name}</td>
                                                            <td style={{ border: '1px solid #CBD5E1', padding: 6, textAlign: 'center' }}>{gMax.toFixed(2)}</td>
                                                            <td style={{ border: '1px solid #CBD5E1', padding: 6, textAlign: 'center', fontWeight: 700 }}>{gScore.toFixed(2)}</td>
                                                        </tr>
                                                    );
                                                })}
                                                <tr style={{ background: '#F0FDFA', fontWeight: 700 }}>
                                                    <td style={{ border: '1px solid #CBD5E1', padding: 6, color: '#0F766E' }}>TỔNG ĐIỂM ĐÁNH GIÁ (HỆ 10)</td>
                                                    <td style={{ border: '1px solid #CBD5E1', padding: 6, textAlign: 'center', color: '#0F766E' }}>{rubricInfo?.totalMaxScore || 10.0}</td>
                                                    <td style={{ border: '1px solid #CBD5E1', padding: 6, textAlign: 'center', color: '#0F766E', fontSize: 14 }}>{totalScore.toFixed(2)}</td>
                                                </tr>
                                            </tbody>
                                        </table>
                                    </div>

                                    {generalComment && (
                                        <div style={{ marginBottom: 14, fontSize: 12 }}>
                                            <strong>Nhận xét chung:</strong>
                                            <p style={{ margin: '4px 0', fontStyle: 'italic', color: '#334155' }}>{generalComment}</p>
                                        </div>
                                    )}

                                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
                                        <div style={{ textAlign: 'center' }}>
                                            <div><em>Bình Dương, ngày {dayjs().format('DD')} tháng {dayjs().format('MM')} năm {dayjs().format('YYYY')}</em></div>
                                            <div style={{ fontWeight: 700, marginTop: 2 }}>GIÁM KHẢO CHẤM ĐIỂM</div>
                                            <div style={{ height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'cursive', color: '#0F766E', fontSize: 15 }}>
                                                {currentEvaluator?.fullName || 'Cán bộ chấm thi'}
                                            </div>
                                            <div style={{ fontSize: '10.5px', color: 'var(--success)', fontWeight: 600 }}>
                                                {scoreLocked ? 'Đã xác thực khóa phiếu điểm' : 'Bản nháp chưa khóa phiếu'}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div className="modal-foot">
                                <Button onClick={() => setIsPrintModalOpen(false)}>Đóng</Button>
                                <Button type="primary" icon={<PrinterOutlined />} onClick={() => window.print()}>In Phiếu Điểm</Button>
                            </div>
                        </div>
                    </div>
                )}
                {/* Sticky Bottom Action Bar (Mobile < 768px) */}
                {isMobile && (
                    <div
                        className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 px-3 py-2.5 flex gap-2 md:hidden shadow-[0_-4px_16px_rgba(15,23,42,0.08)]"
                        style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
                    >
                        <Button
                            icon={<SaveOutlined />}
                            onClick={handleSave}
                            loading={saving}
                            disabled={scoreLocked}
                            className="flex-1 min-h-[44px] font-medium"
                        >
                            Lưu nháp
                        </Button>
                        <div className="flex-1 min-w-0">
                            <Popconfirm
                                title="Khóa phiếu chấm cá nhân"
                                description="Sau khi khóa phiếu, điểm số cá nhân của bạn sẽ được chốt và nộp vào hội đồng. Bạn sẽ không thể chỉnh sửa thêm. Bạn có chắc chắn muốn nộp và khóa phiếu?"
                                onConfirm={handleLockMemberScore}
                                okText="Xác nhận khóa"
                                cancelText="Hủy"
                                disabled={scoreLocked || !isCompleted || locking}
                            >
                                <Tooltip title={!isCompleted && !scoreLocked ? 'Vui lòng chấm đủ tất cả các tiêu chí trước khi khóa' : undefined}>
                                    <Button
                                        type="primary"
                                        icon={<LockOutlined />}
                                        loading={locking}
                                        disabled={scoreLocked || !isCompleted}
                                        className="w-full min-h-[44px] font-semibold"
                                        style={{ background: scoreLocked || !isCompleted ? undefined : '#0F766E', borderColor: scoreLocked || !isCompleted ? undefined : '#0F766E' }}
                                    >
                                        Nộp & Khóa phiếu
                                    </Button>
                                </Tooltip>
                            </Popconfirm>
                        </div>
                    </div>
                )}
            </section>
        </QueryPanel>
    );
}
