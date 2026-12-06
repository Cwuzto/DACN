const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '../../..');

const BACKEND_WHITELIST = new Set([
    // Định danh tài khoản, sinh mã AD, lọc loại tài khoản, bảo vệ bản ghi target ADMIN, nhãn xuất Excel
    'backend/src/controllers/userController.js',
    // Định dạng mô tả ngữ cảnh vai trò trong AI live context
    'backend/src/services/ai/liveContextService.js',
]);

const FRONTEND_WHITELIST = new Set([
    // Phân tách workspace và dashboard mặc định theo vai trò
    'frontend/src/auth/policyEvaluator.js',
    // Nhãn tiếng Việt hiển thị vai trò
    'frontend/src/utils/authRedirect.js',
    // Hiển thị thẻ định danh hồ sơ
    'frontend/src/components/profile/ProfileIdentityCard.jsx',
    // Hiển thị badge và câu hỏi gợi ý trong khung chat AI
    'frontend/src/components/common/AcademicChatWidget.jsx',
    // Chọn đường dẫn hộp thư cá nhân theo workspace
    'frontend/src/components/layout/NotificationPopover.jsx',
    'frontend/src/pages/admin/NotificationCenterPage.jsx',
    // Nhãn hiển thị và bảo vệ bản ghi đích (record.role === 'ADMIN') trên trang quản lý người dùng
    'frontend/src/pages/admin/UserManagementPage.jsx',
]);

function walkFiles(dirPath, extensions) {
    if (!fs.existsSync(dirPath)) return [];
    const results = [];
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
        const fullPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
            if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
            results.push(...walkFiles(fullPath, extensions));
        } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
            results.push(fullPath);
        }
    }
    return results;
}

function stripComments(source) {
    return source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

describe('RBAC Guardrail: No hardcoded ADMIN role bypass outside whitelist', () => {
    const adminCheckPattern = /\brole\s*[!=]==\s*['"]ADMIN['"]|\bauthorizeRole\s*\(/;

    test('backend/src/{routes,controllers,services} has zero unauthorized hardcoded ADMIN checks', () => {
        const scanDirs = [
            path.join(REPO_ROOT, 'backend/src/routes'),
            path.join(REPO_ROOT, 'backend/src/controllers'),
            path.join(REPO_ROOT, 'backend/src/services'),
        ];

        const violations = [];
        for (const dir of scanDirs) {
            for (const filePath of walkFiles(dir, ['.js'])) {
                const relPath = path.relative(REPO_ROOT, filePath).replace(/\\/g, '/');
                if (BACKEND_WHITELIST.has(relPath)) continue;
                const code = stripComments(fs.readFileSync(filePath, 'utf8'));
                if (adminCheckPattern.test(code)) {
                    violations.push(relPath);
                }
            }
        }

        expect(violations).toEqual([]);
    });

    test('frontend/src/{pages,components} has zero unauthorized hardcoded ADMIN checks', () => {
        const scanDirs = [
            path.join(REPO_ROOT, 'frontend/src/pages'),
            path.join(REPO_ROOT, 'frontend/src/components'),
        ];

        const violations = [];
        for (const dir of scanDirs) {
            for (const filePath of walkFiles(dir, ['.js', '.jsx'])) {
                const relPath = path.relative(REPO_ROOT, filePath).replace(/\\/g, '/');
                if (FRONTEND_WHITELIST.has(relPath)) continue;
                const code = stripComments(fs.readFileSync(filePath, 'utf8'));
                if (adminCheckPattern.test(code)) {
                    violations.push(relPath);
                }
            }
        }

        expect(violations).toEqual([]);
    });
});

