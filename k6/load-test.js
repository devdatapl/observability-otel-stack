// Steady traffic mix against shop-api, used to feed the dashboards and to
// reproduce the latency incident described in docs/runbook-shop-api-slo.md.
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:8080';

// 404 is an expected answer for the "missing" requests, not a failure.
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }, 404));

export const options = {
  scenarios: {
    browse: {
      executor: 'constant-arrival-rate',
      rate: 20,
      timeUnit: '1s',
      duration: __ENV.DURATION || '10m',
      preAllocatedVUs: 20,
      maxVUs: 100,
    },
  },
  // The same objective as the SLO: k6 fails the run if it is violated.
  thresholds: {
    http_req_failed: ['rate<0.005'],
    'http_req_duration{name:report}': ['p(95)<250'],
  },
};

export function setup() {
  for (let i = 0; i < 20; i++) {
    http.post(`${BASE}/api/v1/items`, JSON.stringify({
      name: `item-${i}`, quantity: i + 1, price_cents: 100 * (i + 1),
    }), { headers: { 'Content-Type': 'application/json' } });
  }
}

// Share of traffic hitting the report endpoint (REPORT_SHARE=1 for the incident drill).
const REPORT_SHARE = Number(__ENV.REPORT_SHARE || 0.3);

export default function () {
  const roll = Math.random();
  let res;
  if (roll < REPORT_SHARE) {
    res = http.get(`${BASE}/api/v1/reports/inventory-value`, { tags: { name: 'report' } });
  } else if (roll < REPORT_SHARE + 0.1) {
    // 404s are expected client errors and must not count against availability.
    res = http.get(`${BASE}/api/v1/items/does-not-exist`, { tags: { name: 'missing' } });
  } else {
    res = http.get(`${BASE}/api/v1/items`, { tags: { name: 'list' } });
  }
  check(res, { 'no server error': (r) => r.status < 500 });
  sleep(0.1);
}
