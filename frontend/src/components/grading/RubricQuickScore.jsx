import { useEffect, useMemo, useState } from 'react';
import { Button, Tag, message } from 'antd';
import {
    CompressOutlined,
    DownOutlined,
    ExpandAltOutlined,
    InfoCircleOutlined,
    RightOutlined,
} from '@ant-design/icons';
import {
    DEFAULT_RUBRIC_LEVEL_POLICY,
    RUBRIC_LEVELS,
    RUBRIC_LEVEL_LABELS,
    fillEmptyCriteria,
    getLevelForScore,
    getLevelScoreRange,
    getRandomRoundedScoreInLevel,
    isScoredValue,
    resolveRubricLevelPolicy,
    roundScore2,
} from '../../utils/rubricLevelPolicy';

const GROUP_COLOR_THEMES = [
    {
        accent: '#0369A1',
        headerBg: 'linear-gradient(135deg, #F0F9FF 0%, #E0F2FE 100%)',
        border: '#BAE6FD',
        badgeBg: '#E0F2FE',
        badgeText: '#075985',
        quickBarBg: '#F8FCFF',
    },
    {
        accent: '#0F766E',
        headerBg: 'linear-gradient(135deg, #F0FDFA 0%, #CCFBF1 100%)',
        border: '#99F6E4',
        badgeBg: '#CCFBF1',
        badgeText: '#115E59',
        quickBarBg: '#F4FEFC',
    },
    {
        accent: '#B45309',
        headerBg: 'linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 100%)',
        border: '#FDE68A',
        badgeBg: '#FEF3C7',
        badgeText: '#92400E',
        quickBarBg: '#FFFCF2',
    },
    {
        accent: '#4338CA',
        headerBg: 'linear-gradient(135deg, #EEF2FF 0%, #E0E7FF 100%)',
        border: '#C7D2FE',
        badgeBg: '#E0E7FF',
        badgeText: '#3730A3',
        quickBarBg: '#F7F8FF',
    },
];

export default function RubricQuickScore({
    categories = [],
    policy = DEFAULT_RUBRIC_LEVEL_POLICY,
    scoresMap = {},
    commentsMap = {},
    disabled = false,
    onScoresChange,
    onCommentChange,
    onGroupFill,
    showCriterionComments = false,
    compact,
    defaultCompact = false,
    allowCompactToggle = false,
    collapsibleGroups = false,
    hideTopSummary = false,
    focusGroupRequest = null,
}) {
    const [groupFeedback, setGroupFeedback] = useState({});
    const [draftInputs, setDraftInputs] = useState({});
    const [internalCompact, setInternalCompact] = useState(defaultCompact);
    const [collapsedGroups, setCollapsedGroups] = useState({});
    const [expandedInfoMap, setExpandedInfoMap] = useState({});

    useEffect(() => {
        if (!focusGroupRequest?.groupKey) return;
        setCollapsedGroups((prev) => {
            if (!prev[focusGroupRequest.groupKey]) return prev;
            return { ...prev, [focusGroupRequest.groupKey]: false };
        });
    }, [focusGroupRequest]);

    const isCompact = typeof compact === 'boolean' ? compact : internalCompact;
    const resolvedPolicy = useMemo(() => resolveRubricLevelPolicy(policy), [policy]);

    const allCriteria = useMemo(
        () => (categories || []).flatMap((group) => group.criteria || []),
        [categories]
    );

    const summary = useMemo(() => {
        let scoredCount = 0;
        let totalScore = 0;
        let totalMax = 0;

        for (const cri of allCriteria) {
            totalMax += Number(cri.maxScore) || 0;
            const val = scoresMap?.[cri.code];
            if (isScoredValue(val)) {
                scoredCount += 1;
                totalScore += Number(val);
            }
        }

        return {
            scoredCount,
            totalCount: allCriteria.length,
            totalScore: roundScore2(totalScore),
            totalMax: roundScore2(totalMax),
        };
    }, [allCriteria, scoresMap]);

    const handleSelectLevel = (criterion, levelCode) => {
        if (disabled || !criterion?.code) return;
        const max = Number(criterion.maxScore) || 0;
        if (max <= 0) return;

        const randomScore = getRandomRoundedScoreInLevel(max, levelCode, resolvedPolicy);
        setDraftInputs((prev) => {
            if (!(criterion.code in prev)) return prev;
            const next = { ...prev };
            delete next[criterion.code];
            return next;
        });
        onScoresChange?.({
            ...(scoresMap || {}),
            [criterion.code]: randomScore,
        });
    };

    const handleNumericFocus = (criterion) => {
        if (disabled || !criterion?.code) return;
        const val = scoresMap?.[criterion.code];
        setDraftInputs((prev) => ({
            ...prev,
            [criterion.code]: isScoredValue(val) ? String(val) : '',
        }));
    };

    const handleNumericChange = (criterion, event) => {
        if (disabled || !criterion?.code) return;
        const raw = event.target.value;
        const badInput = Boolean(event.target.validity?.badInput);

        setDraftInputs((prev) => ({
            ...prev,
            [criterion.code]: raw,
        }));

        if (raw === '') {
            if (!badInput) {
                onScoresChange?.({
                    ...(scoresMap || {}),
                    [criterion.code]: null,
                });
            }
            return;
        }

        const num = Number(raw);
        if (!Number.isFinite(num)) return;

        const max = Number(criterion.maxScore) || 0;
        let clamped = num;
        if (clamped < 0) clamped = 0;
        if (max > 0 && clamped > max) clamped = max;

        onScoresChange?.({
            ...(scoresMap || {}),
            [criterion.code]: roundScore2(clamped),
        });
    };

    const handleNumericBlur = (criterion) => {
        if (!criterion?.code) return;
        setDraftInputs((prev) => {
            if (!(criterion.code in prev)) return prev;
            const next = { ...prev };
            delete next[criterion.code];
            return next;
        });
    };

    const handleGroupQuickFill = (group, groupKey, levelCode) => {
        if (disabled) return;
        const groupCriteria = group.criteria || [];
        const { nextScoresMap, filledCount, keptCount } = fillEmptyCriteria(
            groupCriteria,
            scoresMap,
            levelCode,
            resolvedPolicy
        );

        setDraftInputs((prev) => {
            const next = { ...prev };
            for (const cri of groupCriteria) {
                if (cri?.code && !isScoredValue(scoresMap?.[cri.code])) {
                    delete next[cri.code];
                }
            }
            return next;
        });

        onScoresChange?.(nextScoresMap);

        const levelLabel = RUBRIC_LEVEL_LABELS[levelCode] || levelCode;
        const feedbackText = filledCount > 0
            ? `Đã điền ${filledCount} mục trống (${levelLabel}), giữ nguyên ${keptCount} mục đã chấm.`
            : `Không có mục trống để điền (đã giữ nguyên ${keptCount} mục đã chấm).`;

        setGroupFeedback((prev) => ({
            ...prev,
            [groupKey]: {
                levelCode,
                filledCount,
                keptCount,
                text: feedbackText,
            },
        }));

        message.info(feedbackText);
        onGroupFill?.({
            group,
            levelCode,
            filledCount,
            keptCount,
            nextScoresMap,
        });
    };

    const toggleGroupCollapse = (groupKey) => {
        if (!collapsibleGroups) return;
        setCollapsedGroups((prev) => ({
            ...prev,
            [groupKey]: !prev[groupKey],
        }));
    };

    const toggleCriterionInfo = (criterionCode) => {
        setExpandedInfoMap((prev) => ({
            ...prev,
            [criterionCode]: !prev[criterionCode],
        }));
    };

    if (!categories?.length) {
        return (
            <div style={{ padding: 16, textAlign: 'center', color: 'var(--muted, #64748B)', fontSize: 13 }}>
                Chưa có tiêu chí rubric để chấm điểm.
            </div>
        );
    }

    return (
        <div className="rubric-quick-score" style={{ width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}>
            {/* Overall progress bar */}
            {!hideTopSummary && (() => {
                const progressPct = summary.totalCount > 0
                    ? Math.round((summary.scoredCount / summary.totalCount) * 100)
                    : 0;
                const isAllDone = summary.totalCount > 0 && summary.scoredCount === summary.totalCount;
                return (
                    <div
                        style={{
                            padding: '12px 14px',
                            marginBottom: 16,
                            background: isAllDone
                                ? 'linear-gradient(135deg, #ECFDF5 0%, #F0FDF4 100%)'
                                : 'linear-gradient(135deg, #F0FDFA 0%, #F0F9FF 100%)',
                            border: `1px solid ${isAllDone ? '#86EFAC' : '#99F6E4'}`,
                            borderRadius: 12,
                            boxShadow: '0 1px 2px rgba(15, 118, 110, 0.06)',
                        }}
                    >
                        <div
                            style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 8,
                            }}
                        >
                            <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }} data-testid="rubric-progress-text">
                                Tiến độ chấm:{' '}
                                <span
                                    className="mono"
                                    style={{
                                        color: isAllDone ? '#15803D' : '#0F766E',
                                        background: '#FFFFFF',
                                        padding: '2px 7px',
                                        borderRadius: 6,
                                        border: `1px solid ${isAllDone ? '#86EFAC' : '#99F6E4'}`,
                                    }}
                                >
                                    {summary.scoredCount}/{summary.totalCount}
                                </span>{' '}
                                mục đã chấm
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                                <div
                                    style={{
                                        fontSize: 13,
                                        fontWeight: 800,
                                        color: isAllDone ? '#15803D' : '#0F766E',
                                        background: '#FFFFFF',
                                        padding: '3px 10px',
                                        borderRadius: 999,
                                        border: `1px solid ${isAllDone ? '#86EFAC' : '#99F6E4'}`,
                                    }}
                                    data-testid="rubric-total-preview"
                                >
                                    Tổng tạm tính: <span className="mono">{summary.totalScore.toFixed(2)} / {summary.totalMax.toFixed(2)}đ</span>
                                </div>
                                {allowCompactToggle && typeof compact !== 'boolean' && (
                                    <Button
                                        size="small"
                                        icon={isCompact ? <ExpandAltOutlined /> : <CompressOutlined />}
                                        onClick={() => setInternalCompact((prev) => !prev)}
                                        className="text-teal-800 border-teal-300 bg-white"
                                    >
                                        {isCompact ? 'Hiện mô tả chi tiết' : 'Thu gọn mô tả'}
                                    </Button>
                                )}
                            </div>
                        </div>
                        <div
                            style={{
                                marginTop: 8,
                                height: 6,
                                width: '100%',
                                borderRadius: 999,
                                background: 'rgba(15, 118, 110, 0.12)',
                                overflow: 'hidden',
                            }}
                        >
                            <div
                                style={{
                                    height: '100%',
                                    width: `${progressPct}%`,
                                    borderRadius: 999,
                                    background: isAllDone
                                        ? 'linear-gradient(90deg, #16A34A 0%, #0D9488 100%)'
                                        : 'linear-gradient(90deg, #0D9488 0%, #0284C7 100%)',
                                    transition: 'width 200ms ease',
                                }}
                            />
                        </div>
                    </div>
                );
            })()}

            <div id="rubric-groups-container" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {categories.map((group, gIdx) => {
                    const groupKey = group.code || `group-${gIdx}`;
                    const groupTheme = GROUP_COLOR_THEMES[gIdx % GROUP_COLOR_THEMES.length];
                    const groupCriteria = group.criteria || [];
                    const groupMax = roundScore2(
                        groupCriteria.reduce((sum, c) => sum + (Number(c.maxScore) || 0), 0)
                    );
                    const groupScore = roundScore2(
                        groupCriteria.reduce(
                            (sum, c) => sum + (isScoredValue(scoresMap?.[c.code]) ? Number(scoresMap[c.code]) : 0),
                            0
                        )
                    );
                    const groupScoredCount = groupCriteria.filter((c) => isScoredValue(scoresMap?.[c.code])).length;
                    const isGroupComplete = groupCriteria.length > 0 && groupScoredCount === groupCriteria.length;
                    const isCollapsed = Boolean(collapsibleGroups && collapsedGroups[groupKey]);
                    const feedback = groupFeedback[groupKey];

                    return (
                        <div
                            className="rubric-group"
                            key={groupKey}
                            style={{
                                boxSizing: 'border-box',
                                maxWidth: '100%',
                                marginBottom: 0,
                                borderRadius: 12,
                                border: `1px solid ${groupTheme.border}`,
                                borderLeft: `4px solid ${groupTheme.accent}`,
                                background: '#FFFFFF',
                                overflow: 'hidden',
                                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
                            }}
                        >
                            <div
                                className="rubric-group-title"
                                style={{
                                    display: 'flex',
                                    flexWrap: 'wrap',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    gap: 8,
                                    padding: '10px 14px',
                                    marginBottom: 0,
                                    background: groupTheme.headerBg,
                                    borderBottom: isCollapsed ? 'none' : `1px solid ${groupTheme.border}`,
                                    color: '#0F172A',
                                }}
                            >
                                {collapsibleGroups ? (
                                    <button
                                        type="button"
                                        aria-expanded={!isCollapsed}
                                        onClick={() => toggleGroupCollapse(groupKey)}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: 8,
                                            width: '100%',
                                            background: 'transparent',
                                            border: 0,
                                            padding: 0,
                                            textAlign: 'left',
                                            cursor: 'pointer',
                                            color: 'inherit',
                                            font: 'inherit',
                                            touchAction: 'manipulation',
                                        }}
                                    >
                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, color: groupTheme.badgeText, fontWeight: 700 }}>
                                            {isCollapsed ? <RightOutlined style={{ fontSize: 11 }} /> : <DownOutlined style={{ fontSize: 11 }} />}
                                            <span>
                                                {group.name} — Tối đa {groupMax.toFixed(2)} điểm
                                            </span>
                                        </span>
                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                                            <span
                                                style={{
                                                    fontSize: 11.5,
                                                    fontWeight: 700,
                                                    color: isGroupComplete ? '#15803D' : groupTheme.badgeText,
                                                    background: isGroupComplete ? '#DCFCE7' : '#FFFFFF',
                                                    padding: '2px 8px',
                                                    borderRadius: 999,
                                                    border: `1px solid ${isGroupComplete ? '#86EFAC' : groupTheme.border}`,
                                                }}
                                            >
                                                {groupScoredCount}/{groupCriteria.length} mục
                                            </span>
                                            <span
                                                className="mono"
                                                style={{
                                                    color: groupTheme.accent,
                                                    fontWeight: 800,
                                                    background: '#FFFFFF',
                                                    padding: '2px 8px',
                                                    borderRadius: 999,
                                                    border: `1px solid ${groupTheme.border}`,
                                                }}
                                                data-testid={`rubric-group-subtotal-${groupKey}`}
                                            >
                                                {groupScore.toFixed(2)} / {groupMax.toFixed(2)}đ
                                            </span>
                                        </span>
                                    </button>
                                ) : (
                                    <>
                                        <span style={{ color: groupTheme.badgeText, fontWeight: 700 }}>
                                            {group.name} — Tối đa {groupMax.toFixed(2)} điểm
                                        </span>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                            <span
                                                style={{
                                                    fontSize: 11.5,
                                                    fontWeight: 700,
                                                    color: isGroupComplete ? '#15803D' : groupTheme.badgeText,
                                                    background: isGroupComplete ? '#DCFCE7' : '#FFFFFF',
                                                    padding: '2px 8px',
                                                    borderRadius: 999,
                                                    border: `1px solid ${isGroupComplete ? '#86EFAC' : groupTheme.border}`,
                                                }}
                                            >
                                                {groupScoredCount}/{groupCriteria.length} mục
                                            </span>
                                            <span
                                                className="mono"
                                                style={{
                                                    color: groupTheme.accent,
                                                    fontWeight: 800,
                                                    background: '#FFFFFF',
                                                    padding: '2px 8px',
                                                    borderRadius: 999,
                                                    border: `1px solid ${groupTheme.border}`,
                                                }}
                                                data-testid={`rubric-group-subtotal-${groupKey}`}
                                            >
                                                {groupScore.toFixed(2)} / {groupMax.toFixed(2)}đ
                                            </span>
                                        </div>
                                    </>
                                )}
                            </div>

                            {!isCollapsed && (
                                <div style={{ padding: isCompact ? '10px 10px 4px' : '12px 14px 6px' }}>
                                    {/* Per-group quick-fill bar */}
                                    <div
                                        role="group"
                                        aria-label={`Chọn mức cho các mục chưa chấm — ${group.name}`}
                                        style={{
                                            display: 'flex',
                                            flexWrap: 'wrap',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: 8,
                                            padding: '8px 10px',
                                            marginBottom: 10,
                                            background: groupTheme.quickBarBg,
                                            borderRadius: 8,
                                            border: `1px dashed ${groupTheme.border}`,
                                        }}
                                    >
                                        <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                                            Chọn mức cho các mục chưa chấm:
                                        </span>
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                            {RUBRIC_LEVELS.map((lvl) => (
                                                <Button
                                                    key={lvl.code}
                                                    size="small"
                                                    disabled={disabled}
                                                    onClick={() => handleGroupQuickFill(group, groupKey, lvl.code)}
                                                    aria-label={`Điền mục chưa chấm mức ${lvl.label} cho nhóm ${group.name}`}
                                                    className="min-h-[44px] min-w-[44px] md:min-h-[28px] md:min-w-0 px-3 md:px-2.5"
                                                    style={{
                                                        borderColor: lvl.borderColor,
                                                        background: disabled ? undefined : lvl.softBg,
                                                        color: disabled ? undefined : lvl.accentColor,
                                                        fontWeight: 700,
                                                        touchAction: 'manipulation',
                                                    }}
                                                >
                                                    {lvl.label}
                                                </Button>
                                            ))}
                                        </div>
                                    </div>

                                    {feedback && (
                                        <div
                                            role="status"
                                            aria-live="polite"
                                            style={{
                                                fontSize: 12,
                                                color: '#0F766E',
                                                background: '#F0FDFA',
                                                border: '1px solid #99F6E4',
                                                borderRadius: 8,
                                                padding: '6px 10px',
                                                marginBottom: 10,
                                            }}
                                        >
                                            {feedback.text}
                                        </div>
                                    )}

                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingBottom: 6 }}>
                                        {groupCriteria.map((c) => {
                                            const currentVal = scoresMap?.[c.code];
                                            const isScored = isScoredValue(currentVal);
                                            const max = Number(c.maxScore) || 1.0;
                                            const activeLevel = getLevelForScore(currentVal, max, resolvedPolicy);
                                            const activeLevelMeta = RUBRIC_LEVELS.find((l) => l.code === activeLevel) || null;
                                            const criterionLabel = c.name || c.label || c.code;
                                            const displayInputValue = c.code in draftInputs
                                                ? draftInputs[c.code]
                                                : (isScored ? String(currentVal) : '');
                                            const isInfoExpanded = Boolean(expandedInfoMap[c.code]);

                                            return (
                                                <div
                                                    key={c.code}
                                                    id={`criterion-anchor-${c.code}`}
                                                    data-testid={`criterion-row-${c.code}`}
                                                    style={{
                                                        padding: isCompact ? '10px' : '12px',
                                                        borderRadius: 10,
                                                        border: `1px solid ${activeLevelMeta ? activeLevelMeta.borderColor : '#E2E8F0'}`,
                                                        borderLeft: `3px solid ${activeLevelMeta ? activeLevelMeta.accentColor : '#CBD5E1'}`,
                                                        background: activeLevelMeta ? '#FCFFFE' : '#FFFFFF',
                                                        transition: 'border-color 150ms ease, background 150ms ease',
                                                        minWidth: 0,
                                                    }}
                                                >
                                                    {/* Criterion header + score input */}
                                                    <div
                                                        style={{
                                                            display: 'flex',
                                                            flexWrap: 'wrap',
                                                            justifyContent: 'space-between',
                                                            alignItems: 'flex-start',
                                                            gap: 8,
                                                        }}
                                                    >
                                                        <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                                                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                                                <div className="rubric-name" style={{ color: '#0F172A', fontWeight: 700 }}>{criterionLabel}</div>
                                                                {isCompact && (
                                                                    <Button
                                                                        type="text"
                                                                        size="small"
                                                                        icon={<InfoCircleOutlined />}
                                                                        aria-label={`Xem mô tả tiêu chí ${criterionLabel}`}
                                                                        aria-expanded={isInfoExpanded}
                                                                        onClick={() => toggleCriterionInfo(c.code)}
                                                                        className="text-slate-500 hover:text-teal-700 !px-1.5"
                                                                        style={{ touchAction: 'manipulation' }}
                                                                    />
                                                                )}
                                                            </div>
                                                            {!isCompact && (
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                                                                    {c.cloCode && (
                                                                        <Tag color="blue" className="font-mono text-[10px]" style={{ margin: 0 }}>
                                                                            {c.cloCode}
                                                                        </Tag>
                                                                    )}
                                                                    <span className="rubric-desc" style={{ marginTop: 0, color: '#475569' }}>
                                                                        {c.description || 'Tiêu chí đánh giá chất lượng khóa luận'}
                                                                    </span>
                                                                </div>
                                                            )}
                                                        </div>

                                                        <div
                                                            style={{
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                gap: 8,
                                                                flexShrink: 0,
                                                                flexWrap: 'wrap',
                                                            }}
                                                        >
                                                            <div
                                                                className="rubric-max-badge"
                                                                style={{
                                                                    background: groupTheme.badgeBg,
                                                                    color: groupTheme.badgeText,
                                                                    border: `1px solid ${groupTheme.border}`,
                                                                    borderRadius: 6,
                                                                    padding: '3px 8px',
                                                                    fontWeight: 600,
                                                                }}
                                                            >
                                                                Tối đa: <span className="mono">{max.toFixed(2)}</span>đ
                                                            </div>
                                                            <input
                                                                type="number"
                                                                inputMode="decimal"
                                                                className="rubric-input r-val mono min-h-[44px] md:min-h-0"
                                                                min="0"
                                                                max={max}
                                                                step="0.01"
                                                                value={displayInputValue}
                                                                placeholder="0.00"
                                                                disabled={disabled}
                                                                aria-label={`Điểm ${criterionLabel}`}
                                                                style={{
                                                                    borderColor: activeLevelMeta ? activeLevelMeta.accentColor : '#CBD5E1',
                                                                    background: activeLevelMeta ? activeLevelMeta.softBg : '#FFFFFF',
                                                                    color: activeLevelMeta ? activeLevelMeta.accentColor : '#0F172A',
                                                                    fontWeight: 800,
                                                                }}
                                                                onFocus={() => handleNumericFocus(c)}
                                                                onChange={(e) => handleNumericChange(c, e)}
                                                                onBlur={() => handleNumericBlur(c)}
                                                            />
                                                        </div>
                                                    </div>

                                                    {/* 4 clickable level radios */}
                                                    <div
                                                        role="radiogroup"
                                                        aria-label={`Mức đánh giá ${criterionLabel}`}
                                                        className={isCompact ? 'grid grid-cols-4 gap-1.5 sm:gap-2 mt-2.5' : undefined}
                                                        style={isCompact ? undefined : {
                                                            display: 'grid',
                                                            gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
                                                            gap: 8,
                                                            marginTop: 10,
                                                        }}
                                                    >
                                                        {RUBRIC_LEVELS.map((lvl) => {
                                                            const isSelected = activeLevel === lvl.code;
                                                            const band = resolvedPolicy[lvl.code];
                                                            const range = max > 0 ? getLevelScoreRange(max, lvl.code, resolvedPolicy) : { minScore: 0, maxScore: 0 };
                                                            const rangeText = `${range.minScore.toFixed(2)}–${range.maxScore.toFixed(2)}đ`;
                                                            const levelDesc = c[lvl.descKey] || c[lvl.legacyDescKey] || '';
                                                            const shortCompactLabel = lvl.code === 'average' ? 'TB' : lvl.label;

                                                            return (
                                                                <label
                                                                    key={lvl.code}
                                                                    className="min-h-[44px] min-w-[44px] transition-all"
                                                                    style={{
                                                                        display: 'flex',
                                                                        flexDirection: 'column',
                                                                        justifyContent: isCompact ? 'center' : undefined,
                                                                        alignItems: isCompact ? 'center' : undefined,
                                                                        gap: isCompact ? 2 : 4,
                                                                        padding: isCompact ? '6px 4px' : '8px 10px',
                                                                        borderRadius: 8,
                                                                        border: `${isSelected ? '2px' : '1.5px'} solid ${isSelected ? lvl.accentColor : lvl.borderColor}`,
                                                                        background: isSelected ? lvl.softBg : '#FFFFFF',
                                                                        boxShadow: isSelected ? `0 2px 8px -2px ${lvl.borderColor}` : 'none',
                                                                        cursor: disabled ? 'not-allowed' : 'pointer',
                                                                        opacity: disabled && !isSelected ? 0.65 : 1,
                                                                        minWidth: 0,
                                                                        boxSizing: 'border-box',
                                                                        touchAction: 'manipulation',
                                                                    }}
                                                                >
                                                                    {isCompact ? (
                                                                        <>
                                                                            <span
                                                                                style={{
                                                                                    display: 'inline-flex',
                                                                                    alignItems: 'center',
                                                                                    gap: 4,
                                                                                    fontWeight: 700,
                                                                                    fontSize: 12,
                                                                                    color: lvl.accentColor,
                                                                                }}
                                                                            >
                                                                                <input
                                                                                    type="radio"
                                                                                    name={`rubric-level-${c.code}`}
                                                                                    value={lvl.code}
                                                                                    checked={isSelected}
                                                                                    disabled={disabled}
                                                                                    aria-label={`${criterionLabel} - ${lvl.label}`}
                                                                                    onChange={() => handleSelectLevel(c, lvl.code)}
                                                                                    style={{ margin: 0, accentColor: lvl.accentColor }}
                                                                                />
                                                                                <span>{shortCompactLabel}</span>
                                                                            </span>
                                                                            <span className="mono" style={{ fontSize: 11, fontWeight: 700, color: lvl.accentColor }}>
                                                                                {rangeText}
                                                                            </span>
                                                                        </>
                                                                    ) : (
                                                                        <>
                                                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                                                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12.5, color: lvl.accentColor }}>
                                                                                    <input
                                                                                        type="radio"
                                                                                        name={`rubric-level-${c.code}`}
                                                                                        value={lvl.code}
                                                                                        checked={isSelected}
                                                                                        disabled={disabled}
                                                                                        aria-label={`${criterionLabel} - ${lvl.label}`}
                                                                                        onChange={() => handleSelectLevel(c, lvl.code)}
                                                                                        style={{ accentColor: lvl.accentColor }}
                                                                                    />
                                                                                    <span>{lvl.label}</span>
                                                                                </span>
                                                                                <span
                                                                                    className="mono"
                                                                                    style={{
                                                                                        fontSize: 11.5,
                                                                                        fontWeight: 800,
                                                                                        color: lvl.accentColor,
                                                                                        background: isSelected ? '#FFFFFF' : lvl.softBg,
                                                                                        padding: '1px 6px',
                                                                                        borderRadius: 5,
                                                                                    }}
                                                                                >
                                                                                    {rangeText}
                                                                                </span>
                                                                            </div>
                                                                            <div style={{ fontSize: 11, color: '#334155', lineHeight: 1.38, wordBreak: 'break-word' }}>
                                                                                {levelDesc || `${band.minPercent}%–${band.maxPercent}%`}
                                                                            </div>
                                                                        </>
                                                                    )}
                                                                </label>
                                                            );
                                                        })}
                                                    </div>

                                                    {/* Expandable level descriptions in compact mode */}
                                                    {isCompact && isInfoExpanded && (
                                                        <div
                                                            data-testid={`criterion-info-${c.code}`}
                                                            style={{
                                                                marginTop: 8,
                                                                padding: '8px 10px',
                                                                borderRadius: 8,
                                                                background: '#F8FAFC',
                                                                border: `1px solid ${groupTheme.border}`,
                                                                fontSize: 11.5,
                                                                color: '#334155',
                                                                lineHeight: 1.45,
                                                            }}
                                                        >
                                                            {c.cloCode && (
                                                                <Tag color="blue" className="font-mono text-[10px] mb-1">
                                                                    {c.cloCode}
                                                                </Tag>
                                                            )}
                                                            {c.description && (
                                                                <div style={{ fontWeight: 600, color: '#0F172A', marginBottom: 4 }}>
                                                                    {c.description}
                                                                </div>
                                                            )}
                                                            <div style={{ display: 'grid', gap: 3 }}>
                                                                {RUBRIC_LEVELS.map((lvl) => {
                                                                    const band = resolvedPolicy[lvl.code];
                                                                    const range = max > 0 ? getLevelScoreRange(max, lvl.code, resolvedPolicy) : { minScore: 0, maxScore: 0 };
                                                                    const levelDesc = c[lvl.descKey] || c[lvl.legacyDescKey] || `${band.minPercent}%–${band.maxPercent}%`;
                                                                    return (
                                                                        <div key={lvl.code}>
                                                                            <strong style={{ color: lvl.accentColor }}>
                                                                                {lvl.label} ({range.minScore.toFixed(2)}–{range.maxScore.toFixed(2)}đ):
                                                                            </strong>{' '}
                                                                            <span>{levelDesc}</span>
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>
                                                    )}

                                                    {showCriterionComments && typeof onCommentChange === 'function' && (
                                                        <div style={{ marginTop: 8 }}>
                                                            <input
                                                                type="text"
                                                                className="input-field"
                                                                style={{ width: '100%', fontSize: 12, padding: '5px 8px' }}
                                                                placeholder="Nhận xét riêng cho tiêu chí (tùy chọn)..."
                                                                value={commentsMap?.[c.code] || ''}
                                                                disabled={disabled}
                                                                aria-label={`Nhận xét ${criterionLabel}`}
                                                                onChange={(e) => onCommentChange(c.code, e.target.value)}
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
