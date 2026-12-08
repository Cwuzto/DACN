import fs from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const canonicalCwd = fs.realpathSync.native(process.cwd());
if (canonicalCwd !== process.cwd()) {
    process.chdir(canonicalCwd);
}

export default defineConfig({
    root: canonicalCwd,
    plugins: [react()],
    test: {
        globals: true,
        environment: 'jsdom',
        pool: 'vmThreads',
        include: ['runtime-tests/**/*.spec.{js,jsx}'],
        setupFiles: ['./runtime-tests/setup.js'],
        testTimeout: 20000,
    },
});
