import http from 'k6/http';
import ws from 'k6/ws';
import { check } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter } from 'k6/metrics';
import exec from 'k6/execution';
import { authHeaders, getBaseUrl, getWsUrl, loginUsersBatch, safeJson } from '../lib/helpers.js';

const manifestData = new SharedArray('loadtest_manifest', () => [
  JSON.parse(open('../../.generated/manifest.json')),
]);

const BASE_URL = getBaseUrl();
const WS_URL = getWsUrl();

const wsConnectedOk = new Counter('ws_connected_ok_total');
const wsErrors = new Counter('ws_errors_total');

export const options = {
  setupTimeout: '120s',
  scenarios: {
    // 60 council lecturers + 40 defense students listening concurrently via WebSocket
    ws_notifications_100_clients: {
      executor: 'per-vu-iterations',
      vus: 100,
      iterations: 1,
      maxDuration: '2m',
    },
  },
  thresholds: {
    ws_connected_ok_total: ['count==100'],
    ws_errors_total: ['count==0'],
  },
};

export function setup() {
  const m = manifestData[0];
  const lecturers = m.defenseTest.councils.flatMap((c) => c.members); // 60
  const students = m.defenseTest.students.slice(0, 40); // 40
  const users = [...lecturers, ...students];
  const tokens = loginUsersBatch(BASE_URL, users, m.password, 15);
  return { users, tokens };
}

export default function (data) {
  const idx = exec.scenario.iterationInTest;
  const user = data.users[idx];
  const token = data.tokens[user.email];

  const ticketRes = http.post(
    `${BASE_URL}/auth/ws-ticket`,
    JSON.stringify({}),
    {
      headers: authHeaders(token),
      tags: { endpoint: 'ws_ticket' },
    }
  );
  const ticketBody = safeJson(ticketRes);
  const ticket = ticketBody?.data?.ticket;
  check(ticketRes, {
    'ws-ticket 200': (r) => r.status === 200,
    'ws-ticket non-empty': () => Boolean(ticket),
  });

  if (!ticket) {
    wsErrors.add(1);
    return;
  }

  const holdMs = Number(__ENV.WS_HOLD_MS || 15000);
  const res = ws.connect(
    `${WS_URL}?ticket=${encodeURIComponent(ticket)}`,
    { headers: { Origin: 'http://localhost:5173' } },
    (socket) => {
      let sawConnectedEvent = false;
      socket.on('message', (msg) => {
        try {
          const parsed = JSON.parse(msg);
          if (parsed?.event === 'connected') {
            sawConnectedEvent = true;
            wsConnectedOk.add(1);
          }
        } catch (_err) {
          // ignore non-json frames
        }
      });

      socket.on('error', () => {
        wsErrors.add(1);
      });

      socket.setTimeout(() => {
        if (!sawConnectedEvent) {
          wsErrors.add(1);
        }
        socket.close();
      }, holdMs);
    }
  );

  check(res, {
    'WS status 101 Switching Protocols': (r) => r && r.status === 101,
  });
}

