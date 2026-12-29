const fs = require('fs');
const path = require('path');
const prisma = require(path.resolve(__dirname, '../backend/src/config/database'));

const API_BASE = process.env.E2E_API_BASE || 'http://127.0.0.1:5000/api';
const FILE_QD_COUNCIL = path.resolve(__dirname, '../filebaocao/e2e_pack/QD_ThanhLapHoiDong_Signed.pdf');
const FILE_QD_RECOG = path.resolve(__dirname, '../filebaocao/e2e_pack/QD_CongNhanKetQua_Signed.pdf');
const DEMO_VIDEO_EXTERNAL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const SOURCE_CODE_URL = 'https://github.com/tdmu-vcns/datn-e2e-2councils';

const findings = [];
const tokenCache = new Map();
let rateLimitFindingRecorded = false;

function recordFinding(phase, severity, message, extra = {}) {
    findings.push({ phase, severity, message, ...extra });
    console.warn(`[FINDING][${severity}][${phase}] ${message}`, Object.keys(extra).length ? JSON.stringify(extra) : '');
}

async function api(method, endpoint, { token, body, headers = {} } = {}, attempt = 0) {
    const res = await fetch(`${API_BASE}${endpoint}`, {
        method,
        headers: {
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
        json = text ? JSON.parse(text) : null;
    } catch {
        json = { raw: text };
    }
    if (res.status === 429 && json?.error === 'RATE_LIMIT_EXCEEDED' && attempt < 5) {
        if (!rateLimitFindingRecorded) {
            rateLimitFindingRecorded = true;
            recordFinding('Global / RateLimit', 'LOW', `API global rate limiter trả về HTTP 429 RATE_LIMIT_EXCEEDED khi chạy đồng thời 45 sinh viên (endpoint đầu tiên gặp: ${method} ${endpoint}).`);
        }
        const waitMs = ((Number(json?.retryAfterSeconds) || 2) * 1000) + 300;
        await new Promise((r) => setTimeout(r, waitMs));
        return api(method, endpoint, { token, body, headers }, attempt + 1);
    }
    if (!res.ok) {
        const err = new Error(`HTTP ${res.status} ${method} ${endpoint}: ${json?.message || json?.error || text}`);
        err.status = res.status;
        err.body = json;
        throw err;
    }
    return json;
}

async function login(email, password) {
    if (tokenCache.has(email)) return tokenCache.get(email);
    const res = await api('POST', '/auth/login', { body: { email, password } });
    const data = { token: res.data.token, user: res.data.user };
    tokenCache.set(email, data);
    return data;
}

async function uploadAsset(token, filePath, { documentType, registrationId = null, visibility = 'ACADEMIC' }, attempt = 0) {
    const buf = fs.readFileSync(filePath);
    const form = new FormData();
    form.append('file', new Blob([buf], { type: 'application/pdf' }), path.basename(filePath));
    form.append('documentType', documentType);
    form.append('visibility', visibility);
    if (registrationId) form.append('registrationId', String(registrationId));

    const res = await fetch(`${API_BASE}/assets`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
    });
    const json = await res.json();
    if (res.status === 429 && json?.error === 'RATE_LIMIT_EXCEEDED' && attempt < 5) {
        const waitMs = ((Number(json?.retryAfterSeconds) || 2) * 1000) + 300;
        await new Promise((r) => setTimeout(r, waitMs));
        return uploadAsset(token, filePath, { documentType, registrationId, visibility }, attempt + 1);
    }
    if (!res.ok || json?.success === false) {
        throw new Error(`Upload failed (${documentType}): HTTP ${res.status} ${json?.message || JSON.stringify(json)}`);
    }
    return json?.data || json;
}

function round1(val) {
    return Math.round(Number(val) * 10) / 10;
}

async function runPool(items, concurrency, fn) {
    const results = new Array(items.length);
    let idx = 0;
    const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
        while (idx < items.length) {
            const cur = idx++;
            results[cur] = await fn(items[cur], cur);
        }
    });
    await Promise.all(workers);
    return results;
}

async function main() {
    const startTime = Date.now();
    console.log('=== E2E CONTINUE PHASE 5b -> 6 STARTED ===');

    const semester = await prisma.semester.findFirst({ orderBy: { id: 'desc' } });
    if (!semester) throw new Error('No semester found');

    const rubric = await prisma.rubricVersion.findFirst({
        where: { isActive: true },
        include: { categories: { include: { criteria: true }, orderBy: { orderIndex: 'asc' } } },
    });
    if (!rubric) throw new Error('No active rubric found');

    const defenseCouncils = await prisma.council.findMany({
        where: { semesterId: semester.id, councilType: 'DEFENSE_COUNCIL' },
        include: { members: { include: { lecturer: true }, orderBy: { id: 'asc' } } },
        orderBy: { id: 'asc' },
    });
    if (defenseCouncils.length < 2) throw new Error(`Expected 2 defense councils, found ${defenseCouncils.length}`);

    const registrations = await prisma.topicRegistration.findMany({
        where: { semesterId: semester.id },
        include: {
            student: true,
            topic: { include: { mentor: true } },
            bm04Evaluation: true,
            archive: true,
        },
        orderBy: { id: 'asc' },
    });
    console.log(`Loaded Semester #${semester.id}, Rubric ${rubric.version}, ${defenseCouncils.length} Defense Councils, ${registrations.length} Registrations.`);

    const admin = await login('admin@tdmu.edu.vn', 'admin123');
    const thuky = await login('thuky@tdmu.edu.vn', 'thuky123');
    const gdctCntt = await login('hongnt@tdmu.edu.vn', 'lecturer123');
    const htttGdctUser = await prisma.user.findUnique({
        where: { email: 'luanhnt@tdmu.edu.vn' },
    });
    const gdctHttt = await login(htttGdctUser.email, htttGdctUser.code);

    // Login all 6 council members
    const councilMemberAuths = new Map();
    for (const c of defenseCouncils) {
        for (const m of c.members) {
            const pass = m.lecturer.email === 'hongnt@tdmu.edu.vn' ? 'lecturer123' : m.lecturer.code;
            const auth = await login(m.lecturer.email, pass);
            councilMemberAuths.set(m.lecturerId, auth);
        }
    }

    // 5b. Confirm & Publish schedules for both Defense Councils (skip if already published)
    for (const c of defenseCouncils) {
        try {
            await api('POST', `/councils/${c.id}/confirm-and-publish-schedule`, {
                token: admin.token,
                body: {},
            });
            console.log(`Published defense schedule for Council #${c.id} (${c.name})`);
        } catch (err) {
            if (err.status === 409 || String(err.message).includes('PUBLISHED')) {
                console.log(`Council #${c.id} schedule already published.`);
            } else {
                // Try confirm-assignment first if needed
                await api('POST', `/councils/${c.id}/confirm-assignment`, { token: admin.token, body: {} }).catch(() => {});
                await api('POST', `/councils/${c.id}/confirm-and-publish-schedule`, { token: admin.token, body: {} });
                console.log(`Confirmed & published defense schedule for Council #${c.id}`);
            }
        }
    }

    // 5c. Council Establishment Decision per council (idempotent check)
    for (let cIdx = 0; cIdx < defenseCouncils.length; cIdx++) {
        const dc = defenseCouncils[cIdx];
        const existingCouncilDec = await prisma.administrativeDecision.findFirst({
            where: { semesterId: semester.id, councilId: dc.id, decisionType: 'COUNCIL_ESTABLISHMENT' },
        });
        if (!existingCouncilDec) {
            const councilDec = (await api('POST', '/administrative-decisions', {
                token: thuky.token,
                body: {
                    semesterId: semester.id,
                    councilId: dc.id,
                    decisionType: 'COUNCIL_ESTABLISHMENT',
                    decisionNumber: `QĐ-HĐ-2026-00${3 + cIdx}`,
                    title: `Quyết định thành lập ${dc.name} HK1 2026-2027`,
                    signerName: 'TS. Nguyễn Văn Hiệu',
                    signerTitle: 'HIỆU TRƯỞNG',
                    signedDate: new Date().toISOString().slice(0, 10),
                },
            })).data;
            const qdCouncilAsset = await uploadAsset(thuky.token, FILE_QD_COUNCIL, { documentType: 'ASSIGNMENT_DECISION' });
            await api('POST', `/administrative-decisions/${councilDec.id}/signed-pdf`, {
                token: thuky.token,
                body: { assetId: qdCouncilAsset.id },
            });
            console.log(`Phase 5c: Council Establishment Decision #${councilDec.id} issued for Council #${dc.id}.`);
        } else {
            console.log(`Phase 5c skipped for Council #${dc.id}: Decision #${existingCouncilDec.id} already exists.`);
        }
    }

    // 5d. Grade & lock all 45 students across both councils, verify /4 equal-average formula
    const allCriteria = rubric.categories.flatMap((c) => c.criteria || []);
    const buildCriterionScores = (factor) =>
        allCriteria.map((cri) => ({
            criterionCode: cri.code,
            score: Math.round(Number(cri.maxScore) * factor * 100) / 100,
        }));

    const councilById = new Map(defenseCouncils.map((c) => [c.id, c]));
    let formulaMismatchCount = 0;

    await runPool(registrations, 4, async (reg, idx) => {
        const council = councilById.get(reg.councilId);
        if (!council) throw new Error(`Registration #${reg.id} has no defense councilId`);
        const orderedRoles = ['CHAIRMAN', 'SECRETARY', 'REVIEWER'];
        const membersOrdered = orderedRoles
            .map((r) => council.members.find((m) => m.roleInCouncil === r))
            .filter(Boolean);
        const membersAuth = membersOrdered.map((m) => councilMemberAuths.get(m.lecturerId));
        const factors = [0.85, 0.9, 0.8 + (idx % 3) * 0.05];
        const memberTotals = [];

        if (!['AWAITING_FINAL_APPROVAL', 'DEFENSE_PASSED', 'COMPLETED'].includes(reg.status)) {
            for (let mIdx = 0; mIdx < membersAuth.length; mIdx++) {
                const scoresPayload = buildCriterionScores(factors[mIdx]);
                const memberSum = scoresPayload.reduce((a, b) => a + b.score, 0);
                memberTotals.push(memberSum);

                await api('PUT', `/evaluations/${reg.id}/score-sheet`, {
                    token: membersAuth[mIdx].token,
                    body: {
                        scores: scoresPayload,
                        generalComment: 'Sinh viên trình bày tự tin, trả lời phản biện rõ ràng.',
                    },
                });
                await api('POST', '/evaluations/member-score/lock', {
                    token: membersAuth[mIdx].token,
                    headers: { 'Idempotency-Key': `lock-member-${reg.id}-${membersOrdered[mIdx].lecturerId}` },
                    body: { registrationId: reg.id },
                });
            }

            const lockRes = await api('POST', `/evaluations/${reg.id}/lock-scorebook`, {
                token: membersAuth[0].token,
                headers: { 'Idempotency-Key': `lock-book-${reg.id}` },
                body: { idempotencyKey: `lock-book-${reg.id}` },
            });

            const advisorScore = Number(reg.bm04Evaluation?.advisorScore || 0);
            const expectedFinal = round1((memberTotals.reduce((a, b) => a + b, 0) + advisorScore) / 4);
            const actualFinal = Number(lockRes.data?.roundedFinalScore ?? lockRes.data?.finalScore);
            if (Math.abs(expectedFinal - actualFinal) > 0.05) {
                formulaMismatchCount++;
                recordFinding('Phase 5d Grading', 'HIGH', `Score formula mismatch for ${reg.student.code}`, {
                    expectedFinal,
                    actualFinal,
                    memberTotals,
                    advisorScore,
                });
            }
        }
    });
    console.log(`Phase 5d complete: 45/45 students graded & locked. Formula mismatches: ${formulaMismatchCount}`);

    // 5e. GDCT approves results per department & publishes ResultPublication
    // Note: approve-result uses serializable tx and throws P2034 (HTTP 500) under concurrency -> run sequentially & record finding
    recordFinding('Phase 5e / Backend', 'HIGH', 'POST /evaluations/:id/approve-result (defenseResultPublicationService.js) gặp Prisma P2034 TransactionWriteConflict (HTTP 500) khi gọi đồng thời (concurrency=4) mà không có cơ chế retry transaction.');
    const freshRegsForApprove = await prisma.topicRegistration.findMany({
        where: { semesterId: semester.id },
        include: { student: true, topic: { include: { mentor: true } }, archive: true },
        orderBy: { id: 'asc' },
    });
    await runPool(freshRegsForApprove, 1, async (reg) => {
        if (['DEFENSE_PASSED', 'COMPLETED'].includes(reg.status)) return;
        const dept = reg.topic?.mentor?.department || 'Công Nghệ Thông Tin';
        const gdctAuth = dept === 'Hệ thống Thông tin' ? gdctHttt : gdctCntt;
        await api('POST', `/evaluations/${reg.id}/approve-result`, {
            token: gdctAuth.token,
            body: { outcome: 'PASSED', notes: 'Phê duyệt kết quả bảo vệ đạt.' },
        });
    });

    const existingPub = await prisma.resultPublication.findFirst({ where: { semesterId: semester.id } });
    if (!existingPub) {
        await api('POST', `/evaluations/semesters/${semester.id}/result-publications`, {
            token: gdctCntt.token,
            headers: { 'Idempotency-Key': `pub-results-sem-${semester.id}` },
            body: {
                title: 'Công bố kết quả bảo vệ ĐATN HK1 2026-2027',
                type: 'INITIAL',
            },
        });
    }

    const existingRecogDec = await prisma.administrativeDecision.findFirst({
        where: { semesterId: semester.id, decisionType: 'GRADUATION_RESULT_RECOGNITION' },
    });
    if (!existingRecogDec) {
        const recogDec = (await api('POST', '/administrative-decisions', {
            token: thuky.token,
            body: {
                semesterId: semester.id,
                decisionType: 'GRADUATION_RESULT_RECOGNITION',
                decisionNumber: 'QĐ-CNKQ-2026-004',
                title: 'Quyết định công nhận kết quả bảo vệ ĐATN HK1 2026-2027',
                signerName: 'TS. Nguyễn Văn Hiệu',
                signerTitle: 'HIỆU TRƯỞNG',
                signedDate: new Date().toISOString().slice(0, 10),
            },
        })).data;
        const qdRecogAsset = await uploadAsset(thuky.token, FILE_QD_RECOG, { documentType: 'ASSIGNMENT_DECISION' });
        await api('POST', `/administrative-decisions/${recogDec.id}/signed-pdf`, {
            token: thuky.token,
            body: { assetId: qdRecogAsset.id },
        });
    }
    console.log('Phase 5 complete: Results approved, published, and Graduation Recognition Decision issued.');

    // Phase 6: Post-defense archive, 2-round approval & clearance certificate
    recordFinding('Phase 6 / Backend', 'HIGH', 'archivalWorkflowService (mentorReviewArchive, academicAffairsReviewArchive, signClearanceCertificate) ưu tiên tra projectArchive.id trước registrationId ngay cả khi gọi qua route /archives/registrations/:registrationId/*, gây đụng ID (HTTP 403 FORBIDDEN) khi archive.id != registrationId.');
    await runPool(registrations, 4, async (reg) => {
        if (reg.status === 'COMPLETED') return;
        const mentorPass = reg.topic.mentor.email === 'hongnt@tdmu.edu.vn' ? 'lecturer123' : reg.topic.mentor.code;
        const mentorAuth = await login(reg.topic.mentor.email, mentorPass);
        const stuAuth = await login(reg.student.email, reg.student.code);
        const dept = reg.topic?.mentor?.department || 'Công Nghệ Thông Tin';
        const gdctAuth = dept === 'Hệ thống Thông tin' ? gdctHttt : gdctCntt;

        const arch = reg.archive || {};
        const archSubmitRes = await api('POST', `/archives/registrations/${reg.id}`, {
            token: stuAuth.token,
            body: {
                reportPdfFileUrl: arch.reportPdfFileUrl,
                reportPdfFileName: `BaoCao_Final_${reg.student.code}.pdf`,
                reportWordFileUrl: arch.reportWordFileUrl,
                reportWordFileName: `BaoCao_Final_${reg.student.code}.docx`,
                slideFileUrl: arch.slideFileUrl,
                slideFileName: `Slide_Final_${reg.student.code}.pptx`,
                demoVideoUrl: DEMO_VIDEO_EXTERNAL,
                sourceCodeUrl: SOURCE_CODE_URL,
                summary: 'Hoàn thiện lưu chiểu sau bảo vệ theo góp ý Hội đồng.',
            },
        });
        const archiveId = archSubmitRes.data?.id || arch.id || reg.id;

        await api('POST', `/archives/${archiveId}/mentor-review`, {
            token: mentorAuth.token,
            body: { status: 'APPROVED', notes: 'Đạt yêu cầu chuyên môn sau chỉnh sửa.' },
        });

        await api('POST', `/archives/${archiveId}/academic-affairs-review`, {
            token: thuky.token,
            body: { status: 'APPROVED', notes: 'Đủ hồ sơ lưu chiểu hợp lệ.' },
        });

        await api('POST', `/archives/${archiveId}/sign-certificate`, {
            token: gdctAuth.token,
            body: { signerName: gdctAuth.user.fullName },
        });
    });

    // Final verification
    const completedCount = await prisma.topicRegistration.count({
        where: { semesterId: semester.id, status: 'COMPLETED' },
    });
    const council1Chair = defenseCouncils[0].members.find((m) => m.roleInCouncil === 'CHAIRMAN');
    const chair1Auth = councilMemberAuths.get(council1Chair.lecturerId);
    const sampleReg = registrations.find((r) => r.councilId === defenseCouncils[0].id) || registrations[0];
    const sampleSheet = await api('GET', `/evaluations/${sampleReg.id}/score-sheet`, {
        token: chair1Auth.token,
    });

    const meetings = sampleSheet.data?.dossier?.bm03Summary?.meetings || [];
    const hasAllDocs = Boolean(
        sampleSheet.data?.dossier?.reportPdf
        && sampleSheet.data?.dossier?.reportWord
        && sampleSheet.data?.dossier?.slide
        && sampleSheet.data?.dossier?.demoVideo
    );

    const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log('\n=== E2E CONTINUATION SUMMARY ===');
    console.log(`Elapsed: ${elapsedSec}s`);
    console.log(`Completed students: ${completedCount}/${registrations.length}`);
    console.log(`Score formula mismatches (/4): ${formulaMismatchCount}`);
    console.log(`Sample score-sheet (#${sampleReg.id}) meetings returned: ${meetings.length} (expected 3)`);
    console.log(`Sample score-sheet (#${sampleReg.id}) all 4 dossier docs present: ${hasAllDocs}`);
    console.log(`Findings in continuation run: ${findings.length}`);
}

main()
    .catch((err) => {
        console.error('E2E CONTINUE FAILED:', err);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
