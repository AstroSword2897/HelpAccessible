# V1-15: typed tiles: a caregiver types the words for a tile (owner, 2026-12-22)

## Request
- Owner decision 1 (2026-12-22): "Option A. Implement custom tile creation with arbitrary text, a selected or custom
  icon, and Talk speech output."
- Owner, after checking the camera (2026-12-22): "the tile section is still dropdown make it typing so that they can
  type whatever they want".

This builds on V1-9 (`V1-9-tile-photo-icons.md`): same panel, same picture rules, same table.

## Intended behaviour
### Caregiver (Configuration → "Make your own icons")
1. **Board** stays a list, because a tile has to live on a board. Only boards drawn as tiles are offered, as before.
2. **The "Tile" list becomes a text box, "Words on the tile".** While the caregiver types, the browser suggests
   that board's tiles (a suggestion list, not a dropdown that must be used).
3. When a picture is chosen, the words decide which tile it goes on. The words are trimmed, runs of spaces become
   one space, and letter case is ignored when comparing.
   - **The words match a tile already on that board:** the picture goes on that tile, exactly as in V1-9. The tile
     keeps its own words.
   - **The words match a typed tile already on that board:** that tile's picture is replaced.
   - **Otherwise:** a new tile is added to that board. It shows the picture and says the words.
4. **Rules for the words:** 1 to 60 characters, with no control characters. The messages are:
   - empty: the upload and camera buttons stay disabled;
   - too long: "Use up to 60 characters for the tile's words.";
   - control characters: "The tile's words can only contain letters, numbers, spaces and punctuation."
5. **The list "Your icons (N)"** shows typed tiles too, with their words and their board.
   - **Remove** on a typed tile removes that tile from the board, because it has no standard icon to fall back to.
     Its accessible name is "Remove the tile <words>".
   - **Remove** on a built-in tile still removes only the picture.
6. Typed tiles count towards the existing limit of 100 pictures per child.

### What is not built here
Option A also mentions a "selected" icon: choosing one of the app's built-in symbols instead of a photo. **That is
not built in this change.** A typed tile always has a photo or picture. Picking a built-in symbol needs a symbol
picker and is left for the owner to schedule.

### Tablet (Talk)
1. A typed tile appears on its board's **first page, after the board's own tiles**, with its picture and its words.
2. **Tapping it works exactly like a built-in phrase tile:**
   - it speaks the words exactly as typed;
   - the same tap pause applies, and the same "Message sent" note shows;
   - the same tap event and session log entry are recorded.
3. **A typed tile is never a safety tile.** Whatever its words (even "Help" or "SOS"), it never sends an SOS alert or
   a distress report. Only the built-in safety tiles do that, and nothing about them changes.
4. **Offline:** the tablet keeps, on that device, the last list of pictures and typed tiles it loaded for the child.
   A cold start without a connection still shows the typed tiles. Pictures already shown come from the browser's
   cache. If a picture can't load, the tile shows the standard icon and still shows and says its words.
5. Built-in boards, their tiles, their order and their words don't change.

## Storage
- **Same table, `child_tile_icons`, two new columns:** `board_id` and `words`.
  - Both are set for a typed tile and both are empty for a built-in tile. A database check enforces this.
  - A typed tile's id is `custom-` plus 32 random hexadecimal characters. The dashboard makes the id; the server
    checks its format. No built-in tile id starts with `custom-` (checked by test).
- **The columns go into migration 093.** 093 is not merged yet, and it is safe to re-run
  (`ADD COLUMN IF NOT EXISTS`, and the check is dropped and re-added). A database that already ran 093 (the local
  :3000 and test copies) picks up the columns by running 093 again.
- **Deletion:** typed tiles are deleted with the child. The table is already covered by the foreign-key cascade and by
  `childDataTables.ts`.

## API (changes to V1-9's routes)
- **`PUT /api/tile-icons/:tileId`** accepts `{ childId, imageBase64, boardId?, words? }`.
  - **Typed tile id:** needs `boardId` (a board drawn as tiles) and valid `words`. The server stores the words after
    the same trimming.
  - **Built-in tile id:** `boardId` and `words` are refused, so a caregiver can't rename a built-in tile.
- **`GET /api/tile-icons`:** each typed tile also carries `boardId` and `words`.
- Auth, ownership, the Child Mode rules, picture sanitising and the rate limit are unchanged.

## Tap events
- A typed-tile tap is sent as `communication_tap` with:
  - the board id;
  - the typed tile id;
  - page 0;
  - kind `phrase`;
  - the words as text.
- **Today the server refuses any tap whose tile isn't in the built-in catalog.** For a typed tile it accepts the tap
  when all of these hold:
  - the id has the typed format;
  - the board is drawn as tiles;
  - the kind is `phrase`;
  - the text follows the word rules.

  **Precedent:** spelled messages, whose free text is also accepted without a catalog lookup.
- `distress_reported` still requires a built-in distress tile, so a typed tile can never be one.
- **Behaviour patterns** count typed-tile taps like any other communication tap. The pattern code reads only counts
  and times, never the words, so no walled file changes.

## Privacy and safety
- The words are the caregiver's own text and may include names.
- **Where the words go:** they travel and are stored like the words of built-in tiles and spelled messages:
  - the picture row;
  - the tap event and its outbox message;
  - the child's session log;
  - the tablet's local copy of the list.
- **Where they never go:** server logs (the route logs only the step that failed) and metric labels. No metric uses
  the tile id or the words.
- **Rendering:** the words are always shown as text by React, never as HTML.
- The tablet's local copy is kept per child on that device, beside the tablet's existing saved choices (for example
  the last board).

## Responsibilities
- `shared/communicationBoards/typedTiles.ts` (new): the typed id format, word clean-up and rules, which boards can
  have typed tiles, and adding a child's typed tiles to a board. It has no network or storage code.
- `shared/tileIcons/contract.ts`: the optional `boardId` and `words` in the upload and the list.
- `shared/communicationBoards/validateTabletEvent.ts`: accepts typed-tile taps under the rules above.
- `migrations/093_child_tile_icons.sql`, `shared/schema.ts`: the two columns and the check.
- `server/routes/registerTileIconRoutes.ts` and the storage (memory and database): the API rules, and storing and
  returning the two fields.
- `client/src/lib/useTileIcons.ts`: returns the pictures and the typed tiles, and keeps the device copy for offline
  use.
- `client/src/pages/child/tablet/TalkModePanel.tsx`: draws the active board with its typed tiles.
- `client/src/components/dashboard/TilePicturesPanel.tsx`: the text box with suggestions, choosing the tile from the
  words, and the list rows.

## Tests (written first)
- **Typed tiles (shared):**
  - the id format: accepted and refused examples, and no built-in id is typed;
  - clean-up and the word rules, including the edges of 60 and 61 characters;
  - typed tiles are added after the board's own tiles on page 0, as phrase tiles that say their words;
  - another board's typed tiles are never added;
  - a board not drawn as tiles is never changed.
- **Tap check:**
  - a typed-tile tap, built the way the tablet builds it, is accepted;
  - it is refused as a safety tile, on the spelling or pain board, with too-long or untrimmed text, or with a bad id;
  - a typed distress report is refused.
- **API (memory storage):**
  - a typed tile is saved and listed with its words and board, and saving again replaces it;
  - it is refused without words, without a board, on a board not drawn as tiles, with words that are too long, or
    with a bad id;
  - a built-in tile with words is refused.
- **Postgres system test:**
  - the round trip;
  - the database check refuses a built-in id with words, and a typed id without them.
- **Tablet:**
  - the hook returns typed tiles;
  - with no connection it uses the device copy, and the copy is per child;
  - Talk shows the typed tile with its picture and words, and a tap hands over a tile that says the words.
- **Panel:**
  - words that match a built-in tile save to that tile, with no words sent;
  - new words save a typed tile with its words and board;
  - words that match a typed tile on that board replace it;
  - empty words disable the buttons;
  - words that are too long show the message and send nothing;
  - the suggestions list the board's tiles;
  - the list shows the typed tile with its board, and Remove is named "Remove the tile <words>".
- **Mutation checks:**
  - accept any tile id as typed;
  - skip the word rules on the server;
  - let a built-in tile take words;
  - put typed tiles on every board;
  - put typed tiles before the board's own tiles;
  - let a typed tile be a safety tile in the tap check;
  - ignore letter case wrongly when matching (always make a new tile);
  - never use the device copy;
  - share the device copy between children.

## Checks (2026-12-22)
- **Isolated full run.** The run used a fresh CI-built database on port 55432, the services, and `env -i`:
  - unit tests: 6328 of 6328 passed, none skipped;
  - system tests: 101 passed;
  - the 7 database TLS tests are skipped in that run and pass in `scripts/drill-db-tls.sh` (7 of 7).
- **Mutation checks: 15 of 16 caught.**
  - The one that survived is "replacing forgets the new words" in memory storage. It is equivalent: the route always
    passes both fields.
  - The database check without its `IS NOT NULL` tests was caught by the Postgres system test.
- **Browser, :3106 test copy** (migration 093 re-run, unchanged on a second run):
  - "Grandma's house" on Daily Activities was saved to a typed id and listed as "Grandma's house · Daily Activities".
    Its Remove button is named "Remove the tile Grandma's house".
  - "  turn on the   tv please " put the picture on the built-in `tv-on` tile.
  - On the tablet, the typed tile is the last tile (37 of 37) of Daily Activities and shows its picture.
  - A tap said the words, showed "Message sent", and was stored as a `communication_tap` with kind `phrase`, page 0
    and the words.
  - The device copy `auxel.tileIcons.<child>` was written.
- **The owner checked the computer camera window with a real camera** on the same copy.
