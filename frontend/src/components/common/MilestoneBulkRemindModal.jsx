import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Empty, Input, Modal, Spin, Tag, Typography, message } from 'antd';
import {
    BellOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    ReloadOutlined,
    TeamOutlined,
    UserOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import dashboardService from '../../services/dashboardService';

const { Text } = Typography;

const getRoleTagMeta = (milestone) => {
    if (milestone?.milestoneType === 'COUNCIL_SCORE_UNLOCKED') {
        return { label: 'Hội đồng', color: 'gold' };
    }
    if (milestone?.milestoneType === 'MENTOR_PENDING_BM02_BM04') {
        return { label: 'GVHD', color: 'purple' };
    }
    if (milestone?.recipientRole === 'STUDENT') {
        return { label: 'Sinh viên', color: 'blue' };
    }
    return { label: 'Giảng viên', color: 'purple' };
};

export default function MilestoneBulkRemindModal({ open, onClose, semesterId }) {
    const [sending, setSending] = useState(false);
    const [errorMessage, setErrorMessage] = useState(null);
    const [cooldownMessage, setCooldownMessage] = useState(null);
    const [selectedType, setSelectedType] = useState(null);
    const [customMessage, setCustomMessage] = useState('');

    const previewQuery = useQuery({
        queryKey: ['dashboard', 'milestone-reminders-preview', semesterId ?? 'current'],
        queryFn: async () => {
            const res = await dashboardService.getMilestoneRemindersPreview(semesterId);
            return res?.data || null;
        },
        enabled: Boolean(open),
        refetchOnWindowFocus: false,
    });

    const previewData = previewQuery.data || null;
    const loading = previewQuery.isPending || previewQuery.isFetching;
    const displayErrorMessage =
        errorMessage ||
        (previewQuery.error
            ? previewQuery.error?.message || 'Không thể tải danh sách mốc nhắc nộp.'
            : null);

    const milestones = useMemo(
        () => (Array.isArray(previewData?.milestones) ? previewData.milestones : []),
        [previewData]
    );

    useEffect(() => {
        if (!open) {
            setSelectedType(null);
            setCustomMessage('');
            setErrorMessage(null);
            setCooldownMessage(null);
        } else {
            setCooldownMessage(null);
            setErrorMessage(null);
        }
    }, [open]);

    useEffect(() => {
        if (!open || milestones.length === 0) return;
        setSelectedType((prev) => {
            if (prev && milestones.some((m) => m.milestoneType === prev)) {
                return prev;
            }
            const firstNonEmpty = milestones.find((m) => Number(m.recipientCount || 0) > 0);
            return firstNonEmpty?.milestoneType || milestones[0]?.milestoneType || null;
        });
    }, [open, milestones]);

    const selectedMilestone = useMemo(
        () => milestones.find((m) => m.milestoneType === selectedType) || null,
        [milestones, selectedType]
    );

    const canSend =
        Boolean(selectedMilestone) &&
        Number(selectedMilestone?.recipientCount || 0) > 0 &&
        !loading &&
        !sending;

    const handleSend = async () => {
        if (!canSend) return;
        setSending(true);
        setCooldownMessage(null);
        setErrorMessage(null);
        try {
            const res = await dashboardService.sendMilestoneBulkReminder({
                semesterId: previewData?.semesterId || semesterId,
                milestoneType: selectedMilestone.milestoneType,
                customMessage,
            });
            message.success(
                res?.message ||
                    `Đã gửi thông báo nhắc mốc "${selectedMilestone.label}" thành công.`
            );
            setCustomMessage('');
            await previewQuery.refetch();
        } catch (error) {
            const isCooldown =
                error?.status === 429 || error?.code === 'MILESTONE_REMINDER_COOLDOWN';
            const errText =
                error?.message ||
                (isCooldown
                    ? 'Mốc này vừa được gửi nhắc gần đây. Vui lòng chờ hết thời gian giãn cách 10 phút.'
                    : 'Không thể gửi thông báo nhắc nộp hàng loạt.');
            if (isCooldown) {
                setCooldownMessage(errText);
                message.warning(errText);
            } else {
                setErrorMessage(errText);
                message.error(errText);
            }
        } finally {
            setSending(false);
        }
    };

    const semesterLabel = previewData?.semester?.name || previewData?.semester?.code || null;

    return (
        <Modal
            open={open}
            onCancel={onClose}
            width={780}
            destroyOnHidden
            title={
                <div className="flex flex-wrap items-center gap-2 pr-6">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-sky-100 text-sky-700">
                        <BellOutlined />
                    </span>
                    <span className="font-bold text-slate-900">Nhắc nộp hàng loạt theo mốc</span>
                    {semesterLabel && (
                        <Tag color="blue" className="m-0 font-medium">
                            {semesterLabel}
                        </Tag>
                    )}
                </div>
            }
            footer={
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                        icon={<ReloadOutlined />}
                        onClick={() => {
                            setErrorMessage(null);
                            previewQuery.refetch();
                        }}
                        loading={loading}
                        disabled={sending}
                    >
                        Tải lại xem trước
                    </Button>
                    <div className="flex items-center gap-2">
                        <Button onClick={onClose} disabled={sending}>
                            Đóng
                        </Button>
                        <Button
                            type="primary"
                            icon={<BellOutlined />}
                            loading={sending}
                            disabled={!canSend}
                            onClick={handleSend}
                        >
                            Gửi nhắc hàng loạt
                        </Button>
                    </div>
                </div>
            }
        >
            <div className="space-y-4 pt-2">
                {displayErrorMessage && (
                    <Alert
                        type="error"
                        showIcon
                        message="Đã xảy ra lỗi"
                        description={displayErrorMessage}
                    />
                )}

                {cooldownMessage && (
                    <Alert
                        type="warning"
                        showIcon
                        message="Đang trong thời gian giãn cách gửi nhắc (10 phút)"
                        description={cooldownMessage}
                    />
                )}

                {loading && !previewData ? (
                    <div className="flex flex-col items-center justify-center py-12 gap-3">
                        <Spin />
                        <Text type="secondary" className="text-xs">
                            Đang tổng hợp danh sách đối tượng cần nhắc...
                        </Text>
                    </div>
                ) : milestones.length === 0 ? (
                    <Empty description="Không có dữ liệu mốc nhắc cho học kỳ hiện tại." />
                ) : (
                    <>
                        <div className="text-xs text-slate-600">
                            Chọn một mốc nghiệp vụ bên dưới để xem trước danh sách đối tượng và gửi thông báo nhắc nộp.
                        </div>

                        <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                            {milestones.map((item) => {
                                const isSelected = item.milestoneType === selectedType;
                                const count = Number(item.recipientCount || 0);
                                const roleMeta = getRoleTagMeta(item);
                                const samples = Array.isArray(item.sampleRecipients)
                                    ? item.sampleRecipients.slice(0, 5)
                                    : [];
                                const remainingCount = Math.max(0, count - samples.length);

                                return (
                                    <div
                                        key={item.milestoneType}
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => {
                                            setSelectedType(item.milestoneType);
                                            setCooldownMessage(null);
                                        }}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                setSelectedType(item.milestoneType);
                                                setCooldownMessage(null);
                                            }
                                        }}
                                        className={`rounded-xl border p-3.5 transition-all cursor-pointer ${
                                            isSelected
                                                ? 'border-sky-500 bg-sky-50/50 ring-2 ring-sky-500/20'
                                                : 'border-slate-200 bg-white hover:border-sky-300'
                                        }`}
                                    >
                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                            <div className="min-w-0 flex-1 space-y-1">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="text-sm font-bold text-slate-900">
                                                        {item.label}
                                                    </span>
                                                    <Tag color={roleMeta.color} className="m-0 text-[11px] font-medium">
                                                        {roleMeta.label}
                                                    </Tag>
                                                    {isSelected && (
                                                        <Tag
                                                            color="processing"
                                                            icon={<CheckCircleOutlined />}
                                                            className="m-0 text-[11px]"
                                                        >
                                                            Đang chọn
                                                        </Tag>
                                                    )}
                                                </div>
                                                <div className="text-xs text-slate-600 leading-relaxed">
                                                    {item.description}
                                                </div>
                                            </div>

                                            <div className="flex flex-col items-end gap-1 shrink-0">
                                                <Badge
                                                    count={count}
                                                    showZero
                                                    overflowCount={999}
                                                    color={count > 0 ? '#0284c7' : '#94a3b8'}
                                                />
                                                <span className="text-[11px] text-slate-500 inline-flex items-center gap-1 tabular-nums">
                                                    <ClockCircleOutlined />
                                                    {item.lastRemindedAt
                                                        ? `Nhắc gần nhất: ${dayjs(item.lastRemindedAt).format('HH:mm DD/MM/YYYY')}`
                                                        : 'Chưa gửi nhắc'}
                                                </span>
                                            </div>
                                        </div>

                                        {samples.length > 0 && (
                                            <div className="mt-2.5 pt-2.5 border-t border-slate-200/70 space-y-1">
                                                <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                                                    <TeamOutlined />
                                                    Xem trước đối tượng nhận ({samples.length}/{count}):
                                                </div>
                                                <div className="space-y-1">
                                                    {samples.map((recipient) => (
                                                        <div
                                                            key={recipient.id}
                                                            className="flex flex-wrap items-center justify-between gap-2 text-xs bg-white/80 rounded-lg px-2.5 py-1 border border-slate-100"
                                                        >
                                                            <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                                                                <UserOutlined className="text-slate-400" />
                                                                {recipient.fullName}
                                                                {recipient.code && (
                                                                    <span className="font-mono text-[11px] text-slate-500">
                                                                        ({recipient.code})
                                                                    </span>
                                                                )}
                                                            </span>
                                                            {recipient.detail && (
                                                                <span className="text-[11px] text-slate-500 truncate max-w-[340px]">
                                                                    {recipient.detail}
                                                                </span>
                                                            )}
                                                        </div>
                                                    ))}
                                                    {remainingCount > 0 && (
                                                        <div className="text-[11px] text-slate-500 pl-1">
                                                            và {remainingCount} đối tượng khác...
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>

                        <div className="space-y-1.5 pt-1">
                            <label
                                htmlFor="milestone-bulk-remind-message"
                                className="block text-xs font-semibold text-slate-700"
                            >
                                Lời nhắn bổ sung (tùy chọn)
                            </label>
                            <Input.TextArea
                                id="milestone-bulk-remind-message"
                                value={customMessage}
                                onChange={(e) => setCustomMessage(e.target.value)}
                                maxLength={500}
                                showCount
                                rows={3}
                                disabled={sending}
                                placeholder="Để trống nếu muốn sử dụng nội dung thông báo nhắc nộp mặc định của hệ thống theo mốc đã chọn..."
                            />
                        </div>
                    </>
                )}
            </div>
        </Modal>
    );
}
