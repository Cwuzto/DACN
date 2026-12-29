const {
    ADVISOR_SCORE_WEIGHT,
    COUNCIL_SCORE_WEIGHT,
    parseAndValidateAdvisorScore,
    computeWeightedDefenseScore,
} = require('../../src/utils/defenseScoreFormula');

describe('defenseScoreFormula (Trung bình cộng đều Hội đồng + GVHD)', () => {
    test('uses default 1/4 advisor and 3/4 council weights for 3-member council', () => {
        expect(ADVISOR_SCORE_WEIGHT).toBe(0.25);
        expect(COUNCIL_SCORE_WEIGHT).toBe(0.75);
    });

    test('parseAndValidateAdvisorScore enforces required when APPROVE_FOR_DEFENSE', () => {
        expect(parseAndValidateAdvisorScore(null, { required: true })).toMatchObject({
            valid: false,
            code: 'ADVISOR_SCORE_REQUIRED',
        });
        expect(parseAndValidateAdvisorScore('', { required: true })).toMatchObject({
            valid: false,
            code: 'ADVISOR_SCORE_REQUIRED',
        });
        expect(parseAndValidateAdvisorScore(undefined, { required: false })).toEqual({
            valid: true,
            value: null,
        });
    });

    test('parseAndValidateAdvisorScore validates 0.0 - 10.0 bounds and normalizes to 2 decimals', () => {
        expect(parseAndValidateAdvisorScore(-0.1, { required: false })).toMatchObject({
            valid: false,
            code: 'INVALID_ADVISOR_SCORE',
        });
        expect(parseAndValidateAdvisorScore(10.05, { required: true })).toMatchObject({
            valid: false,
            code: 'INVALID_ADVISOR_SCORE',
        });
        expect(parseAndValidateAdvisorScore('abc', { required: true })).toMatchObject({
            valid: false,
            code: 'INVALID_ADVISOR_SCORE',
        });
        expect(parseAndValidateAdvisorScore(0, { required: true })).toEqual({ valid: true, value: 0 });
        expect(parseAndValidateAdvisorScore(10, { required: true })).toEqual({ valid: true, value: 10 });
        expect(parseAndValidateAdvisorScore('8.567', { required: true })).toEqual({ valid: true, value: 8.57 });
    });

    test('computeWeightedDefenseScore computes equal average (sum(members) + advisor) / (N + 1) and rounds 1 decimal', () => {
        // 3-member council + 1 advisor: (9.0 + 7.5 + 7.5 + 7.5) / 4 = 7.875 -> 7.9
        const res1 = computeWeightedDefenseScore({
            advisorScore: 9.0,
            memberScores: [7.5, 7.5, 7.5],
        });
        expect(res1.councilAverageScore).toBeCloseTo(7.5, 5);
        expect(res1.advisorScoreSnapshot).toBe(9.0);
        expect(res1.advisorWeight).toBeCloseTo(0.25, 5);
        expect(res1.councilWeight).toBeCloseTo(0.75, 5);
        expect(res1.rawAverageScore).toBeCloseTo(7.875, 5);
        expect(res1.roundedFinalScore).toBe(7.9);

        // 4-member council + 1 advisor: (8.0 + 8.5 + 9.0 + 8.5 + 8.5) / 5 = 42.5 / 5 = 8.5
        const res2 = computeWeightedDefenseScore({
            advisorScore: 8.0,
            memberScores: [8.5, 9.0, 8.5, 8.5],
        });
        expect(res2.councilAverageScore).toBeCloseTo(8.625, 5);
        expect(res2.advisorWeight).toBeCloseTo(0.2, 5);
        expect(res2.councilWeight).toBeCloseTo(0.8, 5);
        expect(res2.rawAverageScore).toBeCloseTo(8.5, 5);
        expect(res2.roundedFinalScore).toBe(8.5);

        // Half-up rounding check: (8.0 + 8.0 + 8.5 + 8.5) / 4 = 33.0 / 4 = 8.25 -> 8.3
        const res3 = computeWeightedDefenseScore({
            advisorScore: 8.0,
            memberScores: [8.0, 8.5, 8.5],
        });
        expect(res3.rawAverageScore).toBeCloseTo(8.25, 5);
        expect(res3.roundedFinalScore).toBe(8.3);
    });
});

