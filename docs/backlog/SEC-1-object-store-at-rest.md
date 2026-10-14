# SEC-1: stored objects on local disk are private to the app, stay inside their root, and production never falls back to disk by accident

_Tier A (child data at rest). Committed on `feat/s3-account-deletion` (PR #228), at the owner's
request: S3-3 deletes these objects, and this protects them while they exist. Absorbs VERIFY-8
(the containment check), which was deferred until routine photos; the owner asked for it now._

## 1. Problem (verified 2026-10-13)

The object store (`server/objectStore.ts`) holds child voice recordings
(`voice-samples/<childId>.<ext>`), raw caregiver email (`mail/messages/<id>/raw.eml`), parsed email
and attachments. Without `OBJECT_STORE_BUCKET` it writes them to local disk:

- **Readable by anyone on the machine.** Files are written with Node's default mode. On the
  owner's Mac that gives files `644` and directories `755`: any other account or process can read a
  child's voice. Executed with the same `fs` calls in a scratch directory.
- **Under the working directory**, `uploads/object-store/` (gitignored, so never committed).
- **No containment.** `join(root, key)` with a key holding `..` or an absolute path reaches outside
  the root (`join("/app/uploads/object-store", "voice/../../../etc/passwd")` is `/app/etc/passwd`).
  Not reachable today: voice keys are built from a numeric id and mail keys pass `safeFilePart`.
  One new caller that builds a key from input would make it reachable.
- **Silent fallback in production.** With no bucket, production uses local disk. The Compose `app`
  service sets no `OBJECT_STORE_*` variable and mounts no volume, so recordings would go into the
  container's filesystem (root-owned `/app`, the app runs as uid 10001): the write most likely
  fails, and anything that is written is lost with the container. Read from `Dockerfile` and
  `docker-compose.yml`; not run.

## 2. Intended behaviour

1. **Private on disk.** The local root directory is `0700` and every object and metadata file
   `0600`, including a file that already existed with wider permissions. A root that already
   exists is tightened to `0700` when the store starts. Only the app's own user can read anything.
2. **Inside the root.** Every key is resolved against the root and refused unless the result is
   strictly inside it. Refused: empty keys, absolute paths, any key that resolves outside the root,
   and keys containing a NUL byte. A refused key throws `InvalidObjectKeyError` for put, get,
   delete and metadata alike; nothing is read, written or deleted.
3. **Configured root.** `OBJECT_STORE_LOCAL_ROOT` sets the directory. Unset, development and tests
   keep `uploads/object-store/` under the working directory.
4. **Production refuses an accidental fallback.** With `NODE_ENV=production`, the server refuses to
   start unless `OBJECT_STORE_BUCKET` is set, or `OBJECT_STORE_LOCAL_ROOT` is set explicitly (an
   operator choosing local disk, for example a mounted, encrypted volume). Missing configuration
   never selects a storage location for child data. This matches the feature-registry rule:
   invalid configuration never enables anything.

## 3. Governance

- Review rules: child data, so Tier A (doc first, red test, mutation check in an isolated
  worktree, one file per commit).
- No historical data changes. Existing local files are tightened only when written again; the
  root's `0700` protects them all from the moment the store starts.
- Not in scope, and recorded as decisions for the owner:
  - **Encryption at rest.** `0700`/`0600` protects against other accounts on the machine, not
    against a stolen or imaged disk. Options: full-disk encryption on the host (FileVault, LUKS,
    encrypted cloud volumes), server-side encryption on the bucket, or application-level
    encryption of voice recordings (AES-256-GCM with a key kept outside the database; needs a key
    rotation and loss plan).
  - **S3 uploads** request no server-side encryption and no ACL; they rely on bucket defaults,
    which the repo can't show. Checking that the bucket is private and encrypted belongs in the
    deploy runbook.
  - **Mail blobs and account deletion.** S3-3 records voice-sample keys only. Whether mail
    connections belong to a caregiver account, and so must go with it, is unverified.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `server/objectStore.ts` `LocalObjectStore` | Owns its root: creates it `0700`, resolves and checks every key, writes files `0600` |
| `server/objectStore.ts` `assertObjectStoreConfigured` | Says whether the environment chose a storage location; throws in production when it didn't |
| `server/index.ts` | Calls the check before listening, so a misconfigured production server never starts |

## 5. Tests (red first)

`server/objectStore.test.ts` (node environment, a temporary root per test):
- a stored object and its metadata are `0600` and the root `0700`; an existing `0644` file is
  `0600` after being written again; an existing `0755` root is `0700` once the store starts;
- `..`, nested `..`, absolute, empty and NUL keys are refused by put, get, delete and metadata, and
  no file appears outside the root; a normal nested key still round-trips;
- production with no bucket and no local root throws; with either one it doesn't; development
  with neither doesn't.

## 6. Evidence

_Filled in after the change._
