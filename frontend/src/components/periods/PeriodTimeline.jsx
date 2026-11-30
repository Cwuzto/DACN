import {
    AuditOutlined,
    CalendarOutlined,
    CheckCircleOutlined,
    FileDoneOutlined,
    UnlockOutlined,
} from '@ant-design/icons';

export const TIMELINE_STEP_THEMES = [
    {
        gradient: 'from-teal-500 to-emerald-500',
        ring: 'ring-teal-500/25',
        ping: 'bg-teal-400',
        text: 'text-teal-700',
        pill: 'bg-teal-50 text-teal-800 border-teal-200',
        icon: <CalendarOutlined />,
    },
    {
        gradient: 'from-sky-500 to-cyan-500',
        ring: 'ring-sky-500/25',
        ping: 'bg-sky-400',
        text: 'text-sky-700',
        pill: 'bg-sky-50 text-sky-800 border-sky-200',
        icon: <UnlockOutlined />,
    },
    {
        gradient: 'from-indigo-500 to-blue-500',
        ring: 'ring-indigo-500/25',
        ping: 'bg-indigo-400',
        text: 'text-indigo-700',
        pill: 'bg-indigo-50 text-indigo-800 border-indigo-200',
        icon: <AuditOutlined />,
    },
    {
        gradient: 'from-purple-600 to-fuchsia-500',
        ring: 'ring-purple-500/25',
        ping: 'bg-purple-400',
        text: 'text-purple-700',
        pill: 'bg-purple-50 text-purple-800 border-purple-200',
        icon: <FileDoneOutlined />,
    },
    {
        gradient: 'from-emerald-500 to-teal-500',
        ring: 'ring-emerald-500/25',
        ping: 'bg-emerald-400',
        text: 'text-emerald-700',
        pill: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        icon: <CheckCircleOutlined />,
    },
];

export default function PeriodTimeline({ milestones = [], status }) {
    const activeIndex =
        status === 'COMPLETED' ? 4 :
        status === 'DEFENSE' ? 3 :
        status === 'ONGOING' ? 2 :
        status === 'REGISTRATION' ? 1 :
        0;

    const isUpcoming = status === 'UPCOMING';
    const isCompleted = status === 'COMPLETED';
    const totalSegments = Math.max(milestones.length - 1, 1);
    const fillPercent = isUpcoming ? 0 : Math.min(100, Math.round((activeIndex / totalSegments) * 100));

    return (
        <div className="w-full max-w-[600px] mx-auto px-2 py-1 select-none">
            <div className="relative flex items-start justify-between">
                {/* Background Rail */}
                <div
                    className="absolute top-4 left-6 right-6 h-1.5 rounded-full bg-slate-200/80 overflow-hidden"
                    aria-hidden="true"
                >
                    {/* Animated Gradient Progress Fill */}
                    <div
                        className="h-full rounded-full bg-gradient-to-r from-teal-500 via-sky-500 via-indigo-500 to-emerald-500 transition-all duration-700 ease-out relative"
                        style={{ width: `${fillPercent}%` }}
                    >
                        {!isCompleted && fillPercent > 0 && (
                            <span className="absolute inset-0 bg-gradient-to-r from-transparent via-white/45 to-transparent animate-pulse motion-reduce:animate-none" />
                        )}
                    </div>
                </div>

                {milestones.map((milestone, idx) => {
                    const theme = TIMELINE_STEP_THEMES[idx] || TIMELINE_STEP_THEMES[0];
                    const stepDone = isCompleted || (!isUpcoming && idx < activeIndex);
                    const stepActive = !isCompleted && (isUpcoming ? idx === 0 : idx === activeIndex);

                    return (
                        <div
                            key={milestone.title || idx}
                            className="relative z-10 flex flex-col items-center text-center flex-1 min-w-[78px] group"
                        >
                            {/* Step Node */}
                            <div className="relative flex items-center justify-center">
                                {stepActive && (
                                    <span
                                        className={`absolute inline-flex h-9 w-9 rounded-full opacity-40 animate-ping motion-reduce:animate-none ${theme.ping}`}
                                        aria-hidden="true"
                                    />
                                )}
                                <div
                                    className={`relative w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all duration-300 group-hover:scale-110 ${
                                        stepDone
                                            ? `bg-gradient-to-br ${theme.gradient} text-white shadow-sm`
                                            : stepActive
                                            ? `bg-gradient-to-br ${theme.gradient} text-white shadow-md ring-4 ${theme.ring}`
                                            : 'bg-white text-slate-400 border-2 border-slate-200 group-hover:border-slate-300'
                                    }`}
                                >
                                    {stepDone ? <CheckCircleOutlined /> : theme.icon}
                                </div>
                            </div>

                            {/* Title */}
                            <span
                                className={`mt-2 text-[11.5px] leading-tight transition-colors ${
                                    stepActive
                                        ? `font-extrabold ${theme.text}`
                                        : stepDone
                                        ? 'font-bold text-slate-800'
                                        : 'font-semibold text-slate-500'
                                }`}
                            >
                                {milestone.title}
                            </span>

                            {/* Date Pill */}
                            {milestone.date && (
                                <span
                                    className={`mt-1 inline-flex items-center px-1.5 py-0.5 rounded-md border text-[10px] font-mono font-semibold transition-all ${
                                        stepActive || stepDone
                                            ? theme.pill
                                            : 'bg-slate-50 text-slate-500 border-slate-200/80'
                                    }`}
                                >
                                    {milestone.date}
                                </span>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

