import { useState, useMemo } from 'react';
import { Button, Input, Modal, Segmented, Table, Tabs, Tag } from 'antd';
import {
    CalendarOutlined,
    PushpinOutlined,
    PaperClipOutlined,
    ArrowRightOutlined,
    DownloadOutlined,
    NotificationOutlined,
    TeamOutlined,
    EnvironmentOutlined,
    ClockCircleOutlined,
    SearchOutlined,
} from '@ant-design/icons';
import useMobileViewport from '../../hooks/useMobileViewport';
import { getSafePortalUrl, sanitizePortalHtml } from '../../utils/portalSafety';
import { formatMentorDisplayName } from '../../utils/academicTitle';

const CATEGORY_LABELS = {
    ANNOUNCEMENT: 'Thông báo chung',
    GENERAL: 'Thông báo chung',
    DECISION: 'Quyết định',
    SCHEDULE: 'Lịch trình',
    GUIDE: 'Hướng dẫn',
    URGENT: 'Khẩn cấp',
    DEFENSE: 'Bảo vệ tốt nghiệp',
    REGISTRATION: 'Đăng ký đề tài',
    OUTLINE: 'Duyệt đề cương',
    PROGRESS: 'Theo dõi tiến độ',
    ARCHIVE: 'Lưu chiểu',
    DEADLINE: 'Mốc thời gian',
    SYSTEM: 'Hệ thống',
};

const CATEGORY_BADGE_CLASSES = {
    DEFENSE: 'bg-teal-50 text-teal-800 border border-teal-200',
    REGISTRATION: 'bg-sky-50 text-sky-800 border border-sky-200',
    OUTLINE: 'bg-indigo-50 text-indigo-800 border border-indigo-200',
    PROGRESS: 'bg-amber-50 text-amber-800 border border-amber-200',
    DECISION: 'bg-violet-50 text-violet-800 border border-violet-200',
    URGENT: 'bg-rose-50 text-rose-800 border border-rose-200',
    SCHEDULE: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
    ARCHIVE: 'bg-slate-100 text-slate-700 border border-slate-200',
};

const COUNCIL_ROLE_LABELS = {
    CHAIRMAN: 'Chủ tịch',
    REVIEWER: 'Phản biện',
    MEMBER: 'Ủy viên',
    SECRETARY: 'Thư ký',
};

function formatDateVi(value) {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleDateString('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    });
}

function stripHtml(html) {
    if (!html || typeof html !== 'string') return '';
    return html
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/\s+/g, ' ')
        .trim();
}

function getExcerpt(ann) {
    if (ann?.summary && typeof ann.summary === 'string' && ann.summary.trim()) {
        return ann.summary.trim();
    }
    const plain = stripHtml(ann?.richContentHtml || ann?.content || '');
    if (plain.length > 180) return `${plain.slice(0, 180).trim()}...`;
    if (plain) return plain;
    if (ann?.fileName) return `Văn bản đính kèm: ${ann.fileName}`;
    return 'Nhấn để xem toàn văn thông báo học vụ chính thức.';
}

function getCategoryLabel(category) {
    if (!category) return 'Thông báo chung';
    const key = String(category).trim().toUpperCase();
    return CATEGORY_LABELS[key] || 'Thông báo học vụ';
}

function getCategoryBadgeClass(category) {
    const key = String(category || '').trim().toUpperCase();
    return CATEGORY_BADGE_CLASSES[key] || 'bg-slate-100 text-slate-700 border border-slate-200';
}

function isDefenseScheduleAnnouncement(ann) {
    if (!ann) return false;
    const cat = String(ann.category || '').trim().toUpperCase();
    if (cat === 'DEFENSE') return true;
    const title = String(ann.title || '').toLowerCase();
    return title.includes('lịch bảo vệ') || title.includes('hội đồng bảo vệ');
}

function normalizeSearchText(value) {
    return String(value || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
}

export default function PortalAnnouncementsSection({
    section,
    announcements = [],
    defenseSchedules = null,
}) {
    const { isMobile } = useMobileViewport();
    const [selectedAnnouncement, setSelectedAnnouncement] = useState(null);
    const [rosterModalOpen, setRosterModalOpen] = useState(false);
    const [activeCouncilKey, setActiveCouncilKey] = useState(null);
    const [rosterSearch, setRosterSearch] = useState('');
    const [shiftFilter, setShiftFilter] = useState('ALL');

    const defenseCouncils = useMemo(
        () => (Array.isArray(defenseSchedules?.councils) ? defenseSchedules.councils : []),
        [defenseSchedules],
    );

    const totalDefenseStudents = useMemo(
        () => defenseCouncils.reduce((sum, c) => sum + (c.students?.length || 0), 0),
        [defenseCouncils],
    );

    const defenseSummary = useMemo(() => {
        if (defenseCouncils.length === 0) return null;
        const firstDate = defenseCouncils.find((c) => c.defenseDate)?.defenseDate || defenseSchedules?.semester?.defenseDate;
        const rooms = defenseCouncils.map((c) => c.location).filter(Boolean);
        return {
            dateText: firstDate ? formatDateVi(firstDate) : 'Theo lịch Viện',
            roomsText: rooms.length > 0 ? rooms.join(', ') : `${defenseCouncils.length} hội đồng`,
            councilCount: defenseCouncils.length,
            studentCount: totalDefenseStudents,
        };
    }, [defenseCouncils, defenseSchedules, totalDefenseStudents]);

    const orderedAnnouncements = useMemo(() => {
        const list = Array.isArray(announcements) ? [...announcements] : [];
        return list.sort((a, b) => {
            if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
                return a.isPinned ? -1 : 1;
            }
            const tA = new Date(a.publishedAt || a.createdAt || 0).getTime();
            const tB = new Date(b.publishedAt || b.createdAt || 0).getTime();
            return tB - tA;
        });
    }, [announcements]);

    const featured = orderedAnnouncements[0] || null;
    const rest = orderedAnnouncements.slice(1);
    const featuredCoverSrc = getSafePortalUrl(featured?.coverImageUrl, { allowRelative: true }) || '/tdmu-campus.jpg';
    const featuredFileUrl = getSafePortalUrl(featured?.fileUrl, { allowRelative: true });
    const selectedCoverSrc = getSafePortalUrl(selectedAnnouncement?.coverImageUrl, { allowRelative: true });
    const selectedFileUrl = getSafePortalUrl(selectedAnnouncement?.fileUrl, { allowRelative: true });
    const safeSelectedHtml = useMemo(
        () => sanitizePortalHtml(selectedAnnouncement?.richContentHtml || selectedAnnouncement?.content || ''),
        [selectedAnnouncement],
    );

    const openRosterModal = (e) => {
        e?.stopPropagation?.();
        if (defenseCouncils.length > 0 && !activeCouncilKey) {
            setActiveCouncilKey(String(defenseCouncils[0].id));
        }
        setRosterSearch('');
        setShiftFilter('ALL');
        setRosterModalOpen(true);
    };

    const currentCouncilId = activeCouncilKey || (defenseCouncils[0] ? String(defenseCouncils[0].id) : '');

    const rosterColumns = useMemo(
        () => [
            {
                title: 'STT',
                dataIndex: 'order',
                key: 'order',
                width: 60,
                align: 'center',
                render: (val, _, idx) => <span className="font-semibold text-slate-700">{val ?? idx + 1}</span>,
            },
            {
                title: 'Ca',
                dataIndex: 'sessionShift',
                key: 'sessionShift',
                width: 96,
                render: (shift) =>
                    shift === 'AFTERNOON' ? (
                        <Tag color="orange" className="m-0 font-medium">Ca chiều</Tag>
                    ) : (
                        <Tag color="cyan" className="m-0 font-medium">Ca sáng</Tag>
                    ),
            },
            {
                title: 'Sinh viên',
                key: 'student',
                width: 210,
                render: (_, record) => (
                    <div className="min-w-0">
                        <div className="font-semibold text-slate-900 leading-snug">{record.fullName}</div>
                        <div className="text-[12px] text-slate-500 mt-0.5">
                            {record.studentCode}{record.className ? ` · ${record.className}` : ''}
                        </div>
                    </div>
                ),
            },
            {
                title: 'Tên đề tài',
                dataIndex: 'topicTitle',
                key: 'topicTitle',
                render: (title) => <span className="text-[13px] text-slate-800 leading-snug">{title}</span>,
            },
            {
                title: 'GVHD',
                key: 'mentor',
                width: 175,
                responsive: ['md'],
                render: (_, record) => (
                    <span className="text-[13px] text-slate-600">
                        {formatMentorDisplayName({
                            fullName: record.mentorName,
                            academicTitle: record.mentorAcademicTitle,
                        }) || record.mentorName || '—'}
                    </span>
                ),
            },
        ],
        [],
    );

    const renderDefenseSummaryStrip = (compact = false) => {
        if (!defenseSummary) return null;
        return (
            <div
                className={`rounded-xl bg-gradient-to-r from-[#F0FDFA] via-[#F8FAFC] to-[#EFF6FF] border border-teal-200/80 ${
                    compact ? 'p-3 mt-3' : 'p-3.5 sm:p-4 mt-4'
                }`}
            >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[13px]">
                    <div className="flex items-center gap-2 text-slate-700">
                        <CalendarOutlined className="text-[#0D9488] shrink-0" />
                        <span>
                            Ngày bảo vệ: <strong className="text-slate-900">{defenseSummary.dateText}</strong>
                        </span>
                    </div>
                    <div className="flex items-center gap-2 text-slate-700">
                        <EnvironmentOutlined className="text-[#0D9488] shrink-0" />
                        <span>
                            Phòng: <strong className="text-slate-900">{defenseSummary.roomsText}</strong>
                        </span>
                    </div>
                    <div className="flex items-center gap-2 text-slate-700">
                        <TeamOutlined className="text-[#0D9488] shrink-0" />
                        <span>
                            Quy mô: <strong className="text-slate-900">{defenseSummary.studentCount} SV / {defenseSummary.councilCount} HĐ</strong>
                        </span>
                    </div>
                </div>
                {!compact && (
                    <div className="mt-2.5 pt-2.5 border-t border-teal-200/60 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-slate-600">
                        <span className="inline-flex items-center gap-1.5">
                            <ClockCircleOutlined className="text-[#0D9488]" />
                            <span>Ca sáng: 07:30 · Ca chiều: 12:30 (có mặt trước 15 phút)</span>
                        </span>
                    </div>
                )}
            </div>
        );
    };

    return (
        <section id="announcements" className="scroll-mt-[72px] bg-[#F2F7F6] portal-dot-bg py-10 lg:py-14">
            <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12">
                {/* Header */}
                <div className="max-w-2xl mb-7 lg:mb-8">
                    <div className="text-[12.5px] font-semibold uppercase tracking-wider text-[#0D9488]">
                        {section?.eyebrow || 'Thông báo học vụ'}
                    </div>
                    <h2 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-[1.3]">
                        {section?.title || 'Bản tin & Quyết định mới nhất'}
                    </h2>
                    <p className="mt-2.5 text-[15px] text-slate-600 leading-relaxed">
                        {section?.description || 'Cập nhật kịp thời kế hoạch triển khai, lịch hội đồng, quyết định giao đề tài và các thông báo quan trọng từ Viện.'}
                    </p>
                </div>

                {/* Empty State */}
                {orderedAnnouncements.length === 0 ? (
                    <div className="rounded-2xl bg-white border border-slate-200/90 px-6 py-10 text-center">
                        <NotificationOutlined className="text-2xl text-slate-400" />
                        <h3 className="mt-3 text-[16px] font-semibold text-slate-900">
                            Chưa có bản tin hoặc quyết định nào được đăng tải
                        </h3>
                        <p className="mt-1.5 text-[14px] text-slate-500 max-w-md mx-auto">
                            Các thông báo mới nhất từ Ban Chủ nhiệm Viện và Giáo vụ sẽ được hiển thị tại đây ngay khi ban hành.
                        </p>
                    </div>
                ) : (
                    <div className="space-y-4 lg:space-y-5">
                        {/* Featured / Pinned Lead Announcement with Cover Image */}
                        {featured && (
                            <article
                                onClick={() => setSelectedAnnouncement(featured)}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        setSelectedAnnouncement(featured);
                                    }
                                }}
                                className="group portal-card-interactive rounded-2xl bg-white border border-slate-200/90 overflow-hidden cursor-pointer grid grid-cols-1 lg:grid-cols-12"
                            >
                                <div className="relative lg:col-span-5 bg-[#0b3f3c] min-h-[220px] lg:min-h-[280px] overflow-hidden">
                                    <img
                                        src={featuredCoverSrc}
                                        alt={featured.title}
                                        onError={(e) => {
                                            if (!e.currentTarget.src.endsWith('/tdmu-campus.jpg')) {
                                                e.currentTarget.src = '/tdmu-campus.jpg';
                                            }
                                        }}
                                        className="w-full h-full max-h-[280px] lg:max-h-none object-cover block transition-transform duration-500 group-hover:scale-[1.03]"
                                    />
                                    <div
                                        aria-hidden="true"
                                        className="absolute inset-0 bg-gradient-to-t from-[#052b29]/75 via-[#052b29]/20 to-transparent pointer-events-none"
                                    />
                                    <div className="absolute top-3.5 left-3.5 flex flex-wrap items-center gap-2">
                                        <span className="px-3 py-1 rounded-full bg-[#0D9488] text-white text-[12px] font-semibold shadow-sm">
                                            {getCategoryLabel(featured.category)}
                                        </span>
                                        {featured.isPinned && (
                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/95 text-[#0f5f59] text-[12px] font-semibold shadow-sm">
                                                <PushpinOutlined className="text-[11px]" />
                                                Ghim nổi bật
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <div className="lg:col-span-7 p-4 sm:p-7 flex flex-col justify-between min-w-0">
                                    <div>
                                        <div className="flex flex-wrap items-center gap-2.5 text-[12.5px]">
                                            <span className="px-2.5 py-0.5 rounded-full bg-[#F0FDFA] text-[#0F766E] border border-[#99F6E4] font-semibold">
                                                Tin nổi bật
                                            </span>
                                            {(featured.publishedAt || featured.createdAt) && (
                                                <span className="inline-flex items-center gap-1.5 text-slate-500 portal-nums">
                                                    <CalendarOutlined />
                                                    {formatDateVi(featured.publishedAt || featured.createdAt)}
                                                </span>
                                            )}
                                        </div>

                                        <h3 className="mt-3 text-xl sm:text-2xl font-bold text-slate-900 group-hover:text-[#0F766E] transition-colors leading-[1.35]">
                                            {featured.title}
                                        </h3>

                                        <p className="mt-2.5 text-[14.5px] text-slate-600 leading-relaxed line-clamp-3">
                                            {getExcerpt(featured)}
                                        </p>

                                        {isDefenseScheduleAnnouncement(featured) && renderDefenseSummaryStrip(false)}
                                    </div>

                                    <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                                        <div className="flex flex-wrap items-center gap-2.5">
                                            {isDefenseScheduleAnnouncement(featured) && defenseCouncils.length > 0 ? (
                                                <Button
                                                    type="primary"
                                                    icon={<TeamOutlined />}
                                                    onClick={openRosterModal}
                                                    style={{ background: '#0F766E', borderColor: '#0F766E', fontWeight: 600 }}
                                                >
                                                    Xem danh sách sinh viên theo phòng
                                                </Button>
                                            ) : (
                                                <span className="inline-flex items-center gap-1.5 text-[13px] text-slate-500">
                                                    {featuredFileUrl ? (
                                                        <>
                                                            <PaperClipOutlined className="text-[#0D9488]" />
                                                            <span className="truncate max-w-[260px]">
                                                                {featured.fileName || 'Có tệp đính kèm'}
                                                            </span>
                                                        </>
                                                    ) : (
                                                        <span>Văn bản điện tử</span>
                                                    )}
                                                </span>
                                            )}
                                        </div>

                                        <span className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[#0D9488]">
                                            <span>Đọc toàn văn</span>
                                            <ArrowRightOutlined className="text-[12px] transition-transform duration-200 group-hover:translate-x-1" />
                                        </span>
                                    </div>
                                </div>
                            </article>
                        )}

                        {/* Remaining Announcements Grid */}
                        {rest.length > 0 && (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                {rest.map((ann) => {
                                    const annFileUrl = getSafePortalUrl(ann.fileUrl, { allowRelative: true });
                                    const isDefense = isDefenseScheduleAnnouncement(ann);
                                    return (
                                        <article
                                            key={ann.id}
                                            onClick={() => setSelectedAnnouncement(ann)}
                                            role="button"
                                            tabIndex={0}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' || e.key === ' ') {
                                                    e.preventDefault();
                                                    setSelectedAnnouncement(ann);
                                                }
                                            }}
                                            className="group portal-card-interactive rounded-2xl bg-white border border-slate-200/90 p-4 sm:p-5 flex flex-col justify-between cursor-pointer"
                                        >
                                            <div>
                                                <div className="flex items-center justify-between gap-2 text-[12px]">
                                                    <span className={`px-2.5 py-0.5 rounded-full font-semibold ${getCategoryBadgeClass(ann.category)}`}>
                                                        {getCategoryLabel(ann.category)}
                                                    </span>
                                                    {(ann.publishedAt || ann.createdAt) && (
                                                        <span className="text-slate-500 portal-nums">
                                                            {formatDateVi(ann.publishedAt || ann.createdAt)}
                                                        </span>
                                                    )}
                                                </div>

                                                <h3 className="mt-3 text-[16px] font-bold text-slate-900 group-hover:text-[#0F766E] transition-colors leading-[1.35] line-clamp-2">
                                                    {ann.title}
                                                </h3>

                                                <p className="mt-2 text-[13.5px] text-slate-600 leading-relaxed line-clamp-3">
                                                    {getExcerpt(ann)}
                                                </p>

                                                {isDefense && defenseCouncils.length > 0 && (
                                                    <div className="mt-3">
                                                        <Button
                                                            size="small"
                                                            type="primary"
                                                            ghost
                                                            icon={<TeamOutlined />}
                                                            onClick={openRosterModal}
                                                        >
                                                            Xem danh sách phòng ({totalDefenseStudents} SV)
                                                        </Button>
                                                    </div>
                                                )}
                                            </div>

                                            <div className="mt-5 pt-3.5 border-t border-slate-100 flex items-center justify-between text-[13px]">
                                                <span className="text-slate-500 inline-flex items-center gap-1.5 truncate max-w-[55%]">
                                                    {annFileUrl && <PaperClipOutlined className="text-[#0D9488] shrink-0" />}
                                                    <span className="truncate">
                                                        {ann.fileName || 'Thông báo học vụ'}
                                                    </span>
                                                </span>
                                                <span className="inline-flex items-center gap-1 font-semibold text-[#0D9488] shrink-0">
                                                    <span>Xem chi tiết</span>
                                                    <ArrowRightOutlined className="text-[11px] transition-transform duration-200 group-hover:translate-x-1" />
                                                </span>
                                            </div>
                                        </article>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Announcement Reader Modal */}
            <Modal
                open={Boolean(selectedAnnouncement)}
                onCancel={() => setSelectedAnnouncement(null)}
                footer={null}
                width={isMobile ? 'calc(100vw - 24px)' : 780}
                centered
                title={
                    selectedAnnouncement ? (
                        <div className="pr-6">
                            <div className="flex flex-wrap items-center gap-2 mb-1.5 text-[12px]">
                                <span className={`px-2.5 py-0.5 rounded-full font-semibold ${getCategoryBadgeClass(selectedAnnouncement.category)}`}>
                                    {getCategoryLabel(selectedAnnouncement.category)}
                                </span>
                                {(selectedAnnouncement.publishedAt || selectedAnnouncement.createdAt) && (
                                    <span className="text-slate-500 inline-flex items-center gap-1 portal-nums">
                                        <CalendarOutlined />
                                        {formatDateVi(selectedAnnouncement.publishedAt || selectedAnnouncement.createdAt)}
                                    </span>
                                )}
                                {selectedAnnouncement.authorName && (
                                    <span className="text-slate-500">
                                        Đăng bởi {selectedAnnouncement.authorName}
                                    </span>
                                )}
                            </div>
                            <div className="text-[19px] font-bold text-slate-900 leading-[1.35]">
                                {selectedAnnouncement.title}
                            </div>
                        </div>
                    ) : null
                }
            >
                {selectedAnnouncement && (
                    <div className="pt-2 space-y-5">
                        {selectedCoverSrc && (
                            <div className="rounded-xl overflow-hidden border border-slate-200">
                                <img
                                    src={selectedCoverSrc}
                                    alt={selectedAnnouncement.title}
                                    className="w-full max-h-[300px] object-cover block"
                                />
                            </div>
                        )}

                        {isDefenseScheduleAnnouncement(selectedAnnouncement) && renderDefenseSummaryStrip(false)}

                        {safeSelectedHtml ? (
                            <div
                                className="portal-prose"
                                dangerouslySetInnerHTML={{
                                    __html: safeSelectedHtml,
                                }}
                            />
                        ) : (
                            selectedAnnouncement.summary && (
                                <p className="text-[15px] text-slate-600 leading-relaxed">
                                    {selectedAnnouncement.summary}
                                </p>
                            )
                        )}

                        {isDefenseScheduleAnnouncement(selectedAnnouncement) && defenseCouncils.length > 0 && (
                            <div className="rounded-xl bg-[#F0FDFA] border border-teal-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="min-w-0">
                                    <div className="text-[14px] font-bold text-teal-900">
                                        Danh sách sinh viên bảo vệ theo từng phòng hội đồng
                                    </div>
                                    <div className="text-[13px] text-teal-800/80 mt-0.5">
                                        Tra cứu nhanh phòng thi, ca sáng/chiều, số thứ tự bảo vệ và thành phần hội đồng ({totalDefenseStudents} sinh viên).
                                    </div>
                                </div>
                                <Button
                                    type="primary"
                                    icon={<TeamOutlined />}
                                    onClick={openRosterModal}
                                    style={{ background: '#0F766E', borderColor: '#0F766E', fontWeight: 600 }}
                                    className="shrink-0"
                                >
                                    Xem danh sách theo phòng
                                </Button>
                            </div>
                        )}

                        {selectedFileUrl && (
                            <div className="rounded-xl bg-[#F8FAF9] border border-slate-200/90 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                    <PaperClipOutlined className="text-lg text-[#0D9488] shrink-0" />
                                    <div className="min-w-0">
                                        <div className="text-[12px] font-medium text-slate-500">
                                            Tệp văn bản đính kèm
                                        </div>
                                        <div className="text-[14px] font-semibold text-slate-900 truncate">
                                            {selectedAnnouncement.fileName || 'Tài liệu đính kèm'}
                                        </div>
                                    </div>
                                </div>
                                <a
                                    href={selectedFileUrl}
                                    download={selectedAnnouncement.fileName || undefined}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="portal-btn inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-[13.5px] font-semibold shrink-0"
                                >
                                    <DownloadOutlined />
                                    <span>Tải tệp đính kèm</span>
                                </a>
                            </div>
                        )}
                    </div>
                )}
            </Modal>

            {/* Defense Council Room Roster Modal */}
            <Modal
                open={rosterModalOpen}
                onCancel={() => setRosterModalOpen(false)}
                footer={null}
                width={isMobile ? 'calc(100vw - 20px)' : 960}
                centered
                title={
                    <div className="pr-6">
                        <div className="text-[18px] font-bold text-slate-900">
                            Danh sách sinh viên bảo vệ theo phòng hội đồng
                        </div>
                        <div className="text-[13px] font-normal text-slate-500 mt-0.5">
                            {defenseSchedules?.semester?.name || 'Đợt Đồ án Tốt nghiệp hiện tại'}
                            {defenseSummary?.dateText ? ` · Ngày bảo vệ: ${defenseSummary.dateText}` : ''}
                        </div>
                    </div>
                }
            >
                {defenseCouncils.length === 0 ? (
                    <div className="py-8 text-center text-slate-500">
                        Chưa có danh sách phân phòng hội đồng bảo vệ được công bố.
                    </div>
                ) : (
                    <div className="space-y-4 pt-1">
                        {/* Filter bar */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                            <Input
                                allowClear
                                prefix={<SearchOutlined className="text-slate-400" />}
                                placeholder="Tìm theo MSSV, họ tên, lớp hoặc tên đề tài..."
                                value={rosterSearch}
                                onChange={(e) => setRosterSearch(e.target.value)}
                                className="sm:max-w-[360px]"
                            />
                            <Segmented
                                value={shiftFilter}
                                onChange={setShiftFilter}
                                options={[
                                    { label: 'Tất cả ca', value: 'ALL' },
                                    { label: 'Ca sáng', value: 'MORNING' },
                                    { label: 'Ca chiều', value: 'AFTERNOON' },
                                ]}
                            />
                        </div>

                        <Tabs
                            activeKey={currentCouncilId}
                            onChange={setActiveCouncilKey}
                            items={defenseCouncils.map((council) => {
                                const query = normalizeSearchText(rosterSearch);
                                const filteredStudents = (council.students || []).filter((st) => {
                                    if (shiftFilter !== 'ALL' && st.sessionShift !== shiftFilter) return false;
                                    if (!query) return true;
                                    const haystack = normalizeSearchText(
                                        `${st.studentCode} ${st.fullName} ${st.className} ${st.topicTitle} ${st.mentorName}`
                                    );
                                    return haystack.includes(query);
                                });

                                return {
                                    key: String(council.id),
                                    label: (
                                        <span className="font-semibold">
                                            {council.name} · Phòng {council.location} ({council.students?.length || 0} SV)
                                        </span>
                                    ),
                                    children: (
                                        <div className="space-y-3">
                                            {/* Council info bar */}
                                            <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3 flex flex-col gap-1.5 text-[13px]">
                                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700">
                                                    <span className="inline-flex items-center gap-1.5">
                                                        <EnvironmentOutlined className="text-[#0D9488]" />
                                                        Phòng: <strong className="text-slate-900">{council.location}</strong>
                                                    </span>
                                                    <span className="inline-flex items-center gap-1.5">
                                                        <CalendarOutlined className="text-[#0D9488]" />
                                                        Ngày: <strong className="text-slate-900">{formatDateVi(council.defenseDate) || defenseSummary?.dateText}</strong>
                                                    </span>
                                                    <span className="inline-flex items-center gap-1.5">
                                                        <TeamOutlined className="text-[#0D9488]" />
                                                        Hiển thị: <strong className="text-slate-900">{filteredStudents.length}/{council.students?.length || 0} SV</strong>
                                                    </span>
                                                </div>
                                                {council.members?.length > 0 && (
                                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-slate-600 pt-1 border-t border-slate-200/70">
                                                        <span className="font-semibold text-slate-700">Thành phần Hội đồng:</span>
                                                        {council.members.map((m, idx) => (
                                                            <span key={`${m.role}-${idx}`}>
                                                                <span className="text-slate-500">{COUNCIL_ROLE_LABELS[m.role] || m.role}:</span>{' '}
                                                                <strong className="text-slate-800">
                                                                    {formatMentorDisplayName({
                                                                        fullName: m.fullName,
                                                                        academicTitle: m.academicTitle,
                                                                    }) || m.fullName}
                                                                </strong>
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>

                                            <Table
                                                rowKey="id"
                                                size="small"
                                                columns={rosterColumns}
                                                dataSource={filteredStudents}
                                                pagination={{
                                                    pageSize: 12,
                                                    showSizeChanger: false,
                                                    hideOnSinglePage: true,
                                                }}
                                                scroll={{ x: 640, y: 380 }}
                                                locale={{
                                                    emptyText: 'Không tìm thấy sinh viên phù hợp bộ lọc.',
                                                }}
                                            />
                                        </div>
                                    ),
                                };
                            })}
                        />
                    </div>
                )}
            </Modal>
        </section>
    );
}
