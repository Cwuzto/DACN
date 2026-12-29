'use strict';

require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });

const fs = require('fs');
const path = require('path');
const prisma = require('../../src/config/database');

const MANIFEST_PATH = path.resolve(__dirname, '.generated/shared-storage-manifest.json');

function assert(cond, msg) {
    if (!cond) {
        throw new Error(`[VERIFY FAIL] ${msg}`);
    }
}

async function verifyPre() {
    assert(fs.existsSync(MANIFEST_PATH), 'Thiếu shared-storage-manifest.json. Hãy chạy npm run e2e:storage:sync trước.');
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    const videoRes = await fetch(manifest.publicVideoUrl, { method: 'HEAD' });
    assert(videoRes.ok, `Public video URL không truy cập được (${videoRes.status}): ${manifest.publicVideoUrl}`);

    const semester = await prisma.semester.findFirst({
        where: { code: 'DATN-HK1-2026-27' },
        include: { lockedDefenseRubricVersion: true },
    });
    assert(semester, 'Không tìm thấy học kỳ DATN-HK1-2026-27');
    assert(semester.status === 'ONGOING', `Học kỳ phải ở ONGOING, hiện tại: ${semester.status}`);
    assert(semester.lockedDefenseRubricVersionId && semester.lockedDefenseRubricVersion?.lockedAt, 'Học kỳ chưa khóa Rubric chấm bảo vệ');
    assert(Math.abs(Number(semester.lockedDefenseRubricVersion.totalMaxScore) - 10.0) < 0.001, 'Tổng điểm Rubric phải bằng 10.0');

    const registrations = await prisma.topicRegistration.findMany({
        where: { semesterId: semester.id },
        include: {
            student: { select: { id: true, code: true, fullName: true } },
            bm03Record: { include: { finalPdfAsset: true } },
            bm04Evaluation: { include: { finalPdfAsset: true } },
            archive: true,
            documentVersions: true,
        },
    });
    assert(registrations.length === 45, `Kỳ vọng 45 SV trong DATN-HK1-2026-27, hiện có ${registrations.length}`);

    const tgb = registrations.find((r) => r.student?.code === '2224802010927');
    assert(tgb, 'Không tìm thấy Tạ Gia Bảo (2224802010927)');
    assert(tgb.status === 'BM03_PASSED', `Tạ Gia Bảo phải ở BM03_PASSED trước E2E, hiện tại: ${tgb.status}`);
    assert(!tgb.defenseCouncilId, 'Tạ Gia Bảo phải chưa gắn Hội đồng bảo vệ trước E2E');
    assert(!tgb.bm04Evaluation, 'Tạ Gia Bảo phải chưa có BM04Evaluation trước E2E');
    assert(!tgb.archive, 'Tạ Gia Bảo phải chưa có ProjectArchive trước E2E');
    assert(tgb.bm03Record?.finalPdfAssetId && tgb.bm03Record?.finalPdfAsset?.status === 'ACTIVE', 'Tạ Gia Bảo thiếu BM03 StoredAsset thật');

    let missingAssetsCount = 0;
    for (const r of registrations) {
        if (!r.bm03Record?.finalPdfAssetId || r.bm03Record?.finalPdfAsset?.status !== 'ACTIVE') {
            missingAssetsCount += 1;
        }
        if (r.id === tgb.id) continue;
        assert(r.bm04Evaluation?.isLocked, `SV ${r.student?.code} thiếu BM04 khóa`);
        assert(r.archive?.reportPdfFileUrl && r.archive?.reportWordFileUrl, `SV ${r.student?.code} thiếu Pre-Defense archive URL`);
        const docTypes = new Set((r.documentVersions || []).map((d) => d.documentType));
        assert(docTypes.has('REPORT_PDF') && docTypes.has('REPORT_WORD'), `SV ${r.student?.code} thiếu DefenseDocumentVersion PDF/Word`);
    }
    assert(missingAssetsCount === 0, `Có ${missingAssetsCount} SV thiếu BM03 StoredAsset`);

    const council2 = await prisma.council.findFirst({
        where: { semesterId: semester.id, name: 'Hội đồng bảo vệ 02' },
        include: { members: { where: { isActive: true } } },
    });
    assert(council2, 'Không tìm thấy Hội đồng bảo vệ 02');
    assert(council2.members.length === 3, `HĐ 02 phải có 3 thành viên, hiện có ${council2.members.length}`);
    assert(!council2.schedulePublishedAt, 'HĐ 02 phải có schedulePublishedAt = null trước E2E');
    assert(!council2.scoreBookLocked, 'HĐ 02 phải có scoreBookLocked = false trước E2E');

    console.log(JSON.stringify({
        stage: 'pre',
        status: 'PASS',
        totalStudents: registrations.length,
        tgbStatus: tgb.status,
        bm03AssetReady: '45/45',
        other44PreDefenseReady: '44/44',
        council2Ready: true,
        publicVideoUrlReachable: true,
    }, null, 2));
}

async function verifyPost() {
    const tgb = await prisma.topicRegistration.findFirst({
        where: {
            student: { code: '2224802010927' },
            semester: { code: 'DATN-HK1-2026-27' },
        },
        include: {
            student: { select: { code: true, fullName: true } },
            bm03Record: true,
            bm04Evaluation: true,
            defenseCouncil: true,
            memberScores: { where: { isEffective: true } },
            defenseResult: true,
            defenseResultApprovals: { where: { isEffective: true } },
            resultPublicationItems: true,
            archive: { include: { certificatePdfAsset: true } },
            documentVersions: true,
        },
    });

    assert(tgb, 'Không tìm thấy Tạ Gia Bảo (2224802010927)');
    assert(tgb.status === 'COMPLETED', `Kỳ vọng Tạ Gia Bảo đạt COMPLETED sau E2E, hiện tại: ${tgb.status}`);
    assert(tgb.bm04Evaluation?.isLocked, 'Thiếu BM04 đã khóa');
    assert(tgb.bm04Evaluation?.advisorScore !== null && tgb.bm04Evaluation?.advisorScore !== undefined, 'Thiếu advisorScore trên BM04');
    assert(tgb.defenseCouncil?.name === 'Hội đồng bảo vệ 02', 'Tạ Gia Bảo phải thuộc Hội đồng bảo vệ 02');
    assert(tgb.defenseCouncil?.scoreBookLocked === true, 'Hội đồng bảo vệ 02 phải được khóa sổ (scoreBookLocked = true)');
    assert(tgb.memberScores.length === 3 && tgb.memberScores.every((s) => s.scoreLocked), `Kỳ vọng 3/3 phiếu chấm đã khóa, hiện có ${tgb.memberScores.length}`);
    assert(tgb.defenseResult?.scoreLocked, 'DefenseResult chưa khóa');

    const advisorScore = Number(tgb.bm04Evaluation.advisorScore);
    const memberSum = tgb.memberScores.reduce((s, m) => s + Number(m.finalScore), 0);
    const expectedRounded = Math.round(((memberSum + advisorScore) / (tgb.memberScores.length + 1)) * 10) / 10;
    const actualRounded = Number(tgb.defenseResult.roundedFinalScore ?? tgb.defenseResult.finalScore);
    assert(Math.abs(expectedRounded - actualRounded) < 0.05, `Điểm tổng kết không khớp công thức trung bình cộng: expected=${expectedRounded}, actual=${actualRounded}`);

    assert(tgb.defenseResultApprovals.length === 1 && tgb.defenseResultApprovals[0].outcome === 'PASSED', 'Thiếu DefenseResultApproval PASSED');
    assert(tgb.resultPublicationItems.length >= 1 && tgb.resultPublicationItems[0].outcomeSnapshot === 'PASSED', 'Thiếu ResultPublicationItem snapshot PASSED');

    assert(tgb.archive, 'Thiếu ProjectArchive');
    assert(tgb.archive.mentorReviewStatus === 'APPROVED', `GVHD chưa duyệt lưu chiểu: ${tgb.archive.mentorReviewStatus}`);
    assert(tgb.archive.academicAffairsReviewStatus === 'APPROVED', `Giáo vụ/Viện chưa duyệt lưu chiểu: ${tgb.archive.academicAffairsReviewStatus}`);
    assert(tgb.archive.certificateSignedAt && tgb.archive.certificateNumber, 'Thiếu Giấy xác nhận hoàn thành đã ký số');
    assert(tgb.archive.certificatePdfAssetId && tgb.archive.certificatePdfAsset?.status === 'ACTIVE', 'Thiếu StoredAsset PDF Giấy xác nhận');

    const docTypes = new Set(tgb.documentVersions.map((d) => d.documentType));
    for (const reqType of ['REPORT_PDF', 'REPORT_WORD', 'SLIDE_PPTX', 'DEMO_VIDEO']) {
        assert(docTypes.has(reqType), `Thiếu tài liệu lưu chiểu ${reqType}`);
    }

    console.log(JSON.stringify({
        stage: 'post',
        status: 'PASS',
        student: `${tgb.student.fullName} (${tgb.student.code})`,
        registrationStatus: tgb.status,
        advisorScore,
        councilAvg,
        finalScore: actualRounded,
        lockedMemberScores: tgb.memberScores.length,
        council2ScoreBookLocked: tgb.defenseCouncil.scoreBookLocked,
        certificateNumber: tgb.archive.certificateNumber,
        archiveDocuments: Array.from(docTypes).sort(),
    }, null, 2));
}

async function main() {
    const arg = process.argv.find((a) => a.startsWith('--stage=')) || '--stage=pre';
    const stage = arg.split('=')[1];
    if (stage === 'post') {
        await verifyPost();
    } else {
        await verifyPre();
    }
}

main()
    .catch((err) => {
        console.error(err.message || err);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });

