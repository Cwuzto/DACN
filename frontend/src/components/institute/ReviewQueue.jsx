import { useState, useEffect, useMemo, useRef } from 'react';
import {
    Tag,
    Button,
    Space,
    Modal,
    Input,
    Popconfirm,
    Radio,
    Typography,
    Spin,
    Alert,
    message,
} from 'antd';
import {
    CheckCircleOutlined,
    InfoCircleOutlined,
    FileTextOutlined,
    SafetyCertificateOutlined,
    ClockCircleOutlined,
    EyeOutlined,
    PrinterOutlined,
    CloseOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useQueryClient } from '@tanstack/react-query';
import BM02ReviewDrawer from '../admin/BM02ReviewDrawer';
import CheckpointAppealReviewModal from '../admin/CheckpointAppealReviewModal';
import BM04PrintSheet from '../prints/BM04PrintSheet';
import ResponsiveA4Preview from '../prints/ResponsiveA4Preview';
import ResponsiveTable from '../common/ResponsiveTable';
import useMobileViewport from '../../hooks/useMobileViewport';
import { useManualReviewMutation, manualReviewKeys } from '../../queries/manualReviewQueries';
import { useBm02BatchApproveMutation } from '../../queries/bm02VerificationQueries';
import { invalidateInstituteOperations } from '../../queries/instituteOperationsQueries';
import { queryKeys } from '../../query/queryKeys';
import registrationService from '../../services/registrationService';
import evaluationService from '../../services/evaluationService';

const { Text } = Typography;
const { TextArea } = Input;

const formatQueueTitle = (title) => String(title || '')
    .replace(/\bBM02\b/g, 'Đơn đăng ký đề tài ĐATN')
    .replace(/\bBM03\b/g, 'Phiếu theo dõi tiến độ')
    .replace(/\bBM04\b/g, 'Phiếu nhận xét');

function printBm04ViaIframe(element, documentTitle = 'Phieu-nhan-xet-DATN') {
    if (!element || typeof document === 'undefined') {
        window.print();
        return;
    }

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
        document.body.removeChild(iframe);
        window.print();
        return;
    }

    const headStyles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
        .map((node) => node.outerHTML)
        .join('\n');

    doc.open();
    doc.write(`<!DOCTYPE html>
<html lang="vi">
<head>
    <meta charset="utf-8" />
    <title>${String(documentTitle).replace(/</g, '&lt;').replace(/>/g, '&gt;')}</title>
    ${headStyles}
    <style>
        @page { size: A4 portrait; margin: 0; }
        html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
        }
        .simulated-a4-sheet {
            box-shadow: none !important;
            border: none !important;
            margin: 0 auto !important;
            width: 210mm !important;
            min-height: auto !important;
            padding: 18mm 15mm 18mm 22mm !important;
            box-sizing: border-box !important;
        }
    </style>
</head>
<body>
    ${element.innerHTML}
</body>
</html>`);
    doc.close();

    const cleanup = () => {
        setTimeout(() => {
            if (iframe.parentNode) {
                iframe.parentNode.removeChild(iframe);
            }
        }, 500);
    };

    iframe.onload = () => {
        try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
        } finally {
            cleanup();
        }
    };

    setTimeout(() => {
        if (document.body.contains(iframe)) {
            try {
                iframe.contentWindow?.focus();
                iframe.contentWindow?.print();
            } finally {
                cleanup();
            }
        }
    }, 350);
}

const KIND_LABELS = {
    BM02_REVIEW: { text: 'Thẩm định Đơn đăng ký đề tài ĐATN', color: 'cyan' },
    BM03_STOP_REVIEW: { text: 'Dừng đề tài (Phiếu theo dõi tiến độ)', color: 'orange' },
    BM04_REJECTION_REVIEW: { text: 'Đề nghị không bảo vệ (Phiếu nhận xét)', color: 'red' },
    SIGNATURE_APPEAL_REVIEW: { text: 'Khiếu nại chữ ký', color: 'purple' },
};

const STATUS_LABELS = {
    PENDING_REVIEW: { text: 'Chờ thẩm định', color: 'gold' },
    PENDING_INSTITUTE_REVIEW: { text: 'Chờ Viện thẩm định', color: 'gold' },
    EXCEPTION_REVIEW: { text: 'Chờ ngoại lệ', color: 'volcano' },
    STOP_REVIEW_PENDING: { text: 'Chờ quyết định dừng', color: 'orange' },
    MORE_INFO_REQUIRED: { text: 'Chờ bổ sung thông tin', color: 'blue' },
    PENDING: { text: 'Chờ xử lý', color: 'gold' },
    SUBMITTED: { text: 'Đã nộp khiếu nại', color: 'gold' },
};

export default function ReviewQueue({
    scope,
    items = [],
    loading = false,
    pagination,
    onPageChange,
    selectedKind,
    selectedResourceId,
    isCrossDepartmentReadOnly = () => false,
}) {
    const queryClient = useQueryClient();
    const { isMobile, isCompact } = useMobileViewport();
    const manualReviewMutation = useManualReviewMutation(scope);
    const batchApproveMutation = useBm02BatchApproveMutation(scope);

    // Batch BM02 selection state
    const [selectedRowKeys, setSelectedRowKeys] = useState([]);

    const approvableBm02Items = useMemo(
        () =>
            (Array.isArray(items) ? items : []).filter(
                (item) =>
                    item.kind === 'BM02_REVIEW'
                    && Array.isArray(item.allowedActions)
                    && item.allowedActions.includes('APPROVE_BM02')
                    && Boolean(item.resourceId),
            ),
        [items],
    );

    useEffect(() => {
        const validKeys = new Set(approvableBm02Items.map((item) => item.id));
        setSelectedRowKeys((prev) => {
            const next = prev.filter((k) => validKeys.has(k));
            return next.length === prev.length ? prev : next;
        });
    }, [approvableBm02Items]);

    const handleBatchApprove = async () => {
        const selectedItems = approvableBm02Items.filter((item) => selectedRowKeys.includes(item.id));
        const submissionIds = selectedItems.map((item) => item.resourceId).filter(Boolean);
        if (submissionIds.length === 0) return;

        try {
            const res = await batchApproveMutation.mutateAsync({ submissionIds });
            const succeededCount = res?.data?.succeeded?.length ?? submissionIds.length;
            const failedCount = res?.data?.failed?.length ?? 0;
            if (failedCount === 0) {
                message.success(res?.message || `Đã ký xác nhận và chấp thuận thành công ${succeededCount} đơn đăng ký đề tài.`);
            } else {
                message.warning(res?.message || `Đã xử lý ${succeededCount} hồ sơ thành công, ${failedCount} hồ sơ chưa thành công.`);
            }
            setSelectedRowKeys([]);
            await refreshAllReviewCaches();
        } catch (err) {
            message.error(err?.message || 'Không thể ký & chấp thuận hàng loạt.');
        }
    };

    // BM02 Drawer state
    const [bm02DrawerOpen, setBm02DrawerOpen] = useState(false);
    const [selectedBm02Reg, setSelectedBm02Reg] = useState(null);
    const [loadingBm02Id, setLoadingBm02Id] = useState(null);

    // Appeal Modal state
    const [appealModalOpen, setAppealModalOpen] = useState(false);
    const [selectedAppeal, setSelectedAppeal] = useState(null);

    // BM03/BM04 More Info Modal state
    const [moreInfoModal, setMoreInfoModal] = useState({ open: false, item: null, mode: null });
    const [moreInfoNote, setMoreInfoNote] = useState('');

    // BM03/BM04 Decision Modal state
    const [decisionModal, setDecisionModal] = useState({ open: false, item: null, mode: null });
    const [decisionType, setDecisionType] = useState('');
    const [decisionReason, setDecisionReason] = useState('');

    // BM04 Print Sheet Preview Modal state
    const bm04PrintWrapperRef = useRef(null);
    const [bm04PreviewModal, setBm04PreviewModal] = useState({
        open: false,
        loading: false,
        error: null,
        data: null,
        item: null,
    });

    const handleOpenBm04Preview = async (item) => {
        if (!item?.registrationId) {
            message.warning('Không tìm thấy mã hồ sơ để tải Phiếu nhận xét.');
            return;
        }
        setBm04PreviewModal({
            open: true,
            loading: true,
            error: null,
            data: null,
            item,
        });
        try {
            const res = await evaluationService.getBM04Record(item.registrationId);
            const record = res?.data || res;
            setBm04PreviewModal((prev) => ({
                ...prev,
                loading: false,
                data: record,
            }));
        } catch (error) {
            setBm04PreviewModal((prev) => ({
                ...prev,
                loading: false,
                error: error?.message || 'Không thể tải Phiếu nhận xét của sinh viên.',
            }));
        }
    };

    const handlePrintBm04Preview = () => {
        const studentCode = bm04PreviewModal.data?.registration?.student?.code || bm04PreviewModal.item?.registrationId || 'DATN';
        printBm04ViaIframe(bm04PrintWrapperRef.current, `Phieu-nhan-xet-${studentCode}`);
    };

    const refreshAllReviewCaches = async () => {
        await Promise.all([
            invalidateInstituteOperations(queryClient, scope),
            queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) }),
            queryClient.invalidateQueries({ queryKey: manualReviewKeys.all(scope) }),
        ]);
    };

    const handleBm02DrawerSuccess = async () => {
        const regId = selectedBm02Reg?.id;
        await refreshAllReviewCaches();
        if (regId) {
            try {
                const res = await registrationService.getRegistrationById(regId);
                const freshReg = res?.data || res;
                if (freshReg) {
                    setSelectedBm02Reg(freshReg);
                }
            } catch {
                // Giữ dữ liệu hiện tại nếu refetch chi tiết gặp lỗi mạng tạm thời
            }
        }
    };

    const handleOpenBm02 = async (item) => {
        const fallbackReg = {
            id: item.registrationId,
            status: item.status,
            attemptNo: item.attemptNo || 1,
            topic: { title: item.subtitle },
            currentBM02Submission: {
                id: item.resourceId,
                attemptNo: item.attemptNo || 1,
            },
        };

        if (!item.registrationId) {
            setSelectedBm02Reg(fallbackReg);
            setBm02DrawerOpen(true);
            return;
        }

        try {
            setLoadingBm02Id(item.id);
            const res = await registrationService.getRegistrationById(item.registrationId);
            setSelectedBm02Reg(res?.data || res || fallbackReg);
        } catch {
            setSelectedBm02Reg(fallbackReg);
        } finally {
            setLoadingBm02Id(null);
            setBm02DrawerOpen(true);
        }
    };

    const handleOpenAppeal = (item) => {
        setSelectedAppeal({
            id: item.resourceId,
            registrationId: item.registrationId,
            status: item.status,
            topicTitle: item.subtitle,
            submittedAt: item.submittedAt,
            appealDeadlineAt: item.dueAt,
        });
        setAppealModalOpen(true);
    };

    const openMoreInfoModal = (item, mode) => {
        setMoreInfoNote('');
        setMoreInfoModal({ open: true, item, mode });
    };

    const handleSubmitMoreInfo = async () => {
        const { item, mode } = moreInfoModal;
        if (!item) return;
        const action = mode === 'BM03' ? 'requestMoreInfoForStopReview' : 'requestMoreInfoForDefenseReview';
        try {
            await manualReviewMutation.mutateAsync({
                targetService: 'evaluation',
                action,
                args: [item.resourceId, { note: moreInfoNote.trim() }],
            });
            message.success('Đã gửi yêu cầu bổ sung thông tin');
            setMoreInfoModal({ open: false, item: null, mode: null });
            setMoreInfoNote('');
            await refreshAllReviewCaches();
        } catch (error) {
            message.error(error?.message || 'Không thể gửi yêu cầu bổ sung');
        }
    };

    const openDecisionModal = (item, mode) => {
        setDecisionType(mode === 'BM03' ? 'APPROVE_STOP' : 'APPROVE_NOT_ELIGIBLE');
        setDecisionReason('');
        setDecisionModal({ open: true, item, mode });
    };

    const handleSubmitDecision = async () => {
        const { item, mode } = decisionModal;
        if (!item) return;
        const action = mode === 'BM03' ? 'decideStopReview' : 'decideDefenseReview';
        try {
            await manualReviewMutation.mutateAsync({
                targetService: 'evaluation',
                action,
                args: [item.resourceId, { decision: decisionType, reason: decisionReason.trim() }],
            });
            message.success('Đã cập nhật quyết định thẩm định');
            setDecisionModal({ open: false, item: null, mode: null });
            setDecisionReason('');
            await refreshAllReviewCaches();
        } catch (error) {
            message.error(error?.message || 'Không thể cập nhật quyết định thẩm định');
        }
    };

    const renderDueAt = (dueAt) => {
        if (!dueAt) {
            return <Text type="secondary">Không giới hạn</Text>;
        }
        const parsed = dayjs(dueAt);
        const isOverdue = parsed.isValid() && parsed.isBefore(dayjs());
        return (
            <Space size={4} wrap>
                <ClockCircleOutlined className={isOverdue ? 'text-red-500' : 'text-slate-400'} />
                <Text type={isOverdue ? 'danger' : undefined}>
                    {parsed.isValid() ? parsed.format('DD/MM/YYYY HH:mm') : dueAt}
                </Text>
                {isOverdue && <Tag color="red">Quá hạn</Tag>}
            </Space>
        );
    };

    const renderRowActions = (record, isMobileCard = false) => {
        const actions = Array.isArray(record.allowedActions) ? record.allowedActions : [];
        const canPreviewBm04 = record.kind === 'BM04_REJECTION_REVIEW' && Boolean(record.registrationId);

        if (isCrossDepartmentReadOnly(record.department) || (actions.length === 0 && !canPreviewBm04)) {
            return <Text type="secondary">Chỉ xem</Text>;
        }

        const btnSize = isMobileCard ? 'middle' : 'small';
        const btnTouchClass = isMobileCard ? 'min-h-[40px]' : '';

        return (
            <Space wrap size="small" className={isMobileCard ? 'w-full' : undefined}>
                {record.kind === 'BM02_REVIEW' &&
                    (actions.includes('APPROVE_BM02') ||
                        actions.includes('REQUEST_BM02_REVISION') ||
                        actions.includes('MARK_BM02_EXCEPTION') ||
                        actions.includes('REVIEW_BM02')) && (
                        <Button
                            type="primary"
                            size={btnSize}
                            icon={<FileTextOutlined />}
                            loading={loadingBm02Id === record.id}
                            className={btnTouchClass}
                            onClick={() => handleOpenBm02(record)}
                        >
                            Thẩm định đơn
                        </Button>
                    )}

                {record.kind === 'BM03_STOP_REVIEW' && actions.includes('REQUEST_MORE_INFO') && (
                    <Button
                        size={btnSize}
                        icon={<InfoCircleOutlined />}
                        className={btnTouchClass}
                        onClick={() => openMoreInfoModal(record, 'BM03')}
                    >
                        Yêu cầu bổ sung
                    </Button>
                )}
                {record.kind === 'BM03_STOP_REVIEW' && actions.includes('DECIDE_STOP_REVIEW') && (
                    <Button
                        type="primary"
                        size={btnSize}
                        icon={<CheckCircleOutlined />}
                        className={btnTouchClass}
                        onClick={() => openDecisionModal(record, 'BM03')}
                    >
                        Quyết định dừng
                    </Button>
                )}

                {canPreviewBm04 && (
                    <Button
                        size={btnSize}
                        icon={<EyeOutlined />}
                        className={btnTouchClass}
                        onClick={() => handleOpenBm04Preview(record)}
                    >
                        Xem Phiếu nhận xét
                    </Button>
                )}
                {record.kind === 'BM04_REJECTION_REVIEW' && actions.includes('REQUEST_MORE_INFO') && (
                    <Button
                        size={btnSize}
                        icon={<InfoCircleOutlined />}
                        className={btnTouchClass}
                        onClick={() => openMoreInfoModal(record, 'BM04')}
                    >
                        Yêu cầu bổ sung
                    </Button>
                )}
                {record.kind === 'BM04_REJECTION_REVIEW' && actions.includes('DECIDE_DEFENSE_REVIEW') && (
                    <Button
                        type="primary"
                        size={btnSize}
                        icon={<CheckCircleOutlined />}
                        className={btnTouchClass}
                        onClick={() => openDecisionModal(record, 'BM04')}
                    >
                        Quyết định bảo vệ
                    </Button>
                )}

                {record.kind === 'SIGNATURE_APPEAL_REVIEW' && actions.includes('REVIEW_SIGNATURE_APPEAL') && (
                    <Button
                        type="primary"
                        size={btnSize}
                        icon={<SafetyCertificateOutlined />}
                        className={btnTouchClass}
                        onClick={() => handleOpenAppeal(record)}
                    >
                        Thẩm định khiếu nại
                    </Button>
                )}
            </Space>
        );
    };

    const columns = [
        {
            title: 'Loại hồ sơ',
            dataIndex: 'kind',
            key: 'kind',
            width: 190,
            render: (kind) => {
                const cfg = KIND_LABELS[kind] || { text: kind, color: 'default' };
                return <Tag color={cfg.color}>{cfg.text}</Tag>;
            },
        },
        {
            title: 'Hồ sơ / Đề tài',
            key: 'title',
            render: (_, record) => (
                <div>
                    <div className="font-semibold text-slate-800">
                        {formatQueueTitle(record.title)}
                    </div>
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
            title: 'Hạn xử lý',
            dataIndex: 'dueAt',
            key: 'dueAt',
            width: 160,
            render: (dueAt) => renderDueAt(dueAt),
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            width: 170,
            render: (status) => {
                const cfg = STATUS_LABELS[status] || { text: status, color: 'default' };
                return <Tag color={cfg.color}>{cfg.text}</Tag>;
            },
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 260,
            render: (_, record) => renderRowActions(record, false),
        },
    ];

    const allApprovableSelected =
        approvableBm02Items.length > 0
        && selectedRowKeys.length === approvableBm02Items.length;

    return (
        <div>
            {approvableBm02Items.length > 0 && (
                <div className="mb-4 rounded-xl border border-teal-200/80 bg-teal-50/60 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-sm text-teal-950">
                        <SafetyCertificateOutlined className="text-teal-700 text-base shrink-0" />
                        <span className="font-semibold">
                            {approvableBm02Items.length} Đơn đăng ký đề tài ĐATN
                        </span>
                        <span className="text-teal-800/90">
                            đã có xác nhận của GVHD, sẵn sàng ký Bộ môn &amp; Chấp thuận.
                        </span>
                        {selectedRowKeys.length > 0 && (
                            <Tag color="teal" className="m-0 font-semibold border-teal-300 bg-white text-teal-800">
                                Đã chọn {selectedRowKeys.length} hồ sơ
                            </Tag>
                        )}
                    </div>
                    <Space wrap size="small" className="w-full sm:w-auto">
                        <Button
                            size={isMobile ? 'middle' : 'small'}
                            icon={<CheckCircleOutlined />}
                            className="min-h-[40px] sm:min-h-0"
                            onClick={() => {
                                if (allApprovableSelected) {
                                    setSelectedRowKeys([]);
                                } else {
                                    setSelectedRowKeys(approvableBm02Items.map((item) => item.id));
                                }
                            }}
                        >
                            {allApprovableSelected ? 'Bỏ chọn' : 'Chọn tất cả'}
                        </Button>
                        <Popconfirm
                            title={`Ký xác nhận & Chấp thuận ${selectedRowKeys.length} đơn đăng ký?`}
                            description="Hệ thống sẽ tự động ký xác nhận cấp Bộ môn và chấp thuận các hồ sơ đã chọn, chuyển sang tab Quyết định để ban hành Quyết định giao đề tài."
                            okText="Xác nhận duyệt"
                            cancelText="Hủy"
                            disabled={selectedRowKeys.length === 0}
                            onConfirm={handleBatchApprove}
                        >
                            <Button
                                type="primary"
                                size={isMobile ? 'middle' : 'small'}
                                icon={<SafetyCertificateOutlined />}
                                disabled={selectedRowKeys.length === 0}
                                loading={batchApproveMutation.isPending}
                                className="min-h-[40px] sm:min-h-0 bg-teal-600 hover:bg-teal-700 border-teal-600 font-medium shadow-xs"
                            >
                                Duyệt hàng loạt ({selectedRowKeys.length})
                            </Button>
                        </Popconfirm>
                    </Space>
                </div>
            )}

            <ResponsiveTable
                rowKey="id"
                columns={columns}
                dataSource={items}
                loading={loading}
                scroll={{ x: 760 }}
                rowSelection={
                    approvableBm02Items.length > 0
                        ? {
                              selectedRowKeys,
                              onChange: (keys) => setSelectedRowKeys(keys),
                              getCheckboxProps: (record) => ({
                                  disabled: !(
                                      record.kind === 'BM02_REVIEW'
                                      && Array.isArray(record.allowedActions)
                                      && record.allowedActions.includes('APPROVE_BM02')
                                      && Boolean(record.resourceId)
                                  ),
                              }),
                          }
                        : undefined
                }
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
                mobileCardRender={(record, { checkbox }) => {
                    const kindCfg = KIND_LABELS[record.kind] || { text: record.kind, color: 'default' };
                    const statusCfg = STATUS_LABELS[record.status] || { text: record.status, color: 'default' };
                    const isHighlighted = Boolean(
                        selectedKind
                        && selectedResourceId
                        && record.kind === selectedKind
                        && String(record.resourceId) === String(selectedResourceId),
                    );
                    return (
                        <div className={`space-y-2.5 ${isHighlighted ? 'rounded-lg bg-amber-50/70 -m-1 p-1' : ''}`}>
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-2 min-w-0 flex-wrap">
                                    {checkbox && <span className="pt-0.5 shrink-0">{checkbox}</span>}
                                    <Tag color={kindCfg.color} className="m-0 whitespace-normal">{kindCfg.text}</Tag>
                                </div>
                                <Tag color={statusCfg.color} className="m-0 shrink-0">{statusCfg.text}</Tag>
                            </div>

                            <div className="space-y-1 min-w-0">
                                <div className="font-semibold text-sm text-slate-900 leading-snug break-words">
                                    {formatQueueTitle(record.title)}
                                </div>
                                {record.subtitle && (
                                    <div className="text-xs text-slate-600 break-words">
                                        {record.subtitle}
                                    </div>
                                )}
                                <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
                                    {record.department && <Tag className="m-0">{record.department}</Tag>}
                                    <span className="text-slate-500">Hạn: {renderDueAt(record.dueAt)}</span>
                                </div>
                            </div>

                            <div className="pt-2 border-t border-slate-100">
                                {renderRowActions(record, true)}
                            </div>
                        </div>
                    );
                }}
            />

            <BM02ReviewDrawer
                open={bm02DrawerOpen}
                onClose={() => {
                    setBm02DrawerOpen(false);
                    setSelectedBm02Reg(null);
                }}
                registration={selectedBm02Reg}
                onSuccess={handleBm02DrawerSuccess}
            />

            <CheckpointAppealReviewModal
                open={appealModalOpen}
                onClose={() => {
                    setAppealModalOpen(false);
                    setSelectedAppeal(null);
                }}
                appeal={selectedAppeal}
                onSuccess={refreshAllReviewCaches}
            />

            <Modal
                open={moreInfoModal.open}
                title="Yêu cầu bổ sung thông tin"
                onCancel={() => setMoreInfoModal({ open: false, item: null, mode: null })}
                onOk={handleSubmitMoreInfo}
                okText="Gửi yêu cầu"
                cancelText="Hủy"
                confirmLoading={manualReviewMutation.isPending}
            >
                <div className="space-y-3">
                    <Text>{formatQueueTitle(moreInfoModal.item?.title)}</Text>
                    <TextArea
                        rows={4}
                        placeholder="Nhập nội dung cần bổ sung..."
                        value={moreInfoNote}
                        onChange={(e) => setMoreInfoNote(e.target.value)}
                    />
                </div>
            </Modal>

            <Modal
                open={decisionModal.open}
                title={
                    decisionModal.mode === 'BM03'
                        ? 'Quyết định thẩm định dừng đề tài (Phiếu theo dõi tiến độ)'
                        : 'Quyết định thẩm định điều kiện bảo vệ (Phiếu nhận xét)'
                }
                onCancel={() => setDecisionModal({ open: false, item: null, mode: null })}
                onOk={handleSubmitDecision}
                okText="Xác nhận quyết định"
                cancelText="Hủy"
                confirmLoading={manualReviewMutation.isPending}
            >
                <div className="space-y-4">
                    <Text strong>{formatQueueTitle(decisionModal.item?.title)}</Text>
                    <div>
                        <Radio.Group
                            value={decisionType}
                            onChange={(e) => setDecisionType(e.target.value)}
                        >
                            <Space direction="vertical">
                                {decisionModal.mode === 'BM03' ? (
                                    <>
                                        <Radio value="APPROVE_STOP">Chấp thuận dừng thực hiện đề tài</Radio>
                                        <Radio value="REJECT_STOP">Bác bỏ đề xuất, tiếp tục thực hiện</Radio>
                                    </>
                                ) : (
                                    <>
                                        <Radio value="APPROVE_NOT_ELIGIBLE">Đồng ý không cho bảo vệ</Radio>
                                        <Radio value="OVERRIDE_ELIGIBLE">Cho phép ra bảo vệ</Radio>
                                    </>
                                )}
                            </Space>
                        </Radio.Group>
                    </div>
                    <TextArea
                        rows={3}
                        placeholder="Lý do / ghi chú quyết định..."
                        value={decisionReason}
                        onChange={(e) => setDecisionReason(e.target.value)}
                    />
                </div>
            </Modal>

            <Modal
                open={bm04PreviewModal.open}
                onCancel={() => setBm04PreviewModal({ open: false, loading: false, error: null, data: null, item: null })}
                width={isCompact ? 'calc(100vw - 16px)' : 900}
                centered
                destroyOnHidden
                title={(
                    <div className="flex items-center gap-2.5 pr-6">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1E293B] text-white">
                            <FileTextOutlined className="text-sm" />
                        </span>
                        <div className="min-w-0">
                            <div className="font-semibold text-[#1E293B] text-sm sm:text-base leading-tight truncate">
                                Xem Phiếu nhận xét Đồ án tốt nghiệp
                            </div>
                            {bm04PreviewModal.item?.subtitle && (
                                <div className="text-xs font-normal text-[#334155] mt-0.5 truncate">
                                    {bm04PreviewModal.item.subtitle}
                                </div>
                            )}
                        </div>
                    </div>
                )}
                footer={(
                    <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                        <Button
                            icon={<CloseOutlined />}
                            className="w-full sm:w-auto min-h-[40px] sm:min-h-0"
                            onClick={() => setBm04PreviewModal({ open: false, loading: false, error: null, data: null, item: null })}
                        >
                            Đóng
                        </Button>
                        <Button
                            type="primary"
                            icon={<PrinterOutlined />}
                            className="w-full sm:w-auto min-h-[40px] sm:min-h-0"
                            disabled={bm04PreviewModal.loading || !bm04PreviewModal.data}
                            onClick={handlePrintBm04Preview}
                        >
                            In / Lưu PDF
                        </Button>
                    </div>
                )}
            >
                {bm04PreviewModal.loading ? (
                    <div className="flex flex-col items-center justify-center min-h-[55vh] gap-3">
                        <Spin size="large" />
                        <span className="text-sm text-[#334155]">Đang tải nội dung Phiếu nhận xét...</span>
                    </div>
                ) : bm04PreviewModal.error ? (
                    <Alert
                        type="error"
                        showIcon
                        title="Không thể tải Phiếu nhận xét"
                        description={bm04PreviewModal.error}
                    />
                ) : (
                    <div className="space-y-3">
                        {bm04PreviewModal.data?.mismatchReason && (
                            <Alert
                                type="warning"
                                showIcon
                                title="Giải trình của giảng viên hướng dẫn"
                                description={bm04PreviewModal.data.mismatchReason}
                            />
                        )}
                        <ResponsiveA4Preview maxScale={0.85} minHeight="52vh" maxHeight="70vh">
                            <div ref={bm04PrintWrapperRef}>
                                <BM04PrintSheet
                                    evaluation={bm04PreviewModal.data || {}}
                                    registration={bm04PreviewModal.data?.registration || {}}
                                    evaluatorRole="MENTOR"
                                />
                            </div>
                        </ResponsiveA4Preview>
                    </div>
                )}
            </Modal>
        </div>
    );
}
