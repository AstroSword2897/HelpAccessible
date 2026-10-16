# SEC-1: stored objects on local disk are private to the app and stay inside their root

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
- **Production is already protected** from local disk: `server/security/objectStorePolicy.ts`
  stops a production server (`NODE_ENV` or `AUXEL_ENV` production) from starting without
  `OBJECT_STORE_BUCKET`, and has its own tests. An earlier draft of this ticket said otherwise; that
  was wrong (the startup checks in `server/index.ts` hadn't been read). So the risk above is to
  development and test machines, which hold real recordings whenever someone records a voice.

## 2. Intended behaviour

1. **Private on disk.** The local root directory is `0700` and every object and metadata file
   `0600`, including a file that already existed with wider permissions. A root that already
   exists is tightened to `0700` when the store starts. Only the app's own user can read anything.
2. **Inside the root.** Every key is resolved against the root and refused unless the result is
   strictly inside it. Refused: empty keys, absolute paths, any key that resolves outside the root,
   and keys containing a NUL byte. A refused key throws `InvalidObjectKeyError` for put, get,
   delete and metadata alike; nothing is read, written or deleted.
3. **Production unchanged.** It never uses local disk (`objectStorePolicy`).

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
| `server/security/objectStorePolicy.ts` (existing, unchanged) | Refuses to start production without a bucket |

## 5. Tests (red first)

`server/objectStore.test.ts` (node environment, a temporary root per test):
- a stored object and its metadata are `0600` and the root `0700`; an existing `0644` file is
  `0600` after being written again; an existing `0755` root is `0700` once the store starts;
- `..`, nested `..`, absolute, empty, NUL, `.` and `voice/..` keys are refused by put, get, delete
  and metadata, and no file appears outside the root; a normal nested key still round-trips.

## 6. Evidence (2026-10-13)

- *Red before:* 10 of the 11 tests failed (files `644`, directories `755`, escaping keys accepted;
  the round trip passed). The escaping keys reached only the test's temporary parent directory.
- *Green after:* 11/11; `objectStorePolicy.test.ts` 2/2; typecheck and ESLint clean.
- *Mutations* (this worktree, `git status` clean before and after, restored with `git checkout --`):

  | # | Mutation | Result |
  |---|---|---|
  | M1 | A rewritten file keeps its old permissions | killed (1 test) |
  | M2 | No containment check | killed (4 tests) |
  | M3 | An existing root isn't tightened | killed (1 test) |
  | M4 | No separate absolute-path check | **survived**: an absolute key resolves outside the root and the containment check refuses it, so the separate check was removed |
  | M5 | New directories get the default mode | killed (1 test) |

- *Not covered:* a symbolic link placed inside the root that points outside it. Only the app's own
  user can create one inside a `0700` root. Disk encryption is an owner decision (§3).
