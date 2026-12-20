import { Modal } from 'antd';
import { create } from 'zustand';

const DEFAULT_MESSAGE = 'Bạn có thay đổi chưa lưu. Nếu rời khỏi trang, các chỉnh sửa sẽ bị mất.';

const useUnsavedChangesStore = create((set, get) => ({
    isDirty: false,
    message: DEFAULT_MESSAGE,
    setDirtyState: (isDirty, message = DEFAULT_MESSAGE) =>
        set({
            isDirty: Boolean(isDirty),
            message: message || DEFAULT_MESSAGE,
        }),
    clearDirtyState: () => set({ isDirty: false, message: DEFAULT_MESSAGE }),
    confirmLeaveIfDirty: (onProceed, customMessage) => {
        const { isDirty, message, clearDirtyState } = get();
        if (!isDirty) {
            onProceed?.();
            return;
        }
        Modal.confirm({
            title: 'Thay đổi chưa được lưu',
            content: customMessage || message || DEFAULT_MESSAGE,
            okText: 'Rời đi & bỏ thay đổi',
            okButtonProps: { danger: true },
            cancelText: 'Ở lại tiếp tục sửa',
            onOk: () => {
                clearDirtyState();
                onProceed?.();
            },
        });
    },
}));

export default useUnsavedChangesStore;
