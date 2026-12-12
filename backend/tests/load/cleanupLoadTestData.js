const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const prisma = require('../../src/config/database');

const MANIFEST_PATH = path.resolve(__dirname, '.generated/manifest.json');
const LOADTEST_EMAIL_PREFIX = 'loadtest.';
const LOADTEST_CODE_PREFIX = 'LT_';
const LOADTEST_SEMESTER_CODES = ['LOADTEST_REG_2026', 'LOADTEST_DEF_2026'];
const LOADTEST_CATALOG_CODE = 'LOADTEST_CATALOG';
const LOADTEST_RUBRIC_VERSION = 'LOADTEST_RUBRIC_V1';

async function cleanupLoadTestData({ silent = false, disconnect = true } = {}) {
  const log = (...args) => {
    if (!silent) console.log('[load:cleanup]', ...args);
  };

  try {
    const [ltUsers, ltSemesters, ltCatalogs, ltRubrics] = await Promise.all([
      prisma.user.findMany({
        where: {
          OR: [
            { email: { startsWith: LOADTEST_EMAIL_PREFIX } },
            { code: { startsWith: LOADTEST_CODE_PREFIX } },
          ],
        },
        select: { id: true },
      }),
      prisma.semester.findMany({
        where: { code: { in: LOADTEST_SEMESTER_CODES } },
        select: { id: true },
      }),
      prisma.projectCatalog.findMany({
        where: { code: LOADTEST_CATALOG_CODE },
        select: { id: true },
      }),
      prisma.rubricVersion.findMany({
        where: { version: LOADTEST_RUBRIC_VERSION },
        select: { id: true },
      }),
    ]);

    const ltUserIds = ltUsers.map((u) => u.id);
    const ltSemIds = ltSemesters.map((s) => s.id);
    const ltCatalogIds = ltCatalogs.map((c) => c.id);
    const ltRubricIds = ltRubrics.map((r) => r.id);

    const [ltTopics, ltCouncils, ltRegs] = await Promise.all([
      ltSemIds.length || ltUserIds.length
        ? prisma.topic.findMany({
            where: {
              OR: [
                ...(ltSemIds.length ? [{ semesterId: { in: ltSemIds } }] : []),
                ...(ltUserIds.length ? [{ mentorId: { in: ltUserIds } }] : []),
                ...(ltUserIds.length ? [{ proposedById: { in: ltUserIds } }] : []),
              ],
            },
            select: { id: true },
          })
        : [],
      ltSemIds.length
        ? prisma.council.findMany({
            where: { semesterId: { in: ltSemIds } },
            select: { id: true },
          })
        : [],
      ltSemIds.length || ltUserIds.length
        ? prisma.topicRegistration.findMany({
            where: {
              OR: [
                ...(ltSemIds.length ? [{ semesterId: { in: ltSemIds } }] : []),
                ...(ltUserIds.length ? [{ studentId: { in: ltUserIds } }] : []),
              ],
            },
            select: { id: true },
          })
        : [],
    ]);

    const ltTopicIds = ltTopics.map((t) => t.id);
    const ltCouncilIds = ltCouncils.map((c) => c.id);
    const ltRegIds = ltRegs.map((r) => r.id);

    if (
      ltUserIds.length === 0 &&
      ltSemIds.length === 0 &&
      ltCatalogIds.length === 0 &&
      ltRubricIds.length === 0 &&
      ltRegIds.length === 0
    ) {
      log('Không tìm thấy dữ liệu LOADTEST_* cần dọn.');
    } else {
      log(
        `Cleaning up: users=${ltUserIds.length}, semesters=${ltSemIds.length}, councils=${ltCouncilIds.length}, topics=${ltTopicIds.length}, registrations=${ltRegIds.length}`
      );

      // 1. Logs, notifications, idempotency records
      if (ltUserIds.length) {
        await prisma.notification.deleteMany({ where: { userId: { in: ltUserIds } } });
        await prisma.auditLog.deleteMany({ where: { userId: { in: ltUserIds } } });
      }
      if (ltRegIds.length) {
        const regNotifOr = ltRegIds.flatMap((id) => [
          { dedupeKey: { startsWith: `defense-scorebook-locked-${id}-` } },
          { dedupeKey: { startsWith: `defense-all-members-locked-${id}-` } },
        ]);
        // Delete in chunks if needed
        for (let i = 0; i < regNotifOr.length; i += 50) {
          await prisma.notification.deleteMany({
            where: { OR: regNotifOr.slice(i, i + 50) },
          });
        }
      }

      if (ltRegIds.length) {
        await prisma.idempotencyRecord.deleteMany({
          where: {
            OR: [
              { registrationId: { in: ltRegIds } },
              { key: { startsWith: 'loadtest-' } },
            ],
          },
        });
        await prisma.registrationStateHistory.deleteMany({
          where: { registrationId: { in: ltRegIds } },
        });
      } else {
        await prisma.idempotencyRecord.deleteMany({
          where: { key: { startsWith: 'loadtest-' } },
        });
      }

      if (ltUserIds.length) {
        await prisma.registrationStateHistory.deleteMany({
          where: { actorId: { in: ltUserIds } },
        });
      }

      // 2. Scoring & BM04 records
      if (ltRegIds.length) {
        const memberScores = await prisma.defenseMemberScore.findMany({
          where: { registrationId: { in: ltRegIds } },
          select: { id: true },
        });
        const memberScoreIds = memberScores.map((m) => m.id);
        if (memberScoreIds.length) {
          await prisma.defenseMemberCriterionScore.deleteMany({
            where: { defenseMemberScoreId: { in: memberScoreIds } },
          });
          await prisma.defenseMemberScore.deleteMany({
            where: { id: { in: memberScoreIds } },
          });
        }

        const defenseResults = await prisma.defenseResult.findMany({
          where: { registrationId: { in: ltRegIds } },
          select: { id: true },
        });
        const defenseResultIds = defenseResults.map((d) => d.id);
        if (defenseResultIds.length) {
          await prisma.defenseResultApproval.deleteMany({
            where: { defenseResultId: { in: defenseResultIds } },
          });
          await prisma.defenseCriterionScore.deleteMany({
            where: { defenseResultId: { in: defenseResultIds } },
          });
          await prisma.defenseResult.deleteMany({
            where: { id: { in: defenseResultIds } },
          });
        }

        await prisma.bM04Evaluation.deleteMany({
          where: { registrationId: { in: ltRegIds } },
        });
        await prisma.topicRegistration.deleteMany({
          where: { id: { in: ltRegIds } },
        });
      }

      // 3. Stored assets generated during PDF export load tests
      if (ltUserIds.length || ltRegIds.length || ltSemIds.length) {
        const assets = await prisma.storedAsset.findMany({
          where: {
            OR: [
              ...(ltRegIds.length ? [{ registrationId: { in: ltRegIds } }] : []),
              ...(ltSemIds.length ? [{ semesterId: { in: ltSemIds } }] : []),
              ...(ltUserIds.length ? [{ ownerUserId: { in: ltUserIds } }] : []),
              ...(ltUserIds.length ? [{ uploadedById: { in: ltUserIds } }] : []),
            ],
          },
          select: { id: true },
        });
        const assetIds = assets.map((a) => a.id);
        if (assetIds.length) {
          await prisma.storedAssetCleanupJob.deleteMany({ where: { assetId: { in: assetIds } } });
          await prisma.storedAssetUploadSession.deleteMany({ where: { finalizedAssetId: { in: assetIds } } });
          await prisma.storedAsset.deleteMany({ where: { id: { in: assetIds } } });
        }
      }

      // 4. Councils & topics
      if (ltCouncilIds.length) {
        await prisma.councilMember.deleteMany({
          where: { councilId: { in: ltCouncilIds } },
        });
        await prisma.council.deleteMany({
          where: { id: { in: ltCouncilIds } },
        });
      }

      if (ltTopicIds.length) {
        await prisma.topic.deleteMany({
          where: { id: { in: ltTopicIds } },
        });
      }

      // 5. Enrollments, assignments, student profiles
      if (ltSemIds.length || ltUserIds.length) {
        await prisma.studentProjectEnrollment.deleteMany({
          where: {
            OR: [
              ...(ltSemIds.length ? [{ semesterId: { in: ltSemIds } }] : []),
              ...(ltUserIds.length ? [{ studentId: { in: ltUserIds } }] : []),
            ],
          },
        });
        await prisma.lecturerProjectAssignment.deleteMany({
          where: {
            OR: [
              ...(ltSemIds.length ? [{ semesterId: { in: ltSemIds } }] : []),
              ...(ltUserIds.length ? [{ lecturerId: { in: ltUserIds } }] : []),
            ],
          },
        });
      }

      if (ltUserIds.length) {
        await prisma.studentProfile.deleteMany({
          where: { studentId: { in: ltUserIds } },
        });
      }

      // 6. Detach locked policy / rubric refs on semesters before deleting policy/rubric/semester
      if (ltSemIds.length) {
        await prisma.semester.updateMany({
          where: { id: { in: ltSemIds } },
          data: {
            lockedPolicyVersionId: null,
            lockedDefenseRubricVersionId: null,
          },
        });
        await prisma.periodWorkflowPolicyVersion.deleteMany({
          where: { semesterId: { in: ltSemIds } },
        });
      }

      if (ltRubricIds.length) {
        const categories = await prisma.rubricCategory.findMany({
          where: { rubricVersionId: { in: ltRubricIds } },
          select: { id: true },
        });
        const catIds = categories.map((c) => c.id);
        if (catIds.length) {
          await prisma.rubricCriterion.deleteMany({
            where: { categoryId: { in: catIds } },
          });
          await prisma.rubricCategory.deleteMany({
            where: { id: { in: catIds } },
          });
        }
        await prisma.rubricVersion.deleteMany({
          where: { id: { in: ltRubricIds } },
        });
      }

      if (ltSemIds.length) {
        await prisma.semester.deleteMany({
          where: { id: { in: ltSemIds } },
        });
      }

      if (ltCatalogIds.length) {
        await prisma.projectCatalog.deleteMany({
          where: { id: { in: ltCatalogIds } },
        });
      }

      // 7. User permission groups & users
      if (ltUserIds.length) {
        await prisma.userPermissionGroup.deleteMany({
          where: { userId: { in: ltUserIds } },
        });
        await prisma.user.deleteMany({
          where: { id: { in: ltUserIds } },
        });
      }

      log('Đã dọn sạch toàn bộ dữ liệu LOADTEST_*.');
    }

    if (fs.existsSync(MANIFEST_PATH)) {
      fs.unlinkSync(MANIFEST_PATH);
      log(`Đã xóa manifest: ${MANIFEST_PATH}`);
    }
  } finally {
    if (disconnect) {
      await prisma.$disconnect();
    }
  }
}

if (require.main === module) {
  cleanupLoadTestData()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[load:cleanup] Failed:', err);
      process.exit(1);
    });
}

module.exports = { cleanupLoadTestData, MANIFEST_PATH };
