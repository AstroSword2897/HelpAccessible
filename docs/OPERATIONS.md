# Operations: host security, pen tests, and safety (AUX-4, AUX-5, AUX-6)

## AUX-5 — Antivirus & endpoint protection

The AuXel **web app does not install antivirus**. Protection belongs to:

- **Developer machines:** OS vendor updates, reputable AV if required by policy.
- **Production hosts:** Cloud provider hardening, minimal attack surface, SSH key auth only.

## AUX-4 — “Data breaches and hacking” experiments

**Do not** use production user data for adversarial experiments.

- Use **staging** environments with synthetic accounts.
- Engage **external penetration tests** or bug bounty programs for production.
- Follow **[SECURITY.md](./SECURITY.md)** and rate-limit behavior before publishing.

## AUX-6 — Safety procedures (operational)

Recommended org-level practices (outside the repo):

- Incident response playbook (who to notify, how to rotate `DATABASE_URL` and session secrets).
- Backup strategy for Postgres (Neon/Supabase automated backups).
- Access control: who can deploy and who can read production logs.

## Application-level safety (implemented)

- Rate limits on `/api` and stricter limits on auth routes — see `server/security/rateLimit.ts`.
- Session tokens stored hashed; password reset invalidates sessions.
- Child-profile **ownership checks** on data routes — see `assertOwnsChild` in `server/routes.ts`.

---

For **beta testing** logistics, see **[BETA_TESTING.md](./BETA_TESTING.md)**.
