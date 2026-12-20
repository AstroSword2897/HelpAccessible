# Mail deliverability: what the code controls and what the sending domain must have

Status: proposed with PR "fix(mail): no tracking on transactional mail; production refuses a sandbox sender and
localhost links" (owner report 2026-12-01: a seed-list test scored LOW, 66.67% inbox, 26.00% spam, 7.33% missing).

## 1. Why mail lands in spam

Most of the score comes from **configuration**, not code:

| Cause | Where | Who fixes it |
|---|---|---|
| The sender is a Mailgun **sandbox** domain (`sandbox….mailgun.org`). Sandbox domains are for testing: they deliver only to authorised recipients, share Mailgun's reputation, and cannot carry the product's own SPF, DKIM or DMARC. | `EMAIL_FROM`, `MAILGUN_DOMAIN` | Owner: add a sending subdomain you control (for example `mg.<your domain>`) in Mailgun, publish its SPF (TXT), DKIM (TXT) and MX records, add a DMARC record on the parent domain (start at `p=none` with a report address, then tighten), wait for Mailgun to mark the domain verified, then point `EMAIL_FROM` and `MAILGUN_DOMAIN` at it. |
| Every link and the logo point to `https://localhost` (`PUBLIC_APP_URL`). Filters treat links to localhost, and links whose domain differs from the sender's, as phishing signals. | `PUBLIC_APP_URL` | Owner: the public https URL of the deployed app, on the same registered domain as the sender. |
| The new domain has no sending history. | Mailgun | Owner: send low volume first; Mailgun's dedicated-IP warm-up is only for high volume. |

The code adds two avoidable signals, fixed here:

1. **Tracking.** Requests to Mailgun never say "no tracking", so account-level click and open tracking (if turned
   on) rewrites the reset link through a tracking domain and adds a tracking pixel. For a security email that is
   both a spam signal and a privacy cost.
2. **Nothing stops production from mailing with a sandbox sender or localhost links.** Production already requires
   an https `PUBLIC_APP_URL`, and `https://localhost` passes that check.

## 2. Intended behaviour

- Every message sent through `sendMailgunMessage` (password reset, crisis alerts: all of it is transactional) carries
  `o:tracking=no`, `o:tracking-clicks=no` and `o:tracking-opens=no`.
- At start-up in production, when a mail transport is configured (Mailgun, SMTP or Resend),
  `assertMailDeliverabilityPolicy()` refuses to start when:
  - `MAILGUN_DOMAIN`, or the domain of the address in `EMAIL_FROM`, is a Mailgun sandbox domain; or
  - the host mail links are built from is local. That host comes from `PUBLIC_APP_URL`, else `APP_URL`, else
    `https://localhost`, the same order `getAppUrl()` uses. "Local" means:
    - `localhost`, a `.localhost` or `.local` name, with or without a trailing dot;
    - a loopback address (`127.0.0.0/8`, `::1`) or an unspecified address (`0.0.0.0`, `::`);
    - either of those written as an IPv4-mapped IPv6 address (`::ffff:127.0.0.1`).
- Development and test are unchanged: a sandbox sender and `https://localhost` still work locally.
- "Production" means `NODE_ENV=production`. That includes the `docker compose --profile app` stack and any staging
  host, so either one refuses to start with mail configured and a local or sandbox setting. To run such a stack
  locally, leave the mail transport unset. Whether staging may use a sandbox sender is an open owner decision.
- A production server with no mail transport is not checked: it sends no links. The deploy-rollback drill and the
  test-inbox probe boot production this way with `https://localhost`.
- The refusal names the setting, never its value.

## 3. Governance

- No change to what the emails say, who receives them, or the send and retry logic.
- A start-up refusal only in production, matching the other `assert…Policy` checks in `server/index.ts`.

## 4. Responsibilities

| Unit | Owns |
|---|---|
| `server/mailgun.ts` | The tracking options on every send |
| `server/mailDeliverabilityPolicy.ts` | The production refusal (sandbox sender, localhost links) |
| `server/index.ts` | Calling it with the other start-up policies |

## 5. Tests

- A send carries the three no-tracking options.
- Production with a sandbox `MAILGUN_DOMAIN`, or a sandbox address in `EMAIL_FROM`, is refused; the message names the
  setting and not the value.
- Production with `PUBLIC_APP_URL` of `https://localhost`, `https://127.0.0.1`, `https://app.local` is refused;
  a real https host is accepted.
- Development with the same values is accepted.

## 6. Mail library: nodemailer 10 (2026-12-06)

The SMTP transport (`server/passwordResetEmail.ts`) is moving from nodemailer 8.0.3 to 10.6.4. 8.0.3 has SMTP
command and header injection, address-parser recipient injection and DoS advisories, fixed in 10.x. This was sweep
finding R-1, part 2.

- **Intended behaviour: unchanged.** The same `createTransport` call (a URL, or host, port and user/pass), the same
  `requireTLS` rule in production, the same messages.
- **Breaking changes checked:**
  - **v9:** TLS certificates are now validated when nodemailer fetches remote content (attachment URLs, OAuth2,
    proxies). The app does none of these.
  - **v10:** requires Node 20 or newer. CI uses 20 and the Docker images use 22.
- **Tests:**
  - the SMTP TLS tests (`server/passwordResetEmail.smtpTls.test.ts`);
  - a real SMTP exchange into the local catcher (`test/synthetics/actions/readOtp.test.ts`);
  - the full suite and the production build.
