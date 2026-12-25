# V1-9: a caregiver's own photo or picture as a tile's icon (owner request 2026-12-21)

## Request
"add a custom icon feature to add whatever icon they want and keep the app feasible". Asked which kind, the owner
chose **"Own photo or picture"**: upload a photo, shrunk to about 256 px and under ~50 KB.

## Intended behaviour
### Caregiver (dashboard → Configuration → "Make your own icons")
**Where (owner request 2026-12-22):** "add the make your own icon option in the caregiver settings with an upload
availability as well"; chose **"Easy-to-find upload"**. The section is its own card, straight after "Child tablet —
communication boards". It is no longer at the bottom of the voice settings. It has two buttons:
- **Upload a photo or picture:** any picture file on the device.
- **Take a photo:** opens the camera on an iPad or phone (`capture="environment"`). On a computer it opens a live
  camera view in the page (see "Follow-ups" below).

1. **Pick a tile:** a board, then one of its tiles.
2. **Choose a photo or picture** from the device.
3. **The browser prepares it.** It crops to the centre square and draws it at 256 × 256 px. It then saves it as JPEG
   at quality 0.85, stepping down to 0.4 until it is at most **50 KB**.
   - Drawing on a canvas drops the file's metadata (for example EXIF location).
   - A picture that can't get under 50 KB even at quality 0.4 is refused with a plain message.
4. **Preview, then Save.** The list shows each tile with its picture and a **Remove** button. Remove brings back the
   standard icon.

### Tablet (Talk boards)
- **The picture replaces the tile's standard icon.** The tile's label stays and is still spoken; the image is
  decorative (`alt=""`), because the label already names the tile.
- **Only the pictures on screen load.** Each is a separate cached image (`loading="lazy"`). The list the tablet
  fetches holds only tile ids and versions, so boards stay light.
- **If a picture fails to load,** the tile shows its standard icon.

## Limits that keep the app feasible
| Limit | Value | Where |
|---|---|---|
| Size of one picture | ≤ 50 KB (51 200 bytes) | browser, server, database check |
| Dimensions | ≤ 512 × 512 (the browser sends 256 × 256) | server |
| Pictures per child | ≤ 100 (replacing one doesn't count) | server, 409 when exceeded |
| Format | JPEG only | browser output, server magic-byte check, database check |
| Writes | 20 per minute per caregiver | `tileIconWriteLimit` |

The worst case per child is 100 × 50 KB = 5 MB in Postgres; a typical board uses a few pictures.

## Storage
- **No new infrastructure.** One table in the existing Postgres database, `child_tile_icons` (migration 093). It
  does not use an object store.
- **Columns:** child_id, tile_id, image (`bytea`), width, height, sha256, created_at, updated_at.
- **Constraints:** unique (child_id, tile_id); checks on the size, dimensions and MIME type. The child_id foreign key
  is `ON DELETE CASCADE`.
- **Deletion:** the table is in `server/accountDeletion/childDataTables.ts`, so deleting an account or a child
  deletes the pictures.

## Privacy and security
- **The data is sensitive.** A photo can show the child or family, so it is the child's personal data.
- **Who can access it:**
  - only the caregiver who owns the child can list, read, save or remove pictures (`assertOwnsChild`);
  - in Child Mode, the tablet may only **read** (the list and the image). The fail-closed allowlist gets the two GET
    routes; writes stay blocked.
- **The server cleans every upload, even though the browser already does:**
  - it checks the JPEG markers;
  - it reads the dimensions from the frame header;
  - it removes APP1–APP15 and comment segments (EXIF, XMP, ICC, maker notes), keeping APP0 (JFIF);
  - it refuses anything else.
- **Serving:** `Content-Type: image/jpeg`, `X-Content-Type-Options: nosniff`, and
  `Cache-Control: private, max-age=31536000, immutable`. The URL carries the sha256 version, so a replaced picture
  gets a new URL.
- **Nothing leaves the app.** Pictures are never logged, never sent to a third party, and never used by the adaptive
  engine or ML.
- **Only ordinary phrase tiles.** A tileId must be a `phrase` tile on a board drawn as tiles; anything else gets 400.
  - Letters, pain-scale points and **safety tiles** (crisis and "help" tiles marked `safety`) keep their standard
    icons, so they always look the same. This is a conservative default the owner can change.
  - A tileId can appear on several boards ("I have something to say" is on three). Its picture shows on every board
    that has it, because it is the same phrase.

## API
| Method | Path | Body or query | Result |
|---|---|---|---|
| GET | `/api/tile-icons` | `?childId` | `[{ tileId, version, updatedAt }]` |
| GET | `/api/tile-icons/:tileId/image` | `?childId` | JPEG bytes, 404 if none |
| PUT | `/api/tile-icons/:tileId` | `{ childId, imageBase64 }` | `{ tileId, version, updatedAt }`. 400 invalid, 409 over the limit, 413 too large |
| DELETE | `/api/tile-icons/:tileId` | `?childId` | `{ ok: true }`, 404 if none |

## Responsibilities
| Unit | Responsibility |
|---|---|
| `shared/tileIcons/contract.ts` | Limits, tileId rule, wire schemas |
| `server/tileIcons/sanitizeJpeg.ts` | Validate a JPEG, read dimensions, strip metadata segments |
| `migrations/093_child_tile_icons*.sql`, `shared/schema.ts` | Table and checks |
| `server/storage/{types,db,memory}` | list, get, upsert, delete, count per child |
| `server/routes/registerTileIconRoutes.ts` | The four routes, ownership, limits |
| `server/security/childModeGate.ts` | Allow the two GETs in Child Mode |
| `client/src/lib/tileIconImage.ts` | Crop, resize and encode under 50 KB in the browser |
| `client/src/components/dashboard/TilePicturesPanel.tsx` | Caregiver UI |
| `client/src/components/child/BoardTileGrid.tsx` | Show the picture in place of the icon |

## Tests (first)
- **Sanitiser:**
  - accepts a real JPEG and reports its dimensions;
  - strips an inserted EXIF APP1 and a comment;
  - refuses PNG, truncated data, more than 50 KB, and more than 512 px.
- **Routes:**
  - the owner can save, list, read (bytes and headers) and remove;
  - another caregiver gets 403;
  - anonymous gets 401;
  - an unknown tileId gets 400, bad base64 400, a PNG 400, an oversized picture 413;
  - the 101st picture gets 409, but replacing one at the limit is allowed;
  - a new picture gets a new version.
- **Child Mode:** the GETs are allowed and PUT and DELETE are refused.
- **Account deletion** covers the table (the existing child-table coverage test).
- **Browser encoder:** steps the quality down until the picture fits, and refuses one that never fits.
- **Tablet:** a tile with a picture renders the image (`alt=""`) and keeps its label. Without one it renders the
  standard icon, and a load error falls back to it.
- **Caregiver panel:** preview, save and remove call the API.

## End-to-end record (2026-12-21, isolated run)
Run on its own port (:3106) against the code the owner's local copy runs (UI refresh, PIN-1 and V1-7) plus these
commits. The database was a copy of that copy's schema (no rows) with only migration 093 applied. A fake caregiver and
child were used; no app `.env`.

| Check | Result |
|---|---|
| Migration 093 on the real schema, then re-run | applied; re-run left the schema unchanged |
| 3000 × 3000 PNG (10.6 MB) chosen in Configuration → Tile pictures | browser preview shown; saved as a 13 254-byte 256 × 256 JPEG |
| Metadata | the colour profile Chrome adds was stripped by the server; the stored file starts with JPEG + JFIF only |
| Tablet (Talk, Daily Activities) | "Turn on the TV please" shows the picture (`alt=""`, lazy, 48 px like the icons); labels line up |
| Child Mode | writes refused (`CHILD_MODE_LOCKED`); reads are pinned to the tablet's child |
| Remove | list empty; image 404 |
| Found and fixed | an image URL without `v=` was cached for a year, so a removed picture could still load from the browser cache. Only the versioned URL is now cached for good |

## Follow-ups (owner, 2026-12-22)
The owner reported three problems with "Make your own icons" and approved these fixes. A free-text tile (any words,
spoken by Talk) is a separate design, V1-15, and nothing here changes what the child's board shows or says.

### What was found
- **"Failed to fetch" on Save picture.** The save went to the :3106 test copy after it had been stopped. :3000 never
  received a save (no tile-icon request in its log, no saved rows). The real defect: the panel showed the browser's
  raw error text instead of a plain message.
- **"Take a photo" did the same as upload on a computer.** Both buttons are file pickers. Phone and tablet browsers
  honour `capture="environment"` and open the camera; computer browsers ignore it and show the file picker.
- **The list of icons.** It already listed every saved icon for the child, across all boards, but had no heading and
  didn't say which board each tile is on.

### Intended behaviour
1. **Plain message when AuXel can't be reached.** Only when the request itself fails (no connection, server down),
   the panel says, in place of the browser's text:
   - loading: "Couldn't reach AuXel to load your icons. Check the connection, then reload the page."
   - saving: "Couldn't reach AuXel, so the picture wasn't saved. Check the connection, then press Save picture
     again." The prepared picture stays, so Save can be pressed again.
   - removing: "Couldn't reach AuXel, so the picture wasn't removed. Check the connection, then try again."

   A refusal from the server still shows the server's own message, as before.
2. **The list.** "Make your own icons" stays at the top. Below it, a heading "Your icons (N)" names the list, and each
   row shows the tile's words and the board (or boards) it is on.
3. **Camera on a computer.** Phones and tablets (a coarse pointer) keep the native camera. On a computer, "Take a
   photo" opens a "Take a photo" window:
   - it asks the browser for the camera and shows the live picture;
   - **Capture** shows the still photo with **Retake** and **Use photo**;
   - **Use photo** sends the photo through the same preparation as an upload (256 px square, at most 50 KB), then the
     usual preview and **Save picture**;
   - the camera is switched off whenever the window closes (any way) and after Use photo.

   If the camera can't start, the window says why and offers **Upload a photo instead** (the file picker):
   - permission refused: "The camera is blocked for this site. Allow it in the browser's address bar and press Try
     again, or upload a photo instead."
   - no camera: "No camera was found. Upload a photo instead."
   - camera in use: "The camera is being used by another app. Close that app and press Try again, or upload a photo
     instead."
   - not available on this page or browser (for example a page that isn't https or localhost): "This browser can't
     open the camera on this page. Upload a photo instead."
   - anything else: "The camera couldn't start. Press Try again, or upload a photo instead."

   **Try again** is offered except when the camera isn't available at all.

### Privacy
The live picture stays in the browser. Nothing is recorded or sent; only the prepared photo is sent, and only when
the caregiver presses Save picture.

### Responsibilities
- `TilePicturesPanel.tsx`: the plain messages (one helper that marks a failed request), the heading and board names,
  and choosing the native camera (phone, tablet) or the camera window (computer).
- `CameraCaptureDialog.tsx` (new): the camera window: start, show, capture, retake, use, stop, and the reasons it
  can't start. It hands back a picture file and knows nothing about tiles or saving.

### Tests (written first)
- A save, load or remove whose request fails shows the plain message, never "Failed to fetch"; after a failed save
  the preview stays.
- A server refusal still shows the server's message.
- The heading counts the icons; each row names its board.
- Computer: Take a photo opens the window; Capture shows Retake and Use photo; Retake goes back to the live picture;
  Use photo prepares the photo and shows the usual preview; the camera is stopped on close and after Use photo.
- Permission refused, no camera, camera in use, and no camera support each show their message and the upload
  fallback; Try again is offered except when there is no camera support.
- Phone or tablet: Take a photo is still the native camera input.
- **Mutation checks:** treat every failure as a lost connection; never stop the camera; send Retake to the still
  photo; always use the native camera; show the generic message for a refused permission; drop the board names.
