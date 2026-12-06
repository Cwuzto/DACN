import React, { useState, useMemo } from 'react';
import {
    Button,
    Modal,
    Collapse,
    Alert,
    message,
    Tag,
    Radio,
    Input,
} from 'antd';
import {
    FileDoneOutlined,
    CheckCircleOutlined,
    CloseCircleOutlined,
    FilePdfOutlined,
    EyeOutlined,
    PrinterOutlined,
    SafetyCertificateOutlined,
    AuditOutlined,
    CloseOutlined,
    ClockCircleOutlined,
    CalendarOutlined,
    EnvironmentOutlined,
    VideoCameraOutlined,
    DownOutlined,
    UpOutlined,
    MessageOutlined,
    UserOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useQueryClient } from '@tanstack/react-query';
import evaluationService from '../../../services/evaluationService';
import meetingLogService from '../../../services/meetingLogService';
import CheckpointSignModal from '../CheckpointSignModal';
import AcademicFormPrintModal from '../../prints/AcademicFormPrintModal';
import BM03PrintSheet from '../../prints/BM03PrintSheet';
import BM04PrintSheet from '../../prints/BM04PrintSheet';
import { queryKeys } from '../../../query/queryKeys';
import { meetingKeys } from '../../../queries/meetingQueries';
import { checkpointKeys } from '../../../queries/checkpointQueries';
import { dashboardKeys } from '../../../queries/dashboardQueries';
import useAuthStore from '../../../stores/authStore';

/**
 * StudentProgressActions
 *
 * Quản lý tương tác tiến độ của sinh viên (BM03, Checkpoints, BM04):
 * 1. Tương tác BM03:
 *    - Xem nhật ký các buổi gặp hướng dẫn (BM03 meeting logs).
 *    - Ký xác nhận trong 48h (studentAcknowledgeBM03: ACKNOWLEDGED, ACKNOWLEDGED_WITH_COMMENT, DECLINED_TO_ACKNOWLEDGE).
 *    - In biểu mẫu BM03 (BM03PrintSheet) khi có dữ liệu.
 * 2. Mốc Checkpoint:
 *    - Ký biên bản checkpoint hoặc gửi giải trình/khiếu nại (CheckpointSignModal).
 * 3. BM04:
 *    - Chỉ cho xem / in PDF khi giảng viên hướng dẫn đã ký / hoàn tất (signedAt hoặc status === 'COMPLETED').
 *    - Tuyệt đối KHÔNG hiển thị điểm số / kết quả bảo vệ khi chưa công bố (isPublished: false).
 *    - Chặn mount bản in trắng khi chưa có dữ liệu.
 *
 * Tuân thủ Rule 2.1 (TopicRegistration), Rule 2.4 (UTF-8 no BOM), Rule 2.6 (Icon component prop).
 */
export default function StudentProgressActions({
    item,
    registration,
    sources = {},
    onCompleted,
}) {
    const queryClient = useQueryClient();
    const currentUser = useAuthStore((s) => s.user);
    const scope = queryKeys.scope(currentUser);

    const kind = item?.kind || item?.taskType || '';

    // Unpack sources with fallbacks
    const bm03Record = sources.bm03Record || null;
    const bm04Record = sources.bm04Record || null;
    const meetingLogs = sources.meetingLogs || [];
    const checkpoints = sources.checkpoints || [];

    // State for BM03 48h Student Acknowledgement
    const [bm03AckModalOpen, setBm03AckModalOpen] = useState(false);
    const [bm03AckAction, setBm03AckAction] = useState('ACKNOWLEDGED');
    const [bm03AckComment, setBm03AckComment] = useState('');
    const [bm03AckTouched, setBm03AckTouched] = useState(false);
    const [ackSubmitting, setAckSubmitting] = useState(false);

    // State for Inline BM03 Meeting Timeline (Bento Collapse — no Drawer)
    const [expandedSessionKeys, setExpandedSessionKeys] = useState(null);

    // State for Checkpoint Signing / Appeal Modal
    const [checkpointSignModalOpen, setCheckpointSignModalOpen] = useState(false);
    const [selectedCheckpoint, setSelectedCheckpoint] = useState(null);

    // State for BM04 Evaluation Viewer
    const [bm04ViewerOpen, setBm04ViewerOpen] = useState(false);
    const [resolvedBm04, setResolvedBm04] = useState(bm04Record);
    const [bm04Loading, setBm04Loading] = useState(false);

    // Print state (A4)
    const [printConfig, setPrintConfig] = useState({
        open: false,
        type: null,
        title: '',
        documentCode: '',
    });

    // Helper: active meeting logs sorted chronologically
    const activeMeetingLogs = useMemo(() => {
        const meetings = bm03Record?.meetings || bm03Record?.meetingEntries || [];
        const raw = meetings.length > 0 ? meetings : meetingLogs;
        return (raw || [])
            .filter((entry) => !entry?.supersededBy && !entry?.isSuperseded)
            .sort((a, b) => {
                const dateDiff = new Date(a?.meetingDate || 0) - new Date(b?.meetingDate || 0);
                if (dateDiff !== 0) return dateDiff;
                return (a?.id || 0) - (b?.id || 0);
            });
    }, [bm03Record, meetingLogs]);

    const allSessionKeys = useMemo(
        () => activeMeetingLogs.map((entry, idx) => String(entry.id || `meeting-${idx}`)),
        [activeMeetingLogs]
    );

    const effectiveExpandedKeys = useMemo(() => {
        if (Array.isArray(expandedSessionKeys)) return expandedSessionKeys;
        if (allSessionKeys.length === 0) return [];
        if (allSessionKeys.length <= 2) return allSessionKeys;
        // Mặc định mở buổi mới nhất để sinh viên đọc ngay, tránh che màn hình
        return [allSessionKeys[allSessionKeys.length - 1]];
    }, [expandedSessionKeys, allSessionKeys]);

    const isAllExpanded =
        allSessionKeys.length > 0 && effectiveExpandedKeys.length === allSessionKeys.length;

    // Check BM03 data existence (hide View/Print buttons when no progress data exists)
    const hasBm03Data = Boolean(
        activeMeetingLogs.length > 0 ||
        bm03Record?.finalizedAt ||
        bm03Record?.studentSignedAt ||
        bm03Record?.advisorSignedAt ||
        bm03Record?.finalPdfFileUrl ||
        bm03Record?.midtermEvaluation ||
        bm03Record?.finalStageEvaluation
    );

    // Check BM03 48h status
    const isBm03AdvisorSigned = Boolean(bm03Record?.advisorSignedAt);
    const isBm03AckProcessed = [
        'ACKNOWLEDGED',
        'ACKNOWLEDGED_WITH_COMMENT',
        'DECLINED_TO_ACKNOWLEDGE',
        'ACKNOWLEDGEMENT_TIMEOUT',
    ].includes(bm03Record?.studentAckStatus);

    const isBm03AckPending =
        (kind === 'BM03_ACK' ||
            ['PENDING', 'PENDING_STUDENT_ACKNOWLEDGEMENT'].includes(bm03Record?.studentAckStatus)) &&
        isBm03AdvisorSigned &&
        !isBm03AckProcessed;

    // Check BM04 Signing & Completion status (SECURITY GUARD)
    const activeBm04 = resolvedBm04 || bm04Record;
    const isBm04Signed = Boolean(
        activeBm04 &&
        activeBm04.status !== 'DRAFT' &&
        (
            activeBm04.isLocked ||
            ['OFFICIAL', 'SIGNED_APPROVED', 'COMPLETED', 'PENDING_INSTITUTE_REVIEW'].includes(activeBm04.status) ||
            (activeBm04.signedAt && activeBm04.lecturerSignature)
        )
    );

    // Defense results publication check (immutable security rule)
    const isDefensePublished = Boolean(
        registration?.isDefenseResultPublished ||
        registration?.defenseResultPublished ||
        activeBm04?.isPublished ||
        registration?.status === 'COMPLETED' ||
        registration?.status === 'DEFENSE_PASSED'
    );

    // Central cache invalidation helper
    const handleSuccessCallback = async () => {
        try {
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) }),
                queryClient.invalidateQueries({ queryKey: dashboardKeys.studentDashboard(scope) }),
                queryClient.invalidateQueries({ queryKey: meetingKeys.all(scope) }),
                queryClient.invalidateQueries({ queryKey: checkpointKeys.all(scope) }),
                queryClient.invalidateQueries({ queryKey: queryKeys.grading.all(scope) }),
                queryClient.invalidateQueries({ queryKey: queryKeys.archives.all(scope) }),
            ]);
        } catch {
            // Non-critical cache cleanup failure
        }
        if (typeof onCompleted === 'function') {
            onCompleted();
        }
    };

    // Handler: Student acknowledges BM03 within 48h
    const handleStudentAckBM03 = async (actionToSubmit) => {
        const action = actionToSubmit || bm03AckAction;
        if (action === 'DECLINED_TO_ACKNOWLEDGE' && !bm03AckComment.trim()) {
            setBm03AckTouched(true);
            message.warning('Bắt buộc nhập lý do khi từ chối ký xác nhận.');
            return;
        }

        const recordId = bm03Record?.id || item?.bm03RecordId || item?.sourceId || registration?.id;
        if (!recordId) {
            message.error('Không tìm thấy mã hồ sơ Phiếu theo dõi tiến độ để xác nhận.');
            return;
        }

        try {
            setAckSubmitting(true);
            const payload = {
                action,
                comment: bm03AckComment.trim() || undefined,
                studentNote: bm03AckComment.trim() || undefined,
            };

            const res = await evaluationService.studentAcknowledgeBM03(recordId, payload);
            if (res.success) {
                message.success('Đã gửi phản hồi xác nhận Phiếu theo dõi tiến độ thành công!');
                setBm03AckModalOpen(false);
                setBm03AckComment('');
                setBm03AckTouched(false);
                await handleSuccessCallback();
            } else {
                message.error(res.message || 'Không thể gửi phản hồi xác nhận Phiếu theo dõi tiến độ.');
            }
        } catch (error) {
            message.error(error?.message || 'Có lỗi xảy ra khi gửi phản hồi xác nhận Phiếu theo dõi tiến độ.');
        } finally {
            setAckSubmitting(false);
        }
    };

    // Handler: Open BM04 viewer safely
    const handleViewBM04 = async () => {
        if (!isBm04Signed) {
            message.warning('Phiếu nhận xét chưa được giảng viên hướng dẫn ký duyệt hoàn tất.');
            return;
        }

        try {
            setBm04Loading(true);
            if (!activeBm04?.thesisFormatScore && registration?.id) {
                const res = await evaluationService.getBM04Record(registration.id);
                if (res.success && res.data) {
                    setResolvedBm04(res.data);
                }
            }
            setBm04ViewerOpen(true);
        } catch (error) {
            message.error(error?.message || 'Không thể tải Phiếu nhận xét.');
        } finally {
            setBm04Loading(false);
        }
    };

    // Handler: Open BM04 print sheet safely
    const handleOpenBM04Print = () => {
        if (!isBm04Signed) {
            message.warning('Phiếu nhận xét chưa được giảng viên hướng dẫn ký duyệt hoàn tất.');
            return;
        }
        if (!activeBm04) {
            message.warning('Chưa có dữ liệu Phiếu nhận xét để in.');
            return;
        }
        setPrintConfig({
            open: true,
            type: 'BM04',
            title: 'PHIẾU NHẬN XÉT KHÓA LUẬN TỐT NGHIỆP CỦA NGƯỜI HƯỚNG DẪN',
            documentCode: 'BM04',
        });
    };

    // Handler: Open BM03 print sheet safely
    const handleOpenBM03Print = () => {
        if (activeMeetingLogs.length === 0 && !bm03Record) {
            message.warning('Chưa có dữ liệu Phiếu theo dõi tiến độ để in.');
            return;
        }
        setPrintConfig({
            open: true,
            type: 'BM03',
            title: 'PHIẾU THEO DÕI TIẾN ĐỘ THỰC HIỆN KHÓA LUẬN TỐT NGHIỆP',
            documentCode: 'BM03',
        });
    };

    // Handler: Open Checkpoint sign/appeal
    const handleOpenCheckpoint = (checkpointItem) => {
        const target = checkpointItem || (checkpoints && checkpoints[0]) || null;
        setSelectedCheckpoint(target);
        setCheckpointSignModalOpen(true);
    };

    return (
        <div className="student-progress-actions py-2 space-y-3" data-testid="student-progress-actions">
            {hasBm03Data && (
                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
                    <div className="flex flex-wrap items-center gap-2">
                        <Tag color="cyan" className="m-0 font-semibold">
                            {activeMeetingLogs.length} buổi hướng dẫn
                        </Tag>
                        <Tag color="success" className="m-0">
                            {activeMeetingLogs.filter((m) => Boolean(m?.advisorSignedAt || m?.isLocked)).length} buổi đã ký khóa
                        </Tag>
                        {bm03Record?.midtermStageEvaluation?.decision && (
                            <Tag color={bm03Record.midtermStageEvaluation.decision === 'PASS' ? 'processing' : 'error'} className="m-0">
                                Giữa kỳ: {bm03Record.midtermStageEvaluation.decision === 'PASS' ? 'Đạt' : 'Cần lưu ý'}
                            </Tag>
                        )}
                        {bm03Record?.finalStageEvaluation?.decision && (
                            <Tag color={bm03Record.finalStageEvaluation.decision === 'PASS' ? 'purple' : 'error'} className="m-0">
                                Cuối kỳ: {bm03Record.finalStageEvaluation.decision === 'PASS' ? 'Đạt' : 'Cần lưu ý'}
                            </Tag>
                        )}
                    </div>
                    <span className="text-slate-500">
                        Nhấp vào từng buổi bên dưới để xem đầy đủ nội dung GVHD ghi nhận.
                    </span>
                </div>
            )}

            {/* Action Bar */}
            <div className="flex flex-wrap items-center gap-2">
                {/* BM03 48h Ack Button */}
                {isBm03AckPending && (
                    <Button
                        type="primary"
                        icon={<FileDoneOutlined />}
                        onClick={() => setBm03AckModalOpen(true)}
                        className="bg-teal-700 hover:bg-teal-800 min-h-[40px] sm:min-h-0"
                    >
                        Ký xác nhận
                    </Button>
                )}

                {/* BM03 Inline Toggle & Print Buttons */}
                {hasBm03Data && (
                    <>
                        {activeMeetingLogs.length > 0 && (
                            <Button
                                type={!isBm03AckPending ? 'default' : 'default'}
                                icon={isAllExpanded ? <UpOutlined /> : <DownOutlined />}
                                onClick={() =>
                                    setExpandedSessionKeys(isAllExpanded ? [] : allSessionKeys)
                                }
                                className="min-h-[40px] sm:min-h-0"
                            >
                                {isAllExpanded ? 'Thu gọn tất cả buổi' : `Mở tất cả (${activeMeetingLogs.length} buổi)`}
                            </Button>
                        )}

                        <Button
                            type={!isBm03AckPending ? 'primary' : 'default'}
                            icon={<PrinterOutlined />}
                            onClick={handleOpenBM03Print}
                            className="min-h-[40px] sm:min-h-0"
                        >
                            In phiếu
                        </Button>
                    </>
                )}

                {/* Checkpoint Signing or Appeal Button */}
                {(kind === 'CHECKPOINT_SUBMIT' || kind === 'CHECKPOINT_VIEW' || kind === 'BM03_APPEAL' || (checkpoints && checkpoints.length > 0)) && (
                    <Button
                        icon={kind === 'BM03_APPEAL' ? <AuditOutlined /> : <SafetyCertificateOutlined />}
                        onClick={() => handleOpenCheckpoint()}
                        className="min-h-[40px] sm:min-h-0"
                    >
                        {kind === 'BM03_APPEAL' ? 'Gửi giải trình' : 'Ký biên bản'}
                    </Button>
                )}

                {/* BM04 View & Print Buttons (chỉ hiển thị khi GVHD đã ký hoàn tất) */}
                {isBm04Signed && (
                    <>
                        <Button
                            icon={<EyeOutlined />}
                            onClick={handleViewBM04}
                            loading={bm04Loading}
                            className="min-h-[40px] sm:min-h-0"
                        >
                            Xem Phiếu nhận xét
                        </Button>

                        <Button
                            icon={<PrinterOutlined />}
                            onClick={handleOpenBM04Print}
                            className="min-h-[40px] sm:min-h-0"
                        >
                            In Phiếu nhận xét
                        </Button>
                    </>
                )}
            </div>

            {/* Inline Bento Session Accordion (không dùng Drawer che màn hình) */}
            {hasBm03Data && activeMeetingLogs.length > 0 && (
                <div className="pt-1">
                    <Collapse
                        activeKey={effectiveExpandedKeys}
                        onChange={(keys) => setExpandedSessionKeys(Array.isArray(keys) ? keys : [keys].filter(Boolean))}
                        ghost
                        className="bm03-inline-collapse"
                        items={activeMeetingLogs.map((entry, idx) => {
                            const sessionKey = String(entry.id || `meeting-${idx}`);
                            const sessionNo = entry.sessionNumber || idx + 1;
                            const isOnline = entry.meetingMode === 'ONLINE';
                            const isSigned = Boolean(entry.advisorSignedAt || entry.isLocked);
                            const ratingLabel =
                                entry.progressRating === 'ON_TRACK'
                                    ? 'Đúng tiến độ'
                                    : entry.progressRating === 'AT_RISK'
                                    ? 'Có nguy cơ chậm'
                                    : entry.progressRating === 'BEHIND_SCHEDULE' || entry.progressRating === 'OFF_TRACK'
                                    ? 'Chậm tiến độ'
                                    : null;
                            const ratingColor =
                                entry.progressRating === 'ON_TRACK'
                                    ? 'success'
                                    : entry.progressRating === 'AT_RISK'
                                    ? 'warning'
                                    : 'error';

                            return {
                                key: sessionKey,
                                className:
                                    'mb-2.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs',
                                label: (
                                    <div className="flex flex-wrap items-center justify-between gap-2 pr-2">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="inline-flex items-center justify-center rounded-lg bg-teal-50 px-2.5 py-0.5 text-xs font-bold text-teal-800 border border-teal-200">
                                                Buổi {sessionNo}
                                            </span>
                                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 tabular-nums">
                                                <CalendarOutlined className="text-slate-400" />
                                                {entry.meetingDate ? dayjs(entry.meetingDate).format('DD/MM/YYYY') : '---'}
                                            </span>
                                            {entry.locationOrLink && (
                                                <span className="inline-flex items-center gap-1 text-xs text-slate-500 break-all">
                                                    {isOnline ? <VideoCameraOutlined /> : <EnvironmentOutlined />}
                                                    {isOnline ? 'Trực tuyến' : 'Trực tiếp'}: {entry.locationOrLink}
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {ratingLabel && (
                                                <Tag color={ratingColor} className="m-0 text-[11px]">
                                                    {ratingLabel}
                                                </Tag>
                                            )}
                                            <Tag color={isSigned ? 'success' : 'warning'} className="m-0 text-[11px]">
                                                {isSigned ? 'Đã ký khóa' : 'Chưa ký'}
                                            </Tag>
                                        </div>
                                    </div>
                                ),
                                children: (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 text-xs text-slate-700">
                                        <div className="space-y-2 rounded-lg bg-slate-50 p-3 border border-slate-100">
                                            <div>
                                                <div className="font-semibold text-slate-500 uppercase tracking-wide text-[11px] mb-0.5">
                                                    Nội dung trao đổi
                                                </div>
                                                <div className="text-slate-800 whitespace-pre-wrap">
                                                    {entry.discussionContent || entry.content || '---'}
                                                </div>
                                            </div>
                                            {entry.studentCompletedWork && (
                                                <div className="pt-1 border-t border-slate-200/70">
                                                    <div className="font-semibold text-slate-500 uppercase tracking-wide text-[11px] mb-0.5">
                                                        Kết quả sinh viên đã làm
                                                    </div>
                                                    <div className="text-slate-800 whitespace-pre-wrap">
                                                        {entry.studentCompletedWork}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                        <div className="space-y-2 rounded-lg bg-teal-50/40 p-3 border border-teal-100">
                                            <div>
                                                <div className="font-semibold text-teal-800 uppercase tracking-wide text-[11px] mb-0.5">
                                                    Nhiệm vụ kế tiếp
                                                </div>
                                                <div className="text-slate-800 whitespace-pre-wrap">
                                                    {entry.nextTasks || entry.nextPlan || entry.studentTasks || '---'}
                                                </div>
                                                {entry.expectedDeadline && (
                                                    <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-teal-700 font-medium">
                                                        <ClockCircleOutlined />
                                                        Hạn dự kiến: {dayjs(entry.expectedDeadline).format('DD/MM/YYYY')}
                                                    </div>
                                                )}
                                            </div>
                                            {entry.remainingIssues && (
                                                <div className="pt-1 border-t border-teal-200/60">
                                                    <div className="font-semibold text-amber-700 uppercase tracking-wide text-[11px] mb-0.5">
                                                        Vấn đề còn tồn đọng
                                                    </div>
                                                    <div className="text-slate-800 whitespace-pre-wrap">
                                                        {entry.remainingIssues}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ),
                            };
                        })}
                    />
                </div>
            )}

            {/* Modal Xác Nhận BM03 48 Giờ (Bento Trust Card + Interactive Choice Cards + Fixed-size Input) */}
            <Modal
                title={
                    <div className="flex items-center gap-2.5">
                        <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-teal-50 text-teal-700 border border-teal-200">
                            <FileDoneOutlined />
                        </span>
                        <div>
                            <div className="font-bold text-slate-900 leading-tight">
                                Xác Nhận Phiếu Theo Dõi Tiến Độ
                            </div>
                            <div className="text-xs font-normal text-slate-500">
                                Ký xác nhận điện tử trong thời hạn 48 giờ kể từ khi GVHD hoàn tất
                            </div>
                        </div>
                    </div>
                }
                open={bm03AckModalOpen}
                onCancel={() => {
                    setBm03AckModalOpen(false);
                    setBm03AckTouched(false);
                }}
                footer={null}
                width={660}
                centered
                destroyOnHidden
            >
                <div className="space-y-4 pt-3">
                    {/* Bento Metadata Summary Card */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-3.5 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                            <div className="flex items-start gap-2">
                                <UserOutlined className="text-teal-700 mt-0.5" />
                                <div>
                                    <div className="text-slate-500">GVHD đã ký chốt</div>
                                    <div className="font-semibold text-slate-800">
                                        {bm03Record?.advisorSignedBy?.fullName ||
                                            registration?.topic?.mentor?.fullName ||
                                            'Giảng viên hướng dẫn'}
                                    </div>
                                    <div className="text-[11px] text-slate-500 tabular-nums">
                                        Lúc:{' '}
                                        {bm03Record?.advisorSignedAt
                                            ? dayjs(bm03Record.advisorSignedAt).format('DD/MM/YYYY HH:mm')
                                            : '---'}
                                    </div>
                                </div>
                            </div>
                            <div className="flex items-start gap-2">
                                <ClockCircleOutlined className="text-amber-600 mt-0.5" />
                                <div>
                                    <div className="text-slate-500">Hạn phản hồi (48 giờ)</div>
                                    <div className="font-semibold text-slate-800 tabular-nums">
                                        {bm03Record?.studentAckDeadlineAt
                                            ? dayjs(bm03Record.studentAckDeadlineAt).format('DD/MM/YYYY HH:mm')
                                            : 'Trong 48 giờ tới'}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                        <Tag color="cyan" className="m-0 text-[11px]">
                                            {activeMeetingLogs.length} buổi gặp
                                        </Tag>
                                        {bm03Record?.finalStageEvaluation?.decision && (
                                            <Tag
                                                color={bm03Record.finalStageEvaluation.decision === 'PASS' || bm03Record.finalStageEvaluation.decision === 'CONTINUE_TO_BM04' ? 'success' : 'error'}
                                                className="m-0 text-[11px]"
                                            >
                                                {bm03Record.finalStageEvaluation.decision === 'PASS' || bm03Record.finalStageEvaluation.decision === 'CONTINUE_TO_BM04'
                                                    ? 'Đạt cuối kỳ'
                                                    : 'Cần xem xét'}
                                            </Tag>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {bm03Record?.finalPdfFileUrl && (
                            <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between gap-2 flex-wrap">
                                <span className="text-[11px] text-slate-500">
                                    Vui lòng kiểm tra kỹ nội dung bản PDF trước khi xác nhận điện tử:
                                </span>
                                <Button
                                    size="small"
                                    icon={<FilePdfOutlined />}
                                    href={bm03Record.finalPdfFileUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    Mở bản PDF
                                </Button>
                            </div>
                        )}
                    </div>

                    {/* Interactive Selection Cards */}
                    <div className="space-y-2">
                        <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                            Chọn hình thức phản hồi
                        </div>
                        <Radio.Group
                            value={bm03AckAction}
                            onChange={(e) => {
                                setBm03AckAction(e.target.value);
                                setBm03AckTouched(false);
                            }}
                            className="w-full"
                        >
                            <div className="space-y-2.5">
                                {[
                                    {
                                        value: 'ACKNOWLEDGED',
                                        title: 'Ký xác nhận đồng ý',
                                        desc: 'Ký xác nhận sinh viên đồng ý với kết quả Phiếu theo dõi tiến độ của GVHD.',
                                        icon: <CheckCircleOutlined />,
                                        activeCls: 'border-teal-600 bg-teal-50/70 ring-2 ring-teal-500/20',
                                        iconCls: 'bg-teal-100 text-teal-700',
                                        titleCls: 'text-slate-900',
                                    },
                                    {
                                        value: 'ACKNOWLEDGED_WITH_COMMENT',
                                        title: 'Xác nhận kèm ý kiến',
                                        desc: 'Xác nhận đã biết và gửi kèm ghi chú hoặc ý kiến bổ sung tới GVHD và Viện.',
                                        icon: <MessageOutlined />,
                                        activeCls: 'border-sky-600 bg-sky-50/70 ring-2 ring-sky-500/20',
                                        iconCls: 'bg-sky-100 text-sky-700',
                                        titleCls: 'text-slate-900',
                                    },
                                    {
                                        value: 'DECLINED_TO_ACKNOWLEDGE',
                                        title: 'Từ chối ký xác nhận',
                                        desc: 'Không đồng thuận với nội dung đánh giá; bắt buộc nêu rõ lý do để Viện xem xét.',
                                        icon: <CloseCircleOutlined />,
                                        activeCls: 'border-rose-600 bg-rose-50/70 ring-2 ring-rose-500/20',
                                        iconCls: 'bg-rose-100 text-rose-700',
                                        titleCls: 'text-rose-800',
                                    },
                                ].map((option) => {
                                    const isSelected = bm03AckAction === option.value;
                                    return (
                                        <div
                                            key={option.value}
                                            role="button"
                                            tabIndex={0}
                                            onClick={() => {
                                                setBm03AckAction(option.value);
                                                setBm03AckTouched(false);
                                            }}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' || e.key === ' ') {
                                                    e.preventDefault();
                                                    setBm03AckAction(option.value);
                                                    setBm03AckTouched(false);
                                                }
                                            }}
                                            className={`w-full rounded-xl border p-3.5 transition-all duration-150 cursor-pointer flex items-start justify-between gap-3 ${
                                                isSelected
                                                    ? option.activeCls
                                                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                                            }`}
                                        >
                                            <div className="flex items-start gap-3">
                                                <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm ${option.iconCls}`}>
                                                    {option.icon}
                                                </span>
                                                <div>
                                                    <div className={`text-sm font-bold leading-snug ${option.titleCls}`}>
                                                        {option.title}
                                                    </div>
                                                    <div className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                                                        {option.desc}
                                                    </div>
                                                </div>
                                            </div>
                                            <Radio value={option.value} className="mt-1 shrink-0" />
                                        </div>
                                    );
                                })}
                            </div>
                        </Radio.Group>
                    </div>

                    {(bm03AckAction === 'ACKNOWLEDGED_WITH_COMMENT' || bm03AckAction === 'DECLINED_TO_ACKNOWLEDGE') && (
                        <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                            <label htmlFor="bm03-ack-comment" className="text-xs font-semibold block text-slate-800">
                                {bm03AckAction === 'DECLINED_TO_ACKNOWLEDGE'
                                    ? 'Lý do từ chối ký (* bắt buộc):'
                                    : 'Ý kiến phản hồi bổ sung:'}
                            </label>
                            <Input.TextArea
                                id="bm03-ack-comment"
                                rows={3}
                                maxLength={1000}
                                showCount
                                value={bm03AckComment}
                                status={
                                    bm03AckAction === 'DECLINED_TO_ACKNOWLEDGE' &&
                                    bm03AckTouched &&
                                    !bm03AckComment.trim()
                                        ? 'error'
                                        : ''
                                }
                                onBlur={() => setBm03AckTouched(true)}
                                onChange={(e) => setBm03AckComment(e.target.value)}
                                placeholder={
                                    bm03AckAction === 'DECLINED_TO_ACKNOWLEDGE'
                                        ? 'Nêu rõ lý do từ chối ký xác nhận để Viện và GVHD kiểm tra...'
                                        : 'Nhập ý kiến góp ý hoặc ghi chú của bạn...'
                                }
                                style={{ borderRadius: 8, resize: 'none' }}
                                aria-describedby={
                                    bm03AckAction === 'DECLINED_TO_ACKNOWLEDGE' &&
                                    bm03AckTouched &&
                                    !bm03AckComment.trim()
                                        ? 'bm03-ack-comment-error'
                                        : undefined
                                }
                            />
                            {bm03AckAction === 'DECLINED_TO_ACKNOWLEDGE' &&
                                bm03AckTouched &&
                                !bm03AckComment.trim() && (
                                    <div id="bm03-ack-comment-error" className="text-xs text-rose-600 pt-1">
                                        Vui lòng nhập lý do cụ thể trước khi từ chối ký xác nhận.
                                    </div>
                                )}
                        </div>
                    )}

                    <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-200">
                        <Button
                            icon={<CloseOutlined />}
                            onClick={() => {
                                setBm03AckModalOpen(false);
                                setBm03AckTouched(false);
                            }}
                            className="min-h-[40px] sm:min-h-0"
                        >
                            Đóng
                        </Button>
                        {bm03AckAction === 'ACKNOWLEDGED' && (
                            <Button
                                type="primary"
                                icon={<CheckCircleOutlined />}
                                loading={ackSubmitting}
                                onClick={() => handleStudentAckBM03('ACKNOWLEDGED')}
                                className="bg-teal-700 hover:bg-teal-800 min-h-[40px] sm:min-h-0"
                            >
                                Ký xác nhận đã biết
                            </Button>
                        )}
                        {bm03AckAction === 'ACKNOWLEDGED_WITH_COMMENT' && (
                            <Button
                                type="primary"
                                icon={<FileDoneOutlined />}
                                loading={ackSubmitting}
                                onClick={() => handleStudentAckBM03('ACKNOWLEDGED_WITH_COMMENT')}
                                className="bg-teal-700 hover:bg-teal-800 min-h-[40px] sm:min-h-0"
                            >
                                Xác nhận kèm ý kiến
                            </Button>
                        )}
                        {bm03AckAction === 'DECLINED_TO_ACKNOWLEDGE' && (
                            <Button
                                danger
                                type="primary"
                                icon={<CloseCircleOutlined />}
                                loading={ackSubmitting}
                                onClick={() => handleStudentAckBM03('DECLINED_TO_ACKNOWLEDGE')}
                                className="min-h-[40px] sm:min-h-0"
                            >
                                Xác nhận từ chối ký
                            </Button>
                        )}
                    </div>
                </div>
            </Modal>

            {/* Checkpoint Sign / Appeal Modal */}
            {checkpointSignModalOpen && selectedCheckpoint && (
                <CheckpointSignModal
                    open={checkpointSignModalOpen}
                    onClose={() => setCheckpointSignModalOpen(false)}
                    checkpointEvaluation={selectedCheckpoint}
                    currentStudentName={currentUser?.fullName || currentUser?.name || ''}
                    onSuccess={() => {
                        setCheckpointSignModalOpen(false);
                        handleSuccessCallback();
                    }}
                />
            )}

            {/* Modal Xem Phiếu Nhận Xét BM04 (Chỉ đọc & Đảm bảo bảo mật) */}
            <Modal
                title={
                    <div className="flex items-center gap-2 font-bold text-slate-800">
                        <SafetyCertificateOutlined className="text-teal-700" />
                        <span>Phiếu Nhận Xét Của Người Hướng Dẫn</span>
                    </div>
                }
                open={bm04ViewerOpen}
                onCancel={() => setBm04ViewerOpen(false)}
                footer={
                    <div className="flex flex-wrap justify-between items-center gap-2 w-full">
                        <Button
                            icon={<PrinterOutlined />}
                            onClick={handleOpenBM04Print}
                            disabled={!isBm04Signed}
                            className="min-h-[40px] sm:min-h-0"
                        >
                            In Phiếu nhận xét
                        </Button>
                        <Button
                            icon={<CloseOutlined />}
                            onClick={() => setBm04ViewerOpen(false)}
                            className="min-h-[40px] sm:min-h-0"
                        >
                            Đóng
                        </Button>
                    </div>
                }
                width={720}
                destroyOnHidden
            >
                {activeBm04 && isBm04Signed ? (
                    <div className="space-y-4 pt-2">
                        <Alert
                            type="success"
                            showIcon
                            title="Phiếu nhận xét đã được GVHD ký duyệt điện tử"
                            description={`Ký số bởi: ${
                                activeBm04.lecturer?.fullName ||
                                activeBm04.advisorSignedBy?.fullName ||
                                activeBm04.lecturerSignature ||
                                'Giảng viên hướng dẫn'
                            } vào ngày ${
                                activeBm04.signedAt
                                    ? dayjs(activeBm04.signedAt).format('DD/MM/YYYY HH:mm')
                                    : '---'
                            }`}
                        />

                        <div className="p-4 bg-slate-50 rounded-xl space-y-3 text-sm text-slate-800 border border-slate-200">
                            <div className="flex justify-between border-b pb-2">
                                <span className="font-semibold text-slate-600">1. Hình thức khóa luận:</span>
                                <span className="font-bold text-slate-900">
                                    {activeBm04.thesisFormatScore ?? 'Đạt'}
                                </span>
                            </div>
                            <div className="flex justify-between border-b pb-2">
                                <span className="font-semibold text-slate-600">2. Nội dung nghiên cứu:</span>
                                <span className="font-bold text-slate-900">
                                    {activeBm04.researchContentScore ?? 'Đạt'}
                                </span>
                            </div>
                            <div className="flex justify-between border-b pb-2">
                                <span className="font-semibold text-slate-600">3. Tính ứng dụng thực tiễn:</span>
                                <span className="font-bold text-slate-900">
                                    {activeBm04.applicabilityScore ?? 'Đạt'}
                                </span>
                            </div>
                            <div className="flex justify-between border-b pb-2">
                                <span className="font-semibold text-slate-600">4. Thái độ làm việc:</span>
                                <span className="font-bold text-slate-900">
                                    {activeBm04.attitudeScore ?? 'Đạt'}
                                </span>
                            </div>
                            <div className="flex justify-between items-center pt-1">
                                <span className="font-bold text-slate-700">Kết luận của người hướng dẫn:</span>
                                <Tag
                                    color={
                                        activeBm04.conclusion === 'AGREED_FOR_DEFENSE'
                                            ? 'success'
                                            : 'error'
                                    }
                                    className="font-bold text-xs"
                                >
                                    {activeBm04.conclusion === 'AGREED_FOR_DEFENSE'
                                        ? 'Đồng ý cho bảo vệ'
                                        : 'Không đồng ý cho bảo vệ'}
                                </Tag>
                            </div>
                        </div>

                        {/* TUYỆT ĐỐI KHÔNG HIỂN THỊ ĐIỂM BẢO VỆ NẾU CHƯA CÔNG BỐ */}
                        {!isDefensePublished && (
                            <p className="text-xs text-slate-500 italic">
                                * Điểm đánh giá chi tiết của hội đồng bảo vệ sẽ hiển thị sau khi Viện công bố kết quả chính thức.
                            </p>
                        )}
                    </div>
                ) : (
                    <Alert
                        type="warning"
                        showIcon
                        title="Chưa có dữ liệu Phiếu nhận xét đã ký"
                        description="Phiếu nhận xét chưa được giảng viên hướng dẫn ký duyệt hoàn tất."
                    />
                )}
            </Modal>

            {/* Academic Form Print Modal (Chỉ mount khi có dữ liệu và đã ký) */}
            {printConfig.open && (
                <AcademicFormPrintModal
                    open={printConfig.open}
                    onClose={() =>
                        setPrintConfig({ open: false, type: null, title: '', documentCode: '' })
                    }
                    title={printConfig.title}
                    documentCode={printConfig.documentCode}
                >
                    {printConfig.type === 'BM03' && (activeMeetingLogs.length > 0 || bm03Record) && (
                        <BM03PrintSheet
                            meetingLogs={activeMeetingLogs}
                            checkpoints={checkpoints}
                            registration={registration}
                            bm03Record={bm03Record}
                        />
                    )}
                    {printConfig.type === 'BM04' && isBm04Signed && activeBm04 && (
                        <BM04PrintSheet
                            evaluation={activeBm04}
                            registration={registration}
                        />
                    )}
                </AcademicFormPrintModal>
            )}
        </div>
    );
}
