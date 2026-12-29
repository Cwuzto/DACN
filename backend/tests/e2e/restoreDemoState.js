'use strict';

const path = require('path');
const { execSync } = require('child_process');

const backendDir = path.resolve(__dirname, '../..');

console.log('[restoreDemoState] 1/2: Chạy lại seedDefenseCouncils12.js (từ bộ seed gốc chuẩn)...');
execSync('node prisma/seedDefenseCouncils12.js', { cwd: backendDir, stdio: 'inherit' });

console.log('[restoreDemoState] 2/2: Gắn lại tài nguyên Storage dùng chung từ filebaocao/upload/ cho 45 SV...');
execSync('node tests/e2e/syncSharedStorage.js', { cwd: backendDir, stdio: 'inherit' });

console.log('[restoreDemoState] Hoàn tất khôi phục trạng thái sẵn sàng Demo.');

