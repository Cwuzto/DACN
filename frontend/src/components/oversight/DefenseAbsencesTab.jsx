import { useMemo, useState } from 'react';
import { getSafeAttachmentUrl } from '../../utils/portalSafety';
import {
    Button,
    Form,
    Input,
    Modal,
    Select,
    Space,
    Table,
    Tag,
    message,
} from 'antd';
import {
    CalendarOutlined,
    CheckCircleOutlined,
    CloseCircleOutlined,
    ReloadOutlined,
    ScheduleOutlined,
} from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import defenseAbsenceService from '../../services/defenseAbsenceService';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import QueryPanel from '../common/QueryPanel';

const { TextArea } = Input;

const STATUS_META = {
    PENDING: { color: 'gold', label: 'Chờ xét duyệt' },
    APPROVED_EXCUSED: { color: 'blue', label: 'Đã duyệt vắng có phép' },
    RESCHEDULED: { color: 'green', label: 'Đã xếp HĐ bổ sung' },
    REJECTED: { color: 'red', label: 'Từ chối' },
};

export default function DefenseAbsencesTab({
    semesterId = null,
    canManageAbsence = false,
    councils = [],
}) {
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const queryClient = useQueryClient();

    const [statusFilter, setStatusFilter] = useState('ALL');
    const [searchText, setSearchText] = useState('');
    const [modalState, setModalState] = useState({ open: false, mode: null, record: null });
    const [form] = Form.useForm();
    const [submitting, setSubmitting] = useState(false);

    const absencesQuery = useQuery({
        queryKey: ['defense-absences', scope, semesterId, statusFilter, searchText],
        queryFn: () => defenseAbsenceService.getAll({
            ...(semesterId ? { semesterId } : {}),
            ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
            ...(searchText.trim() ? { search: searchText.trim() } : {}),
        }),
    });

    const items = absencesQuery.data?.data?.items || [];
    const summary = absencesQuery.data?.data?.summary || {
        pending: 0,
        approvedExcused: 0,
        rescheduled: 0,
        rejected: 0,
    };

    const defenseCouncilOptions = useMemo(() => {
        return (councils || [])
            .filter((c) => (c.councilType === 'DEFENSE_COUNCIL' || c.councilType === 'DEFENSE') && (!modalState.record?.semesterId || c.semesterId === modalState.record.semesterId))
            .map((c) => ({
                value: c.id,
                label: `${c.name}${(c.location || c.room) ? ` (${c.location || c.room})` : ''}${c.defenseDate ? ` - ${dayjs(c.defenseDate).format('DD/MM/YYYY')}` : ''}`,
            }));
    }, [councils, modalState.record?.semesterId]);

    const openActionModal = (mode, record) => {
        form.resetFields();
        setModalState({ open: true, mode, record });
    };

    const handleSubmit = async (values) => {
        if (!modalState.record) return;
        try {
            setSubmitting(true);
            if (modalState.mode === 'APPROVE') {
                await defenseAbsenceService.approveExcused(modalState.record.id, {
                    reviewNote: values.reviewNote?.trim() || undefined,
                });
                message.success('Đã duyệt vắng bảo vệ có phép.');
            } else if (modalState.mode === 'REJECT') {
                await defenseAbsenceService.reject(modalState.record.id, {
                    reviewNote: values.reviewNote.trim(),
                });
                message.success('Đã từ chối đơn xin vắng bảo vệ.');
            } else if (modalState.mode === 'ASSIGN') {
                await defenseAbsenceService.assignSupplementary(modalState.record.id, {
                    supplementaryCouncilId: Number(values.supplementaryCouncilId),
                    reviewNote: values.reviewNote?.trim() || undefined,
                });
                message.success('Đã xếp hội đồng bảo vệ bổ sung thành công.');
            }
            setModalState({ open: false, mode: null, record: null });
            await queryClient.invalidateQueries({ queryKey: ['defense-absences'] });
            await queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) });
        } catch (error) {
            message.error(error?.message || 'Không thể xử lý đơn xin vắng bảo vệ.');
        } finally {
            setSubmitting(false);
        }
    };

    const columns = [
        {
            title: 'Sinh viên',
            key: 'student',
            width: 185,
            render: (_, record) => (
                <div>
                    <div className="font-semibold text-slate-900 text-xs">{record.student?.fullName || '—'}</div>
                    <div className="text-[11px] font-mono text-slate-500">{record.student?.code || '—'}</div>
                </div>
            ),
        },
        {
            title: 'Đề tài & Hội đồng gốc',
            key: 'topic',
            width: 245,
            render: (_, record) => (
                <div>
                    <div className="font-medium text-slate-800 text-xs truncate" title={record.registration?.topic?.title}>
                        {record.registration?.topic?.title || '—'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                        HĐ gốc: {record.originalCouncil?.name || 'Chưa phân công'}
                    </div>
                </div>
            ),
        },
        {
            title: 'Lý do & Minh chứng',
            key: 'reason',
            width: 250,
            render: (_, record) => (
                <div className="text-xs space-y-1">
                    <div className="text-slate-700 line-clamp-2">{record.reason}</div>
                    {getSafeAttachmentUrl(record.evidenceUrl) && (
                        <a href={getSafeAttachmentUrl(record.evidenceUrl)} target="_blank" rel="noopener noreferrer" className="text-teal-700 underline">
                            Xem minh chứng
                        </a>
                    )}
                </div>
            ),
        },
        {
            title: 'Hội đồng bổ sung',
            key: 'supplementary',
            width: 190,
            render: (_, record) => (
                record.supplementaryCouncil ? (
                    <div className="text-xs">
                        <div className="font-semibold text-emerald-700">{record.supplementaryCouncil.name}</div>
                        {record.supplementaryCouncil.defenseDate && (
                            <div className="text-[11px] text-slate-500">
                                {dayjs(record.supplementaryCouncil.defenseDate).format('DD/MM/YYYY')}
                            </div>
                        )}
                    </div>
                ) : (
                    <span className="text-xs text-slate-400">Chưa xếp</span>
                )
            ),
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            width: 165,
            render: (status) => {
                const meta = STATUS_META[status] || { color: 'default', label: status };
                return <Tag color={meta.color}>{meta.label}</Tag>;
            },
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 230,
            align: 'right',
            render: (_, record) => {
                if (!canManageAbsence) return <span className="text-xs text-slate-400">Chỉ xem</span>;
                return (
                    <Space size="small" wrap>
                        {record.status === 'PENDING' && (
                            <>
                                <Button
                                    size="small"
                                    type="primary"
                                    icon={<CheckCircleOutlined />}
                                    onClick={() => openActionModal('APPROVE', record)}
                                >
                                    Duyệt vắng có phép
                                </Button>
                                <Button
                                    size="small"
                                    danger
                                    icon={<CloseCircleOutlined />}
                                    onClick={() => openActionModal('REJECT', record)}
                                >
                                    Từ chối
                                </Button>
                            </>
                        )}
                        {record.status === 'APPROVED_EXCUSED' && (
                            <Button
                                size="small"
                                type="primary"
                                icon={<ScheduleOutlined />}
                                onClick={() => openActionModal('ASSIGN', record)}
                            >
                                Xếp hội đồng bổ sung
                            </Button>
                        )}
                    </Space>
                );
            },
        },
    ];

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                    <div className="text-xs font-medium text-amber-800">Chờ xét duyệt</div>
                    <div className="text-2xl font-bold text-amber-900 tabular-nums mt-1">{summary.pending}</div>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5">
                    <div className="text-xs font-medium text-sky-800">Chờ xếp HĐ bổ sung</div>
                    <div className="text-2xl font-bold text-sky-900 tabular-nums mt-1">{summary.approvedExcused}</div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                    <div className="text-xs font-medium text-emerald-800">Đã xếp HĐ bổ sung</div>
                    <div className="text-2xl font-bold text-emerald-900 tabular-nums mt-1">{summary.rescheduled}</div>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5">
                    <div className="text-xs font-medium text-rose-800">Từ chối</div>
                    <div className="text-2xl font-bold text-rose-900 tabular-nums mt-1">{summary.rejected}</div>
                </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm p-4 lg:p-6 space-y-4">
                <div className="flex flex-wrap items-center gap-2.5">
                    <Select
                        value={statusFilter}
                        onChange={setStatusFilter}
                        className="w-[210px]"
                        options={[
                            { label: 'Tất cả trạng thái', value: 'ALL' },
                            { label: 'Chờ xét duyệt', value: 'PENDING' },
                            { label: 'Đã duyệt vắng có phép', value: 'APPROVED_EXCUSED' },
                            { label: 'Đã xếp HĐ bổ sung', value: 'RESCHEDULED' },
                            { label: 'Từ chối', value: 'REJECTED' },
                        ]}
                    />
                    <Input.Search
                        allowClear
                        placeholder="Tìm SV, MSSV, đề tài..."
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        className="w-[230px]"
                    />
                    <Button icon={<ReloadOutlined />} onClick={() => absencesQuery.refetch()}>
                        Làm mới
                    </Button>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                    <QueryPanel query={absencesQuery} variant="table">
                        <Table
                            dataSource={items}
                            rowKey="id"
                            columns={columns}
                            scroll={{ x: 1150 }}
                            size="middle"
                            pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (t) => `Tổng cộng ${t} đơn` }}
                        />
                    </QueryPanel>
                </div>
            </div>

            <Modal
                open={modalState.open}
                title={
                    <span className="flex items-center gap-2 font-semibold text-slate-900">
                        <CalendarOutlined className="text-teal-700" />
                        <span>
                            {modalState.mode === 'APPROVE'
                                ? 'Duyệt vắng bảo vệ có phép'
                                : modalState.mode === 'REJECT'
                                    ? 'Từ chối đơn xin vắng bảo vệ'
                                    : 'Phân công hội đồng bảo vệ bổ sung'}
                        </span>
                    </span>
                }
                onCancel={() => !submitting && setModalState({ open: false, mode: null, record: null })}
                onOk={() => form.submit()}
                confirmLoading={submitting}
                okText="Xác nhận"
                cancelText="Hủy"
                destroyOnHidden
            >
                <Form form={form} layout="vertical" onFinish={handleSubmit} className="pt-2">
                    {modalState.mode === 'ASSIGN' && (
                        <Form.Item
                            name="supplementaryCouncilId"
                            label="Chọn hội đồng bảo vệ bổ sung"
                            rules={[{ required: true, message: 'Vui lòng chọn hội đồng bổ sung' }]}
                        >
                            <Select
                                showSearch
                                optionFilterProp="label"
                                placeholder="Chọn hội đồng bảo vệ..."
                                options={defenseCouncilOptions}
                            />
                        </Form.Item>
                    )}
                    <Form.Item
                        name="reviewNote"
                        label={modalState.mode === 'REJECT' ? 'Lý do từ chối' : 'Ghi chú xử lý'}
                        rules={modalState.mode === 'REJECT' ? [{ required: true, min: 5, message: 'Tối thiểu 5 ký tự' }] : []}
                    >
                        <TextArea rows={3} placeholder="Nhập ghi chú xử lý..." maxLength={500} showCount />
                    </Form.Item>
                </Form>
            </Modal>
        </div>
    );
}

