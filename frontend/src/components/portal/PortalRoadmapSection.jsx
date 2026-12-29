import { useState } from 'react';
import { Modal } from 'antd';
import {
    CheckCircleOutlined,
    FileTextOutlined,
    SafetyCertificateOutlined,
    ArrowRightOutlined,
    ClockCircleOutlined,
    FileSearchOutlined,
    FileProtectOutlined,
    AuditOutlined,
    ScheduleOutlined,
    TrophyOutlined,
    CompassOutlined,
} from '@ant-design/icons';
import useMobileViewport from '../../hooks/useMobileViewport';
import { formatPortalFormLabel } from '../../utils/portalContent';

const STAGE_ICONS = [
    FileSearchOutlined,
    FileProtectOutlined,
    AuditOutlined,
    ScheduleOutlined,
    CheckCircleOutlined,
    TrophyOutlined,
];

function getStageIcon(stepNum) {
    return STAGE_ICONS[stepNum - 1] || CompassOutlined;
}

export default function PortalRoadmapSection({
    section,
    stages = [],
    activeStep = 1,
}) {
    const { isMobile } = useMobileViewport();
    const [selectedStage, setSelectedStage] = useState(null);

    const totalStages = stages.length || 6;
    const clampedActive = Math.max(1, Math.min(totalStages, activeStep || 1));
    const progressPercent = totalStages > 1
        ? Math.min(100, Math.round(((clampedActive - 1) / (totalStages - 1)) * 100))
        : 100;

    return (
        <section id="roadmap" className="scroll-mt-[72px] bg-white py-10 lg:py-14 border-b border-slate-200/80">
            <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12">
                {/* Centered Section Header */}
                <div className="text-center max-w-3xl mx-auto mb-7 lg:mb-8">
                    <div className="text-[12.5px] font-semibold uppercase tracking-wider text-[#0D9488]">
                        {section?.eyebrow || 'Lộ trình học thuật'}
                    </div>
                    <h2 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-[1.3]">
                        {section?.title || 'Quy trình 6 chặng Đồ án Tốt nghiệp'}
                    </h2>
                    <p className="mt-2.5 text-[15px] text-slate-600 leading-relaxed">
                        {section?.description || 'Theo dõi đầy đủ các mốc triển khai từ đăng ký đề tài, duyệt đề cương, tiến độ đến bảo vệ và lưu chiểu.'}
                    </p>
                </div>

                {/* Horizontal Animated Progress Track (Desktop & Tablet) */}
                {stages.length > 0 && (
                    <div className="mb-7 hidden sm:block">
                        <div className="relative px-4">
                            {/* Base track line */}
                            <div
                                className="absolute left-4 right-4 top-3.5 h-1 rounded-full bg-slate-200/90"
                                aria-hidden="true"
                            />
                            {/* Active progress line with flowing highlight */}
                            <div
                                className="absolute left-4 top-3.5 h-1 rounded-full bg-gradient-to-r from-[#0D9488] to-[#14B8A6] portal-line-flow transition-all duration-500"
                                style={{
                                    width: `calc(${Math.max(8, progressPercent)}% - ${progressPercent > 90 ? '2rem' : '0px'})`,
                                    maxWidth: 'calc(100% - 2rem)',
                                }}
                                aria-hidden="true"
                            />

                            <div className="relative grid grid-cols-6 gap-2">
                                {stages.slice(0, 6).map((stage, idx) => {
                                    const stepNum = stage.stepNumber || idx + 1;
                                    const isCurrent = activeStep === stepNum;
                                    const isCompleted = activeStep > stepNum;

                                    return (
                                        <button
                                            key={stage.id || stepNum}
                                            type="button"
                                            onClick={() => setSelectedStage(stage)}
                                            className="group flex flex-col items-center text-center bg-transparent border-0 p-0 cursor-pointer"
                                        >
                                            <span className="relative flex items-center justify-center w-8 h-8">
                                                {isCurrent && (
                                                    <span
                                                        className="portal-ping absolute inline-flex h-6 w-6 rounded-full bg-[#0D9488]/40"
                                                        aria-hidden="true"
                                                    />
                                                )}
                                                <span
                                                    className={`relative z-10 flex items-center justify-center w-7 h-7 rounded-full text-[11.5px] font-bold portal-nums border-2 transition-colors ${
                                                        isCurrent
                                                            ? 'bg-[#0D9488] border-[#0D9488] text-white shadow-sm'
                                                            : isCompleted
                                                                ? 'bg-[#F0FDFA] border-[#0D9488] text-[#0D9488]'
                                                                : 'bg-white border-slate-300 text-slate-500 group-hover:border-[#0D9488]/60 group-hover:text-[#0D9488]'
                                                    }`}
                                                >
                                                    {isCompleted ? (
                                                        <CheckCircleOutlined className="text-[12px]" />
                                                    ) : (
                                                        stage.stepCode || String(stepNum).padStart(2, '0')
                                                    )}
                                                </span>
                                            </span>
                                            <span
                                                className={`mt-2 text-[12px] leading-snug line-clamp-1 transition-colors ${
                                                    isCurrent
                                                        ? 'font-semibold text-[#0D9488]'
                                                        : 'font-medium text-slate-500 group-hover:text-slate-900'
                                                }`}
                                            >
                                                {stage.shortTitle || stage.title}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                )}

                {/* Editorial Roadmap Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 lg:gap-5">
                    {stages.map((stage, index) => {
                        const stepNum = stage.stepNumber || index + 1;
                        const isCurrent = activeStep === stepNum;
                        const isCompleted = activeStep > stepNum;
                        const StageIcon = getStageIcon(stepNum);

                        return (
                            <button
                                key={stage.id || stepNum}
                                type="button"
                                onClick={() => setSelectedStage(stage)}
                                className={`group relative overflow-hidden portal-card-interactive text-left rounded-2xl p-4 sm:p-6 border flex flex-col justify-between cursor-pointer ${
                                    isCurrent
                                        ? 'border-[#0D9488] ring-1 ring-[#0D9488]/25 bg-[#F0FDFA]'
                                        : 'border-slate-200/90 bg-white'
                                }`}
                            >
                                {/* Subtle top accent bar */}
                                <span
                                    aria-hidden="true"
                                    className={`absolute top-0 left-0 right-0 h-[3px] transition-colors duration-200 ${
                                        isCurrent
                                            ? 'bg-gradient-to-r from-[#0D9488] to-[#14B8A6]'
                                            : 'bg-transparent group-hover:bg-[#0D9488]/70'
                                    }`}
                                />

                                <div>
                                    {/* Top Row: Stage Icon + Step Number + Badges */}
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex items-center gap-3">
                                            <div
                                                className={`w-10 h-10 rounded-xl flex items-center justify-center text-[18px] shrink-0 transition-colors duration-200 ${
                                                    isCurrent
                                                        ? 'bg-[#0D9488] text-white shadow-sm'
                                                        : 'bg-[#F0FDFA] text-[#0D9488] border border-[#99F6E4]/80 group-hover:bg-[#0D9488] group-hover:text-white group-hover:border-[#0D9488]'
                                                }`}
                                            >
                                                <StageIcon />
                                            </div>
                                            <span
                                                className={`text-2xl font-bold tracking-tight portal-nums leading-none transition-colors ${
                                                    isCurrent ? 'text-[#0F766E]' : 'text-slate-300 group-hover:text-[#0D9488]/80'
                                                }`}
                                            >
                                                {stage.stepCode || String(stepNum).padStart(2, '0')}
                                            </span>
                                        </div>

                                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                                            {stage.formCode && (
                                                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11.5px] font-semibold">
                                                    {formatPortalFormLabel(stage.formCode)}
                                                </span>
                                            )}
                                            {isCurrent && (
                                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white text-[#0F766E] border border-[#99F6E4] text-[11.5px] font-semibold shadow-xs">
                                                    <span className="relative flex h-2 w-2" aria-hidden="true">
                                                        <span className="portal-ping absolute inline-flex h-full w-full rounded-full bg-[#0D9488] opacity-75" />
                                                        <span className="relative inline-flex rounded-full h-2 w-2 bg-[#0D9488]" />
                                                    </span>
                                                    Chặng hiện tại
                                                </span>
                                            )}
                                            {isCompleted && !isCurrent && (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11.5px] font-medium">
                                                    <CheckCircleOutlined className="text-[#0D9488]" />
                                                    Đã qua
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {/* Timeframe */}
                                    {stage.timeframe && (
                                        <div className="mt-3.5 inline-flex items-center gap-1.5 text-[12px] font-medium text-slate-500">
                                            <ClockCircleOutlined className="text-slate-400" />
                                            <span>{stage.timeframe}</span>
                                        </div>
                                    )}

                                    {/* Title & Summary */}
                                    <h3 className="mt-2 text-[16.5px] font-bold text-slate-900 leading-[1.35] group-hover:text-[#0F766E] transition-colors">
                                        {stage.title}
                                    </h3>

                                    {stage.summary && (
                                        <p className="mt-2 text-[13.5px] text-slate-600 leading-relaxed line-clamp-3">
                                            {stage.summary}
                                        </p>
                                    )}
                                </div>

                                {/* Footer Link */}
                                <div className={`mt-4 pt-3.5 border-t flex items-center justify-between text-[13px] font-semibold text-[#0D9488] ${
                                    isCurrent ? 'border-[#99F6E4]/70' : 'border-slate-100'
                                }`}>
                                    <span>Xem yêu cầu &amp; quy định</span>
                                    <ArrowRightOutlined className="text-[12px] transition-transform duration-200 group-hover:translate-x-1" />
                                </div>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Stage Detail Modal */}
            <Modal
                open={Boolean(selectedStage)}
                onCancel={() => setSelectedStage(null)}
                footer={null}
                width={isMobile ? 'calc(100vw - 24px)' : 620}
                centered
                title={
                    selectedStage ? (
                        <div className="pr-6">
                            <div className="flex flex-wrap items-center gap-2 mb-1">
                                <span className="text-[12px] font-bold uppercase tracking-wider text-[#0D9488] portal-nums">
                                    Chặng {selectedStage.stepCode || String(selectedStage.stepNumber).padStart(2, '0')}
                                </span>
                                {selectedStage.timeframe && (
                                    <span className="text-[12px] text-slate-500">
                                        {selectedStage.timeframe}
                                    </span>
                                )}
                                {selectedStage.formCode && (
                                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11.5px] font-semibold">
                                        {formatPortalFormLabel(selectedStage.formCode)}
                                    </span>
                                )}
                            </div>
                            <div className="text-[18px] font-bold text-slate-900 leading-[1.35]">
                                {selectedStage.title}
                            </div>
                        </div>
                    ) : null
                }
            >
                {selectedStage && (
                    <div className="space-y-5 pt-2">
                        {selectedStage.summary && (
                            <p className="text-[14.5px] text-slate-600 leading-relaxed">
                                {selectedStage.summary}
                            </p>
                        )}

                        {Array.isArray(selectedStage.deliverables) && selectedStage.deliverables.length > 0 && (
                            <div className="rounded-xl bg-[#F8FAF9] border border-slate-200/80 p-4">
                                <div className="flex items-center gap-2 text-[13.5px] font-bold text-slate-900 mb-3">
                                    <FileTextOutlined className="text-[#0D9488]" />
                                    <span>Sản phẩm &amp; Hồ sơ cần hoàn thành</span>
                                </div>
                                <ul className="space-y-2 list-none m-0 p-0">
                                    {selectedStage.deliverables.map((item, i) => (
                                        <li key={i} className="flex items-start gap-2.5 text-[14px] text-slate-700">
                                            <CheckCircleOutlined className="text-[#0D9488] mt-1 shrink-0" />
                                            <span>{item}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}

                        {Array.isArray(selectedStage.rules) && selectedStage.rules.length > 0 && (
                            <div className="rounded-xl bg-white border border-slate-200/80 p-4">
                                <div className="flex items-center gap-2 text-[13.5px] font-bold text-slate-900 mb-3">
                                    <SafetyCertificateOutlined className="text-slate-600" />
                                    <span>Quy định bắt buộc</span>
                                </div>
                                <ul className="space-y-2 list-disc pl-5 m-0 text-[14px] text-slate-600">
                                    {selectedStage.rules.map((rule, i) => (
                                        <li key={i}>{rule}</li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>
                )}
            </Modal>
        </section>
    );
}
