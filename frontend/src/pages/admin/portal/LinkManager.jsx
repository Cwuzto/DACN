import { Form, Input, InputNumber, Select, Alert, Typography } from 'antd';
import {
    LinkOutlined,
    ShareAltOutlined,
    SafetyCertificateOutlined,
    CompassOutlined,
} from '@ant-design/icons';
import { getSafePortalUrl } from '../../../utils/portalSafety';

const { Text } = Typography;

const BASE_GROUP_OPTIONS = [
    {
        value: 'QUICK_LINK',
        label: (
            <div className="flex items-center gap-2">
                <CompassOutlined className="text-blue-500" />
                <span>Liên kết nhanh</span>
            </div>
        ),
        description: 'Hiển thị dạng danh sách liên kết truy cập nhanh ở chân trang chủ.',
    },
    {
        value: 'LEGAL',
        label: (
            <div className="flex items-center gap-2">
                <SafetyCertificateOutlined className="text-amber-500" />
                <span>Pháp lý & Quy chế</span>
            </div>
        ),
        description: 'Quy chế đào tạo, chuẩn liêm chính học thuật, điều khoản sử dụng.',
    },
];

const LEGACY_SOCIAL_OPTION = {
    value: 'SOCIAL',
    label: (
        <div className="flex items-center gap-2">
            <ShareAltOutlined className="text-emerald-500" />
            <span>Mạng xã hội (Cũ)</span>
        </div>
    ),
    description: 'Liên kết mạng xã hội nên được cấu hình trực tiếp trong tab Giao diện & Lộ trình.',
};

export default function LinkManager({ form }) {
    const selectedGroup = Form.useWatch('group', form) || 'QUICK_LINK';
    const groupOptions = selectedGroup === 'SOCIAL'
        ? [...BASE_GROUP_OPTIONS, LEGACY_SOCIAL_OPTION]
        : BASE_GROUP_OPTIONS;
    const currentGroupMeta = groupOptions.find((g) => g.value === selectedGroup);

    return (
        <Form form={form} layout="vertical">
            <Alert
                type="info"
                showIcon
                icon={<LinkOutlined />}
                title={<span className="text-xs font-semibold">Cấu hình liên kết chân trang (Footer)</span>}
                description={
                    <span className="text-xs text-slate-600">
                        {currentGroupMeta?.description || 'Liên kết nhanh và quy chế sẽ tự động đồng bộ xuống Footer của Portal. Lưu ý: Facebook, YouTube, Zalo được thiết lập trong tab Giao diện & Lộ trình.'}
                    </span>
                }
                className="mb-4 bg-slate-50 border-slate-200 rounded-lg text-xs"
            />

            <Form.Item
                name="label"
                label="Nhãn hiển thị"
                rules={[
                    { required: true, message: 'Vui lòng nhập tên nhãn liên kết.' },
                    { max: 100, message: 'Tên nhãn tối đa 100 ký tự.' },
                ]}
            >
                <Input placeholder="Ví dụ: Cổng Đào tạo Đại học, Fanpage Viện, Quy chế Khóa luận..." />
            </Form.Item>

            <Form.Item
                name="href"
                label="Đường dẫn đích"
                rules={[
                    { required: true, message: 'Vui lòng nhập URL.' },
                    {
                        validator: (_, value) => {
                            if (!value || !String(value).trim()) return Promise.resolve();
                            const safe = getSafePortalUrl(String(value), {
                                allowRelative: true,
                                allowHash: true,
                                allowMailto: true,
                                allowTel: true,
                            });
                            if (!safe) {
                                return Promise.reject(new Error('URL hợp lệ phải bắt đầu bằng http://, https://, /, # hoặc mailto:'));
                            }
                            return Promise.resolve();
                        },
                    },
                ]}
            >
                <Input placeholder="Ví dụ: https://tdmu.edu.vn hoặc #downloads" />
            </Form.Item>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
                <Form.Item
                    name="group"
                    label="Nhóm liên kết"
                    initialValue="QUICK_LINK"
                    rules={[{ required: true, message: 'Chọn nhóm liên kết.' }]}
                >
                    <Select options={groupOptions} />
                </Form.Item>

                <Form.Item
                    name="sortOrder"
                    label="Thứ tự hiển thị"
                    initialValue={0}
                >
                    <InputNumber min={0} max={999} className="w-full" placeholder="0" />
                </Form.Item>
            </div>
        </Form>
    );
}
