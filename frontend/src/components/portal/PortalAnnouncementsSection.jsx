import { useState, useMemo } from 'react';
import { Modal } from 'antd';
import {
    CalendarOutlined,
    PushpinOutlined,
    PaperClipOutlined,
    ArrowRightOutlined,
    DownloadOutlined,
    NotificationOutlined,
} from '@ant-design/icons';
import useMobileViewport from '../../hooks/useMobileViewport';
import { getSafePortalUrl, sanitizePortalHtml } from '../../utils/portalSafety';

const CATEGORY_LABELS = {
    ANNOUNCEMENT: 'Thông báo',
    DECISION: 'Quyết định',
    SCHEDULE: 'Lịch trình',
    GUIDE: 'Hướng dẫn',
    URGENT: 'Khẩn cấp',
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
    if (!category) return 'Thông báo';
    return CATEGORY_LABELS[String(category).toUpperCase()] || category;
}

export default function PortalAnnouncementsSection({
    section,
    announcements = [],
}) {
    const { isMobile } = useMobileViewport();
    const [selectedAnnouncement, setSelectedAnnouncement] = useState(null);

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
                                <div className="relative lg:col-span-5 bg-[#0b3f3c] min-h-[220px] lg:min-h-[260px] overflow-hidden">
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
                                    {/* Light gradient overlay + Category label */}
                                    <div
                                        aria-hidden="true"
                                        className="absolute inset-0 bg-gradient-to-t from-[#052b29]/75 via-[#052b29]/20 to-transparent pointer-events-none"
                                    />
                                    <div className="absolute top-3.5 left-3.5 flex flex-wrap items-center gap-2">
                                        <span className="px-2.5 py-1 rounded-full bg-[#0D9488] text-white text-[12px] font-semibold shadow-sm">
                                            {getCategoryLabel(featured.category)}
                                        </span>
                                        {featured.isPinned && (
                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/90 text-[#0f5f59] text-[12px] font-semibold backdrop-blur-xs shadow-sm">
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
                                    </div>

                                    <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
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
                                                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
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
                                        </div>

                                        <div className="mt-5 pt-3.5 border-t border-slate-100 flex items-center justify-between text-[13px]">
                                            <span className="text-slate-500 inline-flex items-center gap-1.5 truncate max-w-[55%]">
                                                {annFileUrl && <PaperClipOutlined className="text-[#0D9488] shrink-0" />}
                                                <span className="truncate">
                                                    {ann.fileName || 'Thông báo'}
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
                width={isMobile ? 'calc(100vw - 24px)' : 760}
                centered
                title={
                    selectedAnnouncement ? (
                        <div className="pr-6">
                            <div className="flex flex-wrap items-center gap-2 mb-1.5 text-[12px]">
                                <span className="px-2.5 py-0.5 rounded-full bg-[#F0FDFA] text-[#0F766E] border border-[#99F6E4] font-semibold">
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
                                    className="w-full max-h-[320px] object-cover block"
                                />
                            </div>
                        )}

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
        </section>
    );
}
