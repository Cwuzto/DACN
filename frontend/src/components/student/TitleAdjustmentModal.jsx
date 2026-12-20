import React, { useState, useEffect, useMemo } from 'react';
import { Modal, Form, Input, Alert, message, Steps, Tag, Descriptions, Button, Divider, Spin } from 'antd';
import {
    EditOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    CloseCircleOutlined,
    SendOutlined,
    FileDoneOutlined,
    UserOutlined,
    AuditOutlined,
    PrinterOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import bm02aService from '../../services/bm02aService';
import AcademicFormPrintModal from '../prints/AcademicFormPrintModal';
import BM02APrintSheet from '../prints/BM02APrintSheet';
import useAuthStore from '../../stores/authStore';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../query/queryKeys';
import { useRegistrationBm02aRequests, bm02aKeys } from '../../queries/bm02aQueries';

const { TextArea } = Input;

export default function TitleAdjustmentModal({
    open,
    onClose,
    onSuccess,
    registration,
    registrationId: propRegId,
    currentTitle: propCurrentTitle,
    decisionDate: propDecisionDate,
    decisionPublishedAt: propDecisionPublishedAt,
}) {
    const { user: currentUser } = useAuthStore();
    const [form] = Form.useForm();
    const [revisionForm] = Form.useForm();
    const [submitting, setSubmitting] = useState(false);
    const [printModalOpen, setPrintModalOpen] = useState(false);

    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const queryClient = useQueryClient();

    const regId = registration?.id || propRegId;
    const requestsQuery = useRegistrationBm02aRequests(scope, regId, Boolean(open && regId));
    const bm02aRequests = requestsQuery.data || [];
    const loading = requestsQuery.isPending && requestsQuery.fetchStatus !== 'idle';

    const studentInfo = registration?.student || currentUser || {};
    const studentProfile = studentInfo?.studentProfile || {};

    const publishedAt = registration?.decisionPublishedAt
        || propDecisionPublishedAt
        || registration?.decisionDate
        || propDecisionDate;

    const adjustmentDeadline = useMemo(() => {
        if (!publishedAt) return null;
        return dayjs(publishedAt).add(168, 'hour');
    }, [publishedAt]);

    const isExpired = adjustmentDeadline ? dayjs().isAfter(adjustmentDeadline) : false;

    const remainingHours = adjustmentDeadline
        ? Math.max(0, adjustmentDeadline.diff(dayjs(), 'hour'))
        : null;

    const remainingDays = remainingHours !== null ? Math.floor(remainingHours / 24) : null;
    const remainingHoursMod = remainingHours !== null ? remainingHours % 24 : null;

    useEffect(() => {
        if (open && regId) {
            form.resetFields();
            revisionForm.resetFields();
        }
    }, [open, regId, form, revisionForm]);

    const latestRequest = useMemo(() => {
        if (!bm02aRequests || bm02aRequests.length === 0) return null;
        return bm02aRequests[0];
    }, [bm02aRequests]);

    const currentVersion = useMemo(() => {
        if (!latestRequest || !latestRequest.versions) return null;
        return latestRequest.versions.find((v) => v.versionNumber === latestRequest.currentVersionNumber)
            || latestRequest.versions[0];
    }, [latestRequest]);

    const registeredTitle = registration?.topic?.title
        || propCurrentTitle
        || currentVersion?.registeredTitleSnapshot
        || 'Chưa xác định';

    // 3-signature step status calculation
    const getStepStatus = () => {
        if (!latestRequest) return { current: 0, stuStatus: 'wait', advStatus: 'wait', deptStatus: 'wait' };
        const status = latestRequest.status;

        if (status === 'STUDENT_PREPARING') {
            return { current: 0, stuStatus: 'process', advStatus: 'wait', deptStatus: 'wait' };
        }
        if (status === 'PENDING_ADVISOR') {
            return { current: 1, stuStatus: 'finish', advStatus: 'process', deptStatus: 'wait' };
        }
        if (status === 'RETURNED_FOR_CORRECTION') {
            return { current: 1, stuStatus: 'finish', advStatus: 'error', deptStatus: 'wait' };
        }
        if (status === 'PENDING_DEPARTMENT_APPROVAL') {
            return { current: 2, stuStatus: 'finish', advStatus: 'finish', deptStatus: 'process' };
        }
        if (status === 'REJECTED_FINAL') {
            return { current: 2, stuStatus: 'finish', advStatus: 'finish', deptStatus: 'error' };
        }
        if (['APPROVED_PENDING_APPENDIX', 'ASSIGNED_TO_APPENDIX', 'ADJUSTMENT_ISSUED'].includes(status)) {
            return { current: 3, stuStatus: 'finish', advStatus: 'finish', deptStatus: 'finish' };
        }
        return { current: 0, stuStatus: 'wait', advStatus: 'wait', deptStatus: 'wait' };
    };

    const stepInfo = getStepStatus();

    // Initial submission of BM02-A
    const handleInitialSubmit = async (values) => {
        if (!regId) return;
        try {
            setSubmitting(true);
            const createRes = await bm02aService.createRequest({
                registrationId: regId,
                proposedTitle: values.proposedTitle.trim(),
                reason: values.reason.trim(),
            });

            const createdReq = createRes.data?.request || createRes.data;
            const reqId = createdReq?.id;
            const v1PayloadHash = createRes.data?.version?.payloadHash
                || createdReq?.versions?.[0]?.payloadHash;

            if (createRes.success && reqId) {
                // Student signs and submits
                await bm02aService.studentSignSubmit(reqId, {
                    payloadHash: v1PayloadHash,
                    signatureImageId: null,
                });

                message.success('Đã nộp Phiếu đề nghị điều chỉnh tên đề tài ĐATN thành công!');
                form.resetFields();
                await Promise.all([
                    queryClient.invalidateQueries({ queryKey: bm02aKeys.byRegistration(scope, regId) }),
                    queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) }),
                ]);
                onSuccess?.();
            } else {
                message.error(createRes.message || 'Không thể tạo đơn điều chỉnh.');
            }
        } catch (error) {
            message.error(error.message || 'Đã có lỗi xảy ra khi nộp Phiếu đề nghị điều chỉnh tên đề tài ĐATN.');
        } finally {
            setSubmitting(false);
        }
    };

    // Revision submission of BM02-A (v2)
    const handleRevisionSubmit = async (values) => {
        if (!latestRequest?.id) return;
        try {
            setSubmitting(true);
            const revRes = await bm02aService.reviseRequest(latestRequest.id, {
                proposedTitle: values.proposedTitle.trim(),
                reason: values.reason.trim(),
            });

            const revisedReq = revRes.data?.request || revRes.data;
            const reqId = revisedReq?.id || latestRequest?.id;
            const v2PayloadHash = revRes.data?.version?.payloadHash
                || revRes.data?.newVersion?.payloadHash
                || revisedReq?.versions?.find((v) => v.versionNumber === 2)?.payloadHash
                || revisedReq?.versions?.[0]?.payloadHash;

            if (revRes.success && reqId) {
                await bm02aService.studentSignSubmit(reqId, {
                    payloadHash: v2PayloadHash,
                    signatureImageId: null,
                });

                message.success('Đã nộp lại Phiếu đề nghị điều chỉnh tên đề tài ĐATN phiên bản v2 thành công!');
                revisionForm.resetFields();
                await Promise.all([
                    queryClient.invalidateQueries({ queryKey: bm02aKeys.byRegistration(scope, regId) }),
                    queryClient.invalidateQueries({ queryKey: queryKeys.registrations.all(scope) }),
                ]);
                onSuccess?.();
            } else {
                message.error(revRes.message || 'Không thể nộp lại bản sửa.');
            }
        } catch (error) {
            message.error(error.message || 'Lỗi khi nộp lại bản sửa Phiếu đề nghị điều chỉnh tên đề tài ĐATN.');
        } finally {
            setSubmitting(false);
        }
    };

    const isReturned = latestRequest?.status === 'RETURNED_FOR_CORRECTION';
    const canRevise = isReturned && latestRequest?.revisionCount === 0 && !isExpired;

    return (
        <Modal
            title={(
                <div className="flex items-center gap-2 text-base font-semibold text-slate-800">
                    <AuditOutlined className="text-[#0052a3]" />
                    <span>Phiếu đề nghị điều chỉnh tên đề tài ĐATN</span>
                </div>
            )}
            open={open}
            onCancel={onClose}
            footer={null}
            destroyOnHidden
            width={720}
        >
            <Spin spinning={loading}>
                <div className="space-y-4 pt-2">
                    {/* 7-day Deadline Notice */}
                    <Alert
                        showIcon
                        type={isExpired ? 'error' : 'info'}
                        icon={<ClockCircleOutlined />}
                        title={
                            isExpired
                                ? 'Đã hết thời hạn đề nghị điều chỉnh tên đề tài'
                                : `Thời hạn đề nghị điều chỉnh tên đề tài: còn ${remainingDays} ngày ${remainingHoursMod} giờ`
                        }
                        description={
                            adjustmentDeadline
                                ? `Hạn chót nộp phiếu: ${adjustmentDeadline.format('DD/MM/YYYY HH:mm')} (trong vòng 7 ngày kể từ ngày công bố Quyết định giao đề tài). Sau khi nộp, phiếu sẽ được gửi tới Giảng viên hướng dẫn xác nhận và Giám đốc chương trình phê duyệt.`
                                : 'Chưa xác định thời điểm công bố Quyết định giao đề tài.'
                        }
                    />

                    {/* Stepper: Approval Process */}
                    <div className="bg-slate-50 p-3 sm:p-4 rounded-xl border border-slate-200">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                            <span className="text-xs uppercase font-bold text-slate-600">
                                Quy trình xác nhận và phê duyệt
                            </span>
                            {latestRequest && (
                                <Tag color={latestRequest.currentVersionNumber === 2 ? 'volcano' : 'blue'}>
                                    Phiên bản v{latestRequest.currentVersionNumber || 1}
                                </Tag>
                            )}
                        </div>
                        <Steps
                            size="small"
                            current={stepInfo.current}
                            items={[
                                { title: 'Sinh viên', description: 'Ký và nộp phiếu', status: stepInfo.stuStatus },
                                { title: 'Giảng viên hướng dẫn', description: 'Xác nhận đề nghị', status: stepInfo.advStatus },
                                { title: 'Bộ môn / Giám đốc chương trình', description: 'Phê duyệt điều chỉnh', status: stepInfo.deptStatus },
                            ]}
                        />
                    </div>

                    {/* Student Snapshot Personal Info */}
                    <Descriptions
                        size="small"
                        bordered
                        column={{ xs: 1, sm: 2 }}
                        className="bg-white rounded-lg overflow-hidden border border-slate-200"
                    >
                        <Descriptions.Item label="Họ và tên" span={1}>
                            <strong>{studentInfo?.fullName || 'Chưa cập nhật'}</strong>
                        </Descriptions.Item>
                        <Descriptions.Item label="Mã sinh viên" span={1}>
                            <span className="font-mono">{studentInfo?.code || 'Chưa cập nhật'}</span>
                        </Descriptions.Item>
                        <Descriptions.Item label="Lớp">
                            {studentProfile?.className || studentInfo?.class || 'Chưa cập nhật'}
                        </Descriptions.Item>
                        <Descriptions.Item label="Khóa đào tạo">
                            {studentProfile?.cohort || 'Khóa 2022'}
                        </Descriptions.Item>
                        <Descriptions.Item label="Chuyên ngành" span={2}>
                            {studentProfile?.major || 'Công nghệ thông tin'}
                        </Descriptions.Item>
                        <Descriptions.Item label="Tên đề tài hiện tại" span={2}>
                            <span className="text-slate-800 font-medium">{registeredTitle}</span>
                        </Descriptions.Item>
                    </Descriptions>

                    {/* Case 1: Returned for correction - single revision form */}
                    {isReturned ? (
                        <div className="p-4 bg-amber-50 rounded-xl border border-amber-200 space-y-3">
                            <Alert
                                type="warning"
                                showIcon
                                title="Yêu cầu chỉnh sửa Phiếu đề nghị điều chỉnh tên đề tài ĐATN"
                                description={
                                    <div>
                                        <div><strong>Người trả:</strong> {currentVersion?.returnedByRole || 'GVHD'}</div>
                                        <div><strong>Lý do trả lại:</strong> {currentVersion?.returnReason || 'Cần bổ sung/sửa đổi thông tin theo yêu cầu.'}</div>
                                    </div>
                                }
                            />

                            {canRevise ? (
                                <Form
                                    form={revisionForm}
                                    layout="vertical"
                                    onFinish={handleRevisionSubmit}
                                    initialValues={{
                                        proposedTitle: currentVersion?.proposedTitle || '',
                                        reason: currentVersion?.reason || '',
                                    }}
                                >
                                    <div className="text-xs font-semibold text-slate-700 mb-2">
                                        Nộp lại bản sửa đổi v2 (chỉ được nộp lại đúng 01 lần duy nhất):
                                    </div>
                                    <Form.Item
                                        name="proposedTitle"
                                        label="Tên đề tài mới đề xuất (v2)"
                                        rules={[{ required: true, message: 'Vui lòng nhập tên đề tài đề xuất mới.' }]}
                                    >
                                        <Input placeholder="Nhập tên đề tài mới chính xác..." />
                                    </Form.Item>

                                    <Form.Item
                                        name="reason"
                                        label="Lý do điều chỉnh (giải trình tiếp thu)"
                                        rules={[{ required: true, message: 'Vui lòng nêu rõ lý do điều chỉnh.' }]}
                                    >
                                        <TextArea rows={3} placeholder="Nêu rõ lý do và nội dung tiếp thu..." />
                                    </Form.Item>

                                    <div className="flex flex-wrap justify-end gap-2 pt-2">
                                        <Button
                                            icon={<PrinterOutlined />}
                                            onClick={() => setPrintModalOpen(true)}
                                            className="min-h-[40px] sm:min-h-0"
                                        >
                                            In phiếu
                                        </Button>
                                        <Button
                                            icon={<CloseCircleOutlined />}
                                            onClick={onClose}
                                            className="min-h-[40px] sm:min-h-0"
                                        >
                                            Đóng
                                        </Button>
                                        <Button
                                            type="primary"
                                            htmlType="submit"
                                            loading={submitting}
                                            icon={<SendOutlined />}
                                            className="!bg-[#0052a3] min-h-[40px] sm:min-h-0"
                                        >
                                            Nộp lại bản sửa v2
                                        </Button>
                                    </div>
                                </Form>
                            ) : (
                                <Alert
                                    type="error"
                                    showIcon
                                    title="Không thể gửi lại Phiếu đề nghị điều chỉnh tên đề tài ĐATN"
                                    description={
                                        isExpired
                                            ? 'Đã hết thời hạn 7 ngày kể từ ngày công bố Quyết định nên không thể gửi lại bản chỉnh sửa.'
                                            : 'Bạn đã sử dụng hết số lần sửa đổi cho phép (tối đa 1 lần).'
                                    }
                                />
                            )}
                        </div>
                    ) : latestRequest ? (
                        /* Case 2: Request already exists and in workflow */
                        <div className="p-3 sm:p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-slate-800">Thông tin Phiếu đề nghị điều chỉnh tên đề tài ĐATN hiện hành:</span>
                                <Tag color="blue">Phiên bản v{latestRequest.currentVersionNumber || 1}</Tag>
                            </div>
                            <div className="text-sm break-words">
                                <div><strong>Tên đề xuất mới:</strong> {currentVersion?.proposedTitle}</div>
                                <div className="mt-1 text-slate-600"><strong>Lý do:</strong> {currentVersion?.reason}</div>
                            </div>
                            {latestRequest.finalPdfFileUrl && (
                                <div className="pt-2">
                                    <a
                                        href={latestRequest.finalPdfFileUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-blue-600 hover:underline text-xs break-all"
                                    >
                                        Xem tệp PDF Phiếu đề nghị điều chỉnh tên đề tài ĐATN đã hoàn tất 3 chữ ký
                                    </a>
                                </div>
                            )}
                            <div className="flex flex-wrap justify-end gap-2 pt-2">
                                <Button
                                    icon={<PrinterOutlined />}
                                    onClick={() => setPrintModalOpen(true)}
                                    className="min-h-[40px] sm:min-h-0"
                                >
                                    In phiếu
                                </Button>
                                <Button
                                    icon={<CloseCircleOutlined />}
                                    onClick={onClose}
                                    className="min-h-[40px] sm:min-h-0"
                                >
                                    Đóng
                                </Button>
                            </div>
                        </div>
                    ) : (
                        /* Case 3: Initial BM02-A form */
                        <Form
                            form={form}
                            layout="vertical"
                            onFinish={handleInitialSubmit}
                            requiredMark="optional"
                        >
                            <Form.Item
                                name="proposedTitle"
                                label="Tên đề tài mới xin điều chỉnh"
                                rules={[
                                    { required: true, message: 'Vui lòng nhập tên đề tài mới.' },
                                    { min: 10, message: 'Tên đề tài phải có ít nhất 10 ký tự.' },
                                ]}
                            >
                                <Input placeholder="Nhập tên đề tài mới chính xác và đầy đủ..." size="large" />
                            </Form.Item>

                            <Form.Item
                                name="reason"
                                label="Lý do điều chỉnh tên đề tài"
                                rules={[
                                    { required: true, message: 'Vui lòng nêu rõ lý do xin điều chỉnh.' },
                                    { min: 15, message: 'Lý do giải trình cần chi tiết hơn (ít nhất 15 ký tự).' },
                                ]}
                            >
                                <TextArea
                                    rows={4}
                                    placeholder="Giải trình cụ thể lý do thay đổi (ví dụ: thu hẹp phạm vi nghiên cứu, cập nhật công nghệ mới)..."
                                />
                            </Form.Item>

                            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
                                <Button
                                    icon={<CloseCircleOutlined />}
                                    onClick={onClose}
                                    disabled={submitting}
                                    className="min-h-[40px] sm:min-h-0"
                                >
                                    Hủy bỏ
                                </Button>
                                <Button
                                    type="primary"
                                    htmlType="submit"
                                    loading={submitting}
                                    disabled={isExpired || !regId}
                                    icon={<FileDoneOutlined />}
                                    className="!bg-[#0052a3] hover:!bg-[#004080] min-h-[40px] sm:min-h-0"
                                >
                                    Ký số và nộp đơn
                                </Button>
                            </div>
                        </Form>
                    )}
                </div>
            </Spin>

            <AcademicFormPrintModal
                open={printModalOpen}
                onClose={() => setPrintModalOpen(false)}
                onCancel={() => setPrintModalOpen(false)}
                title="ĐƠN ĐỀ NGHỊ ĐIỀU CHỈNH TÊN ĐỀ TÀI"
                documentCode="BM02-A"
            >
                <BM02APrintSheet
                    adjustment={latestRequest}
                    registration={registration}
                />
            </AcademicFormPrintModal>
        </Modal>
    );
}
