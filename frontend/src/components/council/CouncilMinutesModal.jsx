import { useEffect, useState } from 'react';
import {
    Alert,
    Button,
    DatePicker,
    Form,
    Input,
    Modal,
    Popconfirm,
    Select,
    Space,
    Table,
    Tag,
    message,
} from 'antd';
import {
    CheckCircleOutlined,
    FileTextOutlined,
    PlusOutlined,
    PrinterOutlined,
    SaveOutlined,
    SafetyCertificateOutlined,
} from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import councilMinutesService from '../../services/councilMinutesService';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import AcademicFormPrintModal from '../prints/AcademicFormPrintModal';
import CouncilMeetingMinutesPrintSheet from '../prints/CouncilMeetingMinutesPrintSheet';

const { TextArea } = Input;

export default function CouncilMinutesModal({ open, onClose, councilId, onChanged }) {
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const queryClient = useQueryClient();

    const [form] = Form.useForm();
    const [revisions, setRevisions] = useState([]);
    const [newRevRegId, setNewRevRegId] = useState(null);
    const [newRevText, setNewRevText] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [printOpen, setPrintOpen] = useState(false);

    const minutesQuery = useQuery({
        queryKey: ['council-minutes', scope, councilId],
        queryFn: () => councilMinutesService.get(councilId),
        enabled: Boolean(open && councilId),
    });

    const councilData = minutesQuery.data?.data?.council || null;
    const minutesData = minutesQuery.data?.data?.minutes || null;
    const permissions = minutesQuery.data?.data?.permissions || null;
    const registrations = councilData?.registrations || [];

    const isApproved = Boolean(minutesData?.chairApprovedAt);
    const isSemesterCompleted = Boolean(permissions?.isSemesterCompleted);
    const canEditForm = Boolean(permissions?.canEdit) && !isApproved && !isSemesterCompleted;
    const canApproveNow = Boolean(permissions?.canApprove) && Boolean(minutesData) && !isApproved && !isSemesterCompleted;
    const canConfirmRevision = Boolean(permissions?.canConfirmRevision ?? permissions?.canEdit) && !isSemesterCompleted;

    useEffect(() => {
        if (!open) return;
        if (minutesData) {
            form.setFieldsValue({
                meetingDate: minutesData.meetingDate ? dayjs(minutesData.meetingDate) : (councilData?.defenseDate ? dayjs(councilData.defenseDate) : dayjs()),
                location: minutesData.location || councilData?.room || '',
                summaryText: minutesData.summaryText || '',
                conclusionsText: minutesData.conclusionsText || '',
            });
            setRevisions(Array.isArray(minutesData.postDefenseRevisions) ? minutesData.postDefenseRevisions : []);
        } else if (councilData) {
            form.setFieldsValue({
                meetingDate: councilData.defenseDate ? dayjs(councilData.defenseDate) : dayjs(),
                location: councilData.room || '',
                summaryText: '',
                conclusionsText: '',
            });
            setRevisions([]);
        }
    }, [open, minutesData, councilData, form]);

    const handleAddRevision = () => {
        if (!newRevRegId || !newRevText.trim()) {
            message.warning('Vui lòng chọn sinh viên và nhập nội dung cần chỉnh sửa.');
            return;
        }
        const reg = registrations.find((r) => r.id === Number(newRevRegId));
        setRevisions((prev) => [
            ...prev.filter((r) => Number(r.registrationId) !== Number(newRevRegId)),
            {
                registrationId: Number(newRevRegId),
                studentName: reg?.student?.fullName || `HS #${newRevRegId}`,
                studentCode: reg?.student?.code || '',
                topicTitle: reg?.topic?.title || '',
                requirement: newRevText.trim(),
                confirmed: false,
            },
        ]);
        setNewRevRegId(null);
        setNewRevText('');
    };

    const handleSaveMinutes = async (values) => {
        try {
            setSubmitting(true);
            await councilMinutesService.save(councilId, {
                meetingDate: values.meetingDate?.toISOString(),
                location: values.location?.trim() || undefined,
                summaryText: values.summaryText.trim(),
                conclusionsText: values.conclusionsText?.trim() || undefined,
                postDefenseRevisions: revisions,
            });
            message.success('Đã lưu biên bản họp Hội đồng.');
            await queryClient.invalidateQueries({ queryKey: ['council-minutes', scope, councilId] });
            await onChanged?.();
        } catch (error) {
            message.error(error?.message || 'Không thể lưu biên bản.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleApproveMinutes = async () => {
        try {
            setSubmitting(true);
            await councilMinutesService.approve(councilId);
            message.success('Đã ký duyệt biên bản họp Hội đồng.');
            await queryClient.invalidateQueries({ queryKey: ['council-minutes', scope, councilId] });
            await onChanged?.();
        } catch (error) {
            message.error(error?.message || 'Không thể ký duyệt biên bản.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleConfirmRevision = async (registrationId) => {
        try {
            setSubmitting(true);
            await councilMinutesService.confirmRevision(councilId, registrationId, {
                note: 'Đã kiểm tra và xác nhận hoàn tất chỉnh sửa sau bảo vệ.',
            });
            message.success('Đã xác nhận hoàn tất chỉnh sửa.');
            await queryClient.invalidateQueries({ queryKey: ['council-minutes', scope, councilId] });
            await onChanged?.();
        } catch (error) {
            message.error(error?.message || 'Không thể xác nhận chỉnh sửa.');
        } finally {
            setSubmitting(false);
        }
    };

    const revisionColumns = [
        {
            title: 'Sinh viên',
            key: 'student',
            width: 180,
            render: (_, r) => (
                <div>
                    <div className="font-semibold text-xs text-slate-900">{r.studentName || `HS #${r.registrationId}`}</div>
                    <div className="text-[11px] font-mono text-slate-500">{r.studentCode}</div>
                </div>
            ),
        },
        {
            title: 'Yêu cầu chỉnh sửa sau bảo vệ',
            dataIndex: 'requirement',
            key: 'requirement',
            render: (text) => <span className="text-xs text-slate-700">{text}</span>,
        },
        {
            title: 'Trạng thái',
            key: 'confirmed',
            width: 140,
            render: (_, r) => (
                r.confirmed
                    ? <Tag color="green">Đã hoàn tất</Tag>
                    : <Tag color="gold">Chờ xác nhận</Tag>
            ),
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 160,
            align: 'right',
            render: (_, r) => (
                canConfirmRevision && !r.confirmed && minutesData ? (
                    <Button
                        size="small"
                        type="primary"
                        icon={<CheckCircleOutlined />}
                        loading={submitting}
                        onClick={() => handleConfirmRevision(r.registrationId)}
                    >
                        Xác nhận xong
                    </Button>
                ) : null
            ),
        },
    ];

    return (
        <>
            <Modal
                open={open}
                title={
                    <span className="flex items-center gap-2 font-semibold text-slate-900">
                        <FileTextOutlined className="text-teal-700" />
                        <span>Biên bản họp Hội đồng &amp; Xác nhận chỉnh sửa sau bảo vệ</span>
                    </span>
                }
                onCancel={() => !submitting && onClose?.()}
                width={860}
                footer={
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <Space>
                            <Button
                                icon={<PrinterOutlined />}
                                onClick={() => setPrintOpen(true)}
                                disabled={!councilData}
                            >
                                In Biên bản A4
                            </Button>
                            {canApproveNow && (
                                <Popconfirm
                                    title="Xác nhận ký duyệt biên bản?"
                                    description="Sau khi Chủ tịch ký duyệt, biên bản sẽ bị khóa và không thể chỉnh sửa."
                                    okText="Ký duyệt"
                                    cancelText="Hủy"
                                    onConfirm={handleApproveMinutes}
                                    disabled={submitting}
                                >
                                    <Button
                                        icon={<SafetyCertificateOutlined />}
                                        loading={submitting}
                                    >
                                        Chủ tịch ký duyệt
                                    </Button>
                                </Popconfirm>
                            )}
                        </Space>
                        <Space>
                            <Button onClick={onClose} disabled={submitting}>Đóng</Button>
                            {canEditForm && (
                                <Button
                                    type="primary"
                                    icon={<SaveOutlined />}
                                    loading={submitting}
                                    onClick={() => form.submit()}
                                >
                                    Lưu biên bản
                                </Button>
                            )}
                        </Space>
                    </div>
                }
                destroyOnHidden
            >
                <div className="space-y-4 pt-2">
                    {minutesData?.chairApprovedAt && (
                        <Alert
                            type="success"
                            showIcon
                            title={`Biên bản đã được ký duyệt bởi ${minutesData.chairApprovedBy?.fullName || 'Chủ tịch Hội đồng'}`}
                            description={`Thời gian ký duyệt: ${dayjs(minutesData.chairApprovedAt).format('DD/MM/YYYY HH:mm')}`}
                        />
                    )}
                    {isSemesterCompleted && !isApproved && (
                        <Alert
                            type="warning"
                            showIcon
                            title="Học kỳ đã đóng (COMPLETED)"
                            description="Biên bản họp Hội đồng đang ở chế độ chỉ đọc và không thể chỉnh sửa hoặc ký duyệt."
                        />
                    )}
                    {minutesData?.secretaryConfirmedAt && !isApproved && (
                        <Alert
                            type="info"
                            showIcon
                            title={`Biên bản đã được ghi nhận bởi ${minutesData.secretaryConfirmedBy?.fullName || 'Thư ký Hội đồng'}`}
                            description={`Cập nhật gần nhất: ${dayjs(minutesData.secretaryConfirmedAt).format('DD/MM/YYYY HH:mm')} — Đang chờ Chủ tịch Hội đồng ký duyệt.`}
                        />
                    )}
                    {!minutesQuery.isLoading && permissions && !permissions.canEdit && !isApproved && !isSemesterCompleted && (
                        <Alert
                            type="info"
                            showIcon
                            title="Chế độ chỉ xem"
                            description="Chỉ Thư ký, Chủ tịch Hội đồng hoặc Ban Đào tạo mới có quyền ghi nhận và cập nhật biên bản họp Hội đồng."
                        />
                    )}

                    <Form form={form} layout="vertical" onFinish={handleSaveMinutes} disabled={!canEditForm}>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <Form.Item name="meetingDate" label="Thời gian họp">
                                <DatePicker showTime format="DD/MM/YYYY HH:mm" className="w-full" />
                            </Form.Item>
                            <Form.Item name="location" label="Địa điểm / Phòng họp">
                                <Input placeholder="Ví dụ: Phòng B204" />
                            </Form.Item>
                        </div>
                        <Form.Item
                            name="summaryText"
                            label="Diễn biến & nội dung cuộc họp"
                            rules={[{ required: true, min: 10, message: 'Nội dung phải có ít nhất 10 ký tự' }]}
                        >
                            <TextArea rows={4} placeholder="Ghi nhận quá trình báo cáo, hỏi đáp của từng sinh viên và ý kiến các thành viên..." />
                        </Form.Item>
                        <Form.Item name="conclusionsText" label="Kết luận của Hội đồng">
                            <TextArea rows={2} placeholder="Tổng hợp kết luận chung của Hội đồng..." />
                        </Form.Item>
                    </Form>

                    <div className="border-t border-slate-200 pt-3 space-y-3">
                        <div className="text-xs font-bold text-slate-800 uppercase">
                            Danh sách yêu cầu chỉnh sửa sau bảo vệ ({revisions.length})
                        </div>
                        {canEditForm && (
                            <div className="flex flex-wrap gap-2">
                                <Select
                                    value={newRevRegId}
                                    onChange={setNewRevRegId}
                                    placeholder="Chọn sinh viên..."
                                    className="w-full sm:w-[260px]"
                                    options={registrations.map((r) => ({
                                        value: r.id,
                                        label: `${r.student?.code || ''} - ${r.student?.fullName || 'SV'}`,
                                    }))}
                                />
                                <Input
                                    value={newRevText}
                                    onChange={(e) => setNewRevText(e.target.value)}
                                    placeholder="Nội dung yêu cầu chỉnh sửa..."
                                    className="flex-1 min-w-[200px]"
                                />
                                <Button icon={<PlusOutlined />} onClick={handleAddRevision}>
                                    Thêm yêu cầu
                                </Button>
                            </div>
                        )}
                        <Table
                            dataSource={revisions}
                            rowKey="registrationId"
                            columns={revisionColumns}
                            size="small"
                            pagination={false}
                            locale={{ emptyText: 'Chưa có yêu cầu chỉnh sửa sau bảo vệ.' }}
                        />
                    </div>
                </div>
            </Modal>

            <AcademicFormPrintModal
                open={printOpen}
                onClose={() => setPrintOpen(false)}
                title={`Biên bản họp Hội đồng — ${councilData?.name || ''}`}
                documentCode="BB-HD"
            >
                <CouncilMeetingMinutesPrintSheet council={councilData} minutes={minutesData} />
            </AcademicFormPrintModal>
        </>
    );
}

