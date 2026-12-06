import { useEffect, useState } from 'react';
import { Alert, Button, Form, Space, Spin, Tag, message } from 'antd';
import {
    CheckCircleOutlined,
    SaveOutlined,
    SendOutlined,
    UndoOutlined,
} from '@ant-design/icons';
import ConfigurationForm from './ConfigurationForm';
import PortalLivePreview from './PortalLivePreview';
import { selectEditableRevision } from './portalContentUtils';
import { usePortalMutation, usePortalResources } from '../../../queries/portalQueries';
import { DEFAULT_CONFIGURATION, mergePortalConfiguration } from '../../../utils/portalContent';

const normalizeConfigurationValues = (values) => {
    if (Array.isArray(values?.roadmapStages)) {
        return {
            ...values,
            roadmapStages: values.roadmapStages.map((stage, index) => ({
                ...stage,
                stepNumber: index + 1,
                stepCode: stage?.stepCode || String(index + 1).padStart(2, '0'),
            })),
        };
    }
    return values;
};

/**
 * ConfigurationStudioTab - Direct split-screen editor for Portal appearance, sections, roadmap & footer contact.
 * Left pane renders ConfigurationForm; Right pane renders real-time PortalLivePreview.
 */
export default function ConfigurationStudioTab({ scope, canManage = true }) {
    const resourcesQuery = usePortalResources(scope, 'CONFIGURATION');

    if (resourcesQuery.isLoading) {
        return (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500">
                <Spin />
                <span className="text-sm">Đang tải cấu hình giao diện Portal...</span>
            </div>
        );
    }

    if (resourcesQuery.isError) {
        return (
            <Alert
                type="error"
                showIcon
                title="Không thể tải cấu hình Portal"
                description={resourcesQuery.error?.message || 'Vui lòng thử làm mới lại trang.'}
            />
        );
    }

    const resources = resourcesQuery.data || [];
    const resource = resources[0] || null;

    return <ConfigurationStudioEditor resource={resource} scope={scope} canManage={canManage} />;
}

function ConfigurationStudioEditor({ resource, scope, canManage }) {
    const portalMutation = usePortalMutation(scope);
    const [form] = Form.useForm();
    const [savingMode, setSavingMode] = useState(null);
    const [hydratedRevisionKey, setHydratedRevisionKey] = useState(null);

    const editableRevision = selectEditableRevision(resource);
    const publishedRevision = resource?.revisions?.find((item) => item.status === 'PUBLISHED') || null;
    const hasUnpublishedDraft = editableRevision?.status === 'DRAFT';

    useEffect(() => {
        const nextKey = editableRevision?.id
            ? `rev-${editableRevision.id}-${editableRevision.updatedAt || ''}`
            : resource?.id
              ? `res-${resource.id}`
              : 'default';
        if (hydratedRevisionKey === nextKey) return;

        const payload = mergePortalConfiguration(
            editableRevision?.payload || publishedRevision?.payload || DEFAULT_CONFIGURATION
        );
        form.setFieldsValue(payload);
        setHydratedRevisionKey(nextKey);
    }, [resource?.id, editableRevision, publishedRevision, hydratedRevisionKey, form]);

    const handleResetToSaved = () => {
        const payload = mergePortalConfiguration(
            editableRevision?.payload || publishedRevision?.payload || DEFAULT_CONFIGURATION
        );
        form.setFieldsValue(payload);
        message.info('Đã hoàn tác biểu mẫu theo phiên bản đã lưu gần nhất.');
    };

    const ensureResourceId = async () => {
        if (resource?.id) return resource.id;
        const created = await portalMutation.mutateAsync({
            action: 'createResource',
            args: ['CONFIGURATION'],
        });
        return created?.data?.id;
    };

    const handleSave = async ({ publishAfterSave = false } = {}) => {
        try {
            const values = await form.validateFields();
            const normalizedValues = normalizeConfigurationValues(values);
            setSavingMode(publishAfterSave ? 'publish' : 'draft');

            const resourceId = await ensureResourceId();
            if (!resourceId) {
                throw new Error('Không thể khởi tạo tài nguyên cấu hình Portal.');
            }

            const draftRes = await portalMutation.mutateAsync({
                action: 'createDraft',
                args: ['CONFIGURATION', resourceId, normalizedValues],
            });
            const revisionId = draftRes?.data?.id;

            if (publishAfterSave && revisionId) {
                await portalMutation.mutateAsync({
                    action: 'publishDraft',
                    args: ['CONFIGURATION', resourceId, revisionId],
                });
                message.success('Đã lưu và xuất bản giao diện Portal mới.');
            } else {
                message.success('Đã lưu bản nháp giao diện Portal.');
            }
            setHydratedRevisionKey(null);
        } catch (error) {
            if (error?.errorFields) {
                message.warning('Vui lòng kiểm tra lại các trường còn thiếu trong cấu hình.');
                return;
            }
            message.error(error?.message || 'Không thể lưu cấu hình Portal.');
        } finally {
            setSavingMode(null);
        }
    };

    return (
        <div className="space-y-4">
            {/* Studio Action Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/90">
                <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-sm font-semibold text-slate-800">Trạng thái cấu hình:</span>
                    {publishedRevision ? (
                        <Tag icon={<CheckCircleOutlined />} color="success" className="m-0">
                            Đang xuất bản
                        </Tag>
                    ) : (
                        <Tag color="default" className="m-0">
                            Đang dùng cấu hình mặc định
                        </Tag>
                    )}
                    {hasUnpublishedDraft && (
                        <Tag color="gold" className="m-0">
                            Có bản nháp chưa xuất bản
                        </Tag>
                    )}
                </div>

                <Space wrap>
                    <Button
                        icon={<UndoOutlined />}
                        onClick={handleResetToSaved}
                        disabled={Boolean(savingMode)}
                    >
                        Hoàn tác thay đổi
                    </Button>
                    {canManage && (
                        <>
                            <Button
                                icon={<SaveOutlined />}
                                loading={savingMode === 'draft'}
                                disabled={savingMode === 'publish'}
                                onClick={() => handleSave({ publishAfterSave: false })}
                            >
                                Lưu nháp
                            </Button>
                            <Button
                                type="primary"
                                icon={<SendOutlined />}
                                loading={savingMode === 'publish'}
                                disabled={savingMode === 'draft'}
                                onClick={() => handleSave({ publishAfterSave: true })}
                            >
                                Lưu và xuất bản
                            </Button>
                        </>
                    )}
                </Space>
            </div>

            {/* Split-screen Studio: Form (Left) + Live Preview (Right) */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs">
                    <ConfigurationForm form={form} />
                </div>

                <div className="xl:col-span-5 xl:sticky xl:top-4">
                    <PortalLivePreview form={form} />
                </div>
            </div>
        </div>
    );
}
