/**
 * Supplement seed script for Demo Readiness (Đợt DATN-HK1-2026-27 — Bảo vệ 30/12/2026).
 *
 * Idempotent & non-destructive supplement on top of `seedDefenseCouncils12.js`:
 * 1. BM01 (Outline Review): 2 Outline Councils (0 INV-11 conflicts), 2 PUBLISHED CouncilResultBatches,
 *    45 BM01 Submissions, 45 PASSED BM01Evaluations.
 * 2. Defense Scoring Demo State:
 *    - Pre-scores & locks 3/3 DefenseMemberScore + DefenseResult (TBC 3 thành viên Hội đồng + 1 GVHD)
 *      for ALL 44 students BEFORE `Tạ Gia Bảo` (2224802010927):
 *        * Hội đồng bảo vệ 01: 24/24 SV locked + Council scoreBookLocked = true (ready for Director approval).
 *        * Hội đồng bảo vệ 02: 20/21 SV locked, ONLY `Tạ Gia Bảo` (STT 21, AFTERNOON) remains at
 *          `AWAITING_SCORES` with 0/3 member scores for live council grading demo.
 * 3. Public Portal Content: PortalConfiguration, 4 PublicAnnouncements, 4 PortalTemplates, 3 PortalLinks.
 * 4. Notifications: Key milestone notifications for students, council members, and Director.
 *
 * Intentionally skipped per user decision:
 * - Real PDF uploads / archival files (user will provide files later).
 * - BM02-A title adjustments.
 * - THU_KY account.
 */

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const prisma = require('../src/config/database');
const { getSupabaseClient } = require('../src/config/supabase');
const { storageAdapter } = require('../src/storage/supabaseStorageAdapter');
const { STORAGE_BUCKETS } = require('../src/config/storageConfig');
const { computeWeightedDefenseScore } = require('../src/utils/defenseScoreFormula');
const portalContentService = require('../src/services/portalContentService');

const LIVE_DEMO_STUDENT_MSSV = '2224802010927'; // Tạ Gia Bảo — SV cuối HĐ 02 (STT 21, ca chiều)

function vnDate(isoWithoutTz) {
  return new Date(`${isoWithoutTz}+07:00`);
}

function round2(v) {
  return Math.round(Number(v) * 100) / 100;
}

/**
 * Deterministic criterion score generator for a scoring member.
 * Produces clean quarter/half-step scores summing to ~7.50 - 9.50 with natural small deltas
 * between CHAIRMAN, SECRETARY, and REVIEWER (< 1.0 discrepancy).
 */
function buildMemberCriterionScores(flatCriteria, seedIdx, memberRoleIndex) {
  // Base quality factor between 0.78 and 0.94
  const baseRatios = [0.84, 0.88, 0.80, 0.90, 0.86, 0.82, 0.92, 0.85];
  const roleOffsets = [0.02, 0.0, -0.02]; // small realistic spread across 3 examiners
  const ratio = Math.min(0.96, Math.max(0.74, baseRatios[seedIdx % baseRatios.length] + roleOffsets[memberRoleIndex % 3]));

  const items = [];
  let total = 0;

  for (let i = 0; i < flatCriteria.length; i += 1) {
    const c = flatCriteria[i];
    const maxScore = Number(c.maxScore);
    // Publication criterion (0.25) is 0 for most students, 0.25 for top ones
    let raw;
    if (c.code === 'PUBLICATION') {
      raw = (seedIdx % 4 === 0) ? maxScore : 0;
    } else {
      // Vary slightly per criterion and round to nearest 0.25 (or 0.05 if maxScore <= 0.25)
      const jitter = ((seedIdx + i + memberRoleIndex) % 3 - 1) * 0.04;
      const target = maxScore * Math.min(1.0, Math.max(0.65, ratio + jitter));
      const step = maxScore <= 0.25 ? 0.05 : 0.25;
      raw = Math.min(maxScore, Math.max(0, Math.round(target / step) * step));
    }
    const score = round2(raw);
    total += score;
    items.push({
      criterionCode: c.code,
      criterionLabel: c.label,
      maxScore,
      score,
      comment: null,
    });
  }

  return {
    items,
    finalScore: round2(total),
  };
}

function buildMemberComment(role, topicTitle) {
  const shortTitle = topicTitle.length > 90 ? `${topicTitle.slice(0, 87)}...` : topicTitle;
  if (role === 'CHAIRMAN') {
    return `Sinh viên trình bày rõ ràng, nắm vững kiến trúc và trả lời đúng trọng tâm các câu hỏi phản biện về đề tài "${shortTitle}".`;
  }
  if (role === 'SECRETARY') {
    return `Báo cáo hoàn chỉnh đúng quy chuẩn, sản phẩm demo ổn định, đáp ứng tốt mục tiêu đặt ra của đề tài.`;
  }
  return `Sản phẩm có tính ứng dụng thực tiễn, sinh viên xử lý tốt các tình huống kỹ thuật được đặt ra tại hội đồng.`;
}

async function seedBM01Phase(semester, policy, defenseCouncils, registrations) {
  const existingOutlineCouncils = await prisma.council.count({
    where: { semesterId: semester.id, councilType: 'OUTLINE_REVIEW' },
  });
  const existingBM01 = await prisma.bM01Evaluation.count({
    where: { registration: { semesterId: semester.id } },
  });

  if (existingOutlineCouncils > 0 && existingBM01 >= registrations.length) {
    console.log(`[supplement] BM01 already populated (${existingOutlineCouncils} outline councils, ${existingBM01} evaluations) — skipping.`);
    return;
  }

  console.log('[supplement] Seeding BM01 Outline Councils, Result Batches, Submissions & Evaluations...');
  const outlineDate = vnDate('2026-08-18T08:00:00');
  const submittedDate = vnDate('2026-08-05T10:00:00');
  const reviewedDate = vnDate('2026-08-18T16:30:00');
  const publishedDate = vnDate('2026-08-19T09:00:00');

  const outlineCouncilByDefenseId = new Map();

  for (let idx = 0; idx < defenseCouncils.length; idx += 1) {
    const dc = defenseCouncils[idx];
    const outlineName = `Hội đồng duyệt đề cương 0${idx + 1}`;

    let oc = await prisma.council.findFirst({
      where: { semesterId: semester.id, councilType: 'OUTLINE_REVIEW', name: outlineName },
      include: { members: true },
    });

    const chairman = dc.members.find((m) => m.roleInCouncil === 'CHAIRMAN');
    const secretary = dc.members.find((m) => m.roleInCouncil === 'SECRETARY');

    if (!oc) {
      oc = await prisma.council.create({
        data: {
          semesterId: semester.id,
          name: outlineName,
          councilType: 'OUTLINE_REVIEW',
          location: dc.location,
          defenseDate: outlineDate,
          meetingMode: 'IN_PERSON',
          assignmentConfirmedAt: vnDate('2026-08-12T10:00:00'),
          assignmentConfirmedById: chairman?.lecturerId || null,
          schedulePublishedAt: vnDate('2026-08-13T10:00:00'),
          schedulePublishedById: chairman?.lecturerId || null,
          scheduleConfirmedAt: vnDate('2026-08-14T10:00:00'),
          scheduleConfirmedById: chairman?.lecturerId || null,
          isActive: true,
        },
        include: { members: true },
      });

      await prisma.councilMember.createMany({
        data: dc.members.map((m) => ({
          councilId: oc.id,
          lecturerId: m.lecturerId,
          roleInCouncil: m.roleInCouncil,
          isScoringMember: true,
          isActive: true,
          assignedById: m.assignedById,
        })),
      });
    }

    let batch = await prisma.councilResultBatch.findUnique({
      where: { councilId_versionNumber: { councilId: oc.id, versionNumber: 1 } },
    });
    if (!batch) {
      batch = await prisma.councilResultBatch.create({
        data: {
          councilId: oc.id,
          versionNumber: 1,
          status: 'PUBLISHED',
          secretaryCompletedAt: reviewedDate,
          secretaryCompletedById: secretary?.lecturerId || null,
          chairPublishedAt: publishedDate,
          chairPublishedById: chairman?.lecturerId || null,
        },
      });
    }

    outlineCouncilByDefenseId.set(dc.id, {
      council: oc,
      batch,
      chairmanId: chairman?.lecturerId || null,
    });
  }

  let createdCount = 0;
  for (const reg of registrations) {
    const ocInfo = outlineCouncilByDefenseId.get(reg.defenseCouncilId);
    if (!ocInfo) continue;

    const existingEval = await prisma.bM01Evaluation.findUnique({
      where: { registrationId_attemptNo: { registrationId: reg.id, attemptNo: 1 } },
    });
    if (existingEval) continue;

    let bm01Task = await prisma.task.findFirst({
      where: { registrationId: reg.id, taskType: 'BM01' },
    });
    if (!bm01Task) {
      bm01Task = await prisma.task.create({
        data: {
          registrationId: reg.id,
          title: 'BM01 - Đề cương chi tiết đồ án',
          taskType: 'BM01',
          status: 'COMPLETED',
        },
      });
    }

    let submission = await prisma.submission.findFirst({
      where: { registrationId: reg.id, taskId: bm01Task.id },
    });
    if (!submission) {
      submission = await prisma.submission.create({
        data: {
          taskId: bm01Task.id,
          registrationId: reg.id,
          submittedBy: reg.studentId,
          content: `Đề cương chi tiết BM01 của sinh viên ${reg.student.fullName} (${reg.student.code}) cho đề tài: ${reg.topic.title}`,
          fileName: `BM01_${reg.student.code}.pdf`,
          fileUrl: null,
          submittedAt: submittedDate,
          feedback: 'Đề cương đạt yêu cầu chuyên môn, thống nhất thông qua.',
          feedbackAt: reviewedDate,
        },
      });
    }

    await prisma.bM01Evaluation.create({
      data: {
        registrationId: reg.id,
        attemptNo: 1,
        outcome: 'PASSED',
        initialOutcome: 'PASS',
        attendanceStatus: 'PRESENT',
        revisionApprovalStatus: 'NOT_REQUIRED',
        submittedAt: submittedDate,
        submittedById: reg.studentId,
        submissionId: submission.id,
        reviewedAt: reviewedDate,
        reviewedById: ocInfo.chairmanId,
        notifiedAt: publishedDate,
        policyVersionId: policy.id,
        councilId: ocInfo.council.id,
        batchId: ocInfo.batch.id,
        comment: 'Đề cương trình bày rõ mục tiêu, phạm vi nghiên cứu và lộ trình thực hiện. Hội đồng thống nhất thông qua.',
      },
    });

    await prisma.topicRegistration.update({
      where: { id: reg.id },
      data: {
        councilId: ocInfo.council.id,
        outlineCouncilId: ocInfo.council.id,
      },
    });

    createdCount += 1;
  }

  console.log(`[supplement] BM01 done: created ${createdCount} BM01 evaluations + submissions.`);
}

async function seedDefenseScoresBeforeLiveDemo(semester, defenseCouncils, registrations) {
  const rubric = await prisma.rubricVersion.findUnique({
    where: { id: semester.lockedDefenseRubricVersionId },
    include: {
      categories: {
        orderBy: { orderIndex: 'asc' },
        include: { criteria: { orderBy: { orderIndex: 'asc' } } },
      },
    },
  });

  if (!rubric) {
    throw new Error('Locked defense rubric not found on semester');
  }

  const flatCriteria = rubric.categories.flatMap((cat) =>
    cat.criteria.map((c) => ({
      code: c.code,
      label: c.label,
      maxScore: Number(c.maxScore),
      categoryCode: cat.code,
      categoryName: cat.name,
    })),
  );

  const rubricSnapshot = {
    id: rubric.id,
    version: rubric.version,
    title: rubric.title,
    totalMaxScore: rubric.totalMaxScore,
    criteria: flatCriteria,
  };

  const councilMap = new Map(defenseCouncils.map((c) => [c.id, c]));
  const scoringBaseTime = vnDate('2026-12-30T08:30:00').getTime();

  const council1 = defenseCouncils[0] || null;
  const council1Regs = council1 ? registrations.filter((r) => r.defenseCouncilId === council1.id) : [];
  const lastCouncil1Reg = council1Regs.length > 0 ? council1Regs[council1Regs.length - 1] : null;

  let scoredCount = 0;
  let liveDemoReg = null;
  let council1PendingReg = null;

  for (let i = 0; i < registrations.length; i += 1) {
    const reg = registrations[i];
    const council = councilMap.get(reg.defenseCouncilId);
    if (!council) continue;

    // Last student of Hội đồng 1: all 3 members unscored, no defenseResult / no defenseMinutes
    if (lastCouncil1Reg && reg.id === lastCouncil1Reg.id) {
      council1PendingReg = reg;
      await prisma.defenseMemberScore.deleteMany({ where: { registrationId: reg.id } });
      await prisma.defenseResult.deleteMany({ where: { registrationId: reg.id } });
      await prisma.topicRegistration.update({
        where: { id: reg.id },
        data: { status: 'AWAITING_SCORES' },
      });
      continue;
    }

    // Tạ Gia Bảo (last student of Hội đồng 2): Chairman & Reviewer scored & locked; Secretary NOT scored; NO defenseMinutes
    if (reg.student.code === LIVE_DEMO_STUDENT_MSSV) {
      liveDemoReg = reg;
      await prisma.defenseMemberScore.deleteMany({ where: { registrationId: reg.id } });
      await prisma.defenseResult.deleteMany({ where: { registrationId: reg.id } });

      const activeScorers = council.members.filter((m) => m.isActive && m.isScoringMember);
      const scoredAt = new Date(scoringBaseTime + i * 12 * 60 * 1000);

      for (let mIdx = 0; mIdx < activeScorers.length; mIdx += 1) {
        const scorer = activeScorers[mIdx];
        if (scorer.roleInCouncil === 'SECRETARY') {
          continue; // Leave Secretary unscored for live demo
        }
        const { items, finalScore } = buildMemberCriterionScores(flatCriteria, i, mIdx);
        const createdMs = await prisma.defenseMemberScore.create({
          data: {
            registrationId: reg.id,
            evaluatorId: scorer.lecturerId,
            roleInCouncilSnapshot: scorer.roleInCouncil,
            rubricSnapshot,
            isEffective: true,
            versionNumber: 1,
            finalScore,
            comments: buildMemberComment(scorer.roleInCouncil, reg.topic.title),
            scoreRubricVersion: rubric.version,
            scoreLocked: true,
            lockedAt: scoredAt,
            lockedBy: scorer.lecturerId,
          },
        });
        await prisma.defenseMemberCriterionScore.createMany({
          data: items.map((item) => ({
            defenseMemberScoreId: createdMs.id,
            criterionCode: item.criterionCode,
            criterionLabel: item.criterionLabel,
            maxScore: item.maxScore,
            score: item.score,
            comment: null,
          })),
        });
      }

      await prisma.topicRegistration.update({
        where: { id: reg.id },
        data: { status: 'AWAITING_SCORES' },
      });
      continue;
    }

    // Fast idempotent skip if already pre-scored & locked with 3 locked member scores AND approved defenseMinutes
    if (
      reg.defenseResult?.scoreLocked
      && reg.status === 'AWAITING_FINAL_APPROVAL'
      && reg.defenseResult?.defenseMinutes?.chairApprovedAt
    ) {
      const lockedCount = await prisma.defenseMemberScore.count({
        where: { registrationId: reg.id, isEffective: true, scoreLocked: true },
      });
      if (lockedCount >= 3) {
        scoredCount += 1;
        continue;
      }
    }

    const activeScorers = council.members.filter((m) => m.isActive && m.isScoringMember);
    const chairman = activeScorers.find((m) => m.roleInCouncil === 'CHAIRMAN') || activeScorers[0];
    const secretary = activeScorers.find((m) => m.roleInCouncil === 'SECRETARY') || activeScorers[1] || chairman;

    const memberTotals = [];
    const criterionAgg = new Map();
    const scoredAt = new Date(scoringBaseTime + i * 12 * 60 * 1000);

    for (let mIdx = 0; mIdx < activeScorers.length; mIdx += 1) {
      const scorer = activeScorers[mIdx];
      const { items, finalScore } = buildMemberCriterionScores(flatCriteria, i, mIdx);
      memberTotals.push(finalScore);

      for (const item of items) {
        const cur = criterionAgg.get(item.criterionCode) || { ...item, sum: 0, count: 0 };
        cur.sum += item.score;
        cur.count += 1;
        criterionAgg.set(item.criterionCode, cur);
      }

      const existingMs = await prisma.defenseMemberScore.findUnique({
        where: {
          registrationId_evaluatorId: {
            registrationId: reg.id,
            evaluatorId: scorer.lecturerId,
          },
        },
      });

      let msId;
      if (existingMs) {
        await prisma.defenseMemberScore.update({
          where: { id: existingMs.id },
          data: {
            roleInCouncilSnapshot: scorer.roleInCouncil,
            rubricSnapshot,
            isEffective: true,
            finalScore,
            comments: buildMemberComment(scorer.roleInCouncil, reg.topic.title),
            scoreRubricVersion: rubric.version,
            scoreLocked: true,
            lockedAt: scoredAt,
            lockedBy: scorer.lecturerId,
          },
        });
        msId = existingMs.id;
        await prisma.defenseMemberCriterionScore.deleteMany({ where: { defenseMemberScoreId: msId } });
      } else {
        const createdMs = await prisma.defenseMemberScore.create({
          data: {
            registrationId: reg.id,
            evaluatorId: scorer.lecturerId,
            roleInCouncilSnapshot: scorer.roleInCouncil,
            rubricSnapshot,
            isEffective: true,
            versionNumber: 1,
            finalScore,
            comments: buildMemberComment(scorer.roleInCouncil, reg.topic.title),
            scoreRubricVersion: rubric.version,
            scoreLocked: true,
            lockedAt: scoredAt,
            lockedBy: scorer.lecturerId,
          },
        });
        msId = createdMs.id;
      }

      await prisma.defenseMemberCriterionScore.createMany({
        data: items.map((item) => ({
          defenseMemberScoreId: msId,
          criterionCode: item.criterionCode,
          criterionLabel: item.criterionLabel,
          maxScore: item.maxScore,
          score: item.score,
          comment: null,
        })),
      });
    }

    const advisorScore = Number(reg.bm04Evaluation?.advisorScore ?? 8.5);
    const weighted = computeWeightedDefenseScore({
      advisorScore,
      memberScores: memberTotals,
    });

    const lockTime = new Date(scoredAt.getTime() + 5 * 60 * 1000);
    const minutesConfirmedAt = new Date(scoredAt.getTime() + 2 * 60 * 1000).toISOString();
    const minutesApprovedAt = new Date(scoredAt.getTime() + 4 * 60 * 1000).toISOString();
    const hasRevision = i % 3 === 0;
    const defenseMinutes = {
      qaItems: [
        {
          asker: 'Phản biện viên',
          question: `Làm rõ kiến trúc xử lý và giải pháp đảm bảo tính toàn vẹn dữ liệu cho đề tài "${reg.topic.title}"?`,
          answerSummary: 'Sinh viên trình bày đúng mô hình phân lớp, giải thích cơ chế kiểm soát giao dịch và phân quyền truy cập.',
        },
        {
          asker: 'Chủ tịch Hội đồng',
          question: 'Đánh giá kết quả kiểm thử thực nghiệm và hướng mở rộng của hệ thống trong thực tế?',
          answerSummary: 'Sinh viên đã nêu rõ kịch bản kiểm thử đã chạy, các chỉ số đạt được và đề xuất hướng phát triển tiếp theo.',
        },
      ],
      councilComments: `Sinh viên ${reg.student.fullName} trình bày mạch lạc, nắm vững nội dung chuyên môn và trả lời tốt các câu hỏi phản biện của Hội đồng.`,
      revisionRequirements: hasRevision
        ? 'Rà soát lại định dạng hình vẽ, bảng biểu và chuẩn hóa danh mục tài liệu tham khảo trước khi nộp lưu chiểu.'
        : '',
      ...(hasRevision
        ? {
            revisionWindowStart: '2026-12-30T17:00:00.000Z',
            revisionWindowEnd: '2027-01-06T16:59:59.999Z',
            revisionNotifiedAt: minutesConfirmedAt,
          }
        : {}),
      secretaryConfirmedAt: minutesConfirmedAt,
      secretaryConfirmedById: secretary.lecturerId,
      secretaryConfirmedByName: secretary.lecturer?.fullName || 'Thư ký Hội đồng',
      chairApprovedAt: minutesApprovedAt,
      chairApprovedById: chairman.lecturerId,
      chairApprovedByName: chairman.lecturer?.fullName || 'Chủ tịch Hội đồng',
      updatedAt: minutesApprovedAt,
    };

    const defenseResult = await prisma.defenseResult.upsert({
      where: { registrationId: reg.id },
      create: {
        registrationId: reg.id,
        finalScore: weighted.roundedFinalScore,
        councilAverageScore: weighted.councilAverageScore,
        advisorScoreSnapshot: weighted.advisorScoreSnapshot,
        advisorWeight: weighted.advisorWeight,
        councilWeight: weighted.councilWeight,
        rawAverageScore: weighted.rawAverageScore,
        roundedFinalScore: weighted.roundedFinalScore,
        attendanceStatus: 'PRESENT',
        defenseMinutes,
        rubricSnapshot,
        activeScorerCount: activeScorers.length,
        ledgerVersion: 1,
        comments: `Hội đồng thống nhất kết quả bảo vệ (GVHD: ${weighted.advisorScoreSnapshot.toFixed(1)}, TB HĐ: ${weighted.councilAverageScore.toFixed(2)}, Tổng kết TBC: ${weighted.roundedFinalScore.toFixed(1)}).`,
        scoreRubricVersion: rubric.version,
        scoreLocked: true,
        lockedAt: lockTime,
        lockedBy: chairman.lecturerId,
        evaluatorId: chairman.lecturerId,
      },
      update: {
        finalScore: weighted.roundedFinalScore,
        councilAverageScore: weighted.councilAverageScore,
        advisorScoreSnapshot: weighted.advisorScoreSnapshot,
        advisorWeight: weighted.advisorWeight,
        councilWeight: weighted.councilWeight,
        rawAverageScore: weighted.rawAverageScore,
        roundedFinalScore: weighted.roundedFinalScore,
        attendanceStatus: 'PRESENT',
        defenseMinutes,
        rubricSnapshot,
        activeScorerCount: activeScorers.length,
        comments: `Hội đồng thống nhất kết quả bảo vệ (GVHD: ${weighted.advisorScoreSnapshot.toFixed(1)}, TB HĐ: ${weighted.councilAverageScore.toFixed(2)}, Tổng kết TBC: ${weighted.roundedFinalScore.toFixed(1)}).`,
        scoreRubricVersion: rubric.version,
        scoreLocked: true,
        lockedAt: lockTime,
        lockedBy: chairman.lecturerId,
        evaluatorId: chairman.lecturerId,
      },
    });

    await prisma.defenseCriterionScore.deleteMany({ where: { defenseResultId: defenseResult.id } });
    await prisma.defenseCriterionScore.createMany({
      data: [...criterionAgg.values()].map((c) => ({
        defenseResultId: defenseResult.id,
        criterionCode: c.criterionCode,
        criterionLabel: c.criterionLabel,
        maxScore: c.maxScore,
        score: round2(c.sum / c.count),
        comment: null,
      })),
    });

    await prisma.topicRegistration.update({
      where: { id: reg.id },
      data: {
        status: 'AWAITING_FINAL_APPROVAL',
        stateVersion: Math.max(6, (reg.stateVersion || 5) + 1),
      },
    });

    scoredCount += 1;
  }

  // Both Hội đồng 01 & Hội đồng 02 remain unlocked so the 2 last demo students can be graded & locked live
  for (const council of defenseCouncils) {
    const hasPendingDemo =
      (liveDemoReg && liveDemoReg.defenseCouncilId === council.id)
      || (council1PendingReg && council1PendingReg.defenseCouncilId === council.id);
    const chairman = council.members.find((m) => m.roleInCouncil === 'CHAIRMAN');
    await prisma.council.update({
      where: { id: council.id },
      data: hasPendingDemo
        ? {
            scoreBookLocked: false,
            scoreBookLockedAt: null,
            scoreBookLockedById: null,
          }
        : {
            scoreBookLocked: true,
            scoreBookLockedAt: vnDate('2026-12-30T16:30:00'),
            scoreBookLockedById: chairman?.lecturerId || null,
          },
    });
  }

  console.log(
    `[supplement] Defense scores & minutes done: ${scoredCount} students pre-scored & minutes approved; Tạ Gia Bảo (2/3 scored, Secretary pending): ${
      liveDemoReg ? `${liveDemoReg.student.code} - ${liveDemoReg.student.fullName}` : 'NOT FOUND'
    }; Council 1 last student (0/3 scored): ${
      council1PendingReg ? `${council1PendingReg.student.code} - ${council1PendingReg.student.fullName}` : 'NOT FOUND'
    }.`,
  );
}

async function seedPublicPortal(adminUser) {
  const existingConfig = await prisma.portalConfiguration.findUnique({ where: { id: 1 } });
  if (!existingConfig || !existingConfig.currentPublishedRevisionId) {
    const configRes = await portalContentService.createPortalResource({
      resourceType: 'CONFIGURATION',
      actorId: adminUser.id,
    });
    const configDraft = await portalContentService.createDraftRevision({
      resourceType: 'CONFIGURATION',
      resourceId: configRes.id,
      actorId: adminUser.id,
      payload: {
        siteName: 'Cổng Quản lý Đồ án Tốt nghiệp — Viện Công nghệ Số',
        shortName: 'VCNS • TDMU',
        heroTitle: 'Hệ thống Quản lý Đồ án Tốt nghiệp',
        heroSubtitle: 'Viện Công nghệ Số — Trường Đại học Thủ Dầu Một (Đợt HK1 2026-2027)',
        primaryCtaLabel: 'Đăng nhập hệ thống',
        primaryCtaHref: '/login',
        secondaryCtaLabel: 'Xem thông báo mới nhất',
        secondaryCtaHref: '#announcements',
        email: 'vcns@tdmu.edu.vn',
        phone: '(0274) 3822 518',
        address: 'Số 06 Trần Văn Ơn, Phú Hòa, Thủ Dầu Một, Bình Dương',
        roadmapStages: [
          { title: 'Đăng ký đề tài & GVHD', timeline: '08/07 – 15/07/2026', description: 'Sinh viên đăng ký đề tài tốt nghiệp trên hệ thống.' },
          { title: 'Nộp & duyệt đề cương chi tiết', timeline: '20/07 – 18/08/2026', description: 'Bảo vệ đề cương trước Hội đồng duyệt đề cương.' },
          { title: 'Đăng ký chính thức & Quyết định giao đề tài', timeline: '25/08 – 10/09/2026', description: 'Ban hành Quyết định QĐ-2026/DATN-HK1 ngày 10/09/2026.' },
          { title: 'Thực hiện & theo dõi tiến độ', timeline: '10/09 – 12/12/2026', description: 'Ghi nhận nhật ký hướng dẫn, đánh giá giữa kỳ và cuối kỳ.' },
          { title: 'Đánh giá của GVHD & Chốt danh sách bảo vệ', timeline: '12/12 – 22/12/2026', description: 'GVHD nhận xét, chấm điểm đánh giá (tính TBC cùng Hội đồng) và công bố danh sách đủ điều kiện bảo vệ.' },
          { title: 'Bảo vệ trước Hội đồng', timeline: '30/12/2026', description: 'Hội đồng bảo vệ 01 (Phòng K.101) và Hội đồng bảo vệ 02 (Phòng K.102) chấm trực tiếp.' },
        ],
      },
    });
    await portalContentService.publishRevision({
      resourceType: 'CONFIGURATION',
      resourceId: configRes.id,
      revisionId: configDraft.id,
      actorId: adminUser.id,
    });
  }

  const existingAnnouncements = await prisma.publicAnnouncement.count();
  if (existingAnnouncements === 0) {
    const announcements = [
      {
        title: 'Lịch bảo vệ Đồ án Tốt nghiệp chính thức ngày 30/12/2026 (HĐ 01 & HĐ 02)',
        category: 'DEFENSE',
        isPinned: true,
        type: 'RICH_TEXT',
        richContentHtml:
          '<p>Viện Công nghệ Số thông báo lịch bảo vệ Đồ án Tốt nghiệp đợt <strong>DATN-HK1-2026-27</strong> vào lúc <strong>07:00 ngày 30/12/2026</strong>:</p>' +
          '<ul><li><strong>Hội đồng bảo vệ 01 (Phòng K.101)</strong>: 24 sinh viên (12 ca sáng, 12 ca chiều). Chủ tịch: TS. Huỳnh Nguyễn Thành Luân.</li>' +
          '<li><strong>Hội đồng bảo vệ 02 (Phòng K.102)</strong>: 21 sinh viên (10 ca sáng, 11 ca chiều). Chủ tịch: TS. Nguyễn Thị Hồng.</li></ul>' +
          '<p>Sinh viên có mặt trước 15 phút để chuẩn bị trình chiếu và tài liệu báo cáo.</p>',
      },
      {
        title: 'Công bố Danh sách sinh viên đủ điều kiện bảo vệ ĐATN HK1 2026-2027',
        category: 'ANNOUNCEMENT',
        isPinned: false,
        type: 'RICH_TEXT',
        richContentHtml:
          '<p>Căn cứ kết quả xác nhận Phiếu theo dõi tiến độ và Phiếu nhận xét của Giảng viên hướng dẫn, Viện Công nghệ Số công bố danh sách <strong>45 sinh viên</strong> đủ điều kiện bảo vệ trước Hội đồng ngày 30/12/2026.</p>',
      },
      {
        title: 'Ban hành Quyết định giao đề tài tốt nghiệp QĐ-2026/DATN-HK1 (10/09/2026)',
        category: 'DECISION',
        isPinned: false,
        type: 'RICH_TEXT',
        richContentHtml:
          '<p>Viện trưởng Viện Công nghệ Số đã ký ban hành <strong>Quyết định số QĐ-2026/DATN-HK1</strong> ngày 10/09/2026 về việc giao đề tài và phân công Giảng viên hướng dẫn cho 45 sinh viên đợt HK1 2026-2027.</p>',
      },
      {
        title: 'Thông báo kế hoạch đăng ký Đồ án Tốt nghiệp đợt HK1 2026-2027',
        category: 'REGISTRATION',
        isPinned: false,
        type: 'RICH_TEXT',
        richContentHtml:
          '<p>Thời gian mở cổng đăng ký đề tài trực tuyến từ <strong>08/07/2026</strong> đến <strong>23:59 ngày 15/07/2026</strong>. Mỗi sinh viên thực hiện 01 đề tài độc lập dưới sự hướng dẫn của GVHD thuộc Viện Công nghệ Số.</p>',
      },
    ];

    for (const ann of announcements) {
      const created = await portalContentService.createPortalResource({
        resourceType: 'ANNOUNCEMENT',
        actorId: adminUser.id,
      });
      const draft = await portalContentService.createDraftRevision({
        resourceType: 'ANNOUNCEMENT',
        resourceId: created.id,
        actorId: adminUser.id,
        payload: ann,
      });
      await portalContentService.publishRevision({
        resourceType: 'ANNOUNCEMENT',
        resourceId: created.id,
        revisionId: draft.id,
        actorId: adminUser.id,
      });
    }
  }

  const existingTemplates = await prisma.portalTemplate.count();
  if (existingTemplates === 0) {
    const templates = [
      { code: 'BM01', title: 'Đề cương chi tiết Đồ án Tốt nghiệp', description: 'Mẫu đề cương chi tiết trình Hội đồng duyệt đề cương.' },
      { code: 'BM02', title: 'Đơn đăng ký đề tài chính thức', description: 'Mẫu đăng ký tên đề tài chính thức làm căn cứ ban hành Quyết định giao đề tài.' },
      { code: 'BM03', title: 'Phiếu theo dõi quá trình thực hiện', description: 'Nhật ký gặp mặt hướng dẫn, đánh giá giữa kỳ và cuối kỳ của GVHD.' },
      { code: 'BM04', title: 'Phiếu nhận xét & đánh giá của GVHD', description: 'Phiếu nhận xét, chấm điểm đánh giá của GVHD (tính TBC cùng Hội đồng) và đề nghị bảo vệ trước Hội đồng.' },
    ];
    for (const tpl of templates) {
      const created = await portalContentService.createPortalResource({
        resourceType: 'TEMPLATE',
        actorId: adminUser.id,
      });
      const draft = await portalContentService.createDraftRevision({
        resourceType: 'TEMPLATE',
        resourceId: created.id,
        actorId: adminUser.id,
        payload: tpl,
      });
      await portalContentService.publishRevision({
        resourceType: 'TEMPLATE',
        resourceId: created.id,
        revisionId: draft.id,
        actorId: adminUser.id,
      });
    }
  }

  const existingLinks = await prisma.portalLink.count();
  if (existingLinks === 0) {
    const links = [
      { label: 'Trường Đại học Thủ Dầu Một', title: 'Trang chủ TDMU', href: 'https://tdmu.edu.vn' },
      { label: 'Viện Công nghệ Số', title: 'Cổng thông tin Viện Công nghệ Số', href: 'https://vcns.tdmu.edu.vn' },
      { label: 'Đăng nhập hệ thống ĐATN', title: 'Cổng sinh viên & giảng viên', href: '/login' },
    ];
    for (const lnk of links) {
      const created = await portalContentService.createPortalResource({
        resourceType: 'LINK',
        actorId: adminUser.id,
      });
      const draft = await portalContentService.createDraftRevision({
        resourceType: 'LINK',
        resourceId: created.id,
        actorId: adminUser.id,
        payload: lnk,
      });
      await portalContentService.publishRevision({
        resourceType: 'LINK',
        resourceId: created.id,
        revisionId: draft.id,
        actorId: adminUser.id,
      });
    }
  }

  console.log('[supplement] Public Portal content seeded (config, announcements, templates, links).');
}

async function seedNotifications(defenseCouncils, registrations, directorUser) {
  const notificationsToCreate = [];

  for (const reg of registrations) {
    const council = defenseCouncils.find((c) => c.id === reg.defenseCouncilId);
    const shiftLabel = reg.defenseSessionShift === 'MORNING' ? 'Ca sáng' : 'Ca chiều';

    notificationsToCreate.push(
      {
        userId: reg.studentId,
        title: 'Đã ban hành Quyết định giao đề tài QĐ-2026/DATN-HK1',
        content: `Đề tài "${reg.topic.title}" của bạn đã được phê duyệt trong Quyết định ngày 10/09/2026.`,
        type: 'APPROVAL',
        referenceUrl: '/student/dashboard',
        dedupeKey: `demo-decision-${reg.id}`,
        isRead: true,
        createdAt: vnDate('2026-09-10T09:15:00'),
      },
      {
        userId: reg.studentId,
        title: 'Lịch bảo vệ Đồ án Tốt nghiệp ngày 30/12/2026',
        content: `Bạn được xếp lịch bảo vệ tại ${council?.name || 'Hội đồng'} (${council?.location || ''}) — ${shiftLabel}, STT ${reg.defenseOrderInShift}.`,
        type: 'DEFENSE_SCHEDULE_PUBLISHED',
        referenceUrl: '/student/dashboard',
        dedupeKey: `demo-schedule-${reg.id}`,
        isRead: reg.student.code !== LIVE_DEMO_STUDENT_MSSV,
        createdAt: vnDate('2026-12-24T15:10:00'),
      },
    );
  }

  const hd1 = defenseCouncils.find((c) => c.name.includes('01'));
  const hd2 = defenseCouncils.find((c) => c.name.includes('02'));

  if (hd2) {
    for (const m of hd2.members) {
      notificationsToCreate.push({
        userId: m.lecturerId,
        title: 'Còn 1 sinh viên chờ chấm trực tiếp tại Hội đồng bảo vệ 02',
        content: 'Sinh viên Tạ Gia Bảo (2224802010927, Ca chiều - STT 11) đang chờ thành viên Hội đồng bảo vệ 02 chấm điểm trực tiếp.',
        type: 'DEFENSE',
        referenceUrl: '/lecturer/grading',
        dedupeKey: `demo-hd2-live-${m.lecturerId}`,
        isRead: false,
        createdAt: vnDate('2026-12-30T15:45:00'),
      });
    }
  }

  if (directorUser && hd1) {
    notificationsToCreate.push({
      userId: directorUser.id,
      title: 'Hội đồng bảo vệ 01 đã khóa sổ điểm (24/24 SV)',
      content: 'Chủ tịch Hội đồng bảo vệ 01 đã hoàn tất khóa sổ điểm cho 24/24 sinh viên. Hồ sơ đang chờ Viện trưởng phê duyệt kết quả và công bố.',
      type: 'APPROVAL',
      referenceUrl: '/admin/grading',
      dedupeKey: `demo-hd1-awaiting-director-${directorUser.id}`,
      isRead: false,
      createdAt: vnDate('2026-12-30T16:35:00'),
    });
  }

  let inserted = 0;
  for (const n of notificationsToCreate) {
    const existing = await prisma.notification.findUnique({ where: { dedupeKey: n.dedupeKey } });
    if (!existing) {
      await prisma.notification.create({ data: n });
      inserted += 1;
    }
  }

  console.log(`[supplement] Notifications done: inserted ${inserted} new notifications.`);
}

const ARCHIVE_FIXTURE_DIR = path.resolve(__dirname, '../../filebaocao/mẫu nộp báo cáo/dữ liệu nộp db');
const UPLOAD_FIXTURE_DIR = path.resolve(__dirname, '../../filebaocao/upload');
const E2E_PACK_DIR = path.resolve(__dirname, '../../filebaocao/e2e_pack');

function computeSha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

async function ensureBucketExists(supabase, bucketName, isPublic) {
  const { data: buckets, error } = await supabase.storage.listBuckets();
  if (error) throw error;
  const found = (buckets || []).find((b) => b.name === bucketName);
  if (!found) {
    const { error: createErr } = await supabase.storage.createBucket(bucketName, { public: isPublic });
    if (createErr && !String(createErr.message || '').toLowerCase().includes('already')) {
      throw createErr;
    }
  } else if (Boolean(found.public) !== Boolean(isPublic)) {
    const { error: updateErr } = await supabase.storage.updateBucket(bucketName, { public: isPublic });
    if (updateErr) throw updateErr;
  }
}

async function ensureSharedObject(supabase, spec) {
  if (!fs.existsSync(spec.localPath)) {
    throw new Error(`Thiếu tệp mẫu tại: ${spec.localPath}`);
  }
  const buffer = fs.readFileSync(spec.localPath);
  const sha256 = computeSha256(buffer);
  const sizeBytes = BigInt(buffer.length);

  await ensureBucketExists(supabase, spec.bucket, spec.visibility === 'PUBLIC');
  const exists = await storageAdapter.exists({ bucket: spec.bucket, objectKey: spec.objectKey });
  if (!exists) {
    await storageAdapter.upload({
      bucket: spec.bucket,
      objectKey: spec.objectKey,
      data: buffer,
      contentType: spec.mime,
    });
  }

  const publicUrl = spec.visibility === 'PUBLIC'
    ? storageAdapter.getPublicUrl({ bucket: spec.bucket, objectKey: spec.objectKey })
    : null;

  return {
    ...spec,
    sha256,
    sizeBytes: sizeBytes.toString(),
    publicUrl,
  };
}

async function ensureCopiedObject(supabase, bucket, fromKey, toKey) {
  const exists = await storageAdapter.exists({ bucket, objectKey: toKey });
  if (exists) return;
  const { error } = await supabase.storage.from(bucket).copy(fromKey, toKey);
  if (error && !String(error.message || '').toLowerCase().includes('already exists')) {
    throw new Error(`Copy ${fromKey} -> ${toKey} failed: ${error.message}`);
  }
}

async function upsertStoredAssetForSeed({
  supabase,
  bucket,
  bucketEnum,
  sharedObjectKey,
  targetObjectKey,
  originalName,
  extension,
  mime,
  sizeBytes,
  sha256,
  documentType,
  ownerUserId,
  uploadedById,
  registrationId = null,
  semesterId = null,
  projectCatalogId = null,
  visibility = 'PRIVATE',
}) {
  const existing = await prisma.storedAsset.findFirst({
    where: { bucket: bucketEnum, objectKey: targetObjectKey },
  });
  if (existing) {
    return prisma.storedAsset.update({
      where: { id: existing.id },
      data: {
        originalName,
        status: 'ACTIVE',
        registrationId,
        semesterId,
        ownerUserId,
        documentType,
        scanStatus: 'PASSED',
      },
    });
  }

  if (sharedObjectKey && sharedObjectKey !== targetObjectKey) {
    await ensureCopiedObject(supabase, bucket, sharedObjectKey, targetObjectKey);
  }

  return prisma.storedAsset.create({
    data: {
      bucket: bucketEnum,
      objectKey: targetObjectKey,
      originalName,
      normalizedName: path.basename(targetObjectKey),
      extension,
      declaredMime: mime,
      detectedMime: mime,
      sizeBytes: BigInt(sizeBytes),
      sha256,
      ownerUserId,
      uploadedById,
      registrationId,
      semesterId,
      projectCatalogId,
      documentType,
      version: 1,
      visibility,
      scanStatus: 'PASSED',
      verifiedAt: new Date(),
      status: 'ACTIVE',
    },
  });
}

async function syncRegistrationArchive(supabase, reg, meta, adminId) {
  const isTgb = reg.student?.code === LIVE_DEMO_STUDENT_MSSV;
  const studentCode = reg.student?.code || String(reg.id);
  const uploaderId = reg.topic?.mentorId || adminId || reg.studentId;
  const regPrefix = `shared-demo/regs/${reg.id}`;

  const bm03Asset = reg.bm03Record
    ? await upsertStoredAssetForSeed({
        supabase,
        bucket: meta.bm03_pdf.bucket,
        bucketEnum: meta.bm03_pdf.bucketEnum,
        sharedObjectKey: meta.bm03_pdf.objectKey,
        targetObjectKey: `${regPrefix}/bm03.pdf`,
        originalName: `BM03_${studentCode}.pdf`,
        extension: 'pdf',
        mime: meta.bm03_pdf.mime,
        sizeBytes: meta.bm03_pdf.sizeBytes,
        sha256: meta.bm03_pdf.sha256,
        documentType: 'BM03',
        ownerUserId: reg.studentId,
        uploadedById: uploaderId,
        registrationId: reg.id,
        semesterId: reg.semesterId,
        projectCatalogId: reg.topic?.projectCatalogId || null,
      })
    : null;

  const bm04Asset = reg.bm04Evaluation
    ? await upsertStoredAssetForSeed({
        supabase,
        bucket: meta.bm03_pdf.bucket,
        bucketEnum: meta.bm03_pdf.bucketEnum,
        sharedObjectKey: meta.bm03_pdf.objectKey,
        targetObjectKey: `${regPrefix}/bm04.pdf`,
        originalName: `BM04_${studentCode}.pdf`,
        extension: 'pdf',
        mime: meta.bm03_pdf.mime,
        sizeBytes: meta.bm03_pdf.sizeBytes,
        sha256: meta.bm03_pdf.sha256,
        documentType: 'BM04',
        ownerUserId: reg.studentId,
        uploadedById: uploaderId,
        registrationId: reg.id,
        semesterId: reg.semesterId,
        projectCatalogId: reg.topic?.projectCatalogId || null,
      })
    : null;

  const bm03Url = bm03Asset ? `/api/assets/${bm03Asset.id}/download` : reg.bm03Record?.finalPdfFileUrl || null;
  const bm04Url = bm04Asset ? `/api/assets/${bm04Asset.id}/download` : reg.bm04Evaluation?.finalPdfFileUrl || null;

  if (bm03Asset) {
    await prisma.bM03ProgressRecord.update({
      where: { id: reg.bm03Record.id },
      data: { finalPdfAssetId: bm03Asset.id, finalPdfFileUrl: bm03Url },
    });
  }
  if (bm04Asset) {
    await prisma.bM04Evaluation.update({
      where: { id: reg.bm04Evaluation.id },
      data: { finalPdfAssetId: bm04Asset.id, finalPdfFileUrl: bm04Url },
    });
  }

  const wordOriginalName = isTgb ? '23_Tạ Gia Bảo_D22CNTT04_Báo cáo.docx' : `BaoCao_${studentCode}.docx`;
  const pdfOriginalName = isTgb ? '23_Tạ Gia Bảo_D22CNTT04_Báo cáo.pdf' : `BaoCao_${studentCode}.pdf`;
  const slideOriginalName = isTgb ? '23_Tạ Gia Bảo_D22CNTT04_Slide_BaoVe_v2.pptx' : `Slide_${studentCode}.pptx`;

  const [wordAsset, pdfAsset, slideAsset] = await Promise.all([
    upsertStoredAssetForSeed({
      supabase,
      bucket: meta.report_docx.bucket,
      bucketEnum: meta.report_docx.bucketEnum,
      sharedObjectKey: meta.report_docx.objectKey,
      targetObjectKey: `${regPrefix}/baocao.docx`,
      originalName: wordOriginalName,
      extension: 'docx',
      mime: meta.report_docx.mime,
      sizeBytes: meta.report_docx.sizeBytes,
      sha256: meta.report_docx.sha256,
      documentType: 'REPORT_WORD',
      ownerUserId: reg.studentId,
      uploadedById: reg.studentId,
      registrationId: reg.id,
      semesterId: reg.semesterId,
      projectCatalogId: reg.topic?.projectCatalogId || null,
    }),
    upsertStoredAssetForSeed({
      supabase,
      bucket: meta.report_pdf.bucket,
      bucketEnum: meta.report_pdf.bucketEnum,
      sharedObjectKey: meta.report_pdf.objectKey,
      targetObjectKey: `${regPrefix}/baocao.pdf`,
      originalName: pdfOriginalName,
      extension: 'pdf',
      mime: meta.report_pdf.mime,
      sizeBytes: meta.report_pdf.sizeBytes,
      sha256: meta.report_pdf.sha256,
      documentType: 'REPORT_PDF',
      ownerUserId: reg.studentId,
      uploadedById: reg.studentId,
      registrationId: reg.id,
      semesterId: reg.semesterId,
      projectCatalogId: reg.topic?.projectCatalogId || null,
    }),
    upsertStoredAssetForSeed({
      supabase,
      bucket: meta.slide_pptx.bucket,
      bucketEnum: meta.slide_pptx.bucketEnum,
      sharedObjectKey: meta.slide_pptx.objectKey,
      targetObjectKey: `${regPrefix}/slide.pptx`,
      originalName: slideOriginalName,
      extension: 'pptx',
      mime: meta.slide_pptx.mime,
      sizeBytes: meta.slide_pptx.sizeBytes,
      sha256: meta.slide_pptx.sha256,
      documentType: 'SLIDE_PPTX',
      ownerUserId: reg.studentId,
      uploadedById: reg.studentId,
      registrationId: reg.id,
      semesterId: reg.semesterId,
      projectCatalogId: reg.topic?.projectCatalogId || null,
    }),
  ]);

  const wordUrl = `/api/assets/${wordAsset.id}/download`;
  const pdfUrl = `/api/assets/${pdfAsset.id}/download`;
  const slideUrl = `/api/assets/${slideAsset.id}/download`;
  const videoUrl = meta.video_mp4.publicUrl;
  const submittedAt = vnDate('2026-12-23T08:00:00');
  const snapshotAt = vnDate('2026-12-30T00:00:00');

  const archive = await prisma.projectArchive.upsert({
    where: { registrationId: reg.id },
    update: {
      phase: 'PRE_DEFENSE',
      status: 'SUBMITTED',
      reportFileUrl: pdfUrl,
      reportFileName: pdfAsset.originalName,
      reportPdfFileUrl: pdfUrl,
      reportPdfFileName: pdfAsset.originalName,
      reportWordFileUrl: wordUrl,
      reportWordFileName: wordAsset.originalName,
      slideFileUrl: slideUrl,
      slideFileName: slideAsset.originalName,
      demoVideoUrl: videoUrl,
      bm03FileUrl: bm03Url,
      bm04FileUrl: bm04Url,
      sourceCodeUrl: `https://github.com/tdmu-vcns/datn-${studentCode}`,
      softPreparationDeadlineAt: vnDate('2026-12-23T23:59:59'),
      defenseSnapshotAt: snapshotAt,
      windowClosesAt: vnDate('2027-01-13T23:59:59'),
      submittedAt,
    },
    create: {
      registrationId: reg.id,
      phase: 'PRE_DEFENSE',
      status: 'SUBMITTED',
      reportFileUrl: pdfUrl,
      reportFileName: pdfAsset.originalName,
      reportPdfFileUrl: pdfUrl,
      reportPdfFileName: pdfAsset.originalName,
      reportWordFileUrl: wordUrl,
      reportWordFileName: wordAsset.originalName,
      slideFileUrl: slideUrl,
      slideFileName: slideAsset.originalName,
      demoVideoUrl: videoUrl,
      bm03FileUrl: bm03Url,
      bm04FileUrl: bm04Url,
      sourceCodeUrl: `https://github.com/tdmu-vcns/datn-${studentCode}`,
      softPreparationDeadlineAt: vnDate('2026-12-23T23:59:59'),
      defenseSnapshotAt: snapshotAt,
      windowClosesAt: vnDate('2027-01-13T23:59:59'),
      submittedAt,
    },
  });

  const docSpecs = [
    {
      documentType: 'REPORT_WORD',
      fileUrl: wordUrl,
      fileName: wordAsset.originalName,
      fileSizeBytes: Number(meta.report_docx.sizeBytes),
      checksum: meta.report_docx.sha256,
      assetId: wordAsset.id,
      demoVideoExternalUrl: null,
    },
    {
      documentType: 'REPORT_PDF',
      fileUrl: pdfUrl,
      fileName: pdfAsset.originalName,
      fileSizeBytes: Number(meta.report_pdf.sizeBytes),
      checksum: meta.report_pdf.sha256,
      assetId: pdfAsset.id,
      demoVideoExternalUrl: null,
    },
    {
      documentType: 'SLIDE_PPTX',
      fileUrl: slideUrl,
      fileName: slideAsset.originalName,
      fileSizeBytes: Number(meta.slide_pptx.sizeBytes),
      checksum: meta.slide_pptx.sha256,
      assetId: slideAsset.id,
      demoVideoExternalUrl: null,
    },
    {
      documentType: 'DEMO_VIDEO',
      fileUrl: videoUrl,
      fileName: `VideoDemo_${studentCode}.mp4`,
      fileSizeBytes: Number(meta.video_mp4.sizeBytes),
      checksum: meta.video_mp4.sha256,
      assetId: null,
      demoVideoExternalUrl: videoUrl,
    },
  ];

  const versionIds = {};
  for (const d of docSpecs) {
    const version = await prisma.defenseDocumentVersion.upsert({
      where: {
        registrationId_documentType_versionNumber: {
          registrationId: reg.id,
          documentType: d.documentType,
          versionNumber: 1,
        },
      },
      update: {
        archiveId: archive.id,
        phase: 'PRE_DEFENSE',
        fileUrl: d.fileUrl,
        fileName: d.fileName,
        fileSizeBytes: d.fileSizeBytes,
        checksum: d.checksum,
        assetId: d.assetId,
        demoVideoExternalUrl: d.demoVideoExternalUrl,
        uploadedById: reg.studentId,
        uploadedAt: submittedAt,
      },
      create: {
        registrationId: reg.id,
        archiveId: archive.id,
        documentType: d.documentType,
        versionNumber: 1,
        phase: 'PRE_DEFENSE',
        fileUrl: d.fileUrl,
        fileName: d.fileName,
        fileSizeBytes: d.fileSizeBytes,
        checksum: d.checksum,
        assetId: d.assetId,
        demoVideoExternalUrl: d.demoVideoExternalUrl,
        uploadedById: reg.studentId,
        uploadedAt: submittedAt,
      },
    });
    versionIds[d.documentType] = version.id;
  }

  await prisma.defenseDocumentSnapshot.upsert({
    where: {
      registrationId_snapshotType: {
        registrationId: reg.id,
        snapshotType: 'DEFENSE_SNAPSHOT',
      },
    },
    update: {
      capturedAt: snapshotAt,
      reportWordVersionId: versionIds.REPORT_WORD,
      reportPdfVersionId: versionIds.REPORT_PDF,
      demoVideoVersionId: versionIds.DEMO_VIDEO,
      slidePptxVersionId: versionIds.SLIDE_PPTX,
      bm03RecordId: reg.bm03Record?.id || null,
      bm03PdfUrl: bm03Url,
      bm04EvaluationId: reg.bm04Evaluation?.id || null,
      bm04PdfUrl: bm04Url,
      missingDocumentTypes: [],
    },
    create: {
      registrationId: reg.id,
      snapshotType: 'DEFENSE_SNAPSHOT',
      capturedAt: snapshotAt,
      reportWordVersionId: versionIds.REPORT_WORD,
      reportPdfVersionId: versionIds.REPORT_PDF,
      demoVideoVersionId: versionIds.DEMO_VIDEO,
      slidePptxVersionId: versionIds.SLIDE_PPTX,
      bm03RecordId: reg.bm03Record?.id || null,
      bm03PdfUrl: bm03Url,
      bm04EvaluationId: reg.bm04Evaluation?.id || null,
      bm04PdfUrl: bm04Url,
      missingDocumentTypes: [],
    },
  });
}

async function seedSharedStorageAndArchives(semester, registrations, adminUser) {
  console.log('[supplement] Uploading archive files from mẫu nộp báo cáo & syncing 45 student dossiers...');
  const supabase = getSupabaseClient();

  const sourceSpecs = [
    {
      key: 'report_docx',
      localPath: path.join(ARCHIVE_FIXTURE_DIR, '23_Tạ Gia Bảo_D22CNTT04_Báo cáo.docx'),
      bucket: STORAGE_BUCKETS.ACADEMIC,
      bucketEnum: 'HOC_VU',
      objectKey: 'shared-demo/luuchieu/BaoCao.docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      visibility: 'PRIVATE',
    },
    {
      key: 'report_pdf',
      localPath: path.join(ARCHIVE_FIXTURE_DIR, '23_Tạ Gia Bảo_D22CNTT04_Báo cáo.pdf'),
      bucket: STORAGE_BUCKETS.ACADEMIC,
      bucketEnum: 'HOC_VU',
      objectKey: 'shared-demo/luuchieu/BaoCao.pdf',
      mime: 'application/pdf',
      visibility: 'PRIVATE',
    },
    {
      key: 'slide_pptx',
      localPath: path.join(ARCHIVE_FIXTURE_DIR, '23_Tạ Gia Bảo_D22CNTT04_Slide_BaoVe_v2.pptx'),
      bucket: STORAGE_BUCKETS.ACADEMIC,
      bucketEnum: 'HOC_VU',
      objectKey: 'shared-demo/luuchieu/Slide_BaoVe_v2.pptx',
      mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      visibility: 'PRIVATE',
    },
    {
      key: 'bm03_pdf',
      localPath: path.join(UPLOAD_FIXTURE_DIR, 'bm03.pdf'),
      bucket: STORAGE_BUCKETS.ACADEMIC,
      bucketEnum: 'HOC_VU',
      objectKey: 'shared-demo/luuchieu/bm03.pdf',
      mime: 'application/pdf',
      visibility: 'PRIVATE',
    },
    {
      key: 'video_mp4',
      localPath: path.join(UPLOAD_FIXTURE_DIR, 'video.mp4'),
      bucket: STORAGE_BUCKETS.PUBLIC,
      bucketEnum: 'CONG_KHAI',
      objectKey: 'shared-demo/luuchieu/video.mp4',
      mime: 'video/mp4',
      visibility: 'PUBLIC',
    },
    {
      key: 'qd_giao',
      localPath: path.join(E2E_PACK_DIR, 'QD_GiaoDeTai_Signed_RedStamp.pdf'),
      bucket: STORAGE_BUCKETS.ACADEMIC,
      bucketEnum: 'HOC_VU',
      objectKey: 'shared-demo/decisions/QD_GiaoDeTai_Signed_RedStamp.pdf',
      mime: 'application/pdf',
      visibility: 'PRIVATE',
    },
    {
      key: 'qd_du_dieu_kien',
      localPath: path.join(E2E_PACK_DIR, 'QD_DuDieuKienBaoVe_Signed.pdf'),
      bucket: STORAGE_BUCKETS.ACADEMIC,
      bucketEnum: 'HOC_VU',
      objectKey: 'shared-demo/decisions/QD_DuDieuKienBaoVe_Signed.pdf',
      mime: 'application/pdf',
      visibility: 'PRIVATE',
    },
    {
      key: 'qd_thanh_lap',
      localPath: path.join(E2E_PACK_DIR, 'QD_ThanhLapHoiDong_Signed.pdf'),
      bucket: STORAGE_BUCKETS.ACADEMIC,
      bucketEnum: 'HOC_VU',
      objectKey: 'shared-demo/decisions/QD_ThanhLapHoiDong_Signed.pdf',
      mime: 'application/pdf',
      visibility: 'PRIVATE',
    },
  ];

  const meta = {};
  for (const spec of sourceSpecs) {
    meta[spec.key] = await ensureSharedObject(supabase, spec);
  }

  const BATCH_SIZE = 5;
  for (let i = 0; i < registrations.length; i += BATCH_SIZE) {
    const chunk = registrations.slice(i, i + BATCH_SIZE);
    await Promise.all(chunk.map((reg) => syncRegistrationArchive(supabase, reg, meta, adminUser.id)));
  }

  console.log(`[supplement] Archives, BM03/BM04 PDFs & DefenseDocumentSnapshots synced for ${registrations.length} students.`);
  return { supabase, meta };
}

async function seedDecisions(semester, allCouncils, registrations, directorUser, storageCtx) {
  console.log('[supplement] Seeding TopicAssignmentDecision PDF & AdministrativeDecisions (QĐ ĐK bảo vệ, QĐ Hội đồng)...');
  const { supabase, meta } = storageCtx;

  const qdGiaoAsset = await upsertStoredAssetForSeed({
    supabase,
    bucket: meta.qd_giao.bucket,
    bucketEnum: meta.qd_giao.bucketEnum,
    sharedObjectKey: meta.qd_giao.objectKey,
    targetObjectKey: meta.qd_giao.objectKey,
    originalName: 'QD_GiaoDeTai_Signed_RedStamp.pdf',
    extension: 'pdf',
    mime: meta.qd_giao.mime,
    sizeBytes: meta.qd_giao.sizeBytes,
    sha256: meta.qd_giao.sha256,
    documentType: 'ASSIGNMENT_DECISION',
    ownerUserId: directorUser.id,
    uploadedById: directorUser.id,
    semesterId: semester.id,
  });

  await prisma.topicAssignmentDecision.updateMany({
    where: { semesterId: semester.id, decisionNumber: 'QĐ-2026/DATN-HK1' },
    data: {
      signerName: 'TS. Đoàn Ngọc Xuân',
      signerTitle: 'HIỆU TRƯỞNG',
      assetId: qdGiaoAsset.id,
      fileUrl: `/api/assets/${qdGiaoAsset.id}/download`,
      fileName: 'QD_GiaoDeTai_Signed_RedStamp.pdf',
    },
  });

  const qdEligibilityAsset = await upsertStoredAssetForSeed({
    supabase,
    bucket: meta.qd_du_dieu_kien.bucket,
    bucketEnum: meta.qd_du_dieu_kien.bucketEnum,
    sharedObjectKey: meta.qd_du_dieu_kien.objectKey,
    targetObjectKey: meta.qd_du_dieu_kien.objectKey,
    originalName: 'QD_DuDieuKienBaoVe_Signed.pdf',
    extension: 'pdf',
    mime: meta.qd_du_dieu_kien.mime,
    sizeBytes: meta.qd_du_dieu_kien.sizeBytes,
    sha256: meta.qd_du_dieu_kien.sha256,
    documentType: 'COUNCIL_DOCUMENT',
    ownerUserId: directorUser.id,
    uploadedById: directorUser.id,
    semesterId: semester.id,
  });

  const qdCouncilAsset = await upsertStoredAssetForSeed({
    supabase,
    bucket: meta.qd_thanh_lap.bucket,
    bucketEnum: meta.qd_thanh_lap.bucketEnum,
    sharedObjectKey: meta.qd_thanh_lap.objectKey,
    targetObjectKey: meta.qd_thanh_lap.objectKey,
    originalName: 'QD_ThanhLapHoiDong_Signed.pdf',
    extension: 'pdf',
    mime: meta.qd_thanh_lap.mime,
    sizeBytes: meta.qd_thanh_lap.sizeBytes,
    sha256: meta.qd_thanh_lap.sha256,
    documentType: 'COUNCIL_DOCUMENT',
    ownerUserId: directorUser.id,
    uploadedById: directorUser.id,
    semesterId: semester.id,
  });

  const eligibilitySnapshot = {
    kind: 'DEFENSE_ELIGIBILITY',
    semesterCode: semester.code,
    semesterName: semester.name,
    totalStudents: registrations.length,
    students: registrations.map((r, idx) => ({
      stt: idx + 1,
      registrationId: r.id,
      studentCode: r.student?.code || '—',
      fullName: r.student?.fullName || '—',
      className: r.student?.studentProfile?.className || '—',
      department: r.topic?.mentor?.department || r.student?.studentProfile?.major || '—',
      topicTitle: r.adjustedTitle || r.topic?.title || '—',
      mentorName: r.topic?.mentor?.fullName || '—',
      bm04Decision: r.bm04Evaluation?.conclusion || 'AGREED_FOR_DEFENSE',
    })),
  };

  const eligibilitySignedAt = vnDate('2026-12-23T09:00:00');
  await prisma.administrativeDecision.upsert({
    where: { decisionNumber: '001/QĐ-ĐKBV-2026' },
    update: {
      semesterId: semester.id,
      decisionType: 'DEFENSE_ELIGIBILITY',
      title: 'Quyết định về việc công nhận danh sách sinh viên đủ điều kiện bảo vệ Đồ án tốt nghiệp HK1 (2026-2027)',
      signedDate: eligibilitySignedAt,
      signerName: 'TS. Đoàn Ngọc Xuân',
      signerTitle: 'HIỆU TRƯỞNG',
      bodySnapshot: eligibilitySnapshot,
      status: 'ISSUED',
      issuedById: directorUser.id,
      signedPdfAssetId: qdEligibilityAsset.id,
      signedPdfUploadedAt: eligibilitySignedAt,
    },
    create: {
      semesterId: semester.id,
      councilId: null,
      decisionType: 'DEFENSE_ELIGIBILITY',
      decisionNumber: '001/QĐ-ĐKBV-2026',
      title: 'Quyết định về việc công nhận danh sách sinh viên đủ điều kiện bảo vệ Đồ án tốt nghiệp HK1 (2026-2027)',
      signedDate: eligibilitySignedAt,
      signerName: 'TS. Đoàn Ngọc Xuân',
      signerTitle: 'HIỆU TRƯỞNG',
      preambleText: 'Căn cứ Quy chế đào tạo đại học và Phiếu nhận xét của Giảng viên hướng dẫn đợt ĐATN HK1 (2026-2027);',
      bodySnapshot: eligibilitySnapshot,
      status: 'ISSUED',
      issuedById: directorUser.id,
      signedPdfAssetId: qdEligibilityAsset.id,
      signedPdfUploadedAt: eligibilitySignedAt,
    },
  });

  const sortedCouncils = [...allCouncils].sort((a, b) => {
    const aOrder = a.councilType === 'DEFENSE_COUNCIL' ? 0 : 1;
    const bOrder = b.councilType === 'DEFENSE_COUNCIL' ? 0 : 1;
    if (aOrder !== bOrder) return aOrder - bOrder;
    return a.name.localeCompare(b.name, 'vi');
  });

  for (let idx = 0; idx < sortedCouncils.length; idx += 1) {
    const council = sortedCouncils[idx];
    const seqNum = String(idx + 2).padStart(3, '0');
    const decisionNumber = `${seqNum}/QĐ-VCN-2026`;
    const isDefense = council.councilType === 'DEFENSE_COUNCIL';
    const signedAt = isDefense ? vnDate('2026-12-24T09:00:00') : vnDate('2026-08-18T09:00:00');
    const assignedRegs = isDefense
      ? registrations.filter((r) => r.defenseCouncilId === council.id)
      : registrations.filter((r) => r.outlineCouncilId === council.id);

    const councilSnapshot = {
      kind: 'COUNCIL_ESTABLISHMENT',
      semesterCode: semester.code,
      semesterName: semester.name,
      councilName: council.name,
      councilType: council.councilType,
      room: council.location || null,
      location: council.location || null,
      defenseDate: council.defenseDate || null,
      members: (council.members || []).map((m, mIdx) => ({
        stt: mIdx + 1,
        lecturerId: m.lecturerId,
        fullName: m.lecturer?.fullName || '—',
        code: m.lecturer?.code || '—',
        academicTitle: m.lecturer?.academicTitle || null,
        department: m.lecturer?.department || null,
        roleInCouncil: m.roleInCouncil,
      })),
      studentCount: assignedRegs.length,
      students: assignedRegs.map((r, sIdx) => ({
        stt: sIdx + 1,
        registrationId: r.id,
        studentCode: r.student?.code || '—',
        studentName: r.student?.fullName || '—',
        topicTitle: r.adjustedTitle || r.topic?.title || '—',
        mentorName: r.topic?.mentor?.fullName || '—',
      })),
    };

    const title = isDefense
      ? `Quyết định thành lập ${council.name} chấm bảo vệ Đồ án tốt nghiệp HK1 (2026-2027)`
      : `Quyết định thành lập ${council.name} xét duyệt đề cương Đồ án tốt nghiệp HK1 (2026-2027)`;

    await prisma.administrativeDecision.upsert({
      where: { decisionNumber },
      update: {
        semesterId: semester.id,
        councilId: council.id,
        decisionType: 'COUNCIL_ESTABLISHMENT',
        title,
        signedDate: signedAt,
        signerName: 'TS. Đoàn Ngọc Xuân',
        signerTitle: 'HIỆU TRƯỞNG',
        bodySnapshot: councilSnapshot,
        status: 'ISSUED',
        issuedById: directorUser.id,
        signedPdfAssetId: qdCouncilAsset.id,
        signedPdfUploadedAt: signedAt,
      },
      create: {
        semesterId: semester.id,
        councilId: council.id,
        decisionType: 'COUNCIL_ESTABLISHMENT',
        decisionNumber,
        title,
        signedDate: signedAt,
        signerName: 'TS. Đoàn Ngọc Xuân',
        signerTitle: 'HIỆU TRƯỞNG',
        preambleText: 'Căn cứ Quy chế đào tạo đại học và kế hoạch tổ chức Đồ án tốt nghiệp Viện Công nghệ Số;',
        bodySnapshot: councilSnapshot,
        status: 'ISSUED',
        issuedById: directorUser.id,
        signedPdfAssetId: qdCouncilAsset.id,
        signedPdfUploadedAt: signedAt,
      },
    });
  }

  console.log(`[supplement] Seeded 1 TopicAssignmentDecision PDF & ${1 + sortedCouncils.length} AdministrativeDecisions.`);
}

async function runDemoReadinessSupplement() {
  const semester = await prisma.semester.findUnique({ where: { code: 'DATN-HK1-2026-27' } });
  if (!semester) {
    throw new Error('Semester DATN-HK1-2026-27 not found. Run seedDefenseCouncils12.js first.');
  }

  const policy = await prisma.periodWorkflowPolicyVersion.findUnique({
    where: { id: semester.lockedPolicyVersionId },
  });
  const adminUser = await prisma.user.findFirst({ where: { role: 'ADMIN' }, orderBy: { id: 'asc' } });
  const directorGroup = await prisma.permissionGroup.findUnique({
    where: { code: 'GIAM_DOC_CHUONG_TRINH' },
    include: { users: { include: { user: true } } },
  });
  const directorUser = directorGroup?.users?.[0]?.user || adminUser;

  const defenseCouncils = await prisma.council.findMany({
    where: { semesterId: semester.id, councilType: 'DEFENSE_COUNCIL' },
    include: {
      members: {
        include: {
          lecturer: { select: { id: true, fullName: true } },
        },
      },
    },
    orderBy: { name: 'asc' },
  });

  const registrations = await prisma.topicRegistration.findMany({
    where: { semesterId: semester.id },
    include: {
      student: {
        select: {
          id: true,
          code: true,
          fullName: true,
          studentProfile: { select: { className: true, major: true } },
        },
      },
      topic: {
        select: {
          id: true,
          title: true,
          mentorId: true,
          projectCatalogId: true,
          mentor: { select: { id: true, fullName: true, department: true } },
        },
      },
      bm03Record: { select: { id: true, finalPdfFileUrl: true } },
      bm04Evaluation: { select: { id: true, advisorScore: true, conclusion: true, isLocked: true, finalPdfFileUrl: true } },
      defenseResult: { select: { id: true, scoreLocked: true, defenseMinutes: true } },
    },
    orderBy: [{ defenseCouncilId: 'asc' }, { defenseSequenceNo: 'asc' }],
  });

  await seedBM01Phase(semester, policy, defenseCouncils, registrations);
  await seedDefenseScoresBeforeLiveDemo(semester, defenseCouncils, registrations);

  const allCouncils = await prisma.council.findMany({
    where: { semesterId: semester.id },
    include: {
      members: {
        where: { isActive: true },
        include: {
          lecturer: { select: { id: true, fullName: true, code: true, academicTitle: true, department: true } },
        },
        orderBy: { id: 'asc' },
      },
    },
    orderBy: { id: 'asc' },
  });

  const refreshedRegistrations = await prisma.topicRegistration.findMany({
    where: { semesterId: semester.id },
    include: {
      student: {
        select: {
          id: true,
          code: true,
          fullName: true,
          studentProfile: { select: { className: true, major: true } },
        },
      },
      topic: {
        select: {
          id: true,
          title: true,
          mentorId: true,
          projectCatalogId: true,
          mentor: { select: { id: true, fullName: true, department: true } },
        },
      },
      bm03Record: { select: { id: true, finalPdfFileUrl: true } },
      bm04Evaluation: { select: { id: true, advisorScore: true, conclusion: true, isLocked: true, finalPdfFileUrl: true } },
    },
    orderBy: { id: 'asc' },
  });

  const storageCtx = await seedSharedStorageAndArchives(semester, refreshedRegistrations, adminUser);
  await seedDecisions(semester, allCouncils, refreshedRegistrations, directorUser, storageCtx);

  await seedPublicPortal(adminUser);
  await seedNotifications(defenseCouncils, refreshedRegistrations, directorUser);
}

if (require.main === module) {
  runDemoReadinessSupplement()
    .then(async () => {
      console.log('[supplement] Completed successfully!');
      await prisma.$disconnect();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[supplement] FAILED:', err);
      await prisma.$disconnect();
      process.exit(1);
    });
}

module.exports = { runDemoReadinessSupplement, LIVE_DEMO_STUDENT_MSSV };
