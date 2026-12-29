'use strict';

require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const prisma = require('../../src/config/database');

const BACKEND_DIR = path.resolve(__dirname, '../..');

const GENERATED_DIR = path.resolve(__dirname, '.generated');
const MANIFEST_PATH = path.join(GENERATED_DIR, 'shared-storage-manifest.json');
const CONTEXT_PATH = path.join(GENERATED_DIR, 'tgb-context.json');

async function main() {
    // Nếu DB đã có ResultPublication bất biến (sau một lượt chạy E2E hoàn chỉnh),
    // trigger PostgreSQL chặn DELETE -> reset sạch qua seedDefenseCouncils12 (TRUNCATE CASCADE) trước.
    const existingPubCount = await prisma.resultPublication.count({
        where: { semester: { code: 'DATN-HK1-2026-27' } },
    });
    if (existingPubCount > 0) {
        console.log('[prepareTgbFromBm04] Phát hiện ResultPublication bất biến từ lượt trước -> khôi phục seed sạch + đồng bộ storage...');
        await prisma.$disconnect();
        execSync('node prisma/seedDefenseCouncils12.js', { cwd: BACKEND_DIR, stdio: 'inherit' });
        execSync('node tests/e2e/syncSharedStorage.js --skip-tgb', { cwd: BACKEND_DIR, stdio: 'inherit' });
    }

    if (!fs.existsSync(MANIFEST_PATH)) {
        throw new Error(`Chưa có manifest storage dùng chung (${MANIFEST_PATH}). Hãy chạy npm run e2e:storage:sync trước.`);
    }
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

    const reg = await prisma.topicRegistration.findFirst({
        where: {
            student: { code: '2224802010927' },
            semester: { code: 'DATN-HK1-2026-27' },
        },
        include: {
            student: { select: { id: true, code: true, fullName: true, email: true } },
            semester: { select: { id: true, code: true, name: true } },
            topic: {
                select: {
                    id: true,
                    title: true,
                    mentor: { select: { id: true, fullName: true, email: true } },
                },
            },
            bm03Record: true,
            bm04Evaluation: {
                include: { instituteDefenseReview: true },
            },
        },
    });

    if (!reg) {
        throw new Error('Không tìm thấy hồ sơ đăng ký của Tạ Gia Bảo (2224802010927) trong DATN-HK1-2026-27.');
    }

    const council2 = await prisma.council.findFirst({
        where: {
            semesterId: reg.semesterId,
            councilType: 'DEFENSE_COUNCIL',
            name: 'Hội đồng bảo vệ 02',
        },
        include: {
            members: {
                where: { isActive: true },
                include: { lecturer: { select: { id: true, fullName: true, email: true } } },
            },
        },
    });

    if (!council2) {
        throw new Error('Không tìm thấy Hội đồng bảo vệ 02 trong DATN-HK1-2026-27.');
    }

    const admin = await prisma.user.findFirst({
        where: { role: 'ADMIN' },
        select: { id: true, fullName: true, email: true },
    });
    const director = await prisma.user.findFirst({
        where: {
            permissionGroups: { some: { permissionGroup: { code: 'GIAM_DOC_CHUONG_TRINH' } } },
        },
        select: { id: true, fullName: true, email: true },
    });

    await prisma.$transaction(async (tx) => {
        // 1. Dọn các bản ghi từ giai đoạn BM04 trở về sau của riêng Tạ Gia Bảo
        await tx.defenseGradeAppeal.deleteMany({ where: { registrationId: reg.id } });
        await tx.defenseAbsenceRequest.deleteMany({ where: { registrationId: reg.id } });
        await tx.postDecisionWithdrawalRequest.deleteMany({ where: { registrationId: reg.id } });
        await tx.individualDeadlineExtension.deleteMany({ where: { registrationId: reg.id } });
        await tx.resultPublicationItem.deleteMany({ where: { registrationId: reg.id } });
        await tx.defenseResultApproval.deleteMany({ where: { registrationId: reg.id } });
        await tx.defenseScoreBookReturnLog.deleteMany({ where: { registrationId: reg.id } });
        await tx.defenseMemberScore.deleteMany({ where: { registrationId: reg.id } });
        await tx.defenseResult.deleteMany({ where: { registrationId: reg.id } });
        await tx.defenseDocumentSnapshot.deleteMany({ where: { registrationId: reg.id } });
        await tx.defenseDocumentVersion.deleteMany({ where: { registrationId: reg.id } });
        await tx.projectArchive.deleteMany({ where: { registrationId: reg.id } });
        await tx.instituteDefenseReview.deleteMany({ where: { registrationId: reg.id } });
        await tx.bM04Evaluation.deleteMany({ where: { registrationId: reg.id } });

        // Xóa StoredAsset báo cáo/archive/BM04/BM05/Clearance của riêng Tạ Gia Bảo (giữ lại BM03)
        await tx.storedAsset.deleteMany({
            where: {
                registrationId: reg.id,
                documentType: { in: ['BM04', 'BM05', 'REPORT_PDF', 'REPORT_WORD', 'SLIDE_PPTX', 'CLEARANCE_CERTIFICATE'] },
            },
        });

        // Xóa ResultPublication của học kỳ nếu trống (hoặc từ lần chạy trước) để Bước 5 công bố lại INITIAL
        const semPublications = await tx.resultPublication.findMany({
            where: { semesterId: reg.semesterId },
            select: { id: true },
        });
        if (semPublications.length > 0) {
            const pubIds = semPublications.map((p) => p.id);
            await tx.resultPublicationItem.deleteMany({ where: { publicationId: { in: pubIds } } });
            await tx.resultPublication.deleteMany({ where: { id: { in: pubIds } } });
        }

        // 2. Đưa Tạ Gia Bảo về mốc BM03_PASSED, chưa phân công HĐ bảo vệ
        await tx.topicRegistration.update({
            where: { id: reg.id },
            data: {
                status: 'BM03_PASSED',
                defenseCouncilId: null,
                councilId: null,
                defenseSequenceNo: null,
                defenseSessionShift: null,
                defenseOrderInShift: null,
                defenseSchedulePublishedAt: null,
            },
        });

        // 3. Mở lại cờ công bố DS đủ ĐK & HĐ 02 để Admin có thể thao tác lại trên UI
        await tx.semester.update({
            where: { id: reg.semesterId },
            data: {
                status: 'ONGOING',
                defenseEligibleListPublishedAt: null,
                defenseEligibleListPublishedById: null,
            },
        });

        await tx.council.update({
            where: { id: council2.id },
            data: {
                assignmentConfirmedAt: null,
                assignmentConfirmedById: null,
                scheduleConfirmedAt: null,
                scheduleConfirmedById: null,
                schedulePublishedAt: null,
                schedulePublishedById: null,
                scoreBookLocked: false,
                scoreBookLockedAt: null,
                scoreBookLockedById: null,
            },
        });
    });

    const context = {
        preparedAt: new Date().toISOString(),
        semesterId: reg.semesterId,
        semesterCode: reg.semester.code,
        semesterName: reg.semester.name,
        registrationId: reg.id,
        council2Id: council2.id,
        council2Name: council2.name,
        publicVideoUrl: manifest.publicVideoUrl,
        accounts: {
            student: {
                code: reg.student.code,
                fullName: reg.student.fullName,
                email: reg.student.email,
                password: 'student123',
            },
            mentor: {
                fullName: reg.topic.mentor.fullName,
                email: reg.topic.mentor.email,
                password: 'lecturer123',
            },
            admin: {
                fullName: admin?.fullName || 'Admin',
                email: admin?.email || 'admin@tdmu.edu.vn',
                password: 'admin123',
            },
            director: {
                fullName: director?.fullName || 'Huỳnh Nguyễn Thành Luân',
                email: director?.email || 'luanhnt@tdmu.edu.vn',
                password: 'lecturer123',
            },
            council2Members: council2.members.map((m) => ({
                roleInCouncil: m.roleInCouncil,
                fullName: m.lecturer.fullName,
                email: m.lecturer.email,
                password: 'lecturer123',
            })),
        },
    };

    fs.mkdirSync(GENERATED_DIR, { recursive: true });
    fs.writeFileSync(CONTEXT_PATH, JSON.stringify(context, null, 2), 'utf8');

    console.log(`[prepareTgbFromBm04] Tạ Gia Bảo (regId=${reg.id}) đã về mốc BM03_PASSED; HĐ 02 (id=${council2.id}) sẵn sàng phân công & công bố lại.`);
    console.log(`[prepareTgbFromBm04] Context written to ${CONTEXT_PATH}`);
}

main()
    .catch((err) => {
        console.error('[prepareTgbFromBm04] FAILED:', err);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });

