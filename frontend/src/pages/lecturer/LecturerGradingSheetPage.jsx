import { useEffect, useMemo, useState, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, Drawer, Dropdown, Modal, Popconfirm, Select, Spin, Tabs, Tag, Tooltip, message } from 'antd';
import {
    AimOutlined,
    ArrowLeftOutlined,
    BulbOutlined,
    CalendarOutlined,
    CheckCircleOutlined,
    CloseOutlined,
    CopyOutlined,
    DownOutlined,
    DownloadOutlined,
    EyeOutlined,
    FilePdfOutlined,
    FilePptOutlined,
    FileTextOutlined,
    FileWordOutlined,
    LeftOutlined,
    LockOutlined,
    MoreOutlined,
    PlayCircleOutlined,
    QuestionCircleOutlined,
    RightOutlined,
    SafetyCertificateOutlined,
    SaveOutlined,
    SwapOutlined,
    UpOutlined,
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
import PdfPreviewModal from '../../components/common/PdfPreviewModal';
import RubricQuickScore from '../../components/grading/RubricQuickScore';
import StudentDefenseMinutesModal from '../../components/lecturer/StudentDefenseMinutesModal';
import useMobileViewport from '../../hooks/useMobileViewport';
import {
    DEFAULT_RUBRIC_LEVEL_POLICY,
    isScoredValue,
    roundScore2,
} from '../../utils/rubricLevelPolicy';
import { formatMentorDisplayName } from '../../utils/academicTitle';
import { extractAssetIdFromUrl, openSafeExternalUrl } from '../../utils/portalSafety';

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
    APPROVE_FOR_DEFENSE: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    AGREED_FOR_DEFENSE: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    APPROVED: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    ALLOW_DEFENSE: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    SIGNED_APPROVED: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    PASS: { label: 'Đồng ý cho bảo vệ', color: 'success' },
    NOT_APPROVE_FOR_DEFENSE: { label: 'Không đồng ý cho bảo vệ', color: 'error' },
    NOT_AGREED_FOR_DEFENSE: { label: 'Không đồng ý cho bảo vệ', color: 'error' },
    REJECTED: { label: 'Không đồng ý cho bảo vệ', color: 'error' },
    NOT_ALLOWED: { label: 'Không đồng ý cho bảo vệ', color: 'error' },
    PENDING_INSTITUTE_REVIEW: { label: 'Không đồng ý (Chờ Viện)', color: 'warning' },
    FAIL: { label: 'Không đồng ý cho bảo vệ', color: 'error' },
};

const BM04_OUTCOME_LABELS = {
    MEETS_PROGRAM_OUTCOMES: { label: 'Đạt chuẩn đầu ra CTĐT', color: 'cyan' },
    DOES_NOT_MEET_PROGRAM_OUTCOMES: { label: 'Không đạt chuẩn đầu ra', color: 'error' },
};

const BM03_CONCLUSION_LABELS = {
    CONTINUE: { label: 'Đạt · Tiếp tục', color: 'success' },
    CONTINUE_TO_BM04: { label: 'Đạt · Đủ điều kiện bảo vệ', color: 'success' },
    PROPOSE_STOP: { label: 'Đề nghị dừng', color: 'error' },
};

const SHIFT_SHORT_LABELS = {
    MORNING: 'Ca Sáng (07:00–11:00)',
    AFTERNOON: 'Ca Chiều (13:00–17:00)',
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

const buildDraftSnapshotKey = (scores, comment) => {
    const normalizedScores = {};
    if (scores && typeof scores === 'object') {
        Object.keys(scores)
            .sort()
            .forEach((key) => {
                if (isScoredValue(scores[key])) {
                    normalizedScores[key] = roundScore2(Number(scores[key]));
                }
            });
    }
    return JSON.stringify({
        scores: normalizedScores,
        comment: String(comment || '').trim(),
    });
};

const appendPdfViewerParams = (url) => {
    if (!url) return '';
    return url.includes('#') ? url : `${url}#navpanes=0&zoom=90`;
};

const resolveFileAccessUrl = async (file, { inline = false } = {}) => {
    if (!file) return '';
    const resolvedAssetId = file.assetId || extractAssetIdFromUrl(file.demoVideoExternalUrl || file.fileUrl);
    if (resolvedAssetId) {
        try {
            const dl = await getAssetDownloadUrl(resolvedAssetId, { inline });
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
    const [scoreDiscrepancy, setScoreDiscrepancy] = useState(null);
    const [registration, setRegistration] = useState(null);
    const [currentEvaluator, setCurrentEvaluator] = useState(null);
    const [rubricInfo, setRubricInfo] = useState(null);
    const [categories, setCategories] = useState([]);
    const [scoresMap, setScoresMap] = useState({});
    const [commentsMap, setCommentsMap] = useState({});
    const [generalComment, setGeneralComment] = useState('');
    const [aiFeedbackLoading, setAiFeedbackLoading] = useState(false);
    const [aiQuestionsLoading, setAiQuestionsLoading] = useState(false);
    const [defenseQuestions, setDefenseQuestions] = useState([]);

    // Dossier Drawer, AI Questions Drawer & On-demand PDF Preview Modal state
    const [dossierDrawerOpen, setDossierDrawerOpen] = useState(false);
    const [dossierFallbackLoading, setDossierFallbackLoading] = useState(false);
    const [fallbackDossier, setFallbackDossier] = useState(null);
    const [questionsDrawerOpen, setQuestionsDrawerOpen] = useState(false);
    const [minutesModalOpen, setMinutesModalOpen] = useState(false);
    const [titleExpanded, setTitleExpanded] = useState(false);
    const [focusGroupRequest, setFocusGroupRequest] = useState(null);
    const [pdfPreview, setPdfPreview] = useState({ open: false, url: '', title: 'Xem trước tài liệu PDF' });

    const initializedRef = useRef(false);
    const prevLockedRef = useRef(null);
    const [savedSnapshot, setSavedSnapshot] = useState(() => buildDraftSnapshotKey({}, ''));

    useEffect(() => {
        initializedRef.current = false;
        prevLockedRef.current = null;
        setSavedSnapshot(buildDraftSnapshotKey({}, ''));
        setFallbackDossier(null);
        setTitleExpanded(false);
        setFocusGroupRequest(null);
        setScoreDiscrepancy(null);
        setPdfPreview({ open: false, url: '', title: 'Xem trước tài liệu PDF' });
    }, [registrationId]);

    useEffect(() => {
        if (!scoreSheetQuery.data) return;

        const payload = scoreSheetQuery.data;
        const serverLocked = Boolean(payload.scoreLocked);

        // Always keep server metadata & lock state synchronized after refetch
        setRegistration(payload.registration || null);
        setCurrentEvaluator(payload.currentEvaluator || null);
        setScoreLocked(serverLocked);
        setScoreDiscrepancy(payload.scoreDiscrepancy || null);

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
            setSavedSnapshot(buildDraftSnapshotKey(sMap, payload.defenseResult?.comments || ''));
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
        if (fromSheet && (fromSheet.reportPdf || fromSheet.reportWord || fromSheet.slide || fromSheet.demoVideo || fromSheet.bm04 || fromSheet.bm03Summary)) {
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
                bm03Summary: fromSheet?.bm03Summary || null,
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

    const scoredCount = useMemo(() => {
        return allCriteria.filter((cri) => isScoredValue(scoresMap[cri.code])).length;
    }, [allCriteria, scoresMap]);

    const firstEmptyTarget = useMemo(() => {
        for (let gIdx = 0; gIdx < categories.length; gIdx += 1) {
            const group = categories[gIdx];
            const groupKey = group.code || `group-${gIdx}`;
            const cri = (group.criteria || []).find((item) => !isScoredValue(scoresMap[item.code]));
            if (cri) {
                return { criterion: cri, groupKey };
            }
        }
        return null;
    }, [categories, scoresMap]);

    const hasUnsavedChanges = useMemo(() => {
        if (scoreLocked || !initializedRef.current) return false;
        return buildDraftSnapshotKey(scoresMap, generalComment) !== savedSnapshot;
    }, [scoreLocked, scoresMap, generalComment, savedSnapshot]);

    useEffect(() => {
        if (!hasUnsavedChanges) return undefined;
        const onBeforeUnload = (event) => {
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => window.removeEventListener('beforeunload', onBeforeUnload);
    }, [hasUnsavedChanges]);

    const confirmNavigate = (targetPath) => {
        if (!targetPath) return;
        if (!hasUnsavedChanges) {
            navigate(targetPath);
            return;
        }
        Modal.confirm({
            title: 'Chưa lưu điểm nháp',
            content: 'Bạn có thay đổi điểm hoặc nhận xét chưa lưu. Nếu rời khỏi trang này, dữ liệu vừa nhập sẽ bị mất.',
            okText: 'Rời đi không lưu',
            okButtonProps: { danger: true },
            cancelText: 'Ở lại lưu nháp',
            onOk: () => navigate(targetPath),
        });
    };

    const handleJumpToFirstEmptyCriterion = () => {
        if (!firstEmptyTarget?.criterion?.code) return;
        setFocusGroupRequest({ groupKey: firstEmptyTarget.groupKey, seq: Date.now() });
        window.setTimeout(() => {
            const el = document.getElementById(`criterion-anchor-${firstEmptyTarget.criterion.code}`);
            if (el && typeof el.scrollIntoView === 'function') {
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }, 60);
    };

    const gradeInfo = useMemo(() => getGradeClassification(totalScore), [totalScore]);

    const handleOpenDossierDrawer = async () => {
        setDossierDrawerOpen(true);

        if (resolvedDossier?.reportPdf || resolvedDossier?.bm04) {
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
                }
            } catch (err) {
                console.error('Fallback dossier load failed:', err);
            } finally {
                setDossierFallbackLoading(false);
            }
        }
    };

    const [meetingsExpanded, setMeetingsExpanded] = useState(false);
    const [docPreview, setDocPreview] = useState({ open: false, kind: 'office', url: '', rawUrl: '', title: '', file: null });

    const handleDownloadDossierFile = async (file) => {
        const url = await resolveFileAccessUrl(file, { inline: false });
        if (!url) {
            message.warning('Không tìm thấy đường dẫn tệp để mở hoặc tải xuống.');
            return;
        }
        window.open(url, '_blank', 'noopener,noreferrer');
    };

    const handleOpenPdfPreview = async (file, title) => {
        const url = await resolveFileAccessUrl(file, { inline: true });
        if (!url) {
            message.warning('Không tìm thấy đường dẫn tệp PDF để xem trực tiếp.');
            return;
        }
        setPdfPreview({
            open: true,
            url: appendPdfViewerParams(url),
            title: title || file?.fileName || 'Xem trước tài liệu PDF',
        });
    };

    const toYouTubeEmbedUrl = (rawUrl) => {
        if (typeof rawUrl !== 'string') return null;
        try {
            const parsed = new URL(rawUrl.trim());
            if (parsed.hostname.includes('youtube.com')) {
                const v = parsed.searchParams.get('v');
                if (v) return `https://www.youtube.com/embed/${v}`;
            }
            if (parsed.hostname === 'youtu.be') {
                const id = parsed.pathname.replace(/^\//, '');
                if (id) return `https://www.youtube.com/embed/${id}`;
            }
        } catch (_) {
            return null;
        }
        return null;
    };

    const handleOpenDocPreview = async (itemKey, file, title) => {
        if (!file) return;
        if (itemKey === 'pdf') {
            await handleOpenPdfPreview(file, title);
            return;
        }
        if (itemKey === 'video' && file.demoVideoExternalUrl) {
            const ytEmbed = toYouTubeEmbedUrl(file.demoVideoExternalUrl);
            if (ytEmbed) {
                setDocPreview({
                    open: true,
                    kind: 'iframe',
                    url: ytEmbed,
                    rawUrl: file.demoVideoExternalUrl,
                    title: title || 'Video Demo sản phẩm',
                    file,
                });
                return;
            }
            openSafeExternalUrl(file.demoVideoExternalUrl);
            return;
        }

        const url = await resolveFileAccessUrl(file, { inline: true });
        if (!url) {
            message.warning('Không tìm thấy đường dẫn tài liệu để xem trước.');
            return;
        }

        if (itemKey === 'video') {
            setDocPreview({
                open: true,
                kind: 'video',
                url,
                rawUrl: url,
                title: title || file?.fileName || 'Video Demo sản phẩm',
                file,
            });
            return;
        }

        let canUseOfficeViewer = false;
        try {
            const parsed = new URL(url, window.location.origin);
            const isLocal = ['localhost', '127.0.0.1'].includes(parsed.hostname);
            canUseOfficeViewer = parsed.protocol === 'https:' && !isLocal;
        } catch (_) {
            canUseOfficeViewer = false;
        }

        setDocPreview({
            open: true,
            kind: canUseOfficeViewer ? 'office' : 'fallback',
            url: canUseOfficeViewer ? `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(url)}` : url,
            rawUrl: url,
            title: title || file?.fileName || 'Xem trước tài liệu',
            file,
        });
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
            setSavedSnapshot(buildDraftSnapshotKey(scoresMap, payload.generalComment));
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
            setSavedSnapshot(buildDraftSnapshotKey(scoresMap, payload.generalComment));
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
        if (scoredCount === 0) {
            message.warning('Vui lòng chấm điểm ít nhất một tiêu chí trước khi dùng AI gợi ý nhận xét.');
            return;
        }
        try {
            setAiFeedbackLoading(true);
            const scoresObj = {};
            const criterionComments = [];
            allCriteria.forEach((c) => {
                const label = c.label || c.name || c.title || c.code;
                if (isScoredValue(scoresMap[c.code])) {
                    scoresObj[label] = `${Number(scoresMap[c.code])}/${c.maxScore ?? 10}`;
                }
                const cmt = commentsMap[c.code]?.trim();
                if (cmt) {
                    criterionComments.push(`- ${label}: ${cmt}`);
                }
            });
            scoresObj['Tổng điểm'] = `${totalScore}/10`;
            scoresObj['Xếp loại'] = gradeInfo.label;

            const noteParts = [];
            if (criterionComments.length > 0) {
                noteParts.push(`Nhận xét chi tiết theo tiêu chí:\n${criterionComments.join('\n')}`);
            }
            if (generalComment?.trim()) {
                noteParts.push(`Nhận xét chung hiện có:\n${generalComment.trim()}`);
            }

            const res = await aiService.generateFeedback({
                contextType: 'DEFENSE',
                registrationId: Number(registrationId) || undefined,
                topicTitle: effectiveTitle,
                studentName: registration?.student?.fullName,
                scores: scoresObj,
                notes: noteParts.join('\n\n'),
            });

            const feedbackText = res?.data?.feedback || res?.feedback || (typeof res?.data === 'string' ? res?.data : '');
            const provider = res?.data?.provider;
            if (feedbackText) {
                setGeneralComment(feedbackText);
                if (provider === 'local_fallback') {
                    message.info('Đã tạo nhận xét gợi ý ở chế độ dự phòng cục bộ (AI chưa sẵn sàng).');
                } else {
                    message.success('AI đã gợi ý nhận xét thành công!');
                }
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

    const councilQueue = useMemo(() => {
        const raw = scoreSheetQuery.data?.councilQueue;
        return Array.isArray(raw) ? raw : [];
    }, [scoreSheetQuery.data?.councilQueue]);

    const currentQueueIndex = useMemo(
        () => councilQueue.findIndex((item) => Number(item.id) === Number(registrationId)),
        [councilQueue, registrationId]
    );
    const prevCandidate = currentQueueIndex > 0 ? councilQueue[currentQueueIndex - 1] : null;
    const nextCandidate = (currentQueueIndex >= 0 && currentQueueIndex < councilQueue.length - 1)
        ? councilQueue[currentQueueIndex + 1]
        : null;

    const queueSelectOptions = useMemo(() => {
        if (!councilQueue.length) return [];
        const groups = [
            { key: 'MORNING', label: 'Ca Sáng (07:00 – 11:00)' },
            { key: 'AFTERNOON', label: 'Ca Chiều (13:00 – 17:00)' },
            { key: 'UNASSIGNED', label: 'Chưa xếp ca' },
        ];
        return groups
            .map((grp) => {
                const items = councilQueue.filter((item) => (item.defenseShift || 'UNASSIGNED') === grp.key);
                if (!items.length) return null;
                return {
                    label: grp.label,
                    options: items.map((item, idx) => {
                        const orderText = item.orderInShift ? `#${item.orderInShift}` : `#${idx + 1}`;
                        const statusText = item.attendanceStatus === 'ABSENT'
                            ? 'Vắng'
                            : item.myScoreLocked
                                ? `Đã khóa (${Number(item.myFinalScore ?? 0).toFixed(1)}đ)`
                                : 'Chưa khóa';
                        return {
                            value: item.id,
                            label: `${orderText} · ${item.studentName} (${statusText})`,
                        };
                    }),
                };
            })
            .filter(Boolean);
    }, [councilQueue]);

    const originalTitle = registration?.originalTitle || registration?.topic?.title || null;
    const hasAdjustedTitle = Boolean(
        registration?.adjustedTitle
        && originalTitle
        && registration.adjustedTitle.trim() !== originalTitle.trim()
    );
    const bm04Info = resolvedDossier?.bm04 || null;
    const bm03Summary = resolvedDossier?.bm03Summary || null;
    const advisorScore = bm04Info?.advisorScore ?? null;
    const projectedWeightedScore = useMemo(() => {
        if (advisorScore === null || advisorScore === undefined || !Number.isFinite(Number(advisorScore))) {
            return null;
        }
        if (!allCriteria.length || scoredCount === 0) return null;
        const councilCount = activeScorerCount > 0 ? activeScorerCount : 3;
        return roundScore2((Number(advisorScore) + (councilCount * totalScore)) / (councilCount + 1));
    }, [activeScorerCount, advisorScore, allCriteria.length, scoredCount, totalScore]);
    const shiftLabel = SHIFT_SHORT_LABELS[registration?.defenseSessionShift] || null;
    const orderInShiftLabel = registration?.defenseOrderInShift ? `#${registration.defenseOrderInShift}` : null;
    const defenseMinutesStatus = scoreSheetQuery.data?.defenseMinutesStatus || null;
    const myRoleInCouncil = currentEvaluator?.roleInCouncil || null;
    const isMinutesApproved = Boolean(defenseMinutesStatus?.chairApprovedAt);
    const isMinutesPendingApproval = Boolean(defenseMinutesStatus?.secretaryConfirmedAt && !defenseMinutesStatus?.chairApprovedAt);
    const defenseMinutesButtonLabel = isMinutesApproved
        ? 'Biên bản đã duyệt'
        : myRoleInCouncil === 'SECRETARY'
            ? (isMinutesPendingApproval ? 'Biên bản (chờ duyệt)' : 'Lập biên bản bảo vệ')
            : myRoleInCouncil === 'CHAIRMAN'
                ? (isMinutesPendingApproval ? 'Ký duyệt biên bản' : 'Biên bản bảo vệ')
                : 'Xem biên bản bảo vệ';
    const defenseMinutesButtonIcon = isMinutesApproved
        ? <CheckCircleOutlined />
        : myRoleInCouncil === 'CHAIRMAN' && isMinutesPendingApproval
            ? <SafetyCertificateOutlined />
            : <FileTextOutlined />;
    const defenseMinutesButtonPrimary =
        (myRoleInCouncil === 'SECRETARY' && !defenseMinutesStatus?.exists)
        || (myRoleInCouncil === 'CHAIRMAN' && isMinutesPendingApproval);

    const mobileOverflowMenuItems = [
        {
            key: 'defense-minutes',
            icon: defenseMinutesButtonIcon,
            label: defenseMinutesButtonLabel,
            onClick: () => setMinutesModalOpen(true),
        },
        {
            key: 'ai-questions',
            icon: <QuestionCircleOutlined />,
            label: 'Gợi ý câu hỏi phản biện AI',
            onClick: () => setQuestionsDrawerOpen(true),
        },
        {
            key: 'export-pdf',
            icon: <FilePdfOutlined />,
            label: exporting ? 'Đang xuất PDF...' : 'Xuất PDF',
            disabled: !scoreLocked || exporting,
            onClick: handleExportPdf,
        },
    ];

    return (
        <QueryPanel query={scoreSheetQuery}>
            <section id="view-grading-sheet" className="view-pane active space-y-4 sm:space-y-5 pb-32 md:pb-0">
                {/* Top Action Bar */}
                <div className="sticky top-2 z-20 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3 rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur px-2.5 py-2 sm:px-4 sm:py-3 shadow-sm">
                    {isMobile ? (
                        <div className="flex items-center justify-between gap-1.5 w-full">
                            <Button
                                icon={<ArrowLeftOutlined />}
                                onClick={() => confirmNavigate('/lecturer/grading')}
                                aria-label="Quay lại"
                                className="min-h-[44px] min-w-[44px] shrink-0"
                            />
                            {councilQueue.length > 1 ? (
                                <Select
                                    size="middle"
                                    className="flex-1 min-w-0"
                                    value={Number(registrationId)}
                                    options={queueSelectOptions}
                                    onChange={(nextId) => confirmNavigate(`/lecturer/grading/sheet/${nextId}`)}
                                    popupMatchSelectWidth={false}
                                    aria-label="Chọn sinh viên trong ca"
                                />
                            ) : (
                                <div className="flex-1 min-w-0 px-2 font-semibold text-sm text-slate-800 truncate">
                                    {registration?.student?.fullName || 'Phiếu chấm'}
                                </div>
                            )}
                            <Button
                                icon={<FileTextOutlined />}
                                onClick={handleOpenDossierDrawer}
                                className="border-teal-600 text-teal-700 hover:border-teal-700 min-h-[44px] shrink-0 px-2.5"
                            >
                                <span>Hồ sơ</span>
                                {advisorScore !== null && advisorScore !== undefined && (
                                    <span className="mono text-[11px] font-bold bg-teal-50 text-teal-800 px-1.5 py-0.5 rounded ml-1">
                                        {Number(advisorScore).toFixed(1)}
                                    </span>
                                )}
                            </Button>
                            <Dropdown
                                menu={{ items: mobileOverflowMenuItems }}
                                trigger={['click']}
                                placement="bottomRight"
                            >
                                <Button
                                    icon={<MoreOutlined />}
                                    aria-label="Mở menu câu hỏi AI, in hoặc xuất PDF"
                                    className="min-h-[44px] min-w-[44px] shrink-0"
                                />
                            </Dropdown>
                        </div>
                    ) : (
                        <>
                            <div className="flex items-center gap-2 flex-wrap">
                                <Button
                                    icon={<ArrowLeftOutlined />}
                                    onClick={() => confirmNavigate('/lecturer/grading')}
                                >
                                    Quay lại
                                </Button>
                                {councilQueue.length > 1 && (
                                    <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-1.5 py-1">
                                        <Tooltip title={prevCandidate ? `SV trước: ${prevCandidate.studentName}` : 'Đang ở sinh viên đầu tiên'}>
                                            <Button
                                                size="small"
                                                icon={<LeftOutlined />}
                                                disabled={!prevCandidate}
                                                onClick={() => prevCandidate && confirmNavigate(`/lecturer/grading/sheet/${prevCandidate.id}`)}
                                            >
                                                Trước
                                            </Button>
                                        </Tooltip>
                                        <Select
                                            size="small"
                                            value={Number(registrationId)}
                                            options={queueSelectOptions}
                                            onChange={(nextId) => confirmNavigate(`/lecturer/grading/sheet/${nextId}`)}
                                            style={{ minWidth: 230, maxWidth: 290 }}
                                            popupMatchSelectWidth={false}
                                        />
                                        <Tooltip title={nextCandidate ? `SV tiếp theo: ${nextCandidate.studentName}` : 'Đang ở sinh viên cuối cùng'}>
                                            <Button
                                                size="small"
                                                icon={<RightOutlined />}
                                                disabled={!nextCandidate}
                                                onClick={() => nextCandidate && confirmNavigate(`/lecturer/grading/sheet/${nextCandidate.id}`)}
                                            >
                                                Tiếp
                                            </Button>
                                        </Tooltip>
                                    </div>
                                )}
                                <Button
                                    icon={<FileTextOutlined />}
                                    onClick={handleOpenDossierDrawer}
                                    className="border-teal-600 text-teal-700 hover:border-teal-700"
                                >
                                    Tài liệu &amp; Nhận xét
                                </Button>
                                <Button
                                    icon={<QuestionCircleOutlined />}
                                    onClick={() => setQuestionsDrawerOpen(true)}
                                    className="text-teal-700 border-teal-300 hover:border-teal-600"
                                >
                                    Câu hỏi AI
                                </Button>
                                <Button
                                    type={defenseMinutesButtonPrimary ? 'primary' : 'default'}
                                    icon={defenseMinutesButtonIcon}
                                    onClick={() => setMinutesModalOpen(true)}
                                    className={
                                        isMinutesApproved
                                            ? 'border-emerald-500 text-emerald-700 hover:border-emerald-600'
                                            : isMinutesPendingApproval && myRoleInCouncil === 'SECRETARY'
                                                ? 'border-sky-400 text-sky-700 hover:border-sky-600'
                                                : undefined
                                    }
                                >
                                    {defenseMinutesButtonLabel}
                                </Button>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                                <div
                                    data-testid="desktop-sticky-score-pill"
                                    className="flex items-center gap-2 py-1 px-2.5 rounded-xl border bg-teal-50/70 border-teal-200 text-xs"
                                >
                                    <span className="font-semibold text-slate-600">Tổng:</span>
                                    <strong className="mono tabular-nums font-extrabold text-sm text-teal-800">
                                        {totalScore.toFixed(2)}/{Number(rubricInfo?.totalMaxScore || 10).toFixed(0)}đ
                                    </strong>
                                    <span className="font-bold" style={{ color: gradeInfo.color }}>
                                        {gradeInfo.label}
                                    </span>
                                    {projectedWeightedScore !== null && (
                                        <Tooltip title="Điểm tổng kết dự kiến (20% GVHD + 80% Hội đồng)">
                                            <span className="mono tabular-nums text-teal-700 font-semibold cursor-help">
                                                · TK ~{projectedWeightedScore.toFixed(2)}
                                            </span>
                                        </Tooltip>
                                    )}
                                    <span className="text-slate-300">|</span>
                                    {firstEmptyTarget && !scoreLocked ? (
                                        <Tooltip title="Nhảy đến tiêu chí chưa chấm đầu tiên">
                                            <button
                                                type="button"
                                                onClick={handleJumpToFirstEmptyCriterion}
                                                className="mono font-semibold text-amber-700 hover:text-amber-900 bg-transparent border-0 p-0 cursor-pointer underline decoration-dotted underline-offset-2"
                                            >
                                                {scoredCount}/{allCriteria.length} mục
                                            </button>
                                        </Tooltip>
                                    ) : (
                                        <span className="mono font-semibold text-emerald-700">
                                            {scoredCount}/{allCriteria.length} mục
                                        </span>
                                    )}
                                </div>
                                <Tooltip title={!scoreLocked ? 'Vui lòng nộp và khóa phiếu chấm trước khi xuất PDF' : ''}>
                                    <Button
                                        icon={<FilePdfOutlined />}
                                        onClick={handleExportPdf}
                                        loading={exporting}
                                        disabled={!scoreLocked}
                                    >
                                        Xuất PDF
                                    </Button>
                                </Tooltip>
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

                {/* Score Discrepancy >= 1.5 Warning */}
                {scoreDiscrepancy?.hasWarning && (
                    <Alert
                        type="warning"
                        showIcon
                        title="Cảnh báo lệch điểm giữa các thành viên Hội đồng"
                        description={`Chênh lệch điểm hiện tại là ${Number(scoreDiscrepancy.delta).toFixed(2)} điểm (ngưỡng quy chế >= ${scoreDiscrepancy.threshold ?? 1.5} điểm, thấp nhất ${scoreDiscrepancy.minScore} – cao nhất ${scoreDiscrepancy.maxScore}). Hội đồng cần trao đổi thống nhất trước khi khóa sổ điểm.`}
                    />
                )}

                {/* Locked Warning */}
                {scoreLocked && (
                    <div className="bg-amber-50/90 border border-amber-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-amber-900">
                        <div className="flex items-start gap-3">
                            <LockOutlined className="text-amber-600 text-base mt-0.5 shrink-0" />
                            <div className="text-xs sm:text-sm leading-relaxed">
                                <strong>Đã nộp và khóa phiếu chấm cá nhân:</strong> Điểm số đã nộp vào biên bản Hội đồng và không thể thay đổi trực tiếp.
                            </div>
                        </div>
                        {nextCandidate && (
                            <Button
                                size="small"
                                type="primary"
                                icon={<RightOutlined />}
                                onClick={() => confirmNavigate(`/lecturer/grading/sheet/${nextCandidate.id}`)}
                                className="bg-teal-700 hover:!bg-teal-800 border-teal-700 shrink-0"
                            >
                                Chấm SV tiếp: {nextCandidate.studentName}
                            </Button>
                        )}
                    </div>
                )}

                {/* Student & Topic Bento Banner */}
                {isMobile ? (
                    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                        <div className="h-1 w-full bg-gradient-to-r from-teal-600 via-teal-500 to-sky-500" />
                        <div className="p-3.5 space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                    {(shiftLabel || orderInShiftLabel) && (
                                        <Tag color="gold" className="m-0 font-semibold text-[11px]">
                                            {orderInShiftLabel || 'SV'} · {registration?.defenseSessionShift === 'AFTERNOON' ? 'Chiều' : 'Sáng'}
                                        </Tag>
                                    )}
                                    <h2 className="text-base font-bold text-slate-900 m-0" id="sheet-student-name">
                                        {registration?.student?.fullName || 'Sinh viên'}
                                    </h2>
                                </div>
                                <span className="mono text-[11px] font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded border border-slate-200" id="sheet-student-mssv">
                                    {registration?.student?.code || '—'}
                                    {registration?.student?.studentProfile?.className ? ` · ${registration.student.studentProfile.className}` : ''}
                                </span>
                            </div>

                            <div>
                                <div
                                    className={`text-xs font-semibold text-slate-800 leading-relaxed ${titleExpanded ? '' : 'line-clamp-2'}`}
                                    id="sheet-topic-title"
                                >
                                    {effectiveTitle}
                                </div>
                                {effectiveTitle && effectiveTitle.length > 90 && (
                                    <button
                                        type="button"
                                        onClick={() => setTitleExpanded((prev) => !prev)}
                                        className="text-[11px] font-semibold text-teal-700 mt-0.5 bg-transparent border-0 p-0 cursor-pointer"
                                    >
                                        {titleExpanded ? 'Thu gọn tên đề tài' : 'Xem đầy đủ tên đề tài'}
                                    </button>
                                )}
                            </div>

                            {hasAdjustedTitle && (
                                <div className="flex items-start gap-1.5 rounded-lg border border-sky-200 bg-sky-50/80 px-2.5 py-1 text-[11px] text-sky-900">
                                    <SwapOutlined className="text-sky-600 mt-0.5 shrink-0" />
                                    <span>
                                        <strong>Đã điều chỉnh tên đề tài</strong> — Tên gốc: <em>{originalTitle}</em>
                                    </span>
                                </div>
                            )}

                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-600 pt-0.5">
                                {registration?.topic?.mentor?.fullName && (
                                    <span>
                                        GVHD:{' '}
                                        <strong className="text-slate-800">
                                            {formatMentorDisplayName(registration.topic.mentor)}
                                        </strong>
                                    </span>
                                )}
                                <span>
                                    Điểm GVHD:{' '}
                                    <strong className="mono text-teal-800">
                                        {advisorScore !== null && advisorScore !== undefined ? Number(advisorScore).toFixed(2) : 'Chưa có'}
                                    </strong>
                                </span>
                                <span>
                                    HĐ: <strong>{lockedScorerCount}/{activeScorerCount}</strong> khóa
                                </span>
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                        <div className="h-1.5 w-full bg-gradient-to-r from-teal-600 via-teal-500 to-sky-500" />
                        <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-5">
                            <div className="space-y-2 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    {(shiftLabel || orderInShiftLabel) && (
                                        <Tag color="gold" icon={<CalendarOutlined />} className="m-0 font-semibold">
                                            {shiftLabel || 'Ca bảo vệ'}{orderInShiftLabel ? ` · ${orderInShiftLabel}` : ''}
                                        </Tag>
                                    )}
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

                                {hasAdjustedTitle && (
                                    <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50/80 px-3 py-1.5 text-xs text-sky-900">
                                        <SwapOutlined className="text-sky-600 mt-0.5 shrink-0" />
                                        <div>
                                            <span className="font-semibold">Đề tài đã được điều chỉnh tên.</span>{' '}
                                            <span className="text-sky-800">Tên đề tài gốc trước điều chỉnh: <em>{originalTitle}</em></span>
                                        </div>
                                    </div>
                                )}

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
                                                {formatMentorDisplayName(registration.topic.mentor)}
                                            </strong>
                                        </span>
                                    )}
                                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-50 border border-slate-200/80 px-2.5 py-0.5 text-slate-700">
                                        Tiến độ HĐ: <strong>{lockedScorerCount}/{activeScorerCount}</strong> thành viên đã khóa
                                    </span>
                                </div>
                            </div>

                            <div className="text-left lg:text-right bg-gradient-to-br from-teal-50 to-emerald-50/70 px-4 sm:px-5 py-3.5 rounded-xl border border-teal-200/90 shrink-0 w-full lg:w-auto lg:min-w-[235px]">
                                <div className="text-[11px] font-bold text-teal-800 uppercase tracking-wider">Tổng Điểm Phiếu Chấm</div>
                                <div className="mono text-3xl font-black text-teal-800 leading-tight mt-0.5" id="sheet-total-score">
                                    {totalScore.toFixed(2)}
                                </div>
                                <div className="text-xs font-bold mt-1" style={{ color: gradeInfo.color }} id="sheet-grade-text">
                                    XẾP LOẠI: {gradeInfo.label}
                                </div>
                                <div className="mt-2 pt-2 border-t border-teal-200/80 text-[11px] text-teal-900 space-y-1">
                                    <div className="flex items-center justify-between lg:justify-end gap-2">
                                        <span>Điểm GVHD:</span>
                                        <strong className="mono">
                                            {advisorScore !== null && advisorScore !== undefined ? `${Number(advisorScore).toFixed(2)} / 10` : 'Chưa có'}
                                        </strong>
                                    </div>
                                    {projectedWeightedScore !== null && (
                                        <div className="flex items-center justify-between lg:justify-end gap-2 text-teal-800">
                                            <span>Dự kiến tổng kết (TBC):</span>
                                            <strong className="mono">{projectedWeightedScore.toFixed(2)} / 10</strong>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Main Defense Workspace: Left Reference Column (Desktop) + Right Rubric Column */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                    {/* Left Column: Thông tin cần nắm trong ngày bảo vệ (chỉ inline trên Desktop/Tablet, Mobile mở qua Drawer Hồ sơ) */}
                    {!isMobile && (
                    <div className="xl:col-span-5 space-y-4 xl:sticky xl:top-20 xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto xl:pr-1">
                        {/* Khối 1: Phiếu nhận xét & Điểm GVHD */}
                        <div className="rounded-2xl border border-teal-200/90 bg-white shadow-sm overflow-hidden">
                            <div className="px-4 py-3 bg-gradient-to-r from-teal-50 via-emerald-50/70 to-white border-b border-teal-200/70 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <SafetyCertificateOutlined className="text-teal-700 text-base" />
                                    <div>
                                        <div className="text-sm font-bold text-slate-900">Phiếu nhận xét của Giảng viên hướng dẫn</div>
                                        <div className="text-[11px] text-slate-600">Thông tin đối chiếu trọng yếu khi chấm bảo vệ</div>
                                    </div>
                                </div>
                                {bm04Info?.finalPdfFileUrl && (
                                    <Button
                                        size="small"
                                        icon={<FilePdfOutlined />}
                                        onClick={() => handleOpenPdfPreview(
                                            { assetId: bm04Info.finalPdfAssetId, fileUrl: bm04Info.finalPdfFileUrl },
                                            'Phiếu nhận xét của Giảng viên hướng dẫn'
                                        )}
                                    >
                                        Xem bản PDF
                                    </Button>
                                )}
                            </div>

                            {bm04Info ? (
                                <div className="p-4 space-y-3 text-xs">
                                    <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {(() => {
                                                const recKey = bm04Info.defenseRecommendation || bm04Info.conclusion || bm04Info.status;
                                                const recCfg = BM04_RECOMMENDATION_LABELS[recKey];
                                                return recCfg
                                                    ? <Tag color={recCfg.color} className="m-0 font-semibold">{recCfg.label}</Tag>
                                                    : <Tag color="blue" className="m-0">{recKey || 'Đã xác nhận'}</Tag>;
                                            })()}
                                            {bm04Info.programOutcome && BM04_OUTCOME_LABELS[bm04Info.programOutcome] && (
                                                <Tag color={BM04_OUTCOME_LABELS[bm04Info.programOutcome].color} className="m-0">
                                                    {BM04_OUTCOME_LABELS[bm04Info.programOutcome].label}
                                                </Tag>
                                            )}
                                        </div>
                                        {advisorScore !== null && advisorScore !== undefined ? (
                                            <Tag color="cyan" className="m-0 font-mono text-xs font-bold px-2.5 py-0.5">
                                                Điểm GVHD: {Number(advisorScore).toFixed(2)} / 10
                                            </Tag>
                                        ) : (
                                            <Tag color="warning" className="m-0">Chưa có điểm GVHD</Tag>
                                        )}
                                    </div>

                                    <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl bg-white">
                                        {[
                                            { label: '1. Hình thức báo cáo tốt nghiệp', value: bm04Info.thesisFormatScore },
                                            { label: '2. Nội dung nghiên cứu & phương pháp', value: bm04Info.researchContentScore },
                                            { label: '3. Tính ứng dụng & triển vọng', value: bm04Info.applicabilityScore },
                                            { label: '4. Thái độ & ý thức làm việc của SV', value: bm04Info.attitudeScore },
                                        ].map((crit) => (
                                            <div key={crit.label} className="p-2.5 space-y-1">
                                                <div className="text-[11px] font-bold text-slate-600">{crit.label}</div>
                                                <div className="text-[12.5px] text-slate-800 leading-relaxed whitespace-pre-line">
                                                    {crit.value || '—'}
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    {bm04Info.generalNotes && (
                                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 leading-relaxed">
                                            <div className="font-semibold text-slate-800 mb-0.5">Ghi chú thêm của GVHD:</div>
                                            <div>{bm04Info.generalNotes}</div>
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <div className="p-4 text-xs text-slate-500">
                                    Chưa có dữ liệu Phiếu nhận xét của Giảng viên hướng dẫn.
                                </div>
                            )}
                        </div>

                        {/* Khối 2: Tóm tắt quá trình hướng dẫn */}
                        <div className="rounded-2xl border border-emerald-200/80 bg-white shadow-sm overflow-hidden">
                            <div className="px-4 py-3 bg-gradient-to-r from-emerald-50/80 via-sky-50/40 to-white border-b border-emerald-200/70 flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <CheckCircleOutlined className="text-emerald-600 text-base" />
                                    <div className="text-sm font-bold text-slate-900">Tóm tắt quá trình hướng dẫn</div>
                                </div>
                                {bm03Summary?.finalPdfFileUrl && (
                                    <Button
                                        size="small"
                                        icon={<FilePdfOutlined />}
                                        onClick={() => handleOpenPdfPreview(
                                            { assetId: bm03Summary.finalPdfAssetId, fileUrl: bm03Summary.finalPdfFileUrl },
                                            'Phiếu theo dõi quá trình hướng dẫn'
                                        )}
                                    >
                                        Xem bản PDF
                                    </Button>
                                )}
                            </div>
                            {bm03Summary ? (
                                <div className="p-4 space-y-2.5 text-xs">
                                    <div className="grid grid-cols-3 gap-2">
                                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                                            <div className="text-[11px] text-slate-500">Số buổi gặp</div>
                                            <div className="font-bold text-sm text-slate-900 mt-0.5">
                                                {bm03Summary.meetingCount} buổi
                                            </div>
                                        </div>
                                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                                            <div className="text-[11px] text-slate-500">Mốc Giữa kỳ</div>
                                            <div className="mt-1">
                                                {bm03Summary.midterm ? (
                                                    <Tag color={BM03_CONCLUSION_LABELS[bm03Summary.midterm.conclusion]?.color || 'default'} className="m-0 text-[11px]">
                                                        {BM03_CONCLUSION_LABELS[bm03Summary.midterm.conclusion]?.label || bm03Summary.midterm.conclusion}
                                                    </Tag>
                                                ) : <span className="text-slate-400">Chưa có</span>}
                                            </div>
                                        </div>
                                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                                            <div className="text-[11px] text-slate-500">Mốc Cuối kỳ</div>
                                            <div className="mt-1">
                                                {bm03Summary.final ? (
                                                    <Tag color={BM03_CONCLUSION_LABELS[bm03Summary.final.conclusion]?.color || 'default'} className="m-0 text-[11px]">
                                                        {BM03_CONCLUSION_LABELS[bm03Summary.final.conclusion]?.label || bm03Summary.final.conclusion}
                                                    </Tag>
                                                ) : <span className="text-slate-400">Chưa có</span>}
                                            </div>
                                        </div>
                                    </div>
                                    {(bm03Summary.final?.comments || bm03Summary.midterm?.comments) && (
                                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 leading-relaxed">
                                            <span className="font-semibold text-slate-800">Nhận xét tiến độ gần nhất: </span>
                                            {bm03Summary.final?.comments || bm03Summary.midterm?.comments}
                                        </div>
                                    )}
                                    {Array.isArray(bm03Summary.meetings) && bm03Summary.meetings.length > 0 && (
                                        <div className="pt-1">
                                            <button
                                                type="button"
                                                aria-expanded={meetingsExpanded}
                                                onClick={() => setMeetingsExpanded((prev) => !prev)}
                                                className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50/60 hover:bg-emerald-50 text-emerald-900 font-semibold transition-colors cursor-pointer"
                                            >
                                                <span>
                                                    {meetingsExpanded
                                                        ? 'Thu gọn danh sách buổi gặp mặt'
                                                        : `Xem chi tiết ${bm03Summary.meetings.length} buổi gặp mặt với GVHD`}
                                                </span>
                                                {meetingsExpanded ? <UpOutlined className="text-[11px]" /> : <DownOutlined className="text-[11px]" />}
                                            </button>
                                            {meetingsExpanded && (
                                                <div className="mt-2 space-y-2 max-h-[340px] overflow-y-auto pr-1">
                                                    {bm03Summary.meetings.map((m, idx) => (
                                                        <div key={m.id || idx} className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1.5">
                                                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                                                <div className="flex items-center gap-1.5">
                                                                    <Tag color="teal" className="m-0 font-semibold">Buổi {m.order || idx + 1}</Tag>
                                                                    <span className="font-semibold text-slate-800">
                                                                        {m.meetingDate ? dayjs(m.meetingDate).format('DD/MM/YYYY') : '—'}
                                                                    </span>
                                                                    <span className="text-[11px] text-slate-500">
                                                                        · {m.meetingMode === 'MICROSOFT_TEAMS' || m.meetingMode === 'ONLINE' ? 'Trực tuyến' : 'Trực tiếp'}
                                                                    </span>
                                                                </div>
                                                                {m.advisorSignedAt && (
                                                                    <Tag color="success" className="m-0 text-[10px]">Đã ký</Tag>
                                                                )}
                                                            </div>
                                                            {m.title && (
                                                                <div className="text-slate-800 leading-relaxed whitespace-pre-line">
                                                                    <span className="font-semibold text-slate-700">Nội dung trao đổi: </span>
                                                                    {m.title}
                                                                </div>
                                                            )}
                                                            {m.content && m.content !== m.title && (
                                                                <div className="text-slate-700 leading-relaxed whitespace-pre-line">
                                                                    <span className="font-semibold text-slate-700">Kết quả thực hiện: </span>
                                                                    {m.content}
                                                                </div>
                                                            )}
                                                            {m.remainingIssues && (
                                                                <div className="text-amber-900 leading-relaxed whitespace-pre-line">
                                                                    <span className="font-semibold">Vấn đề tồn đọng: </span>
                                                                    {m.remainingIssues}
                                                                </div>
                                                            )}
                                                            {m.nextSteps && (
                                                                <div className="text-slate-700 leading-relaxed whitespace-pre-line">
                                                                    <span className="font-semibold text-slate-700">Kế hoạch tiếp theo: </span>
                                                                    {m.nextSteps}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <div className="p-4 text-xs text-slate-500">
                                    Chưa có dữ liệu tóm tắt quá trình hướng dẫn.
                                </div>
                            )}
                        </div>

                        {/* Khối 3: Tài liệu số bổ trợ (gọn, mở Modal khi cần) */}
                        <div className="rounded-2xl border border-amber-200/80 bg-white shadow-sm overflow-hidden">
                            <div className="px-4 py-3 bg-gradient-to-r from-amber-50/80 via-orange-50/40 to-white border-b border-amber-200/70">
                                <div className="text-sm font-bold text-slate-900">Tài liệu số bổ trợ</div>
                                <div className="text-[11px] text-slate-500">Nhấp vào tài liệu để xem trước hoặc mở nhanh trực tiếp (hạn chế tải về)</div>
                            </div>
                            <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                                {[
                                    {
                                        key: 'slide',
                                        label: 'Slide trình bày',
                                        file: resolvedDossier?.slide,
                                        icon: <FilePptOutlined className="text-amber-600 text-base" />,
                                        previewLabel: 'Xem',
                                    },
                                    {
                                        key: 'video',
                                        label: 'Video Demo',
                                        file: resolvedDossier?.demoVideo,
                                        icon: <PlayCircleOutlined className="text-teal-600 text-base" />,
                                        previewLabel: 'Phát',
                                    },
                                    {
                                        key: 'pdf',
                                        label: 'Báo cáo PDF',
                                        file: resolvedDossier?.reportPdf,
                                        icon: <FilePdfOutlined className="text-rose-600 text-base" />,
                                        previewLabel: 'Xem',
                                    },
                                    {
                                        key: 'word',
                                        label: 'Báo cáo Word',
                                        file: resolvedDossier?.reportWord,
                                        icon: <FileWordOutlined className="text-blue-600 text-base" />,
                                        previewLabel: 'Xem',
                                    },
                                ].map((item) => {
                                    const hasFile = Boolean(item.file && (item.file.assetId || item.file.fileUrl || item.file.demoVideoExternalUrl));
                                    return (
                                        <div
                                            key={item.key}
                                            className={`p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-2 ${hasFile ? 'hover:border-teal-400 hover:bg-teal-50/30 transition-colors' : ''}`}
                                        >
                                            <div
                                                className={`flex items-center gap-2 min-w-0 flex-1 ${hasFile ? 'cursor-pointer' : ''}`}
                                                onClick={() => hasFile && handleOpenDocPreview(item.key, item.file, item.file.fileName || item.label)}
                                            >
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
                                                    <Button
                                                        size="small"
                                                        type="primary"
                                                        ghost
                                                        icon={item.key === 'video' ? <PlayCircleOutlined /> : <EyeOutlined />}
                                                        onClick={() => handleOpenDocPreview(item.key, item.file, item.file.fileName || item.label)}
                                                    >
                                                        {item.previewLabel}
                                                    </Button>
                                                    <Tooltip title="Tải về máy">
                                                        <Button
                                                            size="small"
                                                            icon={<DownloadOutlined />}
                                                            aria-label={`Tải ${item.label}`}
                                                            onClick={() => handleDownloadDossierFile(item.file)}
                                                        />
                                                    </Tooltip>
                                                </div>
                                            ) : (
                                                <Tag color="default" className="m-0">Chưa nộp</Tag>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                    )}

                    {/* Right Column: Phiếu Chấm Điểm Rubric */}
                    <div className={isMobile ? 'col-span-1 space-y-4' : 'xl:col-span-7 space-y-5'}>
                {/* Tiêu Chí Đánh Giá Khóa Luận */}
                <div className="rounded-2xl border border-teal-200/90 bg-white shadow-sm overflow-hidden">
                    <div className="px-4 py-3 sm:px-5 sm:py-4 bg-gradient-to-r from-teal-700 via-teal-600 to-emerald-600 text-white flex items-center justify-between flex-wrap gap-2">
                        <div>
                            <div className="text-sm sm:text-base font-bold text-white">Phiếu Đánh Giá Điểm Bảo Vệ Theo Tiêu Chí</div>
                            <div className="text-xs text-teal-100 mt-0.5">Chọn mức đánh giá nhanh hoặc nhập điểm trực tiếp (0.01đ) cho từng tiêu chí</div>
                        </div>
                        {!isMobile && (
                            <div className="flex items-center gap-2 flex-wrap">
                                <span
                                    className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-white text-teal-800 shadow-2xs"
                                    id="rubric-total-scale-tag"
                                >
                                    Thang điểm chuẩn Viện: {rubricInfo?.totalMaxScore || 10.0}đ
                                </span>
                                <Tag icon={<SafetyCertificateOutlined />} className="m-0 text-teal-900 bg-teal-50 border-teal-200 font-medium">
                                    Tiêu chí chuẩn do Quản trị viên ban hành
                                </Tag>
                            </div>
                        )}
                    </div>

                    <div className="p-3 sm:p-5">
                        <RubricQuickScore
                            categories={categories}
                            policy={scoreLevelPolicy}
                            scoresMap={scoresMap}
                            commentsMap={commentsMap}
                            disabled={scoreLocked}
                            onScoresChange={handleScoresChange}
                            onCommentChange={handleCommentChange}
                            compact={isMobile ? true : undefined}
                            defaultCompact={true}
                            allowCompactToggle={!isMobile}
                            collapsibleGroups={isMobile}
                            hideTopSummary={isMobile}
                            focusGroupRequest={focusGroupRequest}
                        />

                        {/* General Comment */}
                        <div className="mt-5 p-3.5 sm:p-4 rounded-xl bg-amber-50/50 border border-amber-200/80">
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
                                    className="text-amber-700 border-amber-400 hover:border-amber-600 min-h-[36px] sm:min-h-0"
                                >
                                    AI Gợi ý nhận xét
                                </Button>
                            </div>
                            <textarea
                                className="input-field rounded-xl border-slate-300 focus:border-teal-600"
                                rows={isMobile ? 2 : 3}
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
                {isMobile ? (
                    <div className="rounded-2xl border border-slate-200 bg-white px-3.5 py-3 shadow-sm flex items-center justify-between gap-2">
                        <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900">Gợi ý câu hỏi phản biện AI</div>
                            <div className="text-[11px] text-slate-500 truncate">
                                {defenseQuestions.length > 0
                                    ? `Đã có ${defenseQuestions.length} câu hỏi gợi ý sẵn sàng`
                                    : 'Tạo câu hỏi chất vấn sinh viên theo 3 cấp độ'}
                            </div>
                        </div>
                        <Button
                            size="small"
                            icon={<QuestionCircleOutlined />}
                            onClick={() => setQuestionsDrawerOpen(true)}
                            className="text-teal-700 border-teal-500 min-h-[40px] shrink-0"
                        >
                            {defenseQuestions.length > 0 ? 'Xem câu hỏi' : 'Mở gợi ý AI'}
                        </Button>
                    </div>
                ) : (
                <div className="rounded-2xl border border-indigo-200/80 bg-white shadow-sm overflow-hidden">
                    <div className="px-5 py-4 bg-gradient-to-r from-indigo-50/90 via-violet-50/60 to-white border-b border-indigo-200/70 flex justify-between items-center flex-wrap gap-2">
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
                )}
                    </div>
                </div>

                {/* Modal: Xem trước PDF theo yêu cầu */}
                <PdfPreviewModal
                    open={pdfPreview.open}
                    onCancel={() => setPdfPreview((prev) => ({ ...prev, open: false }))}
                    url={pdfPreview.url}
                    title={pdfPreview.title}
                />

                {/* Modal: Xem trước nhanh Slide / Word / Video */}
                <Modal
                    open={docPreview.open}
                    onCancel={() => setDocPreview((prev) => ({ ...prev, open: false }))}
                    title={docPreview.title || 'Xem trước tài liệu'}
                    width="min(960px, 96vw)"
                    footer={null}
                    destroyOnHidden
                >
                    <div className="space-y-3">
                        <div className="flex items-center justify-end gap-2 flex-wrap">
                            {docPreview.rawUrl && (
                                <Button
                                    size="small"
                                    type="primary"
                                    ghost
                                    icon={<EyeOutlined />}
                                    onClick={() => window.open(docPreview.rawUrl, '_blank', 'noopener,noreferrer')}
                                >
                                    Mở ở tab mới
                                </Button>
                            )}
                            {docPreview.file && (
                                <Button
                                    size="small"
                                    icon={<DownloadOutlined />}
                                    onClick={() => handleDownloadDossierFile(docPreview.file)}
                                >
                                    Tải về máy
                                </Button>
                            )}
                        </div>
                        {docPreview.kind === 'video' && (
                            <video
                                controls
                                className="w-full max-h-[70vh] rounded-lg bg-black"
                                src={docPreview.url}
                            />
                        )}
                        {(docPreview.kind === 'office' || docPreview.kind === 'iframe') && (
                            <iframe
                                title={docPreview.title}
                                src={docPreview.url}
                                className="w-full h-[72vh] rounded-lg border border-slate-200 bg-white"
                                allowFullScreen
                            />
                        )}
                        {docPreview.kind === 'fallback' && (
                            <div className="p-6 rounded-xl border border-slate-200 bg-slate-50 text-center space-y-2">
                                <div className="text-sm font-semibold text-slate-800">
                                    Trình xem trực tuyến Office chỉ hỗ trợ đường dẫn HTTPS công khai.
                                </div>
                                <div className="text-xs text-slate-600">
                                    Bạn có thể bấm <strong>Mở ở tab mới</strong> hoặc <strong>Tải về máy</strong> ở góc trên để xem nhanh tài liệu này.
                                </div>
                            </div>
                        )}
                    </div>
                </Modal>

                {/* Drawer: Xem Báo cáo PDF, Tài liệu & Phiếu nhận xét GVHD ngay khi chấm */}
                <Drawer
                    title="Hồ sơ Tài liệu & Nhận xét GVHD"
                    placement="right"
                    size={isMobile ? '100vw' : 680}
                    styles={{ body: { padding: isMobile ? 12 : 20 } }}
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
                        <Tabs
                            defaultActiveKey="bm04"
                            size={isMobile ? 'small' : 'middle'}
                            items={[
                                {
                                    key: 'bm04',
                                    label: advisorScore !== null && advisorScore !== undefined
                                        ? `Nhận xét GVHD (${Number(advisorScore).toFixed(1)}đ)`
                                        : 'Nhận xét GVHD',
                                    children: (
                                        <div className="text-xs space-y-2.5">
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
                                                            {resolvedDossier.bm04.advisorScore !== null && resolvedDossier.bm04.advisorScore !== undefined ? (
                                                                <Tag color="cyan" className="m-0 font-mono font-bold">
                                                                    Điểm GVHD: {Number(resolvedDossier.bm04.advisorScore).toFixed(2)} / 10
                                                                </Tag>
                                                            ) : (
                                                                <Tag color="warning" className="m-0">
                                                                    Chưa có điểm GVHD
                                                                </Tag>
                                                            )}
                                                        </div>
                                                        {resolvedDossier.bm04.finalPdfFileUrl && (
                                                            <Button
                                                                size="small"
                                                                icon={<EyeOutlined />}
                                                                onClick={() => handleOpenPdfPreview(
                                                                    { assetId: resolvedDossier.bm04.finalPdfAssetId, fileUrl: resolvedDossier.bm04.finalPdfFileUrl },
                                                                    'Phiếu nhận xét của Giảng viên hướng dẫn'
                                                                )}
                                                            >
                                                                Xem bản PDF
                                                            </Button>
                                                        )}
                                                    </div>

                                                    {(resolvedDossier.bm04.thesisFormatScore != null
                                                        || resolvedDossier.bm04.researchContentScore != null
                                                        || resolvedDossier.bm04.applicabilityScore != null
                                                        || resolvedDossier.bm04.attitudeScore != null) && (
                                                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg bg-slate-50/50">
                                                            <div className="p-2.5">
                                                                <div className="text-[11px] font-semibold text-slate-500">1. Hình thức báo cáo</div>
                                                                <div className="text-slate-800 mt-0.5 leading-relaxed">{resolvedDossier.bm04.thesisFormatScore ?? '—'}</div>
                                                            </div>
                                                            <div className="p-2.5">
                                                                <div className="text-[11px] font-semibold text-slate-500">2. Nội dung nghiên cứu</div>
                                                                <div className="text-slate-800 mt-0.5 leading-relaxed">{resolvedDossier.bm04.researchContentScore ?? '—'}</div>
                                                            </div>
                                                            <div className="p-2.5">
                                                                <div className="text-[11px] font-semibold text-slate-500">3. Tính ứng dụng</div>
                                                                <div className="text-slate-800 mt-0.5 leading-relaxed">{resolvedDossier.bm04.applicabilityScore ?? '—'}</div>
                                                            </div>
                                                            <div className="p-2.5">
                                                                <div className="text-[11px] font-semibold text-slate-500">4. Thái độ làm việc</div>
                                                                <div className="text-slate-800 mt-0.5 leading-relaxed">{resolvedDossier.bm04.attitudeScore ?? '—'}</div>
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
                                    ),
                                },
                                {
                                    key: 'files',
                                    label: 'Tài liệu số',
                                    children: (
                                        <div className="grid grid-cols-1 gap-2.5 text-xs">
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
                                                        className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-2"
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
                                                            <div className="flex items-center gap-1.5 shrink-0">
                                                                <Button
                                                                    size="small"
                                                                    type="primary"
                                                                    ghost
                                                                    icon={item.key === 'video' ? <PlayCircleOutlined /> : <EyeOutlined />}
                                                                    onClick={() => handleOpenDocPreview(item.key, item.file, item.file.fileName || item.label)}
                                                                    className="min-h-[36px] sm:min-h-0"
                                                                >
                                                                    {item.key === 'video' ? 'Phát' : 'Xem'}
                                                                </Button>
                                                                <Button
                                                                    size="small"
                                                                    icon={<DownloadOutlined />}
                                                                    aria-label={`Tải ${item.label}`}
                                                                    onClick={() => handleDownloadDossierFile(item.file)}
                                                                    className="min-h-[36px] sm:min-h-0"
                                                                />
                                                            </div>
                                                        ) : (
                                                            <Tag color="default" style={{ marginInlineEnd: 0 }}>Chưa nộp</Tag>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ),
                                },
                                {
                                    key: 'bm03',
                                    label: 'Quá trình hướng dẫn',
                                    children: (
                                        <div className="text-xs space-y-2.5">
                                            {bm03Summary ? (
                                                <div className="p-3.5 bg-white border border-slate-200 rounded-lg space-y-3">
                                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                                        <span className="font-semibold text-slate-800">
                                                            Tổng số buổi hướng dẫn: {bm03Summary.meetingCount} buổi
                                                        </span>
                                                        {bm03Summary.finalPdfFileUrl && (
                                                            <Button
                                                                size="small"
                                                                icon={<EyeOutlined />}
                                                                onClick={() => handleOpenPdfPreview(
                                                                    { assetId: bm03Summary.finalPdfAssetId, fileUrl: bm03Summary.finalPdfFileUrl },
                                                                    'Phiếu theo dõi quá trình hướng dẫn'
                                                                )}
                                                            >
                                                                Xem bản PDF
                                                            </Button>
                                                        )}
                                                    </div>
                                                    <div className="grid grid-cols-2 gap-2">
                                                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                                                            <div className="text-[11px] text-slate-500">Mốc Giữa kỳ</div>
                                                            <div className="mt-1">
                                                                {bm03Summary.midterm ? (
                                                                    <Tag color={BM03_CONCLUSION_LABELS[bm03Summary.midterm.conclusion]?.color || 'default'} className="m-0">
                                                                        {BM03_CONCLUSION_LABELS[bm03Summary.midterm.conclusion]?.label || bm03Summary.midterm.conclusion}
                                                                    </Tag>
                                                                ) : <span className="text-slate-400">Chưa có</span>}
                                                            </div>
                                                        </div>
                                                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                                                            <div className="text-[11px] text-slate-500">Mốc Cuối kỳ</div>
                                                            <div className="mt-1">
                                                                {bm03Summary.final ? (
                                                                    <Tag color={BM03_CONCLUSION_LABELS[bm03Summary.final.conclusion]?.color || 'default'} className="m-0">
                                                                        {BM03_CONCLUSION_LABELS[bm03Summary.final.conclusion]?.label || bm03Summary.final.conclusion}
                                                                    </Tag>
                                                                ) : <span className="text-slate-400">Chưa có</span>}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    {(bm03Summary.final?.comments || bm03Summary.midterm?.comments) && (
                                                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 leading-relaxed">
                                                            <span className="font-semibold text-slate-800">Nhận xét tiến độ gần nhất: </span>
                                                            {bm03Summary.final?.comments || bm03Summary.midterm?.comments}
                                                        </div>
                                                    )}
                                                    {Array.isArray(bm03Summary.meetings) && bm03Summary.meetings.length > 0 && (
                                                        <div>
                                                            <button
                                                                type="button"
                                                                aria-expanded={meetingsExpanded}
                                                                onClick={() => setMeetingsExpanded((prev) => !prev)}
                                                                className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50/60 text-emerald-900 font-semibold cursor-pointer"
                                                            >
                                                                <span>
                                                                    {meetingsExpanded
                                                                        ? 'Thu gọn danh sách buổi gặp mặt'
                                                                        : `Xem chi tiết ${bm03Summary.meetings.length} buổi gặp mặt với GVHD`}
                                                                </span>
                                                                {meetingsExpanded ? <UpOutlined /> : <DownOutlined />}
                                                            </button>
                                                            {meetingsExpanded && (
                                                                <div className="mt-2 space-y-2">
                                                                    {bm03Summary.meetings.map((m, idx) => (
                                                                        <div key={m.id || idx} className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
                                                                            <div className="flex items-center justify-between gap-2">
                                                                                <span className="font-semibold text-slate-800">
                                                                                    Buổi {m.order || idx + 1} · {m.meetingDate ? dayjs(m.meetingDate).format('DD/MM/YYYY') : '—'}
                                                                                </span>
                                                                                {m.advisorSignedAt && <Tag color="success" className="m-0">Đã ký</Tag>}
                                                                            </div>
                                                                            {m.title && <div className="text-slate-800 whitespace-pre-line">{m.title}</div>}
                                                                            {m.nextSteps && (
                                                                                <div className="text-slate-600 whitespace-pre-line">
                                                                                    <strong>Kế hoạch:</strong> {m.nextSteps}
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            ) : (
                                                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-500">
                                                    Chưa có dữ liệu tóm tắt quá trình hướng dẫn.
                                                </div>
                                            )}
                                        </div>
                                    ),
                                },
                            ]}
                        />
                    )}
                </Drawer>

                {/* Drawer: Gợi ý câu hỏi phản biện AI */}
                <Drawer
                    title="Gợi ý câu hỏi phản biện AI"
                    placement="right"
                    size={isMobile ? '100vw' : 540}
                    styles={{ body: { padding: isMobile ? 12 : 20 } }}
                    open={questionsDrawerOpen}
                    onClose={() => setQuestionsDrawerOpen(false)}
                    extra={
                        <Button
                            size="small"
                            type="primary"
                            icon={<QuestionCircleOutlined />}
                            onClick={handleGenerateQuestions}
                            loading={aiQuestionsLoading}
                            style={{ background: '#0F766E', borderColor: '#0F766E' }}
                        >
                            {defenseQuestions.length > 0 ? 'Tạo lại' : 'Tạo câu hỏi'}
                        </Button>
                    }
                >
                    <div className="space-y-3">
                        <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                            Đề tài: <strong className="text-slate-800">{effectiveTitle}</strong>
                        </div>
                        {defenseQuestions.length === 0 ? (
                            <div className="text-center py-8 px-4 space-y-3">
                                <div className="text-slate-500 text-xs">
                                    Chưa có câu hỏi phản biện. Bấm nút bên dưới để AI đề xuất câu hỏi chất vấn sinh viên theo 3 cấp độ.
                                </div>
                                <Button
                                    type="primary"
                                    icon={<QuestionCircleOutlined />}
                                    onClick={handleGenerateQuestions}
                                    loading={aiQuestionsLoading}
                                    className="min-h-[40px]"
                                    style={{ background: '#0F766E', borderColor: '#0F766E' }}
                                >
                                    Gợi ý câu hỏi AI
                                </Button>
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {defenseQuestions.map((q, idx) => {
                                    const conf = LEVEL_CONFIG[q.level] || {
                                        label: q.levelLabel || q.level,
                                        color: 'default',
                                    };
                                    return (
                                        <div
                                            key={idx}
                                            className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/70 space-y-2"
                                        >
                                            <div className="flex justify-between items-center gap-2 flex-wrap">
                                                <Tag color={conf.color} style={{ marginInlineEnd: 0 }}>{q.levelLabel || conf.label}</Tag>
                                                <span className="mono text-[11px] text-slate-500">
                                                    {q.level === 'FOUNDATION' && 'Cấp 1: Nền tảng'}
                                                    {q.level === 'TECHNICAL_CHALLENGE' && 'Cấp 2: Kỹ thuật'}
                                                    {q.level === 'FUTURE_EXPANSION' && 'Cấp 3: Mở rộng'}
                                                </span>
                                            </div>
                                            <div className="text-xs sm:text-sm font-semibold text-slate-900 leading-relaxed">
                                                "{q.question}"
                                            </div>
                                            {q.purpose && (
                                                <div className="text-xs text-slate-600 italic leading-relaxed">
                                                    <span className="font-semibold not-italic">Mục đích:</span> {q.purpose}
                                                </div>
                                            )}
                                            <div className="flex justify-end pt-1.5 border-t border-dashed border-slate-200">
                                                <Button
                                                    size="small"
                                                    icon={<CopyOutlined />}
                                                    onClick={() => copyQuestion(q.question)}
                                                    className="min-h-[36px] sm:min-h-0"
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
                </Drawer>

                {/* Sticky Bottom Action Bar (Mobile < 768px) */}
                {isMobile && (
                    <div
                        data-testid="mobile-grading-bottom-bar"
                        className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 px-3 pt-2 pb-2.5 space-y-2 md:hidden shadow-[0_-4px_16px_rgba(15,23,42,0.08)]"
                        style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
                    >
                        <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                <span className="font-semibold text-slate-600">Tổng:</span>
                                <strong className="mono text-base text-teal-800" id="sheet-total-score">
                                    {totalScore.toFixed(2)}đ
                                </strong>
                                <span className="font-bold text-[11px] truncate" style={{ color: gradeInfo.color }} id="sheet-grade-text">
                                    {gradeInfo.label}
                                </span>
                                {projectedWeightedScore !== null && (
                                    <span className="mono text-[11px] text-teal-700 font-semibold">
                                        · TK ~{projectedWeightedScore.toFixed(2)}
                                    </span>
                                )}
                            </div>
                            {firstEmptyTarget && !scoreLocked ? (
                                <Button
                                    size="small"
                                    type="link"
                                    icon={<AimOutlined />}
                                    onClick={handleJumpToFirstEmptyCriterion}
                                    className="!px-1.5 !h-7 text-amber-700 font-semibold shrink-0"
                                >
                                    Còn {allCriteria.length - scoredCount} mục trống
                                </Button>
                            ) : (
                                <span className="mono text-[11px] font-semibold text-emerald-700 shrink-0">
                                    {scoredCount}/{allCriteria.length} mục
                                </span>
                            )}
                        </div>

                        {scoreLocked && nextCandidate ? (
                            <Button
                                type="primary"
                                icon={<RightOutlined />}
                                onClick={() => confirmNavigate(`/lecturer/grading/sheet/${nextCandidate.id}`)}
                                className="w-full min-h-[44px] font-semibold"
                                style={{ background: '#0F766E', borderColor: '#0F766E' }}
                            >
                                Chấm SV tiếp: {nextCandidate.studentName}
                            </Button>
                        ) : (
                            <div className="flex gap-2">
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
                                                Nộp &amp; Khóa phiếu
                                            </Button>
                                        </Tooltip>
                                    </Popconfirm>
                                </div>
                            </div>
                        )}
                    </div>
                )}
                <StudentDefenseMinutesModal
                    open={minutesModalOpen}
                    onClose={() => setMinutesModalOpen(false)}
                    registrationId={Number(registrationId)}
                    onChanged={() => scoreSheetQuery.refetch()}
                />
            </section>
        </QueryPanel>
    );
}
