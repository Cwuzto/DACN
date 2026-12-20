import { useState } from 'react';
import { Alert, Button, Modal, Select, Skeleton, Tag, Tooltip, message } from 'antd';
import {
    BankOutlined,
    CheckCircleOutlined,
    ExclamationCircleOutlined,
    MailOutlined,
    SwapOutlined,
    UserAddOutlined,
    UserOutlined,
} from '@ant-design/icons';
import { useAssignDepartmentProgramDirector, useDepartmentProgramDirectors } from '../../queries/userQueries';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';

function ProgramDirectorDepartmentCards({ onUpdated }) {
    const user = useAuthStore((state) => state.user);
    const scope = queryKeys.scope(user);
    const directorsQuery = useDepartmentProgramDirectors(scope);
    const assignMutation = useAssignDepartmentProgramDirector(scope);
    const departments = directorsQuery.data || [];
    const loading = directorsQuery.isLoading;

    const [modalState, setModalState] = useState({ open: false, item: null });
    const [selectedLecturerId, setSelectedLecturerId] = useState(null);

    const openAssignModal = (item) => {
        setModalState({ open: true, item });
        setSelectedLecturerId(null);
    };

    const closeModal = () => {
        if (assignMutation.isPending) return;
        setModalState({ open: false, item: null });
        setSelectedLecturerId(null);
    };

    const handleConfirmAssign = async () => {
        if (!modalState.item || !selectedLecturerId) return;
        try {
            const res = await assignMutation.mutateAsync({
                department: modalState.item.department,
                lecturerId: selectedLecturerId,
            });
            if (res?.success) {
                message.success(res.message || 'Bổ nhiệm Giám đốc chương trình thành công');
                setModalState({ open: false, item: null });
                setSelectedLecturerId(null);
                if (typeof onUpdated === 'function') {
                    onUpdated();
                }
            } else {
                message.error(res?.message || 'Không thể bổ nhiệm Giám đốc chương trình');
            }
        } catch (error) {
            message.error(error?.message || 'Lỗi khi bổ nhiệm Giám đốc chương trình');
        }
    };

    const activeItem = modalState.item;
    const candidateOptions = (activeItem?.candidates || [])
        .filter((cand) => cand.id !== activeItem?.currentDirector?.id)
        .map((cand) => ({
            value: cand.id,
            label: `${cand.fullName}${cand.code ? ` (${cand.code})` : ''} - ${cand.email}`,
            lecturer: cand,
        }));

    const selectedCandidate = (activeItem?.candidates || []).find((c) => c.id === selectedLecturerId) || null;

    return (
        <section
            aria-label="Giám đốc chương trình theo bộ môn"
            className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 lg:p-5 space-y-3"
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <BankOutlined className="text-purple-600 text-base" />
                    <div>
                        <h3 className="text-sm font-bold text-slate-800 m-0">
                            Giám đốc Chương trình theo Bộ môn
                        </h3>
                        <p className="text-xs text-slate-500 m-0">
                            Mỗi bộ môn có 1 Giám đốc Chương trình phụ trách các ngành trực thuộc
                        </p>
                    </div>
                </div>
            </div>

            {loading ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <Skeleton active paragraph={{ rows: 2 }} className="p-4 border border-slate-100 rounded-xl" />
                    <Skeleton active paragraph={{ rows: 2 }} className="p-4 border border-slate-100 rounded-xl" />
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {departments.map((item) => {
                        const director = item.currentDirector;
                        const isAssigned = Boolean(director);
                        const eligibleCandidates = (item.candidates || []).filter((c) => c.id !== director?.id);
                        const isActionDisabled = eligibleCandidates.length === 0;
                        const disabledReason = isActionDisabled
                            ? (isAssigned
                                ? 'Chưa có giảng viên khác thuộc bộ môn này để thay thế'
                                : 'Chưa có giảng viên thuộc bộ môn này — hãy thêm hoặc nhập danh sách giảng viên trước')
                            : '';

                        return (
                            <div
                                key={item.department}
                                className={`rounded-xl border p-4 transition-all flex flex-col justify-between gap-3 ${
                                    isAssigned
                                        ? 'border-purple-200/90 bg-gradient-to-br from-purple-50/40 via-white to-white'
                                        : 'border-amber-200/90 bg-gradient-to-br from-amber-50/40 via-white to-white'
                                }`}
                            >
                                <div className="space-y-2.5">
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                                Bộ môn
                                            </div>
                                            <div className="text-base font-bold text-slate-900">
                                                {item.department}
                                            </div>
                                        </div>
                                        {isAssigned ? (
                                            <Tag
                                                icon={<CheckCircleOutlined />}
                                                color="purple"
                                                className="m-0 font-semibold"
                                            >
                                                Đang đảm nhiệm
                                            </Tag>
                                        ) : (
                                            <Tag
                                                icon={<ExclamationCircleOutlined />}
                                                color="warning"
                                                className="m-0 font-semibold"
                                            >
                                                Chưa bổ nhiệm
                                            </Tag>
                                        )}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-[11px] font-medium text-slate-500">Phụ trách ngành:</span>
                                        {(item.majors || []).map((major) => (
                                            <Tag key={major} color="blue" className="m-0 text-[11px]">
                                                {major}
                                            </Tag>
                                        ))}
                                    </div>
                                </div>

                                <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-3">
                                    {director ? (
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 truncate">
                                                <UserOutlined className="text-purple-600 shrink-0" />
                                                <span className="truncate">{director.fullName}</span>
                                                {director.code && (
                                                    <span className="text-xs font-mono text-slate-500 shrink-0">
                                                        ({director.code})
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-1.5 text-xs text-slate-500 truncate mt-0.5">
                                                <MailOutlined className="shrink-0" />
                                                <span className="truncate">{director.email}</span>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="text-xs text-amber-700 font-medium">
                                            Chưa có giảng viên đảm nhiệm vị trí này
                                        </div>
                                    )}

                                    <Tooltip title={disabledReason}>
                                        <span className="shrink-0">
                                            <Button
                                                type={isAssigned ? 'default' : 'primary'}
                                                size="small"
                                                icon={isAssigned ? <SwapOutlined /> : <UserAddOutlined />}
                                                onClick={() => openAssignModal(item)}
                                                disabled={isActionDisabled}
                                            >
                                                {isAssigned ? 'Đổi GĐCT' : 'Bổ nhiệm GĐCT'}
                                            </Button>
                                        </span>
                                    </Tooltip>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            <Modal
                open={modalState.open}
                title={
                    activeItem?.currentDirector
                        ? `Đổi Giám đốc Chương trình - ${activeItem?.department}`
                        : `Bổ nhiệm Giám đốc Chương trình - ${activeItem?.department}`
                }
                onCancel={closeModal}
                onOk={handleConfirmAssign}
                okText={activeItem?.currentDirector ? 'Xác nhận đổi GĐCT' : 'Xác nhận bổ nhiệm'}
                cancelText="Hủy"
                okButtonProps={{
                    disabled: !selectedLecturerId,
                    loading: assignMutation.isPending,
                }}
                cancelButtonProps={{ disabled: assignMutation.isPending }}
                destroyOnClose
            >
                <div className="space-y-4 pt-2">
                    {activeItem?.currentDirector && (
                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                            <div className="text-slate-500 font-medium">Giám đốc Chương trình đương nhiệm:</div>
                            <div className="font-semibold text-slate-800">
                                {activeItem.currentDirector.fullName} ({activeItem.currentDirector.email})
                            </div>
                        </div>
                    )}

                    <div className="space-y-1.5">
                        <label className="block text-xs font-semibold text-slate-700">
                            Chọn giảng viên thuộc bộ môn {activeItem?.department}:
                        </label>
                        <Select
                            showSearch
                            optionFilterProp="label"
                            placeholder="Tìm theo họ tên, mã giảng viên hoặc email..."
                            value={selectedLecturerId}
                            onChange={setSelectedLecturerId}
                            options={candidateOptions}
                            className="w-full"
                            notFoundContent="Không có giảng viên khả dụng trong bộ môn này"
                        />
                    </div>

                    {selectedCandidate && (
                        <Alert
                            type="info"
                            showIcon
                            message="Xác nhận thay đổi phân quyền"
                            description={
                                activeItem?.currentDirector
                                    ? `Hệ thống sẽ tự động thu hồi quyền Giám đốc Chương trình của ${activeItem.currentDirector.fullName} (chuyển về Giảng viên hướng dẫn) và bổ nhiệm ${selectedCandidate.fullName} làm Giám đốc Chương trình bộ môn ${activeItem.department}.`
                                    : `Hệ thống sẽ bổ nhiệm ${selectedCandidate.fullName} làm Giám đốc Chương trình bộ môn ${activeItem?.department}.`
                            }
                        />
                    )}
                </div>
            </Modal>
        </section>
    );
}

export default ProgramDirectorDepartmentCards;
