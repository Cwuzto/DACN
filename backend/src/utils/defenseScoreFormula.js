const { roundDefenseScoreOneDecimal } = require('./defenseTimeWindowUtils');

const ADVISOR_SCORE_WEIGHT = 0.25;
const COUNCIL_SCORE_WEIGHT = 0.75;

/**
 * Parse and validate an advisor BM04 score (0.0 - 10.0).
 * @param {number|string|null|undefined} rawValue
 * @param {{ required?: boolean }} [options]
 * @returns {{ valid: boolean, value: number|null, code?: string, message?: string }}
 */
function parseAndValidateAdvisorScore(rawValue, options = {}) {
    const { required = false } = options;
    const isEmpty = rawValue === undefined || rawValue === null || String(rawValue).trim() === '';

    if (isEmpty) {
        if (required) {
            return {
                valid: false,
                value: null,
                code: 'ADVISOR_SCORE_REQUIRED',
                message: 'Vui lòng nhập điểm đánh giá của Giảng viên hướng dẫn (thang 0.0 – 10.0) khi đồng ý cho bảo vệ.',
            };
        }
        return { valid: true, value: null };
    }

    const numeric = Number(rawValue);
    if (!Number.isFinite(numeric) || numeric < 0 || numeric > 10) {
        return {
            valid: false,
            value: null,
            code: 'INVALID_ADVISOR_SCORE',
            message: 'Điểm đánh giá của Giảng viên hướng dẫn không hợp lệ (phải là số thực từ 0.0 đến 10.0).',
        };
    }

    const normalized = Math.round(numeric * 100) / 100;
    return { valid: true, value: normalized };
}

/**
 * Compute equal-average final defense score (council members + advisor):
 *   councilAverageScore = sum(memberScores) / memberScores.length
 *   rawAverageScore = (sum(memberScores) + advisorScore) / (memberScores.length + 1)
 *   (or weighted by explicit advisorWeight / councilWeight if provided)
 *   roundedFinalScore = roundDefenseScoreOneDecimal(rawAverageScore)
 *
 * @param {{ advisorScore: number, memberScores: number[], advisorWeight?: number, councilWeight?: number }} params
 */
function computeWeightedDefenseScore({
    advisorScore,
    memberScores,
    advisorWeight,
    councilWeight,
}) {
    if (!Array.isArray(memberScores) || memberScores.length === 0) {
        throw new Error('memberScores must be a non-empty array');
    }
    const advisorNum = Number(advisorScore);
    if (!Number.isFinite(advisorNum) || advisorNum < 0 || advisorNum > 10) {
        throw new Error('advisorScore must be a valid number between 0 and 10');
    }

    const sum = memberScores.reduce((acc, s) => acc + Number(s), 0);
    const councilAverageScore = sum / memberScores.length;
    const totalScorers = memberScores.length + 1;
    const hasCustomWeights = advisorWeight !== undefined || councilWeight !== undefined;
    const effectiveAdvisorWeight = hasCustomWeights
        ? (advisorWeight ?? ADVISOR_SCORE_WEIGHT)
        : (1 / totalScorers);
    const effectiveCouncilWeight = hasCustomWeights
        ? (councilWeight ?? COUNCIL_SCORE_WEIGHT)
        : (memberScores.length / totalScorers);
    const rawAverageScore = hasCustomWeights
        ? ((effectiveAdvisorWeight * advisorNum) + (effectiveCouncilWeight * councilAverageScore))
        : ((sum + advisorNum) / totalScorers);
    const roundedFinalScore = roundDefenseScoreOneDecimal(rawAverageScore);

    return {
        councilAverageScore,
        advisorScoreSnapshot: Math.round(advisorNum * 100) / 100,
        advisorWeight: effectiveAdvisorWeight,
        councilWeight: effectiveCouncilWeight,
        rawAverageScore,
        roundedFinalScore,
    };
}

module.exports = {
    ADVISOR_SCORE_WEIGHT,
    COUNCIL_SCORE_WEIGHT,
    parseAndValidateAdvisorScore,
    computeWeightedDefenseScore,
};
