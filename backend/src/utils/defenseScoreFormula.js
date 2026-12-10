const { roundDefenseScoreOneDecimal } = require('./defenseTimeWindowUtils');

const ADVISOR_SCORE_WEIGHT = 0.2;
const COUNCIL_SCORE_WEIGHT = 0.8;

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
 * Compute weighted final defense score:
 *   councilAverageScore = sum(memberScores) / memberScores.length
 *   rawAverageScore = 0.2 * advisorScore + 0.8 * councilAverageScore
 *   roundedFinalScore = roundDefenseScoreOneDecimal(rawAverageScore)
 *
 * @param {{ advisorScore: number, memberScores: number[], advisorWeight?: number, councilWeight?: number }} params
 */
function computeWeightedDefenseScore({
    advisorScore,
    memberScores,
    advisorWeight = ADVISOR_SCORE_WEIGHT,
    councilWeight = COUNCIL_SCORE_WEIGHT,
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
    const rawAverageScore = (advisorWeight * advisorNum) + (councilWeight * councilAverageScore);
    const roundedFinalScore = roundDefenseScoreOneDecimal(rawAverageScore);

    return {
        councilAverageScore,
        advisorScoreSnapshot: Math.round(advisorNum * 100) / 100,
        advisorWeight,
        councilWeight,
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
