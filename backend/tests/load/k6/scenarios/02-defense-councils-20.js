import http from 'k6/http';
import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter, Rate, Trend } from 'k6/metrics';
import exec from 'k6/execution';
import {
  authHeaders,
  buildRubricScores,
  getBaseUrl,
  loginUsersBatch,
  safeJson,
} from '../lib/helpers.js';

const manifestData = new SharedArray('loadtest_manifest', () => [
  JSON.parse(open('../../.generated/manifest.json')),
]);

const BASE_URL = getBaseUrl();

// Metrics
const memberLockSuccess = new Counter('member_score_lock_success');
const idempotentReplayOk = new Counter('idempotent_replay_ok_total');
const scorebookLockSuccess = new Counter('scorebook_lock_success');
const pdfExportSuccess = new Counter('pdf_export_success');
const unexpected5xxTotal = new Counter('unexpected_5xx_total');
const unexpectedErrorRate = new Rate('unexpected_error_rate');

const scoreSaveMs = new Trend('score_save_ms', true);
const scoreLockMs = new Trend('score_lock_ms', true);
const scorebookLockMs = new Trend('scorebook_lock_ms', true);
const pdfExportMs = new Trend('pdf_export_ms', true);

export const options = {
  setupTimeout: '120s',
  scenarios: {
    // 20 councils * 3 scoring members each = 60 concurrent lecturer VUs
    twenty_councils_concurrent: {
      executor: 'per-vu-iterations',
      vus: 60,
      iterations: 1,
      maxDuration: '5m',
    },
  },
  thresholds: {
    // 20 councils * 5 students * 3 scorers = 300 member locks
    member_score_lock_success: ['count==300'],
    // 20 councils * 5 students = 100 chairman scorebook locks
    scorebook_lock_success: ['count==100'],
    // 20 councils * 5 students = 100 PDF exports (by chairman)
    pdf_export_success: ['count==100'],
    // 20 councils * 3 scorers = 60 idempotent replays (on first student per scorer)
    idempotent_replay_ok_total: ['count==60'],
    unexpected_5xx_total: ['count==0'],
    unexpected_error_rate: ['rate==0'],
    'http_req_duration{endpoint:grading_students}': ['p(95)<1000'],
    'http_req_duration{endpoint:score_sheet_get}': ['p(95)<1000'],
    score_save_ms: ['p(95)<2500'],
    score_lock_ms: ['p(95)<2500'],
    scorebook_lock_ms: ['p(95)<2500'],
    pdf_export_ms: ['p(95)<4000'],
  },
};

export function setup() {
  const m = manifestData[0];
  const allMembers = m.defenseTest.councils.flatMap((c) => c.members);
  const tokens = loginUsersBatch(BASE_URL, allMembers, m.password, 15);
  return { tokens };
}

function trackHttpHealth(res) {
  if (res.status >= 500 || res.status === 0 || res.status === 429) {
    unexpected5xxTotal.add(1);
    unexpectedErrorRate.add(1);
  } else {
    unexpectedErrorRate.add(0);
  }
}

export default function (data) {
  const def = manifestData[0].defenseTest;
  const vuIdx = exec.scenario.iterationInTest; // 0..59
  const councilIdx = Math.floor(vuIdx / 3); // 0..19
  const memberIdx = vuIdx % 3; // 0: CHAIRMAN, 1: SECRETARY, 2: REVIEWER

  const council = def.councils[councilIdx];
  const member = council.members[memberIdx];
  const token = data.tokens[member.email];
  const headers = authHeaders(token);

  // Small jitter (0-500ms) across 60 lecturers opening grading workspace
  sleep(Math.random() * 0.5);

  // 1. Load council student queue
  const queueRes = http.get(
    `${BASE_URL}/evaluations/grading-students?councilId=${council.councilId}`,
    { headers, tags: { endpoint: 'grading_students' } }
  );
  trackHttpHealth(queueRes);
  check(queueRes, {
    'GET grading-students 200': (r) => r.status === 200,
  });

  // 2. Grade and lock all 5 students in this council
  const ratio = 0.8 + memberIdx * 0.05; // 0.80, 0.85, 0.90
  const fullScores = buildRubricScores(def.rubricCriteria, ratio);
  const partialScores = buildRubricScores(def.rubricCriteria, ratio, 5);

  for (let sIdx = 0; sIdx < council.registrationIds.length; sIdx += 1) {
    const regId = council.registrationIds[sIdx];

    // 2a. Open score sheet
    const getSheetRes = http.get(`${BASE_URL}/evaluations/${regId}/score-sheet`, {
      headers,
      tags: { endpoint: 'score_sheet_get' },
    });
    trackHttpHealth(getSheetRes);
    check(getSheetRes, {
      'GET score-sheet 200': (r) => r.status === 200,
    });

    // 2b. Save draft 1 (partial criteria)
    const draft1Res = http.put(
      `${BASE_URL}/evaluations/${regId}/score-sheet`,
      JSON.stringify({
        scores: partialScores,
        generalComment: `LOADTEST draft 1 (${member.roleInCouncil})`,
        targetRubricVersion: def.rubricVersion,
      }),
      { headers, tags: { endpoint: 'score_sheet_save' } }
    );
    scoreSaveMs.add(draft1Res.timings.duration);
    trackHttpHealth(draft1Res);
    check(draft1Res, {
      'PUT score-sheet draft 1 200': (r) => r.status === 200,
    });

    sleep(0.2 + Math.random() * 0.3);

    // 2c. Save draft 2 (all 14 criteria)
    const draft2Res = http.put(
      `${BASE_URL}/evaluations/${regId}/score-sheet`,
      JSON.stringify({
        scores: fullScores,
        generalComment: `LOADTEST final (${member.roleInCouncil})`,
        targetRubricVersion: def.rubricVersion,
      }),
      { headers, tags: { endpoint: 'score_sheet_save' } }
    );
    scoreSaveMs.add(draft2Res.timings.duration);
    trackHttpHealth(draft2Res);
    check(draft2Res, {
      'PUT score-sheet draft 2 200': (r) => r.status === 200,
    });

    // 2d. Lock personal member score (with mandatory Idempotency-Key)
    const lockKey = `loadtest-member-lock-r${regId}-u${member.userId}`;
    const lockPayload = JSON.stringify({
      registrationId: regId,
      scores: fullScores,
      generalComment: `LOADTEST final (${member.roleInCouncil})`,
      targetRubricVersion: def.rubricVersion,
    });

    const lockRes = http.post(
      `${BASE_URL}/evaluations/member-score/lock`,
      lockPayload,
      {
        headers: authHeaders(token, { 'Idempotency-Key': lockKey }),
        tags: { endpoint: 'member_score_lock' },
      }
    );
    scoreLockMs.add(lockRes.timings.duration);
    trackHttpHealth(lockRes);
    if (lockRes.status === 200 || lockRes.status === 201) {
      memberLockSuccess.add(1);
    }
    check(lockRes, {
      'POST member-score/lock 200': (r) => r.status === 200 || r.status === 201,
    });

    // 2e. Verify idempotent replay on first student per scorer
    if (sIdx === 0) {
      const replayRes = http.post(
        `${BASE_URL}/evaluations/member-score/lock`,
        lockPayload,
        {
          headers: authHeaders(token, { 'Idempotency-Key': lockKey }),
          tags: { endpoint: 'member_score_lock_replay' },
        }
      );
      trackHttpHealth(replayRes);
      const replayBody = safeJson(replayRes);
      const okReplay = check(replayRes, {
        'idempotent replay status 200': (r) => r.status === 200,
        'idempotent replay flag true': () => Boolean(replayBody?.data?.idempotent),
      });
      if (okReplay) {
        idempotentReplayOk.add(1);
      }
    }
  }

  // 3. Chairman waits for all 3 scorers, locks scorebook, and exports PDF
  if (member.roleInCouncil === 'CHAIRMAN') {
    for (let sIdx = 0; sIdx < council.registrationIds.length; sIdx += 1) {
      const regId = council.registrationIds[sIdx];

      let allLocked = false;
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const pollRes = http.get(`${BASE_URL}/evaluations/${regId}/score-sheet`, {
          headers,
          tags: { endpoint: 'score_sheet_poll' },
        });
        trackHttpHealth(pollRes);
        const body = safeJson(pollRes);
        const activeCount = body?.data?.activeScorerCount ?? 3;
        const lockedCount = body?.data?.lockedScorerCount ?? 0;
        if (pollRes.status === 200 && lockedCount >= activeCount) {
          allLocked = true;
          break;
        }
        sleep(0.5);
      }

      check(allLocked, {
        'all 3 council scorers locked before scorebook lock': (v) => v === true,
      });

      const scorebookKey = `loadtest-scorebook-lock-r${regId}`;
      const sbRes = http.post(
        `${BASE_URL}/evaluations/${regId}/lock-scorebook`,
        JSON.stringify({}),
        {
          headers: authHeaders(token, { 'Idempotency-Key': scorebookKey }),
          tags: { endpoint: 'scorebook_lock' },
        }
      );
      scorebookLockMs.add(sbRes.timings.duration);
      trackHttpHealth(sbRes);
      if (sbRes.status === 200) {
        scorebookLockSuccess.add(1);
      }
      check(sbRes, {
        'POST lock-scorebook 200': (r) => r.status === 200,
      });

      // Export PDF score sheet
      const pdfRes = http.post(
        `${BASE_URL}/evaluations/${regId}/score-sheet/export-pdf`,
        JSON.stringify({}),
        {
          headers,
          tags: { endpoint: 'export_pdf' },
        }
      );
      pdfExportMs.add(pdfRes.timings.duration);
      trackHttpHealth(pdfRes);
      const pdfBody = safeJson(pdfRes);
      const pdfOk = check(pdfRes, {
        'POST export-pdf 200': (r) => r.status === 200,
        'export-pdf returned pdfUrl': () => Boolean(pdfBody?.data?.pdfUrl),
      });
      if (pdfOk) {
        pdfExportSuccess.add(1);
      }
    }
  }
}

