import { useMemo, useEffect } from 'react';
import {
    Drawer,
    Form,
    Input,
    Select,
    Button,
    Tag,
    Popconfirm,
    Alert,
    Space,
    DatePicker,
    Tabs,
    Badge,
    Typography,
    message,
} from 'antd';
import {
    TeamOutlined,
    PlusOutlined,
    StopOutlined,
    ClockCircleOutlined,
    HistoryOutlined,
    CheckCircleOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useDelegationsWithMeta, useDelegationMutation } from '../../queries/delegationQueries';
import { usePublicLecturers } from '../../queries/periodQueries';
import ResponsiveTable from '../common/ResponsiveTable';
import useMobileViewport from '../../hooks/useMobileViewport';

const { RangePicker } = DatePicker;
const { Text } = Typography;

const DEFAULT_DELEGATABLE_CAPABILITIES = [
    { value: 'OUTLINE_REVIEW', label: 'Thẩm định đề cương (BM01)' },
    { value: 'OUTLINE_APPROVE', label: 'Phê duyệt đề cương (BM01)' },
    { value: 'BM02_REVIEW', label: 'Thẩm định đơn đăng ký đề tài (BM02)' },
    { value: 'BM02_DEPARTMENT_SIGN', label: 'Ký duyệt đơn đăng ký cấp ngành (BM02)' },
    { value: 'BM02A_FINAL_APPROVE', label: 'Phê duyệt cuối điều chỉnh tên đề tài (BM02-A)' },
    { value: 'BM03_STOP_REVIEW', label: 'Thẩm định đề nghị dừng đề tài (BM03)' },
    { value: 'BM04_REJECTION_REVIEW', label: 'Thẩm định không đề nghị bảo vệ (BM04)' },
    { value: 'SIGNATURE_APPEAL_REVIEW', label: 'Thẩm định khiếu nại chữ ký' },
    { value: 'DEFENSE_SCORE_SUBMIT', label: 'Nhập điểm bảo vệ hội đồng' },
    { value: 'DEFENSE_RESULT_APPROVE', label: 'Phê duyệt kết quả bảo vệ' },
    { value: 'RESULT_PUBLICATION_PUBLISH', label: 'Công bố kết quả bảo vệ' },
    { value: 'CLEARANCE_CERTIFICATE_SIGN', label: 'Ký giấy xác nhận hoàn thành' },
];

const CAPABILITY_LABEL_MAP = new Map(
    DEFAULT_DELEGATABLE_CAPABILITIES.map((item) => [item.value, item.label])
);

const buildDefaultEffectiveRange = () => [dayjs(), dayjs().add(7, 'day')];

const formatDateTime = (value) => (value ? dayjs(value).format('DD/MM/YYYY HH:mm') : '—');

const isDelegationEffectivelyActive = (record, now) => {
    if (record?.status !== 'ACTIVE') return false;
    if (record?.effectiveTo && dayjs(record.effectiveTo).isBefore(now)) return false;
    return true;
};

export default function AcademicDelegationDrawer({
    open,
    onClose,
    scope,
    semesterId,
    canViewDelegations = false,
    canAssignDelegations = false,
}) {
    const [form] = Form.useForm();
    const { isMobile } = useMobileViewport();
    const delegationMutation = useDelegationMutation(scope);
    const delegationsQuery = useDelegationsWithMeta(scope, {}, open && canViewDelegations);
    const lecturersQuery = usePublicLecturers(scope, {}, open && canAssignDelegations);

    useEffect(() => {
        if (open && canAssignDelegations) {
            const currentRange = form.getFieldValue('effectiveRange');
            if (!Array.isArray(currentRange) || currentRange.length !== 2) {
                form.setFieldsValue({ effectiveRange: buildDefaultEffectiveRange() });
            }
        }
    }, [open, canAssignDelegations, form]);

    const delegationsList = useMemo(
        () => (Array.isArray(delegationsQuery.data?.items) ? delegationsQuery.data.items : []),
        [delegationsQuery.data]
    );

    const capabilityOptions = useMemo(() => {
        const apiCapabilities = delegationsQuery.data?.meta?.grantableCapabilities;
        if (Array.isArray(apiCapabilities) && apiCapabilities.length > 0) {
            return apiCapabilities
                .map((item) => {
                    const code = typeof item === 'string' ? item : item?.code;
                    if (!code) return null;
                    const label =
                        CAPABILITY_LABEL_MAP.get(code) ||
                        (typeof item === 'object' ? item?.label : null) ||
                        code;
                    return { value: code, label };
                })
                .filter(Boolean);
        }
        return DEFAULT_DELEGATABLE_CAPABILITIES;
    }, [delegationsQuery.data]);

    const lecturersList = useMemo(
        () =>
            Array.isArray(lecturersQuery.data)
                ? lecturersQuery.data
                : (lecturersQuery.data?.users || []),
        [lecturersQuery.data]
    );

    const { activeDelegations, historyDelegations } = useMemo(() => {
        const now = dayjs();
        const active = [];
        const history = [];
        for (const item of delegationsList) {
            if (isDelegationEffectivelyActive(item, now)) {
                active.push(item);
            } else {
                history.push(item);
            }
        }
        return { activeDelegations: active, historyDelegations: history };
    }, [delegationsList]);

    const handleCreateDelegation = async (values) => {
        try {
            const [fromMoment, toMoment] = values.effectiveRange || [];
            const payload = {
                delegateeId: values.delegateeId,
                capabilityCode: values.capabilityCode,
                semesterId: semesterId || undefined,
                effectiveFrom: fromMoment.toISOString(),
                effectiveTo: toMoment.toISOString(),
                reason: values.reason.trim(),
            };
            const key =
                globalThis.crypto?.randomUUID?.() ||
                `delegation-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
            await delegationMutation.mutateAsync({
                action: 'createDelegation',
                args: [payload, key],
            });
            message.success('Đã tạo ủy quyền tạm thời thành công');
            form.resetFields();
            form.setFieldsValue({ effectiveRange: buildDefaultEffectiveRange() });
        } catch (error) {
            message.error(error?.message || 'Không thể tạo ủy quyền chuyên môn');
        }
    };

    const handleRevokeDelegation = async (id) => {
        try {
            await delegationMutation.mutateAsync({
                action: 'revokeDelegation',
                args: [id],
            });
            message.success('Đã thu hồi ủy quyền');
        } catch (error) {
            message.error(error?.message || 'Không thể thu hồi ủy quyền');
        }
    };

    const renderCapabilityCell = (code) => {
        const label = CAPABILITY_LABEL_MAP.get(code);
        return (
            <div className="space-y-0.5">
                <Tag color="blue" className="m-0">
                    {code}
                </Tag>
                {label && <div className="text-xs text-slate-600">{label}</div>}
            </div>
        );
    };

    const renderPeriodCell = (_, d) => (
        <div className="text-xs font-mono text-slate-700 space-y-0.5">
            <div>Từ: {formatDateTime(d.effectiveFrom)}</div>
            <div>Đến: {formatDateTime(d.effectiveTo)}</div>
        </div>
    );

    const activeColumns = [
        {
            title: 'Người nhận',
            key: 'delegatee',
            render: (_, d) => (
                <div>
                    <div className="font-medium text-slate-900">
                        {d.delegatee?.fullName || d.delegateeName || `#${d.delegateeId}`}
                    </div>
                    {d.delegatee?.code && (
                        <div className="text-xs text-slate-500 font-mono">{d.delegatee.code}</div>
                    )}
                </div>
            ),
        },
        {
            title: 'Quyền ủy quyền',
            dataIndex: 'capabilityCode',
            key: 'capabilityCode',
            render: renderCapabilityCell,
        },
        {
            title: 'Thời hạn hiệu lực',
            key: 'period',
            render: renderPeriodCell,
        },
        {
            title: 'Lý do',
            dataIndex: 'reason',
            key: 'reason',
            render: (reason) => (
                <Text className="text-xs text-slate-600">{reason || '—'}</Text>
            ),
        },
        ...(canAssignDelegations
            ? [
                  {
                      title: 'Thao tác',
                      key: 'actions',
                      render: (_, d) => (
                          <Popconfirm
                              title="Thu hồi sớm ủy quyền này?"
                              description="Người được ủy quyền sẽ mất quyền này ngay lập tức."
                              okText="Thu hồi sớm"
                              cancelText="Hủy"
                              onConfirm={() => handleRevokeDelegation(d.id)}
                          >
                              <Button
                                  danger
                                  size="small"
                                  icon={<StopOutlined />}
                                  loading={delegationMutation.isPending}
                              >
                                  Thu hồi sớm
                              </Button>
                          </Popconfirm>
                      ),
                  },
              ]
            : []),
    ];

    const historyColumns = [
        {
            title: 'Người nhận',
            key: 'delegatee',
            render: (_, d) => (
                <div>
                    <div className="font-medium text-slate-800">
                        {d.delegatee?.fullName || d.delegateeName || `#${d.delegateeId}`}
                    </div>
                    {d.delegatee?.code && (
                        <div className="text-xs text-slate-500 font-mono">{d.delegatee.code}</div>
                    )}
                </div>
            ),
        },
        {
            title: 'Quyền ủy quyền',
            dataIndex: 'capabilityCode',
            key: 'capabilityCode',
            render: renderCapabilityCell,
        },
        {
            title: 'Thời hạn hiệu lực',
            key: 'period',
            render: renderPeriodCell,
        },
        {
            title: 'Lý do',
            dataIndex: 'reason',
            key: 'reason',
            render: (reason) => (
                <Text className="text-xs text-slate-600">{reason || '—'}</Text>
            ),
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            render: (status) =>
                status === 'REVOKED' ? (
                    <Tag color="red">Đã thu hồi</Tag>
                ) : (
                    <Tag color="default">Hết hạn</Tag>
                ),
        },
    ];

    const renderMobileCard = (d, isActiveTab) => {
        const delegateeName = d.delegatee?.fullName || d.delegateeName || `#${d.delegateeId}`;
        const capLabel = CAPABILITY_LABEL_MAP.get(d.capabilityCode);
        return (
            <div className="space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-sm text-slate-900 break-words">
                        {delegateeName}
                    </div>
                    {isActiveTab ? (
                        <Tag color="green" className="m-0 shrink-0">
                            Đang hiệu lực
                        </Tag>
                    ) : (
                        <Tag color={d.status === 'REVOKED' ? 'red' : 'default'} className="m-0 shrink-0">
                            {d.status === 'REVOKED' ? 'Đã thu hồi' : 'Hết hạn'}
                        </Tag>
                    )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                    <Tag color="blue" className="m-0">
                        {d.capabilityCode}
                    </Tag>
                    {capLabel && <span className="text-slate-600">{capLabel}</span>}
                </div>
                <div className="text-slate-600 font-mono space-y-0.5">
                    <div className="inline-flex items-center gap-1">
                        <ClockCircleOutlined />
                        <span>
                            {formatDateTime(d.effectiveFrom)} đến {formatDateTime(d.effectiveTo)}
                        </span>
                    </div>
                </div>
                {d.reason && <div className="text-slate-500">Lý do: {d.reason}</div>}
                {isActiveTab && canAssignDelegations && (
                    <div className="pt-1">
                        <Popconfirm
                            title="Thu hồi sớm ủy quyền này?"
                            description="Người được ủy quyền sẽ mất quyền này ngay lập tức."
                            okText="Thu hồi sớm"
                            cancelText="Hủy"
                            onConfirm={() => handleRevokeDelegation(d.id)}
                        >
                            <Button
                                danger
                                size="middle"
                                icon={<StopOutlined />}
                                loading={delegationMutation.isPending}
                                className="w-full min-h-[40px]"
                            >
                                Thu hồi sớm
                            </Button>
                        </Popconfirm>
                    </div>
                )}
            </div>
        );
    };

    return (
        <Drawer
            open={open && canViewDelegations}
            onClose={onClose}
            size={isMobile ? '100vw' : 760}
            title={
                <Space>
                    <TeamOutlined />
                    <span>Ủy quyền chuyên môn tạm thời</span>
                </Space>
            }
        >
            <div className="space-y-6">
                {canAssignDelegations && (
                    <Form
                        form={form}
                        layout="vertical"
                        initialValues={{
                            effectiveRange: buildDefaultEffectiveRange(),
                        }}
                        onFinish={handleCreateDelegation}
                    >
                        <Form.Item
                            name="delegateeId"
                            label="Người được ủy quyền"
                            rules={[{ required: true, message: 'Vui lòng chọn giảng viên nhận ủy quyền' }]}
                        >
                            <Select
                                showSearch
                                optionFilterProp="label"
                                placeholder="Chọn giảng viên cùng đơn vị..."
                                options={lecturersList.map((u) => ({
                                    value: u.id,
                                    label: `${u.fullName || u.name} (${u.code || u.email || u.id})`,
                                }))}
                            />
                        </Form.Item>
                        <Form.Item
                            name="capabilityCode"
                            label="Quyền nghiệp vụ ủy quyền"
                            rules={[{ required: true, message: 'Vui lòng chọn quyền nghiệp vụ' }]}
                        >
                            <Select
                                showSearch
                                optionFilterProp="label"
                                placeholder="Chọn quyền nghiệp vụ..."
                                options={capabilityOptions}
                            />
                        </Form.Item>
                        <Form.Item
                            name="effectiveRange"
                            label="Khoảng thời gian hiệu lực"
                            rules={[
                                { required: true, message: 'Vui lòng chọn thời gian bắt đầu và kết thúc' },
                                {
                                    validator: (_, value) => {
                                        if (!Array.isArray(value) || value.length !== 2 || !value[0] || !value[1]) {
                                            return Promise.reject(
                                                new Error('Vui lòng chọn đầy đủ thời gian bắt đầu và kết thúc')
                                            );
                                        }
                                        if (!value[1].isAfter(value[0])) {
                                            return Promise.reject(
                                                new Error('Thời gian kết thúc phải sau thời gian bắt đầu')
                                            );
                                        }
                                        return Promise.resolve();
                                    },
                                },
                            ]}
                        >
                            <RangePicker
                                showTime={{ format: 'HH:mm' }}
                                format="DD/MM/YYYY HH:mm"
                                className="w-full"
                                placeholder={['Bắt đầu hiệu lực', 'Kết thúc hiệu lực']}
                            />
                        </Form.Item>
                        <Form.Item
                            name="reason"
                            label="Lý do ủy quyền"
                            rules={[
                                { required: true, message: 'Vui lòng nhập lý do ủy quyền' },
                                {
                                    validator: (_, value) => {
                                        if (!value || value.trim().length < 5) {
                                            return Promise.reject(
                                                new Error('Lý do ủy quyền phải có tối thiểu 5 ký tự')
                                            );
                                        }
                                        return Promise.resolve();
                                    },
                                },
                            ]}
                        >
                            <Input.TextArea
                                rows={3}
                                maxLength={500}
                                showCount
                                placeholder="Nhập lý do ủy quyền tạm thời (ví dụ: Đi công tác từ ngày... đến ngày...)"
                            />
                        </Form.Item>
                        <Button
                            type="primary"
                            htmlType="submit"
                            icon={<PlusOutlined />}
                            loading={delegationMutation.isPending}
                            className="w-full sm:w-auto min-h-[40px] sm:min-h-0"
                        >
                            Cấp ủy quyền tạm thời
                        </Button>
                    </Form>
                )}

                {delegationsQuery.isError && (
                    <Alert
                        type="error"
                        showIcon
                        title={delegationsQuery.error?.message || 'Không thể tải danh sách ủy quyền'}
                    />
                )}

                <Tabs
                    defaultActiveKey="active"
                    items={[
                        {
                            key: 'active',
                            label: (
                                <Space size={6}>
                                    <CheckCircleOutlined />
                                    <span>Đang hiệu lực</span>
                                    <Badge count={activeDelegations.length} showZero color="#059669" />
                                </Space>
                            ),
                            children: (
                                <ResponsiveTable
                                    rowKey="id"
                                    size="small"
                                    loading={delegationsQuery.isFetching}
                                    dataSource={activeDelegations}
                                    pagination={false}
                                    mobileEmptyText="Hiện chưa có ủy quyền nào đang hiệu lực."
                                    columns={activeColumns}
                                    mobileCardRender={(d) => renderMobileCard(d, true)}
                                />
                            ),
                        },
                        {
                            key: 'history',
                            label: (
                                <Space size={6}>
                                    <HistoryOutlined />
                                    <span>Lịch sử (đã thu hồi / hết hạn)</span>
                                    <Badge count={historyDelegations.length} showZero color="#64748b" />
                                </Space>
                            ),
                            children: (
                                <ResponsiveTable
                                    rowKey="id"
                                    size="small"
                                    loading={delegationsQuery.isFetching}
                                    dataSource={historyDelegations}
                                    pagination={false}
                                    mobileEmptyText="Chưa có lịch sử ủy quyền đã thu hồi hoặc hết hạn."
                                    columns={historyColumns}
                                    mobileCardRender={(d) => renderMobileCard(d, false)}
                                />
                            ),
                        },
                    ]}
                />
            </div>
        </Drawer>
    );
}
