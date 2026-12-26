const EXCLUDE_SECRETARY_WHERE = Object.freeze({
    NOT: {
        permissionGroups: {
            some: {
                permissionGroup: { code: 'THU_KY' },
            },
        },
    },
});

const buildAcademicLecturerWhere = (extraWhere = {}) => {
    const { AND: extraAnd, ...rest } = extraWhere || {};
    const andClauses = [EXCLUDE_SECRETARY_WHERE];
    if (Array.isArray(extraAnd)) {
        andClauses.push(...extraAnd);
    } else if (extraAnd) {
        andClauses.push(extraAnd);
    }

    return {
        role: 'LECTURER',
        isActive: true,
        ...rest,
        AND: andClauses,
    };
};

module.exports = {
    EXCLUDE_SECRETARY_WHERE,
    buildAcademicLecturerWhere,
};

