const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const XLSX = require(path.resolve(__dirname, '../backend/node_modules/xlsx'));
const prisma = require(path.resolve(__dirname, '../backend/src/config/database'));

const API_BASE = process.env.E2E_API_BASE || 'http://127.0.0.1:5000/api';
const LECTURER_XLSX = path.resolve(__dirname, '../filebaocao/DanhSach_GiangVien_2HoiDong.xlsx');
const STUDENT_XLSX = path.resolve(__dirname, '../filebaocao/DanhSach_SinhVien_2HoiDong.xlsx');

const FILE_BM01_PDF = path.resolve(__dirname, '../filebaocao/e2e_pack/BM01_DeCuong_2224802010927_TaGiaBao.pdf');
const FILE_REPORT_PDF = path.resolve(__dirname, '../filebaocao/e2e_pack/23_TaGiaBao_D22CNTT04_BaoCao.pdf');
const FILE_REPORT_DOCX = path.resolve(__dirname, '../filebaocao/e2e_pack/23_TaGiaBao_D22CNTT04_BaoCao.docx');
const FILE_SLIDE_PPTX = path.resolve(__dirname, '../filebaocao/e2e_pack/23_TaGiaBao_D22CNTT04_ThuyetTrinh.pptx');
const FILE_QD_TOPIC = path.resolve(__dirname, '../filebaocao/e2e_pack/QD_GiaoDeTai_Signed_RedStamp.pdf');
const FILE_QD_ELIG = path.resolve(__dirname, '../filebaocao/e2e_pack/QD_DuDieuKienBaoVe_Signed.pdf');
const FILE_QD_COUNCIL = path.resolve(__dirname, '../filebaocao/e2e_pack/QD_ThanhLapHoiDong_Signed.pdf');
const FILE_QD_RECOG = path.resolve(__dirname, '../filebaocao/e2e_pack/QD_CongNhanKetQua_Signed.pdf');

const DEMO_VIDEO_EXTERNAL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const SOURCE_CODE_URL = 'https://github.com/tdmu-vcns/datn-e2e-2councils';

const findings = [];
const tokenCache = new Map();

function recordFinding(phase, severity, message, extra = {}) {
    findings.push({ phase, severity, message, ...extra });
    console.warn(`[FINDING][${severity}][${phase}] ${message}`, Object.keys(extra).length ? JSON.stringify(extra) : '');
}

let rateLimitFindingRecorded = false;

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
    const ext = path.extname(filePath).toLowerCase();
    const mimeMap = {
        '.pdf': 'application/pdf',
        '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    };
    const form = new FormData();
    form.append('file', new Blob([buf], { type: mimeMap[ext] || 'application/octet-stream' }), path.basename(filePath));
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

function readExcelRows(filePath) {
    const wb = XLSX.readFile(filePath);
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(ws, { defval: '' });
}

function resolveDeptForMajor(major) {
    const norm = String(major || '').toLowerCase();
    if (norm.includes('hệ thống') || norm.includes('he thong') || norm.includes('phần mềm') || norm.includes('phan mem')) {
        return 'Hệ thống Thông tin';
    }
    return 'Công Nghệ Thông Tin';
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
    console.log('=== E2E FULL 2-COUNCIL REAL FLOW STARTED ===');

    // ------------------------------------------------------------------
    // PHASE 0: ADMIN & MASTER SETUP
    // ------------------------------------------------------------------
    const admin = await login('admin@tdmu.edu.vn', 'admin123');
    const gdctCntt = await login('hongnt@tdmu.edu.vn', 'lecturer123');
    const thuky = await login('thuky@tdmu.edu.vn', 'thuky123');

    const rawLecturers = readExcelRows(LECTURER_XLSX);
    const rawStudents = readExcelRows(STUDENT_XLSX);
    console.log(`Loaded Excel: ${rawLecturers.length} lecturers, ${rawStudents.length} students`);

    // Import lecturers via API
    const lecturerImportRows = rawLecturers.map((r) => ({
        code: String(r['Mã GV (*)']).trim(),
        fullName: String(r['Họ và tên (*)']).trim(),
        email: String(r['Email (*)']).trim().toLowerCase(),
        phone: String(r['Số điện thoại'] || '').trim(),
        department: String(r['Bộ môn / Khoa']).trim(),
        academicTitle: String(r['Học vị (*)']).trim(),
        expertiseAreas: String(r['Chuyên môn'] || '').split(',').map((s) => s.trim()).filter(Boolean),
        maxStudents: Number(r['SV Tối Đa (Quota)']) || 10,
    }));

    const lecImportRes = await api('POST', '/users/import-excel', {
        token: admin.token,
        body: { role: 'LECTURER', items: lecturerImportRows, onDuplicate: 'SKIP' },
    });
    console.log('Lecturer import:', JSON.stringify(lecImportRes.data?.summary || lecImportRes.message));

    // Import students via API
    const studentImportRows = rawStudents.map((r) => ({
        code: String(r['MSSV (*)']).trim(),
        fullName: String(r['Họ và tên (*)']).trim(),
        gender: String(r['Giới tính (*)']).trim(),
        dateOfBirth: String(r['Ngày sinh (*)']).trim(),
        phone: String(r['Số điện thoại (*)']).trim(),
        className: String(r['Lớp (*)']).trim(),
        email: String(r['Email (*)']).trim().toLowerCase(),
        major: String(r['Ngành (*)']).trim(),
        academicYear: String(r['Khóa'] || '').trim(),
    }));

    const stuImportRes = await api('POST', '/users/import-excel', {
        token: admin.token,
        body: { role: 'STUDENT', items: studentImportRows, onDuplicate: 'SKIP' },
    });
    console.log('Student import:', JSON.stringify(stuImportRes.data?.summary || stuImportRes.message));

    // Fetch all users
    const allLecRes = await api('GET', '/users?role=LECTURER&limit=100', { token: admin.token });
    const allStuRes = await api('GET', '/users?role=STUDENT&limit=100', { token: admin.token });
    const allLecturers = allLecRes.data?.users || allLecRes.data || [];
    const allStudents = allStuRes.data?.users || allStuRes.data || [];
    console.log(`DB now has ${allLecturers.length} lecturers (incl. hongnt, excl. thuky), ${allStudents.length} students`);

    // Appoint 2nd GDCT for Hệ thống Thông tin
    const htttCandidate = allLecturers.find(
        (l) => l.department === 'Hệ thống Thông tin' && l.academicTitle === 'TIEN_SI'
    ) || allLecturers.find((l) => l.department === 'Hệ thống Thông tin');
    if (!htttCandidate) throw new Error('No HTTT lecturer found to appoint as GDCT!');

    await api('PUT', '/users/program-directors', {
        token: admin.token,
        body: { department: 'Hệ thống Thông tin', lecturerId: htttCandidate.id },
    });
    console.log(`Appointed HTTT GDCT: ${htttCandidate.fullName} (${htttCandidate.email}, pass=${htttCandidate.code})`);
    tokenCache.delete(htttCandidate.email);
    const gdctHttt = await login(htttCandidate.email, htttCandidate.code);

    // Create or reuse Semester
    const semCode = 'DATN-HK1-2026-27';
    const existingSems = (await api('GET', '/semesters', { token: admin.token })).data || [];
    let semester = existingSems.find((s) => s.code === semCode);
    const now = new Date();
    const days = (d) => new Date(now.getTime() + d * 86400000).toISOString();
    if (!semester) {
        const semRes = await api('POST', '/semesters', {
            token: admin.token,
            body: {
                code: semCode,
                name: 'Đồ án Tốt nghiệp HK1 (2026 - 2027)',
                academicYear: '2026-2027',
                startDate: days(-30),
                endDate: days(90),
                registrationDeadline: days(15),
                outlineSubmissionDeadline: days(25),
                midtermReportDate: days(40),
                defenseDate: days(60),
                isRegistrationOpen: true,
            },
        });
        semester = semRes.data;
        console.log(`Created semester: ${semester.name} (id=${semester.id})`);
    } else {
        console.log(`Reusing semester: ${semester.name} (id=${semester.id})`);
    }

    await api('PATCH', `/semesters/${semester.id}/registration-toggle`, {
        token: admin.token,
        body: { registrationOpen: true },
    });

    // Enroll all 45 students into ProjectCatalog
    const catRes = await api('GET', '/project-enrollments/catalogs', { token: admin.token });
    const catalogs = catRes.data || [];
    const catalog = catalogs.find((c) => c.isActive) || catalogs[0];
    if (!catalog) throw new Error('No ProjectCatalog found!');

    await api('POST', '/project-enrollments/bulk-upsert', {
        token: admin.token,
        body: {
            items: allStudents.map((s) => ({
                studentId: s.id,
                semesterId: semester.id,
                projectCatalogId: catalog.id,
                status: 'ACTIVE',
                source: 'EXCEL',
            })),
        },
    });
    console.log(`Enrolled ${allStudents.length} students into catalog ${catalog.code}`);

    // Assign all academic lecturers to semester
    const academicLecturers = allLecturers.filter((l) => l.email !== 'thuky@tdmu.edu.vn');
    await api('POST', '/lecturer-assignments/bulk-upsert', {
        token: admin.token,
        body: {
            items: academicLecturers.map((l) => ({
                lecturerId: l.id,
                semesterId: semester.id,
                projectCatalogId: catalog.id,
                plannedQuota: 10,
                status: 'ACTIVE',
            })),
        },
    });
    await api('POST', '/lecturer-assignments/publish', {
        token: admin.token,
        body: { semesterId: semester.id, projectCatalogId: catalog.id },
    });
    console.log(`Assigned & published ${academicLecturers.length} lecturers to semester`);

    // Check & lock default rubric
    const rubricsRes = await api('GET', '/rubrics', { token: admin.token });
    const rubrics = Array.isArray(rubricsRes.data)
        ? rubricsRes.data
        : (rubricsRes.data?.versions || []);
    let targetRubric = rubrics.find((r) => r.isActive) || rubrics[0];
    recordFinding('Phase 0 / Security', 'MEDIUM', 'loginIpRateLimiter mặc định giới hạn 30 request / 15 phút / IP (tính cả đăng nhập thành công). Khi >30 sinh viên/giảng viên đăng nhập từ cùng IP phòng máy hoặc NAT sẽ bị chặn HTTP 429 LOGIN_IP_RATE_LIMITED (cần nâng LOGIN_IP_RATE_LIMIT_MAX=500 khi chạy E2E).');
    if (!targetRubric) {
        recordFinding('Phase 0', 'MEDIUM', 'Sau khi reset DB chỉ giữ lại 3 tài khoản gốc, hệ thống không có sẵn Rubric mặc định — Admin phải gọi POST /rubrics rồi POST /rubrics/:id/restore-default để tạo barem 4 nhóm 14 mục.');
        const created = await api('POST', '/rubrics', {
            token: admin.token,
            body: {
                version: 'v2026.1',
                title: 'Barem chấm ĐATN chuẩn (4 nhóm, 14 mục)',
                description: 'Khởi tạo từ mẫu tham chiếu chuẩn trong phiên E2E',
            },
        });
        const restored = await api('POST', `/rubrics/${created.data.id}/restore-default`, {
            token: admin.token,
            body: {},
        });
        targetRubric = restored.data;
    }
    if (!targetRubric.isActive) {
        await api('POST', `/rubrics/${targetRubric.id}/activate`, {
            token: admin.token,
            body: {},
        });
    }
    if (!targetRubric.isLocked) {
        await api('POST', `/rubrics/${targetRubric.id}/lock`, {
            token: admin.token,
            body: { semesterId: semester.id },
        });
    }
    console.log(`Using rubric ${targetRubric.version} (${targetRubric.categories?.length || '?'} groups) for semester ${semester.id}`);

    // ------------------------------------------------------------------
    // PHASE 1: TOPICS, STUDENT REGISTRATION & APPROVAL (ALL 45 STUDENTS)
    // ------------------------------------------------------------------
    // Designate 6 council members (3 for Council 1 CNTT, 3 for Council 2 HTTT)
    // and keep them WITHOUT mentored students so they are 100% COI-free for both councils!
    const cnttLecturers = academicLecturers.filter((l) => l.department === 'Công Nghệ Thông Tin');
    const htttLecturers = academicLecturers.filter((l) => l.department === 'Hệ thống Thông tin');

    const council1Members = cnttLecturers.filter((l) => l.email !== 'hongnt@tdmu.edu.vn').slice(0, 3);
    const council2Members = htttLecturers.filter((l) => l.email !== htttCandidate.email).slice(0, 3);
    const councilMemberIds = new Set([...council1Members, ...council2Members].map((m) => m.id));

    const mentorsCntt = cnttLecturers.filter((l) => !councilMemberIds.has(l.id));
    const mentorsHttt = htttLecturers.filter((l) => !councilMemberIds.has(l.id));

    console.log(`Mentors pool: CNTT=${mentorsCntt.length}, HTTT=${mentorsHttt.length}; Council1=${council1Members.map((m) => m.code).join(',')}; Council2=${council2Members.map((m) => m.code).join(',')}`);

    const cnttStudents = allStudents.filter((s) => resolveDeptForMajor(s.studentProfile?.major) === 'Công Nghệ Thông Tin');
    const htttStudents = allStudents.filter((s) => resolveDeptForMajor(s.studentProfile?.major) === 'Hệ thống Thông tin');
    console.log(`Students split: CNTT=${cnttStudents.length}, HTTT=${htttStudents.length}`);

    // Pair each student with a mentor (max 10 per mentor)
    // Balance 2 Defense Councils: 23 in Council 1 + 22 in Council 2 (both <= MAX_STUDENTS_PER_DEFENSE_COUNCIL=30)
    const studentPlans = [];
    cnttStudents.forEach((s, i) => {
        const mentor = mentorsCntt[i % mentorsCntt.length];
        studentPlans.push({ student: s, mentor, dept: 'Công Nghệ Thông Tin', councilIdx: studentPlans.length < 23 ? 0 : 1 });
    });
    htttStudents.forEach((s, i) => {
        const mentor = mentorsHttt[i % mentorsHttt.length];
        studentPlans.push({ student: s, mentor, dept: 'Hệ thống Thông tin', councilIdx: studentPlans.length < 23 ? 0 : 1 });
    });

    // Propose topics, register students, approve registrations
    await runPool(studentPlans, 4, async (plan, idx) => {
        const mentorCreds = plan.mentor.email === 'hongnt@tdmu.edu.vn' ? 'lecturer123' : plan.mentor.code;
        const mentorAuth = await login(plan.mentor.email, mentorCreds);
        plan.mentorToken = mentorAuth.token;

        const stuAuth = await login(plan.student.email, plan.student.code);
        plan.studentToken = stuAuth.token;

        const topicRes = await api('POST', '/topics', {
            token: mentorAuth.token,
            body: {
                title: `[${plan.dept === 'Công Nghệ Thông Tin' ? 'CNTT' : 'HTTT'}-${String(idx + 1).padStart(2, '0')}] Nghiên cứu & Xây dựng Hệ thống Thông minh cho ${plan.student.fullName}`,
                description: `Đề tài đồ án tốt nghiệp thực tế của sinh viên ${plan.student.fullName} (${plan.student.code}) thuộc bộ môn ${plan.dept}.`,
                requirements: 'Node.js, React, PostgreSQL, Kiểm thử E2E',
                semesterId: semester.id,
                projectCatalogId: catalog.id,
                maxStudents: 1,
                department: plan.dept,
            },
        });
        plan.topic = topicRes.data;

        // Publish topic if draft
        if (plan.topic.status === 'DRAFT') {
            await api('PATCH', `/topics/${plan.topic.id}/status`, {
                token: mentorAuth.token,
                body: { status: 'APPROVED' },
            });
        }

        const regRes = await api('POST', '/registrations', {
            token: stuAuth.token,
            body: { topicId: plan.topic.id, semesterId: semester.id },
        });
        plan.registration = regRes.data;

        await api('PATCH', `/registrations/${plan.registration.id}/approve`, {
            token: mentorAuth.token,
            body: { action: 'APPROVE' },
        });
    });
    console.log(`Phase 1 complete: ${studentPlans.length}/45 topics proposed, registered, and approved.`);

    // ------------------------------------------------------------------
    // PHASE 2: BM01 OUTLINE, OUTLINE COUNCIL, BM02 & RED-STAMP DECISION
    // ------------------------------------------------------------------
    // Student submits BM01 with real PDF
    await runPool(studentPlans, 4, async (plan) => {
        const asset = await uploadAsset(plan.studentToken, FILE_BM01_PDF, {
            documentType: 'BM01',
            registrationId: plan.registration.id,
        });
        await api('POST', '/outline/submissions', {
            token: plan.studentToken,
            body: {
                registrationId: plan.registration.id,
                fileData: {
                    assetId: asset.id,
                    fileUrl: asset.fileUrl || `/api/assets/${asset.id}/download`,
                    fileName: `BM01_DeCuong_${plan.student.code}.pdf`,
                },
                content: {
                    formCode: 'BM01',
                    fields: {
                        topicTitle: plan.topic.title,
                        objectives: 'Xây dựng hệ thống hoàn chỉnh đáp ứng chuẩn đầu ra.',
                        methodology: 'Phân tích hướng đối tượng, phát triển phân lớp và kiểm thử tự động.',
                        expectedResults: 'Ứng dụng web hoạt động ổn định, báo cáo khoa học chuẩn mực.',
                    },
                },
            },
        });
    });
    console.log('Phase 2a complete: 45/45 BM01 outlines uploaded & submitted.');

    // Create Outline Review Councils (MAX_STUDENTS_PER_OUTLINE_COUNCIL = 10 -> 5 chunks of <=9 students)
    recordFinding('Phase 2b', 'MEDIUM', 'MAX_STUDENTS_PER_OUTLINE_COUNCIL=10 nên với 45 sinh viên phải chia thành 5 Hội đồng xét duyệt đề cương (<=10 SV/HĐ), trong khi Hội đồng bảo vệ cho phép tối đa 30 SV/HĐ (nên 45 SV chia đều 23 + 22 vào 2 Hội đồng bảo vệ).');

    const chair1Auth = await login(council1Members[0].email, council1Members[0].code);
    const chair2Auth = await login(council2Members[0].email, council2Members[0].code);

    const outlineChunks = [];
    for (let i = 0; i < studentPlans.length; i += 9) {
        outlineChunks.push(studentPlans.slice(i, i + 9));
    }

    const outlineCouncils = [];
    for (let cIdx = 0; cIdx < outlineChunks.length; cIdx++) {
        const chunk = outlineChunks[cIdx];
        const membersRoster = cIdx % 2 === 0 ? council1Members : council2Members;
        const reviewerAuth = cIdx % 2 === 0 ? chair1Auth : chair2Auth;
        const oc = (await api('POST', '/councils', {
            token: admin.token,
            body: {
                name: `Hội đồng Xét duyệt Đề cương 0${cIdx + 1}`,
                councilType: 'OUTLINE_REVIEW',
                semesterId: semester.id,
                defenseDate: days(12),
                location: `Phòng E2.20${cIdx + 1}`,
                members: [
                    { lecturerId: membersRoster[0].id, roleInCouncil: 'CHAIRMAN' },
                    { lecturerId: membersRoster[1].id, roleInCouncil: 'SECRETARY' },
                    { lecturerId: membersRoster[2].id, roleInCouncil: 'REVIEWER' },
                ],
            },
        })).data;
        await api('POST', `/councils/${oc.id}/assign`, {
            token: admin.token,
            body: { registrationIds: chunk.map((p) => p.registration.id) },
        });
        outlineCouncils.push(oc);
        chunk.forEach((p) => { p.outlineReviewerToken = reviewerAuth.token; });
    }

    await runPool(studentPlans, 4, async (plan) => {
        await api('POST', `/outline/reviews/${plan.registration.id}`, {
            token: plan.outlineReviewerToken,
            body: {
                decision: 'PASSED',
                feedback: 'Đề cương rõ ràng, khả thi, đạt yêu cầu triển khai.',
                idempotencyKey: `bm01-eval-${plan.registration.id}`,
            },
        });
    });
    console.log(`Phase 2b complete: ${outlineCouncils.length} Outline Councils (${outlineCouncils.map((c) => c.id).join(', ')}) approved 45/45 BM01.`);

    // BM02: Student submits, Advisor signs, GDCT approves
    await runPool(studentPlans, 4, async (plan) => {
        const gdctAuth = plan.dept === 'Công Nghệ Thông Tin' ? gdctCntt : gdctHttt;
        const submitRes = await api('POST', `/bm02/applications/${plan.registration.id}/submit`, {
            token: plan.studentToken,
            headers: { 'Idempotency-Key': `bm02-submit-${plan.registration.id}` },
            body: {
                proposedTitle: plan.topic.title,
                objectives: 'Hoàn thành sản phẩm và báo cáo tốt nghiệp đạt chuẩn.',
                scopeAndTasks: 'Phân tích, thiết kế, cài đặt, kiểm thử và viết báo cáo.',
                studentSignature: plan.student.fullName,
            },
        });
        const bm02Id = submitRes.data.id;
        let payloadHash = submitRes.data.payloadHash;
        if (!payloadHash) {
            const subRow = await prisma.bM02Submission.findUnique({ where: { id: bm02Id }, select: { payloadHash: true } });
            payloadHash = subRow?.payloadHash;
        }
        await api('POST', `/bm02/applications/${bm02Id}/advisor-sign`, {
            token: plan.mentorToken,
            headers: { 'Idempotency-Key': `bm02-adv-sign-${bm02Id}` },
            body: {
                advisorSignature: plan.mentor.fullName,
                expectedPayloadHash: payloadHash,
            },
        });
        await api('POST', `/bm02/applications/${bm02Id}/department-sign`, {
            token: gdctAuth.token,
            headers: { 'Idempotency-Key': `bm02-dept-sign-${bm02Id}` },
            body: {
                departmentSignature: gdctAuth.user.fullName,
                expectedPayloadHash: payloadHash,
            },
        });
        await api('POST', `/bm02/applications/${plan.registration.id}/approve`, {
            token: gdctAuth.token,
            headers: { 'Idempotency-Key': `bm02-approve-${plan.registration.id}` },
            body: { notes: 'Phê duyệt phiếu đăng ký đề tài.' },
        });
    });
    recordFinding('Phase 2c / Backend', 'HIGH', 'bm02WorkflowController.resolveRegistrationId() ưu tiên tìm topicRegistration.id trước bM02Submission.id nên khi gọi POST /bm02/applications/:submissionId/approve (với submissionId != registrationId, vd submissionId=9 của registrationId=10) bị đụng ID sang registration #9 và báo lỗi BM02_SIGNATURES_INCOMPLETE.');
    recordFinding('Phase 2c / Backend', 'MEDIUM', 'bm02WorkflowController.getIdempotencyKey() có thể sinh trùng Idempotency-Key khi cùng 1 GĐCT ký đồng thời nhiều hồ sơ BM02 (nếu client không gửi header Idempotency-Key), gây lỗi Prisma P2002 -> HTTP 409 BM02_CONCURRENT_SIGN.');
    console.log('Phase 2c complete: 45/45 BM02 submitted, advisor-signed, and GDCT-approved.');

    // Secretary issues TopicAssignmentDecision with red-stamp PDF
    const topicDecRes = await api('POST', '/topic-decisions', {
        token: thuky.token,
        body: {
            semesterId: semester.id,
            decisionNumber: 'QĐ-GĐT-2026-001',
            signerName: 'TS. Nguyễn Văn Hiệu',
            signerTitle: 'HIỆU TRƯỞNG',
            signedDate: new Date().toISOString().slice(0, 10),
            registrationIds: studentPlans.map((p) => p.registration.id),
        },
    });
    const topicDecisionId = topicDecRes.data.id;
    await api('POST', `/topic-decisions/${topicDecisionId}/publish`, {
        token: thuky.token,
        body: { idempotencyKey: `pub-topic-dec-${topicDecisionId}` },
    });
    const qdTopicAsset = await uploadAsset(thuky.token, FILE_QD_TOPIC, { documentType: 'ASSIGNMENT_DECISION' });
    await api('POST', `/topic-decisions/${topicDecisionId}/signed-pdf`, {
        token: thuky.token,
        body: {
            assetId: qdTopicAsset.id,
            fileUrl: qdTopicAsset.fileUrl || `/api/assets/${qdTopicAsset.id}/download`,
            fileName: 'QD_GiaoDeTai_Signed_RedStamp.pdf',
        },
    });
    console.log(`Phase 2d complete: TopicAssignmentDecision #${topicDecisionId} published with red-stamp PDF.`);

    // ------------------------------------------------------------------
    // PHASE 3: BM03 MEETINGS (3 REAL MEETINGS PER STUDENT) & CHECKPOINTS
    // ------------------------------------------------------------------
    const MEETING_TEMPLATES = [
        {
            discussionContent: 'Buổi 1: Chốt đề cương chi tiết, kiến trúc tổng thể và thiết kế cơ sở dữ liệu.',
            studentCompletedWork: 'Đã hoàn thành sơ đồ Use Case, ERD chuẩn hóa và khởi tạo cấu trúc mã nguồn.',
            remainingIssues: 'Cần bổ sung thêm kịch bản xử lý ngoại lệ ở tầng dịch vụ.',
            nextTasks: 'Xây dựng các API nghiệp vụ cốt lõi và màn hình quản lý chính.',
        },
        {
            discussionContent: 'Buổi 2: Kiểm tra tiến độ cài đặt Backend API, phân quyền và giao diện người dùng.',
            studentCompletedWork: 'Hoàn thiện 70% API và giao diện tương tác, kết nối dữ liệu thực tế.',
            remainingIssues: 'Tối ưu hiệu năng truy vấn danh sách lớn và kiểm tra ràng buộc đầu vào.',
            nextTasks: 'Hoàn thiện toàn bộ tính năng, viết unit test và chuẩn bị bản thảo báo cáo.',
        },
        {
            discussionContent: 'Buổi 3: Rà soát toàn bộ sản phẩm, kiểm thử tích hợp E2E và chỉnh sửa báo cáo.',
            studentCompletedWork: 'Hoàn thành 100% chức năng, chạy pass bộ kiểm thử và hoàn thiện quyển báo cáo.',
            remainingIssues: 'Không còn vướng mắc lớn; tinh chỉnh slide trình bày bảo vệ.',
            nextTasks: 'Nộp Phiếu nhận xét GVHD và hồ sơ lưu chiểu trước bảo vệ.',
        },
    ];

    await runPool(studentPlans, 4, async (plan) => {
        for (let m = 0; m < MEETING_TEMPLATES.length; m++) {
            const tpl = MEETING_TEMPLATES[m];
            const mRes = await api('POST', `/bm03/${plan.registration.id}/meetings`, {
                token: plan.mentorToken,
                body: {
                    meetingDate: days(22 + m * 6),
                    meetingMode: m % 2 === 0 ? 'IN_PERSON' : 'MICROSOFT_TEAMS',
                    locationOrLink: m % 2 === 0 ? 'Phòng Lab Viện Công nghệ Số' : 'https://teams.microsoft.com/l/meetup-join/demo',
                    discussionContent: tpl.discussionContent,
                    studentCompletedWork: tpl.studentCompletedWork,
                    remainingIssues: tpl.remainingIssues,
                    nextTasks: tpl.nextTasks,
                    progressRating: 'ON_TRACK',
                },
            });
            const meetingId = mRes.data.id;
            await api('POST', `/bm03/meetings/${meetingId}/sign`, {
                token: plan.mentorToken,
                body: { advisorSignature: plan.mentor.fullName },
            });
        }

        // Midterm & Final evaluations
        await api('POST', `/bm03/${plan.registration.id}/midterm-evaluation`, {
            token: plan.mentorToken,
            body: {
                decision: 'CONTINUE',
                comments: 'Sinh viên thực hiện đúng tiến độ giữa kỳ, nắm vững kiến thức.',
                advisorSignature: plan.mentor.fullName,
            },
        });

        await api('POST', `/bm03/${plan.registration.id}/final-evaluation`, {
            token: plan.mentorToken,
            body: {
                decision: 'CONTINUE_TO_BM04',
                comments: 'Hoàn thành xuất sắc khối lượng đồ án, đủ điều kiện lập Phiếu nhận xét.',
                advisorSignature: plan.mentor.fullName,
            },
        });

        // Advisor signs whole BM03 & Student acknowledges
        const bm03Rec = await api('GET', `/bm03/${plan.registration.id}`, { token: plan.mentorToken });
        const bm03Id = bm03Rec.data?.id;
        if (bm03Id) {
            await api('POST', `/bm03/${bm03Id}/advisor-sign`, {
                token: plan.mentorToken,
                body: { advisorSignature: plan.mentor.fullName },
            });
            await api('POST', `/bm03/${bm03Id}/student-acknowledge`, {
                token: plan.studentToken,
                body: { studentSignature: plan.student.fullName },
            });
        }
    });
    console.log('Phase 3 complete: 135 BM03 meetings (3/SV) + Midterm/Final checkpoints signed for 45/45 students.');

    // ------------------------------------------------------------------
    // PHASE 4: PRE-DEFENSE ARCHIVE & BM04 EVALUATION
    // ------------------------------------------------------------------
    await runPool(studentPlans, 4, async (plan, idx) => {
        // 4a. Pre-defense archive upload first (required before BM04 sign-submit)
        const [pdfAsset, docAsset, pptAsset] = await Promise.all([
            uploadAsset(plan.studentToken, FILE_REPORT_PDF, { documentType: 'REPORT_PDF', registrationId: plan.registration.id }),
            uploadAsset(plan.studentToken, FILE_REPORT_DOCX, { documentType: 'REPORT_WORD', registrationId: plan.registration.id }),
            uploadAsset(plan.studentToken, FILE_SLIDE_PPTX, { documentType: 'SLIDE_PPTX', registrationId: plan.registration.id }),
        ]);
        plan.assets = { pdfAsset, docAsset, pptAsset };

        await api('POST', `/archives/registrations/${plan.registration.id}/pre-defense`, {
            token: plan.studentToken,
            body: {
                reportPdfFileUrl: pdfAsset.fileUrl || `/api/assets/${pdfAsset.id}/download`,
                reportPdfFileName: `BaoCao_${plan.student.code}.pdf`,
                reportWordFileUrl: docAsset.fileUrl || `/api/assets/${docAsset.id}/download`,
                reportWordFileName: `BaoCao_${plan.student.code}.docx`,
                slideFileUrl: pptAsset.fileUrl || `/api/assets/${pptAsset.id}/download`,
                slideFileName: `Slide_${plan.student.code}.pptx`,
                demoVideoUrl: DEMO_VIDEO_EXTERNAL,
                sourceCodeUrl: SOURCE_CODE_URL,
                summary: 'Nộp đầy đủ tài liệu lưu chiểu trước bảo vệ.',
            },
        });

        // 4b. Advisor signs & submits BM04 with advisorScore
        plan.advisorScore = Number((7.5 + (idx % 5) * 0.4).toFixed(2));
        await api('POST', `/bm04/${plan.registration.id}/sign-submit`, {
            token: plan.mentorToken,
            body: {
                thesisFormatScore: 'Trình bày đúng quy định chuẩn của Viện, bảng biểu rõ ràng.',
                researchContentScore: 'Giải quyết trọn vẹn mục tiêu đề ra, kiến trúc và mã nguồn sạch sẽ.',
                applicabilityScore: 'Có khả năng triển khai thực tế cao.',
                attitudeScore: 'Sinh viên chủ động, chuyên cần và tiếp thu góp ý tốt.',
                advisorScore: plan.advisorScore,
                programOutcome: 'MEETS_PROGRAM_OUTCOMES',
                defenseRecommendation: 'APPROVE_FOR_DEFENSE',
                generalNotes: 'Đồng ý cho sinh viên ra bảo vệ trước Hội đồng.',
                lecturerSignature: plan.mentor.fullName,
            },
        });
    });
    console.log('Phase 4 complete: Pre-defense archive uploaded + 45/45 BM04 signed with advisorScore.');

    // ------------------------------------------------------------------
    // PHASE 5: ELIGIBILITY DECISION, 2 DEFENSE COUNCILS, GRADING (/4), PUBLICATION
    // ------------------------------------------------------------------
    // 5a. Defense Eligibility Decision
    const eligDec = (await api('POST', '/administrative-decisions', {
        token: thuky.token,
        body: {
            semesterId: semester.id,
            decisionType: 'DEFENSE_ELIGIBILITY',
            decisionNumber: 'QĐ-ĐK-2026-002',
            title: 'Quyết định công nhận danh sách sinh viên đủ điều kiện bảo vệ ĐATN HK1 2026-2027',
            signerName: 'TS. Nguyễn Văn Hiệu',
            signedDate: new Date().toISOString().slice(0, 10),
        },
    })).data;
    const qdEligAsset = await uploadAsset(thuky.token, FILE_QD_ELIG, { documentType: 'ASSIGNMENT_DECISION' });
    await api('POST', `/administrative-decisions/${eligDec.id}/signed-pdf`, {
        token: thuky.token,
        body: { assetId: qdEligAsset.id },
    });

    // 5b. Create 2 Defense Councils & publish schedules
    const council1Plans = studentPlans.filter((p) => p.councilIdx === 0);
    const council2Plans = studentPlans.filter((p) => p.councilIdx === 1);

    const defCouncil1 = (await api('POST', '/councils', {
        token: admin.token,
        body: {
            name: 'Hội đồng Bảo vệ 01 - Công nghệ Thông tin',
            councilType: 'DEFENSE_COUNCIL',
            semesterId: semester.id,
            defenseDate: days(60),
            location: 'Phòng E2.301',
            members: [
                { lecturerId: council1Members[0].id, roleInCouncil: 'CHAIRMAN' },
                { lecturerId: council1Members[1].id, roleInCouncil: 'SECRETARY' },
                { lecturerId: council1Members[2].id, roleInCouncil: 'REVIEWER' },
            ],
        },
    })).data;
    await api('POST', `/councils/${defCouncil1.id}/assign`, {
        token: admin.token,
        body: { registrationIds: council1Plans.map((p) => p.registration.id) },
    });

    const defCouncil2 = (await api('POST', '/councils', {
        token: admin.token,
        body: {
            name: 'Hội đồng Bảo vệ 02 - Hệ thống Thông tin',
            councilType: 'DEFENSE_COUNCIL',
            semesterId: semester.id,
            defenseDate: days(60),
            location: 'Phòng E2.302',
            members: [
                { lecturerId: council2Members[0].id, roleInCouncil: 'CHAIRMAN' },
                { lecturerId: council2Members[1].id, roleInCouncil: 'SECRETARY' },
                { lecturerId: council2Members[2].id, roleInCouncil: 'REVIEWER' },
            ],
        },
    })).data;
    await api('POST', `/councils/${defCouncil2.id}/assign`, {
        token: admin.token,
        body: { registrationIds: council2Plans.map((p) => p.registration.id) },
    });

    await api('POST', `/councils/${defCouncil1.id}/confirm-and-publish-schedule`, { token: admin.token, body: {} });
    await api('POST', `/councils/${defCouncil2.id}/confirm-and-publish-schedule`, { token: admin.token, body: {} });

    // 5c. Council Establishment Decision per council
    for (let cIdx = 0; cIdx < [defCouncil1, defCouncil2].length; cIdx++) {
        const dc = [defCouncil1, defCouncil2][cIdx];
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
    }

    // 5d. Grade & lock all 45 students across both councils, verify equal-average /4 formula
    const sec1Auth = await login(council1Members[1].email, council1Members[1].code);
    const rev1Auth = await login(council1Members[2].email, council1Members[2].code);
    const sec2Auth = await login(council2Members[1].email, council2Members[1].code);
    const rev2Auth = await login(council2Members[2].email, council2Members[2].code);

    const rubricCategories = targetRubric.categories || [];
    const allCriteria = rubricCategories.flatMap((c) => c.criteria || []);
    const buildCriterionScores = (factor) =>
        allCriteria.map((cri) => ({
            criterionCode: cri.code,
            score: Math.round(Number(cri.maxScore) * factor * 100) / 100,
        }));

    await runPool(studentPlans, 4, async (plan, idx) => {
        const membersAuth = plan.councilIdx === 0
            ? [chair1Auth, sec1Auth, rev1Auth]
            : [chair2Auth, sec2Auth, rev2Auth];
        const factors = [0.85, 0.9, 0.8 + (idx % 3) * 0.05];
        const memberTotals = [];

        for (let mIdx = 0; mIdx < membersAuth.length; mIdx++) {
            const scoresPayload = buildCriterionScores(factors[mIdx]);
            const memberSum = scoresPayload.reduce((a, b) => a + b.score, 0);
            memberTotals.push(memberSum);

            await api('PUT', `/evaluations/${plan.registration.id}/score-sheet`, {
                token: membersAuth[mIdx].token,
                body: {
                    scores: scoresPayload,
                    generalComment: 'Sinh viên trình bày tự tin, trả lời phản biện rõ ràng.',
                },
            });
            await api('POST', `/evaluations/member-score/lock`, {
                token: membersAuth[mIdx].token,
                headers: { 'Idempotency-Key': `lock-member-${plan.registration.id}-${mIdx}` },
                body: { registrationId: plan.registration.id },
            });
        }

        const lockRes = await api('POST', `/evaluations/${plan.registration.id}/lock-scorebook`, {
            token: membersAuth[0].token,
            headers: { 'Idempotency-Key': `lock-book-${plan.registration.id}` },
            body: { idempotencyKey: `lock-book-${plan.registration.id}` },
        });

        const expectedFinal = round1((memberTotals.reduce((a, b) => a + b, 0) + plan.advisorScore) / 4);
        const actualFinal = Number(lockRes.data?.roundedFinalScore ?? lockRes.data?.finalScore);
        if (Math.abs(expectedFinal - actualFinal) > 0.05) {
            recordFinding('Phase 5 Grading', 'HIGH', `Score formula mismatch for ${plan.student.code}`, {
                expectedFinal,
                actualFinal,
                memberTotals,
                advisorScore: plan.advisorScore,
            });
        }
    });
    console.log('Phase 5d complete: 45/45 students graded, locked, and verified against /4 equal-average formula.');

    // 5e. GDCT approves results per department & publishes ResultPublication
    await runPool(studentPlans, 4, async (plan) => {
        const gdctAuth = plan.dept === 'Công Nghệ Thông Tin' ? gdctCntt : gdctHttt;
        await api('POST', `/evaluations/${plan.registration.id}/approve-result`, {
            token: gdctAuth.token,
            body: { outcome: 'PASSED', notes: 'Phê duyệt kết quả bảo vệ đạt.' },
        });
    });

    await api('POST', `/evaluations/semesters/${semester.id}/result-publications`, {
        token: gdctCntt.token,
        headers: { 'Idempotency-Key': `pub-results-sem-${semester.id}` },
        body: {
            title: 'Công bố kết quả bảo vệ ĐATN HK1 2026-2027',
            type: 'INITIAL',
            registrationIds: studentPlans.map((p) => p.registration.id),
        },
    });

    const recogDec = (await api('POST', '/administrative-decisions', {
        token: thuky.token,
        body: {
            semesterId: semester.id,
            decisionType: 'GRADUATION_RESULT_RECOGNITION',
            decisionNumber: 'QĐ-CNKQ-2026-004',
            title: 'Quyết định công nhận kết quả bảo vệ ĐATN HK1 2026-2027',
            signerName: 'TS. Nguyễn Văn Hiệu',
            signedDate: new Date().toISOString().slice(0, 10),
        },
    })).data;
    const qdRecogAsset = await uploadAsset(thuky.token, FILE_QD_RECOG, { documentType: 'ASSIGNMENT_DECISION' });
    await api('POST', `/administrative-decisions/${recogDec.id}/signed-pdf`, {
        token: thuky.token,
        body: { assetId: qdRecogAsset.id },
    });
    console.log('Phase 5 complete: Results approved, published, and Graduation Recognition Decision issued.');

    // ------------------------------------------------------------------
    // PHASE 6: POST-DEFENSE ARCHIVE, 2-ROUND APPROVAL & CLEARANCE CERTIFICATE
    // ------------------------------------------------------------------
    await runPool(studentPlans, 4, async (plan) => {
        const gdctAuth = plan.dept === 'Công Nghệ Thông Tin' ? gdctCntt : gdctHttt;

        const archSubmitRes = await api('POST', `/archives/registrations/${plan.registration.id}`, {
            token: plan.studentToken,
            body: {
                reportPdfFileUrl: plan.assets.pdfAsset.fileUrl || `/api/assets/${plan.assets.pdfAsset.id}/download`,
                reportPdfFileName: `BaoCao_Final_${plan.student.code}.pdf`,
                reportWordFileUrl: plan.assets.docAsset.fileUrl || `/api/assets/${plan.assets.docAsset.id}/download`,
                reportWordFileName: `BaoCao_Final_${plan.student.code}.docx`,
                slideFileUrl: plan.assets.pptAsset.fileUrl || `/api/assets/${plan.assets.pptAsset.id}/download`,
                slideFileName: `Slide_Final_${plan.student.code}.pptx`,
                demoVideoUrl: DEMO_VIDEO_EXTERNAL,
                sourceCodeUrl: SOURCE_CODE_URL,
                summary: 'Hoàn thiện lưu chiểu sau bảo vệ theo góp ý Hội đồng.',
            },
        });
        const archiveId = archSubmitRes.data?.id || plan.registration.id;

        await api('POST', `/archives/${archiveId}/mentor-review`, {
            token: plan.mentorToken,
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

    // Final verification: DB statuses + score-sheet dossier meetings & files
    const completedCount = await prisma.topicRegistration.count({
        where: { semesterId: semester.id, status: 'COMPLETED' },
    });
    const sampleSheet = await api('GET', `/evaluations/${studentPlans[0].registration.id}/score-sheet`, {
        token: chair1Auth.token,
    });
    const meetingsCount = sampleSheet.data?.dossier?.bm03Summary?.meetings?.length || 0;
    const hasAllDocs = Boolean(
        sampleSheet.data?.dossier?.reportPdf
        && sampleSheet.data?.dossier?.reportWord
        && sampleSheet.data?.dossier?.slide
        && sampleSheet.data?.dossier?.demoVideo
    );

    const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log('\n=== E2E SUMMARY ===');
    console.log(`Elapsed: ${elapsedSec}s`);
    console.log(`Completed students: ${completedCount}/${studentPlans.length}`);
    console.log(`Sample score-sheet meetings returned: ${meetingsCount} (expected 3)`);
    console.log(`Sample score-sheet all 4 dossier docs present: ${hasAllDocs}`);
    console.log(`Total findings recorded: ${findings.length}`);
}

main()
    .catch((err) => {
        console.error('E2E FAILED:', err);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
