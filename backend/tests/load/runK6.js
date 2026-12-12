const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const SCENARIOS = {
  reg: path.resolve(__dirname, 'k6/scenarios/01-topic-registration.js'),
  councils: path.resolve(__dirname, 'k6/scenarios/02-defense-councils-20.js'),
  ws: path.resolve(__dirname, 'k6/scenarios/03-ws-notifications.js'),
};

function resolveK6Binary() {
  if (process.env.K6_BIN) return process.env.K6_BIN;
  const fallbackDriveE = 'E:\\Tools\\k6\\k6.exe';
  const checkPath = spawnSync('k6', ['version'], { stdio: 'ignore', shell: true });
  if (checkPath.status === 0) return 'k6';
  if (fs.existsSync(fallbackDriveE)) return fallbackDriveE;
  return 'k6';
}

const target = process.argv[2];
const extraArgs = process.argv.slice(3);

if (!target || !SCENARIOS[target]) {
  console.error(`Usage: node tests/load/runK6.js <${Object.keys(SCENARIOS).join('|')}> [k6 args...]`);
  process.exit(1);
}

const k6Bin = resolveK6Binary();
const scriptPath = SCENARIOS[target];
console.log(`[load:k6] Running ${k6Bin} run ${path.relative(process.cwd(), scriptPath)}`);

const result = spawnSync(k6Bin, ['run', ...extraArgs, scriptPath], {
  stdio: 'inherit',
  env: process.env,
});

if (result.error) {
  console.error('[load:k6] Failed to execute k6:', result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 1);

