# AuXel – Architecture & Spectrum-Wide Display

This document describes the intended application architecture and how the app is designed to support **people all over the autism spectrum**—different support levels, sensory needs, and communication abilities.

For the as-built layered diagram (L0–L8) and module-by-module deep dive, see [`docs/auxel-architecture.mmd`](docs/auxel-architecture.mmd) and the behavioral closed-loop guide in [`README.md`](README.md).

---

## System Architecture

```mermaid
flowchart TD
    subgraph Tablet_App["Tablet App - Child Interface"]
        AAC["AAC Communication Boards"]
        CoreTalk["Core Talk (4 intents)"]
        BoardPacks["Board Packs (image + hotspots)"]
        Tasks["Task/Activity Interface"]
        RewardUI["Token/Reward Visualization"]
        RoutineUI["Manual Routine Builder"]
    end

    subgraph Application_Layer["Application Layer"]
        CommModule["Communication Module"]
        CrisisModule["Crisis Module"]
        TaskModule["Behavior Tracking Module"]
        RewardModule["Reward System Module"]
        Analytics["Analytics Module"]
    end

    subgraph Data_Layer["PostgreSQL / SQLite"]
        DB["Profiles, Events, Patterns, Crisis"]
    end

    subgraph Dashboard["Parent/Caregiver Dashboard"]
        Charts["Visual Charts & Trends"]
        Logs["Communication & Task Logs"]
        Config["Configuration & Board Packs"]
    end

    AAC --> CoreTalk
    AAC --> BoardPacks
    CoreTalk --> CommModule
    BoardPacks --> CommModule
    BoardPacks -->|"safety tiles"| CrisisModule
    Tasks --> TaskModule
    RewardUI --> RewardModule
    RoutineUI --> TaskModule

    CommModule --> DB
    TaskModule --> DB
    CrisisModule --> DB
    RewardModule --> DB
    DB --> Analytics

    Analytics --> Charts
    Analytics --> Logs
    Config --> AAC
```

---

## Current Implementation Mapping

| Architecture component | Current implementation |
|------------------------|------------------------|
| **AAC Communication Board — Core Talk** | Child Tablet → **Talk** tab → **Core Talk**: four large buttons (need, distress, refusal, help); customizable icons/labels in Configuration; logs `communication_tap` + `session_logs`. |
| **AAC Communication Board — Board Packs** | Child Tablet → **Talk** tab → dropdown grouped by frequency (**Most of the time** / **Sometimes** / **Once in a while**): Daily Activities, Feelings, Conversational, Pain Scale, ICU, Mental Health, Simple, Alphabet/Spell. Image-backed boards with hotspot overlays; assets in `client/public/boards/`. |
| **AAC Board Registry** | `shared/communicationBoards/` — catalog, phrases, hotspot grid, server validation (`validateTabletEvent.ts`). Shared by client render and server ingest. |
| **Crisis — Child Safety Signal** | Mental Health safety tiles (`Suicide`, `Not safe`, `Abuse`, `Trauma`) → `POST /api/crisis/child-signal` → `child_safety_signal` crisis event + caregiver alert. Server resolves tile kind from registry (not client). |
| **Task/Activity Interface** | Child Tablet → **Learn** (prompts) and **Play** (games); driven by skill assessment complexity and domain focus. |
| **Token/Reward Visualization** | Not yet implemented; planned for Reward UI and Reward Module. |
| **Manual Routine Builder** | Not yet implemented; planned for Routine UI and Task Module. |
| **Communication Module** | `tablet_events` (`communication_tap` with `boardId`/`tileId`/`text`/`kind`), `session_logs`, voice TTS; profile `communicationBoard` settings (`enabledBoardIds`, `activeBoardId`). |
| **Behavior Tracking Module** | Session logs (prompt responses, game rounds); `behavior_events` (ABC); behavior intelligence pipeline (patterns → recommendations). |
| **Crisis Module** | `crisisEngine.ts`, `crisisAlerts.ts`; triggers: pattern threshold, caregiver SOS, recommendation neglect, **child safety signal**. |
| **Reward System Module** | Planned; no DB tables yet. |
| **Analytics Module** | Session logs + `tablet_events` aggregated for dashboard; behavior patterns; Logs and Visit Packet show board-pack taps. |
| **Data Layer** | PostgreSQL (or in-memory fallback); tables include `child_profiles`, `session_logs`, `tablet_events`, `behavior_events`, `care_plan_items`, `crisis_events`, and related Phase 3–4 tables. |
| **Dashboard – Charts & Logs** | Overview (charts, recommendations, SOS), Logs (activity + board taps), Visit Packet (clinician export), Configuration (profile, board packs, voice). |

---

## AAC Board Packs

Board packs extend the child tablet Talk tab beyond the four core intents. Each board is registered in `shared/communicationBoards/catalog.ts` with a **frequency tier**, **owning module**, and **layout**.

### Frequency tiers (child dropdown)

| Tier | Boards |
|------|--------|
| **Most of the time** | Core Talk, Daily Activities, Feelings |
| **Sometimes** | Conversational Phrases, Pain Scale |
| **Once in a while** | ICU, Mental Health (full), Simple Communication, Alphabet / Spell |

Caregivers enable or disable packs per child in **Configuration** (`enabledBoardIds` on `communicationBoard`).

### Data flow (one tile tap)

```
Child taps hotspot → TTS speaks phrase
                 → enqueue communication_tap { boardId, tileId, text, kind }
                 → POST /api/tablet/events (server validates against registry)
                 → tablet_events → analytics / behavior pipeline
                 → (if safety tile) POST /api/crisis/child-signal → crisis alert
```

### Source files

| Area | Files |
|------|--------|
| **Registry & validation** | `shared/communicationBoards/types.ts`, `catalog.ts`, `registry.ts`, `phrases.ts`, `gridHotspots.ts`, `validateTabletEvent.ts`, `index.ts` |
| **Core intents (legacy)** | `shared/communicationBoard.ts` |
| **Static images** | `client/public/boards/*.png` |
| **Tablet UI** | `client/src/pages/child/ChildTablet.tsx`, `client/src/components/child/BoardPicker.tsx`, `BoardImageRenderer.tsx`, `MessageBar.tsx`, `PainScaleComposer.tsx` |
| **Hooks** | `client/src/hooks/use-tablet-events.ts`, `use-tablet-events-list.ts`, `use-child-safety-signal.ts` |
| **Server** | `server/routes.ts` (ingest validation), `server/registerPhase4Routes.ts` (`/api/crisis/child-signal`) |
| **Tests** | `shared/communicationBoards/catalog.test.ts`, `server/crisisRoutes.test.ts` |

### Legal note

Board images are derived from third-party (Lingraphica) printable boards and retain their branding. Suitable for local/beta use. Public release requires permission or replacement with open AAC symbol sets (ARASAAC, Mulberry, OpenMoji).

---

## Display for People All Over the Spectrum

The app serves users across the full autism spectrum. **How we display and adapt the interface** is as important as the architecture.

### 1. **Child tablet (child-facing)**

- **Complexity levels**  
  Content and difficulty are driven by the **skill assessment** (recommended complexity and domain scores). Lower support needs → more options and steps; higher support needs → fewer, clearer choices and stronger structure.

- **Sensory and access**
  - **Sound**: Optional TTS and sound effects; can be turned off or reduced (profile: `sensoryPreferences.sound`).
  - **Visual**: Feedback (toasts, highlights) can be disabled (`visualFeedback: false`) for sensitivity.
  - **Motion**: Animations and transitions should stay minimal and optional where possible.
  - **Layout**: Large touch targets, clear labels, and consistent placement so the same actions stay in the same place.

- **Communication**
  - **Core Talk** remains the default AAC surface (want, no/stop, feel bad, help).
  - **Board packs** add phrase grids, feelings, pain scale, and clinical boards behind a frequency-grouped dropdown so caregivers can expose only what the child needs.
  - **Alphabet / spell** mode lets the child compose a message letter-by-letter before speaking.
  - **Safety tiles** on the Mental Health board trigger a calm acknowledgement for the child and an immediate caregiver alert — no alarming UI on the tablet itself.
  - Learn/Play are optional and can be hidden (`interfaceType: 'simple'`) for a communication-only experience.
  - Copy and visuals avoid figurative language and keep language literal and predictable.

- **Tasks and routines (planned)**
  - Task/Activity and Routine Builder will support visual schedules and step-by-step flows.
  - Display should scale: from single-step “one thing now” to multi-step routines, depending on profile/assessment.

- **Rewards (planned)**
  - Token/reward display must be simple and unambiguous (e.g. clear count, clear “done” state).
  - Avoid flashing or automatic animation; prefer caregiver-controlled or low-motion feedback.

### 2. **Caregiver dashboard**

- **Clarity over clutter**  
  Charts and logs should answer: “What did my child do?” and “What’s the trend?” without requiring prior analytics experience.

- **Board visibility**  
  Logs and Visit Packet show which board and phrase the child tapped (`tablet_events`). Configuration controls which packs appear on the tablet.

- **Language**  
  Use plain language and, where relevant, the same terms used in the skill assessment (e.g. support tier, domain names) so caregivers can align with reports and professionals.

- **Spectrum-aware defaults**  
  Defaults (e.g. complexity, sensory preferences, enabled board packs) should be safe for more sensitive users; caregivers can increase stimulation or complexity if needed.

### 3. **Data and personalization**

- **One profile per child**  
  All display and behavior (complexity, themes, sensory prefs, interface type, enabled boards) are per child profile so the same app can serve siblings or classrooms with different needs.

- **Assessment drives experience**  
  Skill assessment results explicitly control:
  - Which prompts and how many game rounds (Learn/Play).
  - Ordering of content by domain (e.g. more support in communication → communication-first prompts).
  - Recommended complexity level used across the tablet until the caregiver changes it.
  - Core Talk button order (lower domain scores surface first).

- **Future: tasks, routines, rewards**  
  When Task/Activity, Routine Builder, and Reward UI are implemented, they will:
  - Read/write through the same data layer (DB).
  - Respect the same profile and assessment settings (complexity, sensory, interface type).
  - Expose only the level of structure (e.g. number of steps, tokens) appropriate to the child’s assessed level.

---

## Summary

- **Architecture**: Tablet (Core Talk + board packs, Tasks, Reward UI, Routine UI) → Application modules (Communication, Behavior Tracking, Crisis, Reward, Analytics) → Database → Dashboard (Charts, Logs, Configuration).
- **AAC board packs**: Image-backed boards with hotspot overlays, frequency-grouped dropdown, server-validated `communication_tap` events, and safety-tile crisis routing.
- **Spectrum-wide display**: Every child-facing screen is driven by **profile + skill assessment** (complexity, domains, sensory preferences, interface type, enabled boards). Caregiver-facing screens stay clear and consistent so the same system works for people all over the spectrum.
