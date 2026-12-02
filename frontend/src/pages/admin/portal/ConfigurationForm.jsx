import { useEffect, useState } from 'react';
import {
    Button,
    Card,
    Divider,
    Form,
    Input,
    Popconfirm,
    Space,
    Tabs,
    Tag,
    Tooltip,
    Typography,
    Upload,
    message,
} from 'antd';
import {
    AppstoreOutlined,
    ArrowDownOutlined,
    ArrowUpOutlined,
    DeleteOutlined,
    OrderedListOutlined,
    PictureOutlined,
    PlusOutlined,
    ReloadOutlined,
    UndoOutlined,
    UploadOutlined,
} from '@ant-design/icons';
import portalContentService from '../../../services/portalContentService';
import { DEFAULT_CONFIGURATION, DEFAULT_ROADMAP_STAGES } from '../../../utils/portalContent';

const { Text } = Typography;

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const MAX_ROADMAP_STAGES = 12;
const ALLOWED_URL_PREFIX_REGEX = /^(https?:\/\/|\/|#)/i;

const SECTION_CONFIGS = [
    {
        key: 'roadmap',
        title: 'Khu vực Lộ trình Đồ án',
    },
    {
        key: 'lecturers',
        title: 'Khu vực Giảng viên & Hướng nghiên cứu',
    },
    {
        key: 'templates',
        title: 'Khu vực các biểu mẫu ĐATN chuẩn',
    },
    {
        key: 'announcements',
        title: 'Khu vực Bản tin & Thông báo học vụ',
    },
];

const validatePortalUrl = (_, value) => {
    if (!value || typeof value !== 'string' || !value.trim()) {
        return Promise.resolve();
    }
    if (ALLOWED_URL_PREFIX_REGEX.test(value.trim())) {
        return Promise.resolve();
    }
    return Promise.reject(new Error('Đường dẫn phải bắt đầu bằng https://, http://, / hoặc #.'));
};

const toCleanLines = (value) => {
    if (Array.isArray(value)) {
        return value.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean);
    }
    if (typeof value === 'string') {
        return value
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);
    }
    return [];
};

function LineListTextArea({ value, onChange, placeholder, rows = 3 }) {
    const [text, setText] = useState(() => toCleanLines(value).join('\n'));

    useEffect(() => {
        const incoming = toCleanLines(value);
        const current = toCleanLines(text);
        if (incoming.length !== current.length || incoming.some((line, idx) => line !== current[idx])) {
            setText(incoming.join('\n'));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);

    const handleChange = (event) => {
        const nextText = event.target.value;
        setText(nextText);
        onChange?.(toCleanLines(nextText));
    };

    return (
        <Input.TextArea
            rows={rows}
            value={text}
            onChange={handleChange}
            placeholder={placeholder}
        />
    );
}

const cloneDefaultStages = () =>
    DEFAULT_ROADMAP_STAGES.map((stage) => ({
        ...stage,
        deliverables: [...stage.deliverables],
        rules: [...stage.rules],
    }));

const reindexStages = (stages = []) =>
    stages.map((stage, index) => {
        const stepNumber = index + 1;
        return {
            ...stage,
            id: stage?.id || `STAGE_${stepNumber}`,
            stepNumber,
            stepCode: stage?.stepCode || String(stepNumber).padStart(2, '0'),
        };
    });

export default function ConfigurationForm({ form }) {
    const [uploadingLogo, setUploadingLogo] = useState(false);
    const [uploadingHero, setUploadingHero] = useState(false);

    const logoUrl = Form.useWatch('logoUrl', form);
    const heroImageUrl = Form.useWatch('heroImageUrl', form);
    const watchedStages = Form.useWatch('roadmapStages', form);

    const handleImageUpload = (fieldName, setUploading) => async ({ file, onSuccess, onError }) => {
        if (file.size > MAX_IMAGE_SIZE) {
            message.error('Kích thước ảnh không được vượt quá 5MB.');
            onError?.(new Error('File quá lớn'));
            return;
        }

        setUploading(true);
        try {
            const res = await portalContentService.uploadImage(file);
            const data = res?.data || {};
            if (!data.url) {
                throw new Error('Không nhận được đường dẫn ảnh từ máy chủ.');
            }
            form.setFieldValue(fieldName, data.url);
            onSuccess?.(data);
            message.success(`Đã tải lên ảnh "${file.name}" thành công.`);
        } catch (error) {
            onError?.(error);
            message.error(error?.message || 'Tải ảnh lên thất bại. Vui lòng thử lại.');
        } finally {
            setUploading(false);
        }
    };

    const syncStageStepNumbers = () => {
        const current = form.getFieldValue('roadmapStages') || [];
        form.setFieldValue('roadmapStages', reindexStages(current));
    };

    const handleAddStage = (add) => {
        const current = form.getFieldValue('roadmapStages') || [];
        if (current.length >= MAX_ROADMAP_STAGES) {
            message.warning(`Lộ trình tối đa ${MAX_ROADMAP_STAGES} chặng.`);
            return;
        }
        const nextNumber = current.length + 1;
        const padded = String(nextNumber).padStart(2, '0');
        add({
            id: `STAGE_${Date.now()}`,
            stepNumber: nextNumber,
            stepCode: padded,
            title: `${nextNumber}. Mốc mới`,
            shortTitle: `Mốc ${nextNumber}`,
            timeframe: `CHẶNG ${padded}`,
            formCode: '',
            summary: '',
            deliverables: [],
            rules: [],
        });
    };

    const handleMoveStage = (move, fromIndex, toIndex) => {
        move(fromIndex, toIndex);
        setTimeout(syncStageStepNumbers, 0);
    };

    const handleRemoveStage = (remove, index) => {
        remove(index);
        setTimeout(syncStageStepNumbers, 0);
    };

    const handleResetDefaultStages = () => {
        form.setFieldValue('roadmapStages', cloneDefaultStages());
        message.success('Đã khôi phục 6 chặng lộ trình chuẩn.');
    };

    const identityTab = (
        <div className="space-y-5 pt-2">
            {/* Logo & Hero Image Upload Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Card size="small" className="rounded-xl border-slate-200 bg-slate-50/50">
                    <div className="flex items-center justify-between mb-2">
                        <Text strong className="text-slate-800">Logo đơn vị</Text>
                        <Button
                            size="small"
                            type="link"
                            icon={<UndoOutlined />}
                            onClick={() => form.setFieldValue('logoUrl', DEFAULT_CONFIGURATION.logoUrl)}
                        >
                            Dùng logo mặc định
                        </Button>
                    </div>
                    <div className="flex items-center gap-3 mb-3">
                        <div className="w-16 h-16 rounded-lg border border-slate-200 bg-white flex items-center justify-center overflow-hidden p-1.5 flex-shrink-0">
                            {logoUrl ? (
                                <img
                                    src={logoUrl}
                                    alt="Xem trước logo"
                                    className="max-w-full max-h-full object-contain"
                                />
                            ) : (
                                <PictureOutlined className="text-2xl text-slate-300" />
                            )}
                        </div>
                        <div className="space-y-1">
                            <Upload
                                name="file"
                                accept=".svg,.png,.jpg,.jpeg,.webp"
                                showUploadList={false}
                                customRequest={handleImageUpload('logoUrl', setUploadingLogo)}
                                disabled={uploadingLogo}
                            >
                                <Button icon={<UploadOutlined />} loading={uploadingLogo}>
                                    Tải ảnh logo
                                </Button>
                            </Upload>
                            <div className="text-xs text-slate-500">
                                Hỗ trợ SVG, PNG, JPG, WEBP (tối đa 5MB).
                            </div>
                        </div>
                    </div>
                    <Form.Item
                        name="logoUrl"
                        label="Đường dẫn Logo"
                        rules={[{ validator: validatePortalUrl }]}
                        className="mb-0"
                    >
                        <Input placeholder="/assets/tdmu-logo.svg hoặc https://..." />
                    </Form.Item>
                </Card>

                <Card size="small" className="rounded-xl border-slate-200 bg-slate-50/50">
                    <div className="flex items-center justify-between mb-2">
                        <Text strong className="text-slate-800">Ảnh nền Hero (Mặc định: khuôn viên TDMU)</Text>
                        <Button
                            size="small"
                            type="link"
                            icon={<UndoOutlined />}
                            onClick={() => form.setFieldValue('heroImageUrl', DEFAULT_CONFIGURATION.heroImageUrl)}
                        >
                            Dùng ảnh mặc định
                        </Button>
                    </div>
                    <div className="flex items-center gap-3 mb-3">
                        <div className="w-24 h-16 rounded-lg border border-slate-200 bg-white flex items-center justify-center overflow-hidden flex-shrink-0">
                            {heroImageUrl ? (
                                <img
                                    src={heroImageUrl}
                                    alt="Xem trước ảnh nền Hero"
                                    className="w-full h-full object-cover"
                                />
                            ) : (
                                <PictureOutlined className="text-2xl text-slate-300" />
                            )}
                        </div>
                        <div className="space-y-1">
                            <Upload
                                name="file"
                                accept=".svg,.png,.jpg,.jpeg,.webp"
                                showUploadList={false}
                                customRequest={handleImageUpload('heroImageUrl', setUploadingHero)}
                                disabled={uploadingHero}
                            >
                                <Button icon={<UploadOutlined />} loading={uploadingHero}>
                                    Tải ảnh Hero
                                </Button>
                            </Upload>
                            <div className="text-xs text-slate-500">
                                Hỗ trợ SVG, PNG, JPG, WEBP (tối đa 5MB). Mặc định sử dụng ảnh khuôn viên TDMU.
                            </div>
                        </div>
                    </div>
                    <Form.Item
                        name="heroImageUrl"
                        label="Đường dẫn Ảnh nền Hero"
                        rules={[{ validator: validatePortalUrl }]}
                        className="mb-0"
                    >
                        <Input placeholder="/assets/tdmu-campus-hero.png hoặc https://..." />
                    </Form.Item>
                </Card>
            </div>

            <Divider className="my-3" />

            {/* Site Identity & Hero Copy */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
                <Form.Item
                    name="siteTitle"
                    label="Tên Portal"
                    rules={[{ required: true, message: 'Vui lòng nhập tên Portal.' }]}
                >
                    <Input placeholder="Hệ thống Quản lý Đồ án" />
                </Form.Item>
                <Form.Item
                    name="institutionName"
                    label="Tên đơn vị"
                    rules={[{ required: true, message: 'Vui lòng nhập tên đơn vị.' }]}
                >
                    <Input placeholder="Viện Công nghệ Số" />
                </Form.Item>
            </div>

            <Form.Item name="heroSlogan" label="Slogan / Nhãn trên tiêu đề Hero">
                <Input placeholder="Cổng thông tin Đồ án Tốt nghiệp chính thức" />
            </Form.Item>
            <Form.Item
                name="heroTitle"
                label="Tiêu đề Hero"
                rules={[{ required: true, message: 'Vui lòng nhập tiêu đề Hero.' }]}
            >
                <Input placeholder="Khởi đầu Đồ án Tốt nghiệp với Quy chuẩn Học thuật Số" />
            </Form.Item>
            <Form.Item name="heroDescription" label="Mô tả Hero">
                <Input.TextArea rows={3} placeholder="Mô tả ngắn gọn giới thiệu về cổng thông tin đồ án..." />
            </Form.Item>

            {/* Hero CTA Buttons */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
                <Form.Item name="primaryCtaLabel" label="Nhãn nút CTA chính">
                    <Input placeholder="Tra cứu Giảng viên & Hướng NC" />
                </Form.Item>
                <Form.Item
                    name="primaryCtaHref"
                    label="Liên kết CTA chính"
                    rules={[{ validator: validatePortalUrl }]}
                >
                    <Input placeholder="#faculty hoặc /login" />
                </Form.Item>
                <Form.Item name="secondaryCtaLabel" label="Nhãn nút CTA phụ">
                    <Input placeholder="Xem lộ trình 6 chặng" />
                </Form.Item>
                <Form.Item
                    name="secondaryCtaHref"
                    label="Liên kết CTA phụ"
                    rules={[{ validator: validatePortalUrl }]}
                >
                    <Input placeholder="#roadmap" />
                </Form.Item>
            </div>

            <Divider className="my-3" />

            {/* Contact, Social Media & Google Maps */}
            <div className="space-y-3">
                <div>
                    <Text strong className="text-slate-800 block">
                        Liên hệ, Mạng xã hội &amp; Bản đồ Google Maps
                    </Text>
                    <Text className="text-xs text-slate-500">
                        Thông tin hiển thị tại chân trang (Footer) và khung bản đồ chỉ đường trên Cổng thông tin.
                    </Text>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
                    <Form.Item name="email" label="Email liên hệ">
                        <Input type="email" placeholder="viencongngheso@tdmu.edu.vn" />
                    </Form.Item>
                    <Form.Item name="phone" label="Số điện thoại">
                        <Input placeholder="(0274) 3822 518" />
                    </Form.Item>
                    <Form.Item name="address" label="Địa chỉ">
                        <Input placeholder="Số 06 Trần Văn Ơn, Phường Phú Hòa, TP. Thủ Dầu Một, Tỉnh Bình Dương" />
                    </Form.Item>
                    <Form.Item name="copyrightText" label="Bản quyền footer">
                        <Input placeholder="© 2026 Hệ thống Quản lý Đồ án" />
                    </Form.Item>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-x-4">
                    <Form.Item
                        name="facebookUrl"
                        label="Facebook URL"
                        rules={[{ validator: validatePortalUrl }]}
                    >
                        <Input placeholder="https://www.facebook.com/dhtdm2009" />
                    </Form.Item>
                    <Form.Item
                        name="youtubeUrl"
                        label="YouTube URL"
                        rules={[{ validator: validatePortalUrl }]}
                    >
                        <Input placeholder="https://www.youtube.com/..." />
                    </Form.Item>
                    <Form.Item
                        name="zaloUrl"
                        label="Zalo URL"
                        rules={[{ validator: validatePortalUrl }]}
                    >
                        <Input placeholder="https://zalo.me/..." />
                    </Form.Item>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
                    <Form.Item
                        name="mapQuery"
                        label="Địa chỉ hiển thị trên Google Maps"
                        extra="Gợi ý: nhập tên trường hoặc địa chỉ cụ thể để tự động tạo bản đồ."
                    >
                        <Input placeholder="Trường Đại học Thủ Dầu Một, 06 Trần Văn Ơn, Phú Hòa, Thủ Dầu Một, Bình Dương" />
                    </Form.Item>
                    <Form.Item
                        name="mapEmbedUrl"
                        label="Link nhúng Google Maps iframe (tùy chọn, ưu tiên nếu nhập)"
                        rules={[{ validator: validatePortalUrl }]}
                        extra="Dán URL từ thuộc tính src của mã nhúng Google Maps (bắt đầu bằng https://)."
                    >
                        <Input placeholder="https://www.google.com/maps/embed?pb=..." />
                    </Form.Item>
                </div>
            </div>
        </div>
    );

    const sectionsTab = (
        <div className="space-y-4 pt-2">
            {SECTION_CONFIGS.map((section) => (
                <Card
                    key={section.key}
                    size="small"
                    title={<span className="font-semibold text-slate-800">{section.title}</span>}
                    className="rounded-xl border-slate-200"
                >
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
                        <Form.Item
                            name={['sections', section.key, 'eyebrow']}
                            label="Nhãn nhỏ (Eyebrow)"
                        >
                            <Input placeholder="Ví dụ: Lộ trình học thuật" />
                        </Form.Item>
                        <Form.Item
                            name={['sections', section.key, 'title']}
                            label="Tiêu đề mục"
                        >
                            <Input placeholder="Nhập tiêu đề hiển thị của khu vực" />
                        </Form.Item>
                    </div>
                    <Form.Item
                        name={['sections', section.key, 'description']}
                        label="Mô tả ngắn"
                        className="mb-0"
                    >
                        <Input.TextArea rows={2} placeholder="Mô tả nội dung khu vực này trên trang Portal..." />
                    </Form.Item>
                </Card>
            ))}
        </div>
    );

    const roadmapTab = (
        <div className="space-y-4 pt-2">
            <Form.List name="roadmapStages">
                {(fields, { add, remove, move }) => (
                    <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
                            <div>
                                <Text strong className="text-slate-800 block">
                                    Danh sách mốc lộ trình đồ án ({fields.length}/{MAX_ROADMAP_STAGES})
                                </Text>
                                <Text className="text-xs text-slate-500">
                                    Thứ tự chặng sẽ tự động đánh số từ 1 đến {Math.max(fields.length, 1)} khi thêm, xóa hoặc di chuyển.
                                </Text>
                            </div>
                            <Space wrap>
                                <Popconfirm
                                    title="Khôi phục 6 chặng lộ trình chuẩn?"
                                    description="Các tùy chỉnh mốc lộ trình hiện tại trong bản nháp sẽ được thay thế bằng 6 chặng chuẩn."
                                    onConfirm={handleResetDefaultStages}
                                    okText="Khôi phục"
                                    cancelText="Hủy"
                                >
                                    <Button icon={<ReloadOutlined />}>
                                        Khôi phục 6 chặng chuẩn
                                    </Button>
                                </Popconfirm>
                                <Button
                                    type="primary"
                                    icon={<PlusOutlined />}
                                    disabled={fields.length >= MAX_ROADMAP_STAGES}
                                    onClick={() => handleAddStage(add)}
                                >
                                    Thêm mốc
                                </Button>
                            </Space>
                        </div>

                        {fields.map((field, index) => (
                            <Card
                                key={field.key}
                                size="small"
                                className="rounded-xl border-slate-200"
                                title={
                                    <Space size="small">
                                        <Tag color="blue">Chặng {index + 1}</Tag>
                                        <Text strong className="text-slate-800">
                                            {watchedStages?.[field.name]?.title || `Mốc ${index + 1}`}
                                        </Text>
                                    </Space>
                                }
                                extra={
                                    <Space size="small">
                                        <Tooltip title="Di chuyển lên">
                                            <Button
                                                size="small"
                                                icon={<ArrowUpOutlined />}
                                                disabled={index === 0}
                                                onClick={() => handleMoveStage(move, index, index - 1)}
                                            />
                                        </Tooltip>
                                        <Tooltip title="Di chuyển xuống">
                                            <Button
                                                size="small"
                                                icon={<ArrowDownOutlined />}
                                                disabled={index === fields.length - 1}
                                                onClick={() => handleMoveStage(move, index, index + 1)}
                                            />
                                        </Tooltip>
                                        <Popconfirm
                                            title="Xóa mốc lộ trình này?"
                                            onConfirm={() => handleRemoveStage(remove, field.name)}
                                            okText="Xóa"
                                            cancelText="Hủy"
                                        >
                                            <Button
                                                size="small"
                                                danger
                                                icon={<DeleteOutlined />}
                                                disabled={fields.length <= 1}
                                            >
                                                Xóa
                                            </Button>
                                        </Popconfirm>
                                    </Space>
                                }
                            >
                                <Form.Item name={[field.name, 'id']} hidden>
                                    <Input />
                                </Form.Item>
                                <Form.Item name={[field.name, 'stepNumber']} hidden>
                                    <Input />
                                </Form.Item>

                                <div className="grid grid-cols-1 md:grid-cols-4 gap-x-3">
                                    <Form.Item
                                        name={[field.name, 'stepCode']}
                                        label="Mã chặng"
                                    >
                                        <Input placeholder="01" />
                                    </Form.Item>
                                    <Form.Item
                                        name={[field.name, 'title']}
                                        label="Tiêu đề chặng"
                                        rules={[{ required: true, message: 'Vui lòng nhập tiêu đề chặng.' }]}
                                        className="md:col-span-2"
                                    >
                                        <Input placeholder="Ví dụ: 1. Đăng ký đề tài" />
                                    </Form.Item>
                                    <Form.Item
                                        name={[field.name, 'shortTitle']}
                                        label="Tên ngắn"
                                    >
                                        <Input placeholder="Đăng ký đề tài" />
                                    </Form.Item>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-3">
                                    <Form.Item
                                        name={[field.name, 'timeframe']}
                                        label="Nhãn thời gian / chặng"
                                    >
                                        <Input placeholder="Ví dụ: CHẶNG 01 hoặc Tuần 1–2" />
                                    </Form.Item>
                                    <Form.Item
                                        name={[field.name, 'formCode']}
                                        label="Mã biểu mẫu liên quan"
                                    >
                                        <Input placeholder="Nhập mã biểu mẫu ĐATN..." />
                                    </Form.Item>
                                </div>

                                <Form.Item
                                    name={[field.name, 'summary']}
                                    label="Tóm tắt nội dung chặng"
                                >
                                    <Input.TextArea rows={2} placeholder="Mô tả nhiệm vụ chính của sinh viên và giảng viên trong chặng này..." />
                                </Form.Item>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-3">
                                    <Form.Item
                                        name={[field.name, 'deliverables']}
                                        label="Sản phẩm / Đầu việc cần nộp (mỗi dòng 1 mục)"
                                        className="mb-0"
                                    >
                                        <LineListTextArea
                                            rows={3}
                                            placeholder={'Mỗi dòng một đầu việc...\nVí dụ: Nộp đề cương chi tiết'}
                                        />
                                    </Form.Item>
                                    <Form.Item
                                        name={[field.name, 'rules']}
                                        label="Quy định bắt buộc (mỗi dòng 1 mục)"
                                        className="mb-0"
                                    >
                                        <LineListTextArea
                                            rows={3}
                                            placeholder={'Mỗi dòng một quy định...\nVí dụ: Đề cương phải đạt kết quả Đạt'}
                                        />
                                    </Form.Item>
                                </div>
                            </Card>
                        ))}
                    </div>
                )}
            </Form.List>
        </div>
    );

    return (
        <Form form={form} layout="vertical">
            <Tabs
                defaultActiveKey="identity"
                items={[
                    {
                        key: 'identity',
                        label: (
                            <span className="inline-flex items-center gap-1.5">
                                <PictureOutlined />
                                <span>Nhận diện &amp; Hero</span>
                            </span>
                        ),
                        forceRender: true,
                        children: identityTab,
                    },
                    {
                        key: 'sections',
                        label: (
                            <span className="inline-flex items-center gap-1.5">
                                <AppstoreOutlined />
                                <span>Nội dung các mục</span>
                            </span>
                        ),
                        forceRender: true,
                        children: sectionsTab,
                    },
                    {
                        key: 'roadmap',
                        label: (
                            <span className="inline-flex items-center gap-1.5">
                                <OrderedListOutlined />
                                <span>Mốc lộ trình đồ án</span>
                            </span>
                        ),
                        forceRender: true,
                        children: roadmapTab,
                    },
                ]}
            />
        </Form>
    );
}
