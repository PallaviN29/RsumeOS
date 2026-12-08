# ResumeOS — StateSync Web

> **Hackathon Theme:** *StateSync Web: Websites That Resume Themselves* (Built for SpectoV National Hackathon 2026 – SNH-WD-01)  
> A collaborative **Dashboard Designer** SaaS that reconstructs a user's exact working state across devices, handles offline/online transitions seamlessly via IndexedDB + Service Worker, and surfaces visible conflict resolution & permission quarantine.

---

## Architecture

```mermaid
flowchart LR
  subgraph DeviceA["Device A (Laptop A)"]
    UI_A["React + Zustand + RGL + Recharts"]
    IDB_A[("IndexedDB: WorkingState + Outbox + HLC")]
    SW_A["Workbox Service Worker (PWA Offline)"]
    UI_A -->|"1. Optimistic Op + HLC Tick"| IDB_A
  end

  subgraph Server["Node + Express + ws Server"]
    WS["WebSocket Hub (/ws)"]
    REST["REST API (/api/*)"]
    SYNC["Sync & Merge Engine (HLC + baseVersion + RBAC)"]
    SQL[("SQLite (better-sqlite3 WAL)")]
    WS --> SYNC
    REST --> SYNC
    SYNC --> SQL
  end

  subgraph DeviceB["Device B (Tablet B)"]
    UI_B["React + Zustand + Resume Card"]
    IDB_B[("IndexedDB: WorkingState + Outbox + HLC")]
    UI_B --> IDB_B
  end

  IDB_A <-->|"push_ops / ack / broadcast_ops"| WS
  UI_A -->|"Debounced & sendBeacon Snapshots"| REST
  REST <-->|"GET /api/resume (Snapshot + Ops Since)"| UI_B
  WS <-->|"Live Presence, Conflicts, Permissions"| UI_B
```

---

## How State Reconstruction Works

Every user interaction emits a typed `Operation`:
```ts
{ id, dashboardId, deviceId, userId, hlcTimestamp, path, type: 'set' | 'insert' | 'delete' | 'move', value, baseVersion, serverSeq }
```

All 8 working-state dimensions live in a single serializable `WorkingState` reduced deterministically via `reduceOps(seedState, ops)`:
1. **Navigation**: `route`, `queryParams`, `backStack`, `activeDashboardId`.
2. **UI Position**: `scrollOffsets` (`canvas`, `inspector`), `openPanels`, `sidebarCollapsed`, `zoomLevel`.
3. **Workflow Stage**: 4-stage stepper (`design` → `connect` → `review` → `publish`) + per-stage checklist & progress.
4. **Selection & Mid-Drag**: `selectedWidgetIds`, `activeTool`, and `dragGhost` (persisted immediately to IndexedDB during drag for mid-drag crash recovery).
5. **Unsaved Drafts**: `dashboardTitleDraft`, `widgetEdits`, `filterDraft`, `inviteFormDraft`, `reviewNotesDraft`.
6. **Temporary Calculations**: What-If Calculator (`growthRatePct`, `churnOffsetPct`, `baseMultiplier`, `scenarioName`, `intermediateResults`) applied live to KPI/Line/Bar charts.
7. **Permissions**: `role` (`owner` | `editor` | `viewer`) and feature flags, re-validated server-side on reconnect and resume.
8. **Resumable Actions**: `pendingActions` (e.g., `publish_dashboard`, `invite_collaborator`) with status timeline (`pending` → `in-progress` → `done` or `quarantined`).

### Snapshot + Resume Flow
- **Client Persistence**: Every op updates IndexedDB (`workingState`, `outbox`, `localOps`, `hlc`) immediately, so reloading offline or after a hard tab kill recovers everything locally.
- **Server Snapshots**: Debounced every `~1s` plus immediate `visibilitychange` / `pagehide` / `beforeunload` delivery via `navigator.sendBeacon('/api/snapshots/beacon')`.
- **Cross-Device Resume**: Opening Device B calls `GET /api/resume`, reconstructs `reduceOps(latestSnapshot.state, opsSince)`, and displays the **Resume Card** with **Resume exact state**, **Preview diff**, and **Start fresh**.

---

## Conflict Resolution & Permission Strategy

- **Auto-Merge (No Prompt)**: Concurrent edits to *different* property paths merge automatically using per-property Last-Writer-Wins via Hybrid Logical Clocks (`compareHLC`), and widget ordering uses Base-36 **fractional indexing** (`generateKeyBetween`).
- **True Conflicts (Side-by-Side Modal)**: Detected on the server when an incoming op modifies a `path` whose committed `lastServerSeq > op.baseVersion` from a different `deviceId`. The Conflict Resolver modal displays **Mine vs. Theirs** with **Keep mine**, **Keep theirs**, **Merge both**, and **Apply to all similar**.
- **Delete-vs-Edit Conflicts**: Editing a widget deleted concurrently (or deleting one edited concurrently) triggers an explicit **Restore widget + edits** vs. **Confirm delete** resolution flow.
- **Permission Quarantine**: Before executing queued offline ops or pending Publish actions on reconnect, the server checks the user's current role. If downgraded while offline (e.g., `editor` → `viewer`), disallowed ops/actions are quarantined and surfaced in **Needs Attention** rather than failing silently.

---

## How to Run

### Prerequisites
- Node.js `>= 20` and npm `>= 10`

### Install & Start (Single Command)
```bash
npm install
npm run dev
```
- **Client (Vite + PWA):** `http://localhost:5173`
- **Server (Express + WS):** `http://localhost:4000`

### Unit Tests & Production Build
```bash
npm test          # Runs Vitest suite (HLC, fractional indexing, replay determinism, merge/conflicts, permissions)
npm run build     # Type-checks and builds shared, server, and client
npm start         # Runs single-service Express server serving client/dist, /api, /ws, and /health
npm run seed      # Resets SQLite database to clean demo seed
```

### Single-Service Deployment (Docker / Render)
- **Single Origin**: `server/dist/index.js` serves `client/dist`, `/api/*`, `/ws`, and `/health` on `PORT` (default `4000`).
- **Environment Variables**:
  - `PORT` — HTTP & WebSocket port
  - `DB_PATH` (or `DATA_DIR`) — persistent SQLite database path (e.g. `/var/data/resumeos.db`)
  - `AUTO_RESET_INTERVAL_MINUTES` — scheduled demo database reset interval in minutes (default `60`; set `0` to disable)
- **Docker**: `docker build -t resumeos . && docker run -p 4000:4000 -v resumeos_data:/var/data resumeos`
- **Render**: Blueprint included in `render.yaml` (`healthCheckPath: /health`, persistent disk at `/var/data`).

---

## 3-Minute Demo Script

1. **Login as Alice (Laptop A)**: Open `http://localhost:5173`, select **Alice Chen (owner)** and **Laptop A**, click **Enter Workspace**.
2. **Build Working State**: Move workflow stage to **Review**, click **What-If** and drag **Forecast Growth %** to `34%`, scroll down the canvas slightly, type a note in **Review Sign-off Notes**, and select **Monthly Revenue Trajectory**.
3. **Cross-Device Resume (Tablet B)**: Open a second window/incognito tab (or open **Split-Screen Demo** in the top nav), sign in as **Alice** on **Tablet B**. Observe the **"Resume where you left off"** banner. Click **Preview diff** to inspect all 9 state dimensions, then click **Resume exact state** — stage, selected widget, scroll position, calculator values, and drafts restore identically.
4. **Offline Survival & Reload**: Click **Simulate Offline** on Laptop A, edit the KPI widget title, change growth %, and click **Publish Dashboard** (observe `Publish: pending` & `Outbox` count). Reload the page while offline — everything persists via IndexedDB + Workbox Service Worker.
5. **Concurrent Conflict Resolution**: While Laptop A is offline with a KPI title edit (`"ARR Forecast — A"`), edit the same KPI title on Tablet B online (`"ARR Forecast — B"`). Click **Go Online** on Laptop A — the **Conflict Resolver** modal opens side-by-side. Click **Merge both** (or **Keep mine**) and inspect the op-log in **Sync Inspector** & **Replay**.
6. **Permission Quarantine**: On Laptop A (as Alice), open Inspector → **Access** tab and downgrade **Bob Rivera** from `editor` to `viewer` while Bob is offline with a queued **Publish**. Reconnect Bob — the action is quarantined in **Needs Attention** with a clear explanation.

---

## Known Limitations
- Demo authentication uses passwordless persona selection and signed local tokens rather than OAuth/OIDC.
- Single-workspace SQLite store (`server/data/resumeos.db`) is optimized for local/hackathon single-node execution rather than horizontal multi-region sharding.
- Mid-drag ghost recovery relies on `selection.dragGhost` updates persisted to IndexedDB (`~60ms` throttle), so a kill within the very first millisecond of pointerdown before the first drag frame may not capture a delta.
