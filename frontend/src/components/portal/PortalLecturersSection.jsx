import { useState, useMemo } from 'react';
import {
    SearchOutlined,
    MailOutlined,
    TeamOutlined,
    DownOutlined,
    UpOutlined,
    BookOutlined,
} from '@ant-design/icons';

const TITLE_MAP = {
    GIAO_SU: 'GS. TS.',
    PHO_GIAO_SU: 'PGS. TS.',
    TIEN_SI: 'TS.',
    THAC_SI: 'ThS.',
    CU_NHAN: 'CN.',
    KY_SU: 'KS.',
};

function formatLecturerName(lec) {
    const rawTitle = String(lec?.academicTitle || '').trim();
    if (!rawTitle) return lec?.fullName || 'Giảng viên';
    const mapped = TITLE_MAP[rawTitle.toUpperCase()] || rawTitle;
    return `${mapped} ${lec?.fullName || ''}`.trim();
}

function getInitials(fullName) {
    if (!fullName) return 'GV';
    const parts = fullName.trim().split(/\s+/);
    if (parts.length >= 2) {
        return (parts[parts.length - 2][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return fullName.slice(0, 2).toUpperCase();
}

function normalizeExpertise(lec) {
    if (Array.isArray(lec?.expertiseAreas)) {
        return lec.expertiseAreas
            .map((item) => (typeof item === 'string' ? item.trim() : ''))
            .filter(Boolean);
    }
    if (typeof lec?.expertiseAreas === 'string' && lec.expertiseAreas.trim()) {
        return lec.expertiseAreas
            .split(/[,;|]/)
            .map((item) => item.trim())
            .filter(Boolean);
    }
    return [];
}

export default function PortalLecturersSection({
    section,
    lecturers = [],
    isLoading = false,
    isRegistrationOpen = false,
}) {
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedDepartment, setSelectedDepartment] = useState('ALL');
    const [expanded, setExpanded] = useState(false);

    const departments = useMemo(() => {
        const set = new Set();
        for (const lec of lecturers) {
            const dept = String(lec?.department || '').trim();
            if (dept) set.add(dept);
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
    }, [lecturers]);

    const filteredLecturers = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return lecturers.filter((lec) => {
            if (selectedDepartment !== 'ALL') {
                const dept = String(lec?.department || '').trim();
                if (dept !== selectedDepartment) return false;
            }
            if (q) {
                const nameMatch = String(lec?.fullName || '').toLowerCase().includes(q);
                const emailMatch = String(lec?.email || '').toLowerCase().includes(q);
                const deptMatch = String(lec?.department || '').toLowerCase().includes(q);
                const expertiseList = normalizeExpertise(lec);
                const expertiseMatch = expertiseList.some((tag) => tag.toLowerCase().includes(q));
                if (!nameMatch && !emailMatch && !deptMatch && !expertiseMatch) return false;
            }
            return true;
        });
    }, [lecturers, searchQuery, selectedDepartment]);

    const visibleLecturers = expanded ? filteredLecturers : filteredLecturers.slice(0, 8);
    const hasMore = filteredLecturers.length > 8;

    return (
        <section id="lecturers" className="scroll-mt-[72px] bg-[#F2F7F6] portal-dot-bg py-10 lg:py-14 border-b border-slate-200/80">
            <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12">
                {/* Header */}
                <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 mb-7 lg:mb-8">
                    <div className="max-w-2xl">
                        <div className="text-[12.5px] font-semibold uppercase tracking-wider text-[#0D9488]">
                            {section?.eyebrow || 'Đội ngũ giảng viên'}
                        </div>
                        <h2 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-[1.3]">
                            {section?.title || 'Tra cứu Giảng viên & Hướng nghiên cứu'}
                        </h2>
                        <p className="mt-2.5 text-[15px] text-slate-600 leading-relaxed">
                            {section?.description || 'Tìm kiếm giảng viên hướng dẫn theo chuyên môn, bộ môn và chỉ tiêu tiếp nhận sinh viên trong học kỳ.'}
                        </p>
                    </div>

                    {lecturers.length > 0 && (
                        <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200/90 text-[13px] text-slate-600 shrink-0 self-start lg:self-auto portal-nums shadow-2xs">
                            <TeamOutlined className="text-[#0D9488]" />
                            <span>
                                Hiển thị <strong className="text-slate-900">{filteredLecturers.length}</strong> / {lecturers.length} giảng viên
                            </span>
                        </div>
                    )}
                </div>

                {/* Filter Bar */}
                <div className="flex flex-col sm:flex-row gap-3">
                    <div className="relative flex-1 min-w-0">
                        <SearchOutlined className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                        <input
                            type="search"
                            value={searchQuery}
                            onChange={(e) => {
                                setSearchQuery(e.target.value);
                                setExpanded(false);
                            }}
                            placeholder="Tìm theo tên giảng viên, email hoặc chuyên môn..."
                            aria-label="Tìm kiếm giảng viên"
                            className="w-full h-11 pl-10 pr-4 rounded-xl bg-white border border-slate-200/90 text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0D9488] focus:ring-2 focus:ring-[#0D9488]/15 transition-colors"
                        />
                    </div>

                    <div className="sm:w-64 shrink-0">
                        <select
                            value={selectedDepartment}
                            onChange={(e) => {
                                setSelectedDepartment(e.target.value);
                                setExpanded(false);
                            }}
                            aria-label="Lọc theo bộ môn"
                            className="w-full h-11 px-3.5 rounded-xl bg-white border border-slate-200/90 text-[14px] text-slate-800 focus:outline-none focus:border-[#0D9488] focus:ring-2 focus:ring-[#0D9488]/15 cursor-pointer transition-colors"
                        >
                            <option value="ALL">Tất cả bộ môn</option>
                            {departments.map((dept) => (
                                <option key={dept} value={dept}>
                                    {dept}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                {/* Content */}
                {isLoading ? (
                    <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                        {[1, 2, 3, 4].map((item) => (
                            <div
                                key={item}
                                className="rounded-2xl bg-white border border-slate-200/80 p-5 animate-pulse space-y-4"
                            >
                                <div className="flex items-center gap-3.5">
                                    <div className="w-12 h-12 rounded-xl bg-slate-100" />
                                    <div className="flex-1 space-y-2">
                                        <div className="h-4 w-3/4 bg-slate-100 rounded" />
                                        <div className="h-3 w-1/2 bg-slate-100 rounded" />
                                    </div>
                                </div>
                                <div className="h-3 w-full bg-slate-100 rounded" />
                                <div className="h-8 w-full bg-slate-100 rounded-lg" />
                            </div>
                        ))}
                    </div>
                ) : filteredLecturers.length === 0 ? (
                    <div className="mt-6 rounded-2xl bg-white border border-slate-200/90 px-6 py-10 text-center">
                        <BookOutlined className="text-2xl text-slate-400" />
                        <h3 className="mt-3 text-[16px] font-semibold text-slate-900">
                            {lecturers.length === 0
                                ? 'Chưa có danh sách giảng viên công khai'
                                : 'Không tìm thấy giảng viên phù hợp'}
                        </h3>
                        <p className="mt-1.5 text-[14px] text-slate-500 max-w-md mx-auto">
                            {lecturers.length === 0
                                ? 'Danh sách giảng viên hướng dẫn cho học kỳ này đang được Văn phòng Viện cập nhật.'
                                : 'Thử thay đổi từ khóa tìm kiếm hoặc chọn bộ môn khác để xem thêm giảng viên.'}
                        </p>
                    </div>
                ) : (
                    <>
                        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                            {visibleLecturers.map((lec) => {
                                const maxSlots = Number(lec.maxSlots) > 0 ? Number(lec.maxSlots) : 10;
                                const mentoredCount = Math.min(
                                    maxSlots,
                                    lec.activeMentoredCount ?? lec._count?.mentoredTopics ?? (lec.mentoredTopics?.length ?? 0),
                                );
                                const remaining = Math.max(0, maxSlots - mentoredCount);
                                const isFull = remaining === 0;
                                const fillPercent = Math.min(100, Math.round((mentoredCount / maxSlots) * 100));
                                const expertiseTags = normalizeExpertise(lec).slice(0, 3);
                                const initials = getInitials(lec.fullName);

                                return (
                                    <article
                                        key={lec.id}
                                        className="portal-card-interactive rounded-2xl bg-white border border-slate-200/90 p-5 flex flex-col justify-between"
                                    >
                                        <div>
                                            {/* Identity */}
                                            <div className="flex items-start gap-3.5">
                                                {lec.avatarUrl ? (
                                                    <img
                                                        src={lec.avatarUrl}
                                                        alt={lec.fullName}
                                                        className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                                                    />
                                                ) : (
                                                    <div className="w-12 h-12 rounded-xl bg-[#F0FDFA] border border-[#99F6E4] text-[#0F766E] font-bold text-[15px] flex items-center justify-center shrink-0">
                                                        {initials}
                                                    </div>
                                                )}

                                                <div className="min-w-0 flex-1">
                                                    <h3 className="text-[15.5px] font-bold text-slate-900 leading-[1.35] truncate" title={formatLecturerName(lec)}>
                                                        {formatLecturerName(lec)}
                                                    </h3>
                                                    <div className="mt-0.5 text-[13px] text-slate-500 truncate" title={lec.department || 'Viện Công nghệ Số'}>
                                                        {lec.department || 'Viện Công nghệ Số'}
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Expertise Tags (max 3) */}
                                            {expertiseTags.length > 0 && (
                                                <div className="mt-4 flex flex-wrap gap-1.5">
                                                    {expertiseTags.map((tag, idx) => (
                                                        <span
                                                            key={idx}
                                                            className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[12px] font-medium max-w-full truncate"
                                                        >
                                                            {tag}
                                                        </span>
                                                    ))}
                                                </div>
                                            )}

                                            {/* Email */}
                                            {lec.email && (
                                                <div className="mt-4 flex items-center gap-2 text-[13px] text-slate-600 min-w-0">
                                                    <MailOutlined className="text-slate-400 shrink-0" />
                                                    <a
                                                        href={`mailto:${lec.email}`}
                                                        className="truncate hover:text-[#0D9488] transition-colors"
                                                    >
                                                        {lec.email}
                                                    </a>
                                                </div>
                                            )}
                                        </div>

                                        {/* Quota Footer with Smooth Progress Bar */}
                                        <div className="mt-5 pt-4 border-t border-slate-100 space-y-2.5">
                                            <div className="flex items-center justify-between gap-2 text-[12.5px] portal-nums">
                                                <span className="text-slate-600 font-medium">
                                                    Đang hướng dẫn{' '}
                                                    <strong className="text-slate-900">
                                                        {mentoredCount}/{maxSlots}
                                                    </strong>
                                                </span>
                                                {!isRegistrationOpen ? (
                                                    <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold">
                                                        Đã đóng đăng ký
                                                    </span>
                                                ) : isFull ? (
                                                    <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold">
                                                        Đã đủ chỉ tiêu
                                                    </span>
                                                ) : (
                                                    <span className="px-2.5 py-0.5 rounded-full bg-[#F0FDFA] text-[#0F766E] border border-[#99F6E4] font-semibold">
                                                        Còn nhận {remaining} SV
                                                    </span>
                                                )}
                                            </div>
                                            <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                                                <div
                                                    className={`h-full rounded-full transition-all duration-500 ${
                                                        isFull ? 'bg-slate-400' : 'bg-[#0D9488]'
                                                    }`}
                                                    style={{ width: `${fillPercent}%` }}
                                                />
                                            </div>
                                        </div>
                                    </article>
                                );
                            })}
                        </div>

                        {hasMore && (
                            <div className="mt-8 flex justify-center">
                                <button
                                    type="button"
                                    onClick={() => setExpanded((prev) => !prev)}
                                    className="portal-btn inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 text-[14px] font-semibold border border-slate-300 cursor-pointer"
                                >
                                    {expanded ? <UpOutlined className="text-[12px]" /> : <DownOutlined className="text-[12px]" />}
                                    <span>
                                        {expanded
                                            ? 'Thu gọn danh sách'
                                            : `Xem tất cả ${filteredLecturers.length} giảng viên`}
                                    </span>
                                </button>
                            </div>
                        )}
                    </>
                )}
            </div>
        </section>
    );
}
