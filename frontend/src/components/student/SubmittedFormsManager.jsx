import React, { useMemo, useState } from 'react';
import {
    Alert,
    Button,
    Descriptions,
    Empty,
    Input,
    Modal,
    Segmented,
    Space,
    Spin,
    Tag,
    Tooltip,
    Typography,
    message,
} from 'antd';
import {
    CheckCircleOutlined,
    ClockCircleOutlined,
    DownloadOutlined,
    ExclamationCircleOutlined,
    EyeOutlined,
    FilePdfOutlined,
    FileTextOutlined,
    FolderOpenOutlined,
    LinkOutlined,
    PrinterOutlined,
    SearchOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { useStudentRegistration } from '../../queries/registrationQueries';
import { useMyOutline } from '../../queries/outlineQueries';
import { useRegistrationTasks } from '../../queries/taskQueries';
import { useRegistrationBm02aRequests } from '../../queries/bm02aQueries';
import { useBM03Record, useRegistrationMeetingLogs } from '../../queries/meetingQueries';
import { useRegistrationCheckpoints } from '../../queries/checkpointQueries';
import { useBM04Record } from '../../queries/gradingQueries';
import { useDefenseDossier, useStudentArchive } from '../../queries/archiveQueries';
import { getAssetDownloadUrl } from '../../services/resumableUploadService';
import registrationService from '../../services/registrationService';
import BMSubmissionViewer from '../forms/BMSubmissionViewer';
import AcademicFormPrintModal from '../prints/AcademicFormPrintModal';
import ResponsiveTable from '../common/ResponsiveTable';
import BM02PrintSheet from '../prints/BM02PrintSheet';
import BM02APrintSheet from '../prints/BM02APrintSheet';
import BM03PrintSheet from '../prints/BM03PrintSheet';
import BM04PrintSheet from '../prints/BM04PrintSheet';

const { Text, Paragraph } = Typography;

const FORMAT_DATE_TIME = (value) => {
    if (!value) return '—';
    const d = dayjs(value);
    return d.isValid() ? d.format('DD/MM/YYYY HH:mm') : '—';
};

const PASSED_OUTLINE_STATUSES = new Set([
    'BM01_PASSED',
    'BM02_OPEN',
    'BM02_SUBMITTED',
    'BM02_NEEDS_REVISION',
    'BM02_RESUBMITTED',
    'BM02_APPROVED',
    'DECISION_ISSUED',
    'IN_PROGRESS',
    'IN_PROGRESS_BM03',
    'STOP_REVIEW_PENDING',
    'AUTO_NOT_ELIGIBLE',
    'TERMINATED_FAILED_PROGRESS',
    'BM03_PASSED',
    'BM04_REVIEW',
    'DEFENSE_READY',
    'DEFENSE_ELIGIBLE',
    'AWAITING_SCORES',
    'AWAITING_FINAL_APPROVAL',
    'DEFENSE_PASSED',
    'DEFENSE_FAILED',
    'DEFENDED',
    'COMPLETED',
    'ARCHIVED',
]);

const PASSED_REGISTRATION_FORM_STATUSES = new Set([
    'BM02_APPROVED',
    'DECISION_ISSUED',
    'IN_PROGRESS',
    'IN_PROGRESS_BM03',
    'STOP_REVIEW_PENDING',
    'AUTO_NOT_ELIGIBLE',
    'TERMINATED_FAILED_PROGRESS',
    'BM03_PASSED',
    'BM04_REVIEW',
    'DEFENSE_READY',
    'DEFENSE_ELIGIBLE',
    'AWAITING_SCORES',
    'AWAITING_FINAL_APPROVAL',
    'DEFENSE_PASSED',
    'DEFENSE_FAILED',
    'DEFENDED',
    'COMPLETED',
    'ARCHIVED',
]);

const DOSSIER_DOC_LABELS = {
    REPORT_PDF: 'Báo cáo tốt nghiệp (PDF)',
    REPORT_WORD: 'Báo cáo tốt nghiệp (Word)',
    SLIDE_PPTX: 'Bài trình bày bảo vệ (Slide)',
    DEMO_VIDEO: 'Video minh họa sản phẩm',
};

const STATUS_BADGE_MAP = {
    APPROVED: { color: 'success', defaultLabel: 'Đã duyệt' },
    PENDING: { color: 'processing', defaultLabel: 'Chờ duyệt' },
    NEEDS_REVISION: { color: 'error', defaultLabel: 'Cần chỉnh sửa' },
};

function resolveOutlineCategory(latestSub, outlineData, regStatus) {
    const raw = String(latestSub?.status || outlineData?.status || '').toUpperCase();
    if (['APPROVED', 'PASSED', 'BM01_PASSED'].includes(raw) || PASSED_OUTLINE_STATUSES.has(regStatus)) {
        return { category: 'APPROVED', label: 'Đã duyệt' };
    }
    if (['NEEDS_REVISION', 'REVISION_REQUIRED', 'REJECTED', 'BM01_NEEDS_REVISION'].includes(raw) || regStatus === 'BM01_NEEDS_REVISION') {
        return { category: 'NEEDS_REVISION', label: 'Cần chỉnh sửa' };
    }
    return { category: 'PENDING', label: 'Chờ duyệt' };
}

function resolveRegistrationFormCategory(submission, regStatus) {
    const raw = String(submission?.status || '').toUpperCase();
    if (['APPROVED', 'BM02_APPROVED'].includes(raw) || PASSED_REGISTRATION_FORM_STATUSES.has(regStatus)) {
        return { category: 'APPROVED', label: 'Đã duyệt' };
    }
    if (['NEEDS_REVISION', 'REVISION_REQUIRED', 'REJECTED', 'BM02_NEEDS_REVISION'].includes(raw) || regStatus === 'BM02_NEEDS_REVISION') {
        return { category: 'NEEDS_REVISION', label: 'Cần chỉnh sửa' };
    }
    return { category: 'PENDING', label: 'Chờ duyệt' };
}

function resolveAdjustmentCategory(status) {
    const raw = String(status || '').toUpperCase();
    if (['APPROVED', 'APPENDIX_ISSUED', 'PUBLISHED', 'COMPLETED', 'DIRECTOR_APPROVED'].includes(raw)) {
        return { category: 'APPROVED', label: 'Đã duyệt' };
    }
    if (['REJECTED', 'NEEDS_REVISION', 'RETURNED', 'CANCELLED'].includes(raw)) {
        return { category: 'NEEDS_REVISION', label: 'Cần chỉnh sửa' };
    }
    return { category: 'PENDING', label: 'Chờ duyệt' };
}

function resolveArchiveCategory(status) {
    const raw = String(status || '').toUpperCase();
    if (['APPROVED', 'ARCHIVED', 'COMPLETED', 'VERIFIED'].includes(raw)) {
        return { category: 'APPROVED', label: 'Đã duyệt' };
    }
    if (['REJECTED', 'ARCHIVE_REJECTED', 'ARCHIVE_INCOMPLETE', 'NEEDS_REVISION'].includes(raw)) {
        return { category: 'NEEDS_REVISION', label: 'Cần chỉnh sửa' };
    }
    return { category: 'PENDING', label: 'Chờ duyệt' };
}

function getVersionText(sub) {
    if (!sub) return null;
    if (sub.versionNo) return `v${sub.versionNo}`;
    if (sub.versionNumber) return `v${sub.versionNumber}`;
    if (sub.task?.taskType === 'BM01_RESUBMISSION') return 'v2';
    if (sub.task?.taskType === 'BM01_INITIAL_SUBMISSION') return 'v1';
    return null;
}

export default function SubmittedFormsManager({
    registration: registrationProp = null,
    user: userProp = null,
    scope: scopeProp = null,
    compact = false,
}) {
    const storeUser = useAuthStore((s) => s.user);
    const effectiveUser = userProp || storeUser;
    const effectiveScope = useMemo(
        () => scopeProp || queryKeys.scope(effectiveUser),
        [scopeProp, effectiveUser]
    );

    const [statusFilter, setStatusFilter] = useState('ALL');
    const [searchText, setSearchText] = useState('');
    const [downloadingId, setDownloadingId] = useState(null);

    // Detail modal state
    const [detailModal, setDetailModal] = useState({
        open: false,
        item: null,
    });

    // Print modal state
    const [printModal, setPrintModal] = useState({
        open: false,
        loading: false,
        type: null,
        title: '',
        payload: null,
    });

    const shouldFetchRegistration = Boolean(!registrationProp && effectiveUser?.id);
    const registrationQuery = useStudentRegistration(effectiveScope, {}, shouldFetchRegistration);
    const effectiveRegistration = registrationProp || registrationQuery.data?.data || registrationQuery.data || null;
    const regId = effectiveRegistration?.id || effectiveRegistration?.registrationId || null;
    const hasReg = Boolean(regId);

    const outlineQuery = useMyOutline(effectiveScope, hasReg);
    const tasksQuery = useRegistrationTasks(effectiveScope, regId, hasReg);
    const adjustmentQuery = useRegistrationBm02aRequests(effectiveScope, regId, hasReg);
    const progressRecordQuery = useBM03Record(effectiveScope, regId, hasReg);
    const meetingLogsQuery = useRegistrationMeetingLogs(effectiveScope, regId, hasReg);
    const checkpointsQuery = useRegistrationCheckpoints(effectiveScope, regId, hasReg);
    const evaluationRecordQuery = useBM04Record(effectiveScope, regId, hasReg);
    const archiveQuery = useStudentArchive(effectiveScope, regId);
    const dossierQuery = useDefenseDossier(effectiveScope, regId, { enabled: hasReg });

    const isInitialLoading =
        (shouldFetchRegistration && registrationQuery.isLoading) ||
        (hasReg && tasksQuery.isLoading && outlineQuery.isLoading && adjustmentQuery.isLoading);

    const tasks = useMemo(() => (Array.isArray(tasksQuery.data) ? tasksQuery.data : []), [tasksQuery.data]);
    const outlineData = outlineQuery.data || null;
    const adjustmentRequests = useMemo(
        () => (Array.isArray(adjustmentQuery.data) ? adjustmentQuery.data : []),
        [adjustmentQuery.data]
    );
    const progressRecord = progressRecordQuery.data || null;
    const meetingLogs = useMemo(
        () => (Array.isArray(meetingLogsQuery.data) ? meetingLogsQuery.data : []),
        [meetingLogsQuery.data]
    );
    const effectiveProgressMeetings = useMemo(() => {
        const fromRecord = Array.isArray(progressRecord?.meetings)
            ? progressRecord.meetings
            : (Array.isArray(progressRecord?.meetingEntries) ? progressRecord.meetingEntries : []);
        const raw = fromRecord.length > 0 ? fromRecord : meetingLogs;
        return (raw || [])
            .filter((entry) => !entry?.supersededBy && !entry?.isSuperseded)
            .sort((a, b) => {
                const dateDiff = new Date(a?.meetingDate || 0) - new Date(b?.meetingDate || 0);
                if (dateDiff !== 0) return dateDiff;
                return (a?.id || 0) - (b?.id || 0);
            });
    }, [progressRecord, meetingLogs]);
    const checkpoints = useMemo(
        () => (Array.isArray(checkpointsQuery.data) ? checkpointsQuery.data : []),
        [checkpointsQuery.data]
    );
    const evaluationRecord = evaluationRecordQuery.data || null;
    const archiveRecord = archiveQuery.data?.data?.archive || archiveQuery.data?.archive || null;
    const dossierRecord = dossierQuery.data?.data || dossierQuery.data || null;

    const regStatus = effectiveRegistration?.status || '';

    const submittedForms = useMemo(() => {
        if (!hasReg) return [];
        const rows = [];

        // 1. Đề cương đề tài ĐATN
        const outlineTasks = tasks.filter(
            (t) =>
                t.taskType === 'BM01' ||
                t.taskType === 'BM01_INITIAL_SUBMISSION' ||
                t.taskType === 'BM01_RESUBMISSION'
        );
        const outlineSubsFromTasks = outlineTasks
            .flatMap((t) => (t.submissions || []).map((sub) => ({ ...sub, task: t, isBM01: true })))
            .sort((a, b) => dayjs(b.submittedAt || b.createdAt).valueOf() - dayjs(a.submittedAt || a.createdAt).valueOf());

        const outlineSubsFromApi = Array.isArray(outlineData?.submissions)
            ? outlineData.submissions.map((sub) => ({ ...sub, isBM01: true }))
            : [];

        const mergedOutlineSubs = outlineSubsFromTasks.length > 0 ? outlineSubsFromTasks : outlineSubsFromApi;
        const latestOutlineSub = mergedOutlineSubs[0] || outlineData?.latestSubmission || null;
        const outlineAssetId = latestOutlineSub?.assetId || outlineData?.assetId || null;
        const outlineFileUrl =
            latestOutlineSub?.fileUrl ||
            outlineData?.fileUrl ||
            effectiveRegistration?.bm01PdfUrl ||
            null;

        if (latestOutlineSub || outlineAssetId || outlineFileUrl || outlineData?.submittedAt) {
            const statusInfo = resolveOutlineCategory(latestOutlineSub, outlineData, regStatus);
            const fallbackSubmission = latestOutlineSub || {
                id: outlineData?.id || `outline-${regId}`,
                fileName: outlineData?.fileName || 'De_cuong_de_tai_DATN.pdf',
                fileUrl: outlineFileUrl,
                assetId: outlineAssetId,
                submittedAt: outlineData?.submittedAt || outlineData?.updatedAt,
                feedback: outlineData?.feedback || outlineData?.reviewNote,
                content: outlineData?.content || null,
                isBM01: true,
            };

            rows.push({
                key: 'outline-form',
                kind: 'OUTLINE',
                formName: 'Đề cương đề tài ĐATN',
                versionLabel: getVersionText(latestOutlineSub) || (mergedOutlineSubs.length > 1 ? `v${mergedOutlineSubs.length}` : 'v1'),
                fileName: latestOutlineSub?.fileName || outlineData?.fileName || (outlineFileUrl || outlineAssetId ? 'Tệp đề cương PDF' : ''),
                submittedAt: latestOutlineSub?.submittedAt || latestOutlineSub?.createdAt || outlineData?.submittedAt || outlineData?.updatedAt || null,
                statusCategory: statusInfo.category,
                statusLabel: statusInfo.label,
                feedback:
                    latestOutlineSub?.feedback ||
                    latestOutlineSub?.reviewComment ||
                    outlineData?.feedback ||
                    outlineData?.reviewNote ||
                    '',
                assetId: outlineAssetId,
                fileUrl: outlineFileUrl,
                canViewDetail: true,
                canPrintA4: false,
                viewerSubmission: fallbackSubmission,
                viewerSubmissions: mergedOutlineSubs.length > 0 ? mergedOutlineSubs : [fallbackSubmission],
            });
        }

        // 2. Đơn đăng ký đề tài ĐATN
        const regFormTask = tasks.find((t) => t.taskType === 'BM02');
        const regFormSubs = Array.isArray(regFormTask?.submissions) ? regFormTask.submissions : [];
        const latestRegFormSub = effectiveRegistration?.currentBM02Submission || regFormSubs[0] || null;
        if (latestRegFormSub) {
            const statusInfo = resolveRegistrationFormCategory(latestRegFormSub, regStatus);
            rows.push({
                key: 'registration-form',
                kind: 'REGISTRATION_FORM',
                formName: 'Đơn đăng ký đề tài ĐATN',
                versionLabel: getVersionText(latestRegFormSub) || (regFormSubs.length > 1 ? `v${regFormSubs.length}` : 'v1'),
                fileName: latestRegFormSub.fileName || 'Biểu mẫu điện tử',
                submittedAt: latestRegFormSub.submittedAt || latestRegFormSub.createdAt || null,
                statusCategory: statusInfo.category,
                statusLabel: statusInfo.label,
                feedback:
                    latestRegFormSub.feedback ||
                    latestRegFormSub.revisionNote ||
                    latestRegFormSub.reviewComment ||
                    '',
                assetId: latestRegFormSub.assetId || null,
                fileUrl: latestRegFormSub.fileUrl || null,
                canViewDetail: true,
                canPrintA4: true,
                viewerSubmission: latestRegFormSub,
                viewerSubmissions: regFormSubs.length > 0 ? regFormSubs : [latestRegFormSub],
                printPayload: { submission: latestRegFormSub },
            });
        }

        // 3. Phiếu đề nghị điều chỉnh tên đề tài ĐATN
        const submittedAdjustments = adjustmentRequests.filter(
            (req) => req && req.status !== 'STUDENT_PREPARING'
        );
        submittedAdjustments.forEach((req, idx) => {
            const statusInfo = resolveAdjustmentCategory(req.status);
            rows.push({
                key: `title-adjustment-${req.id || idx}`,
                kind: 'TITLE_ADJUSTMENT',
                formName: 'Phiếu đề nghị điều chỉnh tên đề tài ĐATN',
                versionLabel: submittedAdjustments.length > 1 ? `Lần ${submittedAdjustments.length - idx}` : 'v1',
                fileName: req.proposedTitle || req.newTitle || 'Điều chỉnh tên đề tài',
                submittedAt: req.submittedAt || req.createdAt || null,
                statusCategory: statusInfo.category,
                statusLabel: statusInfo.label,
                feedback: req.advisorNote || req.departmentNote || req.rejectReason || req.reviewNote || '',
                assetId: req.assetId || null,
                fileUrl: req.fileUrl || null,
                canViewDetail: true,
                canPrintA4: true,
                detailData: req,
                printPayload: { request: req },
            });
        });

        // 4. Phiếu theo dõi tiến độ
        const hasProgressData =
            effectiveProgressMeetings.length > 0 ||
            checkpoints.length > 0 ||
            Boolean(
                progressRecord?.finalizedAt ||
                progressRecord?.studentSignedAt ||
                progressRecord?.advisorSignedAt
            );
        if (hasProgressData) {
            const progressFinalized = Boolean(
                progressRecord?.advisorSignedAt ||
                (progressRecord?.finalStageEvaluation && regStatus === 'BM03_PASSED')
            );
            let statusCategory = 'PENDING';
            let statusLabel = 'Đang theo dõi';
            if (progressFinalized) {
                statusCategory = 'APPROVED';
                statusLabel = 'Đã chốt cuối kỳ';
            } else if (
                progressRecord?.status === 'NEEDS_REVISION' ||
                regStatus === 'STOP_REVIEW_PENDING' ||
                regStatus === 'AUTO_NOT_ELIGIBLE'
            ) {
                statusCategory = 'NEEDS_REVISION';
                statusLabel = 'Cần lưu ý tiến độ';
            }

            const progressPdfUrl = progressRecord?.finalPdfFileUrl || dossierRecord?.bm03Record?.finalPdfFileUrl || null;
            const latestMeeting = effectiveProgressMeetings[effectiveProgressMeetings.length - 1] || null;
            const latestMeetingDate = latestMeeting?.meetingDate || latestMeeting?.createdAt || null;

            rows.push({
                key: 'progress-log-form',
                kind: 'PROGRESS_LOG',
                formName: 'Phiếu theo dõi tiến độ',
                versionLabel: `${effectiveProgressMeetings.length} buổi gặp`,
                fileName: checkpoints.length > 0 ? `${checkpoints.length} mốc đánh giá` : 'Nhật ký hướng dẫn',
                submittedAt: progressRecord?.advisorSignedAt || progressRecord?.updatedAt || latestMeetingDate || null,
                statusCategory,
                statusLabel,
                feedback:
                    progressRecord?.finalStageEvaluation?.comments ||
                    progressRecord?.advisorComment ||
                    progressRecord?.midtermStageEvaluation?.comments ||
                    '',
                assetId: null,
                fileUrl: progressPdfUrl,
                canViewDetail: true,
                canPrintA4: progressFinalized,
                printDisabledReason: progressFinalized
                    ? ''
                    : 'Phiếu theo dõi tiến độ chỉ có thể in bản A4 sau khi giảng viên hướng dẫn chốt cuối kỳ.',
                detailData: {
                    progressRecord,
                    meetingLogs: effectiveProgressMeetings,
                    checkpoints,
                    progressFinalized,
                },
            });
        }

        // 5. Phiếu nhận xét (chỉ hiển thị khi GVHD đã ký/hoàn tất, không hiển thị bản DRAFT)
        const evalFinalized = Boolean(
            evaluationRecord &&
            evaluationRecord.status !== 'DRAFT' &&
            (
                evaluationRecord.isLocked ||
                ['OFFICIAL', 'SIGNED_APPROVED', 'COMPLETED', 'PENDING_INSTITUTE_REVIEW'].includes(evaluationRecord.status) ||
                (evaluationRecord.signedAt && evaluationRecord.lecturerSignature)
            )
        );
        if (evalFinalized) {
            const statusCategory =
                evaluationRecord.defenseEligibility === 'NOT_ELIGIBLE' ||
                evaluationRecord.isEligibleForDefense === false
                    ? 'NEEDS_REVISION'
                    : 'APPROVED';
            const statusLabel =
                evaluationRecord.defenseEligibility === 'NOT_ELIGIBLE' ||
                evaluationRecord.isEligibleForDefense === false
                    ? 'Không đủ điều kiện'
                    : 'Đã ký chính thức';

            const evalPdfUrl = evaluationRecord?.finalPdfFileUrl || dossierRecord?.bm04Record?.finalPdfFileUrl || null;

            rows.push({
                key: 'advisor-evaluation-form',
                kind: 'ADVISOR_EVALUATION',
                formName: 'Phiếu nhận xét',
                versionLabel: 'Chính thức',
                fileName:
                    evaluationRecord.defenseEligibility === 'ELIGIBLE' || evaluationRecord.isEligibleForDefense === true
                        ? 'Đề nghị cho bảo vệ'
                        : evaluationRecord.defenseEligibility === 'NOT_ELIGIBLE' || evaluationRecord.isEligibleForDefense === false
                        ? 'Chưa đủ điều kiện bảo vệ'
                        : 'Nhận xét của giảng viên hướng dẫn',
                submittedAt: evaluationRecord.signedAt || evaluationRecord.updatedAt || evaluationRecord.createdAt || null,
                statusCategory,
                statusLabel,
                feedback:
                    evaluationRecord.generalComments ||
                    evaluationRecord.comments ||
                    evaluationRecord.strengths ||
                    '',
                assetId: null,
                fileUrl: evalPdfUrl,
                canViewDetail: true,
                canPrintA4: true,
                printDisabledReason: '',
                detailData: {
                    evaluationRecord,
                    evalFinalized: true,
                },
            });
        }

        // 6. Hồ sơ Báo cáo & Lưu chiểu
        const dossierDocs = Array.isArray(dossierRecord?.documents) ? dossierRecord.documents : [];
        const archiveStatusInfo = archiveRecord?.status
            ? resolveArchiveCategory(archiveRecord.status)
            : { category: 'PENDING', label: 'Đã nộp' };

        dossierDocs.forEach((doc) => {
            const docLabel = DOSSIER_DOC_LABELS[doc.documentType] || 'Tài liệu báo cáo đồ án';
            const feedbackText = doc.academicAffairsFeedback || doc.advisorFeedback || '';
            rows.push({
                key: `dossier-${doc.documentType}-${doc.id || doc.assetId || 'file'}`,
                kind: 'ARCHIVE_DOC',
                formName: docLabel,
                versionLabel: doc.versionNumber ? `v${doc.versionNumber}` : 'v1',
                fileName: doc.fileName || (doc.demoVideoExternalUrl ? 'Liên kết video ngoài' : 'Tệp đính kèm'),
                submittedAt: doc.uploadedAt || null,
                statusCategory: archiveStatusInfo.category,
                statusLabel: archiveRecord?.status ? archiveStatusInfo.label : 'Đã nộp',
                feedback: feedbackText,
                assetId: doc.assetId || null,
                fileUrl: doc.fileUrl || null,
                externalUrl: doc.demoVideoExternalUrl || null,
                canViewDetail: false,
                canPrintA4: false,
            });
        });

        const hasStandaloneArchive = Boolean(
            archiveRecord &&
            (archiveRecord.submittedAt ||
                archiveRecord.finalReportUrl ||
                archiveRecord.reportPdfUrl ||
                archiveRecord.sourceCodeUrl ||
                archiveRecord.status)
        );
        if (hasStandaloneArchive && dossierDocs.length === 0) {
            const statusInfo = resolveArchiveCategory(archiveRecord.status);
            rows.push({
                key: `archive-${archiveRecord.id || regId}`,
                kind: 'ARCHIVE_PACKAGE',
                formName: 'Hồ sơ lưu chiểu / Báo cáo',
                versionLabel: archiveRecord.versionNumber ? `v${archiveRecord.versionNumber}` : 'v1',
                fileName: archiveRecord.fileName || 'Bộ hồ sơ lưu chiểu đồ án',
                submittedAt: archiveRecord.submittedAt || archiveRecord.updatedAt || archiveRecord.createdAt || null,
                statusCategory: statusInfo.category,
                statusLabel: statusInfo.label,
                feedback: archiveRecord.reviewNote || archiveRecord.rejectReason || archiveRecord.feedback || '',
                assetId: archiveRecord.assetId || null,
                fileUrl: archiveRecord.finalReportUrl || archiveRecord.reportPdfUrl || archiveRecord.sourceCodeUrl || null,
                canViewDetail: false,
                canPrintA4: false,
            });
        }

        return rows;
    }, [
        hasReg,
        regId,
        regStatus,
        effectiveRegistration,
        tasks,
        outlineData,
        adjustmentRequests,
        progressRecord,
        effectiveProgressMeetings,
        checkpoints,
        evaluationRecord,
        archiveRecord,
        dossierRecord,
    ]);

    const summaryStats = useMemo(() => {
        const total = submittedForms.length;
        const approved = submittedForms.filter((f) => f.statusCategory === 'APPROVED').length;
        const pending = submittedForms.filter((f) => f.statusCategory === 'PENDING').length;
        const needsRevision = submittedForms.filter((f) => f.statusCategory === 'NEEDS_REVISION').length;
        return { total, approved, pending, needsRevision };
    }, [submittedForms]);

    const filteredForms = useMemo(() => {
        const keyword = searchText.trim().toLowerCase();
        return submittedForms.filter((item) => {
            if (statusFilter !== 'ALL' && item.statusCategory !== statusFilter) {
                return false;
            }
            if (!keyword) return true;
            return (
                item.formName.toLowerCase().includes(keyword) ||
                String(item.fileName || '').toLowerCase().includes(keyword) ||
                String(item.feedback || '').toLowerCase().includes(keyword)
            );
        });
    }, [submittedForms, statusFilter, searchText]);

    const handleOpenFile = async (item) => {
        if (!item) return;
        const fallbackUrl = item.fileUrl || item.externalUrl || null;
        if (!item.assetId && !fallbackUrl) {
            message.warning('Biểu mẫu này chưa có tệp đính kèm để mở.');
            return;
        }
        try {
            setDownloadingId(item.key);
            let targetUrl = fallbackUrl;
            if (item.assetId) {
                const res = await getAssetDownloadUrl(item.assetId);
                targetUrl = res?.downloadUrl || res?.url || fallbackUrl;
            }
            if (targetUrl) {
                window.open(targetUrl, '_blank', 'noopener,noreferrer');
            } else {
                message.warning('Không thể lấy liên kết tải tệp.');
            }
        } catch (err) {
            if (fallbackUrl) {
                window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
            } else {
                message.error(err?.message || 'Không thể mở tệp đính kèm.');
            }
        } finally {
            setDownloadingId(null);
        }
    };

    const handleOpenPrint = async (item) => {
        if (!item?.canPrintA4) return;

        if (item.kind === 'REGISTRATION_FORM') {
            const submission = item.printPayload?.submission;
            let verification = submission?.verification || effectiveRegistration?.bm02Verification || null;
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
                    // Fallback gracefully when verification endpoint is unavailable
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
                    bm03Record: progressRecord,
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
                payload: { evaluation: evaluationRecord },
            });
        }
    };

    const columns = [
        {
            title: 'Biểu mẫu & Tệp đính kèm',
            dataIndex: 'formName',
            key: 'formName',
            width: 280,
            render: (_, record) => (
                <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                        <FileTextOutlined className="text-[#0D9488]" />
                        <span className="font-semibold text-slate-800 text-[13px]">
                            {record.formName}
                        </span>
                        {record.versionLabel && (
                            <Tag className="m-0 text-[11px] font-medium bg-slate-50 border-slate-200 text-slate-600">
                                {record.versionLabel}
                            </Tag>
                        )}
                    </div>
                    {record.fileName && (
                        <div className="text-xs text-slate-500 truncate max-w-[260px]" title={record.fileName}>
                            {record.fileName}
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: 'Thời gian nộp',
            dataIndex: 'submittedAt',
            key: 'submittedAt',
            width: 145,
            render: (val) => (
                <span className="text-xs text-slate-600 tabular-nums">
                    {FORMAT_DATE_TIME(val)}
                </span>
            ),
        },
        {
            title: 'Trạng thái',
            dataIndex: 'statusCategory',
            key: 'status',
            width: 140,
            render: (_, record) => {
                const cfg = STATUS_BADGE_MAP[record.statusCategory] || STATUS_BADGE_MAP.PENDING;
                return (
                    <Tag color={cfg.color} className="m-0 font-medium text-xs">
                        {record.statusLabel || cfg.defaultLabel}
                    </Tag>
                );
            },
        },
        {
            title: 'Phản hồi gần nhất',
            dataIndex: 'feedback',
            key: 'feedback',
            render: (val) =>
                val ? (
                    <Tooltip title={val}>
                        <span className="text-xs text-slate-600 line-clamp-2 max-w-[240px]">
                            {val}
                        </span>
                    </Tooltip>
                ) : (
                    <span className="text-xs text-slate-400">—</span>
                ),
        },
        {
            title: 'Thao tác',
            key: 'actions',
            align: 'right',
            width: 240,
            render: (_, record) => {
                const hasFile = Boolean(record.assetId || record.fileUrl || record.externalUrl);
                return (
                    <Space size={6} wrap>
                        {record.canViewDetail && (
                            <Button
                                size="small"
                                icon={<EyeOutlined />}
                                onClick={() => setDetailModal({ open: true, item: record })}
                            >
                                Xem
                            </Button>
                        )}
                        {hasFile && (
                            <Button
                                size="small"
                                icon={record.externalUrl && !record.assetId && !record.fileUrl ? <LinkOutlined /> : <DownloadOutlined />}
                                loading={downloadingId === record.key}
                                onClick={() => handleOpenFile(record)}
                            >
                                Mở tệp
                            </Button>
                        )}
                        {record.canPrintA4 ? (
                            <Button
                                size="small"
                                type="primary"
                                ghost
                                icon={<PrinterOutlined />}
                                onClick={() => handleOpenPrint(record)}
                            >
                                In A4
                            </Button>
                        ) : record.printDisabledReason ? (
                            <Tooltip title={record.printDisabledReason}>
                                <Button size="small" icon={<PrinterOutlined />} disabled>
                                    In A4
                                </Button>
                            </Tooltip>
                        ) : null}
                    </Space>
                );
            },
        },
    ];

    if (isInitialLoading) {
        return (
            <div className="py-10 text-center">
                <Spin description="Đang tải danh sách biểu mẫu đã nộp..." />
            </div>
        );
    }

    if (!hasReg) {
        return (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
                <Empty description="Bạn chưa có hồ sơ đăng ký đề tài trong học kỳ này" />
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {/* Section Header */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <FolderOpenOutlined className="text-[#0D9488] text-base" />
                    <h3 className="m-0 text-sm sm:text-base font-bold text-slate-900">
                        Biểu mẫu đã nộp
                    </h3>
                    <Tag className="m-0 text-xs font-medium bg-teal-50 text-[#0D9488] border-teal-200 tabular-nums">
                        {summaryStats.total} mục
                    </Tag>
                </div>
                {!compact && (
                    <Text type="secondary" className="text-xs">
                        Theo dõi trạng thái phê duyệt, mở tệp đã nộp và in bản A4 chuẩn quy định.
                    </Text>
                )}
            </div>

            {/* 4 Summary Metric Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white rounded-xl border border-slate-200 px-4 py-3">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Tổng biểu mẫu đã nộp
                    </div>
                    <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                        {summaryStats.total}
                    </div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 px-4 py-3">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <CheckCircleOutlined className="text-[#0D9488]" />
                        Đã duyệt / Đã chốt
                    </div>
                    <div className="mt-1 text-2xl font-bold text-[#0D9488] tabular-nums">
                        {summaryStats.approved}
                    </div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 px-4 py-3">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <ClockCircleOutlined className="text-amber-600" />
                        Đang chờ xử lý
                    </div>
                    <div className="mt-1 text-2xl font-bold text-amber-600 tabular-nums">
                        {summaryStats.pending}
                    </div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 px-4 py-3">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <ExclamationCircleOutlined className="text-red-600" />
                        Cần chỉnh sửa
                    </div>
                    <div className="mt-1 text-2xl font-bold text-red-600 tabular-nums">
                        {summaryStats.needsRevision}
                    </div>
                </div>
            </div>

            {/* Filter & Search Toolbar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70 p-3 rounded-xl border border-slate-200/80">
                <div className="w-full sm:w-auto overflow-x-auto">
                    <Segmented
                        size="middle"
                        value={statusFilter}
                        onChange={setStatusFilter}
                        options={[
                            { label: `Tất cả (${summaryStats.total})`, value: 'ALL' },
                            { label: `Đã duyệt (${summaryStats.approved})`, value: 'APPROVED' },
                            { label: `Chờ duyệt (${summaryStats.pending})`, value: 'PENDING' },
                            { label: `Cần chỉnh sửa (${summaryStats.needsRevision})`, value: 'NEEDS_REVISION' },
                        ]}
                    />
                </div>
                <Input
                    allowClear
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    prefix={<SearchOutlined className="text-slate-400" />}
                    placeholder="Tìm theo tên biểu mẫu hoặc tệp..."
                    className="sm:w-64"
                />
            </div>

            {/* Submitted Forms Table */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden p-0 md:p-0">
                {submittedForms.length === 0 ? (
                    <div className="py-10">
                        <Empty description="Bạn chưa nộp biểu mẫu nào trong học kỳ này" />
                    </div>
                ) : filteredForms.length === 0 ? (
                    <div className="py-10">
                        <Empty description="Không tìm thấy biểu mẫu phù hợp với bộ lọc hiện tại" />
                    </div>
                ) : (
                    <ResponsiveTable
                        rowKey="key"
                        columns={columns}
                        dataSource={filteredForms}
                        size="middle"
                        mobileContainerClassName="space-y-3 p-3 bg-slate-50/60"
                        pagination={filteredForms.length > 12 ? { pageSize: 12, hideOnSinglePage: true } : false}
                        scroll={{ x: 760 }}
                        mobileCardRender={(record) => {
                            const cfg = STATUS_BADGE_MAP[record.statusCategory] || STATUS_BADGE_MAP.PENDING;
                            const hasFile = Boolean(record.assetId || record.fileUrl || record.externalUrl);
                            return (
                                <div className="space-y-2.5 text-xs">
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0 space-y-1">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                <FileTextOutlined className="text-[#0D9488]" />
                                                <span className="font-semibold text-slate-900 text-sm break-words">
                                                    {record.formName}
                                                </span>
                                                {record.versionLabel && (
                                                    <Tag className="m-0 text-[11px] font-medium bg-slate-50 border-slate-200 text-slate-600">
                                                        {record.versionLabel}
                                                    </Tag>
                                                )}
                                            </div>
                                            {record.fileName && (
                                                <div className="text-slate-500 break-words">
                                                    {record.fileName}
                                                </div>
                                            )}
                                        </div>
                                        <Tag color={cfg.color} className="m-0 shrink-0 font-medium text-xs">
                                            {record.statusLabel || cfg.defaultLabel}
                                        </Tag>
                                    </div>

                                    <div className="flex items-center justify-between gap-2 text-slate-500 tabular-nums">
                                        <span>Thời gian nộp:</span>
                                        <span className="font-medium text-slate-700">
                                            {FORMAT_DATE_TIME(record.submittedAt)}
                                        </span>
                                    </div>

                                    {record.feedback && (
                                        <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2 text-slate-600 break-words">
                                            <span className="font-semibold text-slate-700">Phản hồi: </span>
                                            {record.feedback}
                                        </div>
                                    )}

                                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                                        {record.canViewDetail && (
                                            <Button
                                                icon={<EyeOutlined />}
                                                onClick={() => setDetailModal({ open: true, item: record })}
                                                className="min-h-[40px] flex-1"
                                            >
                                                Xem
                                            </Button>
                                        )}
                                        {hasFile && (
                                            <Button
                                                icon={record.externalUrl && !record.assetId && !record.fileUrl ? <LinkOutlined /> : <DownloadOutlined />}
                                                loading={downloadingId === record.key}
                                                onClick={() => handleOpenFile(record)}
                                                className="min-h-[40px] flex-1"
                                            >
                                                Mở tệp
                                            </Button>
                                        )}
                                        {record.canPrintA4 ? (
                                            <Button
                                                type="primary"
                                                ghost
                                                icon={<PrinterOutlined />}
                                                onClick={() => handleOpenPrint(record)}
                                                className="min-h-[40px] flex-1"
                                            >
                                                In A4
                                            </Button>
                                        ) : record.printDisabledReason ? (
                                            <Tooltip title={record.printDisabledReason}>
                                                <Button
                                                    icon={<PrinterOutlined />}
                                                    disabled
                                                    className="min-h-[40px] flex-1"
                                                >
                                                    In A4
                                                </Button>
                                            </Tooltip>
                                        ) : null}
                                    </div>
                                </div>
                            );
                        }}
                    />
                )}
            </div>

            {/* Detail Viewer Modal */}
            <Modal
                open={detailModal.open}
                onCancel={() => setDetailModal({ open: false, item: null })}
                title={detailModal.item?.formName || 'Chi tiết biểu mẫu'}
                width={detailModal.item?.kind === 'OUTLINE' || detailModal.item?.kind === 'REGISTRATION_FORM' ? 880 : 680}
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
                {detailModal.item && (detailModal.item.kind === 'OUTLINE' || detailModal.item.kind === 'REGISTRATION_FORM') && (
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
                                effectiveRegistration?.topic?.title ||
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
                        <Descriptions.Item label="Trạng thái">
                            <Tag color={STATUS_BADGE_MAP[detailModal.item.statusCategory]?.color || 'default'}>
                                {detailModal.item.statusLabel}
                            </Tag>
                        </Descriptions.Item>
                        <Descriptions.Item label="Thời gian gửi">
                            {FORMAT_DATE_TIME(detailModal.item.submittedAt)}
                        </Descriptions.Item>
                        {detailModal.item.feedback && (
                            <Descriptions.Item label="Phản hồi">
                                {detailModal.item.feedback}
                            </Descriptions.Item>
                        )}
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
                            <Descriptions.Item label="Trạng thái" span={2}>
                                <Tag color={STATUS_BADGE_MAP[detailModal.item.statusCategory]?.color || 'default'}>
                                    {detailModal.item.statusLabel}
                                </Tag>
                            </Descriptions.Item>
                            <Descriptions.Item label="Đánh giá cuối kỳ" span={2}>
                                {detailModal.item.detailData?.progressRecord?.finalStageEvaluation?.comments ||
                                    detailModal.item.detailData?.progressRecord?.finalStageEvaluation?.decision ||
                                    'Chưa có đánh giá cuối kỳ'}
                            </Descriptions.Item>
                            <Descriptions.Item label="Nhận xét của GVHD" span={2}>
                                {detailModal.item.detailData?.progressRecord?.advisorComment || '—'}
                            </Descriptions.Item>
                        </Descriptions>
                        {Array.isArray(detailModal.item.detailData?.meetingLogs) && detailModal.item.detailData.meetingLogs.length > 0 && (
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
                                        width: 70,
                                        render: (_, r, idx) => `Buổi ${r.sessionNumber || idx + 1}`,
                                    },
                                    {
                                        title: 'Ngày gặp',
                                        key: 'date',
                                        width: 105,
                                        render: (_, r) => (r.meetingDate ? dayjs(r.meetingDate).format('DD/MM/YYYY') : '—'),
                                    },
                                    {
                                        title: 'Nội dung & Kết quả',
                                        key: 'content',
                                        render: (_, r) => (
                                            <div className="space-y-1 text-xs">
                                                <div>{r.discussionContent || '—'}</div>
                                                {r.studentCompletedWork && (
                                                    <div className="text-slate-500">Đã làm: {r.studentCompletedWork}</div>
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
                        {!detailModal.item.canPrintA4 && (
                            <Alert
                                type="info"
                                showIcon
                                title="Phiếu theo dõi tiến độ sẽ cho phép in bản A4 chính thức sau khi giảng viên hướng dẫn ký chốt cuối kỳ."
                            />
                        )}
                    </div>
                )}

                {detailModal.item?.kind === 'ADVISOR_EVALUATION' && (
                    <div className="space-y-4">
                        <Descriptions bordered size="small" column={1}>
                            <Descriptions.Item label="Trạng thái phiếu">
                                <Tag color={STATUS_BADGE_MAP[detailModal.item.statusCategory]?.color || 'default'}>
                                    {detailModal.item.statusLabel}
                                </Tag>
                            </Descriptions.Item>
                            <Descriptions.Item label="Kết luận điều kiện bảo vệ">
                                {detailModal.item.fileName || '—'}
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
                                    {FORMAT_DATE_TIME(detailModal.item.detailData.evaluationRecord.signedAt)}
                                </Descriptions.Item>
                            )}
                        </Descriptions>
                    </div>
                )}
            </Modal>

            {/* A4 Print Modal */}
            <AcademicFormPrintModal
                open={printModal.open}
                onClose={() => setPrintModal({ open: false, loading: false, type: null, title: '', payload: null })}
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
                                registration={effectiveRegistration}
                            />
                        )}
                        {printModal.type === 'TITLE_ADJUSTMENT' && (
                            <BM02APrintSheet
                                request={printModal.payload?.request || {}}
                                registration={effectiveRegistration}
                            />
                        )}
                        {printModal.type === 'PROGRESS_LOG' && (
                            <BM03PrintSheet
                                meetingLogs={printModal.payload?.meetingLogs || []}
                                checkpoints={printModal.payload?.checkpoints || []}
                                registration={effectiveRegistration}
                                bm03Record={printModal.payload?.bm03Record || null}
                            />
                        )}
                        {printModal.type === 'ADVISOR_EVALUATION' && (
                            <BM04PrintSheet
                                evaluation={printModal.payload?.evaluation || {}}
                                registration={effectiveRegistration}
                            />
                        )}
                    </>
                )}
            </AcademicFormPrintModal>
        </div>
    );
}
