import React, { useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Descriptions, Input, Modal, Popconfirm, Result, Tag, message } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
    ArrowLeftOutlined,
    ArrowRightOutlined,
    AuditOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    EditOutlined,
    EyeOutlined,
    FileProtectOutlined,
    FileTextOutlined,
    PrinterOutlined,
    SafetyCertificateOutlined,
    ScheduleOutlined,
    SendOutlined,
    TrophyOutlined,
    UserOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import useAuthStore from '../../stores/authStore';
import { canViewFeature, getEffectivePermissions } from '../../auth/policyEvaluator';
import { queryKeys } from '../../query/queryKeys';
import { useRegistrationDetail } from '../../queries/registrationQueries';
import { meetingKeys, useRegistrationMeetingLogs, useBM03Record } from '../../queries/meetingQueries';
import { useRegistrationCheckpoints } from '../../queries/checkpointQueries';
import { useBM04Record } from '../../queries/gradingQueries';
import { useRegistrationBm02aRequests } from '../../queries/bm02aQueries';
import { useBm02Verification, useBm02AdvisorSignMutation } from '../../queries/bm02VerificationQueries';
import { useDefenseDossier } from '../../queries/archiveQueries';
import { getAssetDownloadUrl } from '../../services/resumableUploadService';
import bm03Service from '../../services/bm03Service';
import bm04Service from '../../services/bm04Service';
import deadlineExtensionService from '../../services/deadlineExtensionService';
import postDecisionWithdrawalService from '../../services/postDecisionWithdrawalService';
import { getErrorStatus } from '../../utils/apiError';
import ContentSkeleton from '../../components/common/ContentSkeleton';
import QueryErrorState from '../../components/common/QueryErrorState';
import { getStatusTagConfig } from '../../components/common/statusMap';
import ArchiveDeadlineBanner from '../../components/forms/ArchiveDeadlineBanner';
import GuidanceFormList from '../../components/lecturer/GuidanceFormList';
import AcademicFormPrintModal from '../../components/prints/AcademicFormPrintModal';
import BM02PrintSheet from '../../components/prints/BM02PrintSheet';
import BM02APrintSheet from '../../components/prints/BM02APrintSheet';
import BM03PrintSheet from '../../components/prints/BM03PrintSheet';
import BM04PrintSheet from '../../components/prints/BM04PrintSheet';
import BM05PrintSheet from '../../components/prints/BM05PrintSheet';
import TopicDecisionDetailModal from '../../components/decisions/TopicDecisionDetailModal';

const FALLBACK_TEXT = 'Chưa cập nhật';

const MILESTONE_ORDER = [
    { key: 'BM01', label: 'Đề cương đề tài ĐATN' },
    { key: 'BM02', label: 'Đơn đăng ký đề tài ĐATN' },
    { key: 'BM03', label: 'Phiếu theo dõi tiến độ' },
    { key: 'BM04', label: 'Phiếu nhận xét' },
    { key: 'BM05', label: 'Bảo vệ / Kết quả' },
];

const MILESTONE_STYLES = {
    BM01: {
        stepNumber: '01',
        icon: <FileTextOutlined aria-hidden="true" />,
        gradient: 'from-teal-600 to-teal-500',
        activeBorder: 'border-teal-300',
        activeBg: 'bg-teal-50/70',
        dotColor: 'bg-teal-500',
        accentText: 'text-teal-700',
    },
    BM02: {
        stepNumber: '02',
        icon: <SafetyCertificateOutlined aria-hidden="true" />,
        gradient: 'from-blue-600 to-sky-500',
        activeBorder: 'border-blue-300',
        activeBg: 'bg-blue-50/70',
        dotColor: 'bg-blue-500',
        accentText: 'text-blue-700',
    },
    BM03: {
        stepNumber: '03',
        icon: <ScheduleOutlined aria-hidden="true" />,
        gradient: 'from-purple-600 to-violet-500',
        activeBorder: 'border-purple-300',
        activeBg: 'bg-purple-50/70',
        dotColor: 'bg-purple-500',
        accentText: 'text-purple-700',
    },
    BM04: {
        stepNumber: '04',
        icon: <AuditOutlined aria-hidden="true" />,
        gradient: 'from-amber-600 to-orange-500',
        activeBorder: 'border-amber-300',
        activeBg: 'bg-amber-50/70',
        dotColor: 'bg-amber-500',
        accentText: 'text-amber-700',
    },
    BM05: {
        stepNumber: '05',
        icon: <TrophyOutlined aria-hidden="true" />,
        gradient: 'from-emerald-600 to-teal-500',
        activeBorder: 'border-emerald-300',
        activeBg: 'bg-emerald-50/70',
        dotColor: 'bg-emerald-500',
        accentText: 'text-emerald-700',
    },
};

const PRINTABLE_BUNDLE_ORDER = ['BM02', 'BM02-A', 'BM03', 'BM04', 'BM05'];

const UNSUBMITTED_BM02A_STATUSES = new Set([
    'STUDENT_PREPARING',
    'NOT_STARTED',
    'NOT_SUBMITTED',
    'NOT_CREATED',
]);

const READONLY_ACTION_CODES = new Set(['VIEW', 'VIEW_PRINT']);
const COMPLETED_FORM_STATUSES = new Set(['APPROVED', 'FINALIZED', 'SIGNED', 'PUBLISHED']);

const ARCHIVE_VISIBLE_STATUSES = new Set([
    'BM03_PASSED',
    'BM04_PENDING',
    'BM04_SUBMITTED',
    'BM04_REVIEW',
    'BM04_REVISION',
    'READY_FOR_DEFENSE',
    'DEFENSE_READY',
    'DEFENSE_ELIGIBLE',
    'ELIGIBLE_BY_INSTITUTE',
    'AWAITING_FINAL_APPROVAL',
    'DEFENSE_PASSED',
    'DEFENSE_FAILED',
    'DEFENDED',
    'APPROVED_FOR_GRADUATION',
    'ARCHIVE_INCOMPLETE',
    'ARCHIVE_REJECTED',
    'PENDING_INSTITUTE_SIGNATURE',
    'COMPLETED',
    'ARCHIVED',
]);

const hasPrintableData = (formCode, registration, isBm05Published) => {
    if (!registration) return false;
    switch (formCode) {
        case 'BM01':
            return Boolean(
                registration.bm01AssetId ||
                registration.bm01PdfUrl ||
                (Array.isArray(registration.submissions) &&
                    registration.submissions.some((s) => s?.fileUrl || s?.assetId))
            );
        case 'BM02':
            return Boolean(registration.currentBM02Submission || registration.bm02Submissions?.[0]);
        case 'BM02-A': {
            const hasSubmittedList =
                Array.isArray(registration.bm02aRequests) &&
                registration.bm02aRequests.some((r) => r && r.status !== 'STUDENT_PREPARING');
            const hasSubmittedLatest = Boolean(
                registration.latestBm02aRequest &&
                registration.latestBm02aRequest.status !== 'STUDENT_PREPARING'
            );
            return hasSubmittedList || hasSubmittedLatest;
        }
        case 'BM03':
            return Boolean(
                registration.bm03Record ||
                (Array.isArray(registration.bm03MeetingEntries) && registration.bm03MeetingEntries.length > 0) ||
                (Array.isArray(registration.meetingLogs) && registration.meetingLogs.length > 0)
            );
        case 'BM04':
            return Boolean(registration.bm04Evaluation && registration.bm04Evaluation.status !== 'DRAFT');
        case 'BM05':
            return Boolean(isBm05Published);
        default:
            return false;
    }
};

const formatDateValue = (value) => {
    if (!value) return FALLBACK_TEXT;
    const parsed = dayjs(value);
    return parsed.isValid() ? parsed.format('DD/MM/YYYY') : FALLBACK_TEXT;
};

export default function LecturerStudentGuidancePage({ mode: modeProp }) {
    const { registrationId } = useParams();
    const navigate = useNavigate();
    const location = useLocation();
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const queryClient = useQueryClient();

    const mode = modeProp || (location.pathname.startsWith('/admin/') ? 'admin' : 'lecturer');
    const isAdminMode = mode === 'admin';

    const detailQuery = useRegistrationDetail(scope, registrationId);
    const registration = detailQuery.data || null;

    const shouldFetchArchive = Boolean(
        registration?.id && ARCHIVE_VISIBLE_STATUSES.has(registration.status)
    );
    const dossierQuery = useDefenseDossier(scope, registration?.id, {
        enabled: shouldFetchArchive,
        retry: false,
    });

    // On-demand A4 print modal state — never mounted on initial render
    const [printModal, setPrintModal] = useState({
        open: false,
        mode: 'single',
        formCode: '',
        title: '',
    });
    const [decisionModalOpen, setDecisionModalOpen] = useState(false);
    const [moreInfoModal, setMoreInfoModal] = useState({ open: false, kind: null, review: null });
    const [moreInfoNote, setMoreInfoNote] = useState('');
    const [moreInfoError, setMoreInfoError] = useState('');
    const [submittingMoreInfo, setSubmittingMoreInfo] = useState(false);
    const [withdrawalModal, setWithdrawalModal] = useState({ open: false, record: null });
    const [advisorWithdrawalComment, setAdvisorWithdrawalComment] = useState('');
    const [submittingWithdrawalReview, setSubmittingWithdrawalReview] = useState(false);

    const regExceptionsEnabled = Boolean(registration?.id);
    const advisorExtensionsQuery = useQuery({
        queryKey: ['advisor-deadline-extensions', scope, registration?.id],
        queryFn: () => deadlineExtensionService.getAll({ registrationId: registration.id }),
        enabled: regExceptionsEnabled,
    });
    const advisorWithdrawalsQuery = useQuery({
        queryKey: ['advisor-post-decision-withdrawals', scope, registration?.id],
        queryFn: () => postDecisionWithdrawalService.getAll({ registrationId: registration.id }),
        enabled: regExceptionsEnabled,
    });
    const activeApprovedExtensions = (advisorExtensionsQuery.data?.data?.items || []).filter(
        (e) => e.status === 'APPROVED' && e.approvedDeadline,
    );
    const pendingAdvisorWithdrawal = (advisorWithdrawalsQuery.data?.data?.items || []).find(
        (w) => w.status === 'PENDING_ADVISOR',
    );

    const [searchParams, setSearchParams] = useSearchParams();
    const rawFocusedFormCode = searchParams.get('focus') || null;
    const printDataEnabled = Boolean(printModal.open && registration?.id);
    const isBundlePrint = printModal.mode === 'all';
    const currentBm02Submission = registration?.currentBM02Submission || registration?.bm02Submissions?.[0] || null;
    const bm02VerificationQuery = useBm02Verification(
        scope,
        currentBm02Submission?.id,
        printDataEnabled && (isBundlePrint || printModal.formCode === 'BM02'),
    );
    const advisorSignMutation = useBm02AdvisorSignMutation(scope);
    const effectivePermissions = useMemo(
        () => getEffectivePermissions(user, { semesterId: registration?.semesterId }),
        [user, registration?.semesterId],
    );
    const isMentorOwner = Boolean(
        registration?.topic?.mentorId && Number(registration.topic.mentorId) === Number(user?.id)
    );
    const bm02Verification = bm02VerificationQuery.data || currentBm02Submission?.verification || registration?.bm02Verification || null;
    const isBm02StudentSigned = Boolean(bm02Verification?.student?.valid || currentBm02Submission?.studentSignatureEventId || currentBm02Submission?.submittedAt);
    const isBm02AdvisorSigned = Boolean(bm02Verification?.advisor?.valid || currentBm02Submission?.advisorSignatureEventId);
    const canAdvisorSignBm02 = Boolean(
        !isAdminMode
        && currentBm02Submission?.id
        && isMentorOwner
        && effectivePermissions.has('BM02_ADVISOR_SIGN')
        && ['BM02_SUBMITTED', 'BM02_RESUBMITTED'].includes(registration?.status)
        && isBm02StudentSigned
        && !isBm02AdvisorSigned
    );
    const canAdvisorSignBm02InModal = Boolean(
        canAdvisorSignBm02
        && printModal.open
        && printModal.formCode === 'BM02'
    );
    const focusedFormCode =
        rawFocusedFormCode && String(rawFocusedFormCode).toUpperCase() === 'BM02' && !canAdvisorSignBm02
            ? null
            : rawFocusedFormCode;
    const handleAdvisorSignBm02InModal = async () => {
        if (!currentBm02Submission?.id) return;
        try {
            await advisorSignMutation.mutateAsync({
                submissionId: currentBm02Submission.id,
                expectedPayloadHash: bm02Verification?.payloadHash || currentBm02Submission.payloadHash || null,
            });
            if (searchParams.get('focus')) {
                const nextParams = new URLSearchParams(searchParams);
                nextParams.delete('focus');
                setSearchParams(nextParams, { replace: true });
            }
            message.success('GVHD đã ký xác nhận Đơn đăng ký đề tài ĐATN và chuyển lên Viện thẩm định.');
        } catch (error) {
            message.error(error?.message || 'Không thể ký xác nhận Đơn đăng ký đề tài ĐATN.');
        }
    };
    const meetingLogsQuery = useRegistrationMeetingLogs(scope, registration?.id, printDataEnabled && (isBundlePrint || printModal.formCode === 'BM03'));
    const checkpointsQuery = useRegistrationCheckpoints(scope, registration?.id, printDataEnabled && (isBundlePrint || printModal.formCode === 'BM03'));
    const shouldFetchBm03Record = Boolean(
        registration?.id && (
            (printDataEnabled && (isBundlePrint || printModal.formCode === 'BM03'))
            || registration.status === 'STOP_REVIEW_PENDING'
            || Boolean(registration.bm03Record?.id)
        )
    );
    const shouldFetchBm04Record = Boolean(
        registration?.id && (
            (printDataEnabled && (isBundlePrint || printModal.formCode === 'BM04'))
            || registration.status === 'BM04_REVIEW'
            || Boolean(registration.bm04Evaluation?.id)
        )
    );
    const bm03Query = useBM03Record(scope, registration?.id, shouldFetchBm03Record);
    const bm04Query = useBM04Record(scope, registration?.id, shouldFetchBm04Record);
    const bm02aQuery = useRegistrationBm02aRequests(scope, registration?.id, printDataEnabled && (isBundlePrint || printModal.formCode === 'BM02-A'));

    const handleBack = () => {
        if (location.state?.from) {
            navigate(location.state.from, {
                state: {
                    semesterId: location.state?.semesterId ?? null,
                },
            });
            return;
        }
        navigate(isAdminMode ? '/admin/grading' : '/lecturer/students');
    };

    const canReviewOutline = useMemo(() => {
        if (isAdminMode) return false;
        const hasOutlineCouncil = Boolean(registration?.outlineCouncilId || registration?.outlineCouncil?.id);
        if (!hasOutlineCouncil) return false;
        const members = Array.isArray(registration?.outlineCouncil?.members)
            ? registration.outlineCouncil.members
            : null;
        if (members) {
            return members.some(
                (m) => Number(m?.lecturerId ?? m?.lecturer?.id) === Number(user?.id)
            );
        }
        return canViewFeature(user, 'outline-reviews');
    }, [user, registration, isAdminMode]);

    const workspace = registration?.guidanceWorkspace || null;
    const forms = useMemo(() => {
        const rawForms = Array.isArray(workspace?.forms) ? workspace.forms : [];
        return rawForms
            .filter((item) => {
                if (!item) return false;
                if (item.code === 'BM02-A') {
                    if (!item.status || UNSUBMITTED_BM02A_STATUSES.has(item.status)) {
                        return false;
                    }
                }
                return true;
            })
            .map((item) => {
                if (!Array.isArray(item.actions)) return item;
                if (isAdminMode) {
                    return {
                        ...item,
                        actions: item.actions.filter((a) => READONLY_ACTION_CODES.has(a?.code)),
                    };
                }
                if (!canReviewOutline && item.code === 'BM01') {
                    return {
                        ...item,
                        actions: item.actions.filter((a) => a.code !== 'REVIEW'),
                    };
                }
                return item;
            });
    }, [workspace, canReviewOutline, isAdminMode]);
    const formMap = useMemo(() => new Map(forms.map((item) => [item.code, item])), [forms]);
    const nextAction = useMemo(() => {
        if (isAdminMode) return null;
        const action = workspace?.nextAction || null;
        if (!action) return null;
        if (!canReviewOutline && action.code === 'REVIEW' && action.params?.formCode === 'BM01') {
            return null;
        }
        return action;
    }, [workspace, canReviewOutline, isAdminMode]);

    const isBm05Published = useMemo(() => {
        if (!registration) return false;
        const defenseResult = registration.defenseResult || {};
        return Boolean(
            defenseResult.isPublished ||
            defenseResult.publishedAt ||
            registration.resultPublishedAt ||
            registration.status === 'COMPLETED' ||
            registration.status === 'ARCHIVED'
        );
    }, [registration]);

    const summaryRecord = useMemo(() => {
        if (!registration || !isBm05Published) return null;
        const defenseResult = registration.defenseResult || {};
        const council = registration.council || registration.defenseCouncil || {};
        const councilMembers = council.members || [];
        const chairMember = councilMembers.find((m) => m.roleInCouncil === 'CHAIRMAN');
        const secretaryMember = councilMembers.find((m) => m.roleInCouncil === 'SECRETARY');

        return {
            topicTitle: registration.adjustedTitle || registration.topic?.title || registration.customTopicTitle,
            studentName: registration.student?.fullName,
            studentCode: registration.student?.code,
            mentorName: registration.mentor?.fullName || registration.topic?.mentor?.fullName,
            councilName: council.name,
            defenseDate: council.defenseDate,
            location: council.location,
            decisionCode: council.decisionCode,
            finalScore: defenseResult.finalScore ?? registration.finalScore ?? registration.roundedFinalScore,
            status: registration.status,
            memberScores: defenseResult.memberScores || registration.memberScores || [],
            comments: defenseResult.comments || registration.comments,
            secretaryName: secretaryMember?.lecturer?.fullName,
            chairmanName: chairMember?.lecturer?.fullName,
            secretarySignedAt: defenseResult.secretarySignedAt || null,
            chairmanSignedAt: defenseResult.chairmanSignedAt || null,
            isPublished: true,
        };
    }, [registration, isBm05Published]);

    const eligiblePrintCodes = useMemo(() => {
        return PRINTABLE_BUNDLE_ORDER.filter((code) => {
            const matched = formMap.get(code);
            const hasServerPrintAction = Boolean(matched?.actions?.some((a) => a.code === 'VIEW_PRINT'));
            return hasServerPrintAction && hasPrintableData(code, registration, isBm05Published);
        });
    }, [formMap, registration, isBm05Published]);

    const handleOpenBm01Pdf = async (action) => {
        const submissions = Array.isArray(registration?.submissions) ? registration.submissions : [];
        const bm01Submissions = submissions.filter(
            (s) =>
                (typeof s?.task?.taskType === 'string' && s.task.taskType.startsWith('BM01')) ||
                Boolean(s?.assetId || s?.fileUrl)
        );
        const latestBm01Sub =
            bm01Submissions
                .slice()
                .sort((a, b) => {
                    const aIsBm01 = typeof a?.task?.taskType === 'string' && a.task.taskType.startsWith('BM01') ? 1 : 0;
                    const bIsBm01 = typeof b?.task?.taskType === 'string' && b.task.taskType.startsWith('BM01') ? 1 : 0;
                    if (bIsBm01 !== aIsBm01) return bIsBm01 - aIsBm01;
                    const aTime = a?.submittedAt ? new Date(a.submittedAt).getTime() : 0;
                    const bTime = b?.submittedAt ? new Date(b.submittedAt).getTime() : 0;
                    return bTime - aTime;
                })[0] || null;

        const assetId = action?.params?.assetId || registration?.bm01AssetId || latestBm01Sub?.assetId || null;
        const directUrl = action?.params?.fileUrl || registration?.bm01PdfUrl || latestBm01Sub?.fileUrl || null;
        let targetUrl = directUrl;
        if (assetId) {
            try {
                const data = await getAssetDownloadUrl(assetId);
                targetUrl = data?.downloadUrl || data?.url || directUrl;
            } catch {
                targetUrl = directUrl;
            }
        }
        if (targetUrl) {
            window.open(targetUrl, '_blank', 'noopener,noreferrer');
        } else {
            message.warning('Chưa có tệp PDF Đề cương đề tài ĐATN để hiển thị.');
        }
    };

    const handleAction = async (action, form) => {
        if (!action) return;
        const regId = action.params?.registrationId || registration?.id;
        const requestId = action.params?.requestId;
        const formCode = form?.code || action.params?.formCode || '';

        if (formCode === 'BM01' && (action.code === 'VIEW' || action.code === 'VIEW_PRINT')) {
            await handleOpenBm01Pdf(action);
            return;
        }

        if (action.code === 'VIEW_PRINT' || (isAdminMode && action.code === 'VIEW')) {
            if (!hasPrintableData(formCode, registration, isBm05Published)) {
                message.warning(
                    formCode === 'BM05'
                        ? 'Kết quả BM05 chưa được công bố chính thức.'
                        : `Biểu mẫu ${formCode} chưa có dữ liệu để xem hoặc in.`
                );
                return;
            }
            setPrintModal({
                open: true,
                mode: 'single',
                formCode,
                title: form?.title ? `${formCode} · ${form.title}` : `Biểu mẫu ${formCode}`,
            });
            return;
        }

        if (isAdminMode) {
            return;
        }

        if (formCode === 'BM02') {
            if (action.code === 'REVIEW') {
                navigate(`/lecturer/institute-operations?tab=review&registrationId=${regId}`);
                return;
            }
            if (!hasPrintableData('BM02', registration, isBm05Published)) {
                message.warning('Chưa có dữ liệu Đơn đăng ký đề tài ĐATN để xem.');
                return;
            }
            setPrintModal({
                open: true,
                mode: 'single',
                formCode: 'BM02',
                title: form?.title || 'Đơn đăng ký đề tài ĐATN',
            });
            return;
        }

        if (formCode === 'BM02-A' || requestId) {
            const target = requestId
                ? `/lecturer/title-adjustments?requestId=${requestId}`
                : `/lecturer/title-adjustments?registrationId=${regId}`;
            navigate(target);
            return;
        }

        if (formCode === 'BM01') {
            if (!canReviewOutline) {
                message.warning('Bạn chưa được phân công vào hội đồng thẩm định đề cương cho hồ sơ này.');
                return;
            }
            navigate(`/lecturer/outline-evaluations?registrationId=${regId}`);
            return;
        }

        if (action.code === 'OPEN_PROGRESS' || formCode === 'BM03' || formCode === 'BM04') {
            navigate(`/lecturer/progress?registrationId=${regId}`);
            return;
        }

        if (action.code === 'REVIEW') {
            if (!canReviewOutline) {
                message.warning('Bạn chưa được phân công vào hội đồng thẩm định đề cương cho hồ sơ này.');
                return;
            }
            navigate(`/lecturer/outline-evaluations?registrationId=${regId}`);
            return;
        }

        navigate(`/lecturer/progress?registrationId=${regId}`);
    };

    const renderSheetByCode = (code) => {
        if (!registration) return null;

        switch (code) {
            case 'BM02': {
                const submission = currentBm02Submission;
                return (
                    <BM02PrintSheet
                        submission={submission}
                        verification={bm02Verification}
                        registration={registration}
                    />
                );
            }
            case 'BM02-A': {
                const requests = bm02aQuery.data || [];
                return (
                    <BM02APrintSheet
                        request={requests[0] || registration.latestBm02aRequest || {}}
                        registration={registration}
                    />
                );
            }
            case 'BM03':
                return (
                    <BM03PrintSheet
                        meetingLogs={meetingLogsQuery.data || []}
                        checkpoints={checkpointsQuery.data || []}
                        registration={registration}
                        bm03Record={bm03Query.data || registration.bm03Record || null}
                    />
                );
            case 'BM04':
                return (
                    <BM04PrintSheet
                        evaluation={bm04Query.data || registration.bm04Evaluation || {}}
                        registration={registration}
                    />
                );
            case 'BM05':
                if (!isBm05Published) return null;
                return (
                    <BM05PrintSheet
                        summaryRecord={summaryRecord}
                        registration={registration}
                    />
                );
            default:
                return null;
        }
    };

    const renderPrintSheet = () => {
        if (!printModal.open || !registration) return null;
        if (printModal.mode === 'all') {
            return (
                <div className="space-y-8">
                    {eligiblePrintCodes.map((code, idx) => (
                        <React.Fragment key={code}>
                            {idx > 0 && <div className="print-page-break" />}
                            {renderSheetByCode(code)}
                        </React.Fragment>
                    ))}
                </div>
            );
        }
        return renderSheetByCode(printModal.formCode);
    };

    if (detailQuery.isLoading) {
        return <ContentSkeleton variant="detail" rows={6} />;
    }

    if (detailQuery.isError) {
        const status = getErrorStatus(detailQuery.error);
        if (status === 403) {
            return (
                <Result
                    status="403"
                    title="Không có quyền truy cập"
                    subTitle={detailQuery.error?.message || 'Bạn không có quyền xem quá trình hướng dẫn của sinh viên này.'}
                    extra={(
                        <Button type="primary" icon={<ArrowLeftOutlined aria-hidden="true" />} onClick={handleBack}>
                            Quay lại danh sách
                        </Button>
                    )}
                />
            );
        }
        if (status === 404) {
            return (
                <Result
                    status="404"
                    title="Không tìm thấy hồ sơ"
                    subTitle={detailQuery.error?.message || 'Hồ sơ đăng ký đề tài không tồn tại hoặc đã bị xóa.'}
                    extra={(
                        <Button type="primary" icon={<ArrowLeftOutlined aria-hidden="true" />} onClick={handleBack}>
                            Quay lại danh sách
                        </Button>
                    )}
                />
            );
        }
        return (
            <QueryErrorState
                error={detailQuery.error}
                onRetry={() => detailQuery.refetch()}
                onBack={handleBack}
                retrying={detailQuery.isFetching}
            />
        );
    }

    if (!registration) {
        return (
            <Result
                status="404"
                title="Không có dữ liệu hồ sơ"
                subTitle="Không tìm thấy thông tin đăng ký đề tài cho sinh viên này."
                extra={(
                    <Button type="primary" icon={<ArrowLeftOutlined aria-hidden="true" />} onClick={handleBack}>
                        Quay lại danh sách
                    </Button>
                )}
            />
        );
    }

    const student = registration.student || {};
    const profile = student.studentProfile || {};
    const officialTopicTitle = registration.adjustedTitle || registration.topic?.title || registration.customTopicTitle || FALLBACK_TEXT;
    const mentorName = registration.topic?.mentor?.fullName || registration.mentor?.fullName || FALLBACK_TEXT;
    const semesterName = registration.semester?.name || registration.topic?.semester?.name || FALLBACK_TEXT;
    const statusTag = getStatusTagConfig(registration.status);
    const classMajor = [profile.className, profile.major].filter(Boolean).join(' · ') || FALLBACK_TEXT;

    const mentorId =
        registration.topic?.mentorId ??
        registration.topic?.mentor?.id ??
        registration.mentorId ??
        registration.mentor?.id ??
        null;
    const isAssignedMentor = Boolean(user?.id && mentorId && Number(user.id) === Number(mentorId));
    const showProgressLogButton = !isAdminMode || isAssignedMentor;

    const stopReview = bm03Query.data?.stopReviews?.[0]
        || registration.bm03Record?.stopReviews?.[0]
        || registration.stopReviews?.[0]
        || null;
    const defenseReview = bm04Query.data?.instituteDefenseReview
        || registration.bm04Evaluation?.instituteDefenseReview
        || registration.instituteDefenseReview
        || null;
    const isBm03MoreInfoRequired = Boolean(
        !isAdminMode && isAssignedMentor && stopReview?.status === 'MORE_INFO_REQUIRED'
    );
    const isBm04MoreInfoRequired = Boolean(
        !isAdminMode
        && isAssignedMentor
        && defenseReview
        && (
            defenseReview.status === 'MORE_INFO_REQUIRED'
            || (
                defenseReview.status === 'PENDING_INSTITUTE_REVIEW'
                && defenseReview.decision === 'REQUEST_MORE_INFO'
                && !defenseReview.moreInfoResponseNote
            )
        )
    );

    const openMoreInfoModal = (kind, review) => {
        setMoreInfoNote('');
        setMoreInfoError('');
        setMoreInfoModal({ open: true, kind, review });
    };

    const closeMoreInfoModal = () => {
        if (submittingMoreInfo) return;
        setMoreInfoModal({ open: false, kind: null, review: null });
        setMoreInfoNote('');
        setMoreInfoError('');
    };

    const handleSubmitMoreInfo = async () => {
        const trimmed = moreInfoNote.trim();
        if (trimmed.length < 10) {
            setMoreInfoError('Vui lòng nhập nội dung phản hồi ít nhất 10 ký tự.');
            return;
        }
        if (trimmed.length > 2000) {
            setMoreInfoError('Nội dung phản hồi không được vượt quá 2000 ký tự.');
            return;
        }
        if (!moreInfoModal.review?.id) return;

        setSubmittingMoreInfo(true);
        try {
            if (moreInfoModal.kind === 'BM03') {
                await bm03Service.respondStopReviewMoreInfo(moreInfoModal.review.id, trimmed);
            } else {
                await bm04Service.respondDefenseReviewMoreInfo(moreInfoModal.review.id, trimmed);
            }
            message.success('Đã gửi phản hồi bổ sung thông tin lên Viện.');
            setMoreInfoModal({ open: false, kind: null, review: null });
            setMoreInfoNote('');
            setMoreInfoError('');
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: queryKeys.registrations.detail(scope, registration.id) }),
                queryClient.invalidateQueries({ queryKey: meetingKeys.bm03(scope, registration.id) }),
                queryClient.invalidateQueries({ queryKey: [...queryKeys.grading.all(scope), 'bm04', registration.id] }),
            ]);
            await detailQuery.refetch();
        } catch (error) {
            message.error(error?.message || 'Không thể gửi phản hồi bổ sung thông tin.');
        } finally {
            setSubmittingMoreInfo(false);
        }
    };

    const completedFormsCount = forms.filter((f) => COMPLETED_FORM_STATUSES.has(f?.status)).length;
    const progressPercent = forms.length > 0 ? Math.round((completedFormsCount / forms.length) * 100) : 0;
    const archiveDossier = dossierQuery.data?.data || null;

    const topicDecisionInfo = (() => {
        const source = registration?.topicDecision || workspace?.topicDecision || null;
        const decisionId = source?.decisionId ?? registration?.decisionId ?? workspace?.decisionId ?? null;
        const decisionNumber = source?.decisionNumber ?? registration?.decisionNumber ?? workspace?.decisionNumber ?? null;
        if (!decisionId && !decisionNumber) return null;

        const decisionDate = source?.decisionDate ?? registration?.decisionDate ?? workspace?.decisionDate ?? null;
        const decisionPublishedAt =
            source?.decisionPublishedAt ?? registration?.decisionPublishedAt ?? workspace?.decisionPublishedAt ?? null;
        const anchor = decisionPublishedAt || decisionDate;
        const rawDeadline =
            source?.titleAdjustmentDeadline ?? registration?.titleAdjustmentDeadline ?? workspace?.titleAdjustmentDeadline ?? null;
        const adjustmentDeadline = rawDeadline
            ? dayjs(rawDeadline)
            : (anchor ? dayjs(anchor).add(168, 'hour') : null);
        const isAdjustmentOpen = Boolean(adjustmentDeadline && !dayjs().isAfter(adjustmentDeadline));
        const adjustmentDaysRemaining = adjustmentDeadline
            ? Math.max(0, Math.ceil(adjustmentDeadline.diff(dayjs(), 'day', true)))
            : 0;

        return {
            decisionId,
            decisionNumber,
            decisionDate,
            decisionPublishedAt,
            adjustmentDeadline,
            isAdjustmentOpen,
            adjustmentDaysRemaining,
        };
    })();

    return (
        <div className="mx-auto max-w-6xl space-y-5 pb-10 min-w-0">
            {/* Hero Header Card — Nordic Precision / Pine Teal */}
            <header className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-4 sm:p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-3">
                        <div className="flex flex-wrap items-center gap-2.5">
                            <Button
                                size="small"
                                icon={<ArrowLeftOutlined aria-hidden="true" />}
                                onClick={handleBack}
                                className="min-h-[40px] sm:min-h-0"
                            >
                                Quay lại
                            </Button>
                            <Tag color={statusTag.color} className="m-0 rounded-full px-3 py-0.5 text-xs font-semibold">
                                {statusTag.label}
                            </Tag>
                        </div>

                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
                            <h1 className="m-0 font-display text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                                {student.fullName || FALLBACK_TEXT}
                            </h1>
                            <span className="rounded-md border border-teal-200 bg-teal-50 px-2.5 py-0.5 font-mono tabular-nums text-xs font-bold text-[#0F766E]">
                                MSSV: {student.code || FALLBACK_TEXT}
                            </span>
                            {classMajor !== FALLBACK_TEXT && (
                                <span className="text-sm font-medium text-slate-500">
                                    {classMajor}
                                </span>
                            )}
                        </div>

                        <div className="rounded-xl border border-teal-200/70 bg-teal-50/40 px-4 py-3">
                            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-[#0F766E]">
                                Tên đề tài chính thức
                            </div>
                            <p className="m-0 text-sm font-bold leading-relaxed text-slate-900 sm:text-base">
                                {officialTopicTitle}
                            </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs sm:text-sm text-slate-600">
                            <span>
                                Đợt đồ án: <strong className="font-semibold text-slate-800">{semesterName}</strong>
                            </span>
                            <span>
                                GVHD: <strong className="font-semibold text-slate-800">{mentorName}</strong>
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                                Tiến độ biểu mẫu:
                                <strong className="font-mono tabular-nums font-bold text-[#0F766E]">
                                    {progressPercent}%
                                </strong>
                                <span className="font-mono tabular-nums text-xs text-slate-500">
                                    ({completedFormsCount}/{forms.length})
                                </span>
                            </span>
                        </div>
                    </div>

                    {/* Top-right Action Group */}
                    {(showProgressLogButton || eligiblePrintCodes.length > 0) && (
                        <div className="flex flex-wrap items-center gap-2.5 shrink-0 w-full lg:w-auto lg:pt-0.5">
                            {showProgressLogButton && (
                                <Button
                                    type="primary"
                                    icon={<EditOutlined aria-hidden="true" />}
                                    onClick={() => navigate(`/lecturer/progress?registrationId=${registration.id}`)}
                                    className="min-h-[40px] sm:min-h-0 !bg-[#0F766E] hover:!bg-[#115E59] font-semibold shadow-xs"
                                >
                                    Ghi nhật ký
                                </Button>
                            )}
                            {eligiblePrintCodes.length > 0 && (
                                <Button
                                    icon={<PrinterOutlined aria-hidden="true" />}
                                    onClick={() =>
                                        setPrintModal({
                                            open: true,
                                            mode: 'all',
                                            formCode: 'DOSSIER_FULL',
                                            title: 'In toàn bộ biểu mẫu đủ điều kiện',
                                        })
                                    }
                                    className="min-h-[40px] sm:min-h-0"
                                >
                                    In toàn bộ
                                </Button>
                            )}
                        </div>
                    )}
                </div>
            </header>

            {/* Hồ sơ lưu chiểu (từ giai đoạn BM03_PASSED trở đi) */}
            {shouldFetchArchive && archiveDossier && !dossierQuery.isError && (
                <ArchiveDeadlineBanner
                    variant="compact"
                    audience="lecturer"
                    showAction={false}
                    dossier={archiveDossier}
                    registrationStatus={registration.status}
                />
            )}

            {/* Quyết định giao đề tài tốt nghiệp */}
            {topicDecisionInfo && (
                <section
                    aria-labelledby="topic-decision-card-heading"
                    className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 sm:p-5"
                >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-start gap-3 min-w-0">
                            <span
                                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-white text-[#059669]"
                                aria-hidden="true"
                            >
                                <FileProtectOutlined className="text-lg" />
                            </span>
                            <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <h2
                                        id="topic-decision-card-heading"
                                        className="m-0 font-display text-sm sm:text-base font-bold text-[#1E293B]"
                                    >
                                        Quyết định giao đề tài
                                    </h2>
                                    <Tag color="success" className="m-0 font-mono text-xs font-semibold">
                                        {topicDecisionInfo.decisionNumber || 'Đã ban hành'}
                                    </Tag>
                                    {topicDecisionInfo.adjustmentDeadline && (
                                        <Tag
                                            color={topicDecisionInfo.isAdjustmentOpen ? 'processing' : 'default'}
                                            className="m-0 text-xs font-medium"
                                        >
                                            {topicDecisionInfo.isAdjustmentOpen
                                                ? `Điều chỉnh tên: còn ${topicDecisionInfo.adjustmentDaysRemaining} ngày`
                                                : 'Đã qua hạn 07 ngày điều chỉnh tên'}
                                        </Tag>
                                    )}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                                    <span>
                                        Ngày ký:{' '}
                                        <strong className="font-mono tabular-nums text-slate-800">
                                            {formatDateValue(topicDecisionInfo.decisionDate)}
                                        </strong>
                                    </span>
                                    <span>
                                        Ngày công bố:{' '}
                                        <strong className="font-mono tabular-nums text-slate-800">
                                            {topicDecisionInfo.decisionPublishedAt
                                                ? dayjs(topicDecisionInfo.decisionPublishedAt).format('DD/MM/YYYY HH:mm')
                                                : FALLBACK_TEXT}
                                        </strong>
                                    </span>
                                    {topicDecisionInfo.adjustmentDeadline && (
                                        <span>
                                            Hạn nộp Phiếu đề nghị điều chỉnh tên đề tài ĐATN (07 ngày):{' '}
                                            <strong className="font-mono tabular-nums text-slate-800">
                                                {topicDecisionInfo.adjustmentDeadline.format('DD/MM/YYYY HH:mm')}
                                            </strong>
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {topicDecisionInfo.decisionId && (
                            <Button
                                icon={<EyeOutlined />}
                                onClick={() => setDecisionModalOpen(true)}
                                className="self-start sm:self-center shrink-0 min-h-[40px] sm:min-h-0 font-medium border-[#CBD5E1] text-[#1E293B] hover:border-[#059669] hover:text-[#059669]"
                            >
                                Xem Quyết định & In A4
                            </Button>
                        )}
                    </div>
                </section>
            )}

            {/* Việc cần xử lý — chỉ hiển thị cho chế độ GVHD khi có hành động ưu tiên */}
            {!isAdminMode && nextAction && (
                <section
                    aria-labelledby="next-action-heading"
                    className="overflow-hidden rounded-2xl border border-teal-300 bg-gradient-to-r from-teal-500/10 via-teal-50 to-white p-4 shadow-sm sm:p-5"
                >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="space-y-1">
                            <div className="flex items-center gap-2">
                                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#0F766E] text-white shadow-xs">
                                    <CheckCircleOutlined className="text-xs" aria-hidden="true" />
                                </span>
                                <h2
                                    id="next-action-heading"
                                    className="m-0 font-display text-base font-bold text-slate-900"
                                >
                                    Việc cần xử lý
                                </h2>
                                <Tag color="orange" className="m-0 rounded-full font-semibold">
                                    Ưu tiên
                                </Tag>
                            </div>
                            <p className="m-0 text-sm font-medium text-slate-700">
                                {nextAction.label}
                            </p>
                        </div>
                        <Button
                            type="primary"
                            icon={<ArrowRightOutlined aria-hidden="true" />}
                            onClick={() => handleAction(nextAction, formMap.get(nextAction.params?.formCode))}
                            className="self-start sm:self-center min-h-[40px] sm:min-h-0 !bg-[#0F766E] hover:!bg-[#115E59] shadow-xs"
                        >
                            Thực hiện ngay
                        </Button>
                    </div>
                </section>
            )}

            {/* Thanh tiến trình 5 chặng BM01 -> BM05 */}
            <section
                aria-labelledby="guidance-timeline-heading"
                className="rounded-2xl bg-white border border-slate-200/80 shadow-sm p-5"
            >
                <div className="mb-4 flex items-center gap-2.5">
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-800 text-white shadow-xs">
                        <ClockCircleOutlined className="text-xs" aria-hidden="true" />
                    </span>
                    <h2
                        id="guidance-timeline-heading"
                        className="m-0 font-display text-base font-bold text-slate-900"
                    >
                        Tiến trình học vụ 5 chặng
                    </h2>
                </div>

                <ol className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 lg:grid-cols-5">
                    {MILESTONE_ORDER.map((step) => {
                        const matchedForm = formMap.get(step.key);
                        const statusText = matchedForm?.statusLabel || 'Chưa bắt đầu';
                        const isActive =
                            matchedForm &&
                            matchedForm.status !== 'NOT_STARTED' &&
                            matchedForm.status !== 'NOT_CREATED' &&
                            matchedForm.status !== 'NO_RESULT';
                        const isDone = matchedForm && COMPLETED_FORM_STATUSES.has(matchedForm.status);
                        const style = MILESTONE_STYLES[step.key] || MILESTONE_STYLES.BM01;

                        return (
                            <li
                                key={step.key}
                                className={`relative flex flex-col justify-between overflow-hidden rounded-xl border p-3.5 transition-all duration-200 hover:shadow-xs ${
                                    isDone
                                        ? 'border-emerald-200 bg-emerald-50/40'
                                        : isActive
                                        ? `${style.activeBorder} ${style.activeBg}`
                                        : 'border-slate-200 bg-slate-50/70'
                                }`}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span
                                        className={`flex h-7 w-7 items-center justify-center rounded-lg text-xs font-bold ${
                                            isDone
                                                ? 'bg-emerald-600 text-white shadow-xs'
                                                : isActive
                                                ? 'bg-slate-800 text-white shadow-xs'
                                                : 'bg-slate-200 text-slate-600'
                                        }`}
                                    >
                                        {style.icon}
                                    </span>
                                    <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-400">
                                        {style.stepNumber}
                                    </span>
                                </div>
                                <div className="mt-2.5">
                                    <div className="text-xs font-bold leading-snug text-slate-800">
                                        {step.label}
                                    </div>
                                    <div className="mt-1 flex items-center gap-1.5">
                                        <span
                                            className={`h-1.5 w-1.5 rounded-full ${
                                                isDone
                                                    ? 'bg-emerald-500'
                                                    : isActive
                                                    ? style.dotColor
                                                    : 'bg-slate-300'
                                            }`}
                                        />
                                        <span className="text-xs font-medium text-slate-600">
                                            {statusText}
                                        </span>
                                    </div>
                                </div>
                            </li>
                        );
                    })}
                </ol>
            </section>

            {/* Ngoại lệ học vụ (Gia hạn cá nhân & Đơn xin rút/bảo lưu) */}
            {activeApprovedExtensions.length > 0 && (
                <Alert
                    type="info"
                    showIcon
                    title="Sinh viên đang có gia hạn hạn nộp cá nhân được Viện phê duyệt"
                    description={
                        <div className="flex flex-wrap gap-2 mt-1">
                            {activeApprovedExtensions.map((ext) => (
                                <Tag key={ext.id} color="blue">
                                    {ext.milestoneType}: đến {dayjs(ext.approvedDeadline).format('DD/MM/YYYY HH:mm')}
                                </Tag>
                            ))}
                        </div>
                    }
                />
            )}

            {pendingAdvisorWithdrawal && (
                <Alert
                    type="warning"
                    showIcon
                    title={`Sinh viên gửi đơn xin ${pendingAdvisorWithdrawal.requestType === 'DEFER' ? 'bảo lưu' : 'rút'} đề tài sau Quyết định giao`}
                    description={
                        <p className="m-0 text-sm text-slate-700">
                            <strong>Lý do sinh viên nêu:</strong> {pendingAdvisorWithdrawal.reason}
                        </p>
                    }
                    action={
                        !isAdminMode && (
                            <Button
                                type="primary"
                                icon={<AuditOutlined aria-hidden="true" />}
                                onClick={() => {
                                    setAdvisorWithdrawalComment('');
                                    setWithdrawalModal({ open: true, record: pendingAdvisorWithdrawal });
                                }}
                            >
                                Xác nhận ý kiến GVHD
                            </Button>
                        )
                    }
                />
            )}

            {/* Yêu cầu bổ sung thông tin từ Viện (BM03 & BM04) */}
            {(isBm03MoreInfoRequired || isBm04MoreInfoRequired) && (
                <section aria-label="Yêu cầu bổ sung thông tin từ Viện" className="space-y-3">
                    {isBm03MoreInfoRequired && (
                        <Alert
                            type="warning"
                            showIcon
                            title="Viện yêu cầu bổ sung thông tin cho đề nghị dừng đề tài (Phiếu theo dõi tiến độ)"
                            description={(
                                <div className="space-y-2">
                                    <p className="m-0 text-sm text-slate-700">
                                        <strong>Nội dung yêu cầu:</strong>{' '}
                                        {stopReview.moreInfoRequestNote || 'Viện đề nghị GVHD cung cấp thêm minh chứng và giải trình.'}
                                    </p>
                                </div>
                            )}
                            action={(
                                <Button
                                    type="primary"
                                    icon={<SendOutlined aria-hidden="true" />}
                                    onClick={() => openMoreInfoModal('BM03', stopReview)}
                                >
                                    Gửi phản hồi bổ sung
                                </Button>
                            )}
                        />
                    )}
                    {isBm04MoreInfoRequired && (
                        <Alert
                            type="warning"
                            showIcon
                            title="Viện yêu cầu bổ sung thông tin cho Phiếu nhận xét của GVHD"
                            description={(
                                <div className="space-y-2">
                                    <p className="m-0 text-sm text-slate-700">
                                        <strong>Nội dung yêu cầu:</strong>{' '}
                                        {defenseReview.moreInfoRequestNote || 'Viện đề nghị GVHD giải trình và bổ sung minh chứng cho đề nghị không cho bảo vệ.'}
                                    </p>
                                </div>
                            )}
                            action={(
                                <Button
                                    type="primary"
                                    icon={<SendOutlined aria-hidden="true" />}
                                    onClick={() => openMoreInfoModal('BM04', defenseReview)}
                                >
                                    Gửi phản hồi bổ sung
                                </Button>
                            )}
                        />
                    )}
                </section>
            )}

            {/* Hồ sơ biểu mẫu đã nộp */}
            <section aria-label="Danh sách biểu mẫu học vụ">
                <GuidanceFormList
                    forms={forms}
                    onAction={handleAction}
                    readOnly={isAdminMode}
                    focusedFormCode={focusedFormCode}
                    canAdvisorSignBm02={canAdvisorSignBm02}
                />
            </section>

            {/* Thông tin sinh viên */}
            <Card
                title={(
                    <span className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
                        <UserOutlined aria-hidden="true" />
                        Thông tin sinh viên
                    </span>
                )}
                className="overflow-hidden rounded-2xl border-slate-200/80 shadow-sm"
            >
                <Descriptions column={{ xs: 1, sm: 2, lg: 3 }} size="small">
                    <Descriptions.Item label="Email">{student.email || FALLBACK_TEXT}</Descriptions.Item>
                    <Descriptions.Item label="Số điện thoại">
                        <span className="font-mono tabular-nums">{student.phone || FALLBACK_TEXT}</span>
                    </Descriptions.Item>
                    <Descriptions.Item label="Lớp">{profile.className || FALLBACK_TEXT}</Descriptions.Item>
                    <Descriptions.Item label="Chuyên ngành">{profile.major || FALLBACK_TEXT}</Descriptions.Item>
                    <Descriptions.Item label="Ngày sinh">
                        <span className="font-mono tabular-nums">{formatDateValue(profile.dateOfBirth)}</span>
                    </Descriptions.Item>
                    <Descriptions.Item label="Khóa đào tạo">
                        <span className="font-mono tabular-nums">{profile.academicYear || FALLBACK_TEXT}</span>
                    </Descriptions.Item>
                    <Descriptions.Item label="Nơi sinh">{profile.placeOfBirth || FALLBACK_TEXT}</Descriptions.Item>
                </Descriptions>
            </Card>

            {/* Modal in A4 chỉ mount khi người dùng bấm VIEW_PRINT */}
            {printModal.open && (
                <AcademicFormPrintModal
                    open={printModal.open}
                    onClose={() => setPrintModal({ open: false, mode: 'single', formCode: '', title: '' })}
                    title={printModal.title}
                    documentCode={printModal.formCode}
                    extraFooterActions={
                        canAdvisorSignBm02InModal ? (
                            <Popconfirm
                                title="Xác nhận Đơn đăng ký đề tài ĐATN"
                                description="Sau khi GVHD xác nhận, hồ sơ sẽ được chuyển lên Giám đốc chương trình thẩm định."
                                okText="Xác nhận"
                                cancelText="Hủy"
                                onConfirm={handleAdvisorSignBm02InModal}
                            >
                                <Button
                                    type="primary"
                                    icon={<SafetyCertificateOutlined />}
                                    loading={advisorSignMutation.isPending}
                                    className="bg-emerald-600 hover:bg-emerald-700 border-emerald-600 font-semibold"
                                >
                                    Ký xác nhận GVHD
                                </Button>
                            </Popconfirm>
                        ) : null
                    }
                >
                    {printModal.formCode === 'BM05' && !isBm05Published ? (
                        <Alert
                            type="warning"
                            showIcon
                            title="Kết quả bảo vệ chưa được công bố chính thức"
                        />
                    ) : (
                        renderPrintSheet()
                    )}
                </AcademicFormPrintModal>
            )}
            {/* Modal xem & in Quyết định giao đề tài A4 */}
            {decisionModalOpen && topicDecisionInfo?.decisionId && (
                <TopicDecisionDetailModal
                    open={decisionModalOpen}
                    decisionId={topicDecisionInfo.decisionId}
                    onClose={() => setDecisionModalOpen(false)}
                    canManage={false}
                />
            )}

            {/* Modal phản hồi yêu cầu bổ sung thông tin (BM03 / BM04) */}
            <Modal
                open={moreInfoModal.open}
                title={
                    moreInfoModal.kind === 'BM03'
                        ? 'Phản hồi bổ sung thông tin đề nghị dừng đề tài'
                        : 'Phản hồi bổ sung thông tin Phiếu nhận xét'
                }
                onCancel={closeMoreInfoModal}
                mask={{ closable: !submittingMoreInfo }}
                destroyOnHidden
                footer={[
                    <Button key="cancel" onClick={closeMoreInfoModal} disabled={submittingMoreInfo}>
                        Hủy
                    </Button>,
                    <Button
                        key="submit"
                        type="primary"
                        icon={<SendOutlined aria-hidden="true" />}
                        loading={submittingMoreInfo}
                        onClick={handleSubmitMoreInfo}
                    >
                        Xác nhận gửi phản hồi
                    </Button>,
                ]}
            >
                <div className="space-y-3 pt-2">
                    {moreInfoModal.review?.moreInfoRequestNote && (
                        <Alert
                            type="info"
                            showIcon
                            title="Yêu cầu từ Viện"
                            description={moreInfoModal.review.moreInfoRequestNote}
                        />
                    )}
                    <div>
                        <label
                            htmlFor="advisor-more-info-response-textarea"
                            className="mb-1.5 block text-sm font-medium text-slate-700"
                        >
                            Nội dung phản hồi bổ sung (tối thiểu 10 ký tự)
                        </label>
                        <Input.TextArea
                            id="advisor-more-info-response-textarea"
                            rows={4}
                            maxLength={2000}
                            showCount
                            value={moreInfoNote}
                            onChange={(e) => {
                                setMoreInfoNote(e.target.value);
                                if (moreInfoError) setMoreInfoError('');
                            }}
                            placeholder="Nhập nội dung giải trình và minh chứng bổ sung..."
                        />
                        {moreInfoError && (
                            <p className="mt-1.5 mb-0 text-xs font-medium text-red-600" role="alert">
                                {moreInfoError}
                            </p>
                        )}
                    </div>
                </div>
            </Modal>

            <Modal
                open={withdrawalModal.open}
                title="Xác nhận ý kiến GVHD cho đơn xin rút / bảo lưu"
                onCancel={() => !submittingWithdrawalReview && setWithdrawalModal({ open: false, record: null })}
                onOk={async () => {
                    const comment = advisorWithdrawalComment.trim();
                    if (comment.length < 5) {
                        message.warning('Vui lòng nhập ý kiến xác nhận (tối thiểu 5 ký tự).');
                        return;
                    }
                    try {
                        setSubmittingWithdrawalReview(true);
                        await postDecisionWithdrawalService.advisorReview(withdrawalModal.record.id, {
                            advisorComment: comment,
                        });
                        message.success('Đã xác nhận ý kiến GVHD và chuyển hồ sơ lên Viện.');
                        setWithdrawalModal({ open: false, record: null });
                        await queryClient.invalidateQueries({
                            queryKey: ['advisor-post-decision-withdrawals', scope, registration?.id],
                        });
                    } catch (error) {
                        message.error(error?.message || 'Không thể gửi ý kiến xác nhận.');
                    } finally {
                        setSubmittingWithdrawalReview(false);
                    }
                }}
                confirmLoading={submittingWithdrawalReview}
                okText="Xác nhận & chuyển lên Viện"
                cancelText="Hủy"
                destroyOnHidden
            >
                <div className="space-y-3 pt-2">
                    <p className="text-xs text-slate-600 m-0">
                        <strong>Lý do của sinh viên:</strong> {withdrawalModal.record?.reason}
                    </p>
                    <Input.TextArea
                        rows={4}
                        maxLength={600}
                        showCount
                        value={advisorWithdrawalComment}
                        onChange={(e) => setAdvisorWithdrawalComment(e.target.value)}
                        placeholder="Nhập ý kiến xác nhận của GVHD về tình hình thực hiện và đề xuất của sinh viên..."
                    />
                </div>
            </Modal>
        </div>
    );
}
