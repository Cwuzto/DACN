import { useState, useEffect, useMemo } from 'react';
import {
    LoginOutlined,
    AppstoreOutlined,
    ArrowRightOutlined,
    CheckCircleOutlined,
    ClockCircleOutlined,
    FileTextOutlined,
    TeamOutlined,
    DownOutlined,
} from '@ant-design/icons';
import { formatSemesterLabel } from '../../utils/semesterDisplay';
import { getSafePortalUrl } from '../../utils/portalSafety';

function AnimatedCounter({ value, delay = 0, duration = 750, suffix = '' }) {
    const target = Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value))) : 0;
    const [displayValue, setDisplayValue] = useState(target);

    useEffect(() => {
        if (typeof window === 'undefined') {
            setDisplayValue(target);
            return undefined;
        }

        const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
        if (reducedMotion || target === 0) {
            setDisplayValue(target);
            return undefined;
        }

        let rafId = null;
        let timeoutId = null;
        setDisplayValue(0);

        const startAnimation = () => {
            const startTime = performance.now();
            const tick = (now) => {
                const elapsed = now - startTime;
                const progress = Math.min(1, elapsed / duration);
                const eased = 1 - Math.pow(1 - progress, 3);
                setDisplayValue(Math.round(eased * target));

                if (progress < 1) {
                    rafId = window.requestAnimationFrame(tick);
                } else {
                    setDisplayValue(target);
                }
            };
            rafId = window.requestAnimationFrame(tick);
        };

        if (delay > 0) {
            timeoutId = window.setTimeout(startAnimation, delay);
        } else {
            startAnimation();
        }

        return () => {
            if (timeoutId !== null) window.clearTimeout(timeoutId);
            if (rafId !== null) window.cancelAnimationFrame(rafId);
        };
    }, [target, delay, duration]);

    return (
        <>
            {displayValue}
            {suffix}
        </>
    );
}

function HeroAppFrame({
    currentSemester,
    roadmapStages,
    activeStep,
    isRegistrationOpen,
    lecturerStats,
}) {
    const visibleStages = roadmapStages.slice(0, 6);
    const activeIndex = Math.max(0, Math.min(visibleStages.length - 1, (activeStep || 1) - 1));
    const activeStage = visibleStages[activeIndex] || visibleStages[0];

    const completedCount = Math.min(visibleStages.length, Math.max(0, (activeStep || 1) - 1));
    const progressPercent = visibleStages.length > 0
        ? Math.min(100, Math.round(((completedCount + 0.5) / visibleStages.length) * 100))
        : 0;

    return (
        <div
            className="rounded-2xl bg-[#062d2b]/75 backdrop-blur-md border border-white/15 shadow-2xl text-white overflow-hidden"
            aria-label="Mô phỏng không gian theo dõi đồ án"
        >
            {/* Window Top Bar */}
            <div className="px-4 sm:px-5 py-3 sm:py-3.5 bg-white/[0.04] border-b border-white/10 flex items-center justify-between gap-2 sm:gap-3">
                <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-white/20 shrink-0" aria-hidden="true" />
                    <span className="w-2.5 h-2.5 rounded-full bg-white/20 shrink-0" aria-hidden="true" />
                    <span className="w-2.5 h-2.5 rounded-full bg-[#14B8A6] portal-pulse shrink-0" aria-hidden="true" />
                    <span className="ml-1.5 text-[12.5px] font-medium text-slate-300 truncate">
                        {currentSemester ? currentSemester.name : 'Không gian học vụ DACN'}
                    </span>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-teal-500/15 border border-teal-400/30 text-teal-200 text-[11px] font-semibold shrink-0">
                    <span className="relative flex h-2 w-2" aria-hidden="true">
                        <span className="portal-ping absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-[#14B8A6]" />
                    </span>
                    Đang vận hành
                </span>
            </div>

            {/* Frame Body */}
            <div className="p-4 sm:p-6 space-y-4 sm:space-y-5">
                {/* Mini 6-Stage Diagram */}
                <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                        <span className="text-[11.5px] font-semibold uppercase tracking-wider text-slate-300">
                            Tiến trình học vụ
                        </span>
                        <span className="text-[12px] font-semibold text-teal-300 portal-nums">
                            Chặng {String(Math.min(activeStep || 1, visibleStages.length)).padStart(2, '0')}/{String(visibleStages.length).padStart(2, '0')}
                        </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                        {visibleStages.map((stage, idx) => {
                            const stepNum = idx + 1;
                            const isDone = activeStep > stepNum;
                            const isCurrent = activeStep === stepNum || (activeStep > visibleStages.length && idx === visibleStages.length - 1);

                            return (
                                <div
                                    key={stage.id || stepNum}
                                    className={`rounded-xl px-2.5 py-2.5 border text-left transition-colors ${
                                        isCurrent
                                            ? 'bg-teal-500/20 border-teal-400/70 shadow-[0_0_18px_-4px_rgba(20,184,166,0.45)]'
                                            : isDone
                                                ? 'bg-white/[0.08] border-white/15'
                                                : 'bg-white/[0.03] border-white/10'
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-1 mb-1">
                                        <span
                                            className={`text-[11px] font-bold portal-nums ${
                                                isCurrent
                                                    ? 'text-teal-300'
                                                    : isDone
                                                        ? 'text-slate-200'
                                                        : 'text-slate-400'
                                            }`}
                                        >
                                            {stage.stepCode || String(stepNum).padStart(2, '0')}
                                        </span>
                                        {isDone ? (
                                            <CheckCircleOutlined className="text-[11px] text-teal-400" />
                                        ) : isCurrent ? (
                                            <span className="relative flex h-2 w-2">
                                                <span className="portal-ping absolute inline-flex h-full w-full rounded-full bg-teal-300 opacity-75" />
                                                <span className="relative inline-flex rounded-full h-2 w-2 bg-teal-300" />
                                            </span>
                                        ) : (
                                            <span className="w-1.5 h-1.5 rounded-full bg-white/20" />
                                        )}
                                    </div>
                                    <div
                                        className={`text-[11px] leading-[1.35] line-clamp-2 ${
                                            isCurrent ? 'text-white font-semibold' : 'text-slate-300 font-medium'
                                        }`}
                                    >
                                        {stage.shortTitle || stage.title}
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {/* Animated connector progress bar */}
                    <div className="mt-3.5 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                        <div
                            className="h-full rounded-full bg-gradient-to-r from-[#0D9488] to-[#2DD4BF] portal-line-flow transition-all duration-500"
                            style={{ width: `${Math.max(16, progressPercent)}%` }}
                        />
                    </div>
                </div>

                {/* Status Cards Row */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-white/10 bg-white/[0.05] p-3.5">
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-slate-200">
                                <FileTextOutlined className="text-teal-300" />
                                Hồ sơ mẫu học vụ
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-teal-500/20 text-teal-200 border border-teal-400/30 text-[11px] font-semibold">
                                Chuẩn BM
                            </span>
                        </div>
                        <div className="text-[13px] font-semibold text-white leading-snug">
                            Đề cương đề tài ĐATN · Chuẩn quy trình
                        </div>
                        <p className="mt-1 text-[12px] text-slate-300 leading-relaxed">
                            {activeStage
                                ? `Giai đoạn hiện hành: ${activeStage.shortTitle || activeStage.title}`
                                : 'Đồng bộ trực tiếp giữa Sinh viên, GVHD và Hội đồng.'}
                        </p>
                    </div>

                    <div className="rounded-xl border border-white/10 bg-white/[0.05] p-3.5">
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-slate-200">
                                <TeamOutlined className="text-teal-300" />
                                Tiến độ hướng dẫn
                            </span>
                            <span className="text-[11px] font-semibold text-slate-300 portal-nums">
                                1 SV / 1 Đề tài
                            </span>
                        </div>
                        <div className="text-[13px] font-semibold text-white leading-snug portal-nums">
                            {isRegistrationOpen
                                ? (lecturerStats.totalLecturers > 0
                                    ? `${lecturerStats.availableLecturers}/${lecturerStats.totalLecturers} GVHD đang mở nhận`
                                    : 'Tối đa 10 sinh viên / GVHD')
                                : 'Đã đóng cổng đăng ký'}
                        </div>
                        <p className="mt-1 text-[12px] text-slate-300 leading-relaxed">
                            {isRegistrationOpen
                                ? (lecturerStats.remainingSlots > 0
                                    ? `Còn ${lecturerStats.remainingSlots} chỉ tiêu hướng dẫn trong đợt này.`
                                    : 'Theo dõi nhật ký gặp mặt và mốc kiểm tra minh bạch.')
                                : (lecturerStats.totalMentored > 0
                                    ? `Đang hướng dẫn ${lecturerStats.totalMentored} sinh viên trong học kỳ hiện hành.`
                                    : 'Không còn tiếp nhận đăng ký đề tài mới trong giai đoạn này.')}
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function PortalHero({
    configuration,
    currentSemester,
    roadmapStages = [],
    activeStep = 1,
    isRegistrationOpen = false,
    lecturers = [],
    isAuthenticated,
    user,
    onOpenLogin,
    onEnterWorkspace,
    onNavigateSection,
}) {
    const [heroBgSrc, setHeroBgSrc] = useState(
        configuration?.heroImageUrl || '/assets/tdmu-campus-hero.png',
    );

    useEffect(() => {
        setHeroBgSrc(configuration?.heroImageUrl || '/assets/tdmu-campus-hero.png');
    }, [configuration?.heroImageUrl]);

    const lecturerStats = useMemo(() => {
        const list = Array.isArray(lecturers) ? lecturers : [];
        let totalRemaining = 0;
        let totalMentored = 0;
        let availableLecturers = 0;

        for (const lec of list) {
            const max = Number(lec.maxSlots) > 0 ? Number(lec.maxSlots) : 10;
            const current = Math.min(max, lec.activeMentoredCount ?? lec._count?.mentoredTopics ?? (lec.mentoredTopics?.length ?? 0));
            const remain = Math.max(0, max - current);
            totalMentored += current;
            totalRemaining += remain;
            if (remain > 0) availableLecturers += 1;
        }

        return {
            totalLecturers: list.length,
            availableLecturers,
            totalMentored,
            remainingSlots: totalRemaining,
        };
    }, [lecturers]);

    const semesterPillText = currentSemester
        ? `${currentSemester.name}`
        : (configuration?.heroSlogan || 'Cổng thông tin Đồ án Tốt nghiệp chính thức');

    const semesterShortLabel = currentSemester
        ? formatSemesterLabel(currentSemester)
        : 'Đang cập nhật';

    const handlePrimaryAction = () => {
        if (isAuthenticated && user) {
            onEnterWorkspace?.();
            return;
        }
        onOpenLogin?.();
    };

    const handleScrollToRoadmap = () => {
        if (onNavigateSection) {
            onNavigateSection('roadmap');
            return;
        }
        const el = document.getElementById('roadmap');
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    };

    const handleSecondaryAction = () => {
        const rawHref = String(configuration?.secondaryCtaHref || '#roadmap').trim();
        const safeHref = getSafePortalUrl(rawHref, { allowHash: true, allowRelative: true }) || '#roadmap';

        if (safeHref.startsWith('#') && safeHref.length > 1) {
            const targetId = safeHref.slice(1);
            if (onNavigateSection) {
                onNavigateSection(targetId);
                return;
            }
            document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            return;
        }

        if (safeHref === '/login') {
            handlePrimaryAction();
            return;
        }

        if (/^https?:\/\//i.test(safeHref)) {
            window.open(safeHref, '_blank', 'noopener,noreferrer');
            return;
        }

        if (safeHref.startsWith('/')) {
            window.location.assign(safeHref);
            return;
        }

        handleScrollToRoadmap();
    };

    const primaryLabel = isAuthenticated && user
        ? 'Vào không gian làm việc'
        : 'Đăng nhập hệ thống';

    const secondaryLabel = configuration?.secondaryCtaLabel || 'Xem lộ trình quy trình';

    return (
        <section
            id="top"
            className="relative overflow-hidden bg-[#0b3f3c] text-white min-h-[calc(100svh-72px)] flex flex-col justify-between"
        >
            {/* Full-bleed TDMU Campus Background using div (never clipped by img max-width: 100%) */}
            <div
                aria-hidden="true"
                className="absolute -inset-[4%] portal-campus-drift pointer-events-none select-none bg-no-repeat bg-cover"
                style={{
                    backgroundImage: `url("${heroBgSrc}")`,
                    backgroundPosition: 'center 44%',
                }}
            />
            <img
                src={heroBgSrc}
                alt=""
                aria-hidden="true"
                className="hidden"
                onError={() => {
                    if (heroBgSrc !== '/assets/tdmu-campus-hero.png') {
                        setHeroBgSrc('/assets/tdmu-campus-hero.png');
                    } else {
                        setHeroBgSrc('/tdmu-campus.jpg');
                    }
                }}
            />

            {/* Deep Teal TDMU Overlay */}
            <div
                className="absolute inset-0 pointer-events-none"
                style={{ backgroundColor: 'rgba(5, 43, 41, 0.72)' }}
                aria-hidden="true"
            />

            {/* Main Hero Content */}
            <div className="relative z-10 flex-1 flex items-center">
                <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 py-8 sm:py-10 lg:py-12">
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
                        {/* Left Column */}
                        <div className="lg:col-span-6 min-w-0">
                            {/* Semester / Slogan Pill */}
                            <div className="portal-enter inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/25 text-teal-100 backdrop-blur-sm text-[13px] font-medium max-w-full">
                                <ClockCircleOutlined className="text-teal-200 shrink-0" />
                                <span className="truncate">{semesterPillText}</span>
                            </div>

                            {/* Main Heading — clean white with subtle shadow, zero line overlap */}
                            <h1
                                className="portal-enter portal-enter-d1 mt-4 sm:mt-5 text-[1.75rem] sm:text-4xl lg:text-[2.65rem] xl:text-[3rem] font-bold leading-[1.24] tracking-[-0.02em] text-white break-words"
                                style={{ textShadow: '0 2px 18px rgba(0, 0, 0, 0.22)' }}
                            >
                                {configuration?.heroTitle || 'Khởi đầu Đồ án Tốt nghiệp với Quy chuẩn Học thuật Số'}
                            </h1>

                            {/* Description */}
                            <p className="portal-enter portal-enter-d2 mt-3.5 sm:mt-4 text-[15px] sm:text-[17px] text-teal-50/90 leading-relaxed max-w-[54ch]">
                                {configuration?.heroDescription || 'Cổng thông tin chính thức dành cho sinh viên và giảng viên thực hiện Đồ án Tốt nghiệp.'}
                            </p>

                            {/* CTAs (max 2) */}
                            <div className="portal-enter portal-enter-d3 mt-6 sm:mt-7 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
                                <button
                                    type="button"
                                    onClick={handlePrimaryAction}
                                    className="portal-btn w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-white text-[#0f5f59] hover:bg-[#f0fdfa] text-[14.5px] font-semibold shadow-[0_8px_24px_rgba(0,0,0,0.18)] border-0 cursor-pointer"
                                >
                                    {isAuthenticated && user ? <AppstoreOutlined /> : <LoginOutlined />}
                                    <span>{primaryLabel}</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={handleSecondaryAction}
                                    className="portal-btn w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-white/10 text-white border border-white/40 hover:bg-white/20 backdrop-blur-sm text-[14.5px] font-semibold cursor-pointer"
                                >
                                    <span>{secondaryLabel}</span>
                                    <ArrowRightOutlined className="text-[13px] text-teal-100" />
                                </button>
                            </div>

                            {/* Live Metrics Strip with AnimatedCounter */}
                            <div className="portal-enter portal-enter-d4 mt-8 sm:mt-9 pt-5 sm:pt-6 border-t border-white/15 grid grid-cols-2 sm:grid-cols-4 gap-3.5 sm:gap-0 sm:divide-x sm:divide-white/15">
                                <div className="sm:pr-4 min-w-0">
                                    <div className="text-[12px] font-medium text-slate-300">Học kỳ hiện tại</div>
                                    <div
                                        className="mt-1 text-[14.5px] font-bold text-white portal-nums truncate"
                                        title={semesterShortLabel}
                                    >
                                        {semesterShortLabel}
                                    </div>
                                </div>

                                <div className="sm:px-4 min-w-0">
                                    <div className="text-[12px] font-medium text-slate-300">Giảng viên HD</div>
                                    <div className="mt-1 text-[20px] font-bold text-white portal-nums leading-tight">
                                        {lecturerStats.totalLecturers > 0 ? (
                                            <AnimatedCounter value={lecturerStats.totalLecturers} delay={120} />
                                        ) : (
                                            '—'
                                        )}
                                    </div>
                                </div>

                                <div className="sm:px-4 min-w-0">
                                    <div className="text-[12px] font-medium text-slate-300">
                                        {isRegistrationOpen ? 'Chỉ tiêu tiếp nhận' : 'Đang hướng dẫn'}
                                    </div>
                                    <div className="mt-1 text-[20px] font-bold text-teal-300 portal-nums leading-tight">
                                        {isRegistrationOpen ? (
                                            lecturerStats.totalLecturers > 0 ? (
                                                <AnimatedCounter value={lecturerStats.remainingSlots} delay={220} />
                                            ) : (
                                                '10 SV/GV'
                                            )
                                        ) : lecturerStats.totalLecturers > 0 ? (
                                            <AnimatedCounter value={lecturerStats.totalMentored} delay={220} suffix=" SV" />
                                        ) : (
                                            '—'
                                        )}
                                    </div>
                                </div>

                                <div className="sm:pl-4 min-w-0">
                                    <div className="text-[12px] font-medium text-slate-300">Chặng quy trình</div>
                                    <div className="mt-1 text-[20px] font-bold text-white portal-nums leading-tight">
                                        <AnimatedCounter value={roadmapStages.length} delay={320} />
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Right Column: Dark Glass DACN App-Frame */}
                        <div className="lg:col-span-6 min-w-0 portal-enter portal-enter-frame">
                            <HeroAppFrame
                                currentSemester={currentSemester}
                                roadmapStages={roadmapStages}
                                activeStep={activeStep}
                                isRegistrationOpen={isRegistrationOpen}
                                lecturerStats={lecturerStats}
                            />
                        </div>
                    </div>
                </div>
            </div>

            {/* Bottom Scroll Indicator */}
            <div className="relative z-10 pb-6 pt-1 flex justify-center">
                <button
                    type="button"
                    onClick={handleScrollToRoadmap}
                    aria-label="Cuộn xuống lộ trình học thuật"
                    className="hero-scroll-indicator group inline-flex flex-col items-center gap-1.5 px-4 py-2 rounded-full text-slate-200 hover:text-white transition-colors bg-transparent border-0 cursor-pointer"
                >
                    <span className="text-[12.5px] font-medium tracking-wide text-slate-200 group-hover:text-teal-200 transition-colors">
                        Khám phá lộ trình
                    </span>
                    <span className="portal-scroll-bounce inline-flex items-center justify-center w-8 h-8 rounded-full border border-white/25 bg-white/10 backdrop-blur-sm group-hover:border-teal-300/60 group-hover:bg-teal-500/20 transition-colors">
                        <DownOutlined className="text-[12px] text-teal-200" />
                    </span>
                </button>
            </div>
        </section>
    );
}
