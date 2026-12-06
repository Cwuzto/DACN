import { useMemo, useState } from 'react';
import {
    Alert,
    Button,
    Form,
    List,
    Modal,
    Popconfirm,
    Space,
    Tag,
    message,
} from 'antd';
import {
    EyeOutlined,
    FileAddOutlined,
    FileTextOutlined,
    LinkOutlined,
    SaveOutlined,
    SendOutlined,
} from '@ant-design/icons';
import LinkManager from './LinkManager';
import TemplateManager from './TemplateManager';
import { getPortalEmptyState, selectEditableRevision } from './portalContentUtils';
import PdfPreviewModal from '../../../components/common/PdfPreviewModal';
import QueryPanel from '../../../components/common/QueryPanel';
import { usePortalMutation, usePortalResources } from '../../../queries/portalQueries';

const initialPayload = (type) => {
    if (type === 'TEMPLATE') {
        return { version: '1.0', sortOrder: 0 };
    }
    if (type === 'LINK') {
        return { group: 'QUICK_LINK', sortOrder: 0 };
    }
    return {};
};

const LINK_GROUP_LABELS = {
    QUICK_LINK: 'Liên kết nhanh',
    LEGAL: 'Pháp lý & Quy chế',
    SOCIAL: 'Mạng xã hội (Cũ)',
};

/**
 * PortalResourceListTab - Manage TEMPLATE (offline starter docs) and LINK (footer links) resources.
 */
export default function PortalResourceListTab({ scope, activeType, canManage = true }) {
    const resourcesQuery = usePortalResources(scope, activeType);
    const portalMutation = usePortalMutation(scope);
    const resources = resourcesQuery.data || [];
    const emptyState = useMemo(() => getPortalEmptyState(activeType), [activeType]);

    const [saving, setSaving] = useState(false);
    const [editorOpen, setEditorOpen] = useState(false);
    const [editing, setEditing] = useState(null);
    const [previewUrl, setPreviewUrl] = useState(null);
    const [form] = Form.useForm();
    const watchedFileUrl = Form.useWatch('fileUrl', form);

    const openEditor = (resource) => {
        const revision = selectEditableRevision(resource);
        const payload = revision?.payload || {};
        setEditing({ resource, revision });
        form.resetFields();
        form.setFieldsValue({ ...initialPayload(activeType), ...payload });
        setEditorOpen(true);
    };

    const createAndEdit = async () => {
        try {
            const response = await portalMutation.mutateAsync({
                action: 'createResource',
                args: [activeType],
            });
            openEditor(response.data);
        } catch (error) {
            message.error(error?.message || 'Không thể tạo nội dung Portal.');
        }
    };

    const saveDraft = async ({ closeAfterPublish = false } = {}) => {
        try {
            const values = await form.validateFields();
            setSaving(true);
            const response = await portalMutation.mutateAsync({
                action: 'createDraft',
                args: [activeType, editing.resource.id, values],
            });
            const savedRevision = response.data;
            setEditing((current) => ({ ...current, revision: savedRevision }));

            if (closeAfterPublish && savedRevision?.id) {
                await portalMutation.mutateAsync({
                    action: 'publishDraft',
                    args: [activeType, editing.resource.id, savedRevision.id],
                });
                message.success('Đã lưu và công bố lên Portal công khai.');
                setEditorOpen(false);
            } else {
                message.success('Đã lưu bản nháp. Bạn có thể xem trước hoặc công bố khi sẵn sàng.');
            }
        } catch (error) {
            if (error?.errorFields) return;
            message.error(error?.message || 'Không thể lưu nội dung Portal.');
        } finally {
            setSaving(false);
        }
    };

    const archive = async (resource) => {
        try {
            await portalMutation.mutateAsync({
                action: 'archive',
                args: [activeType, resource.id],
            });
            message.success('Đã ẩn nội dung khỏi Portal công khai.');
        } catch (error) {
            message.error(error?.message || 'Không thể ẩn nội dung.');
        }
    };

    const isTemplateTab = activeType === 'TEMPLATE';

    return (
        <div className="space-y-4">
            {/* Contextual Guidance + Add CTA */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-base font-bold text-slate-900">
                        {isTemplateTab ? 'Tài liệu & Hướng dẫn tải về' : 'Liên kết nhanh & Quy chế chân trang'}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                        {isTemplateTab
                            ? 'Đăng tải các tệp Word/PDF tải về trên trang chủ Portal (Đề cương BM01, Quyển báo cáo mẫu, Slide, Quy chế).'
                            : 'Quản lý danh sách liên kết nhanh và văn bản quy chế hiển thị ở Footer Cổng thông tin.'}
                    </p>
                </div>

                {canManage && (
                    <Button type="primary" icon={<FileAddOutlined />} onClick={createAndEdit}>
                        {isTemplateTab ? 'Thêm tài liệu mới' : 'Thêm liên kết mới'}
                    </Button>
                )}
            </div>

            {isTemplateTab && (
                <Alert
                    type="info"
                    showIcon
                    className="rounded-xl border-teal-200/80 bg-teal-50/60"
                    title={
                        <span className="text-xs sm:text-sm font-semibold text-slate-800">
                            Lưu ý về các biểu mẫu trực tuyến (BM02, BM02-A, BM03, BM04, BM05)
                        </span>
                    }
                    description={
                        <span className="text-xs text-slate-600">
                            Sinh viên và giảng viên thực hiện BM02–BM05 trực tiếp trên hệ thống sau khi đăng nhập. Tại đây chỉ cần công bố các tài liệu ngoại tuyến như <b>Mẫu Đề cương BM01</b>, <b>Quyển báo cáo Word mẫu</b>, <b>Slide bảo vệ</b> hoặc <b>Quy chế ĐATN</b>.
                        </span>
                    }
                />
            )}

            <QueryPanel
                query={resourcesQuery}
                empty={resources.length === 0}
                emptyDescription={
                    <span>
                        <b>{emptyState.title}</b>
                        <br />
                        {emptyState.description}
                    </span>
                }
            >
                <List
                    dataSource={resources}
                    renderItem={(resource) => {
                        const revision = selectEditableRevision(resource);
                        const payload = revision?.payload || {};
                        const publicRevision = resource.revisions?.find(
                            (item) => item.status === 'PUBLISHED'
                        );

                        const itemTitle = isTemplateTab ? (
                            <Space size="small" wrap>
                                {payload.code && <Tag color="blue" className="font-semibold m-0">{payload.code}</Tag>}
                                <span className="font-medium text-slate-900">{payload.title || 'Tài liệu chưa đặt tên'}</span>
                                {payload.version && <Tag className="text-xs m-0">v{payload.version}</Tag>}
                            </Space>
                        ) : (
                            <Space size="small" wrap>
                                {payload.group && (
                                    <Tag color="cyan" className="m-0">
                                        {LINK_GROUP_LABELS[payload.group] || payload.group}
                                    </Tag>
                                )}
                                <span className="font-medium text-slate-900">{payload.label || 'Liên kết'}</span>
                            </Space>
                        );

                        const extraMeta = isTemplateTab
                            ? payload.fileName && (
                                <span className="text-xs text-slate-500 inline-flex items-center gap-1">
                                    <FileTextOutlined /> {payload.fileName}
                                </span>
                            )
                            : payload.href && (
                                <span className="text-xs text-slate-400 font-mono inline-flex items-center gap-1 truncate max-w-sm">
                                    <LinkOutlined /> {payload.href}
                                </span>
                            );

                        return (
                            <List.Item
                                className="hover:bg-slate-50/80 transition-colors rounded-lg px-3 flex-wrap gap-2"
                                actions={
                                    canManage
                                        ? [
                                            <Button
                                                key="edit"
                                                type="link"
                                                onClick={() => openEditor(resource)}
                                            >
                                                Biên tập
                                            </Button>,
                                            <Popconfirm
                                                key="archive"
                                                title="Ẩn nội dung này khỏi Portal?"
                                                description="Nội dung vẫn được lưu trong hệ thống nhưng không hiển thị trên trang chủ."
                                                onConfirm={() => archive(resource)}
                                                okText="Ẩn"
                                                cancelText="Hủy"
                                            >
                                                <Button type="link" danger>
                                                    Ẩn
                                                </Button>
                                            </Popconfirm>,
                                        ]
                                        : []
                                }
                            >
                                <List.Item.Meta
                                    title={itemTitle}
                                    description={
                                        <Space size="small" wrap className="mt-1">
                                            <Tag color={publicRevision ? 'green' : 'default'} className="m-0">
                                                {publicRevision ? 'Đang công bố' : 'Bản nháp'}
                                            </Tag>
                                            {revision?.status === 'DRAFT' && publicRevision && (
                                                <Tag color="gold" className="m-0">Có bản nháp mới</Tag>
                                            )}
                                            {extraMeta}
                                        </Space>
                                    }
                                />
                            </List.Item>
                        );
                    }}
                />
            </QueryPanel>

            <Modal
                open={editorOpen}
                title={isTemplateTab ? 'Biên tập Tài liệu tải về Portal' : 'Biên tập Liên kết Chân trang'}
                onCancel={() => setEditorOpen(false)}
                width={isTemplateTab ? 720 : 620}
                centered
                destroyOnHidden
                footer={
                    <div className="flex flex-wrap justify-between items-center gap-2 pt-2">
                        <div>
                            {isTemplateTab && watchedFileUrl && (
                                <Button
                                    icon={<EyeOutlined />}
                                    onClick={() => setPreviewUrl(watchedFileUrl)}
                                >
                                    Xem trước tệp
                                </Button>
                            )}
                        </div>
                        <Space>
                            <Button onClick={() => setEditorOpen(false)}>Đóng</Button>
                            <Button
                                icon={<SaveOutlined />}
                                loading={saving}
                                onClick={() => saveDraft({ closeAfterPublish: false })}
                            >
                                Lưu nháp
                            </Button>
                            <Button
                                type="primary"
                                icon={<SendOutlined />}
                                loading={saving}
                                onClick={() => saveDraft({ closeAfterPublish: true })}
                            >
                                Lưu và xuất bản
                            </Button>
                        </Space>
                    </div>
                }
            >
                <div className="py-2">
                    {isTemplateTab ? <TemplateManager form={form} /> : <LinkManager form={form} />}
                </div>
            </Modal>

            <PdfPreviewModal
                open={Boolean(previewUrl)}
                fileUrl={previewUrl}
                title="Xem trước Tài liệu Portal"
                onClose={() => setPreviewUrl(null)}
            />
        </div>
    );
}

