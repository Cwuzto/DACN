import React, { useEffect, useMemo, useRef, useState } from 'react';
import { sanitizeExcelRow } from '../../utils/excelSanitizer';
import {
    Button,
    Checkbox,
    DatePicker,
    Empty,
    Form,
    Input,
    Modal,
    Popconfirm,
    Select,
    Tabs,
    Tag,
    Upload,
    message,
} from 'antd';
import {
    CheckSquareOutlined,
    CloseOutlined,
    DeleteOutlined,
    DownloadOutlined,
    EyeOutlined,
    FileAddOutlined,
    FilePdfOutlined,
    FileTextOutlined,
    SaveOutlined,
    SearchOutlined,
    SendOutlined,
    TeamOutlined,
    UploadOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import * as XLSX from 'xlsx';
import {
    useCreateTopicDecisionMutation,
    usePublishTopicDecisionMutation,
    useUpdateDraftTopicDecisionMutation,
} from '../../queries/topicDecisionQueries';
import { resolveGovernedAssetUrl, uploadGovernedAsset } from '../../services/resumableUploadService';
import TopicAssignmentDecisionPrintSheet from '../prints/TopicAssignmentDecisionPrintSheet';
import ResponsiveA4Preview from '../prints/ResponsiveA4Preview';
import useMobileViewport from '../../hooks/useMobileViewport';

const SIGNER_TITLE_OPTIONS = [
    { value: 'HIỆU TRƯỞNG', label: 'Hiệu trưởng' },
    { value: 'KT. HIỆU TRƯỞNG - PHÓ HIỆU TRƯỞNG', label: 'KT. Hiệu trưởng — Phó Hiệu trưởng' },
];

const ACADEMIC_TITLE_MAP = {
    PHO_GIAO_SU: 'PGS.TS',
    GIAO_SU: 'GS.TS',
    TIEN_SI: 'TS',
    THAC_SI: 'ThS',
    CU_NHAN: 'CN',
    KY_SU: 'KS',
};

function formatAcademicName(user) {
    if (!user) return '';
    const fullName = user.fullName || user.name || '';
    const rawTitle = String(user.academicTitle || '').trim();
    if (!rawTitle) return fullName;
    const mapped = ACADEMIC_TITLE_MAP[rawTitle.toUpperCase()] || rawTitle;
    const cleanTitle = String(mapped).replace(/\.+$/, '');
    return cleanTitle ? `${cleanTitle}. ${fullName}`.trim() : fullName;
}

function normalizeCandidateFromRegistration(reg) {
    if (!reg) return null;
    const registrationId = Number(reg.id ?? reg.registrationId);
    if (!Number.isInteger(registrationId) || registrationId <= 0) return null;

    const student = reg.student || {};
    const topic = reg.topic || {};
    const mentor = topic.mentor || reg.mentor || {};

    return {
        registrationId,
        studentCodeSnapshot: reg.studentCodeSnapshot || student.code || student.studentCode || '—',
        studentNameSnapshot: reg.studentNameSnapshot || student.fullName || 'Sinh viên',
        studentClassSnapshot: reg.studentClassSnapshot || student.studentProfile?.className || student.className || '—',
        department: reg.department || topic.department || student.department || student.studentProfile?.major || '',
        approvedTitleSnapshot:
            reg.approvedTitleSnapshot
            || reg.adjustedTitle
            || reg.currentBM02Submission?.bm02ProposedTitle
            || reg.bm01ApprovedTitleSnapshot
            || topic.title
            || '—',
        mentorNameSnapshot: reg.mentorNameSnapshot || formatAcademicName(mentor) || mentor.fullName || '—',
        registration: reg,
    };
}

function normalizeCandidateFromDecisionItem(item) {
    if (!item) return null;
    const registrationId = Number(item.registrationId ?? item.registration?.id);
    if (!Number.isInteger(registrationId) || registrationId <= 0) return null;

    const reg = item.registration || {};
    const student = reg.student || {};
    const topic = reg.topic || {};
    const mentor = topic.mentor || {};

    return {
        registrationId,
        studentCodeSnapshot: item.studentCodeSnapshot || student.code || '—',
        studentNameSnapshot: item.studentNameSnapshot || student.fullName || 'Sinh viên',
        studentClassSnapshot: student.studentProfile?.className || student.className || '—',
        department: item.department || reg.department || topic.department || student.department || student.studentProfile?.major || '',
        approvedTitleSnapshot: item.approvedTitleSnapshot || reg.adjustedTitle || topic.title || '—',
        mentorNameSnapshot: item.mentorNameSnapshot || formatAcademicName(mentor) || mentor.fullName || '—',
        registration: reg,
    };
}

function buildDefaultDecisionNumber(semester) {
    const rawCode = String(semester?.code || '').trim().toUpperCase().replace(/[^A-Z0-9-]+/g, '');
    const codePart = rawCode || dayjs().format('YYYYMM');
    return `QĐ-${codePart}-01/VCNS`;
}

const EMPTY_ARRAY = [];

/**
 * TopicDecisionEditorModal
 * Modal 2 cột Lập Quyết định giao đề tài mới hoặc Chỉnh sửa bản nháp với Live Preview A4.
 * Thiết kế Minimalism & Swiss Style, tuân thủ AGENTS.md Rule 2.4 & 2.6.
 */
export default function TopicDecisionEditorModal({
    open,
    semester = null,
    candidates = EMPTY_ARRAY,
    initialSelectedIds = EMPTY_ARRAY,
    draftDecision = null,
    currentUser = null,
    onClose,
    onSuccess,
}) {
    const [form] = Form.useForm();
    const [selectedIds, setSelectedIds] = useState([]);
    const [searchText, setSearchText] = useState('');
    const [departmentFilter, setDepartmentFilter] = useState('ALL');
    const [savingAction, setSavingAction] = useState(null);
    const [compactTab, setCompactTab] = useState('preview');
    const [uploadedAsset, setUploadedAsset] = useState({ assetId: null, fileName: '' });
    const [uploadingPdf, setUploadingPdf] = useState(false);
    const [scanPreview, setScanPreview] = useState({ open: false, url: '', title: '' });
    const { isCompact } = useMobileViewport();

    const createMutation = useCreateTopicDecisionMutation();
    const updateDraftMutation = useUpdateDraftTopicDecisionMutation();
    const publishMutation = usePublishTopicDecisionMutation();

    const isEditingDraft = Boolean(draftDecision?.id);
    const effectiveSemester = useMemo(
        () => draftDecision?.semester || semester || null,
        [draftDecision?.semester, semester],
    );

    // Hợp nhất danh sách sinh viên từ bản nháp hiện tại và danh sách candidates mới
    const mergedCandidates = useMemo(() => {
        const map = new Map();
        const draftItems = Array.isArray(draftDecision?.items) ? draftDecision.items : [];
        for (const item of draftItems) {
            const normalized = normalizeCandidateFromDecisionItem(item);
            if (normalized) {
                map.set(normalized.registrationId, normalized);
            }
        }
        for (const cand of Array.isArray(candidates) ? candidates : []) {
            const normalized = normalizeCandidateFromRegistration(cand);
            if (normalized && !map.has(normalized.registrationId)) {
                map.set(normalized.registrationId, normalized);
            }
        }
        return Array.from(map.values()).sort((a, b) =>
            String(a.studentCodeSnapshot).localeCompare(String(b.studentCodeSnapshot)),
        );
    }, [candidates, draftDecision]);

    const initializedKeyRef = useRef(null);

    useEffect(() => {
        if (!open) {
            initializedKeyRef.current = null;
            return;
        }

        const initKey = `${draftDecision?.id ?? 'new'}:${semester?.id ?? ''}`;
        if (initializedKeyRef.current === initKey) {
            return;
        }
        initializedKeyRef.current = initKey;

        setSearchText('');
        setDepartmentFilter('ALL');
        setSavingAction(null);
        setCompactTab('preview');
        setScanPreview({ open: false, url: '', title: '' });

        if (draftDecision?.id) {
            form.setFieldsValue({
                decisionNumber: draftDecision.decisionNumber || '',
                decisionDate: draftDecision.decisionDate ? dayjs(draftDecision.decisionDate) : dayjs(),
                signerTitle: draftDecision.signerTitle || 'HIỆU TRƯỞNG',
                signerName: draftDecision.signerName || '',
                fileUrl: draftDecision.fileUrl || '',
            });
            setUploadedAsset({
                assetId: draftDecision.assetId || draftDecision.asset?.id || null,
                fileName: draftDecision.fileName || draftDecision.asset?.originalName || '',
            });
            const draftIds = (draftDecision.items || [])
                .map((item) => Number(item.registrationId ?? item.registration?.id))
                .filter((id) => Number.isInteger(id) && id > 0);
            setSelectedIds(draftIds);
        } else {
            form.setFieldsValue({
                decisionNumber: buildDefaultDecisionNumber(semester),
                decisionDate: dayjs(),
                signerTitle: 'HIỆU TRƯỞNG',
                signerName: '',
                fileUrl: '',
            });
            setUploadedAsset({ assetId: null, fileName: '' });
            const normalizedInitial = (Array.isArray(initialSelectedIds) ? initialSelectedIds : [])
                .map((id) => Number(id))
                .filter((id) => Number.isInteger(id) && id > 0);
            if (normalizedInitial.length > 0) {
                setSelectedIds(normalizedInitial);
            } else {
                setSelectedIds(mergedCandidates.map((c) => c.registrationId));
            }
        }
    }, [open, draftDecision, semester, initialSelectedIds, mergedCandidates, form]);

    const watchedNumber = Form.useWatch('decisionNumber', form);
    const watchedDate = Form.useWatch('decisionDate', form);
    const watchedSignerTitle = Form.useWatch('signerTitle', form);
    const watchedSignerName = Form.useWatch('signerName', form);
    const watchedFileUrl = Form.useWatch('fileUrl', form);

    const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

    const selectedItems = useMemo(
        () => mergedCandidates.filter((item) => selectedSet.has(item.registrationId)),
        [mergedCandidates, selectedSet],
    );

    const departmentOptions = useMemo(() => {
        const unique = new Set();
        for (const item of mergedCandidates) {
            if (item.department) unique.add(item.department);
        }
        return [
            { value: 'ALL', label: 'Tất cả chương trình / ngành' },
            ...Array.from(unique).sort((a, b) => a.localeCompare(b, 'vi')).map((dept) => ({
                value: dept,
                label: dept,
            })),
        ];
    }, [mergedCandidates]);

    const filteredCandidates = useMemo(() => {
        const keyword = searchText.trim().toLowerCase();
        return mergedCandidates.filter((item) => {
            if (departmentFilter !== 'ALL' && item.department !== departmentFilter) {
                return false;
            }
            if (!keyword) return true;
            return (
                String(item.studentCodeSnapshot).toLowerCase().includes(keyword)
                || String(item.studentNameSnapshot).toLowerCase().includes(keyword)
                || String(item.approvedTitleSnapshot).toLowerCase().includes(keyword)
                || String(item.mentorNameSnapshot).toLowerCase().includes(keyword)
                || String(item.department || '').toLowerCase().includes(keyword)
            );
        });
    }, [mergedCandidates, searchText, departmentFilter]);

    const previewDecision = useMemo(() => ({
        id: draftDecision?.id || null,
        decisionNumber: watchedNumber || '',
        decisionDate: watchedDate ? watchedDate.toISOString() : new Date().toISOString(),
        signerTitle: watchedSignerTitle || 'HIỆU TRƯỞNG',
        signerName: watchedSignerName || '',
        status: 'DRAFT',
        fileUrl: watchedFileUrl || null,
        assetId: uploadedAsset.assetId || null,
        fileName: uploadedAsset.fileName || null,
        semester: {
            id: effectiveSemester?.id || null,
            name: effectiveSemester?.name || 'Học kỳ hiện tại',
            code: effectiveSemester?.code || '',
        },
        issuedBy: draftDecision?.issuedBy || currentUser || null,
        items: selectedItems,
        appendices: draftDecision?.appendices || [],
    }), [
        draftDecision,
        watchedNumber,
        watchedDate,
        watchedSignerTitle,
        watchedSignerName,
        watchedFileUrl,
        uploadedAsset,
        effectiveSemester,
        currentUser,
        selectedItems,
    ]);

    const handleExportExcel = () => {
        const sourceItems = departmentFilter === 'ALL'
            ? selectedItems
            : selectedItems.filter((item) => item.department === departmentFilter);
        if (sourceItems.length === 0) {
            message.warning('Không có sinh viên nào được chọn để xuất Excel.');
            return;
        }
        try {
            const rows = sourceItems.map((item, idx) => ({
                STT: idx + 1,
                MSSV: item.studentCodeSnapshot === '—' ? '' : item.studentCodeSnapshot,
                'Họ và tên': item.studentNameSnapshot || '',
                Lớp: item.studentClassSnapshot === '—' ? '' : item.studentClassSnapshot,
                'Chương trình / Ngành': item.department || '',
                'Tên đề tài chính thức': item.approvedTitleSnapshot === '—' ? '' : item.approvedTitleSnapshot,
                'Giảng viên hướng dẫn': item.mentorNameSnapshot === '—' ? '' : item.mentorNameSnapshot,
            }));
            const worksheet = XLSX.utils.json_to_sheet(rows.map((r) => sanitizeExcelRow(r)));
            worksheet['!cols'] = [
                { wch: 6 },
                { wch: 15 },
                { wch: 26 },
                { wch: 14 },
                { wch: 28 },
                { wch: 52 },
                { wch: 26 },
            ];
            const workbook = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(workbook, worksheet, 'DanhSachDeTai');
            const safeNumber = String(watchedNumber || effectiveSemester?.code || 'GiaoDeTai')
                .replace(/[^a-zA-Z0-9-_]+/g, '_')
                .replace(/^_+|_+$/g, '');
            const deptSuffix = departmentFilter !== 'ALL'
                ? `_${String(departmentFilter).replace(/[^a-zA-Z0-9-_]+/g, '_').replace(/^_+|_+$/g, '')}`
                : '';
            XLSX.writeFile(workbook, `DanhSachGiaoDeTai_${safeNumber || 'DATN'}${deptSuffix}.xlsx`);
            message.success(`Đã xuất danh sách ${sourceItems.length} sinh viên ra tệp Excel.`);
        } catch (error) {
            message.error(error?.message || 'Không thể xuất danh sách Excel.');
        }
    };

    const handleUploadSignedPdf = async (file) => {
        const isPdf = file.type === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf');
        if (!isPdf) {
            message.error('Chỉ chấp nhận tệp PDF bản scan đã ký đóng dấu.');
            return false;
        }
        try {
            setUploadingPdf(true);
            const uploaded = await uploadGovernedAsset({
                file,
                documentType: 'ASSIGNMENT_DECISION',
                resourceContext: {
                    semesterId: effectiveSemester?.id || undefined,
                    topicDecisionId: draftDecision?.id || undefined,
                },
            });
            const assetId = uploaded?.asset?.id || uploaded?.id;
            if (!assetId) {
                throw new Error('Không nhận được mã tài sản sau khi tải lên.');
            }
            setUploadedAsset({
                assetId,
                fileName: uploaded?.asset?.originalName || file.name || 'ban-scan-quyet-dinh.pdf',
            });
            message.success('Đã tải lên bản scan PDF thành công.');
        } catch (error) {
            message.error(error?.message || 'Không thể tải lên bản scan PDF.');
        } finally {
            setUploadingPdf(false);
        }
        return false;
    };

    const handlePreviewSignedPdf = async () => {
        if (!uploadedAsset.assetId) return;
        try {
            const url = await resolveGovernedAssetUrl({ assetId: uploadedAsset.assetId, inline: true });
            if (!url) {
                message.error('Không thể lấy đường dẫn xem bản scan PDF.');
                return;
            }
            setScanPreview({
                open: true,
                url,
                title: `Bản scan Quyết định ${watchedNumber || ''}`.trim(),
            });
        } catch (error) {
            message.error(error?.message || 'Không thể mở bản scan PDF.');
        }
    };

    const toggleCandidate = (registrationId) => {
        setSelectedIds((prev) => (
            prev.includes(registrationId)
                ? prev.filter((id) => id !== registrationId)
                : [...prev, registrationId]
        ));
    };

    const handleSelectAllFiltered = () => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            for (const item of filteredCandidates) {
                next.add(item.registrationId);
            }
            return Array.from(next);
        });
    };

    const handleClearAllFiltered = () => {
        const filteredSet = new Set(filteredCandidates.map((item) => item.registrationId));
        setSelectedIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    };

    const submitDecision = async ({ publishImmediately = false }) => {
        let values;
        try {
            values = await form.validateFields();
        } catch {
            return;
        }

        if (selectedIds.length === 0) {
            message.warning('Vui lòng chọn ít nhất một sinh viên đưa vào Quyết định giao đề tài.');
            return;
        }

        const semesterId = effectiveSemester?.id;
        if (!isEditingDraft && !semesterId) {
            message.error('Không xác định được học kỳ để lập Quyết định.');
            return;
        }

        const payload = {
            decisionNumber: values.decisionNumber.trim(),
            decisionDate: values.decisionDate ? values.decisionDate.toISOString() : new Date().toISOString(),
            signerTitle: values.signerTitle || 'HIỆU TRƯỞNG',
            signerName: values.signerName?.trim() || null,
            fileUrl: values.fileUrl?.trim() || null,
            assetId: uploadedAsset.assetId || null,
            fileName: uploadedAsset.fileName || null,
            registrationIds: selectedIds,
        };

        try {
            setSavingAction(publishImmediately ? 'publish' : 'draft');

            let savedDecision;
            if (isEditingDraft) {
                savedDecision = await updateDraftMutation.mutateAsync({
                    decisionId: draftDecision.id,
                    ...payload,
                });
            } else {
                savedDecision = await createMutation.mutateAsync({
                    semesterId,
                    ...payload,
                });
            }

            if (publishImmediately) {
                const publishedDecision = await publishMutation.mutateAsync({
                    decisionId: savedDecision.id,
                    fileUrl: payload.fileUrl,
                    assetId: payload.assetId,
                    fileName: payload.fileName,
                    signerTitle: payload.signerTitle,
                    signerName: payload.signerName,
                });
                message.success('Đã lưu và ban hành Quyết định giao đề tài thành công.');
                onSuccess?.(publishedDecision, { published: true });
            } else {
                message.success(
                    isEditingDraft
                        ? 'Đã cập nhật bản nháp Quyết định giao đề tài.'
                        : 'Đã lưu bản nháp Quyết định giao đề tài.',
                );
                onSuccess?.(savedDecision, { published: false });
            }

            onClose?.();
        } catch (error) {
            message.error(error?.message || 'Không thể lưu Quyết định giao đề tài.');
        } finally {
            setSavingAction(null);
        }
    };

    const isBusy = savingAction !== null
        || uploadingPdf
        || createMutation.isPending
        || updateDraftMutation.isPending
        || publishMutation.isPending;

    const previewPane = (
        <ResponsiveA4Preview
            maxScale={isCompact ? 0.95 : 0.85}
            minHeight={isCompact ? '52vh' : '66vh'}
            maxHeight={isCompact ? '68vh' : '78vh'}
            className="flex-1"
        >
            <TopicAssignmentDecisionPrintSheet decision={previewDecision} />
        </ResponsiveA4Preview>
    );

    const editorPane = (
        <div className="flex flex-col gap-4">
            <div className="rounded-xl border border-[#E4E5E7] bg-white p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-3">
                    Thông tin văn bản
                </div>
                <Form form={form} layout="vertical" requiredMark="optional">
                    <Form.Item
                        name="decisionNumber"
                        label={<span className="font-medium text-[#1E293B]">Số Quyết định</span>}
                        rules={[
                            { required: true, message: 'Vui lòng nhập số Quyết định!' },
                            {
                                validator: (_, value) => (
                                    value && value.trim()
                                        ? Promise.resolve()
                                        : Promise.reject(new Error('Số Quyết định không được để trống!'))
                                ),
                            },
                        ]}
                        className="mb-3"
                    >
                        <Input
                            placeholder="Ví dụ: QĐ-HK22526-01/VCNS"
                            maxLength={80}
                            disabled={isBusy}
                        />
                    </Form.Item>

                    <Form.Item
                        name="decisionDate"
                        label={<span className="font-medium text-[#1E293B]">Ngày ký Quyết định</span>}
                        rules={[{ required: true, message: 'Vui lòng chọn ngày ký!' }]}
                        className="mb-3"
                    >
                        <DatePicker
                            format="DD/MM/YYYY"
                            className="w-full"
                            allowClear={false}
                            disabled={isBusy}
                        />
                    </Form.Item>

                    <Form.Item
                        name="signerTitle"
                        label={<span className="font-medium text-[#1E293B]">Chức danh người ký</span>}
                        rules={[{ required: true, message: 'Vui lòng chọn chức danh người ký!' }]}
                        className="mb-3"
                    >
                        <Select
                            options={SIGNER_TITLE_OPTIONS}
                            disabled={isBusy}
                        />
                    </Form.Item>

                    <Form.Item
                        name="signerName"
                        label={<span className="font-medium text-[#1E293B]">Họ tên người ký (Hiệu trưởng / Phó Hiệu trưởng)</span>}
                        className="mb-3"
                    >
                        <Input
                            placeholder="Ví dụ: TS. Nguyễn Văn A"
                            maxLength={120}
                            disabled={isBusy}
                        />
                    </Form.Item>

                    <div className="mb-3 rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-3 space-y-2">
                        <div className="text-xs font-medium text-[#1E293B]">
                            Bản scan PDF đã ký đóng dấu (tùy chọn)
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <Upload
                                accept=".pdf,application/pdf"
                                showUploadList={false}
                                beforeUpload={handleUploadSignedPdf}
                                disabled={isBusy}
                            >
                                <Button
                                    size="small"
                                    icon={<UploadOutlined />}
                                    loading={uploadingPdf}
                                    disabled={isBusy}
                                >
                                    {uploadedAsset.assetId ? 'Thay bản scan PDF' : 'Tải bản scan PDF'}
                                </Button>
                            </Upload>
                            {uploadedAsset.assetId && (
                                <>
                                    <Button
                                        size="small"
                                        icon={<EyeOutlined />}
                                        onClick={handlePreviewSignedPdf}
                                        disabled={isBusy}
                                    >
                                        Xem bản scan
                                    </Button>
                                    <Button
                                        size="small"
                                        danger
                                        icon={<DeleteOutlined />}
                                        onClick={() => setUploadedAsset({ assetId: null, fileName: '' })}
                                        disabled={isBusy}
                                    >
                                        Gỡ tệp
                                    </Button>
                                </>
                            )}
                        </div>
                        {uploadedAsset.assetId && (
                            <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 font-medium truncate">
                                <FilePdfOutlined />
                                <span className="truncate">{uploadedAsset.fileName || 'Đã đính kèm bản scan PDF'}</span>
                            </div>
                        )}
                    </div>

                    <Form.Item
                        name="fileUrl"
                        label={<span className="font-medium text-[#1E293B]">Đường dẫn bản scan ngoài (tùy chọn)</span>}
                        className="mb-0"
                    >
                        <Input
                            placeholder="https://... (nếu lưu trữ ngoài hệ thống)"
                            maxLength={500}
                            disabled={isBusy}
                        />
                    </Form.Item>
                </Form>
            </div>

            {/* Danh sách sinh viên trong quyết định */}
            <div className="rounded-xl border border-[#E4E5E7] bg-white p-4 flex-1 flex flex-col min-h-[260px] max-h-[360px]">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
                        <TeamOutlined />
                        <span>Danh sách sinh viên</span>
                    </div>
                    <span className="text-xs font-semibold text-[#2563EB]">
                        Đã chọn {selectedIds.length}/{mergedCandidates.length}
                    </span>
                </div>

                <div className="flex items-center gap-2 mb-2">
                    <Select
                        size={isCompact ? 'middle' : 'small'}
                        value={departmentFilter}
                        onChange={setDepartmentFilter}
                        options={departmentOptions}
                        disabled={isBusy}
                        className="flex-1 min-w-0"
                    />
                    <Button
                        size={isCompact ? 'middle' : 'small'}
                        icon={<DownloadOutlined />}
                        onClick={handleExportExcel}
                        disabled={isBusy || selectedIds.length === 0}
                        className="shrink-0 cursor-pointer"
                    >
                        Xuất Excel
                    </Button>
                </div>

                <div className="flex items-center gap-2 mb-2.5">
                    <Input
                        size={isCompact ? 'middle' : 'small'}
                        prefix={<SearchOutlined className="text-slate-400" />}
                        placeholder="Tìm MSSV, họ tên, đề tài..."
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        allowClear
                        disabled={isBusy}
                    />
                    <Button
                        size={isCompact ? 'middle' : 'small'}
                        icon={<CheckSquareOutlined />}
                        onClick={
                            filteredCandidates.every((c) => selectedSet.has(c.registrationId))
                            && filteredCandidates.length > 0
                                ? handleClearAllFiltered
                                : handleSelectAllFiltered
                        }
                        disabled={isBusy || filteredCandidates.length === 0}
                        className="shrink-0 cursor-pointer min-h-[40px] sm:min-h-0"
                    >
                        {filteredCandidates.every((c) => selectedSet.has(c.registrationId))
                        && filteredCandidates.length > 0
                            ? 'Bỏ chọn'
                            : 'Chọn hết'}
                    </Button>
                </div>

                <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                    {filteredCandidates.length === 0 ? (
                        <div className="py-6">
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description="Không có sinh viên phù hợp"
                            />
                        </div>
                    ) : (
                        filteredCandidates.map((item) => {
                            const checked = selectedSet.has(item.registrationId);
                            return (
                                <label
                                    key={item.registrationId}
                                    className={`flex items-start gap-2.5 rounded-lg border px-2.5 py-2 cursor-pointer transition-colors ${
                                        checked
                                            ? 'border-[#2563EB]/40 bg-blue-50/50'
                                            : 'border-[#E4E5E7] bg-white hover:bg-[#F8FAFC]'
                                    }`}
                                >
                                    <Checkbox
                                        checked={checked}
                                        disabled={isBusy}
                                        onChange={() => toggleCandidate(item.registrationId)}
                                        className="mt-0.5"
                                    />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center justify-between gap-1.5">
                                            <span className="font-semibold text-xs text-[#1E293B] truncate">
                                                {item.studentNameSnapshot}
                                            </span>
                                            <span className="font-mono text-[11px] text-slate-500 shrink-0">
                                                {item.studentCodeSnapshot}
                                            </span>
                                        </div>
                                        <div className="text-[11px] text-[#334155] line-clamp-2 mt-0.5 leading-snug">
                                            {item.approvedTitleSnapshot}
                                        </div>
                                        <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                                            GVHD: {item.mentorNameSnapshot}
                                        </div>
                                    </div>
                                </label>
                            );
                        })
                    )}
                </div>
            </div>

            {/* Cụm nút hành động */}
            <div className="space-y-2">
                <Popconfirm
                    title="Lưu và ban hành Quyết định ngay?"
                    description="Hệ thống sẽ chính thức ban hành Quyết định, gửi thông báo tới tất cả sinh viên & GVHD và kích hoạt thời hạn 07 ngày điều chỉnh tên đề tài."
                    okText="Ban hành ngay"
                    cancelText="Hủy"
                    okButtonProps={{
                        style: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
                    }}
                    onConfirm={() => submitDecision({ publishImmediately: true })}
                >
                    <Button
                        block
                        type="primary"
                        size="large"
                        icon={<SendOutlined />}
                        loading={savingAction === 'publish'}
                        disabled={isBusy || selectedIds.length === 0}
                        style={{ backgroundColor: '#2563EB', borderColor: '#2563EB' }}
                        className="cursor-pointer font-semibold"
                    >
                        Lưu và Ban hành ngay
                    </Button>
                </Popconfirm>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Button
                        size="large"
                        icon={<SaveOutlined />}
                        loading={savingAction === 'draft'}
                        disabled={isBusy || selectedIds.length === 0}
                        onClick={() => submitDecision({ publishImmediately: false })}
                        className="cursor-pointer font-medium text-[#1E293B] border-[#CBD5E1]"
                    >
                        Lưu bản nháp
                    </Button>
                    <Button
                        size="large"
                        icon={<CloseOutlined />}
                        disabled={isBusy}
                        onClick={onClose}
                        className="cursor-pointer text-[#334155]"
                    >
                        Hủy bỏ
                    </Button>
                </div>
            </div>
        </div>
    );

    return (
        <>
        <Modal
            open={open}
            onCancel={isBusy ? undefined : onClose}
            width={isCompact ? 'calc(100vw - 16px)' : 1180}
            centered
            destroyOnHidden
            footer={null}
            title={(
                <div className="flex items-center justify-between gap-2 sm:gap-3 pr-8">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white">
                            <FileAddOutlined className="text-sm" />
                        </span>
                        <div className="min-w-0">
                            <div className="font-semibold text-[#1E293B] text-sm sm:text-base leading-tight truncate">
                                {isEditingDraft
                                    ? 'Chỉnh sửa bản nháp Quyết định giao đề tài'
                                    : 'Lập Quyết định giao đề tài Đồ án tốt nghiệp'}
                            </div>
                            <div className="text-xs font-normal text-[#334155] mt-0.5 truncate">
                                {effectiveSemester?.name
                                    ? `Học kỳ: ${effectiveSemester.name} — Bản xem trước A4 tự động cập nhật`
                                    : 'Bản xem trước A4 tự động cập nhật theo thông tin soạn thảo'}
                            </div>
                        </div>
                    </div>
                    <Tag color="blue" className="m-0 font-semibold text-xs shrink-0">
                        {selectedIds.length} sinh viên
                    </Tag>
                </div>
            )}
            styles={{
                body: {
                    padding: isCompact ? '10px 12px 14px' : '16px 20px 20px',
                },
            }}
        >
            {isCompact ? (
                <Tabs
                    activeKey={compactTab}
                    onChange={setCompactTab}
                    items={[
                        {
                            key: 'preview',
                            forceRender: true,
                            label: (
                                <span className="inline-flex items-center gap-1.5">
                                    <FileTextOutlined />
                                    <span>Bản xem A4</span>
                                </span>
                            ),
                            children: previewPane,
                        },
                        {
                            key: 'editor',
                            forceRender: true,
                            label: (
                                <span className="inline-flex items-center gap-1.5">
                                    <TeamOutlined />
                                    <span>Danh sách &amp; Ký ban hành</span>
                                </span>
                            ),
                            children: editorPane,
                        },
                    ]}
                />
            ) : (
                <div className="flex flex-col lg:flex-row gap-5 items-stretch">
                    {/* Cột trái: Live Preview bản in A4 */}
                    <div className="flex-1 min-w-0 flex flex-col">
                        {previewPane}
                    </div>

                    {/* Cột phải: Form cấu hình & Danh sách sinh viên */}
                    <div className="w-full lg:w-[380px] shrink-0 flex flex-col">
                        {editorPane}
                    </div>
                </div>
            )}
        </Modal>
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
        </>
    );
}
