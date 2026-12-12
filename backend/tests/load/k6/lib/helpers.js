import http from 'k6/http';
import { check } from 'k6';

export function getBaseUrl() {
  const raw = __ENV.BASE_URL || 'http://localhost:5000/api';
  return raw.replace(/\/+$/, '');
}

export function getWsUrl() {
  const base = getBaseUrl().replace(/\/api$/, '');
  return base.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:') + '/ws/notifications';
}

export function authHeaders(token, extraHeaders = {}) {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
}

/**
 * Login a batch of users sequentially in small chunks via http.batch
 * to keep setup() fast without saturating bcrypt/DB pool.
 */
export function loginUsersBatch(baseUrl, users, password, chunkSize = 12) {
  const tokens = {};
  for (let i = 0; i < users.length; i += chunkSize) {
    const chunk = users.slice(i, i + chunkSize);
    const reqs = chunk.map((u) => ({
      method: 'POST',
      url: `${baseUrl}/auth/login`,
      body: JSON.stringify({ email: u.email, password }),
      params: {
        headers: { 'Content-Type': 'application/json' },
        tags: { endpoint: 'auth_login' },
      },
    }));

    const responses = http.batch(reqs);
    for (let j = 0; j < responses.length; j += 1) {
      const res = responses[j];
      const user = chunk[j];
      let token = null;
      try {
        token = res.json('data.token');
      } catch (_err) {
        token = null;
      }
      const ok = check(res, {
        'setup login status 200': (r) => r.status === 200,
        'setup login has token': () => Boolean(token),
      });
      if (!ok) {
        throw new Error(
          `Setup login failed for ${user.email}: status=${res.status}, body=${res.body}`
        );
      }
      tokens[user.email] = token;
    }
  }
  return tokens;
}

/**
 * Build valid criterion score payload for v1_standard_14 (or partial draft).
 */
export function buildRubricScores(criteria, ratio = 0.85, limit = null) {
  const list = limit && limit > 0 ? criteria.slice(0, limit) : criteria;
  return list.map((c) => {
    const raw = c.maxScore * ratio;
    const rounded = Math.min(c.maxScore, Math.max(0, Math.round(raw * 4) / 4));
    return {
      criterionCode: c.code,
      score: rounded,
      comment: 'Loadtest evaluation check',
    };
  });
}

export function safeJson(res) {
  try {
    return res.json();
  } catch (_err) {
    return null;
  }
}

