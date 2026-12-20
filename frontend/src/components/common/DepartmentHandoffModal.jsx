import { useState } from 'react';
import { Button, Input, Modal, Radio, Tag, message } from 'antd';
import {
    AuditOutlined,
    CheckCircleOutlined,
    FileDoneOutlined,
    SendOutlined,
    TrophyOutlined,
} from '@ant-design/icons';
import { useDepartmentHandoffMutation } from '../../queries/dashboardQueries';

const MILESTONE_OPTIONS = [
    {
        value: 'TOPIC_ASSIGNMENT',
        label: 'QĐ giao đề tài',
        description: 'Chốt danh sách Đơn đăng ký đề tài ĐATN đã thẩm định xong để Thư ký lập Quyết định giao đề tài.',
        tagColor: 'blue',
        icon: <FileDoneOutlined />,
    },
    {
        value: 'DEFENSE_ELIGIBILITY',
        label: 'QĐ danh sách SV đủ ĐK bảo vệ',
        description: 'Chốt danh sách sinh viên đạt tiến độ và đủ điều kiện ra hội đồng bảo vệ ĐATN.',
        tagColor: 'purple',
        icon: <AuditOutlined />,
    },
    {
        value: 'GRADUATION_RECOGNITION',
        label: 'QĐ công nhận kết quả ĐATN',
        description: 'Chốt kết quả bảo vệ và hồ sơ lưu chiểu đã nghiệm thu để Thư ký lập Quyết định công nhận.',
        tagColor: 'green',
        icon: <TrophyOutlined />,
    },
];

export default function DepartmentHandoffModal({
    open,
    onClose,
    scope,
    semesterId,
    semesterName,
    department,
}) {
    const [milestone, setMilestone] = useState('TOPIC_ASSIGNMENT');
    const [note, setNote] = useState('');
    const handoffMutation = useDepartmentHandoffMutation(scope);

    const handleClose = () => {
        if (handoffMutation.isPending) return;
        setNote('');
        setMilestone('TOPIC_ASSIGNMENT');
        onClose?.();
    };

    const handleSubmit = async () => {
        if (!semesterId) {
            message.warning('Vui lòng chọn học kỳ trước khi gửi bàn giao cho Thư ký.');
            return;
        }
        try {
            const res = await handoffMutation.mutateAsync({
                semesterId,
                milestone,
                note: note.trim() || undefined,
            });
            const notifiedCount =
                res?.data?.notifiedSecretariesCount ??
                res?.data?.notifiedCount ??
                res?.data?.secretaryCount ??
                null;
            const readyCount = res?.data?.readyCount;
            const summaryParts = [];
            if (typeof readyCount === 'number') {
                summaryParts.push(`${readyCount} hồ sơ sẵn sàng`);
            }
            if (typeof notifiedCount === 'number') {
                summaryParts.push(`đã gửi thông báo đến ${notifiedCount} Thư ký`);
            }
            const fallbackMsg =
                summaryParts.length > 0
                    ? `Đã chốt bàn giao (${summaryParts.join(', ')}).`
                    : 'Đã chốt và gửi thông báo bàn giao cho Thư ký thành công.';
            message.success(res?.message || fallbackMsg);
            setNote('');
            setMilestone('TOPIC_ASSIGNMENT');
            onClose?.();
        } catch (error) {
            message.error(error?.message || 'Không thể gửi bàn giao cho Thư ký lúc này.');
        }
    };

    return (
        <Modal
            open={open}
            onCancel={handleClose}
            destroyOnHidden
            width={580}
            title={
                <div className="flex items-center gap-2 text-slate-900">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-purple-100 text-purple-700">
                        <SendOutlined />
                    </span>
                    <div className="min-w-0">
                        <div className="text-base font-bold leading-snug">Chốt hồ sơ &amp; bàn giao cho Thư ký</div>
                        <div className="text-xs font-normal text-slate-500">
                            Thông báo ngay trên Hàng chờ Thư ký để ban hành Quyết định
                        </div>
                    </div>
                </div>
            }
            footer={
                <div className="flex items-center justify-end gap-2 pt-2">
                    <Button onClick={handleClose} disabled={handoffMutation.isPending}>
                        Hủy
                    </Button>
                    <Button
                        type="primary"
                        icon={<SendOutlined />}
                        loading={handoffMutation.isPending}
                        disabled={!semesterId}
                        onClick={handleSubmit}
                        className="bg-purple-700 hover:bg-purple-800"
                    >
                        Xác nhận chốt &amp; gửi Thư ký
                    </Button>
                </div>
            }
        >
            <div className="space-y-4 pt-2">
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                    <span>Ngành bàn giao:</span>
                    <Tag color="purple" className="m-0 font-semibold">
                        {department || 'Chưa xác định'}
                    </Tag>
                    {semesterName && (
                        <>
                            <span className="text-slate-300">|</span>
                            <span>Học kỳ:</span>
                            <Tag color="blue" className="m-0 font-semibold">
                                {semesterName}
                            </Tag>
                        </>
                    )}
                </div>

                <div>
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-600">
                        Chọn mốc quyết định bàn giao
                    </div>
                    <Radio.Group
                        value={milestone}
                        onChange={(e) => setMilestone(e.target.value)}
                        className="w-full"
                    >
                        <div className="flex flex-col gap-2.5">
                            {MILESTONE_OPTIONS.map((opt) => {
                                const isSelected = milestone === opt.value;
                                return (
                                    <label
                                        key={opt.value}
                                        className={`flex items-start gap-3 rounded-xl border p-3.5 transition-all duration-150 cursor-pointer ${
                                            isSelected
                                                ? 'border-purple-500 bg-purple-50/60 ring-1 ring-purple-500/20'
                                                : 'border-slate-200 bg-white hover:border-slate-300'
                                        }`}
                                    >
                                        <Radio value={opt.value} className="mt-0.5 shrink-0" />
                                        <div className="min-w-0 flex-1 space-y-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-sm font-semibold text-slate-900">
                                                    {opt.label}
                                                </span>
                                                {isSelected && (
                                                    <Tag
                                                        color={opt.tagColor}
                                                        icon={<CheckCircleOutlined />}
                                                        className="m-0 text-[11px]"
                                                    >
                                                        Đang chọn
                                                    </Tag>
                                                )}
                                            </div>
                                            <div className="text-xs leading-relaxed text-slate-600">
                                                {opt.description}
                                            </div>
                                        </div>
                                    </label>
                                );
                            })}
                        </div>
                    </Radio.Group>
                </div>

                <div>
                    <label
                        htmlFor="department-handoff-note"
                        className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-600"
                    >
                        Ghi chú cho Thư ký (tùy chọn)
                    </label>
                    <Input.TextArea
                        id="department-handoff-note"
                        rows={3}
                        maxLength={500}
                        showCount
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Ví dụ: Đã hoàn tất rà soát 100% BM02 ngành CNTT, đề nghị Thư ký lập QĐ giao đề tài trong ngày..."
                    />
                </div>
            </div>
        </Modal>
    );
}
