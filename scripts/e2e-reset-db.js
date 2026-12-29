const path = require('path');
const prisma = require(path.resolve(__dirname, '../backend/src/config/database'));
const bcrypt = require(path.resolve(__dirname, '../backend/node_modules/bcryptjs'));
const rubricService = require(path.resolve(__dirname, '../backend/src/services/rubricService'));

async function main() {
    console.log('--- E2E DB Reset Started ---');

    await prisma.$executeRawUnsafe(`
        TRUNCATE TABLE
            notifications,
            audit_logs,
            semesters,
            users
        RESTART IDENTITY CASCADE
    `);
    console.log('Truncated semesters, notifications, audit_logs, users (CASCADE).');

    const groups = await prisma.permissionGroup.findMany({
        select: { id: true, code: true },
    });
    const groupIdByCode = Object.fromEntries(groups.map((g) => [g.code, g.id]));

    const coreUsers = [
        {
            code: 'ADMIN001',
            fullName: 'Quản trị viên Hệ thống',
            email: 'admin@tdmu.edu.vn',
            role: 'ADMIN',
            department: 'Viện Công nghệ Số',
            password: 'admin123',
            groups: ['QUAN_TRI_VIEN'],
        },
        {
            code: 'GV013',
            fullName: 'Nguyễn Thị Hồng',
            email: 'hongnt@tdmu.edu.vn',
            role: 'LECTURER',
            department: 'Công Nghệ Thông Tin',
            academicTitle: 'TIEN_SI',
            password: 'lecturer123',
            groups: ['GIAM_DOC_CHUONG_TRINH', 'GVHD'],
        },
        {
            code: 'TK001',
            fullName: 'Thư ký Viện',
            email: 'thuky@tdmu.edu.vn',
            role: 'LECTURER',
            department: 'Viện Công nghệ Số',
            password: 'thuky123',
            groups: ['THU_KY'],
        },
    ];

    let adminUserId = null;
    for (const u of coreUsers) {
        const passwordHash = await bcrypt.hash(u.password, 10);
        const created = await prisma.user.create({
            data: {
                code: u.code,
                fullName: u.fullName,
                email: u.email,
                role: u.role,
                department: u.department,
                academicTitle: u.academicTitle || null,
                passwordHash,
                isActive: true,
            },
        });
        if (u.role === 'ADMIN') adminUserId = created.id;
        for (const gCode of u.groups) {
            const gId = groupIdByCode[gCode];
            if (gId) {
                await prisma.userPermissionGroup.create({
                    data: { userId: created.id, permissionGroupId: gId },
                });
            }
        }
        console.log(`Created core user: ${u.email} (${u.groups.join(', ')})`);
    }

    if (adminUserId) {
        const draftRubric = await rubricService.createRubricVersion({
            version: 'v2026.1',
            title: 'Barem chấm ĐATN chuẩn (4 nhóm, 14 mục)',
            description: 'Khởi tạo mặc định sau reset hệ thống',
            userId: adminUserId,
        });
        await rubricService.restoreDefaultReferenceRubric(draftRubric.id, adminUserId);
        await rubricService.activateRubricVersion(draftRubric.id);
        console.log('Seeded & activated default rubric v2026.1 (4 groups, 14 criteria).');
    }

    console.log('--- E2E DB Reset Complete ---');
}

main()
    .catch((err) => {
        console.error('Reset DB failed:', err);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
