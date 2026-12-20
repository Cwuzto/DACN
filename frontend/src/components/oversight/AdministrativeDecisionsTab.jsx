import { useMemo, useState } from 'react';
import {
    Alert,
    Button,
    DatePicker,
    Form,
    Input,
    Modal,
    Select,
    Space,
    Table,
    Tag,
    Upload,
    message,
} from 'antd';
import {
    EyeOutlined,
    FileExcelOutlined,
    FileTextOutlined,
    PlusOutlined,
    PrinterOutlined,
    ReloadOutlined,
    StopOutlined,
    ThunderboltOutlined,
    UploadOutlined,
} from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import administrativeDecisionService from '../../services/administrativeDecisionService';
import { resolveGovernedAssetUrl, uploadGovernedAsset } from '../../services/resumableUploadService';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import QueryPanel from '../common/QueryPanel';
import AcademicFormPrintModal from '../prints/AcademicFormPrintModal';
import AdministrativeDecisionPrintSheet from '../prints/AdministrativeDecisionPrintSheet';

const { TextArea } = Input;

const DECISION_TYPE_META = {
    DEFENSE_ELIGIBILITY: { color: 'purple', label: 'QĐ danh sách SV đủ ĐK bảo vệ' },
    COUNCIL_ESTABLISHMENT: { color: 'blue', label: 'Thành lập Hội đồng' },
    GRADUATION_RESULT_RECOGNITION: { color: 'green', label: 'Công nhận kết quả ĐATN' },
};

const SIGNER_TITLE_OPTIONS = [
    { value: 'HIỆU TRƯỞNG', label: 'Hiệu trưởng' },
    { value: 'KT. HIỆU TRƯỞNG - PHÓ HIỆU TRƯỞNG', label: 'KT. Hiệu trưởng — Phó Hiệu trưởng' },
];

const STATUS_META = {
    ISSUED: { color: 'green', label: 'Đã ban hành' },
    REVOKED: { color: 'red', label: 'Đã thu hồi' },
    DRAFT: { color: 'default', label: 'Bản nháp' },
};

export default function AdministrativeDecisionsTab({
    semesterId = null,
    semesters = [],
    councils = [],
    canIssueDecision = false,
}) {
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const queryClient = useQueryClient();

    const [typeFilter, setTypeFilter] = useState('ALL');
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [searchText, setSearchText] = useState('');

    const [issueModalOpen, setIssueModalOpen] = useState(false);
    const [issueForm] = Form.useForm();
    const issueTypeValue = Form.useWatch('decisionType', issueForm);
    const issueSemesterValue = Form.useWatch('semesterId', issueForm);

    const [revokeModal, setRevokeModal] = useState({ open: false, record: null });
    const [revokeForm] = Form.useForm();
    const [printDecision, setPrintDecision] = useState(null);
    const [scanPreview, setScanPreview] = useState({ open: false, url: '', title: '' });
    const [uploadingId, setUploadingId] = useState(null);
    const [exportingExcelId, setExportingExcelId] = useState(null);
    const [suggestingNumber, setSuggestingNumber] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    const decisionsQuery = useQuery({
        queryKey: ['administrative-decisions', scope, semesterId, typeFilter, statusFilter, searchText],
        queryFn: () => administrativeDecisionService.getAll({
            ...(semesterId ? { semesterId } : {}),
            ...(typeFilter !== 'ALL' ? { decisionType: typeFilter } : {}),
            ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
            ...(searchText.trim() ? { search: searchText.trim() } : {}),
        }),
    });

    const items = decisionsQuery.data?.data?.items || [];
    const summary = decisionsQuery.data?.data?.summary || {
        total: 0,
        defenseEligibility: 0,
        councilEstablishment: 0,
        graduationRecognition: 0,
        revoked: 0,
    };

    const councilOptions = useMemo(() => {
        return (councils || [])
            .filter((c) => !issueSemesterValue || c.semesterId === Number(issueSemesterValue))
            .map((c) => ({
                value: c.id,
                label: `${c.name} (${(c.councilType === 'OUTLINE_REVIEW' || c.councilType === 'OUTLINE') ? 'Đề cương' : 'Bảo vệ'})`,
            }));
    }, [councils, issueSemesterValue]);

    const handleSuggestNextNumber = async (overrideValues = {}) => {
        try {
            setSuggestingNumber(true);
            const currentValues = issueForm.getFieldsValue();
            const res = await administrativeDecisionService.getNextNumber({
                semesterId: overrideValues.semesterId ?? currentValues.semesterId,
                decisionType: overrideValues.decisionType ?? currentValues.decisionType,
                signedDate: (overrideValues.signedDate ?? currentValues.signedDate)?.toISOString?.(),
            });
            const suggested = res?.data?.decisionNumber;
            if (suggested) {
                issueForm.setFieldValue('decisionNumber', suggested);
            }
        } catch {
            // Ignore silent suggestion errors; user can type manually or let backend generate
        } finally {
            setSuggestingNumber(false);
        }
    };

    const handleUploadSignedPdf = async (record, file) => {
        const isPdf = file.type === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf');
        if (!isPdf) {
            message.error('Chỉ chấp nhận tệp PDF bản scan đã đóng dấu.');
            return false;
        }
        try {
            setUploadingId(record.id);
            const uploaded = await uploadGovernedAsset({
                file,
                documentType: 'ASSIGNMENT_DECISION',
                resourceContext: {
                    semesterId: record.semesterId,
                    administrativeDecisionId: record.id,
                },
            });
            const assetId = uploaded?.asset?.id || uploaded?.id;
            if (!assetId) {
                throw new Error('Không nhận được mã tài sản sau khi tải lên.');
            }
            await administrativeDecisionService.attachSignedPdf(record.id, { assetId });
            message.success('Đã đính kèm bản scan PDF Quyết định.');
            await queryClient.invalidateQueries({ queryKey: ['administrative-decisions'] });
        } catch (error) {
            message.error(error?.message || 'Không thể tải lên bản scan PDF.');
        } finally {
            setUploadingId(null);
        }
        return false;
    };

    const handleOpenSignedPdfPreview = async (record) => {
        if (!record?.signedPdfAssetId) return;
        try {
            const url = await resolveGovernedAssetUrl({ assetId: record.signedPdfAssetId, inline: true });
            if (!url) {
                message.error('Không thể lấy đường dẫn xem bản scan PDF.');
                return;
            }
            setScanPreview({
                open: true,
                url,
                title: `Bản scan Quyết định ${record.decisionNumber || ''}`.trim(),
            });
        } catch (error) {
            message.error(error?.message || 'Không thể mở bản scan PDF.');
        }
    };

    const handleExportExcel = async (record) => {
        if (!record?.id) return;
        try {
            setExportingExcelId(record.id);
            const safeNumber = String(record?.decisionNumber || record.id)
                .replace(/[^a-zA-Z0-9-_]+/g, '_')
                .replace(/^_+|_+$/g, '');
            await administrativeDecisionService.exportExcel(
                record.id,
                `QuyetDinh_${safeNumber || record.id}.xlsx`,
            );
            message.success('Đã xuất danh sách Excel cho Quyết định hành chính.');
        } catch (error) {
            message.error(error?.message || 'Không thể xuất danh sách Excel cho Quyết định hành chính.');
        } finally {
            setExportingExcelId(null);
        }
    };

    const handleIssueSubmit = async (values) => {
        try {
            setSubmitting(true);
            await administrativeDecisionService.issue({
                semesterId: Number(values.semesterId),
                councilId: values.decisionType === 'COUNCIL_ESTABLISHMENT' ? Number(values.councilId) : undefined,
                decisionType: values.decisionType,
                decisionNumber: values.decisionNumber?.trim() || undefined,
                title: values.title.trim(),
                signedDate: values.signedDate?.toISOString(),
                signerTitle: values.signerTitle || 'HIỆU TRƯỞNG',
                signerName: values.signerName?.trim(),
                preambleText: values.preambleText?.trim() || undefined,
            });
            message.success('Đã ban hành Quyết định hành chính thành công.');
            setIssueModalOpen(false);
            issueForm.resetFields();
            await queryClient.invalidateQueries({ queryKey: ['administrative-decisions'] });
        } catch (error) {
            message.error(error?.message || 'Không thể ban hành Quyết định.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleRevokeSubmit = async (values) => {
        if (!revokeModal.record) return;
        try {
            setSubmitting(true);
            await administrativeDecisionService.revoke(revokeModal.record.id, {
                revokeReason: values.revokeReason.trim(),
            });
            message.success('Đã thu hồi Quyết định hành chính.');
            setRevokeModal({ open: false, record: null });
            await queryClient.invalidateQueries({ queryKey: ['administrative-decisions'] });
        } catch (error) {
            message.error(error?.message || 'Không thể thu hồi Quyết định.');
        } finally {
            setSubmitting(false);
        }
    };

    const columns = [
        {
            title: 'Số Quyết định',
            dataIndex: 'decisionNumber',
            key: 'decisionNumber',
            width: 155,
            render: (val) => <span className="font-mono font-bold text-slate-900 text-xs">{val}</span>,
        },
        {
            title: 'Loại Quyết định',
            dataIndex: 'decisionType',
            key: 'decisionType',
            width: 185,
            render: (val) => {
                const meta = DECISION_TYPE_META[val] || { color: 'default', label: val };
                return <Tag color={meta.color}>{meta.label}</Tag>;
            },
        },
        {
            title: 'Trích yếu & Đợt / Hội đồng',
            key: 'title',
            width: 300,
            render: (_, record) => (
                <div>
                    <div className="font-medium text-slate-800 text-xs">{record.title}</div>
                    <div className="text-[11px] text-slate-500">
                        {record.semester?.name || '—'}
                        {record.council?.name ? ` · ${record.council.name}` : ''}
                    </div>
                </div>
            ),
        },
        {
            title: 'Ngày ký & Người ký',
            key: 'signer',
            width: 180,
            render: (_, record) => (
                <div className="text-xs">
                    <div className="font-medium text-slate-800">{record.signerName}</div>
                    <div className="text-[11px] text-slate-500">
                        {record.signerTitle || 'HIỆU TRƯỞNG'} · {record.signedDate ? dayjs(record.signedDate).format('DD/MM/YYYY') : '—'}
                    </div>
                </div>
            ),
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            key: 'status',
            width: 145,
            render: (status, record) => {
                const meta = STATUS_META[status] || { color: 'default', label: status };
                return (
                    <Space direction="vertical" size={2}>
                        <Tag color={meta.color}>{meta.label}</Tag>
                        {record.signedPdfAssetId ? (
                            <Tag color="cyan">Đã có bản scan</Tag>
                        ) : (
                            <Tag color="default">Chưa có scan</Tag>
                        )}
                    </Space>
                );
            },
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 360,
            align: 'right',
            render: (_, record) => (
                <Space size="small" wrap>
                    <Button
                        size="small"
                        icon={<PrinterOutlined />}
                        onClick={() => setPrintDecision(record)}
                    >
                        In mẫu A4
                    </Button>
                    <Button
                        size="small"
                        icon={<FileExcelOutlined />}
                        loading={exportingExcelId === record.id}
                        onClick={() => handleExportExcel(record)}
                    >
                        Xuất Excel
                    </Button>
                    {record.signedPdfAssetId && (
                        <Button
                            size="small"
                            icon={<EyeOutlined />}
                            onClick={() => handleOpenSignedPdfPreview(record)}
                        >
                            Xem bản scan
                        </Button>
                    )}
                    {canIssueDecision && record.status === 'ISSUED' && (
                        <Upload
                            accept=".pdf,application/pdf"
                            showUploadList={false}
                            beforeUpload={(file) => handleUploadSignedPdf(record, file)}
                        >
                            <Button
                                size="small"
                                icon={<UploadOutlined />}
                                loading={uploadingId === record.id}
                            >
                                {record.signedPdfAssetId ? 'Cập nhật scan' : 'Tải bản scan'}
                            </Button>
                        </Upload>
                    )}
                    {canIssueDecision && record.status === 'ISSUED' && (
                        <Button
                            size="small"
                            danger
                            icon={<StopOutlined />}
                            onClick={() => {
                                revokeForm.resetFields();
                                setRevokeModal({ open: true, record });
                            }}
                        >
                            Thu hồi
                        </Button>
                    )}
                </Space>
            ),
        },
    ];

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <div className="text-xs font-medium text-slate-600">Tổng số Quyết định</div>
                    <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{summary.total}</div>
                </div>
                <div className="rounded-xl border border-purple-200 bg-purple-50/70 p-3.5">
                    <div className="text-xs font-medium text-purple-800">QĐ SV đủ ĐK bảo vệ</div>
                    <div className="text-2xl font-bold text-purple-900 tabular-nums mt-1">{summary.defenseEligibility ?? 0}</div>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5">
                    <div className="text-xs font-medium text-sky-800">QĐ Thành lập Hội đồng</div>
                    <div className="text-2xl font-bold text-sky-900 tabular-nums mt-1">{summary.councilEstablishment}</div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                    <div className="text-xs font-medium text-emerald-800">QĐ Công nhận kết quả</div>
                    <div className="text-2xl font-bold text-emerald-900 tabular-nums mt-1">{summary.graduationRecognition}</div>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5">
                    <div className="text-xs font-medium text-rose-800">Đã thu hồi</div>
                    <div className="text-2xl font-bold text-rose-900 tabular-nums mt-1">{summary.revoked}</div>
                </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm p-4 lg:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                        <Select
                            value={typeFilter}
                            onChange={setTypeFilter}
                            className="w-[215px]"
                            options={[
                                { label: 'Tất cả loại quyết định', value: 'ALL' },
                                { label: 'QĐ danh sách SV đủ ĐK bảo vệ', value: 'DEFENSE_ELIGIBILITY' },
                                { label: 'Thành lập Hội đồng', value: 'COUNCIL_ESTABLISHMENT' },
                                { label: 'Công nhận kết quả ĐATN', value: 'GRADUATION_RESULT_RECOGNITION' },
                            ]}
                        />
                        <Select
                            value={statusFilter}
                            onChange={setStatusFilter}
                            className="w-[165px]"
                            options={[
                                { label: 'Tất cả trạng thái', value: 'ALL' },
                                { label: 'Đã ban hành', value: 'ISSUED' },
                                { label: 'Đã thu hồi', value: 'REVOKED' },
                            ]}
                        />
                        <Input.Search
                            allowClear
                            placeholder="Tìm số QĐ, trích yếu..."
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                            className="w-[220px]"
                        />
                        <Button icon={<ReloadOutlined />} onClick={() => decisionsQuery.refetch()}>
                            Làm mới
                        </Button>
                    </div>
                    {canIssueDecision && (
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={() => {
                                const defaultSemester = semesterId || semesters[0]?.id;
                                const defaultDate = dayjs();
                                issueForm.setFieldsValue({
                                    decisionType: 'COUNCIL_ESTABLISHMENT',
                                    semesterId: defaultSemester,
                                    signedDate: defaultDate,
                                    signerTitle: 'HIỆU TRƯỞNG',
                                    signerName: '',
                                });
                                setIssueModalOpen(true);
                                handleSuggestNextNumber({
                                    decisionType: 'COUNCIL_ESTABLISHMENT',
                                    semesterId: defaultSemester,
                                    signedDate: defaultDate,
                                });
                            }}
                        >
                            Ban hành Quyết định
                        </Button>
                    )}
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                    <QueryPanel query={decisionsQuery} variant="table">
                        <Table
                            dataSource={items}
                            rowKey="id"
                            columns={columns}
                            scroll={{ x: 1150 }}
                            size="middle"
                            pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (t) => `Tổng cộng ${t} quyết định` }}
                        />
                    </QueryPanel>
                </div>
            </div>

            <Modal
                open={issueModalOpen}
                title={
                    <span className="flex items-center gap-2 font-semibold text-slate-900">
                        <FileTextOutlined className="text-teal-700" />
                        <span>Ban hành Quyết định hành chính</span>
                    </span>
                }
                onCancel={() => !submitting && setIssueModalOpen(false)}
                onOk={() => issueForm.submit()}
                confirmLoading={submitting}
                okText="Ban hành Quyết định"
                cancelText="Hủy"
                width={620}
                destroyOnHidden
            >
                <div className="space-y-3 pt-2">
                    <Alert
                        type="info"
                        showIcon
                        title="Đóng băng dữ liệu theo thời điểm ký"
                        description="Hệ thống sẽ tự động chụp snapshot danh sách SV đủ ĐK bảo vệ, thành viên Hội đồng hoặc danh sách sinh viên đạt ĐATN tại thời điểm ban hành."
                    />
                    <Form form={issueForm} layout="vertical" onFinish={handleIssueSubmit}>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <Form.Item name="decisionType" label="Loại Quyết định" rules={[{ required: true }]}>
                                <Select
                                    onChange={(val) => {
                                        if (val !== 'COUNCIL_ESTABLISHMENT') {
                                            issueForm.setFieldValue('councilId', undefined);
                                        }
                                        handleSuggestNextNumber({ decisionType: val });
                                    }}
                                    options={[
                                        { value: 'DEFENSE_ELIGIBILITY', label: 'QĐ danh sách SV đủ ĐK bảo vệ' },
                                        { value: 'COUNCIL_ESTABLISHMENT', label: 'Thành lập Hội đồng' },
                                        { value: 'GRADUATION_RESULT_RECOGNITION', label: 'Công nhận kết quả ĐATN' },
                                    ]}
                                />
                            </Form.Item>
                            <Form.Item name="semesterId" label="Đợt đồ án" rules={[{ required: true, message: 'Chọn đợt đồ án' }]}>
                                <Select
                                    options={(semesters || []).map((s) => ({ value: s.id, label: `${s.name} (${s.code})` }))}
                                />
                            </Form.Item>
                        </div>
                        {issueTypeValue === 'COUNCIL_ESTABLISHMENT' && (
                            <Form.Item
                                name="councilId"
                                label="Hội đồng được thành lập"
                                rules={[{ required: true, message: 'Vui lòng chọn Hội đồng' }]}
                            >
                                <Select showSearch optionFilterProp="label" options={councilOptions} placeholder="Chọn Hội đồng..." />
                            </Form.Item>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <Form.Item
                                name="decisionNumber"
                                label="Số Quyết định (để trống sẽ tự sinh)"
                            >
                                <Input
                                    placeholder="Ví dụ: 001/QĐ-VCN-2026"
                                    suffix={
                                        <Button
                                            type="link"
                                            size="small"
                                            icon={<ThunderboltOutlined />}
                                            loading={suggestingNumber}
                                            onClick={() => handleSuggestNextNumber()}
                                            className="px-0"
                                        >
                                            Tự sinh số
                                        </Button>
                                    }
                                />
                            </Form.Item>
                            <Form.Item name="signedDate" label="Ngày ký" rules={[{ required: true }]}>
                                <DatePicker format="DD/MM/YYYY" className="w-full" />
                            </Form.Item>
                        </div>
                        <Form.Item
                            name="title"
                            label="Trích yếu Quyết định"
                            rules={[{ required: true, min: 10, message: 'Trích yếu tối thiểu 10 ký tự' }]}
                        >
                            <Input placeholder="Ví dụ: Về việc thành lập Hội đồng bảo vệ ĐATN..." />
                        </Form.Item>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <Form.Item
                                name="signerTitle"
                                label="Chức danh người ký"
                                rules={[{ required: true, message: 'Vui lòng chọn chức danh người ký' }]}
                            >
                                <Select options={SIGNER_TITLE_OPTIONS} />
                            </Form.Item>
                            <Form.Item
                                name="signerName"
                                label="Họ tên người ký (Hiệu trưởng / Phó Hiệu trưởng)"
                                rules={[
                                    { required: true, message: 'Vui lòng nhập họ tên người ký' },
                                    {
                                        validator: (_, val) => (
                                            val && val.trim()
                                                ? Promise.resolve()
                                                : Promise.reject(new Error('Họ tên người ký không được để trống'))
                                        ),
                                    },
                                ]}
                            >
                                <Input placeholder="Ví dụ: TS. Nguyễn Văn A" maxLength={120} />
                            </Form.Item>
                        </div>
                        <Form.Item name="preambleText" label="Căn cứ pháp lý (không bắt buộc)">
                            <TextArea rows={2} placeholder="Mặc định theo quy chế đào tạo của Trường..." />
                        </Form.Item>
                    </Form>
                </div>
            </Modal>

            <Modal
                open={revokeModal.open}
                title="Thu hồi Quyết định hành chính"
                onCancel={() => !submitting && setRevokeModal({ open: false, record: null })}
                onOk={() => revokeForm.submit()}
                confirmLoading={submitting}
                okText="Xác nhận thu hồi"
                cancelText="Hủy"
                destroyOnHidden
            >
                <Form form={revokeForm} layout="vertical" onFinish={handleRevokeSubmit} className="pt-2">
                    <Form.Item
                        name="revokeReason"
                        label="Lý do thu hồi"
                        rules={[{ required: true, min: 5, message: 'Tối thiểu 5 ký tự' }]}
                    >
                        <TextArea rows={3} placeholder="Nêu rõ lý do thu hồi Quyết định..." maxLength={500} showCount />
                    </Form.Item>
                </Form>
            </Modal>

            <AcademicFormPrintModal
                open={Boolean(printDecision)}
                onClose={() => setPrintDecision(null)}
                title={`Quyết định hành chính — ${printDecision?.decisionNumber || ''}`}
                documentCode="QD-HC"
            >
                <AdministrativeDecisionPrintSheet decision={printDecision} />
            </AcademicFormPrintModal>

            <Modal
                open={scanPreview.open}
                title={scanPreview.title || 'Xem bản scan PDF Quyết định'}
                onCancel={() => setScanPreview({ open: false, url: '', title: '' })}
                footer={null}
                width={900}
                destroyOnHidden
            >
                {scanPreview.url && (
                    <iframe
                        src={scanPreview.url}
                        title={scanPreview.title || 'Bản scan PDF Quyết định'}
                        className="w-full h-[75vh] rounded-lg border border-slate-200"
                    />
                )}
            </Modal>
        </div>
    );
}

