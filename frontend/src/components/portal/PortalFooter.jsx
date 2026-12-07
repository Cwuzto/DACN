import { useState, useEffect, useMemo } from 'react';
import {
    MailOutlined,
    PhoneOutlined,
    EnvironmentOutlined,
    ExportOutlined,
} from '@ant-design/icons';
import { getSafePortalUrl } from '../../utils/portalSafety';

const FALLBACK_NAV_LINKS = [
    { id: 'nav-roadmap', label: 'Lộ trình 6 chặng', url: '#roadmap' },
    { id: 'nav-lecturers', label: 'Đội ngũ giảng viên', url: '#lecturers' },
    { id: 'nav-templates', label: 'Biểu mẫu chuẩn', url: '#templates' },
    { id: 'nav-announcements', label: 'Bản tin & Quyết định', url: '#announcements' },
];

function FacebookIcon() {
    return (
        <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
            <path d="M13.5 21v-7.65h2.57l.39-2.98H13.5V8.47c0-.86.24-1.45 1.48-1.45h1.58V4.35c-.27-.04-1.21-.12-2.3-.12-2.28 0-3.84 1.39-3.84 3.94v2.2H7.84v2.98h2.58V21h3.08z" />
        </svg>
    );
}

function YouTubeIcon() {
    return (
        <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
            <path d="M21.58 7.19a2.5 2.5 0 0 0-1.76-1.77C18.25 5 12 5 12 5s-6.25 0-7.82.42a2.5 2.5 0 0 0-1.76 1.77A26.2 26.2 0 0 0 2 12a26.2 26.2 0 0 0 .42 4.81 2.5 2.5 0 0 0 1.76 1.77C5.75 19 12 19 12 19s6.25 0 7.82-.42a2.5 2.5 0 0 0 1.76-1.77A26.2 26.2 0 0 0 22 12a26.2 26.2 0 0 0-.42-4.81zM10 15.08V8.92L15.27 12 10 15.08z" />
        </svg>
    );
}

function ZaloIcon() {
    return (
        <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
            <path d="M12 2.25C6.48 2.25 2 6.32 2 11.34c0 2.75 1.35 5.21 3.49 6.88.19.15.29.4.25.64l-.46 2.58c-.05.28.22.51.49.41l2.89-1.08c.21-.08.44-.08.65-.02.86.25 1.77.38 2.69.38 5.52 0 10-4.07 10-9.09S17.52 2.25 12 2.25zm-4.1 11.4H5.35c-.36 0-.55-.42-.33-.7l2.22-2.85H5.48a.45.45 0 0 1 0-.9h2.48c.37 0 .56.43.33.72l-2.18 2.83h1.79a.45.45 0 1 1 0 .9zm3.43-.03a.45.45 0 0 1-.45-.45v-.22a1.67 1.67 0 0 1-1.26.57c-.96 0-1.7-.78-1.7-1.8 0-1.01.74-1.8 1.7-1.8.52 0 .97.23 1.26.58v-.12a.45.45 0 1 1 .9 0v2.79a.45.45 0 0 1-.45.45zm1.72 0a.45.45 0 0 1-.45-.45V9.1a.45.45 0 1 1 .9 0v4.07a.45.45 0 0 1-.45.45zm2.98.08c-1.03 0-1.82-.77-1.82-1.82s.79-1.83 1.82-1.83 1.82.78 1.82 1.83-.79 1.82-1.82 1.82zm-6.37-2.84c-.49 0-.87.4-.87.92 0 .53.38.93.87.93.5 0 .88-.4.88-.93 0-.52-.38-.92-.88-.92zm6.37 0c-.51 0-.9.4-.9.92s.39.92.9.92.91-.4.91-.92-.4-.92-.91-.92z" />
        </svg>
    );
}

export default function PortalFooter({
    configuration,
    linksByGroup = { QUICK_LINK: [], SOCIAL: [], LEGAL: [] },
    onNavigateSection,
}) {
    const [logoSrc, setLogoSrc] = useState(
        getSafePortalUrl(configuration?.logoUrl, { allowRelative: true }) || '/assets/tdmu-logo.svg',
    );

    useEffect(() => {
        setLogoSrc(getSafePortalUrl(configuration?.logoUrl, { allowRelative: true }) || '/assets/tdmu-logo.svg');
    }, [configuration?.logoUrl]);

    const socialButtons = useMemo(() => {
        const items = [
            {
                key: 'facebook',
                label: 'Facebook',
                url: getSafePortalUrl(configuration?.facebookUrl, { allowRelative: false }),
                bgClass: 'bg-[#1877F2]',
                Icon: FacebookIcon,
            },
            {
                key: 'youtube',
                label: 'YouTube',
                url: getSafePortalUrl(configuration?.youtubeUrl, { allowRelative: false }),
                bgClass: 'bg-[#FF0000]',
                Icon: YouTubeIcon,
            },
            {
                key: 'zalo',
                label: 'Zalo',
                url: getSafePortalUrl(configuration?.zaloUrl, { allowRelative: false }),
                bgClass: 'bg-[#0068FF]',
                Icon: ZaloIcon,
            },
        ];
        return items.filter((item) => Boolean(item.url));
    }, [configuration?.facebookUrl, configuration?.youtubeUrl, configuration?.zaloUrl]);

    const quickLinks = useMemo(() => {
        const list = Array.isArray(linksByGroup?.QUICK_LINK) ? linksByGroup.QUICK_LINK : [];
        return list.length > 0 ? list : FALLBACK_NAV_LINKS;
    }, [linksByGroup?.QUICK_LINK]);

    const legalLinks = useMemo(
        () => (Array.isArray(linksByGroup?.LEGAL) ? linksByGroup.LEGAL : []),
        [linksByGroup?.LEGAL],
    );

    const mapQuery = useMemo(() => {
        const q = (configuration?.mapQuery || configuration?.address || '').trim();
        return q || 'Trường Đại học Thủ Dầu Một, 06 Trần Văn Ơn, Phú Hòa, Thủ Dầu Một, Bình Dương';
    }, [configuration?.mapQuery, configuration?.address]);

    const mapEmbedSrc = useMemo(() => {
        const customEmbed = getSafePortalUrl(configuration?.mapEmbedUrl, { allowRelative: false });
        if (customEmbed) return customEmbed;
        return `https://maps.google.com/maps?q=${encodeURIComponent(mapQuery)}&t=&z=16&ie=UTF8&iwloc=&output=embed`;
    }, [configuration?.mapEmbedUrl, mapQuery]);

    const safeEmailHref = configuration?.email
        ? getSafePortalUrl(`mailto:${String(configuration.email).trim()}`, { allowRelative: false, allowMailto: true })
        : null;

    const safePhoneHref = configuration?.phone
        ? getSafePortalUrl(`tel:${String(configuration.phone).trim()}`, { allowRelative: false, allowTel: true })
        : null;

    const mapExternalHref = useMemo(
        () => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`,
        [mapQuery],
    );

    const handleLinkClick = (e, href) => {
        if (typeof href === 'string' && href.startsWith('#') && href.length > 1) {
            e.preventDefault();
            const targetId = href.slice(1);
            if (onNavigateSection) {
                onNavigateSection(targetId);
            } else {
                document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth' });
            }
        }
    };

    return (
        <footer className="bg-[#0B1120] text-slate-400 border-t border-slate-800/90">
            <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 py-10 sm:py-14 lg:py-16">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-10 lg:gap-12">
                    {/* Left Column (5 cols): Brand, Short Description, Contact & Social Buttons */}
                    <div className="lg:col-span-5 space-y-5 min-w-0">
                        <div className="flex items-center gap-3.5">
                            <div className="bg-white/95 rounded-lg px-2.5 py-1.5 shrink-0 shadow-xs">
                                <img
                                    src={logoSrc}
                                    alt={configuration?.institutionName || 'Viện Công nghệ Số'}
                                    onError={() => {
                                        if (logoSrc !== '/assets/tdmu-logo.svg') {
                                            setLogoSrc('/assets/tdmu-logo.svg');
                                        }
                                    }}
                                    className="h-8 w-auto max-w-[108px] object-contain block"
                                />
                            </div>
                            <div className="min-w-0">
                                <div className="text-[15.5px] font-bold text-white leading-snug truncate">
                                    {configuration?.siteTitle || 'Hệ thống Quản lý Đồ án'}
                                </div>
                                <div className="text-[13px] text-slate-400 truncate">
                                    {configuration?.institutionName || 'Viện Công nghệ Số'}
                                </div>
                            </div>
                        </div>

                        <p className="text-[14px] text-slate-400 leading-relaxed max-w-[46ch]">
                            {configuration?.heroDescription ||
                                'Cổng thông tin học vụ chính thức hỗ trợ sinh viên, giảng viên hướng dẫn và hội đồng trong suốt quy trình thực hiện Đồ án Tốt nghiệp.'}
                        </p>

                        {(configuration?.address || configuration?.email || configuration?.phone) && (
                            <ul className="space-y-2.5 list-none p-0 m-0 text-[13.5px] text-slate-300">
                                {configuration.address && (
                                    <li className="flex items-start gap-2.5">
                                        <EnvironmentOutlined className="text-[#2DD4BF] mt-1 shrink-0" />
                                        <span className="leading-relaxed">{configuration.address}</span>
                                    </li>
                                )}
                                {configuration.email && (
                                    <li className="flex items-center gap-2.5">
                                        <MailOutlined className="text-[#2DD4BF] shrink-0" />
                                        {safeEmailHref ? (
                                            <a
                                                href={safeEmailHref}
                                                className="hover:text-white transition-colors break-all"
                                            >
                                                {configuration.email}
                                            </a>
                                        ) : (
                                            <span className="break-all">{configuration.email}</span>
                                        )}
                                    </li>
                                )}
                                {configuration.phone && (
                                    <li className="flex items-center gap-2.5">
                                        <PhoneOutlined className="text-[#2DD4BF] shrink-0" />
                                        {safePhoneHref ? (
                                            <a
                                                href={safePhoneHref}
                                                className="hover:text-white transition-colors portal-nums"
                                            >
                                                {configuration.phone}
                                            </a>
                                        ) : (
                                            <span className="portal-nums">{configuration.phone}</span>
                                        )}
                                    </li>
                                )}
                            </ul>
                        )}

                        {/* Official Brand Social Buttons */}
                        {socialButtons.length > 0 && (
                            <div className="pt-1 flex flex-wrap items-center gap-3">
                                {socialButtons.map(({ key, label, url, bgClass, Icon }) => (
                                    <a
                                        key={key}
                                        href={url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        aria-label={label}
                                        title={label}
                                        className={`portal-social-btn inline-flex items-center gap-2 h-10 px-3.5 rounded-xl ${bgClass} text-white text-[13px] font-semibold shadow-sm`}
                                    >
                                        <Icon />
                                        <span>{label}</span>
                                    </a>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Middle Column (3 cols): Quick Links & Legal */}
                    <div className="lg:col-span-3 space-y-7 min-w-0">
                        <div>
                            <h3 className="text-[13px] font-semibold uppercase tracking-wider text-white">
                                Liên kết nhanh
                            </h3>
                            <ul className="mt-4 space-y-2.5 list-none p-0 m-0 text-[14px]">
                                {quickLinks.map((link) => {
                                    const rawHref = link.href || link.url || '#';
                                    const href = getSafePortalUrl(rawHref, {
                                        allowRelative: true,
                                        allowHash: true,
                                        allowMailto: true,
                                        allowTel: true,
                                    });
                                    const isExternal = Boolean(href && /^https?:\/\//i.test(href)) || Boolean(link.openInNewTab);
                                    return (
                                        <li key={link.id || link.label}>
                                            {href ? (
                                                <a
                                                    href={href}
                                                    onClick={(e) => handleLinkClick(e, href)}
                                                    target={isExternal ? '_blank' : undefined}
                                                    rel={isExternal ? 'noopener noreferrer' : undefined}
                                                    className="text-slate-400 hover:text-[#2DD4BF] transition-colors inline-block"
                                                >
                                                    {link.label || link.title}
                                                </a>
                                            ) : (
                                                <span className="text-slate-500 inline-block">
                                                    {link.label || link.title}
                                                </span>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>

                        {legalLinks.length > 0 && (
                            <div>
                                <h3 className="text-[13px] font-semibold uppercase tracking-wider text-white">
                                    Quy định &amp; Pháp lý
                                </h3>
                                <ul className="mt-4 space-y-2.5 list-none p-0 m-0 text-[14px]">
                                    {legalLinks.map((link) => {
                                        const rawHref = link.href || link.url || '#';
                                        const href = getSafePortalUrl(rawHref, {
                                            allowRelative: true,
                                            allowHash: true,
                                            allowMailto: true,
                                            allowTel: true,
                                        });
                                        const isExternal = Boolean(href && /^https?:\/\//i.test(href)) || Boolean(link.openInNewTab);
                                        return (
                                            <li key={link.id || link.label}>
                                                {href ? (
                                                    <a
                                                        href={href}
                                                        onClick={(e) => handleLinkClick(e, href)}
                                                        target={isExternal ? '_blank' : undefined}
                                                        rel={isExternal ? 'noopener noreferrer' : undefined}
                                                        className="text-slate-400 hover:text-[#2DD4BF] transition-colors inline-block"
                                                    >
                                                        {link.label || link.title}
                                                    </a>
                                                ) : (
                                                    <span className="text-slate-500 inline-block">
                                                        {link.label || link.title}
                                                    </span>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
                        )}
                    </div>

                    {/* Right Column (4 cols): Embedded Google Maps */}
                    <div className="lg:col-span-4 flex flex-col min-w-0">
                        <h3 className="text-[13px] font-semibold uppercase tracking-wider text-white">
                            Bản đồ chỉ đường
                        </h3>
                        <div className="mt-4 rounded-xl overflow-hidden border border-slate-700/70 h-[220px] sm:h-[230px] w-full max-w-full bg-slate-900 shadow-lg">
                            <iframe
                                title={`Bản đồ ${configuration?.institutionName || 'Trường Đại học Thủ Dầu Một'}`}
                                src={mapEmbedSrc}
                                className="w-full h-full border-0 block"
                                loading="lazy"
                                referrerPolicy="no-referrer-when-downgrade"
                                allowFullScreen
                            />
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-2">
                            <a
                                href={mapExternalHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#2DD4BF] hover:text-teal-200 transition-colors"
                            >
                                <EnvironmentOutlined />
                                <span>Mở trên Google Maps</span>
                                <ExportOutlined className="text-[11px]" />
                            </a>
                        </div>
                    </div>
                </div>

                {/* Copyright Bar */}
                <div className="mt-12 pt-6 border-t border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[13px] text-slate-500">
                    <span>{configuration?.copyrightText || '© 2026 Hệ thống Quản lý Đồ án'}</span>
                    <span>{configuration?.institutionName || 'Viện Công nghệ Số'}</span>
                </div>
            </div>
        </footer>
    );
}
