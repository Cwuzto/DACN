import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    Tag,
    Button,
    Space,
    Popconfirm,
    Typography,
    message,
} from 'antd';
import {
    SendOutlined,
    HistoryOutlined,
    EyeOutlined,
    CheckCircleOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useQueryClient } from '@tanstack/react-query';
import DefenseResultPublicationModal from '../admin/DefenseResultPublicationModal';
import PublicationHistoryModal from '../admin/PublicationHistoryModal';
import EligibleDefenseListModal from '../decisions/EligibleDefenseListModal';
import ResponsiveTable from '../common/ResponsiveTable';
import { useCouncilMutation } from '../../queries/councilQueries';
import { invalidateInstituteOperations } from '../../queries/instituteOperationsQueries';
import { queryKeys } from '../../query/queryKeys';

const { Text } = Typography;

const KIND_LABELS = {
    DEFENSE_ELIGIBLE_LIST_PUBLICATION: { text: 'Danh sách đủ điều kiện bảo vệ', color: 'blue' },
    RESULT_PUBLICATION: { text: 'Kết quả bảo vệ chính thức', color: 'cyan' },
};

const STATUS_LABELS = {
    READY_TO_PUBLISH: { text: 'Sẵn sàng công bố', color: 'gold' },
    RUBRIC_NOT_LOCKED: { text: 'Chưa khóa tiêu chí chấm', color: 'default' },
    APPROVED_PENDING_PUBLICATION: { text: 'Chờ công bố', color: 'gold' },
    EVIDENCE_STALE: { text: 'Minh chứng chưa đồng bộ', color: 'red' },
    PUBLISHED: { text: 'Đã công bố', color: 'green' },
};

export default function PublicationQueue({
    scope,
    semesterId,
    semesterName,
    items = [],
    loading = false,
    pagination,
    onPageChange,
    selectedKind,
    selectedResourceId,
    canViewPublications = false,
    canPublishResults = false,
    isCrossDepartmentReadOnly = () => false,
}) {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const councilMutation = useCouncilMutation(scope, semesterId);

    const [publicationModalOpen, setPublicationModalOpen] = useState(false);
    const [historyModalOpen, setHistoryModalOpen] = useState(false);
    const [eligibleListModalOpen, setEligibleListModalOpen] = useState(false);
    const [eligibleListCanPublish, setEligibleListCanPublish] = useState(false);
    const [publishingEligible, setPublishingEligible] = useState(false);

    const refreshPublishCaches = async () => {
        await Promise.all([
            invalidateInstituteOperations(queryClient, scope),
            queryClient.invalidateQueries({ queryKey: queryKeys.councils.lists(scope) }),
            queryClient.invalidateQueries({ queryKey: queryKeys.grading.all(scope) }),
        ]);
    };

    const handlePublishEligibleList = async () => {
        if (!semesterId) return;
        try {
            setPublishingEligible(true);
            await councilMutation.mutateAsync({
                action: 'publishEligibleDefenseList',
                args: [semesterId],
            });
            message.success('Đã công bố danh sách sinh viên đủ điều kiện bảo vệ');
            await refreshPublishCaches();
        } catch (error) {
            message.error(error?.message || 'Không thể công bố danh sách đủ điều kiện');
        } finally {
            setPublishingEligible(false);
        }
    };

    const renderRowActions = (record, isMobileCard = false) => {
        const actions = Array.isArray(record.allowedActions) ? record.allowedActions : [];
        const canPublishEligible = actions.includes('PUBLISH_DEFENSE_ELIGIBLE_LIST');
        const btnSize = isMobileCard ? 'middle' : 'small';
        const touchClass = isMobileCard ? 'min-h-[40px]' : '';

        if (record.kind === 'DEFENSE_ELIGIBLE_LIST_PUBLICATION') {
            return (
                <Space wrap size="small" className={isMobileCard ? 'w-full' : undefined}>
                    <Button
                        size={btnSize}
                        icon={<EyeOutlined />}
                        className={touchClass}
                        onClick={() => {
                            setEligibleListCanPublish(canPublishEligible);
                            setEligibleListModalOpen(true);
                        }}
                    >
                        Xem &amp; In A4
                    </Button>
                    {canPublishEligible && (
                        <Popconfirm
                            title="Công bố danh sách sinh viên đủ điều kiện bảo vệ?"
                            description="Hệ thống sẽ chốt danh sách và gửi thông báo tới toàn bộ sinh viên và giảng viên hướng dẫn."
                            okText="Công bố"
                            cancelText="Hủy"
                            onConfirm={handlePublishEligibleList}
                        >
                            <Button
                                type="primary"
                                size={btnSize}
                                icon={<CheckCircleOutlined />}
                                loading={publishingEligible}
                                className={touchClass}
                            >
                                Công bố DS đủ ĐK
                            </Button>
                        </Popconfirm>
                    )}
                </Space>
            );
        }

        if (actions.length === 0) {
            if (record.kind === 'RESULT_PUBLICATION' && canViewPublications) {
                return (
                    <Button
                        size={btnSize}
                        icon={<EyeOutlined />}
                        className={touchClass}
                        onClick={() => setPublicationModalOpen(true)}
                    >
                        Xem trước công bố
                    </Button>
                );
            }
            return <Text type="secondary">Chỉ xem</Text>;
        }

        return (
            <Space wrap size="small" className={isMobileCard ? 'w-full' : undefined}>
                {record.kind === 'RESULT_PUBLICATION' &&
                    actions.includes('PUBLISH_DEFENSE_RESULTS') && (
                        <Button
                            type="primary"
                            size={btnSize}
                            icon={<SendOutlined />}
                            className={touchClass}
                            onClick={() => setPublicationModalOpen(true)}
                        >
                            Công bố kết quả
                        </Button>
                    )}
            </Space>
        );
    };

    const columns = [
        {
            title: 'Loại công bố',
            dataIndex: 'kind',
            key: 'kind',
            width: 230,
            render: (kind) => {
                const cfg = KIND_LABELS[kind] || { text: kind, color: 'default' };
                return <Tag color={cfg.color}>{cfg.text}</Tag>;
            },
        },
        {
            title: 'Nội dung',
            key: 'title',
            render: (_, record) => (
                <div>
                    <div className="font-semibold text-slate-800">{record.title}</div>
                    {record.subtitle && (
                        <Text type="secondary" className="text-xs">
                            {record.subtitle}
                        </Text>
                    )}
                    {(record.department || isCrossDepartmentReadOnly(record.department)) && (
                        <div className="mt-1 flex flex-wrap gap-1">
                            {record.department && <Tag>{record.department}</Tag>}
                            {isCrossDepartmentReadOnly(record.department) && (
                                <Tag color="orange" icon={<EyeOutlined />}>
                                    Ngoài ngành · Chỉ xem
                                </Tag>
                            )}
                        </div>
                    )}
                </div>
            ),
        },
        {
            title: 'Thời điểm',
            key: 'time',
            width: 170,
            render: (_, record) => {
                const ts = record.publishedAt || record.approvedAt;
                if (!ts) return <Text type="secondary">—</Text>;
                const parsed = dayjs(ts);
                return <Text>{parsed.isValid() ? parsed.format('DD/MM/YYYY HH:mm') : ts}</Text>;
            },
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            width: 190,
            render: (status) => {
                const cfg = STATUS_LABELS[status] || { text: status, color: 'default' };
                return <Tag color={cfg.color}>{cfg.text}</Tag>;
            },
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 280,
            render: (_, record) => renderRowActions(record, false),
        },
    ];

    return (
        <div className="space-y-4">
            {canViewPublications && (
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:justify-end gap-2">
                    <Button
                        icon={<HistoryOutlined />}
                        className="w-full sm:w-auto min-h-[40px] sm:min-h-0"
                        onClick={() => setHistoryModalOpen(true)}
                    >
                        Lịch sử công bố
                    </Button>
                    <Button
                        type={canPublishResults ? 'primary' : 'default'}
                        icon={canPublishResults ? <SendOutlined /> : <EyeOutlined />}
                        className="w-full sm:w-auto min-h-[40px] sm:min-h-0"
                        onClick={() => navigate('/admin/grading?tab=publish')}
                    >
                        {canPublishResults ? 'Mở bảng công bố kết quả' : 'Xem trước công bố'}
                    </Button>
                </div>
            )}

            <ResponsiveTable
                rowKey="id"
                columns={columns}
                dataSource={items}
                loading={loading}
                mobileEmptyText="Không có hồ sơ nào cần xử lý trong hàng đợi."
                locale={{ emptyText: 'Không có hồ sơ nào cần xử lý trong hàng đợi.' }}
                rowClassName={(record) =>
                    selectedKind &&
                    selectedResourceId &&
                    record.kind === selectedKind &&
                    String(record.resourceId) === String(selectedResourceId)
                        ? 'bg-amber-50'
                        : ''
                }
                pagination={
                    pagination
                        ? {
                              current: pagination.page,
                              pageSize: pagination.pageSize,
                              total: pagination.total,
                              onChange: onPageChange,
                              showSizeChanger: false,
                          }
                        : false
                }
                mobileCardRender={(record) => {
                    const kindCfg = KIND_LABELS[record.kind] || { text: record.kind, color: 'default' };
                    const statusCfg = STATUS_LABELS[record.status] || { text: record.status, color: 'default' };
                    const ts = record.publishedAt || record.approvedAt;
                    const parsed = ts ? dayjs(ts) : null;
                    const isHighlighted = Boolean(
                        selectedKind
                        && selectedResourceId
                        && record.kind === selectedKind
                        && String(record.resourceId) === String(selectedResourceId),
                    );
                    return (
                        <div className={`space-y-2.5 ${isHighlighted ? 'rounded-lg bg-amber-50/70 -m-1 p-1' : ''}`}>
                            <div className="flex items-start justify-between gap-2">
                                <Tag color={kindCfg.color} className="m-0 whitespace-normal">{kindCfg.text}</Tag>
                                <Tag color={statusCfg.color} className="m-0 shrink-0">{statusCfg.text}</Tag>
                            </div>

                            <div className="space-y-1 min-w-0">
                                <div className="font-semibold text-sm text-slate-900 leading-snug break-words">
                                    {record.title}
                                </div>
                                {record.subtitle && (
                                    <div className="text-xs text-slate-600 break-words">
                                        {record.subtitle}
                                    </div>
                                )}
                                <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs text-slate-500">
                                    {record.department && <Tag className="m-0">{record.department}</Tag>}
                                    {ts && (
                                        <span className="font-mono">
                                            {parsed?.isValid() ? parsed.format('DD/MM/YYYY HH:mm') : ts}
                                        </span>
                                    )}
                                </div>
                            </div>

                            <div className="pt-2 border-t border-slate-100">
                                {renderRowActions(record, true)}
                            </div>
                        </div>
                    );
                }}
            />

            <DefenseResultPublicationModal
                open={publicationModalOpen}
                onClose={() => setPublicationModalOpen(false)}
                semesterId={semesterId}
                semesterName={semesterName}
                onSuccess={refreshPublishCaches}
            />

            <PublicationHistoryModal
                open={historyModalOpen}
                onClose={() => setHistoryModalOpen(false)}
                semesterId={semesterId}
                semesterName={semesterName}
            />

            <EligibleDefenseListModal
                open={eligibleListModalOpen}
                semesterId={semesterId}
                onClose={() => setEligibleListModalOpen(false)}
                canPublish={eligibleListCanPublish}
                onPublished={refreshPublishCaches}
            />
        </div>
    );
}
