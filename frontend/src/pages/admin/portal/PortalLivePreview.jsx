import { Form, Tag } from 'antd';
import {
    GlobalOutlined,
    MailOutlined,
    PhoneOutlined,
    EnvironmentOutlined,
    ArrowRightOutlined,
} from '@ant-design/icons';
import { DEFAULT_CONFIGURATION, DEFAULT_ROADMAP_STAGES, DEFAULT_SECTIONS } from '../../../utils/portalContent';

/**
 * PortalLivePreview - Real-time miniature desktop preview for the Admin Portal Studio.
 * Watches live AntD Form values from ConfigurationForm without requiring a modal save round-trip.
 */
export default function PortalLivePreview({ form }) {
    const values = Form.useWatch([], form) || {};

    const siteTitle = values.siteTitle || DEFAULT_CONFIGURATION.siteTitle;
    const institutionName = values.institutionName || DEFAULT_CONFIGURATION.institutionName;
    const logoUrl = values.logoUrl || DEFAULT_CONFIGURATION.logoUrl;
    const heroImageUrl = values.heroImageUrl || DEFAULT_CONFIGURATION.heroImageUrl;
    const heroSlogan = values.heroSlogan || DEFAULT_CONFIGURATION.heroSlogan;
    const heroTitle = values.heroTitle || DEFAULT_CONFIGURATION.heroTitle;
    const heroDescription = values.heroDescription || DEFAULT_CONFIGURATION.heroDescription;
    const primaryCtaLabel = values.primaryCtaLabel || DEFAULT_CONFIGURATION.primaryCtaLabel;
    const secondaryCtaLabel = values.secondaryCtaLabel || DEFAULT_CONFIGURATION.secondaryCtaLabel;
    const email = values.email || DEFAULT_CONFIGURATION.email;
    const phone = values.phone || DEFAULT_CONFIGURATION.phone;
    const address = values.address || DEFAULT_CONFIGURATION.address;
    const copyrightText = values.copyrightText || DEFAULT_CONFIGURATION.copyrightText;

    const sections = {
        announcements: { ...DEFAULT_SECTIONS.announcements, ...values.sections?.announcements },
        roadmap: { ...DEFAULT_SECTIONS.roadmap, ...values.sections?.roadmap },
        faculty: { ...DEFAULT_SECTIONS.faculty, ...values.sections?.faculty },
        templates: { ...DEFAULT_SECTIONS.templates, ...values.sections?.templates },
    };

    const stages = Array.isArray(values.roadmapStages) && values.roadmapStages.length > 0
        ? values.roadmapStages
        : DEFAULT_ROADMAP_STAGES;

    const activeSocials = [
        values.facebookUrl ? 'Facebook' : null,
        values.youtubeUrl ? 'YouTube' : null,
        values.zaloUrl ? 'Zalo' : null,
    ].filter(Boolean);

    return (
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
            {/* Browser Mockup Chrome */}
            <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-400" />
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                </div>
                <div className="flex-1 mx-2 px-3 py-1 rounded-md bg-white border border-slate-200 text-[11px] text-slate-500 flex items-center gap-1.5 truncate">
                    <GlobalOutlined className="text-teal-600 shrink-0" />
                    <span className="truncate">/portal — Xem trước trực tiếp</span>
                </div>
                <Tag color="cyan" className="m-0 text-[10px] font-semibold">Live</Tag>
            </div>

            <div className="p-4 space-y-4 max-h-[calc(100vh-140px)] overflow-y-auto bg-slate-50/40">
                {/* 1. Mini Navbar & Hero */}
                <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-900 relative text-white">
                    {heroImageUrl && (
                        <img
                            src={heroImageUrl}
                            alt="Hero Preview"
                            className="absolute inset-0 w-full h-full object-cover opacity-35"
                        />
                    )}
                    <div className="relative z-10 bg-gradient-to-br from-slate-950/90 via-slate-900/80 to-teal-950/85 p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                            <div className="flex items-center gap-2 min-w-0">
                                <div className="w-7 h-7 rounded-md bg-white p-0.5 flex items-center justify-center shrink-0 overflow-hidden">
                                    {logoUrl ? (
                                        <img src={logoUrl} alt="Logo" className="max-w-full max-h-full object-contain" />
                                    ) : (
                                        <GlobalOutlined className="text-slate-700 text-xs" />
                                    )}
                                </div>
                                <div className="min-w-0">
                                    <div className="text-[11px] font-bold text-white truncate">{siteTitle}</div>
                                    <div className="text-[10px] text-teal-200 truncate">{institutionName}</div>
                                </div>
                            </div>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-white/10 text-slate-200 shrink-0">
                                Đăng nhập
                            </span>
                        </div>

                        <div className="space-y-1.5 pt-1">
                            {heroSlogan && (
                                <div className="inline-block text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-teal-500/20 text-teal-200 border border-teal-400/30">
                                    {heroSlogan}
                                </div>
                            )}
                            <div className="text-sm font-bold leading-snug text-white">
                                {heroTitle}
                            </div>
                            {heroDescription && (
                                <p className="text-[11px] text-slate-200/90 leading-relaxed line-clamp-3 m-0">
                                    {heroDescription}
                                </p>
                            )}
                            <div className="flex flex-wrap gap-1.5 pt-1.5">
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-teal-500 text-white text-[10px] font-semibold">
                                    {primaryCtaLabel}
                                    <ArrowRightOutlined className="text-[9px]" />
                                </span>
                                <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-white/10 text-slate-100 border border-white/20 text-[10px] font-medium">
                                    {secondaryCtaLabel}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* 2. Mini Section Headings Summary */}
                <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Tiêu đề các phân khu
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                        {[
                            { key: 'announcements', tag: 'Bản tin' },
                            { key: 'roadmap', tag: 'Lộ trình' },
                            { key: 'faculty', tag: 'Giảng viên' },
                            { key: 'templates', tag: 'Tài liệu' },
                        ].map(({ key, tag }) => (
                            <div key={key} className="p-2 rounded-lg bg-slate-50 border border-slate-200/80">
                                <div className="text-[10px] font-semibold text-teal-700 uppercase truncate">
                                    {sections[key]?.eyebrow || tag}
                                </div>
                                <div className="text-xs font-bold text-slate-800 truncate mt-0.5">
                                    {sections[key]?.title}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* 3. Mini Roadmap Strip */}
                <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            Lộ trình ({stages.length} chặng)
                        </span>
                        <span className="text-[10px] text-slate-400">Hiển thị theo thứ tự</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                        {stages.map((stage, idx) => (
                            <div key={stage?.id || idx} className="p-2 rounded-lg border border-slate-200 bg-slate-50/70">
                                <div className="flex items-center justify-between gap-1">
                                    <span className="text-[10px] font-bold text-teal-700">
                                        {stage?.stepCode || String(idx + 1).padStart(2, '0')}
                                    </span>
                                    {stage?.formCode && (
                                        <span className="text-[9px] font-semibold px-1 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200">
                                            {stage.formCode}
                                        </span>
                                    )}
                                </div>
                                <div className="text-[11px] font-semibold text-slate-800 truncate mt-0.5">
                                    {stage?.shortTitle || stage?.title || `Chặng ${idx + 1}`}
                                </div>
                                {stage?.timeframe && (
                                    <div className="text-[9px] text-slate-500 truncate">{stage.timeframe}</div>
                                )}
                            </div>
                        ))}
                    </div>
                </div>

                {/* 4. Mini Footer Summary */}
                <div className="rounded-xl border border-slate-800 bg-slate-900 text-slate-300 p-3 space-y-1.5 text-[11px]">
                    <div className="font-semibold text-white">Chân trang &amp; Liên hệ</div>
                    <div className="flex items-center gap-1.5 truncate">
                        <MailOutlined className="text-teal-400 shrink-0" />
                        <span className="truncate">{email}</span>
                    </div>
                    <div className="flex items-center gap-1.5 truncate">
                        <PhoneOutlined className="text-teal-400 shrink-0" />
                        <span className="truncate">{phone}</span>
                    </div>
                    <div className="flex items-start gap-1.5">
                        <EnvironmentOutlined className="text-teal-400 shrink-0 mt-0.5" />
                        <span className="line-clamp-2">{address}</span>
                    </div>
                    {activeSocials.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                            {activeSocials.map((social) => (
                                <span key={social} className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] text-slate-200">
                                    {social}
                                </span>
                            ))}
                        </div>
                    )}
                    <div className="pt-1 border-t border-white/10 text-[10px] text-slate-400 truncate">
                        {copyrightText}
                    </div>
                </div>
            </div>
        </div>
    );
}

