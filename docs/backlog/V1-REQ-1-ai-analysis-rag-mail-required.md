# V1-REQ-1: assessment AI analysis, RAG evidence and mail are required in V1

**Owner decision, 2026-12-19:**
- the assessment AI analysis is required for the V1 release;
- RAG source evidence is required for the V1 release;
- the mail system and inboxes are the bare minimum.

Recorded in `docs/v1_intel` §18 as A-17, A-18 and A-19. A-16 is left for the pending first-then card decision (board D-16).

## What was true before
| Item | Before | Where |
|---|---|---|
| Assessment AI analysis | Off in the V1.0 manifest. A-8: off in production until data governance approves a protected flow (§7.6). When on, the caregiver's free text went to OpenAI word for word, including the child's name (VERIFY-4) | `server/routes/registerAssessmentRoutes.ts`, `release/v1.0.features.json` |
| RAG evidence | Off in the V1.0 manifest. A-15: ships on once the §7.7 criteria pass on real, permitted sources | `shared/featureRegistry.ts`, `docs/rag/eval/EVAL_SPEC.md` |
| Mail | A production server with no mail settings started anyway. Password recovery, SOS alert emails and therapist invitations were then unavailable, with nothing at startup to say so | `server/mailDeliverabilityPolicy.ts`, `server/passwordResetEmail.ts` |
| Test Inbox | Development only (`NODE_ENV=development`). It reads a shared mailbox that receives password-reset mail. Removed by this change | `server/routes/registerMailRoutes.ts` |

## Intended behaviour
### 1. Assessment AI analysis is on in V1 (A-17, supersedes A-8)
- **V1.0 manifest:** `assessmentAiAnalysis: true`.
- **"A missing value never turns a feature on" still holds.** The V1.0 deployment sets
  `ASSESSMENT_AI_ANALYSIS=1` and `OPENAI_API_KEY`. The CI manifest check runs with the V1.0 release flags,
  so the check models that deployment.
- **Protected flow (§7.6):** before anything leaves the server, the text is pseudonymised:
  - each word of the child's profile name and of the caregiver's account name is replaced with `[child]` or
    `[caregiver]` (whole words, any case);
  - email addresses, phone numbers and dates are replaced with `[email]`, `[phone]` and `[date]`;
  - the request carries only the scale answers and the pseudonymised free text. It never carries the child id,
    the profile, or the account.
- **The model's reply is checked before anyone sees it:**
  - the summary must be text, 1 to 1,200 characters;
  - each domain score must be a whole number from 1 to 3, for a known domain only;
  - the support level must be 1, 2 or 3;
  - anything else, including a reply that isn't JSON, returns the existing fixed 502 "AI analysis is unavailable
    right now." It never returns a 500, and never echoes the model's text.
- **Limit, stated plainly:** pseudonymising removes the names AuXel knows, plus contact details and dates. It
  cannot reliably remove other people's names, a school's name or a surname typed differently. The caregiver
  disclosure and the OpenAI data-processing terms are therefore owner items; see "Still to do".

### 2. RAG evidence is on in V1 (A-18, applies A-15)
- **V1.0 manifest:** `ragEvidence: true`. The deployment sets `RAG_EVIDENCE=1` on the server and
  `VITE_RAG_EVIDENCE=1` in the client build.
- **Nothing about what RAG may do changes:**
  - it annotates and never selects (A-10, ADR-015);
  - with no approved passage it shows E3 ("no source evidence");
  - a retrieval failure never touches recommendations or Talk.
- **Release blocker:** V1.0 may not be released until a §7.7 run passes, under the clinician-signed
  `docs/rag/eval/EVAL_SPEC.md`, on real, permitted sources. A-15's "ships on once…" becomes "V1.0 waits
  for…"; it no longer means "ships off".

### 3. Mail is required in production (A-19)
- **A production server refuses to start without mail.** "Production" means `NODE_ENV` or `AUXEL_ENV` is
  `production`. "Mail" means a sender (`EMAIL_FROM`) plus one transport:
  - Mailgun (`MAILGUN_API_KEY` and `MAILGUN_DOMAIN`);
  - SMTP (`SMTP_URL` or `SMTP_HOST`);
  - Resend (`RESEND_API_KEY`).

  This is the same rule the sending code uses (`getPasswordResetMailServiceStatus`).
- **The error says why it matters:** password recovery, SOS alert emails and therapist invitations are sent by
  email. It names the settings, never their values.
- **One exception: a production-mode run on this machine.** `PUBLIC_APP_URL` (or `APP_URL`) is explicitly set to
  a local host, as the deploy drill does. Such a server cannot send working links to
  anyone. An unset address does not count, so a deployment cannot skip the rule by leaving it out.
- **The existing deliverability rules are unchanged:** no sandbox sender, and no local links in mail.
- **Inboxes:** caregivers' real inboxes are reached through the transport above. The Test Inbox is removed;
  see section 4.

### 4. The Test Inbox is removed (owner decision 2026-12-19, A-19)
AuXel is a cloud system for real users. A page that reads a shared mailbox of password-reset mail has no place
in it, in any environment.
- **Removed from the app:**
  - the page (`/dashboard/test-inbox`), its sidebar link and its hook;
  - the API (`/api/email/test-inbox`, `/api/email/test-inbox/:id`) and its contracts in `shared/routes.ts`;
  - the setting `MAILGUN_TEST_INBOX_RECIPIENT`.
- **Removed from the server's mail code:** the code that reads mail AuXel receives:
  - syncing Mailgun's stored messages;
  - fetching their content and attachments;
  - the "Mailgun test inbox" mailbox records.
- **The Mailgun webhook stays.** It still:
  - checks the signature, freshness and replay;
  - records delivery events, which is how a failed email records the provider's reason (MAIL-1).

  A "stored" event is recorded as a delivery event, and the message itself is never fetched or kept.
- **Removed from the tooling:**
  - the Test Inbox boundary probe (`scripts/probe-test-inbox-boundary.sh`) and its CI job: there is no boundary
    left to probe;
  - the synthetics' `test-inbox` code source. Synthetics read one-time codes from an SMTP sink. On a cloud
    staging environment they need another source; see "Still to do".
- **Kept for now:** the mail tables (`migrations/009`) and their storage methods. Nothing writes to them after
  this change. Dropping them is a migration with its own down step and an account-deletion review, so it is a
  separate change.

## Governance
- **Owner decisions:** A-17, A-18 and A-19 are the owner's decisions of 2026-12-19. No approver is recorded
  beyond that.
- **Still the owner's to give:** OpenAI data-processing terms, the clinician signature on EVAL_SPEC, and D6
  permission.
- **Guardrails kept:**
  - review-rules: no child data in logs, and the fixed client messages (SEC-09);
  - VERIFY-4: a key alone sends nothing;
  - A-10 and A-11: annotate-only, extractive retrieval;
  - the test inbox boundary (AUDIT-2).
- **§21H:** nothing here weakens a control:
  - the outbound flow gains pseudonymisation and reply checks;
  - production gains a startup check;
  - no flag default changes.

## Responsibilities
| Unit | Responsibility |
|---|---|
| `server/assessment/pseudonymise.ts` | Pure: free text, plus the names to remove, in; pseudonymised text out. No I/O |
| `server/assessment/aiReply.ts` | Pure: the model's raw reply in; a checked `{ summary, suggestedDomainScores?, suggestedSupportLevel? }` or `null` out |
| `registerAssessmentRoutes` analyze | Access check, flag and key check, then build the prompt only from the scale answers and pseudonymised text. A `null` reply gives the fixed 502 |
| `mailDeliverabilityPolicy` | Adds "production needs mail", with the local-host exception; the existing link and sandbox rules stay |
| `featureRegistry` / `release/v1.0.features.json` | V1.0 decisions: `assessmentAiAnalysis` and `ragEvidence` on |
| CI manifest steps | Run with the V1.0 release flags (`ASSESSMENT_AI_ANALYSIS`, `RAG_EVIDENCE`, `VITE_RAG_EVIDENCE` = 1) |

## Tests (written before the code)
- **Analyze, flag on:**
  - the outbound body contains none of: the child's name, the caregiver's name, an email, a phone number, a
    date;
  - it does contain `[child]`;
  - the deterministic path is unchanged.
- **Analyze reply:**
  - not JSON gives 502;
  - support level 7 gives 502;
  - a domain score of 0 gives 502;
  - an unknown domain gives 502;
  - an empty summary gives 502;
  - a good reply gives 200 with the values.
- **Pseudonymise:** whole words only ("Ada" never matches inside "Adam"); any case; several names; names of one or
  two letters are left alone (too risky to match); idempotent.
- **Mail policy:**
  - production with no mail is refused;
  - production with keys but no `EMAIL_FROM` is refused;
  - production with no mail and `PUBLIC_APP_URL=https://localhost` is allowed (drill, probe);
  - production with no mail and no URL set is refused;
  - development with no mail is allowed;
  - the error names settings, not values.
- **Registry and manifest:**
  - V1.0 has exactly these two on;
  - production with the release flags matches the file;
  - production with nothing set does not, and names both features.

- **Test Inbox removed:**
  - `/api/email/test-inbox` and `/api/email/test-inbox/:id` give 404 in development and production, signed in
    or not;
  - the webhook still answers, and still refuses a bad signature;
  - a stored event for any recipient is recorded as a delivery event, with no fetch of the message;
  - the sidebar has no Test Inbox link, even in a development build;
  - the synthetics refuse `SYNTHETICS_OTP_SOURCE=test-inbox`.

## Still to do for these items (owner or later work)
- **OpenAI terms (owner):** confirm OpenAI data-processing terms and zero data retention for the API key used.
- **Caregiver disclosure:** the assessment page shows, before sending, that notes go to OpenAI with names removed,
  and offers a way not to send. The wording needs owner approval.
- **RAG:**
  - D6 permission, or other permitted sources;
  - corpus ingestion;
  - the clinician signs EVAL_SPEC;
  - build the evaluation runner and pass a run.
- **Deployment settings:** the V1.0 deployment sets the flags above, the OpenAI key, and mail settings with a
  verified sending domain.
- **Synthetics on cloud staging:** they need a way to read one-time codes that is not a shared inbox in the app.
  Options: a Mailgun inbound route to a sink the synthetics alone can read, or a staging-only synthetic sign-in.
  This is an owner decision.
- **Mail tables:** drop them (`migrations/009`) and their storage methods in a separate migration change.
