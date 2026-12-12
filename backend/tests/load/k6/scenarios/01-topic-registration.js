import http from 'k6/http';
import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter, Rate, Trend } from 'k6/metrics';
import exec from 'k6/execution';
import { authHeaders, getBaseUrl, loginUsersBatch, safeJson } from '../lib/helpers.js';

const manifestData = new SharedArray('loadtest_manifest', () => [
  JSON.parse(open('../../.generated/manifest.json')),
]);

const BASE_URL = getBaseUrl();

// Business invariant counters
const contestedSuccessTotal = new Counter('contested_reg_success');
const contestedRejectedTotal = new Counter('contested_reg_rejected');
const quotaSuccessTotal = new Counter('quota_reg_success');
const quotaRejectedTotal = new Counter('quota_reg_rejected');
const throughputSuccessTotal = new Counter('throughput_reg_success');
const unexpected5xxTotal = new Counter('unexpected_5xx_total');
const unexpectedErrorRate = new Rate('unexpected_error_rate');
const regDurationMs = new Trend('registration_post_ms', true);

export const options = {
  setupTimeout: '120s',
  scenarios: {
    // 1. 30 students simultaneously target 1 single topic (maxStudents = 1)
    contested_single_topic: {
      executor: 'per-vu-iterations',
      vus: 30,
      iterations: 1,
      startTime: '0s',
      maxDuration: '60s',
      exec: 'runContestedSingleTopic',
    },
    // 2. 12 students simultaneously target 12 topics owned by 1 mentor (quota = 10)
    mentor_quota_10_boundary: {
      executor: 'per-vu-iterations',
      vus: 12,
      iterations: 1,
      startTime: '25s',
      maxDuration: '60s',
      exec: 'runMentorQuotaBoundary',
    },
    // 3. 38 students browse topics & register 38 distinct topics concurrently
    browse_and_register_throughput: {
      executor: 'per-vu-iterations',
      vus: 38,
      iterations: 1,
      startTime: '45s',
      maxDuration: '60s',
      exec: 'runBrowseAndRegister',
    },
  },
  thresholds: {
    contested_reg_success: ['count==1'],
    contested_reg_rejected: ['count==29'],
    quota_reg_success: ['count==10'],
    quota_reg_rejected: ['count==2'],
    throughput_reg_success: ['count==38'],
    unexpected_5xx_total: ['count==0'],
    unexpected_error_rate: ['rate==0'],
    'http_req_duration{endpoint:topics_list}': ['p(95)<1500'],
    'http_req_duration{endpoint:registration_throughput}': ['p(95)<2500'],
  },
};

export function setup() {
  const m = manifestData[0];
  const reg = m.registrationTest;
  const allStudents = [
    ...reg.contestedStudents,
    ...reg.quotaStudents,
    ...reg.throughputStudents,
  ];
  const tokens = loginUsersBatch(BASE_URL, allStudents, m.password, 16);
  return { tokens };
}

function submitRegistration(token, topicId, semesterId, endpointTag = 'registration_create') {
  const res = http.post(
    `${BASE_URL}/registrations`,
    JSON.stringify({ topicId, semesterId }),
    {
      headers: authHeaders(token),
      tags: { endpoint: endpointTag },
    }
  );
  regDurationMs.add(res.timings.duration);
  if (res.status >= 500 || res.status === 0 || res.status === 429) {
    unexpected5xxTotal.add(1);
    unexpectedErrorRate.add(1);
  } else {
    unexpectedErrorRate.add(0);
  }
  return res;
}

export function runContestedSingleTopic(data) {
  const reg = manifestData[0].registrationTest;
  const idx = exec.scenario.iterationInTest;
  const student = reg.contestedStudents[idx];
  const token = data.tokens[student.email];

  const res = submitRegistration(
    token,
    reg.contestedTopicId,
    reg.semesterId,
    'registration_contested'
  );
  const body = safeJson(res);

  if (res.status === 201 || res.status === 200) {
    contestedSuccessTotal.add(1);
  } else if (res.status === 400 || res.status === 409) {
    contestedRejectedTotal.add(1);
  }

  check(res, {
    'contested returns clean 201 or 400/409': (r) =>
      r.status === 201 || r.status === 200 || r.status === 400 || r.status === 409,
    'contested not 5xx': (r) => r.status > 0 && r.status < 500,
    'contested rejected msg valid': (r) =>
      r.status === 201 || r.status === 200 || Boolean(body && body.message),
  });
}

export function runMentorQuotaBoundary(data) {
  const reg = manifestData[0].registrationTest;
  const idx = exec.scenario.iterationInTest;
  const student = reg.quotaStudents[idx];
  const topicId = reg.quotaTopicIds[idx];
  const token = data.tokens[student.email];

  const res = submitRegistration(token, topicId, reg.semesterId, 'registration_quota');

  if (res.status === 201 || res.status === 200) {
    quotaSuccessTotal.add(1);
  } else if (res.status === 400 || res.status === 409) {
    quotaRejectedTotal.add(1);
  }

  check(res, {
    'quota returns clean 201 or 400/409': (r) =>
      r.status === 201 || r.status === 200 || r.status === 400 || r.status === 409,
    'quota not 5xx': (r) => r.status > 0 && r.status < 500,
  });
}

export function runBrowseAndRegister(data) {
  const reg = manifestData[0].registrationTest;
  const idx = exec.scenario.iterationInTest;
  const student = reg.throughputStudents[idx];
  const topicId = reg.throughputTopicIds[idx];
  const token = data.tokens[student.email];
  const headers = authHeaders(token);

  // Small stagger to simulate realistic browse wave
  sleep(Math.random() * 1.5);

  const listRes = http.get(`${BASE_URL}/topics?semesterId=${reg.semesterId}`, {
    headers,
    tags: { endpoint: 'topics_list' },
  });
  check(listRes, {
    'GET /topics 200': (r) => r.status === 200,
  });

  const detailRes = http.get(`${BASE_URL}/topics/${topicId}`, {
    headers,
    tags: { endpoint: 'topic_detail' },
  });
  check(detailRes, {
    'GET /topics/:id 200': (r) => r.status === 200,
  });

  sleep(0.2 + Math.random() * 0.4);

  const postRes = submitRegistration(
    token,
    topicId,
    reg.semesterId,
    'registration_throughput'
  );
  if (postRes.status === 201 || postRes.status === 200) {
    throughputSuccessTotal.add(1);
  }
  check(postRes, {
    'throughput register 201': (r) => r.status === 201 || r.status === 200,
  });

  const myRes = http.get(`${BASE_URL}/registrations/my?semesterId=${reg.semesterId}`, {
    headers,
    tags: { endpoint: 'registration_my' },
  });
  check(myRes, {
    'GET /registrations/my 200': (r) => r.status === 200,
  });
}

