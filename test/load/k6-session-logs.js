/**
 * k6 load script — exercises POST /api/session-logs under concurrency.
 * This is *system* load testing, not Vitest. Requires:
 *   - Server running (e.g. npm run dev)
 *   - K6_SESSION_COOKIE: raw `auxel_session=...` value from an authenticated browser session
 *   - BASE_URL (default http://localhost:3000)
 *
 * Install k6: https://k6.io/docs/get-started/installation/
 *
 *   BASE_URL=http://localhost:5000 K6_SESSION_COOKIE='auxel_session=YOUR_TOKEN' \
 *     k6 run test/load/k6-session-logs.js
 */
import http from "k6/http";
import { check, sleep } from "k6";

const base = __ENV.BASE_URL || "http://localhost:3000";
const cookie = __ENV.K6_SESSION_COOKIE || "";

export const options = {
  scenarios: {
    session_logs: {
      executor: "constant-vus",
      vus: Number(__ENV.K6_VUS || 10),
      duration: __ENV.K6_DURATION || "30s",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.05"],
    http_req_duration: ["p(95)<2000"],
  },
};

export default function () {
  if (!cookie) {
    console.warn("Set K6_SESSION_COOKIE to run authenticated load (see test/load/README.md)");
    return;
  }

  const payload = JSON.stringify({
    childId: 1,
    eventType: "communication",
    details: "k6 load test",
  });

  const res = http.post(`${base}/api/session-logs`, payload, {
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie.startsWith("auxel_session") ? cookie : `auxel_session=${cookie}`,
    },
  });

  check(res, {
    "status 201 or 400": (r) => r.status === 201 || r.status === 400,
  });
  sleep(0.3);
}
