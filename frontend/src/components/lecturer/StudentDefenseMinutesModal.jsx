import { useEffect, useState } from 'react';
import {
    Alert,
    Button,
    Input,
    Modal,
    Popconfirm,
    Select,
    Space,
    Spin,
    Tag,
    message,
} from 'antd';
import {
    CheckCircleOutlined,
    DeleteOutlined,
    FileTextOutlined,
    PlusOutlined,
    RollbackOutlined,
    SafetyCertificateOutlined,
    SaveOutlined,
} from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import evaluationService from '../../services/evaluationService';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';

const { TextArea } = Input;

const ASKER_OPTIONS = [
    { value: 'Chủ tịch Hội đồng', label: 'Chủ tịch Hội đồng' },
    { value: 'Phản biện viên', label: 'Phản biện viên' },
    { value: 'Thư ký Hội đồng', label: 'Thư ký Hội đồng' },
    { value: 'Thành viên Hội đồng', label: 'Thành viên Hội đồng' },
];

const EMPTY_QA_ITEM = {
    asker: 'Phản biện viên',
    question: '',
    answerSummary: '',
};

export default function StudentDefenseMinutesModal({ open, onClose, registrationId, onChanged }) {
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const queryClient = useQueryClient();

    const [qaItems, setQaItems] = useState([{ ...EMPTY_QA_ITEM }]);
    const [councilComments, setCouncilComments] = useState('');
    const [revisionRequirements, setRevisionRequirements] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [returnModalOpen, setReturnModalOpen] = useState(false);
    const [returnReason, setReturnReason] = useState('');
    const [returning, setReturning] = useState(false);

    const minutesQuery = useQuery({
        queryKey: ['student-defense-minutes', scope, registrationId],
        queryFn: () => evaluationService.getDefenseMinutes(registrationId),
        enabled: Boolean(open && registrationId),
    });

    const payload = minutesQuery.data?.data || null;
    const registration = payload?.registration || null;
    const minutesData = payload?.minutes || null;
    const permissions = payload?.permissions || null;

    const isApproved = Boolean(minutesData?.chairApprovedAt);
    const canEdit = Boolean(permissions?.canEdit);
    const canApprove = Boolean(permissions?.canApprove);

    useEffect(() => {
        if (!open) return;
        if (minutesData) {
            setQaItems(
                Array.isArray(minutesData.qaItems) && minutesData.qaItems.length > 0
                    ? minutesData.qaItems.map((item) => ({
                        asker: item.asker || 'Phản biện viên',
                        question: item.question || '',
                        answerSummary: item.answerSummary || '',
                    }))
                    : [{ ...EMPTY_QA_ITEM }],
            );
            setCouncilComments(minutesData.councilComments || '');
            setRevisionRequirements(minutesData.revisionRequirements || '');
        } else {
            setQaItems([{ ...EMPTY_QA_ITEM }]);
            setCouncilComments('');
            setRevisionRequirements('');
        }
    }, [open, minutesData]);

    const handleAddQaItem = () => {
        setQaItems((prev) => [...prev, { ...EMPTY_QA_ITEM }]);
    };

    const handleRemoveQaItem = (index) => {
        setQaItems((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== index) : [{ ...EMPTY_QA_ITEM }]));
    };

    const handleChangeQaItem = (index, field, value) => {
        setQaItems((prev) => prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item)));
    };

    const handleSaveMinutes = async () => {
        const cleanedQa = qaItems
            .map((item) => ({
                asker: String(item.asker || '').trim(),
                question: String(item.question || '').trim(),
                answerSummary: String(item.answerSummary || '').trim(),
            }))
            .filter((item) => item.question.length > 0 || item.answerSummary.length > 0);

        if (!councilComments.trim() && cleanedQa.length === 0) {
            message.warning('Vui lòng nhập ít nhất một câu hỏi phản biện hoặc nhận xét chung của Hội đồng.');
            return;
        }

        try {
            setSubmitting(true);
            await evaluationService.saveDefenseMinutes(registrationId, {
                qaItems: cleanedQa,
                councilComments: councilComments.trim(),
                revisionRequirements: revisionRequirements.trim(),
            });
            message.success('Đã lưu biên bản bảo vệ của sinh viên.');
            await queryClient.invalidateQueries({ queryKey: ['student-defense-minutes', scope, registrationId] });
            await onChanged?.();
            onClose?.();
        } catch (error) {
            message.error(error?.message || 'Không thể lưu biên bản bảo vệ.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleApproveMinutes = async () => {
        try {
            setSubmitting(true);
            await evaluationService.approveDefenseMinutes(registrationId);
            message.success('Chủ tịch Hội đồng đã ký duyệt biên bản bảo vệ.');
            await queryClient.invalidateQueries({ queryKey: ['student-defense-minutes', scope, registrationId] });
            await onChanged?.();
            onClose?.();
        } catch (error) {
            message.error(error?.message || 'Không thể ký duyệt biên bản bảo vệ.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleReturnMinutes = async () => {
        const cleanReason = returnReason.trim();
        if (cleanReason.length < 3) {
            message.warning('Vui lòng nhập lý do trả lại biên bản (tối thiểu 3 ký tự).');
            return;
        }
        try {
            setReturning(true);
            await evaluationService.returnDefenseMinutes(registrationId, { reason: cleanReason });
            message.success('Đã trả lại biên bản cho Thư ký chỉnh sửa.');
            setReturnModalOpen(false);
            setReturnReason('');
            await queryClient.invalidateQueries({ queryKey: ['student-defense-minutes', scope, registrationId] });
            await onChanged?.();
            onClose?.();
        } catch (error) {
            message.error(error?.message || 'Không thể trả lại biên bản bảo vệ.');
        } finally {
            setReturning(false);
        }
    };

    const studentName = registration?.student?.fullName || '—';
    const studentCode = registration?.student?.code || '—';
    const effectiveTitle = registration?.adjustedTitle || registration?.topic?.title || '—';

    return (
        <>
            <Modal
                open={open}
                onCancel={onClose}
                width={860}
                style={{ top: 24 }}
                destroyOnHidden
                title={(
                    <div className="flex items-center gap-2 flex-wrap">
                        <FileTextOutlined className="text-teal-700" />
                        <span>Biên bản bảo vệ Đồ án Tốt nghiệp</span>
                        {isApproved ? (
                            <Tag color="success" icon={<CheckCircleOutlined />}>Chủ tịch đã ký duyệt</Tag>
                        ) : minutesData?.secretaryConfirmedAt ? (
                            <Tag color="processing">Thư ký đã ghi nhận · Chờ Chủ tịch duyệt</Tag>
                        ) : (
                            <Tag color="default">Chưa lập biên bản</Tag>
                        )}
                    </div>
                )}
                footer={(
                    <div className="flex flex-wrap items-center justify-end gap-2">
                        <Space wrap>
                            {permissions?.roleInCouncil === 'SECRETARY' && !isApproved && (
                                <Button
                                    type="primary"
                                    icon={<SaveOutlined />}
                                    loading={submitting}
                                    disabled={!canEdit || submitting}
                                    onClick={handleSaveMinutes}
                                    style={!canEdit ? undefined : { background: '#0F766E', borderColor: '#0F766E' }}
                                >
                                    Lưu biên bản bảo vệ
                                </Button>
                            )}
                            {canApprove && (
                                <>
                                    <Button
                                        danger
                                        icon={<RollbackOutlined />}
                                        disabled={submitting || returning}
                                        onClick={() => {
                                            setReturnReason('');
                                            setReturnModalOpen(true);
                                        }}
                                    >
                                        Trả lại Thư ký
                                    </Button>
                                    <Popconfirm
                                        title="Ký duyệt biên bản bảo vệ"
                                        description="Sau khi Chủ tịch Hội đồng ký duyệt, Thư ký sẽ không thể chỉnh sửa nội dung biên bản này nữa."
                                        onConfirm={handleApproveMinutes}
                                        okText="Xác nhận ký duyệt"
                                        cancelText="Hủy"
                                    >
                                        <Button
                                            type="primary"
                                            icon={<SafetyCertificateOutlined />}
                                            loading={submitting}
                                            disabled={returning}
                                        >
                                            Ký duyệt biên bản
                                        </Button>
                                    </Popconfirm>
                                </>
                            )}
                            <Button onClick={onClose}>Đóng</Button>
                        </Space>
                    </div>
                )}
            >
                {minutesQuery.isLoading ? (
                    <div className="py-12 text-center">
                        <Spin description="Đang tải biên bản bảo vệ..." />
                    </div>
                ) : (
                    <div className="space-y-4 max-h-[76vh] overflow-y-auto pr-1">
                        {isApproved ? (
                            <Alert
                                type="success"
                                showIcon
                                title={`Biên bản đã được Chủ tịch ${minutesData.chairApprovedByName || 'Hội đồng'} ký duyệt`}
                                description={`Thời điểm duyệt: ${dayjs(minutesData.chairApprovedAt).format('DD/MM/YYYY HH:mm')}.`}
                            />
                        ) : minutesData?.secretaryConfirmedAt ? (
                            <Alert
                                type="info"
                                showIcon
                                title={`Biên bản đã được Thư ký ${minutesData.secretaryConfirmedByName || 'Hội đồng'} ghi nhận`}
                                description={`Cập nhật lúc ${dayjs(minutesData.secretaryConfirmedAt).format('DD/MM/YYYY HH:mm')} — Đang chờ Chủ tịch Hội đồng ký duyệt.`}
                            />
                        ) : !minutesData?.secretaryConfirmedAt && minutesData?.returnedAt && minutesData?.returnReason ? (
                            <Alert
                                type="warning"
                                showIcon
                                title={`Chủ tịch ${minutesData.returnedByName || 'Hội đồng'} đã trả lại biên bản để chỉnh sửa`}
                                description={`Lý do: ${minutesData.returnReason} (${dayjs(minutesData.returnedAt).format('DD/MM/YYYY HH:mm')}).`}
                            />
                        ) : (
                            <Alert
                                type="warning"
                                showIcon
                                title="Chưa có biên bản bảo vệ cho sinh viên này"
                                description={
                                    canEdit
                                        ? 'Thư ký Hội đồng ghi nhận câu hỏi phản biện, tóm tắt trả lời của sinh viên, nhận xét chung và yêu cầu chỉnh sửa.'
                                        : 'Chỉ Thư ký Hội đồng mới có quyền soạn và lưu biên bản bảo vệ cho sinh viên.'
                                }
                            />
                        )}

                        {permissions?.isScoreBookLocked && !isApproved && (
                            <Alert
                                type="warning"
                                showIcon
                                title="Sổ điểm Hội đồng đã khóa — không thể chỉnh sửa nội dung biên bản."
                            />
                        )}

                        <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs sm:text-sm space-y-1">
                            <div>
                                <span className="text-slate-500">Sinh viên: </span>
                                <strong className="text-slate-900">{studentName}</strong>
                                <span className="text-slate-400"> · MSSV: </span>
                                <strong className="mono text-slate-800">{studentCode}</strong>
                            </div>
                            <div>
                                <span className="text-slate-500">Đề tài: </span>
                                <span className="font-semibold text-slate-800">{effectiveTitle}</span>
                            </div>
                        </div>

                        {/* 1. Diễn biến hỏi - đáp */}
                        <div className="space-y-2.5">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="font-semibold text-sm text-slate-800">
                                    1. Câu hỏi của Hội đồng &amp; Tóm tắt trả lời của sinh viên
                                </span>
                                {canEdit && (
                                    <Button
                                        size="small"
                                        icon={<PlusOutlined />}
                                        onClick={handleAddQaItem}
                                    >
                                        Thêm câu hỏi
                                    </Button>
                                )}
                            </div>

                            <div className="space-y-2.5">
                                {qaItems.map((item, idx) => (
                                    <div
                                        key={idx}
                                        className="rounded-xl border border-slate-200 bg-white p-3 space-y-2"
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-2 flex-1 min-w-0">
                                                <Tag color="geekblue" className="m-0">Câu {idx + 1}</Tag>
                                                <Select
                                                    size="small"
                                                    value={item.asker || 'Phản biện viên'}
                                                    options={ASKER_OPTIONS}
                                                    disabled={!canEdit}
                                                    onChange={(val) => handleChangeQaItem(idx, 'asker', val)}
                                                    style={{ minWidth: 175 }}
                                                />
                                            </div>
                                            {canEdit && (
                                                <Button
                                                    type="text"
                                                    size="small"
                                                    danger
                                                    icon={<DeleteOutlined />}
                                                    aria-label={`Xóa câu hỏi ${idx + 1}`}
                                                    onClick={() => handleRemoveQaItem(idx)}
                                                />
                                            )}
                                        </div>
                                        <Input
                                            placeholder="Nhập nội dung câu hỏi phản biện của thành viên Hội đồng..."
                                            value={item.question}
                                            disabled={!canEdit}
                                            onChange={(e) => handleChangeQaItem(idx, 'question', e.target.value)}
                                        />
                                        <TextArea
                                            rows={2}
                                            placeholder="Tóm tắt phần trả lời của sinh viên..."
                                            value={item.answerSummary}
                                            disabled={!canEdit}
                                            onChange={(e) => handleChangeQaItem(idx, 'answerSummary', e.target.value)}
                                        />
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* 2. Nhận xét chung của Hội đồng */}
                        <div className="space-y-1.5">
                            <label className="block font-semibold text-sm text-slate-800">
                                2. Nhận xét chung của Hội đồng
                            </label>
                            <TextArea
                                rows={3}
                                placeholder="Đánh giá tổng quan về chất lượng đồ án, thái độ bảo vệ và khả năng làm chủ sản phẩm..."
                                value={councilComments}
                                disabled={!canEdit}
                                onChange={(e) => setCouncilComments(e.target.value)}
                            />
                        </div>

                        {/* 3. Yêu cầu chỉnh sửa sau bảo vệ */}
                        <div className="space-y-1.5">
                            <label className="block font-semibold text-sm text-slate-800">
                                3. Yêu cầu chỉnh sửa sau bảo vệ (nếu có)
                            </label>
                            <TextArea
                                rows={3}
                                placeholder="Liệt kê các nội dung sinh viên cần chỉnh sửa trong quyển báo cáo / phần mềm trước khi nộp lưu chiểu..."
                                value={revisionRequirements}
                                disabled={!canEdit}
                                onChange={(e) => setRevisionRequirements(e.target.value)}
                            />
                            <div className="text-xs text-slate-500">
                                {minutesData?.revisionWindowStart && minutesData?.revisionWindowEnd
                                    ? `Thời hạn chỉnh sửa (7 ngày): từ 00:00 ngày ${dayjs(minutesData.revisionWindowStart).format('DD/MM/YYYY')} đến 23:59 ngày ${dayjs(minutesData.revisionWindowEnd).format('DD/MM/YYYY')} (hệ thống tự động thông báo tới sinh viên).`
                                    : 'Khi lưu yêu cầu chỉnh sửa, hệ thống sẽ tự động thông báo tới sinh viên để hoàn thành trong vòng 7 ngày kể từ 00:00 ngày hôm sau ngày bảo vệ.'}
                            </div>
                        </div>
                    </div>
                )}
            </Modal>

            <Modal
                open={returnModalOpen}
                onCancel={() => !returning && setReturnModalOpen(false)}
                title="Trả lại biên bản bảo vệ cho Thư ký"
                okText="Xác nhận trả lại"
                cancelText="Hủy"
                okButtonProps={{ danger: true, loading: returning, disabled: returnReason.trim().length < 3 }}
                onOk={handleReturnMinutes}
            >
                <div className="space-y-2">
                    <p className="text-xs sm:text-sm text-slate-600 m-0">
                        Biên bản sẽ được mở lại quyền chỉnh sửa cho Thư ký Hội đồng và gửi thông báo kèm lý do bên dưới.
                    </p>
                    <TextArea
                        rows={3}
                        value={returnReason}
                        onChange={(e) => setReturnReason(e.target.value)}
                        placeholder="Nhập lý do cần Thư ký chỉnh sửa lại biên bản (tối thiểu 3 ký tự)..."
                    />
                </div>
            </Modal>
        </>
    );
}

