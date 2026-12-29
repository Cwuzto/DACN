const path = require('path');
const prisma = require(path.resolve(__dirname, '../backend/src/config/database'));

function parseArgs() {
    const phaseArg = process.argv.find((a) => a.startsWith('--phase='));
    return phaseArg ? phaseArg.split('=')[1].trim() : '';
}

async function updatePolicies(semesterId, patchFn) {
    const versions = await prisma.periodWorkflowPolicyVersion.findMany({
        where: { semesterId },
    });
    for (const v of versions) {
        const currentPolicy = typeof v.policy === 'object' && v.policy !== null ? v.policy : {};
        const nextPolicy = patchFn({ ...currentPolicy });
        await prisma.periodWorkflowPolicyVersion.update({
            where: { id: v.id },
            data: { policy: nextPolicy },
        });
    }
    console.log(`Updated ${versions.length} PeriodWorkflowPolicyVersion row(s) for semester ${semesterId}.`);
}

async function main() {
    const phase = parseArgs();
    if (!['bm01', 'bm03-midterm', 'bm03-final', 'defense', 'archive'].includes(phase)) {
        throw new Error('Usage: node scripts/e2e-db-transition.js --phase=<bm01|bm03-midterm|bm03-final|defense|archive>');
    }

    const semester = await prisma.semester.findFirst({
        orderBy: { id: 'desc' },
    });
    if (!semester) {
        throw new Error('No semester found in DB');
    }

    const now = new Date();
    const minus1Day = new Date(now.getTime() - 24 * 3600 * 1000);
    const plus7Days = new Date(now.getTime() + 7 * 24 * 3600 * 1000);
    const minus1Hour = new Date(now.getTime() - 3600 * 1000);
    const plus14Days = new Date(now.getTime() + 14 * 24 * 3600 * 1000);

    console.log(`Transitioning Semester #${semester.id} (${semester.code}) -> phase=${phase}`);

    if (phase === 'bm01') {
        await prisma.semester.update({
            where: { id: semester.id },
            data: {
                status: 'ONGOING',
                outlineSubmissionOpenAt: minus1Day,
                outlineSubmissionDeadline: plus7Days,
            },
        });
        await updatePolicies(semester.id, (p) => ({
            ...p,
            outlineSubmissionOpenAt: minus1Day.toISOString(),
            outlineSubmissionDeadline: plus7Days.toISOString(),
        }));
    } else if (phase === 'bm03-midterm') {
        await prisma.semester.update({
            where: { id: semester.id },
            data: {
                bm03MidtermEvaluationOpenAt: minus1Day,
            },
        });
        await updatePolicies(semester.id, (p) => ({
            ...p,
            bm03MidtermEvaluationOpenAt: minus1Day.toISOString(),
        }));
    } else if (phase === 'bm03-final') {
        await prisma.semester.update({
            where: { id: semester.id },
            data: {
                bm03FinalizationOpenAt: minus1Day,
            },
        });
        await updatePolicies(semester.id, (p) => ({
            ...p,
            bm03FinalizationOpenAt: minus1Day.toISOString(),
        }));
    } else if (phase === 'defense') {
        await prisma.semester.update({
            where: { id: semester.id },
            data: {
                status: 'DEFENSE',
                defenseDate: now,
            },
        });
        await updatePolicies(semester.id, (p) => ({
            ...p,
            defenseDate: now.toISOString(),
        }));
    } else if (phase === 'archive') {
        const updatedCouncils = await prisma.council.updateMany({
            where: { semesterId: semester.id, councilType: 'DEFENSE_COUNCIL' },
            data: { defenseDate: minus1Hour },
        });
        console.log(`Updated ${updatedCouncils.count} DEFENSE_COUNCIL defenseDate to ${minus1Hour.toISOString()}`);

        const regs = await prisma.topicRegistration.findMany({
            where: { semesterId: semester.id },
            select: { id: true },
        });
        const regIds = regs.map((r) => r.id);
        if (regIds.length > 0) {
            await prisma.projectArchive.updateMany({
                where: { topicRegistrationId: { in: regIds } },
                data: {
                    windowClosedAt: null,
                    windowClosesAt: plus14Days,
                },
            }).catch(() => {});
        }
    }

    console.log(`--- DB Transition (${phase}) Complete ---`);
}

main()
    .catch((err) => {
        console.error('DB transition failed:', err);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });

