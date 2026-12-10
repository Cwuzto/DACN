import { useState } from 'react';
import { Alert, Input, Modal, message } from 'antd';
import { ExclamationCircleOutlined } from '@ant-design/icons';

export default function OptOutRequestModal({
    open,
    onCancel,
    onSubmit,
    submitting = false,
    semesterName = '',
}) {
    const [reason, setReason] = useState('');

    const handleOk = async () => {
        const trimmed = reason.trim();
        if (trimmed.length < 10) {
            message.warning('Vui lòng nhập lý do rõ ràng (ít nhất 10 ký tự).');
            return;
        }
        const ok = await onSubmit?.(trimmed);
        if (ok !== false) {
            setReason('');
        }
    };

    const handleClose = () => {
        if (submitting) return;
        onCancel?.();
    };

    return (
        <Modal
            title="Thông báo không tham gia đợt BCTN"
            open={open}
            onCancel={handleClose}
            onOk={handleOk}
            confirmLoading={submitting}
            okText="Gửi thông báo về Viện"
            cancelText="Đóng"
            destroyOnHidden
        >
            <div className="space-y-3 pt-2">
                {semesterName && (
                    <div className="text-sm text-slate-700">
                        Đợt áp dụng: <strong>{semesterName}</strong>
                    </div>
                )}
                <Alert
                    type="warning"
                    showIcon
                    icon={<ExclamationCircleOutlined />}
                    message="Lưu ý khi gửi thông báo"
                    description="Sau khi Viện duyệt thông báo này, bạn sẽ được rút khỏi danh sách tham gia đợt hiện tại (và hủy đơn đăng ký đang chờ duyệt hoặc phân công GVHD nếu có)."
                />
                <div>
                    <label
                        htmlFor="student-opt-out-reason"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                        Lý do không thực hiện BCTN đợt này (bắt buộc, tối thiểu 10 ký tự)
                    </label>
                    <Input.TextArea
                        id="student-opt-out-reason"
                        rows={4}
                        maxLength={1000}
                        showCount
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Ví dụ: Em xin hoãn thực hiện BCTN sang học kỳ sau do chưa hoàn thành học phần điều kiện / lý do cá nhân..."
                    />
                </div>
            </div>
        </Modal>
    );
}

