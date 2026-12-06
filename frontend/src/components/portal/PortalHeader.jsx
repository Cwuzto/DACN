import { useState, useEffect } from 'react';
import {
    MenuOutlined,
    CloseOutlined,
    LoginOutlined,
    AppstoreOutlined,
} from '@ant-design/icons';

const NAV_ITEMS = [
    { id: 'roadmap', label: 'Lộ trình' },
    { id: 'lecturers', label: 'Giảng viên' },
    { id: 'templates', label: 'Biểu mẫu' },
    { id: 'announcements', label: 'Bản tin' },
];

export default function PortalHeader({
    configuration,
    isAuthenticated,
    user,
    activeSection,
    onNavigateSection,
    onOpenLogin,
    onEnterWorkspace,
}) {
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [isScrolled, setIsScrolled] = useState(false);
    const [logoSrc, setLogoSrc] = useState(configuration?.logoUrl || '/assets/tdmu-logo.svg');

    useEffect(() => {
        setLogoSrc(configuration?.logoUrl || '/assets/tdmu-logo.svg');
    }, [configuration?.logoUrl]);

    useEffect(() => {
        const handleScroll = () => {
            setIsScrolled(window.scrollY > 36);
        };
        window.addEventListener('scroll', handleScroll, { passive: true });
        handleScroll();
        return () => window.removeEventListener('scroll', handleScroll);
    }, []);

    useEffect(() => {
        if (!mobileMenuOpen) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setMobileMenuOpen(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [mobileMenuOpen]);

    const handleNavClick = (e, id) => {
        e.preventDefault();
        setMobileMenuOpen(false);
        onNavigateSection?.(id);
    };

    const handleBrandClick = (e) => {
        e.preventDefault();
        setMobileMenuOpen(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    return (
        <header
            className={`sticky top-0 z-40 w-full backdrop-blur-md border-b transition-all duration-300 ${
                isScrolled
                    ? 'bg-white/95 border-slate-200/95 shadow-[0_6px_24px_-12px_rgba(15,23,42,0.14)]'
                    : 'bg-white/90 border-slate-200/75 shadow-none'
            }`}
        >
            <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 h-[72px] flex items-center justify-between gap-3 sm:gap-4">
                {/* Brand */}
                <a
                    href="#top"
                    onClick={handleBrandClick}
                    className="flex items-center gap-2.5 sm:gap-3 min-w-0 group focus-visible:outline-none"
                >
                    <img
                        src={logoSrc}
                        alt={configuration?.institutionName || 'Viện Công nghệ Số'}
                        onError={() => {
                            if (logoSrc !== '/assets/tdmu-logo.svg') {
                                setLogoSrc('/assets/tdmu-logo.svg');
                            }
                        }}
                        className="h-8 sm:h-9 w-auto max-w-[92px] sm:max-w-[116px] object-contain shrink-0 transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                    <span className="hidden sm:block h-6 w-px bg-slate-200 shrink-0" aria-hidden="true" />
                    <div className="min-w-0 leading-tight">
                        <div className="text-[13.5px] sm:text-[14.5px] font-bold text-slate-900 tracking-tight truncate">
                            {configuration?.siteTitle || 'Hệ thống Quản lý Đồ án'}
                        </div>
                        <div className="text-[11.5px] sm:text-[12px] text-slate-500 truncate">
                            {configuration?.institutionName || 'Viện Công nghệ Số'}
                        </div>
                    </div>
                </a>

                {/* Desktop Navigation */}
                <nav className="hidden md:flex items-center gap-1.5" aria-label="Điều hướng chính">
                    {NAV_ITEMS.map((item) => {
                        const isActive = activeSection === item.id;
                        return (
                            <a
                                key={item.id}
                                href={`#${item.id}`}
                                onClick={(e) => handleNavClick(e, item.id)}
                                aria-current={isActive ? 'location' : undefined}
                                className={`relative px-3.5 py-2 rounded-lg text-[14px] font-medium transition-colors duration-200 ${
                                    isActive
                                        ? 'text-[#0D9488] bg-[#F0FDFA] font-semibold'
                                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                                }`}
                            >
                                <span>{item.label}</span>
                                <span
                                    className={`absolute left-3.5 right-3.5 bottom-0.5 h-[2px] rounded-full bg-[#0D9488] transition-all duration-200 ${
                                        isActive ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-50'
                                    }`}
                                    aria-hidden="true"
                                />
                            </a>
                        );
                    })}
                </nav>

                {/* Desktop Action */}
                <div className="hidden md:flex items-center gap-3 shrink-0">
                    {isAuthenticated && user ? (
                        <button
                            type="button"
                            onClick={onEnterWorkspace}
                            className="portal-btn inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-[13.5px] font-semibold shadow-xs cursor-pointer border-0"
                        >
                            <AppstoreOutlined />
                            <span>Vào không gian làm việc</span>
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={onOpenLogin}
                            className="portal-btn inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-[13.5px] font-semibold shadow-xs cursor-pointer border-0"
                        >
                            <LoginOutlined />
                            <span>Đăng nhập</span>
                        </button>
                    )}
                </div>

                {/* Mobile Menu Trigger (min 44x44 tap target) */}
                <button
                    type="button"
                    onClick={() => setMobileMenuOpen((prev) => !prev)}
                    aria-label={mobileMenuOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
                    aria-expanded={mobileMenuOpen}
                    className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
                >
                    {mobileMenuOpen ? <CloseOutlined className="text-base" /> : <MenuOutlined className="text-base" />}
                </button>
            </div>

            {/* Subtle scroll highlight line */}
            <div
                className={`h-[2px] w-full bg-gradient-to-r from-transparent via-[#0D9488]/45 to-transparent transition-opacity duration-300 ${
                    isScrolled ? 'opacity-100' : 'opacity-0'
                }`}
                aria-hidden="true"
            />

            {/* Mobile Drawer Panel */}
            {mobileMenuOpen && (
                <div className="md:hidden border-t border-slate-200 bg-white shadow-lg">
                    <nav className="max-w-[1440px] mx-auto px-5 sm:px-8 py-3 flex flex-col gap-1" aria-label="Điều hướng di động">
                        {NAV_ITEMS.map((item) => {
                            const isActive = activeSection === item.id;
                            return (
                                <a
                                    key={item.id}
                                    href={`#${item.id}`}
                                    onClick={(e) => handleNavClick(e, item.id)}
                                    className={`min-h-[44px] px-3.5 rounded-lg flex items-center text-[15px] font-medium ${
                                        isActive
                                            ? 'text-[#0D9488] bg-[#F0FDFA] font-semibold'
                                            : 'text-slate-700 hover:bg-slate-50'
                                    }`}
                                >
                                    {item.label}
                                </a>
                            );
                        })}

                        <div className="pt-2 mt-2 border-t border-slate-100">
                            {isAuthenticated && user ? (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setMobileMenuOpen(false);
                                        onEnterWorkspace?.();
                                    }}
                                    className="portal-btn w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-[14.5px] font-semibold border-0 cursor-pointer"
                                >
                                    <AppstoreOutlined />
                                    <span>Vào không gian làm việc</span>
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setMobileMenuOpen(false);
                                        onOpenLogin?.();
                                    }}
                                    className="portal-btn w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-[14.5px] font-semibold border-0 cursor-pointer"
                                >
                                    <LoginOutlined />
                                    <span>Đăng nhập</span>
                                </button>
                            )}
                        </div>
                    </nav>
                </div>
            )}
        </header>
    );
}
