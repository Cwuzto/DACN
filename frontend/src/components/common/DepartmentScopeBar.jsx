import { useState } from 'react';
import { Button, Segmented, Tag, Tooltip } from 'antd';
import {
    ApartmentOutlined,
    EyeOutlined,
    FilterOutlined,
    SendOutlined,
} from '@ant-design/icons';
import DepartmentHandoffModal from './DepartmentHandoffModal';

export default function DepartmentScopeBar({
    isProgramDirector,
    myDepartment,
    scopeMode,
    onScopeModeChange,
    scope,
    semesterId,
    semesterName,
}) {
    const [handoffOpen, setHandoffOpen] = useState(false);

    if (!isProgramDirector) return null;

    const handoffButton = (
        <Button
            type="primary"
            icon={<SendOutlined />}
            disabled={!semesterId}
            onClick={() => setHandoffOpen(true)}
            className="bg-purple-700 hover:bg-purple-800 border-purple-700 min-h-[36px] shrink-0"
        >
            Chốt &amp; gửi Thư ký
        </Button>
    );

    return (
        <>
            <div className="rounded-xl border border-purple-200/80 bg-gradient-to-r from-purple-50/80 via-white to-slate-50 px-4 py-3 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-purple-900">
                        <ApartmentOutlined className="text-purple-600" />
                        <span>Phạm vi điều hành:</span>
                    </span>

                    <Segmented
                        size="middle"
                        value={scopeMode}
                        onChange={(val) => onScopeModeChange?.(val)}
                        options={[
                            {
                                value: 'MY_DEPARTMENT',
                                label: `Ngành của tôi: ${myDepartment}`,
                                icon: <FilterOutlined />,
                            },
                            {
                                value: 'ALL',
                                label: 'Xem toàn Viện (Chỉ xem)',
                                icon: <EyeOutlined />,
                            },
                        ]}
                    />

                    {scopeMode === 'ALL' && (
                        <Tag
                            color="orange"
                            icon={<EyeOutlined />}
                            className="m-0 font-medium border-amber-300 bg-amber-50 text-amber-800"
                        >
                            Hồ sơ ngoài ngành ở chế độ chỉ xem
                        </Tag>
                    )}
                </div>

                <div className="flex items-center justify-end shrink-0">
                    {semesterId ? (
                        handoffButton
                    ) : (
                        <Tooltip title="Vui lòng chọn học kỳ để chốt bàn giao">
                            {handoffButton}
                        </Tooltip>
                    )}
                </div>
            </div>

            <DepartmentHandoffModal
                open={handoffOpen}
                onClose={() => setHandoffOpen(false)}
                scope={scope}
                semesterId={semesterId}
                semesterName={semesterName}
                department={myDepartment}
            />
        </>
    );
}
