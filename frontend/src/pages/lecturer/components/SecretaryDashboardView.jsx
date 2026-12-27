import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Badge, Button, Card, Empty, Select, Tag, Typography } from 'antd';
import {
    ArrowRightOutlined,
    AuditOutlined,
    BellOutlined,
    CalendarOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    ExclamationCircleOutlined,
    FileDoneOutlined,
    FilePdfOutlined,
    FolderOpenOutlined,
    InboxOutlined,
    ReloadOutlined,
    SafetyCertificateOutlined,
    SendOutlined,
    UploadOutlined,
    UserOutlined,
    WarningOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useSecretaryQueue } from '../../../queries/dashboardQueries';
import ContentSkeleton from '../../../components/common/ContentSkeleton';
import MilestoneBulkRemindModal from '../../../components/common/MilestoneBulkRemindModal';
import { formatSemesterLabel } from '../../../utils/semesterDisplay';

const { Title, Text } = Typography;

const MILESTONE_META = {
    TOPIC_ASSIGNMENT: {
        label: 'QĐ giao đề tài',
        color: 'blue',
        actionLabel: 'Mở lập QĐ giao đề tài',
    },
    DEFENSE_ELIGIBILITY: {
        label: 'QĐ đủ ĐK bảo vệ',
        color: 'purple',
        actionLabel: 'Mở lập QĐ đủ ĐK bảo vệ',
    },
    GRADUATION_RECOGNITION: {
        label: 'QĐ công nhận kết quả',
        color: 'green',
        actionLabel: 'Mở QĐ công nhận kết quả',
    },
};

function getDecisionUploadRoute(decision, semesterId) {
    const decisionType = String(decision?.type || decision?.decisionType || decision?.kind || '').toUpperCase();
    if (decisionType === 'TOPIC_ASSIGNMENT') {
        return semesterId ? `/admin/project-periods/${semesterId}` : '/admin/project-periods';
    }
    return semesterId
        ? `/admin/oversight?semesterId=${semesterId}&tab=decisions`
        : '/admin/oversight?tab=decisions';
}

function getHandoffTargetRoute(milestone, semesterId) {
    if (milestone === 'TOPIC_ASSIGNMENT') {
        return semesterId ? `/admin/project-periods/${semesterId}` : '/admin/project-periods';
    }
    return semesterId
        ? `/admin/oversight?semesterId=${semesterId}&tab=decisions`
        : '/admin/oversight?tab=decisions';
}

export default function SecretaryDashboardView({
    user,
    scope,
    semesters = [],
    selectedSemesterId = null,
    onSemesterChange,
}) {
    const navigate = useNavigate();
    const [remindModalOpen, setRemindModalOpen] = useState(false);
    const queueQuery = useSecretaryQueue(scope, selectedSemesterId);
    const data = queueQuery.data || {};

    const activeSemester = data.semester || data.activeSemester || null;
    const effectiveSemesterId = selectedSemesterId ?? activeSemester?.id ?? semesters[0]?.id ?? null;

    const semesterOptions = useMemo(
        () => semesters.map((s) => ({ value: s.id, label: formatSemesterLabel(s) })),
        [semesters]
    );

    const kpis = data.kpis || data;
    const bm02ReadyForDecisionCount = Number(kpis.bm02ReadyForDecisionCount ?? 0);
    const decisionsMissingScanCount = Number(kpis.decisionsMissingScanCount ?? 0);
    const eligibleDefensePendingDecisionCount = Number(kpis.eligibleDefensePendingDecisionCount ?? 0);
    const hasDefenseEligibilityDecision = Boolean(kpis.hasDefenseEligibilityDecision);
    const archivesPendingSecretaryCount = Number(kpis.archivesPendingSecretaryCount ?? 0);
    const pendingExtensionsCount = Number(kpis.pendingExtensionsCount ?? 0);
    const pendingAbsencesCount = Number(kpis.pendingAbsencesCount ?? 0);

    const missingScanDecisions = Array.isArray(data.missingScanDecisions) ? data.missingScanDecisions : [];
    const recentHandoffs = Array.isArray(data.recentHandoffs) ? data.recentHandoffs : [];

    const periodRoute = effectiveSemesterId
        ? `/admin/project-periods/${effectiveSemesterId}`
        : '/admin/project-periods';
    const oversightUrl = (tab) =>
        effectiveSemesterId
            ? `/admin/oversight?semesterId=${effectiveSemesterId}&tab=${tab}`
            : `/admin/oversight?tab=${tab}`;

    const workQueueCards = [
        {
            key: 'bm02',
            title: 'Đơn đăng ký chờ lập QĐ giao đề tài',
            description: 'Hồ sơ đăng ký đề tài đã duyệt, sẵn sàng tổng hợp Quyết định giao đề tài.',
            count: bm02ReadyForDecisionCount,
            actionLabel: 'Mở đợt & lập QĐ',
            route: periodRoute,
            icon: <FileDoneOutlined />,
            tone: bm02ReadyForDecisionCount > 0 ? 'sky' : 'slate',
        },
        {
            key: 'missing-scan',
            title: 'QĐ thiếu bản scan đóng dấu đỏ',
            description: 'Quyết định đã ban hành trên hệ thống nhưng chưa đính kèm PDF scan pháp lý.',
            count: decisionsMissingScanCount,
            actionLabel: 'Bổ sung bản scan',
            route: oversightUrl('decisions'),
            icon: <FilePdfOutlined />,
            tone: decisionsMissingScanCount > 0 ? 'rose' : 'slate',
        },
        {
            key: 'defense-eligibility',
            title: 'SV đủ ĐK bảo vệ chờ QĐ',
            description: 'Sinh viên đạt điều kiện bảo vệ cần ban hành Quyết định danh sách hội đồng.',
            count: eligibleDefensePendingDecisionCount,
            actionLabel: 'Xử lý QĐ bảo vệ',
            route: oversightUrl('decisions'),
            icon: <SafetyCertificateOutlined />,
            tone: eligibleDefensePendingDecisionCount > 0 ? 'indigo' : 'slate',
            extraTag: hasDefenseEligibilityDecision ? (
                <Tag color="green" icon={<CheckCircleOutlined />} className="m-0 text-[11px] font-medium">
                    Đã ban hành QĐ
                </Tag>
            ) : null,
        },
        {
            key: 'archives',
            title: 'Hồ sơ lưu chiểu chờ Thư ký duyệt',
            description: 'Hồ sơ sau bảo vệ sinh viên đã nộp, chờ Thư ký đối chiếu và nghiệm thu.',
            count: archivesPendingSecretaryCount,
            actionLabel: 'Duyệt lưu chiểu',
            route: oversightUrl('archives'),
            icon: <FolderOpenOutlined />,
            tone: archivesPendingSecretaryCount > 0 ? 'teal' : 'slate',
        },
        {
            key: 'extensions',
            title: 'Đơn gia hạn chờ xử lý',
            description: 'Đề nghị gia hạn hạn nộp biểu mẫu / sản phẩm ĐATN đang chờ Thư ký xem xét.',
            count: pendingExtensionsCount,
            actionLabel: 'Xem đơn gia hạn',
            route: oversightUrl('extensions'),
            icon: <ClockCircleOutlined />,
            tone: pendingExtensionsCount > 0 ? 'amber' : 'slate',
        },
        {
            key: 'absences',
            title: 'Đơn vắng bảo vệ chờ xử lý',
            description: 'Đơn xin vắng bảo vệ có phép cần tiếp nhận và bố trí lịch bảo vệ bổ sung.',
            count: pendingAbsencesCount,
            actionLabel: 'Xem đơn vắng',
            route: oversightUrl('absences'),
            icon: <ExclamationCircleOutlined />,
            tone: pendingAbsencesCount > 0 ? 'amber' : 'slate',
        },
    ];

    const toneStyles = {
        sky: {
            border: 'border-sky-200/90 hover:border-sky-400',
            iconWrap: 'bg-sky-100 text-sky-700',
            count: 'text-sky-700',
            accent: 'bg-sky-600',
        },
        rose: {
            border: 'border-rose-200/90 hover:border-rose-400 bg-rose-50/20',
            iconWrap: 'bg-rose-100 text-rose-700',
            count: 'text-rose-700',
            accent: 'bg-rose-600',
        },
        indigo: {
            border: 'border-indigo-200/90 hover:border-indigo-400',
            iconWrap: 'bg-indigo-100 text-indigo-700',
            count: 'text-indigo-700',
            accent: 'bg-indigo-600',
        },
        teal: {
            border: 'border-teal-200/90 hover:border-teal-400',
            iconWrap: 'bg-teal-100 text-teal-700',
            count: 'text-teal-700',
            accent: 'bg-teal-600',
        },
        amber: {
            border: 'border-amber-200/90 hover:border-amber-400',
            iconWrap: 'bg-amber-100 text-amber-700',
            count: 'text-amber-700',
            accent: 'bg-amber-500',
        },
        slate: {
            border: 'border-slate-200/80 hover:border-slate-300',
            iconWrap: 'bg-slate-100 text-slate-600',
            count: 'text-slate-700',
            accent: 'bg-slate-300',
        },
    };

    if (queueQuery.isPending && !queueQuery.data) {
        return <ContentSkeleton variant="dashboard" />;
    }

    const totalPendingTasks =
        bm02ReadyForDecisionCount +
        decisionsMissingScanCount +
        eligibleDefensePendingDecisionCount +
        archivesPendingSecretaryCount +
        pendingExtensionsCount +
        pendingAbsencesCount;

    return (
        <section className="space-y-5 min-w-0">
            {/* 1. Header */}
            <Card className="overflow-hidden rounded-2xl border-slate-200/80 shadow-sm" styles={{ body: { padding: 0 } }}>
                <div className="h-1.5 w-full bg-gradient-to-r from-sky-700 via-blue-600 to-sky-500" />
                <div className="p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2.5">
                            <Title level={3} className="!mb-0 !text-slate-900">
                                Xin chào, {user?.fullName || 'Thư ký học vụ'}
                            </Title>
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-100/90 px-2.5 py-0.5 text-xs font-semibold text-sky-800">
                                <AuditOutlined />
                                Thư ký
                            </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-600">
                            {activeSemester?.name && (
                                <Tag
                                    color="blue"
                                    icon={<CalendarOutlined />}
                                    className="m-0 font-semibold border-sky-200 bg-sky-50 text-sky-800"
                                >
                                    Đợt: {activeSemester.name}
                                </Tag>
                            )}
                            <span className="inline-flex items-center gap-1 font-medium text-slate-700 tabular-nums">
                                Tổng đầu việc chờ xử lý: <strong className="text-sky-700">{totalPendingTasks}</strong>
                            </span>
                            {data.generatedAt && (
                                <span className="inline-flex items-center gap-1 text-slate-500 font-mono tabular-nums">
                                    <ClockCircleOutlined />
                                    Cập nhật lúc {dayjs(data.generatedAt).format('HH:mm DD/MM/YYYY')}
                                </span>
                            )}
                        </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
                        {semesterOptions.length > 0 && (
                            <Select
                                aria-label="Chọn học kỳ"
                                value={effectiveSemesterId || undefined}
                                onChange={(val) => onSemesterChange?.(val)}
                                options={semesterOptions}
                                className="w-full sm:w-[240px]"
                                placeholder="Chọn học kỳ"
                            />
                        )}
                        <Button
                            type="primary"
                            icon={<BellOutlined />}
                            onClick={() => setRemindModalOpen(true)}
                            className="w-full sm:w-auto min-h-[38px] sm:min-h-0"
                        >
                            Nhắc nộp hàng loạt
                        </Button>
                        <Button
                            icon={<ReloadOutlined />}
                            onClick={() => queueQuery.refetch()}
                            loading={queueQuery.isFetching}
                            className="w-full sm:w-auto min-h-[38px] sm:min-h-0"
                        >
                            Làm mới
                        </Button>
                    </div>
                </div>
            </Card>

            {queueQuery.isError && (
                <Alert
                    type="error"
                    showIcon
                    title="Không thể tải hàng chờ xử lý của Thư ký"
                    description={queueQuery.error?.message || 'Vui lòng thử lại sau.'}
                    action={
                        <Button
                            size="small"
                            type="primary"
                            icon={<ReloadOutlined />}
                            onClick={() => queueQuery.refetch()}
                        >
                            Thử lại
                        </Button>
                    }
                />
            )}

            {/* 2. Prominent Warning Banner for Decisions Missing Red-Stamp PDF Scan */}
            {decisionsMissingScanCount > 0 && (
                <div className="rounded-2xl border border-rose-300/90 bg-gradient-to-r from-rose-50 via-amber-50/70 to-white p-4 sm:p-5 shadow-xs space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700 text-lg">
                                <WarningOutlined />
                            </div>
                            <div className="min-w-0">
                                <div className="text-sm sm:text-base font-bold text-rose-900">
                                    Có <span className="tabular-nums">{decisionsMissingScanCount}</span> Quyết định đã ban hành nhưng chưa tải bản scan PDF đóng dấu đỏ
                                </div>
                                <div className="text-xs text-rose-800/90 mt-0.5">
                                    Vui lòng bổ sung bản scan PDF có chữ ký và dấu đỏ để hoàn tất hồ sơ pháp lý của đợt ĐATN.
                                </div>
                            </div>
                        </div>
                        <Button
                            type="primary"
                            danger
                            icon={<UploadOutlined />}
                            onClick={() => navigate(oversightUrl('decisions'))}
                            className="shrink-0 self-start sm:self-center"
                        >
                            Tới danh sách QĐ
                        </Button>
                    </div>

                    {missingScanDecisions.length > 0 && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                            {missingScanDecisions.slice(0, 6).map((decision, idx) => {
                                const targetRoute = getDecisionUploadRoute(decision, effectiveSemesterId);
                                const isTopicAssignment =
                                    String(decision?.type || decision?.decisionType || decision?.kind || '').toUpperCase() === 'TOPIC_ASSIGNMENT';
                                return (
                                    <div
                                        key={decision.id || `${decision.decisionNumber || 'qd'}-${idx}`}
                                        className="flex items-center justify-between gap-3 rounded-xl border border-rose-200/80 bg-white/95 px-3.5 py-2.5 transition-colors duration-150 hover:border-rose-400"
                                    >
                                        <div className="min-w-0 space-y-0.5">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="text-xs font-bold text-slate-900 font-mono tabular-nums">
                                                    {decision.decisionNumber || decision.code || `QĐ #${decision.id}`}
                                                </span>
                                                <Tag
                                                    color={isTopicAssignment ? 'blue' : 'orange'}
                                                    className="m-0 text-[11px]"
                                                >
                                                    {isTopicAssignment ? 'QĐ giao đề tài' : 'QĐ hành chính'}
                                                </Tag>
                                            </div>
                                            <div className="text-xs text-slate-600 truncate">
                                                {decision.title || decision.subject || 'Chưa cập nhật bản scan đóng dấu đỏ'}
                                            </div>
                                            {decision.issuedAt && (
                                                <div className="text-[11px] text-slate-500 tabular-nums">
                                                    Ban hành: {dayjs(decision.issuedAt).format('DD/MM/YYYY')}
                                                </div>
                                            )}
                                        </div>
                                        <Button
                                            size="small"
                                            icon={<UploadOutlined />}
                                            onClick={() => navigate(targetRoute)}
                                            className="shrink-0 cursor-pointer"
                                        >
                                            Tải scan
                                        </Button>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* 3. Work Queue — 6 Actionable Operations Cards */}
            <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700 m-0">
                        Hàng chờ nghiệp vụ cần xử lý
                    </h2>
                    <span className="text-xs text-slate-500">
                        Bấm vào từng thẻ để mở thẳng màn hình xử lý tương ứng
                    </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {workQueueCards.map((card) => {
                        const style = toneStyles[card.tone] || toneStyles.slate;
                        return (
                            <div
                                key={card.key}
                                role="button"
                                tabIndex={0}
                                onClick={() => navigate(card.route)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        navigate(card.route);
                                    }
                                }}
                                className={`group relative overflow-hidden rounded-2xl border bg-white p-4 sm:p-5 shadow-xs transition-all duration-200 cursor-pointer hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-sky-500/40 ${style.border}`}
                            >
                                <div className={`absolute inset-x-0 top-0 h-1 ${style.accent}`} />

                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0 space-y-1">
                                        <div className="text-sm font-bold text-slate-900 leading-snug">
                                            {card.title}
                                        </div>
                                        <div className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                                            {card.description}
                                        </div>
                                    </div>
                                    <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg ${style.iconWrap}`}>
                                        {card.icon}
                                    </div>
                                </div>

                                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <span className={`text-2xl font-bold font-mono tabular-nums leading-none ${style.count}`}>
                                            {card.count}
                                        </span>
                                        <span className="text-xs text-slate-500">hồ sơ</span>
                                        {card.extraTag}
                                    </div>
                                    <Button
                                        size="small"
                                        type={card.count > 0 ? 'primary' : 'default'}
                                        icon={<ArrowRightOutlined />}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            navigate(card.route);
                                        }}
                                        className={card.count > 0 && card.tone === 'rose' ? 'bg-rose-600 hover:bg-rose-700 border-rose-600' : ''}
                                    >
                                        {card.actionLabel}
                                    </Button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* 4. Recent Handoffs from Department Program Directors (GĐCT) */}
            <Card
                className="rounded-2xl border-slate-200/80 shadow-sm"
                title={
                    <div className="flex items-center gap-2.5">
                        <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-purple-100 text-purple-700">
                            <SendOutlined />
                        </span>
                        <span className="font-bold text-slate-900">Bàn giao mới từ GĐCT các ngành</span>
                        <Badge
                            count={recentHandoffs.length}
                            showZero
                            color={recentHandoffs.length > 0 ? '#7c3aed' : '#94a3b8'}
                        />
                    </div>
                }
            >
                {recentHandoffs.length === 0 ? (
                    <div className="py-8">
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description={
                                <div className="space-y-1">
                                    <div className="text-sm font-medium text-slate-700">
                                        Chưa có lượt bàn giao nào từ Giám đốc chương trình trong kỳ này
                                    </div>
                                    <Text type="secondary" className="text-xs">
                                        Khi GĐCT các ngành bấm &ldquo;Chốt &amp; gửi Thư ký&rdquo;, thông tin bàn giao sẽ hiển thị ngay tại đây.
                                    </Text>
                                </div>
                            }
                        />
                    </div>
                ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                        {recentHandoffs.map((handoff, idx) => {
                            const milestoneMeta = MILESTONE_META[handoff.milestone] || {
                                label: handoff.milestone || 'Bàn giao hồ sơ',
                                color: 'blue',
                                actionLabel: 'Mở màn hình lập QĐ',
                            };
                            const targetRoute = getHandoffTargetRoute(
                                handoff.milestone,
                                handoff.semesterId || effectiveSemesterId
                            );
                            return (
                                <div
                                    key={handoff.id || `${handoff.department}-${handoff.createdAt}-${idx}`}
                                    className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-4 transition-all duration-150 hover:border-sky-300 hover:bg-white flex flex-col justify-between gap-3"
                                >
                                    <div className="space-y-2">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                                                <span className="text-sm font-bold text-slate-900">
                                                    {handoff.department || 'Ngành chưa xác định'}
                                                </span>
                                                <Tag color={milestoneMeta.color} className="m-0 font-semibold text-xs">
                                                    {milestoneMeta.label}
                                                </Tag>
                                            </div>
                                            <span className="text-xs font-mono tabular-nums text-slate-500">
                                                {handoff.createdAt
                                                    ? dayjs(handoff.createdAt).format('DD/MM/YYYY HH:mm')
                                                    : '—'}
                                            </span>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                                            <span className="inline-flex items-center gap-1.5">
                                                <UserOutlined className="text-slate-400" />
                                                GĐCT: <strong className="text-slate-800">{handoff.directorName || '—'}</strong>
                                            </span>
                                            <span className="inline-flex items-center gap-1.5 tabular-nums">
                                                <InboxOutlined className="text-slate-400" />
                                                Số lượng: <strong className="text-sky-700">{handoff.readyCount ?? 0}</strong> hồ sơ
                                            </span>
                                        </div>

                                        {handoff.note && (
                                            <div className="rounded-lg border border-slate-200/70 bg-white px-3 py-2 text-xs text-slate-700 leading-relaxed">
                                                {handoff.note}
                                            </div>
                                        )}
                                    </div>

                                    <div className="flex justify-end pt-1">
                                        <Button
                                            size="small"
                                            type="primary"
                                            ghost
                                            icon={<ArrowRightOutlined />}
                                            onClick={() => navigate(targetRoute)}
                                        >
                                            {milestoneMeta.actionLabel}
                                        </Button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </Card>

            <MilestoneBulkRemindModal
                open={remindModalOpen}
                onClose={() => setRemindModalOpen(false)}
                semesterId={effectiveSemesterId}
            />
        </section>
    );
}
