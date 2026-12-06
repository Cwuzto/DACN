import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const appLayoutPath = path.resolve(__dirname, '../../components/layout/AppLayout.jsx');
const notificationPopoverPath = path.resolve(__dirname, '../../components/layout/NotificationPopover.jsx');
const studentDashboardPath = path.resolve(__dirname, '../student/StudentDashboardPage.jsx');
const projectOversightPath = path.resolve(__dirname, '../admin/ProjectOversightPage.jsx');

test('P1.2: AppLayout.jsx integrates notification badge and polling without breaking Rule 2.6', () => {
    assert.ok(fs.existsSync(appLayoutPath), 'AppLayout.jsx must exist');
    assert.ok(fs.existsSync(notificationPopoverPath), 'NotificationPopover.jsx must exist');
    const layoutContent = fs.readFileSync(appLayoutPath, 'utf8');
    const popoverContent = fs.readFileSync(notificationPopoverPath, 'utf8');

    // UTF-8 no BOM check
    assert.ok(!layoutContent.startsWith('\uFEFF'), 'AppLayout.jsx must not have BOM');
    assert.ok(!popoverContent.startsWith('\uFEFF'), 'NotificationPopover.jsx must not have BOM');

    // AppLayout mounts NotificationPopover
    assert.ok(layoutContent.includes('NotificationPopover'), 'AppLayout must import and mount NotificationPopover');
    assert.ok(layoutContent.includes('<NotificationPopover basePath={basePath} />'), 'AppLayout must pass basePath to NotificationPopover');

    // NotificationPopover integrates Badge and useMyNotifications
    assert.ok(popoverContent.includes('Badge'), 'NotificationPopover must import Badge from antd');
    assert.ok(popoverContent.includes('useMyNotifications'), 'NotificationPopover must use useMyNotifications');
    assert.ok(popoverContent.includes('<Badge count={unreadCount}'), 'NotificationPopover must wrap notification button with Badge');

    // Rule 2.6 Button text integrity
    for (const content of [layoutContent, popoverContent]) {
        const buttonMatches = content.match(/<button[^>]*>([\s\S]*?)<\/button>/gi) || [];
        for (const btn of buttonMatches) {
            assert.ok(!/[←→+🤖✓⚠️⚙📋✏️👥🗑️🔓▾▴↗🎉📦🏛️]/.test(btn), `Button label should not contain raw emoji: ${btn}`);
        }
    }
});

test('P1.2: StudentDashboardPage.jsx displays 14-day archival countdown banner and status tags', () => {
    assert.ok(fs.existsSync(studentDashboardPath), 'StudentDashboardPage.jsx must exist');
    const content = fs.readFileSync(studentDashboardPath, 'utf8');

    // UTF-8 no BOM check
    assert.ok(!content.startsWith('\uFEFF'), 'StudentDashboardPage.jsx must not have BOM');

    // Post-defense statuses supported
    assert.ok(content.includes('DEFENSE_PASSED'), 'Must handle DEFENSE_PASSED');
    assert.ok(content.includes('PENDING_INSTITUTE_SIGNATURE'), 'Must handle PENDING_INSTITUTE_SIGNATURE');
    assert.ok(content.includes('ARCHIVE_INCOMPLETE'), 'Must handle ARCHIVE_INCOMPLETE');
    assert.ok(content.includes('ARCHIVE_REJECTED'), 'Must handle ARCHIVE_REJECTED');

    // Archival deadline banner integration & removal of duplicate buttons/placeholder panels
    assert.ok(content.includes('useDefenseDossier'), 'Must query defense dossier via useDefenseDossier');
    assert.ok(content.includes('ArchiveDeadlineBanner'), 'Must render ArchiveDeadlineBanner');
    assert.ok(!content.includes('Tải Giấy Xác Nhận (PDF)'), 'Duplicate PDF download CTA must be removed');
    assert.ok(!content.includes('Xem điểm bảo vệ'), 'Duplicate defense grade CTA must be removed');
    assert.ok(!content.includes('Thông báo học vụ quan trọng'), 'Static announcements panel must be removed');
    assert.ok(!content.includes('Tài liệu &amp; Biểu mẫu chuẩn'), 'Static template placeholder panel must be removed');

    // Post-Defense Archival Countdown Banner (via ArchiveDeadlineBanner component)
    assert.ok(content.includes('ArchiveDeadlineBanner'), 'Must render archival window banner component');
    assert.ok(content.includes('defenseDossier'), 'Must pass defense dossier data to banner');

    // Rule 2.6 Button text integrity
    const buttonMatches = content.match(/<button[^>]*>([\s\S]*?)<\/button>/gi) || [];
    for (const btn of buttonMatches) {
        assert.ok(!/[←→+🤖✓⚠️⚙📋✏️👥🗑️🔓▾▴↗🎉📦🏛️]/.test(btn), `Button label should not contain raw emoji: ${btn}`);
    }
});

test('P1.2: ProjectOversightPage.jsx accurately renders archival and certificate signature statuses', () => {
    assert.ok(fs.existsSync(projectOversightPath), 'ProjectOversightPage.jsx must exist');
    const content = fs.readFileSync(projectOversightPath, 'utf8');

    // UTF-8 no BOM check
    assert.ok(!content.startsWith('\uFEFF'), 'ProjectOversightPage.jsx must not have BOM');

    // Check status tags in archiveColumns
    assert.ok(content.includes('PENDING_INSTITUTE_SIGNATURE'), 'Must handle PENDING_INSTITUTE_SIGNATURE in archive columns');
    assert.ok(content.includes('Chờ Viện trưởng ký'), 'Must display tag Chờ Viện trưởng ký');
    assert.ok(content.includes('ARCHIVE_INCOMPLETE'), 'Must handle ARCHIVE_INCOMPLETE in archive columns');
    assert.ok(content.includes('ARCHIVE_REJECTED'), 'Must handle ARCHIVE_REJECTED in archive columns');

    // Rule 2.6 Button text integrity
    const buttonMatches = content.match(/<Button[^>]*>([\s\S]*?)<\/Button>/gi) || [];
    for (const btn of buttonMatches) {
        assert.ok(!/[←→+🤖✓⚠️⚙📋✏️👥🗑️🔓▾▴↗🎉📦🏛️]/.test(btn), `Button label should not contain raw emoji: ${btn}`);
    }
});

