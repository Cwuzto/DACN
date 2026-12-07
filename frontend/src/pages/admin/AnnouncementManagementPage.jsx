// src/pages/admin/AnnouncementManagementPage.jsx
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    Table,
    Button,
    Modal,
    Form,
    Input,
    Select,
    Switch,
    Checkbox,
    Space,
    Tag,
    message,
    Popconfirm,
    Tooltip,
    Alert,
} from 'antd';
import {
    PlusOutlined,
    EditOutlined,
    DeleteOutlined,
    PushpinOutlined,
    SearchOutlined,
    ReloadOutlined,
    FileTextOutlined,
    EyeOutlined,
    EyeInvisibleOutlined,
    CloseOutlined,
    NotificationOutlined,
    CheckCircleOutlined,
} from '@ant-design/icons';
import uploadService from '../../services/uploadService';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { useAnnouncements, useAnnouncementMutation } from '../../queries/announcementQueries';
import QueryPanel from '../../components/common/QueryPanel';
import AuthorizedAction from '../../components/common/AuthorizedAction';
import PageHeader from '../../components/common/PageHeader';
import { canPerformFeatureAction } from '../../auth/policyEvaluator';
import { getSafePortalUrl } from '../../utils/portalSafety';

const { TextArea } = Input;

const CATEGORY_OPTIONS = [
    { value: 'ANNOUNCEMENT', label: 'Thông báo đào tạo' },
    { value: 'NEWS', label: 'Tin tức & Sự kiện' },
];

function AnnouncementManagementPage({ embedded = false }) {
    const navigate = useNavigate();
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);

    const [pagination, setPagination] = useState({ current: 1, pageSize: 10 });
    const [searchText, setSearchText] = useState('');
    const [filterCategory, setFilterCategory] = useState(undefined);

    const announcementsQuery = useAnnouncements(scope, {
        page: pagination.current,
        limit: pagination.pageSize,
        all: 'true',
        ...(searchText ? { search: searchText } : {}),
        ...(filterCategory ? { category: filterCategory } : {}),
    });
    const announcementMutation = useAnnouncementMutation(scope);

    const announcements = announcementsQuery.data?.data || [];
    const total = announcementsQuery.data?.pagination?.total || 0;

    // Modal state
    const [modalVisible, setModalVisible] = useState(false);
    const [editingItem, setEditingItem] = useState(null);
    const [submitting, setSubmitting] = useState(false);
    const [form] = Form.useForm();
    const watchedIsPublished = Form.useWatch('isPublished', form);

    // File upload state
    const [uploading, setUploading] = useState(false);
    const [uploadedFile, setUploadedFile] = useState(null);

    const handleTableChange = (pag) => {
        setPagination({ current: pag.current, pageSize: pag.pageSize });
    };

    const handleSearch = () => {
        setPagination((prev) => ({ ...prev, current: 1 }));
    };

    const openCreateModal = () => {
        setEditingItem(null);
        setUploadedFile(null);
        form.resetFields();
        form.setFieldsValue({
            category: 'ANNOUNCEMENT',
            isPinned: false,
            isPublished: true,
            notifyUsers: false,
        });
        setModalVisible(true);
    };

    const openEditModal = (record) => {
        setEditingItem(record);
        const safeFileUrl = getSafePortalUrl(record.fileUrl, { allowRelative: true });
        setUploadedFile(safeFileUrl ? { url: safeFileUrl, name: record.fileName, fileAssetId: record.fileAssetId || null } : null);
        form.setFieldsValue({
            title: record.title,
            content: record.content || '',
            category: record.category || 'ANNOUNCEMENT',
            isPinned: record.isPinned,
            isPublished: record.isPublished,
            notifyUsers: false,
        });
        setModalVisible(true);
    };

    const handleSubmit = async () => {
        try {
            const values = await form.validateFields();
            setSubmitting(true);

            const payload = {
                ...values,
                notifyUsers: Boolean(values.isPublished && values.notifyUsers),
                fileUrl: uploadedFile?.url || null,
                fileName: uploadedFile?.name || null,
                fileAssetId: uploadedFile?.fileAssetId || null,
            };

            if (editingItem) {
                const res = await announcementMutation.mutateAsync({ action: 'updateAnnouncement', args: [editingItem.id, payload] });
                const notifiedCount = res?.meta?.notifiedCount || 0;
                message.success(
                    notifiedCount > 0
                        ? `Cập nhật thành công và đã gửi thông báo tới ${notifiedCount} tài khoản!`
                        : 'Cập nhật thông báo thành công!'
                );
            } else {
                const res = await announcementMutation.mutateAsync({ action: 'createAnnouncement', args: [payload] });
                const notifiedCount = res?.meta?.notifiedCount || 0;
                message.success(
                    notifiedCount > 0
                        ? `Tạo bản tin thành công và đã gửi thông báo tới ${notifiedCount} tài khoản!`
                        : 'Tạo thông báo thành công!'
                );
            }

            setModalVisible(false);
        } catch (err) {
            if (err?.errorFields) return;
            message.error(err?.message || 'Đã xảy ra lỗi. Vui lòng thử lại.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleDelete = async (id) => {
        try {
            await announcementMutation.mutateAsync({ action: 'deleteAnnouncement', args: [id] });
            message.success('Xóa thông báo thành công!');
        } catch (err) {
            message.error(err?.message || 'Xóa thất bại.');
        }
    };

    const handleTogglePin = async (record) => {
        try {
            await announcementMutation.mutateAsync({ action: 'updateAnnouncement', args: [record.id, { isPinned: !record.isPinned }] });
            message.success(record.isPinned ? 'Đã bỏ ghim thông báo.' : 'Đã ghim thông báo lên đầu trang!');
        } catch (err) {
            message.error(err?.message || 'Cập nhật thất bại.');
        }
    };

    const handleTogglePublish = async (record) => {
        try {
            await announcementMutation.mutateAsync({ action: 'updateAnnouncement', args: [record.id, { isPublished: !record.isPublished }] });
            message.success(record.isPublished ? 'Đã ẩn thông báo về bản nháp.' : 'Đã công khai thông báo!');
        } catch (err) {
            message.error(err?.message || 'Cập nhật thất bại.');
        }
    };

    const handleFileUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setUploading(true);
        try {
            const res = await uploadService.uploadFile(file);
            if (res.success) {
                const assetId = res.data.fileAssetId || res.data.assetId || res.data.id || null;
                setUploadedFile({ url: res.data.url, name: file.name, fileAssetId: assetId });
                message.success('Tải file thành công!');
            }
        } catch (err) {
            message.error(err?.message || 'Tải file thất bại.');
        } finally {
            setUploading(false);
        }
    };

    const pinnedCount = announcements.filter((a) => a.isPinned).length;
    const publishedCount = announcements.filter((a) => a.isPublished).length;

    const columns = [
        {
            title: 'Tiêu đề thông báo',
            dataIndex: 'title',
            key: 'title',
            width: '38%',
            render: (text, record) => (
                <div className="flex items-start gap-2">
                    {record.isPinned && (
                        <Tooltip title="Được ghim lên đầu">
                            <PushpinOutlined className="text-amber-500 mt-1 shrink-0 text-xs" />
                        </Tooltip>
                    )}
                    <div>
                        <div className="font-bold text-slate-900 leading-snug line-clamp-2 text-sm">{text}</div>
                        {record.fileName && (
                            <div className="flex items-center gap-1 text-[11px] text-slate-500 mt-0.5">
                                <FileTextOutlined className="text-primary" />
                                <span className="truncate max-w-[220px]">{record.fileName}</span>
                            </div>
                        )}
                    </div>
                </div>
            ),
        },
        {
            title: 'Phân loại',
            dataIndex: 'category',
            key: 'category',
            width: 140,
            render: (cat) => (
                <Tag color={cat === 'NEWS' ? 'blue' : 'geekblue'} className="text-xs font-semibold m-0">
                    {cat === 'NEWS' ? 'Tin tức & Sự kiện' : 'Thông báo'}
                </Tag>
            ),
        },
        {
            title: 'Trạng thái',
            dataIndex: 'isPublished',
            key: 'isPublished',
            width: 130,
            render: (published) => (
                <div className="flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${published ? 'bg-emerald-500' : 'bg-slate-400'}`}></span>
                    <span className={`text-xs font-semibold ${published ? 'text-emerald-700' : 'text-slate-500'}`}>
                        {published ? 'Công khai' : 'Bản nháp'}
                    </span>
                </div>
            ),
        },
        {
            title: 'File',
            dataIndex: 'fileUrl',
            key: 'fileUrl',
            width: 90,
            align: 'center',
            render: (url, record) => {
                const safeUrl = getSafePortalUrl(url, { allowRelative: true });
                return safeUrl ? (
                    <Tooltip title={record.fileName || 'Xem file đính kèm'}>
                        <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors"
                        >
                            <FileTextOutlined />
                        </a>
                    </Tooltip>
                ) : (
                    <span className="text-slate-300 font-bold">—</span>
                );
            },
        },
        {
            title: 'Người đăng',
            dataIndex: ['author', 'fullName'],
            key: 'author',
            width: 150,
            render: (name) => <span className="text-xs text-slate-600 font-medium">{name || 'Ban Quản trị'}</span>,
        },
        {
            title: 'Ngày tạo',
            dataIndex: 'createdAt',
            key: 'createdAt',
            width: 120,
            render: (date) => (
                <span className="text-xs text-slate-500 font-mono">
                    {new Date(date).toLocaleDateString('vi-VN')}
                </span>
            ),
        },
        ...(canPerformFeatureAction(user, 'announcements', 'edit')
            ? [
                {
                    title: 'Thao tác',
                    key: 'actions',
                    width: 160,
                    align: 'right',
                    render: (_, record) => (
                        <Space size="small">
                            <Tooltip title={record.isPinned ? 'Bỏ ghim' : 'Ghim lên đầu'}>
                                <Button
                                    type="text"
                                    size="small"
                                    icon={<PushpinOutlined />}
                                    className={record.isPinned ? 'text-amber-500 bg-amber-50' : 'text-slate-400 hover:text-amber-500'}
                                    onClick={() => handleTogglePin(record)}
                                />
                            </Tooltip>
                            <Tooltip title={record.isPublished ? 'Ẩn thông báo' : 'Công khai thông báo'}>
                                <Button
                                    type="text"
                                    size="small"
                                    icon={record.isPublished ? <EyeOutlined /> : <EyeInvisibleOutlined />}
                                    className={record.isPublished ? 'text-emerald-600 bg-emerald-50' : 'text-slate-400 hover:text-emerald-600'}
                                    onClick={() => handleTogglePublish(record)}
                                />
                            </Tooltip>
                            <Tooltip title="Chỉnh sửa">
                                <Button
                                    type="text"
                                    size="small"
                                    icon={<EditOutlined />}
                                    className="text-slate-600 hover:text-primary"
                                    onClick={() => openEditModal(record)}
                                />
                            </Tooltip>
                            <Popconfirm
                                title="Xác nhận xóa thông báo?"
                                description="Hành động này không thể hoàn tác."
                                onConfirm={() => handleDelete(record.id)}
                                okText="Xóa"
                                cancelText="Hủy"
                                okButtonProps={{ danger: true }}
                            >
                                <Tooltip title="Xóa thông báo">
                                    <Button
                                        type="text"
                                        size="small"
                                        icon={<DeleteOutlined />}
                                        danger
                                    />
                                </Tooltip>
                            </Popconfirm>
                        </Space>
                    ),
                },
            ]
            : []),
    ];

    return (
        <div className="space-y-5">
            {embedded ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h3 className="text-base font-bold text-slate-900">Bản tin &amp; Quyết định học vụ công khai</h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Soạn thảo, ghim ưu tiên và công bố thông báo, quyết định trực tiếp lên trang chủ Portal.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            icon={<ReloadOutlined />}
                            onClick={() => announcementsQuery.refetch()}
                        >
                            Làm mới
                        </Button>
                        <AuthorizedAction feature="announcements" action="create">
                            <Button
                                type="primary"
                                icon={<PlusOutlined />}
                                onClick={openCreateModal}
                            >
                                Soạn bản tin Portal
                            </Button>
                        </AuthorizedAction>
                    </div>
                </div>
            ) : (
                <>
                    <PageHeader
                        icon={<NotificationOutlined />}
                        accent="rose"
                        title="Bản tin & Quyết định Học vụ Portal"
                        subtitle="Soạn thảo, ghim ưu tiên và công bố thông báo, quyết định học vụ trực tiếp lên trang chủ Portal."
                        actions={
                            <>
                                <Button
                                    icon={<ReloadOutlined />}
                                    onClick={() => announcementsQuery.refetch()}
                                >
                                    Làm mới
                                </Button>
                                <AuthorizedAction feature="announcements" action="create">
                                    <Button
                                        type="primary"
                                        icon={<PlusOutlined />}
                                        onClick={openCreateModal}
                                    >
                                        Soạn bản tin Portal
                                    </Button>
                                </AuthorizedAction>
                            </>
                        }
                    />

                    <Alert
                        type="info"
                        showIcon
                        className="rounded-2xl border-blue-200/80 bg-blue-50/70"
                        title={
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="text-xs sm:text-sm text-slate-700">
                                    <b>Đang ở: Quản lý Bản tin &amp; Quyết định Portal.</b> Bạn có thể quản lý toàn bộ giao diện, tài liệu và bản tin Portal trong cùng một màn hình thống nhất.
                                </div>
                                <Button
                                    type="primary"
                                    size="small"
                                    onClick={() => navigate('/admin/portal?tab=TEMPLATE')}
                                    className="shrink-0"
                                >
                                    Mở Studio Cổng thông tin
                                </Button>
                            </div>
                        }
                    />
                </>
            )}

            {/* 3 KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white rounded-2xl border border-rose-200/80 p-4 shadow-sm hover:shadow-md transition-shadow flex items-start justify-between gap-3">
                    <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Tổng số bản tin / QĐ</div>
                        <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{pagination.total || announcements.length}</div>
                        <div className="text-xs text-slate-500 mt-1">Tất cả các chuyên mục</div>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200/80 flex items-center justify-center shrink-0 text-rose-600 text-lg">
                        <NotificationOutlined />
                    </div>
                </div>
                <div className="bg-white rounded-2xl border border-amber-200/80 p-4 shadow-sm hover:shadow-md transition-shadow flex items-start justify-between gap-3">
                    <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-amber-600">Bản tin được ghim</div>
                        <div className="text-2xl font-bold text-amber-700 mt-1 tabular-nums">{pinnedCount}</div>
                        <div className="text-xs text-slate-500 mt-1">Ưu tiên hiển thị đầu trang Portal</div>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200/80 flex items-center justify-center shrink-0 text-amber-600 text-lg">
                        <PushpinOutlined />
                    </div>
                </div>
                <div className="bg-white rounded-2xl border border-emerald-200/80 p-4 shadow-sm hover:shadow-md transition-shadow flex items-start justify-between gap-3">
                    <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-600">Đang công khai</div>
                        <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">{publishedCount}</div>
                        <div className="text-xs text-slate-500 mt-1">Hiển thị trực tiếp trên trang chủ</div>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200/80 flex items-center justify-center shrink-0 text-emerald-600 text-lg">
                        <CheckCircleOutlined />
                    </div>
                </div>
            </div>

            {/* Content Table Card */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 lg:p-5 space-y-4">
                {/* Filter Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0 w-full sm:w-auto">
                        <Input
                            placeholder="Tìm kiếm theo tiêu đề thông báo..."
                            prefix={<SearchOutlined className="text-slate-500" />}
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                            onPressEnter={handleSearch}
                            allowClear
                            className="w-full sm:w-[240px] sm:max-w-[360px] sm:flex-1 min-w-0"
                        />
                        <Select
                            placeholder="Tất cả phân loại"
                            allowClear
                            value={filterCategory}
                            onChange={(val) => setFilterCategory(val)}
                            options={CATEGORY_OPTIONS}
                            className="w-full sm:w-[180px] min-w-0"
                        />
                    </div>
                    <span className="text-xs text-slate-500">
                        Hiển thị: <b className="text-slate-800">{announcements.length}</b> / {total} bản ghi
                    </span>
                </div>

                {/* Table */}
                <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                    <QueryPanel query={announcementsQuery} variant="table">
                        <Table
                            columns={columns}
                            dataSource={announcements}
                            rowKey="id"
                            pagination={{
                                current: pagination.current,
                                pageSize: pagination.pageSize,
                                total,
                                showSizeChanger: true,
                                showTotal: (tot) => `Tổng ${tot} thông báo`,
                                pageSizeOptions: ['5', '10', '20'],
                            }}
                            onChange={handleTableChange}
                            scroll={{ x: 1000 }}
                            size="middle"
                        />
                    </QueryPanel>
                </div>
            </div>

            {/* Create/Edit Modal */}
            <Modal
                title={
                    <div className="text-base font-bold text-slate-900">
                        {editingItem ? 'Chỉnh sửa Bản tin / Quyết định Portal' : 'Soạn Bản tin / Quyết định Portal mới'}
                    </div>
                }
                open={modalVisible}
                onCancel={() => setModalVisible(false)}
                onOk={handleSubmit}
                confirmLoading={submitting}
                okText={editingItem ? 'Lưu thay đổi' : 'Đăng lên Portal'}
                cancelText="Hủy"
                width={680}
                centered
                destroyOnHidden
            >
                <Form form={form} layout="vertical" className="pt-2">
                    <Form.Item
                        name="title"
                        label="Tiêu đề bài đăng Portal"
                        rules={[{ required: true, message: 'Vui lòng nhập tiêu đề bài đăng.' }]}
                    >
                        <Input placeholder="VD: Thông báo gia hạn nộp Đề cương đề tài ĐATN đợt 1" maxLength={255} showCount />
                    </Form.Item>

                    <Form.Item name="content" label="Nội dung bài viết chi tiết">
                        <TextArea
                            placeholder="Nhập nội dung bài viết, quyết định hoặc hướng dẫn học vụ công khai..."
                            rows={6}
                            maxLength={5000}
                            showCount
                        />
                    </Form.Item>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Form.Item name="category" label="Phân loại">
                            <Select options={CATEGORY_OPTIONS} />
                        </Form.Item>

                        <div className="flex flex-wrap gap-6 items-center pb-5">
                            <Form.Item name="isPinned" label="Ghim lên đầu" valuePropName="checked" className="mb-0">
                                <Switch checkedChildren="Có" unCheckedChildren="Không" />
                            </Form.Item>
                            <Form.Item name="isPublished" label="Hiển thị ngay trên Portal" valuePropName="checked" className="mb-0">
                                <Switch checkedChildren="Có" unCheckedChildren="Không" />
                            </Form.Item>
                        </div>
                    </div>

                    <Form.Item name="notifyUsers" valuePropName="checked" className="mb-3">
                        <Checkbox disabled={!watchedIsPublished}>
                            Đồng thời gửi thông báo vào tài khoản người dùng (chuông thông báo trong hệ thống)
                        </Checkbox>
                    </Form.Item>

                    {/* File Attachment */}
                    <Form.Item label="Tài liệu / File đính kèm">
                        <div className="flex flex-wrap items-center gap-3">
                            <label className="inline-flex items-center gap-2 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg cursor-pointer transition-colors text-xs font-semibold border border-slate-200">
                                <FileTextOutlined />
                                <span>{uploading ? 'Đang tải lên...' : 'Chọn file tài liệu'}</span>
                                <input
                                    type="file"
                                    className="hidden"
                                    onChange={handleFileUpload}
                                    disabled={uploading}
                                />
                            </label>
                            {uploadedFile && (
                                <div className="flex items-center gap-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg">
                                    <FileTextOutlined className="text-primary" />
                                    <span className="max-w-[240px] truncate font-medium">{uploadedFile.name}</span>
                                    <Button
                                        type="text"
                                        size="small"
                                        icon={<CloseOutlined />}
                                        aria-label="Xóa tệp đính kèm"
                                        title="Xóa tệp đính kèm"
                                        onClick={() => setUploadedFile(null)}
                                        className="text-slate-500 hover:text-rose-600 ml-1"
                                    />
                                </div>
                            )}
                        </div>
                    </Form.Item>
                </Form>
            </Modal>
        </div>
    );
}

export default AnnouncementManagementPage;
