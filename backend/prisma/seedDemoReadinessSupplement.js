/**
 * Supplement seed script for Demo Readiness (Đợt DATN-HK1-2026-27 — Bảo vệ 30/12/2026).
 *
 * Idempotent & non-destructive supplement on top of `seedDefenseCouncils12.js`:
 * 1. BM01 (Outline Review): 2 Outline Councils (0 INV-11 conflicts), 2 PUBLISHED CouncilResultBatches,
 *    45 BM01 Submissions, 45 PASSED BM01Evaluations.
 * 2. Defense Scoring Demo State:
 *    - Pre-scores & locks 3/3 DefenseMemberScore + DefenseResult (20% GVHD + 80% Council)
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

const prisma = require('../src/config/database');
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

  let scoredCount = 0;
  let liveDemoReg = null;

  for (let i = 0; i < registrations.length; i += 1) {
    const reg = registrations[i];
    const council = councilMap.get(reg.defenseCouncilId);
    if (!council) continue;

    // Leave Tạ Gia Bảo completely unscored for live council grading demo
    if (reg.student.code === LIVE_DEMO_STUDENT_MSSV) {
      liveDemoReg = reg;
      await prisma.defenseMemberScore.deleteMany({ where: { registrationId: reg.id } });
      await prisma.defenseResult.deleteMany({ where: { registrationId: reg.id } });
      await prisma.topicRegistration.update({
        where: { id: reg.id },
        data: { status: 'AWAITING_SCORES' },
      });
      continue;
    }

    // Fast idempotent skip if already pre-scored & locked with 3 locked member scores
    if (reg.defenseResult?.scoreLocked && reg.status === 'AWAITING_FINAL_APPROVAL') {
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
    const defenseResult = await prisma.defenseResult.upsert({
      where: { registrationId: reg.id },
      create: {
        registrationId: reg.id,
        finalScore: weighted.roundedFinalScore,
        councilAverageScore: weighted.councilAverageScore,
        advisorScoreSnapshot: weighted.advisorScoreSnapshot,
        advisorWeight: 0.2,
        councilWeight: 0.8,
        rawAverageScore: weighted.rawAverageScore,
        roundedFinalScore: weighted.roundedFinalScore,
        attendanceStatus: 'PRESENT',
        rubricSnapshot,
        activeScorerCount: activeScorers.length,
        ledgerVersion: 1,
        comments: `Hội đồng thống nhất kết quả bảo vệ (GVHD 20%: ${weighted.advisorScoreSnapshot.toFixed(1)}, TB HĐ 80%: ${weighted.councilAverageScore.toFixed(2)}, Tổng kết: ${weighted.roundedFinalScore.toFixed(1)}).`,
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
        advisorWeight: 0.2,
        councilWeight: 0.8,
        rawAverageScore: weighted.rawAverageScore,
        roundedFinalScore: weighted.roundedFinalScore,
        attendanceStatus: 'PRESENT',
        rubricSnapshot,
        activeScorerCount: activeScorers.length,
        comments: `Hội đồng thống nhất kết quả bảo vệ (GVHD 20%: ${weighted.advisorScoreSnapshot.toFixed(1)}, TB HĐ 80%: ${weighted.councilAverageScore.toFixed(2)}, Tổng kết: ${weighted.roundedFinalScore.toFixed(1)}).`,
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

  // Lock Hội đồng bảo vệ 01 scorebook (24/24 done), keep Hội đồng bảo vệ 02 unlocked (20/21 done, Tạ Gia Bảo pending live demo)
  for (const council of defenseCouncils) {
    const hasLiveDemo = liveDemoReg && liveDemoReg.defenseCouncilId === council.id;
    const chairman = council.members.find((m) => m.roleInCouncil === 'CHAIRMAN');
    await prisma.council.update({
      where: { id: council.id },
      data: hasLiveDemo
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
    `[supplement] Defense scores done: ${scoredCount} students pre-scored & locked; live demo student: ${
      liveDemoReg ? `${liveDemoReg.student.code} - ${liveDemoReg.student.fullName}` : 'NOT FOUND'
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
          { title: 'Nộp & duyệt đề cương BM01', timeline: '20/07 – 18/08/2026', description: 'Bảo vệ đề cương trước Hội đồng duyệt đề cương.' },
          { title: 'Nộp BM02 & Quyết định giao đề tài', timeline: '25/08 – 10/09/2026', description: 'Ban hành Quyết định QĐ-2026/DATN-HK1 ngày 10/09/2026.' },
          { title: 'Thực hiện & theo dõi tiến độ BM03', timeline: '10/09 – 12/12/2026', description: 'Ghi nhận nhật ký hướng dẫn, đánh giá giữa kỳ và cuối kỳ.' },
          { title: 'Đánh giá GVHD (BM04) & Chốt danh sách', timeline: '12/12 – 22/12/2026', description: 'GVHD nhận xét, chấm điểm quá trình (20%) và công bố danh sách đủ điều kiện bảo vệ.' },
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
          '<p>Căn cứ kết quả xác nhận tiến độ BM03 và phiếu nhận xét của Giảng viên hướng dẫn (BM04), Viện Công nghệ Số công bố danh sách <strong>45 sinh viên</strong> đủ điều kiện bảo vệ trước Hội đồng ngày 30/12/2026.</p>',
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
      { code: 'BM01', title: 'Đề cương chi tiết Đồ án Tốt nghiệp (BM01)', description: 'Mẫu đề cương chi tiết trình Hội đồng duyệt đề cương.' },
      { code: 'BM02', title: 'Đơn đăng ký đề tài chính thức (BM02)', description: 'Mẫu đăng ký tên đề tài chính thức làm căn cứ ban hành Quyết định giao đề tài.' },
      { code: 'BM03', title: 'Phiếu theo dõi quá trình thực hiện (BM03)', description: 'Nhật ký gặp mặt hướng dẫn, đánh giá giữa kỳ và cuối kỳ của GVHD.' },
      { code: 'BM04', title: 'Phiếu nhận xét & đánh giá của GVHD (BM04)', description: 'Phiếu nhận xét, chấm điểm quá trình (20%) và đề nghị bảo vệ trước Hội đồng.' },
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
    include: { members: true },
    orderBy: { name: 'asc' },
  });

  const registrations = await prisma.topicRegistration.findMany({
    where: { semesterId: semester.id },
    include: {
      student: { select: { id: true, code: true, fullName: true } },
      topic: { select: { id: true, title: true, mentorId: true } },
      bm04Evaluation: { select: { id: true, advisorScore: true } },
      defenseResult: { select: { id: true, scoreLocked: true } },
    },
    orderBy: [{ defenseCouncilId: 'asc' }, { defenseSequenceNo: 'asc' }],
  });

  await seedBM01Phase(semester, policy, defenseCouncils, registrations);
  await seedDefenseScoresBeforeLiveDemo(semester, defenseCouncils, registrations);
  await seedPublicPortal(adminUser);
  await seedNotifications(defenseCouncils, registrations, directorUser);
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
