import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    Alert,
    Button,
    DatePicker,
    Input,
    Popconfirm,
    Progress,
    Select,
    Space,
    Table,
    Tag,
    Tooltip,
    message,
} from 'antd';
import {
    CheckOutlined,
    DeleteOutlined,
    InfoCircleOutlined,
    ReloadOutlined,
    SaveOutlined,
    SearchOutlined,
    ThunderboltOutlined,
    UserSwitchOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import advisorAssignmentService from '../../services/advisorAssignmentService';
import { queryKeys } from '../../query/queryKeys';
import QueryPanel from '../common/QueryPanel';

const ACADEMIC_TITLE_PREFIX = {
    PHO_GIAO_SU: 'PGS.TS',
    TIEN_SI: 'TS',
    THAC_SI: 'ThS',
};

const formatMentorLabel = (lecturer) => {
    if (!lecturer) return '';
    const prefix = ACADEMIC_TITLE_PREFIX[lecturer.academicTitle];
    return prefix ? `${prefix}. ${lecturer.fullName}` : lecturer.fullName;
};

export default function AdvisorAssignmentTab({ semesterId, user }) {
    const queryClient = useQueryClient();
    const scope = queryKeys.scope(user);
    const dashboardQueryKey = [...scope, 'advisor-assignments', 'dashboard', semesterId];

    const [searchText, setSearchText] = useState('');
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [draftMentorByStudent, setDraftMentorByStudent] = useState({});
    const [customDeadline, setCustomDeadline] = useState(null);
    const [suggestionMeta, setSuggestionMeta] = useState(null);

    const dashboardQuery = useQuery({
        queryKey: dashboardQueryKey,
        queryFn: () => advisorAssignmentService.getSemesterDashboard(semesterId),
        enabled: Boolean(semesterId),
        select: (res) => res?.data || null,
    });

    const data = dashboardQuery.data;
    const semester = data?.semester || null;
    const summary = data?.summary || {};
    const lecturers = useMemo(() => data?.lecturers || [], [data?.lecturers]);
    const unassignedStudents = useMemo(() => data?.unassignedStudents || [], [data?.unassignedStudents]);

    useEffect(() => {
        setDraftMentorByStudent({});
        setSuggestionMeta(null);
        if (data?.defaultAssignedDeadline) {
            setCustomDeadline(dayjs(data.defaultAssignedDeadline));
        } else {
            setCustomDeadline(null);
        }
    }, [semesterId, data?.defaultAssignedDeadline]);

    const suggestMutation = useMutation({
        mutationFn: (payload) => advisorAssignmentService.suggestBalanced(semesterId, payload),
        onSuccess: (res) => {
            const payload = res?.data;
            const suggestions = payload?.suggestions || [];
            if (suggestions.length === 0) {
                message.info('Không có sinh viên khả dụng nào cần gợi ý phân công mới.');
                setSuggestionMeta(payload || null);
                return;
            }
            const nextDraft = { ...draftMentorByStudent };
            suggestions.forEach((s) => {
                nextDraft[s.studentId] = s.mentorId;
            });
            setDraftMentorByStudent(nextDraft);
            setSuggestionMeta(payload);
            message.success(`Đã tạo gợi ý phân công cân bằng cho ${suggestions.length} sinh viên. Hãy kiểm tra và bấm Xác nhận phân công.`);
        },
        onError: (err) => {
            message.error(err?.message || 'Không thể tạo gợi ý phân công.');
        },
    });

    const assignMutation = useMutation({
        mutationFn: (payload) => advisorAssignmentService.assignBatch(semesterId, payload),
        onSuccess: (res) => {
            message.success(res?.message || 'Đã lưu phân công GVHD thành công.');
            setDraftMentorByStudent({});
            setSuggestionMeta(null);
            queryClient.invalidateQueries({ queryKey: [...scope, 'advisor-assignments'] });
            queryClient.invalidateQueries({ queryKey: [...scope, 'lecturer-assignments'] });
        },
        onError: (err) => {
            message.error(err?.message || 'Lỗi khi lưu phân công GVHD.');
        },
    });

    const cancelMutation = useMutation({
        mutationFn: (assignmentId) => advisorAssignmentService.cancelAssignment(assignmentId),
        onSuccess: (res) => {
            message.success(res?.message || 'Đã hủy phân công GVHD.');
            queryClient.invalidateQueries({ queryKey: [...scope, 'advisor-assignments'] });
            queryClient.invalidateQueries({ queryKey: [...scope, 'lecturer-assignments'] });
        },
        onError: (err) => {
            message.error(err?.message || 'Không thể hủy phân công GVHD.');
        },
    });

    const projectedCountsByMentor = useMemo(() => {
        const counts = new Map();
        lecturers.forEach((l) => counts.set(l.lecturerId, l.currentCount));

        unassignedStudents.forEach((stu) => {
            const draftMId = draftMentorByStudent[stu.studentId];
            if (!draftMId) return;
            const existingAssign = stu.advisorAssignment;
            const prevMId = existingAssign?.status === 'ASSIGNED' ? existingAssign.mentorId : null;
            if (prevMId && prevMId !== draftMId) {
                counts.set(prevMId, Math.max(0, (counts.get(prevMId) || 0) - 1));
            }
            if (prevMId !== draftMId) {
                counts.set(draftMId, (counts.get(draftMId) || 0) + 1);
            }
        });
        return counts;
    }, [lecturers, unassignedStudents, draftMentorByStudent]);

    const filteredStudents = useMemo(() => {
        const q = searchText.trim().toLowerCase();
        return unassignedStudents.filter((item) => {
            const assignStatus = item.advisorAssignment?.status;
            if (statusFilter === 'UNASSIGNED' && assignStatus === 'ASSIGNED') return false;
            if (statusFilter === 'ASSIGNED' && assignStatus !== 'ASSIGNED') return false;
            if (statusFilter === 'OPT_OUT_PENDING' && item.optOutStatus !== 'PENDING') return false;
            if (!q) return true;
            const code = (item.student?.code || '').toLowerCase();
            const name = (item.student?.fullName || '').toLowerCase();
            const cls = (item.student?.studentProfile?.className || '').toLowerCase();
            return code.includes(q) || name.includes(q) || cls.includes(q);
        });
    }, [unassignedStudents, statusFilter, searchText]);

    const pendingDraftEntries = useMemo(() => {
        return Object.entries(draftMentorByStudent)
            .map(([studentIdStr, mentorId]) => {
                const studentId = Number(studentIdStr);
                const stu = unassignedStudents.find((s) => s.studentId === studentId);
                return stu && mentorId
                    ? {
                        studentId,
                        mentorId: Number(mentorId),
                        projectCatalogId: stu.projectCatalogId || null,
                    }
                    : null;
            })
            .filter(Boolean);
    }, [draftMentorByStudent, unassignedStudents]);

    const handleConfirmAllDrafts = () => {
        if (pendingDraftEntries.length === 0) {
            message.warning('Chưa có phân công nào được chọn để lưu.');
            return;
        }
        assignMutation.mutate({
            assignments: pendingDraftEntries,
            customDeadline: customDeadline ? customDeadline.toISOString() : undefined,
        });
    };

    const handleSaveSingleRow = (studentItem) => {
        const mentorId = draftMentorByStudent[studentItem.studentId];
        if (!mentorId) {
            message.warning('Vui lòng chọn giảng viên hướng dẫn.');
            return;
        }
        assignMutation.mutate({
            assignments: [{
                studentId: studentItem.studentId,
                mentorId: Number(mentorId),
                projectCatalogId: studentItem.projectCatalogId || null,
            }],
            customDeadline: customDeadline ? customDeadline.toISOString() : undefined,
        });
    };

    const lecturerOptions = useMemo(() => {
        return lecturers.map((l) => {
            const projected = projectedCountsByMentor.get(l.lecturerId) ?? l.currentCount;
            const remaining = Math.max(0, l.maxCapacity - projected);
            return {
                value: l.lecturerId,
                label: `${formatMentorLabel(l.lecturer)} (${projected}/${l.maxCapacity} SV · còn ${remaining})`,
                disabled: remaining <= 0,
            };
        });
    }, [lecturers, projectedCountsByMentor]);

    const isDeadlinePassed = Boolean(
        semester?.registrationDeadline && dayjs().isAfter(dayjs(semester.registrationDeadline)),
    );

    const columns = [
        {
            title: 'Sinh viên',
            key: 'student',
            minWidth: 230,
            render: (_, record) => (
                <div>
                    <div className="flex items-center gap-2">
                        <code className="text-xs font-mono font-bold text-teal-800 bg-teal-50 px-1.5 py-0.5 rounded">
                            {record.student?.code || '—'}
                        </code>
                        <span className="font-semibold text-slate-900 text-sm">
                            {record.student?.fullName || '—'}
                        </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                        {record.student?.studentProfile?.className || 'Chưa rõ lớp'} · {record.student?.studentProfile?.major || 'Chưa rõ ngành'}
                    </div>
                </div>
            ),
        },
        {
            title: 'Trạng thái phân công',
            key: 'status',
            width: 230,
            render: (_, record) => {
                if (record.optOutStatus === 'PENDING') {
                    return (
                        <Tag color="warning">
                            Chờ duyệt không tham gia đợt
                        </Tag>
                    );
                }
                const assign = record.advisorAssignment;
                if (assign?.status === 'ASSIGNED') {
                    return (
                        <div className="space-y-1">
                            <Tag color="processing">
                                Đã phân công: {formatMentorLabel(assign.mentor)}
                            </Tag>
                            <div className="text-xs text-slate-500">
                                Hạn ĐK: {assign.registrationDeadline ? dayjs(assign.registrationDeadline).format('DD/MM/YYYY HH:mm') : '—'}
                            </div>
                        </div>
                    );
                }
                if (assign?.status === 'EXPIRED') {
                    return <Tag color="error">Quá hạn chọn đề tài</Tag>;
                }
                return <Tag color="default">Chưa phân công GVHD</Tag>;
            },
        },
        {
            title: 'Chọn GVHD phân công',
            key: 'mentorSelect',
            minWidth: 280,
            render: (_, record) => {
                const isOptOutPending = record.optOutStatus === 'PENDING';
                const currentValue = draftMentorByStudent[record.studentId]
                    ?? (record.advisorAssignment?.status === 'ASSIGNED' ? record.advisorAssignment.mentorId : undefined);
                return (
                    <Select
                        className="w-full"
                        placeholder={isOptOutPending ? 'Chờ xử lý đơn không tham gia' : 'Chọn giảng viên hướng dẫn...'}
                        disabled={isOptOutPending}
                        value={currentValue}
                        showSearch
                        optionFilterProp="label"
                        allowClear
                        options={lecturerOptions}
                        onChange={(val) => {
                            setDraftMentorByStudent((prev) => {
                                const next = { ...prev };
                                if (val) next[record.studentId] = val;
                                else delete next[record.studentId];
                                return next;
                            });
                        }}
                    />
                );
            },
        },
        {
            title: 'Thao tác',
            key: 'actions',
            width: 150,
            align: 'right',
            render: (_, record) => {
                const hasDraft = Boolean(draftMentorByStudent[record.studentId]);
                const canCancel = record.advisorAssignment?.status === 'ASSIGNED';
                return (
                    <Space size="small">
                        {hasDraft && (
                            <Tooltip title="Lưu phân công cho sinh viên này">
                                <Button
                                    type="primary"
                                    size="small"
                                    icon={<SaveOutlined />}
                                    loading={assignMutation.isPending}
                                    onClick={() => handleSaveSingleRow(record)}
                                >
                                    Lưu
                                </Button>
                            </Tooltip>
                        )}
                        {canCancel && (
                            <Popconfirm
                                title="Hủy phân công GVHD?"
                                description="Sinh viên sẽ quay về trạng thái chưa phân công GVHD."
                                okText="Hủy phân công"
                                cancelText="Đóng"
                                okButtonProps={{ danger: true }}
                                onConfirm={() => cancelMutation.mutate(record.advisorAssignment.id)}
                            >
                                <Button
                                    danger
                                    size="small"
                                    icon={<DeleteOutlined />}
                                    loading={cancelMutation.isPending}
                                >
                                    Hủy
                                </Button>
                            </Popconfirm>
                        )}
                    </Space>
                );
            },
        },
    ];

    if (!semesterId) {
        return (
            <div className="bg-white rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-500">
                Vui lòng chọn đợt đồ án để quản lý phân công giảng viên hướng dẫn.
            </div>
        );
    }

    return (
        <QueryPanel query={dashboardQuery}>
            <div className="space-y-4">
                {!isDeadlinePassed && semester?.registrationDeadline && (
                    <Alert
                        type="info"
                        showIcon
                        icon={<InfoCircleOutlined />}
                        message={`Cổng đăng ký chính thức vẫn đang mở đến ${dayjs(semester.registrationDeadline).format('DD/MM/YYYY HH:mm')}`}
                        description="Viện nên thực hiện phân công GVHD sau khi hết giờ kết thúc đăng ký để danh sách sinh viên chưa đăng ký được chốt chính xác."
                    />
                )}

                {/* KPI Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
                        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            SV chưa đăng ký đề tài
                        </div>
                        <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                            {summary.totalUnregisteredStudents ?? 0}
                        </div>
                        <div className="text-xs text-slate-500 mt-1">
                            Trên tổng {summary.totalActiveEnrolled ?? 0} SV tham gia đợt
                        </div>
                    </div>
                    <div className="bg-white rounded-xl border border-teal-200 bg-teal-50/40 p-4 shadow-xs">
                        <div className="text-xs font-semibold uppercase tracking-wide text-teal-800">
                            Đã phân công chờ ĐK đề tài
                        </div>
                        <div className="text-2xl font-bold text-teal-900 mt-1 tabular-nums">
                            {summary.totalAssignedWaitingTopic ?? 0}
                        </div>
                        <div className="text-xs text-teal-700 mt-1">
                            Đã chọn đề tài: {summary.totalTopicRegisteredFromAssignment ?? 0} SV
                        </div>
                    </div>
                    <div className="bg-white rounded-xl border border-blue-200 bg-blue-50/40 p-4 shadow-xs">
                        <div className="text-xs font-semibold uppercase tracking-wide text-blue-800">
                            Tổng chỉ tiêu GVHD còn trống
                        </div>
                        <div className="text-2xl font-bold text-blue-900 mt-1 tabular-nums">
                            {summary.totalAvailableSlots ?? 0}
                        </div>
                        <div className="text-xs text-blue-700 mt-1">
                            Trên {lecturers.length} GVHD tham gia đợt (tối đa 10 SV/GV)
                        </div>
                    </div>
                    <div className="bg-white rounded-xl border border-amber-200 bg-amber-50/40 p-4 shadow-xs">
                        <div className="text-xs font-semibold uppercase tracking-wide text-amber-800">
                            Hạn ĐK đề tài (+5 ngày)
                        </div>
                        <div className="text-base font-bold text-amber-900 mt-1 tabular-nums">
                            {data?.defaultAssignedDeadline
                                ? dayjs(data.defaultAssignedDeadline).format('DD/MM/YYYY HH:mm')
                                : 'Chưa có hạn đóng ĐK'}
                        </div>
                        <div className="text-xs text-amber-700 mt-1">
                            {summary.totalPendingOptOutAmongUnregistered
                                ? `${summary.totalPendingOptOutAmongUnregistered} SV đang chờ duyệt rút đợt`
                                : 'Hạn mặc định 23:59 ngày thứ 5'}
                        </div>
                    </div>
                </div>

                {/* Lecturer Capacity Bar */}
                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <UserSwitchOutlined className="text-teal-700" />
                            <h3 className="text-sm font-bold text-slate-900 m-0">
                                Tải hướng dẫn hiện tại của Giảng viên trong đợt
                            </h3>
                        </div>
                        <span className="text-xs text-slate-500">
                            Đã bao gồm SV đã đăng ký và SV đã được phân công GVHD chờ chọn đề tài
                        </span>
                    </div>
                    {lecturers.length === 0 ? (
                        <div className="text-xs text-slate-500 py-2">
                            Chưa có giảng viên nào được gán vào đợt này (vào tab Giảng viên hướng dẫn để phân công chỉ tiêu).
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {lecturers.map((l) => {
                                const projected = projectedCountsByMentor.get(l.lecturerId) ?? l.currentCount;
                                const pct = l.maxCapacity > 0 ? Math.min(100, Math.round((projected / l.maxCapacity) * 100)) : 100;
                                const isFull = projected >= l.maxCapacity;
                                return (
                                    <div key={l.lecturerId} className="rounded-lg border border-slate-200 px-3 py-2 bg-slate-50/50">
                                        <div className="flex items-center justify-between gap-2 text-xs">
                                            <span className="font-semibold text-slate-800 truncate">
                                                {formatMentorLabel(l.lecturer)}
                                            </span>
                                            <Tag color={isFull ? 'error' : projected >= 8 ? 'warning' : 'success'} className="m-0">
                                                {projected}/{l.maxCapacity} SV
                                            </Tag>
                                        </div>
                                        <Progress
                                            percent={pct}
                                            size="small"
                                            showInfo={false}
                                            strokeColor={isFull ? '#E11D48' : projected >= 8 ? '#D97706' : '#0F766E'}
                                            className="mt-1 mb-0"
                                        />
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Action & Filter Toolbar */}
                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2.5 flex-1">
                            <Input
                                allowClear
                                prefix={<SearchOutlined className="text-slate-400" />}
                                placeholder="Tìm MSSV, họ tên, lớp..."
                                className="w-full sm:w-60"
                                value={searchText}
                                onChange={(e) => setSearchText(e.target.value)}
                            />
                            <Select
                                className="w-full sm:w-52"
                                value={statusFilter}
                                onChange={setStatusFilter}
                                options={[
                                    { value: 'ALL', label: 'Tất cả SV chưa đăng ký' },
                                    { value: 'UNASSIGNED', label: 'Chưa phân công GVHD' },
                                    { value: 'ASSIGNED', label: 'Đã phân công (chờ ĐK)' },
                                    { value: 'OPT_OUT_PENDING', label: 'Đang chờ duyệt rút đợt' },
                                ]}
                            />
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-medium text-slate-600 whitespace-nowrap">
                                    Hạn SV ĐK đề tài:
                                </span>
                                <DatePicker
                                    showTime={{ format: 'HH:mm' }}
                                    format="DD/MM/YYYY HH:mm"
                                    value={customDeadline}
                                    onChange={setCustomDeadline}
                                    placeholder="Hạn đăng ký đề tài"
                                    className="w-44"
                                />
                            </div>
                        </div>

                        <Space wrap>
                            <Button
                                icon={<ReloadOutlined />}
                                onClick={() => dashboardQuery.refetch()}
                                loading={dashboardQuery.isFetching}
                            >
                                Làm mới
                            </Button>
                            <Button
                                icon={<ThunderboltOutlined />}
                                loading={suggestMutation.isPending}
                                onClick={() => suggestMutation.mutate({})}
                            >
                                Gợi ý phân công cân bằng
                            </Button>
                            <Button
                                type="primary"
                                icon={<CheckOutlined />}
                                disabled={pendingDraftEntries.length === 0}
                                loading={assignMutation.isPending}
                                onClick={handleConfirmAllDrafts}
                            >
                                {`Xác nhận phân công (${pendingDraftEntries.length})`}
                            </Button>
                        </Space>
                    </div>

                    {suggestionMeta && (
                        <Alert
                            type={suggestionMeta.unassignableStudents?.length > 0 ? 'warning' : 'success'}
                            showIcon
                            closable
                            onClose={() => setSuggestionMeta(null)}
                            message={`Xem trước gợi ý phân công: ${suggestionMeta.suggestions?.length || 0} sinh viên được ghép GVHD cân bằng tải`}
                            description={
                                (suggestionMeta.skippedStudents?.length > 0 || suggestionMeta.unassignableStudents?.length > 0)
                                    ? `Bỏ qua ${suggestionMeta.skippedStudents?.length || 0} SV có đơn không tham gia đợt; ${suggestionMeta.unassignableStudents?.length || 0} SV chưa đủ slot GVHD.`
                                    : 'Bạn có thể chỉnh sửa trực tiếp GVHD trên từng dòng trước khi bấm Xác nhận phân công.'
                            }
                        />
                    )}
                </div>

                {/* Students Table */}
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
                    <div className="overflow-x-auto">
                        <Table
                            rowKey="studentId"
                            loading={dashboardQuery.isFetching}
                            columns={columns}
                            dataSource={filteredStudents}
                            pagination={{ pageSize: 12, showSizeChanger: true }}
                            scroll={{ x: 'max-content' }}
                            locale={{
                                emptyText: (
                                    <div className="py-8 text-center text-slate-500 text-sm">
                                        Không có sinh viên nào chưa đăng ký đề tài trong bộ lọc hiện tại.
                                    </div>
                                ),
                            }}
                        />
                    </div>
                </div>
            </div>
        </QueryPanel>
    );
}

