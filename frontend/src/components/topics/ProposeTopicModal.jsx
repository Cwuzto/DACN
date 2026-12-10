import { useState, useMemo, useEffect } from 'react';
import {
    Modal,
    Button,
    Input,
    Avatar,
    Spin,
    Empty,
    Progress,
    message,
} from 'antd';
import {
    BulbOutlined,
    CalendarOutlined,
    CheckCircleFilled,
    CloseCircleOutlined,
    CloseOutlined,
    MailOutlined,
    SearchOutlined,
    SendOutlined,
    TeamOutlined,
    UserOutlined,
    BookOutlined,
    InfoCircleOutlined,
} from '@ant-design/icons';
import useMobileViewport from '../../hooks/useMobileViewport';

const ACADEMIC_TITLE_LABELS = {
    PHO_GIAO_SU: 'PGS.TS',
    TIEN_SI: 'TS',
    THAC_SI: 'ThS',
};

const AVATAR_BG_COLORS = [
    '#0F766E',
    '#0E7490',
    '#0369A1',
    '#1D4ED8',
    '#4338CA',
    '#047857',
];

const formatAcademicTitle = (title) => ACADEMIC_TITLE_LABELS[title] || '';

const getMentorDisplayName = (mentor) => {
    if (!mentor) return '';
    const prefix = formatAcademicTitle(mentor.academicTitle);
    return prefix ? `${prefix}. ${mentor.fullName}` : mentor.fullName;
};

const getInitials = (fullName) => {
    const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'GV';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[parts.length - 2][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const getAvatarColor = (id) => {
    const num = Number(id) || 0;
    return AVATAR_BG_COLORS[Math.abs(num) % AVATAR_BG_COLORS.length];
};

const getQuotaStatus = (mentor) => {
    const current = Number(mentor?.currentStudents ?? 0);
    const max = Number(mentor?.maxStudents ?? 10);
    const remaining = Math.max(0, max - current);
    const isFull = Boolean(mentor?.isFull) || remaining <= 0;

    if (isFull) {
        return {
            current,
            max,
            remaining: 0,
            isFull: true,
            label: 'Đã đủ chỉ tiêu',
            badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
            progressColor: '#E11D48',
        };
    }
    if (current >= 8 || remaining <= 2) {
        return {
            current,
            max,
            remaining,
            isFull: false,
            label: `${current} / ${max} SV`,
            badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
            progressColor: '#D97706',
        };
    }
    return {
        current,
        max,
        remaining,
        isFull: false,
        label: `${current} / ${max} SV`,
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        progressColor: '#0F766E',
    };
};

export default function ProposeTopicModal({
    open,
    onCancel,
    onSubmit,
    submitting = false,
    catalogs = [],
    defaultCatalogId = null,
    onCatalogChange,
    mentors = [],
    mentorsLoading = false,
    semesterName = '',
    lockedMentor = null,
}) {
    const { isCompact } = useMobileViewport();
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [projectCatalogId, setProjectCatalogId] = useState(defaultCatalogId || undefined);
    const [mentorId, setMentorId] = useState(null);
    const [mentorSearch, setMentorSearch] = useState('');

    useEffect(() => {
        if (open) {
            const initialCatalog = defaultCatalogId || catalogs?.[0]?.id || undefined;
            setProjectCatalogId(initialCatalog);
            setMentorSearch('');
            if (lockedMentor?.id) {
                setMentorId(lockedMentor.id);
            }
        }
    }, [open, defaultCatalogId, catalogs, lockedMentor?.id]);

    // If mentors list changes (e.g. catalog switched) and selected mentor is no longer present or is full, clear selection
    useEffect(() => {
        if (lockedMentor?.id) {
            setMentorId(lockedMentor.id);
            return;
        }
        if (!mentorId) return;
        const found = mentors.find((m) => Number(m.id) === Number(mentorId));
        if (!found || getQuotaStatus(found).isFull) {
            setMentorId(null);
        }
    }, [mentors, mentorId, lockedMentor?.id]);

    const effectiveMentors = useMemo(() => {
        if (!lockedMentor?.id) return mentors;
        const matched = mentors.find((m) => Number(m.id) === Number(lockedMentor.id));
        if (matched) return [matched];
        return [lockedMentor];
    }, [mentors, lockedMentor]);

    const filteredMentors = useMemo(() => {
        const query = mentorSearch.trim().toLowerCase();
        const list = effectiveMentors.filter((m) => {
            if (!query) return true;
            const areas = Array.isArray(m.expertiseAreas) ? m.expertiseAreas : [];
            const fullName = (m.fullName || '').toLowerCase();
            const dept = (m.department || '').toLowerCase();
            const titleLabel = formatAcademicTitle(m.academicTitle).toLowerCase();
            const areaMatch = areas.some((a) => String(a || '').toLowerCase().includes(query));
            return (
                fullName.includes(query) ||
                dept.includes(query) ||
                titleLabel.includes(query) ||
                areaMatch
            );
        });

        return [...list].sort((a, b) => {
            const fullA = getQuotaStatus(a).isFull ? 1 : 0;
            const fullB = getQuotaStatus(b).isFull ? 1 : 0;
            if (fullA !== fullB) return fullA - fullB;
            return (a.fullName || '').localeCompare(b.fullName || '', 'vi');
        });
    }, [effectiveMentors, mentorSearch]);

    const selectedMentor = useMemo(
        () => effectiveMentors.find((m) => Number(m.id) === Number(mentorId)) || lockedMentor || null,
        [effectiveMentors, mentorId, lockedMentor]
    );

    const handleCatalogSelectChange = (val) => {
        const nextId = Number(val);
        setProjectCatalogId(nextId);
        setMentorId(null);
        if (typeof onCatalogChange === 'function') {
            onCatalogChange(nextId);
        }
    };

    const handleSelectMentor = (mentor) => {
        if (lockedMentor?.id) return;
        if (getQuotaStatus(mentor).isFull) return;
        setMentorId(mentor.id);
    };

    const handleCardKeyDown = (e, mentor) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleSelectMentor(mentor);
        }
    };

    const handleClose = () => {
        if (submitting) return;
        onCancel?.();
    };

    const handleFormSubmit = async () => {
        const trimmedTitle = title.trim();
        if (!trimmedTitle) {
            message.warning('Vui lòng nhập tên đề tài đề xuất.');
            return;
        }
        const targetCatalogId = projectCatalogId || defaultCatalogId || catalogs?.[0]?.id;
        if (!targetCatalogId) {
            message.warning('Vui lòng chọn loại đồ án.');
            return;
        }
        if (!mentorId) {
            message.warning('Vui lòng chọn Giảng viên hướng dẫn ở cột bên phải.');
            return;
        }
        if (!lockedMentor?.id && selectedMentor && getQuotaStatus(selectedMentor).isFull) {
            message.warning('Giảng viên đã đủ chỉ tiêu hướng dẫn. Vui lòng chọn giảng viên khác.');
            return;
        }

        const success = await onSubmit?.({
            title: trimmedTitle,
            description: description.trim(),
            mentorId: Number(mentorId),
            projectCatalogId: Number(targetCatalogId),
        });

        if (success !== false) {
            setTitle('');
            setDescription('');
            setMentorId(null);
            setMentorSearch('');
        }
    };

    const selectedQuota = selectedMentor ? getQuotaStatus(selectedMentor) : null;
    const queryLower = mentorSearch.trim().toLowerCase();

    return (
        <Modal
            open={open}
            onCancel={handleClose}
            footer={null}
            closable={false}
            centered
            width={isCompact ? 'calc(100vw - 24px)' : 940}
            styles={{
                content: { padding: 0, overflow: 'hidden', borderRadius: 16 },
                body: { padding: 0 },
            }}
        >
            {/* Header Banner Gradient */}
            <div className="bg-gradient-to-r from-[#0F766E] via-[#0D9488] to-[#0E7490] px-4 sm:px-6 py-4 sm:py-5 text-white">
                <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3.5">
                        <div className="w-11 h-11 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0 text-xl backdrop-blur-sm">
                            <BulbOutlined />
                        </div>
                        <div>
                            <div className="flex flex-wrap items-center gap-2.5">
                                <h2 className="text-lg font-bold tracking-tight text-white m-0">
                                    Đề xuất Đề tài Tự do
                                </h2>
                                {semesterName && (
                                    <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-0.5 rounded-full bg-white/15 border border-white/25 text-teal-50">
                                        <CalendarOutlined />
                                        {semesterName}
                                    </span>
                                )}
                            </div>
                            <p className="text-xs sm:text-sm text-teal-50/90 mt-1 mb-0">
                                Chủ động đề xuất ý tưởng nghiên cứu và chọn Giảng viên hướng dẫn phù hợp theo chuyên môn và chỉ tiêu còn trống.
                            </p>
                        </div>
                    </div>
                    <Button
                        type="text"
                        icon={<CloseOutlined />}
                        onClick={handleClose}
                        disabled={submitting}
                        aria-label="Đóng"
                        style={{ color: '#FFFFFF' }}
                        className="hover:!bg-white/15 shrink-0"
                    />
                </div>
            </div>

            {/* 2-Column Body */}
            <div className="p-3.5 sm:p-6 bg-slate-50/80">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    {/* Left Column: Topic Details + Selected Mentor Preview */}
                    <div className="lg:col-span-6 space-y-4">
                        <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 sm:p-5 shadow-sm space-y-4">
                            <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                                <BookOutlined className="text-[#0F766E] text-base" />
                                <h3 className="text-sm font-bold text-slate-800 m-0">
                                    Thông tin đề tài đề xuất
                                </h3>
                            </div>

                            {/* Tên đề tài đề xuất */}
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                    Tên đề tài đề xuất <span className="text-rose-500">*</span>
                                </label>
                                <Input
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                    maxLength={200}
                                    showCount
                                    placeholder="VD: Xây dựng hệ thống gợi ý học tập cá nhân hóa ứng dụng RAG và LLM"
                                    size="middle"
                                />
                            </div>

                            {/* Mô tả mục tiêu & Phạm vi dự kiến */}
                            <div>
                                <div className="flex items-center justify-between gap-2 mb-1.5">
                                    <label className="block text-xs font-semibold text-slate-700 m-0">
                                        Mô tả mục tiêu & Phạm vi dự kiến
                                    </label>
                                    <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                                        {description.length} / 1500
                                    </span>
                                </div>
                                <Input.TextArea
                                    rows={5}
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    maxLength={1500}
                                    styles={{ textarea: { resize: 'none' } }}
                                    placeholder="Trình bày ngắn gọn bối cảnh bài toán, hướng tiếp cận công nghệ và sản phẩm dự kiến hoàn thành..."
                                />
                                <div className="mt-3 rounded-lg bg-teal-50/70 border border-teal-200/70 px-3.5 py-2.5">
                                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F766E] mb-1">
                                        <InfoCircleOutlined />
                                        <span>Gợi ý nội dung nên có để GVHD dễ duyệt</span>
                                    </div>
                                    <ul className="m-0 pl-4 text-xs text-slate-600 space-y-0.5 leading-relaxed">
                                        <li>
                                            <strong className="text-slate-700">Bài toán thực tế:</strong> Vấn đề cần giải quyết và đối tượng sử dụng.
                                        </li>
                                        <li>
                                            <strong className="text-slate-700">Công nghệ / Phương pháp:</strong> Kiến trúc, mô hình hoặc công cụ dự kiến áp dụng.
                                        </li>
                                        <li>
                                            <strong className="text-slate-700">Kết quả dự kiến:</strong> Ứng dụng demo, bộ dữ liệu hoặc chỉ số đánh giá đạt được.
                                        </li>
                                    </ul>
                                </div>
                            </div>
                        </div>

                        {/* Selected Mentor Preview Card */}
                        {selectedMentor ? (
                            <div className="bg-white rounded-xl border-2 border-[#0F766E]/35 p-4 shadow-sm">
                                <div className="flex items-center justify-between gap-2 mb-3">
                                    <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#0F766E]">
                                        <CheckCircleFilled />
                                        {lockedMentor?.id ? 'GVHD được Viện phân công' : 'Giảng viên hướng dẫn đã chọn'}
                                    </span>
                                    {!lockedMentor?.id && (
                                        <Button
                                            type="link"
                                            size="small"
                                            icon={<CloseCircleOutlined />}
                                            onClick={() => setMentorId(null)}
                                            className="!p-0 !h-auto text-slate-500 hover:!text-rose-600"
                                        >
                                            Bỏ chọn
                                        </Button>
                                    )}
                                </div>

                                <div className="flex items-start gap-3">
                                    <Avatar
                                        size={46}
                                        src={selectedMentor.avatarUrl || undefined}
                                        style={{
                                            backgroundColor: getAvatarColor(selectedMentor.id),
                                            flexShrink: 0,
                                            fontWeight: 700,
                                        }}
                                    >
                                        {getInitials(selectedMentor.fullName)}
                                    </Avatar>
                                    <div className="min-w-0 flex-1">
                                        <div className="text-sm font-bold text-slate-900 truncate">
                                            {getMentorDisplayName(selectedMentor)}
                                        </div>
                                        <div className="text-xs text-slate-500 mt-0.5 truncate">
                                            {selectedMentor.department || 'Chưa cập nhật bộ môn'}
                                        </div>
                                        {selectedMentor.email && (
                                            <div className="inline-flex items-center gap-1 text-xs text-slate-500 mt-0.5 truncate max-w-full">
                                                <MailOutlined className="text-slate-400" />
                                                <span className="truncate">{selectedMentor.email}</span>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Expertise Pills */}
                                <div className="mt-3 flex flex-wrap gap-1.5">
                                    {selectedMentor.expertiseAreas?.length > 0 ? (
                                        selectedMentor.expertiseAreas.map((area) => (
                                            <span
                                                key={area}
                                                className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-teal-50 text-teal-800 border border-teal-200"
                                            >
                                                {area}
                                            </span>
                                        ))
                                    ) : (
                                        <span className="text-xs italic text-slate-400">
                                            Chưa cập nhật chuyên môn
                                        </span>
                                    )}
                                </div>

                                {/* Capacity Progress Bar */}
                                {selectedQuota && (
                                    <div className="mt-3 pt-2.5 border-t border-slate-100">
                                        <div className="flex items-center justify-between text-xs mb-1">
                                            <span className="text-slate-600 font-medium">
                                                Tải hướng dẫn hiện tại
                                            </span>
                                            <span className="font-semibold text-slate-800">
                                                {selectedQuota.current} / {selectedQuota.max} SV (còn {selectedQuota.remaining} chỗ)
                                            </span>
                                        </div>
                                        <Progress
                                            percent={Math.min(100, Math.round((selectedQuota.current / Math.max(1, selectedQuota.max)) * 100))}
                                            showInfo={false}
                                            size="small"
                                            strokeColor={selectedQuota.progressColor}
                                            trailColor="#E2E8F0"
                                        />
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="bg-white/90 rounded-xl border border-dashed border-teal-300 p-4 flex items-center gap-3.5">
                                <div className="w-10 h-10 rounded-full bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0 text-lg">
                                    <UserOutlined />
                                </div>
                                <div>
                                    <div className="text-xs font-bold text-slate-800">
                                        Chưa chọn Giảng viên hướng dẫn
                                    </div>
                                    <div className="text-xs text-slate-500 mt-0.5">
                                        Hãy tìm kiếm ở cột bên phải để chọn GVHD phù hợp với chuyên môn đề tài của bạn.
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Right Column: Mentor Picker by Expertise */}
                    <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200/90 p-3.5 sm:p-5 shadow-sm flex flex-col">
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 mb-3">
                            <div className="flex items-center gap-2">
                                <TeamOutlined className="text-[#0F766E] text-base" />
                                <h3 className="text-sm font-bold text-slate-800 m-0">
                                    {lockedMentor?.id ? 'Giảng viên hướng dẫn được phân công' : 'Chọn Giảng viên theo Chuyên môn'}
                                </h3>
                            </div>
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                {filteredMentors.length} GVHD
                            </span>
                        </div>

                        {lockedMentor?.id && (
                            <div className="mb-3 rounded-lg bg-teal-50 border border-teal-200 px-3 py-2 text-xs text-teal-900">
                                Viện đã phân công cố định GVHD cho bạn trong đợt gia hạn này. Hãy nhập tên đề tài đã thống nhất với giảng viên ở cột bên trái.
                            </div>
                        )}

                        {/* Search Input */}
                        <Input
                            prefix={<SearchOutlined className="text-slate-400" />}
                            placeholder="Tìm theo tên giảng viên, bộ môn hoặc chuyên môn..."
                            value={mentorSearch}
                            onChange={(e) => setMentorSearch(e.target.value)}
                            allowClear
                            size="middle"
                            className="mb-3"
                        />

                        {/* Interactive Mentor Cards */}
                        <div className="max-h-[420px] overflow-y-auto pr-1 space-y-2.5">
                            {mentorsLoading ? (
                                <div className="py-16 flex flex-col items-center justify-center gap-2">
                                    <Spin size="default" />
                                    <span className="text-xs text-slate-500">Đang tải danh sách giảng viên...</span>
                                </div>
                            ) : filteredMentors.length === 0 ? (
                                <div className="py-12">
                                    <Empty
                                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                                        description="Không tìm thấy giảng viên phù hợp với bộ lọc"
                                    />
                                </div>
                            ) : (
                                filteredMentors.map((mentor) => {
                                    const quota = getQuotaStatus(mentor);
                                    const isSelected = Number(mentorId) === Number(mentor.id);
                                    const areas = Array.isArray(mentor.expertiseAreas) ? mentor.expertiseAreas : [];

                                    return (
                                        <div
                                            key={mentor.id}
                                            role="button"
                                            tabIndex={quota.isFull ? -1 : 0}
                                            aria-disabled={quota.isFull}
                                            aria-pressed={isSelected}
                                            onClick={() => handleSelectMentor(mentor)}
                                            onKeyDown={(e) => handleCardKeyDown(e, mentor)}
                                            className={`rounded-xl border p-3.5 transition-all outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
                                                quota.isFull
                                                    ? 'border-slate-200 bg-slate-50/90 opacity-60 cursor-not-allowed'
                                                    : isSelected
                                                    ? 'border-[#0F766E] bg-teal-50/50 shadow-sm cursor-pointer'
                                                    : 'border-slate-200 bg-white hover:border-teal-300 hover:bg-slate-50/50 cursor-pointer'
                                            }`}
                                        >
                                            <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-2.5">
                                                <div className="flex items-start gap-3 min-w-0">
                                                    <Avatar
                                                        size={40}
                                                        src={mentor.avatarUrl || undefined}
                                                        style={{
                                                            backgroundColor: getAvatarColor(mentor.id),
                                                            flexShrink: 0,
                                                            fontWeight: 700,
                                                            fontSize: 13,
                                                        }}
                                                    >
                                                        {getInitials(mentor.fullName)}
                                                    </Avatar>
                                                    <div className="min-w-0">
                                                        <div className="text-sm font-bold text-slate-900 leading-snug truncate">
                                                            {getMentorDisplayName(mentor)}
                                                        </div>
                                                        <div className="text-xs text-slate-500 mt-0.5 truncate">
                                                            {mentor.department || 'Chưa cập nhật bộ môn'}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-2 shrink-0">
                                                    <span
                                                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${quota.badgeClass}`}
                                                    >
                                                        {quota.label}
                                                    </span>
                                                    {isSelected && (
                                                        <CheckCircleFilled className="text-[#0F766E] text-lg" />
                                                    )}
                                                </div>
                                            </div>

                                            {/* Expertise Tags */}
                                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                                                {areas.length > 0 ? (
                                                    areas.map((area) => {
                                                        const isMatched =
                                                            queryLower.length > 0 && area.toLowerCase().includes(queryLower);
                                                        return (
                                                            <span
                                                                key={area}
                                                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] border ${
                                                                    isMatched
                                                                        ? 'bg-teal-600 text-white border-teal-600 font-semibold'
                                                                        : 'bg-teal-50 text-teal-800 border-teal-200 font-medium'
                                                                }`}
                                                            >
                                                                {area}
                                                            </span>
                                                        );
                                                    })
                                                ) : (
                                                    <span className="text-[11px] italic text-slate-400">
                                                        Chưa cập nhật chuyên môn
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* Footer */}
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-500">
                    {selectedMentor ? (
                        <span>
                            Đề xuất sẽ được gửi tới <strong className="text-slate-800">{getMentorDisplayName(selectedMentor)}</strong> để xem xét và phê duyệt.
                        </span>
                    ) : (
                        <span>Vui lòng điền tên đề tài và chọn Giảng viên hướng dẫn trước khi gửi.</span>
                    )}
                </div>
                <div className="flex items-center justify-end gap-2.5 w-full sm:w-auto">
                    <Button className="min-h-[40px] sm:min-h-0" onClick={handleClose} disabled={submitting}>
                        Hủy
                    </Button>
                    <Button
                        type="primary"
                        icon={<SendOutlined />}
                        className="min-h-[40px] sm:min-h-0"
                        loading={submitting}
                        onClick={handleFormSubmit}
                        style={{ backgroundColor: '#0F766E', borderColor: '#0F766E' }}
                    >
                        Gửi đề xuất đề tài
                    </Button>
                </div>
            </div>
        </Modal>
    );
}
