# Gruveon Pulse — Testing & Demo Scenarios

> **Test Gmail Account:** `gruvesid@gmail.com`
> **Last Updated:** March 18, 2026 (Session 7 — Scenario 3 backend implemented: dashboard components run via Node.js LLM Connector, not Python AI service)
> **Purpose:** End-to-end testing guide covering the full Pulse flow — Gmail connect → live email sync → AI dashboard builder → health monitoring → GDPR → enterprise features.
> **Status Key:** ✅ Done | 🔄 In Progress | ⏳ Pending

---

## How Pulse Works (Quick Recap)

```
Gmail / Outlook
      ↓  (OAuth connect via Connectors Hub)
Pulse Project
      ↓  (BullMQ ingest every 4h or manual)
Email stored → Signals extracted → Sentiment scored → Health computed
      ↓
Dashboard Builder
      ↓  (natural language prompt → AI → render)
KPI Tile | Table | Chart | Insight Text  (auto-refresh every 10 min)
      ↓
Alerts → Slack / Teams / Email → CRM push → Action Items
```

---

## Progress Tracker

| # | Title | Tier | Status |
|---|-------|------|--------|
| 1 | Gmail + Outlook Connect, First Ingest, Ingest Log, Pause/Resume | Foundation | ✅ |
| 2 | Live Signal Detection — All 10 Subtypes, Sentiment, Velocity, Competitor Signals | Signal Engine | ✅ |
| 3 | Health Score KPI Dashboard | Dashboard | ✅ |
| 4 | Client Satisfaction Insight | Dashboard | ⏳ |
| 5 | Project Risk Report Table | Dashboard | ⏳ |
| 6 | Sentiment Trend Chart | Dashboard | ⏳ |
| 7 | RED Alert & Notification Config | Alerts | ⏳ |
| 8 | Custom Signal Rules | Rules Engine | ⏳ |
| 9 | Compare Multiple Projects | Comparative | ⏳ |
| 10 | Full Executive Intelligence Dashboard | Master Demo | ⏳ |
| 11 | Email Pagination, Search & Drill-Down | Email UX | ⏳ |
| 12 | Body Masking & Email Privacy (mask_emails) | Privacy | ⏳ |
| 13 | ReDoS Protection on Custom Rule Regex | Security | ⏳ |
| 14 | Compare Page — Max 6 Project Cap | Comparative | ⏳ |
| 15 | Signal Feedback & Accuracy Stats | ML Feedback | ⏳ |
| 16 | Webhook URL Validation (Slack / Teams) | Alerts | ⏳ |
| 17 | GDPR Data Erasure — Complete | Compliance | ⏳ |
| 18 | AI Chat (RAG over Project Emails) | AI Chat | ⏳ |
| 19 | Executive Summary Generation & PDF Export | Reporting | ⏳ |
| 20 | Contacts View — Aggregated by Sender | CRM | ⏳ |
| 21 | Action Items from Signals & Summaries | Workflow | ⏳ |
| 22 | Notes on Emails & Signals | Collaboration | ⏳ |
| 23 | SLA Rules & Response Time Monitoring | SLA | ⏳ |
| 24 | Data Retention & Auto-Purge | Data Mgmt | ⏳ |
| 25 | Command Center — Multi-Project Overview | Enterprise | ⏳ |
| 26 | Frontend Auth Token Caching & Rate-Limit Resilience | Infrastructure | ✅ |

---

## Environment

| Service | URL |
|---------|-----|
| Web UI | http://localhost:3001 |
| API | http://localhost:4001 |
| AI Service | http://localhost:8001 |

**Get API token (use your user ID):**
```bash
TOKEN=$(curl -s -X POST http://localhost:4001/api/auth/token \
  -H "Content-Type: application/json" \
  -d '{"email":"siddhrajsinh.atodaria@gruve.ai"}' | grep -o '"token":"[^"]*"' | cut -d'"' -f4)
echo $TOKEN

# Set project ID shortcut (update after creating project)
PROJECT_ID="your-project-uuid-here"
```

---

## Scenario 1: Gmail Connect & First Ingest ✅

**Tier:** Foundation
**Features:** Gmail OAuth2, Outlook OAuth2, Connectors Hub, Pulse project creation, BullMQ ingest worker, ingest log, pause/resume, scheduled ingest
**Test Account:** `gruvesid@gmail.com`
**Updated:** Session 6 — full screen-by-screen UI walkthrough added

> **How to read this scenario**
> Each step shows:
> - 🖥️ **On Screen** — what you see in the browser
> - 🖱️ **Action** — what to click / type
> - ✅ **Expected result** — what should happen
> - 🔍 **API verify** — optional curl to confirm via API

---

### PRE-REQUISITE A — Gmail: Google Cloud Console Setup (one-time)

1. Open [https://console.cloud.google.com/](https://console.cloud.google.com/)
2. Create a new project → name it `Gruveon Dev`
3. Left sidebar → **APIs & Services → Library** → search **"Gmail API"** → Enable
4. Left sidebar → **APIs & Services → Credentials**
5. Click **+ Create Credentials → OAuth 2.0 Client ID**
6. Application type: **Web application**, Name: `Gruveon Pulse Local`
7. Under **Authorized redirect URIs** → add:
   ```
   http://localhost:4001/v1/connectors/oauth2/callback/gmail
   ```
8. Copy **Client ID** and **Client Secret**

### PRE-REQUISITE B — Gmail: Add OAuth Credentials to `.env`

```env
OAUTH_GMAIL_CLIENT_ID=YOUR_CLIENT_ID_FROM_GOOGLE_CLOUD
OAUTH_GMAIL_CLIENT_SECRET=YOUR_CLIENT_SECRET_FROM_GOOGLE_CLOUD
```

Restart API: `pnpm dev` in `apps/api/`

### PRE-REQUISITE C — Gmail: OAuth Consent Screen

1. Google Cloud Console → **APIs & Services → OAuth consent screen**
2. User Type: **External** → App name: `Gruveon Pulse`
3. Scopes: add `https://www.googleapis.com/auth/gmail.readonly`
4. Test users: add `gruvesid@gmail.com`

### PRE-REQUISITE D — Outlook (Azure AD) Setup (one-time, optional)

1. Go to [https://portal.azure.com/](https://portal.azure.com/) → **Azure Active Directory → App registrations → New registration**
2. Name: `Gruveon Pulse Outlook`, Supported account types: **Multitenant**
3. Under **Redirect URIs**, add:
   ```
   http://localhost:4001/v1/connectors/oauth2/callback/outlook
   ```
4. Copy **Application (client) ID** → this is your `OAUTH_OUTLOOK_CLIENT_ID`
5. Go to **Certificates & secrets → New client secret** → copy value → `OAUTH_OUTLOOK_CLIENT_SECRET`
6. Go to **API permissions → Add permission → Microsoft Graph → Delegated**: add `Mail.Read`, `offline_access`, `User.Read`
7. Add to `.env`:
   ```env
   OAUTH_OUTLOOK_CLIENT_ID=YOUR_AZURE_CLIENT_ID
   OAUTH_OUTLOOK_CLIENT_SECRET=YOUR_AZURE_CLIENT_SECRET
   ```
8. Restart API

---

---

## PART A — Connect Gmail

---

### Step 1 — Navigate to Connectors Hub

🖥️ **On Screen:** Left sidebar navigation → click **"Connectors"**

You land on the Connectors page. It has two tabs at the top:
- **My Connectors** — shows your connected accounts
- **Marketplace** (or Add Connector) — shows all available connectors

🖱️ **Action:** If the page shows "No connectors yet", you are in the right place. Click the **Marketplace / Add Connector** tab.

---

### Step 2 — Find and Click the Gmail Connector

🖥️ **On Screen:** A grid of connector cards. Each card shows an icon, name, category badge, and a **"Connect"** button.

🖱️ **Action:**
1. In the search box at the top, type `Gmail`
2. Find the Gmail card
3. Click the **"Connect"** button on the Gmail card

A dialog/modal opens titled something like **"Connect Gmail"** or the connector name.

🖱️ **Action in the form:**
- **Name field:** Enter `gruvesid Gmail` (this is just a label for your reference)
- Click the **"Connect with Google"** button

✅ **Expected:** A Google OAuth popup opens in a new browser window.

> ⚠️ If the popup is blocked: click the browser's popup-blocked icon in the address bar and allow popups for `localhost:3001`.

---

### Step 3 — Authorize Google Account

🖥️ **On Screen (Google popup):**
- Google's "Choose an account" screen
- Then "Grant permissions" screen showing `gmail.readonly` scope

🖱️ **Action:**
1. Select `gruvesid@gmail.com`
2. Review permissions — click **"Allow"**
3. The popup closes automatically

✅ **Expected back in Gruveon:**
- Connector card for `gruvesid Gmail` now shows a **green dot** and **"Active"** status badge
- The connector appears in the **My Connectors** tab

🔍 **API verify:**
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/connectors/instances?connectorId=gmail" | jq '.[0]'
```
Expected: `{ "id": "...", "name": "gruvesid Gmail", "isActive": true }`

> ⚠️ If you see **"Access blocked"**: Go to Google Cloud Console → APIs & Services → OAuth consent screen → Test users → add `gruvesid@gmail.com`.

---

### Step 1b — (Optional) Connect Outlook Instead

🖱️ **Action:**
1. Connectors Marketplace → find the **Outlook** connector → click **"Connect"**
2. Enter a name (e.g. `Work Outlook`)
3. Click **"Sign in with Microsoft"** → authorize in the Microsoft popup
4. Connector shows **Active**

🔍 **API verify:**
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/connectors/instances?connectorId=outlook" | jq '.[0].isActive'
```
Expected: `true`

---

## PART B — Create a Pulse Project

---

### Step 4 — Navigate to Pulse

🖥️ **On Screen:** Left sidebar → click **"Pulse"**

You land on the Pulse projects list page. The header reads:

> **Pulse** — *Project signal intelligence — monitor client emails for escalation, sentiment, and risk.*

If no projects exist yet you'll see an empty state:
- Mail icon
- "No projects yet"
- "Create First Project" button

🖱️ **Action:** Click **"New Project"** (top-right) or **"Create First Project"** (empty state).

---

### Step 5 — Wizard Step 1: Account Details

🖥️ **On Screen:** A 3-step modal titled **"New Pulse Project"**

At the top is a step indicator:
```
[ 1 Account Details ] ──── [ 2 Email Source ] ──── [ 3 Alerts & Signals ]
```
Step 1 is active (highlighted).

🖱️ **Fill in the fields:**

| Field | Value | Notes |
|-------|-------|-------|
| **Project name** *(required)* | `gruvesid Inbox Monitor` | Shows as the card title in the project list |
| **Client / Account name** *(optional)* | `Gruve Internal` | Displayed on the project card below the name |
| **Description** *(optional)* | `Monitor incoming emails for signals` | Internal note only |
| **Account priority** *(required)* | Click **"Tier 1 — Critical"** | This sets the colored priority badge |

The 3 priority buttons are:
- 🔴 **Tier 1 — Critical**
- 🟡 **Tier 2 — Standard**
- ⚫ **Tier 3 — Low**

Selected button gets a primary-colored border.

🖱️ **Action:** Click **"Next →"** (bottom-right of dialog)

✅ **Expected:** Step 2 becomes active. Step 1 shows a ✅ checkmark icon.

---

### Step 6 — Wizard Step 2: Email Source

🖥️ **On Screen:** Step 2 — Email Source

**Provider toggle at the top:**
```
[ Gmail ]   [ Outlook ]
```

🖱️ **Fill in the fields:**

**1. Email provider:** Click **"Gmail"** (already selected by default)

**2. Gmail connector** *(required)*:
- A dropdown appears labeled **"Gmail connector"**
- Click the dropdown → select **"gruvesid Gmail"** (the connector you created in Step 2)
- If the dropdown shows: *"No Gmail connectors found. Add one in Connectors first."* → go back to Part A

**3. Email Filter section** (rounded bordered box labeled "EMAIL FILTER"):

| Field | Recommended value | What it does |
|-------|------------------|--------------|
| Monitor emails from (sender) | *(leave blank)* | Filter to one sender only — blank = all |
| Subject contains keyword | *(leave blank)* | Keyword filter on subject — blank = all |
| Max emails per sync | `100` | How many emails to fetch per ingest run (10–200) |

**4. Advanced: override with manual query** (optional):
- Click the "Advanced: override with manual query" toggle link to expand
- This reveals a monospace input where you can type Gmail search syntax directly
- Example: `is:inbox after:2026/01/01` — only inbox emails after Jan 2026
- The **Query preview** box below updates in real-time showing the full constructed query

**Query examples:**

| Query | Effect |
|-------|--------|
| `is:inbox` | Only inbox (excludes Sent, Spam, Drafts) |
| `from:client@example.com` | Only from a specific sender |
| `subject:project` | Only emails with "project" in subject line |
| *(blank)* | All mail in the mailbox |

🖱️ **Action:** Leave all optional fields blank for a full test. Click **"Next →"**

✅ **Expected:** Step 3 becomes active.

---

### Step 7 — Wizard Step 3: Alerts & Signals

🖥️ **On Screen:** Step 3 — Alerts & Signals

**Health thresholds** section (bordered box labeled "HEALTH THRESHOLDS"):
Three number inputs in a row:

| Field | Default | Meaning |
|-------|---------|---------|
| Window (days) | `7` | How many days of data to look at when computing health |
| 🟡 Amber at | `3` | Turn amber if ≥ 3 escalation signals in the window |
| 🔴 Red at | `5` | Turn red if ≥ 5 escalation signals in the window |

> **Tip for testing:** Set Amber at `1` and Red at `2` so even a single test email triggers a health change.

**Alert recipients** field:
- Enter `gruvesid@gmail.com` (or leave blank — you'll be notified by default)
- This email receives a branded RED alert when health turns red

**Project summary** section (bottom of dialog):
A read-only preview box confirms:
```
Project:   gruvesid Inbox Monitor
Client:    Gruve Internal
Priority:  Tier 1 – Critical
Provider:  Gmail
Query:     (all inbox emails)
Amber at:  3 escalations
Red at:    5 escalations
```

🖱️ **Action:** Click **"Create project"** (primary button, bottom-right)

The button shows a spinner briefly while creating. The dialog closes.

✅ **Expected:** You are redirected to the new project's detail page **OR** the project now appears as a card on the Pulse projects list.

🔍 **API verify:**
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects | jq '.projects[] | {id, name, connectorId, status}'
```
Expected: your project is listed with `"status": "active"`

---

## PART C — Project Detail Page

---

### Step 8 — Explore the Project Detail Page

🖥️ **On Screen:** Project detail page (e.g. `Gruve Pulse`)

---

#### Page Header

```
← [Back]   Gruve Pulse   [Tier 2 — Growth]
           Last ingested: 3/10/2026, 4:00:37 PM
```

| Element | Description |
|---------|-------------|
| ← Back arrow | Returns to the Pulse projects list |
| Project name | Large heading — the name you gave the project |
| Priority badge | Colored pill — `Tier 1 — Critical` (red) · `Tier 2 — Growth` (amber) · `Tier 3 — Low` (gray) |
| Last ingested | Timestamp of the most recent successful email sync |

---

#### Action Buttons — Exact Left-to-Right Order

The buttons appear in this fixed order across the top of the page (matching the live screenshot):

```
[ ↓ CSV ]  [ ↓ PDF ]  [ ✨ Summary ]  [ ⚡ Health ]  [ ⏸ Pause ]  [ ⊞ Dashboards ]  [ ⚙ Re-extract signals ]  [ 🔄 Ingest emails ]
```

| Order | Button | When to click | What it does |
|-------|--------|---------------|--------------|
| Left 1 | **↓ CSV** | After ingest | Downloads all emails + signals as a `.csv` spreadsheet |
| Left 2 | **↓ PDF** | After signals extracted | Downloads a branded PDF report of the project |
| Left 3 | **✨ Summary** | After signals extracted | AI writes an executive summary — risk themes + suggested actions |
| Left 4 | **⚡ Health** | ← **Step 3** — after Re-extract | Recomputes the GREEN / AMBER / RED health score from current signals |
| Left 5 | **⏸ Pause** | Any time | Stops the automatic 4-hour ingest scheduler — button becomes **▶ Resume** |
| Left 6 | **⊞ Dashboards** | After setup complete | Opens the AI Dashboard Builder for this project |
| Right 2 | **⚙ Re-extract signals** | ← **Step 2** — after Ingest | Scans every stored email and runs signal + sentiment extraction |
| Right 1 | **🔄 Ingest emails** | ← **Step 1** — always first | Connects to Gmail/Outlook and fetches new emails into the project |

> **New to this project? Use the buttons in this order:**
>
> **① 🔄 Ingest emails** → **② ⚙ Re-extract signals** → **③ ⚡ Health** → *(optionally)* **✨ Summary** → **⊞ Dashboards**

---

#### Getting Started Checklist

When a project has no data, a checklist card appears automatically below the Account overview. It mirrors the button workflow above:

```
✅ 1. Connect email source    — Gmail connected
☐  2. Ingest emails           — Click 'Ingest emails' to fetch emails      [🔄 Ingest now]
☐  3. Extract signals         — Click 'Re-extract signals' to analyse      [⚙ Re-extract]
☐  4. Compute health score    — Run health computation after signals        [⚡ Compute]
```

Each row has an inline shortcut button (same action as the top buttons). As steps complete, rows get a ✅ green checkmark and strikethrough. The checklist disappears once all 4 steps are done.

---

#### Account Overview Card

The **Account overview** card shows your project's configuration at a glance:

| Field | Example (live screenshot) |
|-------|--------------------------|
| Client / account | `Not set` (italic, muted) |
| Priority tier | `Tier 2 — Growth` (amber badge) |
| Email source | `Gmail` |
| Search / filter query | `is:inbox` (monospace code block) |
| Max emails per poll | `100` |

Click **✏️ Edit** (top-right of the card) to change client name, priority, search query, competitor names, Salesforce connector ID, or monitoring contact email.

---

#### KPI Stats Grid (5 tiles)

The 5 metric tiles are shown below the Account overview card:

```
┌─────────────────┬──────────────────┬──────────────┬─────────────────┬──────────────────┐
│      100        │       16         │      0       │       13        │      0.03        │
│ Emails ingested │  Escalations     │    Risks     │  Appreciation   │  Avg sentiment   │
│   (white)       │  (amber)         │  (red)       │  (green)        │  (white)         │
└─────────────────┴──────────────────┴──────────────┴─────────────────┴──────────────────┘
```

> Numbers above are from the live `Gruve Pulse` project (verified Session 6 — 100 emails, 16 escalations, 13 appreciation signals, avg sentiment +0.03).

These tiles update automatically after each **Ingest** + **Re-extract** cycle. They will all show `0` until you complete Steps 1 and 2.

---

### Step 9 — Trigger First Ingest (Button: 🔄 Ingest emails — rightmost)

🖱️ **Action:** Click the **"🔄 Ingest emails"** button — the **rightmost** button in the action row (blue primary button, RefreshCw icon)

> **Why rightmost?** The button order is designed left-to-right by output type (export → AI → health → settings → action). Ingest is the trigger that starts everything, so it sits at the far right for quick access.

🖥️ **On Screen while ingesting:**
- The "Ingest emails" button shows a spinning loader and is disabled
- A loading indicator may appear

⏱️ **Wait:** Ingest typically takes 5–30 seconds depending on how many emails are in the mailbox.

🖥️ **On Screen after ingest completes:**
- The button returns to normal (no spinner)
- **Getting started checklist** item 2 ("Ingest emails") gets a green ✅ checkmark and strikethrough
- The header timestamp updates: "Last ingested: just now"
- **KPI stats grid** updates: `Emails ingested: 25` (or however many were found)

✅ **Expected screen state after ingest:**
```
✅ 1. Connect email source  — gruvesid Gmail connected
✅ 2. Ingest emails         — 25 emails ingested
☐  3. Extract signals       — Click 'Re-extract signals' to analyse existing emails [Re-extract]
☐  4. Compute health score  — Run health computation once you have signals [Compute]
```

🔍 **API verify:**
```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/ingest \
  -d '{"sync": true}' | jq '{newCount, skippedCount, error}'
```
Expected: `{ "newCount": 25, "skippedCount": 0, "error": null }`

> `sync: true` — waits for ingest to finish and returns counts.
> `sync: false` (default UI behavior) — queues a BullMQ job immediately.

---

### Step 10 — Check the Ingest Log

🖥️ **On Screen:** Scroll down the project detail page to find the **ingest history** section (or check via API).

Each log entry shows:
- **Status:** `success` (green dot) or `failed` (red dot)
- **New:** number of new emails stored
- **Skipped:** number of duplicates skipped
- **Duration:** time taken (e.g. `4.2s`)
- **Date:** when it ran

🔍 **API verify:**
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/ingest-log \
  | jq '.log[0] | {status, new_count, skipped_count, error_message, started_at, completed_at}'
```
Expected:
```json
{
  "status": "success",
  "new_count": 25,
  "skipped_count": 0,
  "error_message": null,
  "started_at": "2026-03-16T10:00:00.000Z",
  "completed_at": "2026-03-16T10:00:05.000Z"
}
```

---

### Step 11 — View Emails in the Project

🖥️ **On Screen:** Scroll down the project detail page. You'll see the emails list section showing a table/list of ingested emails:

Each email row shows:
- Sender name
- Subject line (truncated)
- Received date
- Signal badges (empty until extraction runs)
- Sentiment indicator (empty until extraction runs)

🖱️ **Action:** Click any email row

✅ **Expected:** A **slide panel** opens from the right side of the screen showing:
- Email subject (bold heading)
- Sender + date
- Full email body (scrollable)
- Signal badges section (empty for now — will populate after Scenario 2)
- Sentiment section (empty for now)

Click the **×** or click outside to close the panel.

---

### Step 12 — Verify Stats Cards

🖥️ **On Screen (KPI stats grid):**
```
Emails ingested: 25  |  Escalations: 0  |  Risks: 0  |  Appreciation: 0  |  Avg sentiment: 0
```

Signal counts are 0 because signals haven't been extracted yet — that's Scenario 2.

🔍 **API verify:**
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  | jq '.stats | {emailCount, escalationCount, riskCount, appreciationCount, avgSentiment}'
```
Expected:
```json
{ "emailCount": 25, "escalationCount": 0, "riskCount": 0, "appreciationCount": 0, "avgSentiment": 0 }
```

---

### Step 13 — Compute Health Score (Button: ⚡ Health — 4th from left)

🖱️ **Action:** Click the **"⚡ Health"** button — the **4th button from the left** in the action row (Activity icon, labeled "Health")

🖥️ **On Screen:**
- Button briefly shows spinner
- A new **Account health card** appears (or updates if already visible):
  - Large colored badge: `GREEN` (80%) or `AMBER` or `RED`
  - Pulsing circle indicator (red if RED status)
  - Factor breakdown: Escalation factor / Sentiment factor / Delay factor
  - "Computed just now" timestamp

✅ **Expected:** Health shows `GREEN` initially (0 escalations = no risk).

🔍 **API verify:**
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/health \
  | jq '{score:.score, scoreNumeric:.history[-1].score_numeric}'
```
Expected: `{ "score": "green", "scoreNumeric": 100 }`

---

### Step 14 — Back to Project List — Verify Card

🖱️ **Action:** Click the ← back arrow at the top of the project detail page.

🖥️ **On Screen (Pulse projects list):**

Your project card now shows:
```
┌──────────────────────────────────────────────────────────┐
│  🟢 [Activity icon]  gruvesid Inbox Monitor              │
│  [TIER 1]  Gruve Internal · GREEN · Gmail                │
│  Last ingested: just now                                 │
│                                         [Ingest] [>]    │
└──────────────────────────────────────────────────────────┘
```

Key badges to verify:
- **Health badge** — colored text: `GREEN` / `AMBER` / `RED`
- **Connector badge** — `Gmail` or `Outlook`
- **Priority badge** — `TIER 1` / `TIER 2` / `TIER 3`

---

### Step 15 — Pause and Resume the Project

🖥️ **On Screen:** Navigate back into the project detail page.

🖱️ **Action: Pause** — Click the **"Pause"** button (⏸ icon) in the top action row.

✅ **Expected:**
- Button changes to **"Resume"** (▶ icon)
- A **"Paused"** amber badge appears next to the project name in the header
- API confirms: `"status": "paused"`

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID | jq '.status'
# Expected: "paused"
```

> **What pausing does:** The 4-hour automatic ingest scheduler skips paused projects. No new emails will be fetched until resumed. Manual ingest via the button is also blocked.

🖱️ **Action: Resume** — Click **"Resume"** button.

✅ **Expected:**
- Button returns to **"Pause"**
- "Paused" badge disappears
- `"status": "active"`

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID | jq '.status'
# Expected: "active"
```

---

### Step 16 — Run Second Ingest (Verify Deduplication)

🖱️ **Action:** Click **"Ingest emails"** again on the same project.

✅ **Expected:**
- Ingest completes with `newCount: 0, skippedCount: 25`
- Email count on the stats card stays at 25 (no duplicates added)
- Ingest log shows a new entry with `new_count: 0`

```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/ingest \
  -d '{"sync": true}' | jq '{newCount, skippedCount}'
```
Expected: `{ "newCount": 0, "skippedCount": 25 }` — dedup is working via `message_id`.

---

### Step 1b (Outlook) — Create Pulse Project from Outlook Connector

If you connected an Outlook account in Step 1b, create a second project for it:

🖱️ **Action:** Pulse → **"New Project"** → Wizard Step 2 → click **"Outlook"** provider tab → select your Outlook connector instance.

In the **Email Filter** section:
- **Folder field:** Enter `Inbox` (Outlook folder name, case-sensitive)
- Leave other fields blank

🔍 **API verify (after creating):**
```bash
OUTLOOK_CONN_ID=$(curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/connectors/instances" | jq -r '[.[] | select(.connectorId=="outlook")][0].id')

curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects \
  -d "{
    \"name\": \"Outlook Inbox Monitor\",
    \"connectorId\": \"outlook\",
    \"connectorInstanceId\": \"$OUTLOOK_CONN_ID\",
    \"config\": {\"folder\": \"Inbox\"}
  }" | jq '{id, name, connectorId}'
```

---

### ✅ Scenario 1 Complete When:

**Connectors:**
- [ ] Gmail connector shows **Active** (green dot in My Connectors)
- [ ] OAuth consent screen accepted without errors

**Project creation:**
- [ ] Project visible in Pulse list with correct name, priority badge, and Gmail/Outlook badge
- [ ] `connectorId` and `connectorInstanceId` set correctly (verify via API)

**Ingest:**
- [ ] First ingest: `newCount > 0`, `skippedCount: 0`
- [ ] Ingest log shows `status: success` with duration
- [ ] Getting started checklist item 2 gets ✅ checkmark on screen
- [ ] Stats card shows `emailCount > 0`

**Health & UI:**
- [ ] Health score computed — `GREEN` / `AMBER` / `RED` badge visible
- [ ] Health badge visible on project list card
- [ ] Connector type badge (`Gmail` or `Outlook`) visible on project card
- [ ] Clicking an email row opens the right-side slide panel
- [ ] Email body visible in slide panel

**Pause / Resume:**
- [ ] Pause shows "Paused" amber badge + blocks scheduler
- [ ] Resume returns to "active"

**Dedup:**
- [ ] Second ingest returns `newCount: 0, skippedCount: N`

---

### Common Issues

| Issue | Fix |
|-------|-----|
| OAuth popup blocked | Allow popups for `localhost:3001` in browser settings |
| `redirect_uri_mismatch` | Add `http://localhost:4001/v1/connectors/oauth2/callback/gmail` in Google Cloud Console |
| `Access blocked: This app is blocked` | Add `gruvesid@gmail.com` as a **Test user** in Google Cloud Console → OAuth consent screen |
| Connector dropdown empty in wizard | Go to Connectors first and connect Gmail — then come back |
| 0 emails after ingest | The Gmail search filter may be too restrictive — try leaving all filter fields blank, or use `is:inbox` |
| Ingest shows error in log | Check API logs (`pnpm dev` output in `apps/api/`) for the full error. Usually an expired OAuth token — reconnect the connector. |
| Outlook: `invalid_grant` | Token expired — delete connector and reconnect; Outlook tokens expire if unused for 90 days |
| Outlook: 0 emails | Set `config.folder = "Inbox"` exactly (case-sensitive); verify the Outlook account has emails in that folder |
| **Pulse page shows infinite loading spinner** | **Fixed (Session 5):** JWT is now cached in `sessionStorage`. Open DevTools → Application → Session Storage → confirm `gruveon_api_token` key exists. If missing, port 4001 is likely not running. |
| **"Too many requests" error in API logs** | **Fixed (Session 5):** Rate limit raised from 100 → 500 req/min globally. |

---

## Scenario 2: Live Signal Detection ✅

**Tier:** Signal Engine
**Features:** Rule-based extraction, all 10 built-in subtypes, sentiment scoring, velocity delta, competitor signals, custom rules integration, LLM fallback, signal filtering, re-extract endpoint
**Prerequisite:** Scenario 1 complete — project created and at least 1 email ingested
**Updated:** Session 6 — full screen-by-screen UI walkthrough added, backend verified

> **How to read this scenario**
> - 📧 **Send email** — compose and send to `gruvesid@gmail.com`
> - 🖥️ **On Screen** — what you see in the browser
> - 🖱️ **Action** — what to click / type
> - ✅ **Expected result** — what should happen
> - 🔍 **API verify** — optional curl to confirm

---

> **Backend verification summary (Session 6)**
>
> | Test | Result |
> |------|--------|
> | `GET /signals` — byType aggregates | ✅ 5 subtypes returned (appreciation:thank×13, escalation:blocked×1, escalation:delay×1, escalation:issue×8, escalation:urgent×6) |
> | `GET /signals` — recent list includes `confidence`, `raw_span`, `velocity_delta` | ✅ All fields present in each row |
> | `GET /signals?byType=escalation` — type filter | ✅ Only escalation subtypes in `byType`, only escalation rows in `recent` |
> | `GET /signals?recent=5` — limit | ✅ Returns at most N results |
> | `GET /signals/:signalId` — single signal detail | ✅ Returns nested `email` + `sentiment` objects |
> | `GET /signals/feedback-stats` — routing guard (`next()`) | ✅ Returns JSON `{total,correct,false_positive,missed,accuracy_pct}` — not captured by wildcard `:signalId` route |
> | Project stats flat fields | ✅ `escalationCount`, `riskCount`, `appreciationCount`, `avgSentiment` in `.stats` |

---

---

## PART D — Signal Engine Reference

---

### Complete Built-in Signal Rules Reference

> Source: `apps/api/src/services/pulse/signal-extractor.ts` — the exact regexes used.

| Signal Type | Subtype | Exact Keywords / Patterns | Confidence |
|-------------|---------|--------------------------|------------|
| `escalation` | `urgent` | urgent, asap, critical, immediate, **pressing** | 0.90 |
| `escalation` | `delay` | delayed, behind schedule, slipping, delay, late | 0.85 |
| `escalation` | `blocked` | blocked, dependency, waiting on, stuck, **impasse** | 0.90 |
| `escalation` | `issue` | issue, problem, concern, incident, **outage** | 0.85 |
| `escalation` | `missed_deadline` | missed deadline, overdue, deadline passed, failed to deliver | 0.90 |
| `appreciation` | `thank` | thank you, thanks, appreciate, grateful, thank | 0.95 |
| `appreciation` | `positive` | great job, excellent, well done, outstanding, **fantastic** | 0.90 |
| `risk` | `budget` | budget overrun, cost overrun, over budget, **budget concern** | 0.90 |
| `risk` | `change_request` | change request, scope change, scope creep, **additional scope** | 0.85 |
| `risk` | `resource` | resource shortage, **staffing**, understaffed, capacity issue | 0.85 |

> All patterns use word boundaries (`\b`) — "cancelling" does NOT match "cancel". "pressing" matches exactly `\bpressing\b`.

### Sentiment Scoring Reference

Sentiment is computed by counting positive and negative keywords in the full email body text:

| Label | Condition | Score range |
|-------|-----------|-------------|
| `positive` | score > 0.15 | 0.15 → 1.0 |
| `neutral` | −0.15 ≤ score ≤ 0.15 | ~0 |
| `negative` | score < −0.15 | −1.0 → −0.15 |

**Positive keywords:** great, excellent, thanks, thank, appreciate, success, happy, good, positive, resolve, fixed

**Negative keywords:** bad, failed, urgent, critical, blocked, delayed, issue, problem, concern, worried, unhappy, disappoint

---

## PART E — Send Test Emails

---

### Step 1 — Prepare and Send the 7 Test Emails

📧 Open your email client (e.g. Gmail web in a different browser tab) and send all 7 emails below **to** `gruvesid@gmail.com`. Use any sending address you like.

These 7 emails are designed to cover all 10 signal subtypes plus neutral (no-signal) and sentiment edge cases.

---

**Email A — Tests: `escalation:urgent` + `escalation:blocked`**

```
To:      gruvesid@gmail.com
Subject: URGENT: Project delivery blocked

This is a critical and pressing matter. We are blocked waiting on client
approval and the situation has reached an impasse. We must resolve this ASAP.
```

> **Why it triggers signals:**
> - `escalation:urgent` — keywords: "critical", "pressing", "ASAP"
> - `escalation:blocked` — keywords: "blocked", "impasse"
>
> **Expected sentiment:** negative (critical, blocked are negative keywords)

---

**Email B — Tests: `escalation:delay` + `escalation:missed_deadline`**

```
To:      gruvesid@gmail.com
Subject: Delivery is slipping

The project is delayed and behind schedule again. We missed the deadline
that was due last Friday. The milestone is now overdue and we failed to deliver.
```

> **Why it triggers signals:**
> - `escalation:delay` — keywords: "delayed", "behind schedule", "slipping"
> - `escalation:missed_deadline` — keywords: "missed the deadline", "overdue", "failed to deliver"
>
> **Expected sentiment:** negative (delayed, failed are negative keywords)

---

**Email C — Tests: `escalation:issue`**

```
To:      gruvesid@gmail.com
Subject: Production outage affecting client

There is an incident on the production system causing an outage. The client
has raised a concern and it is now a major problem we need to resolve.
```

> **Why it triggers signals:**
> - `escalation:issue` — keywords: "incident", "outage", "concern", "problem"
>
> **Expected sentiment:** negative (problem, concern are negative keywords)

---

**Email D — Tests: `risk:budget`**

```
To:      gruvesid@gmail.com
Subject: Budget discussion

We are experiencing a budget overrun and the project is now over budget.
There is also a budget concern raised by the finance team due to a cost overrun.
```

> **Why it triggers signals:**
> - `risk:budget` — keywords: "budget overrun", "over budget", "budget concern", "cost overrun"
>
> **Expected sentiment:** neutral to negative (concern is a negative keyword)

---

**Email E — Tests: `risk:change_request` + `risk:resource`**

```
To:      gruvesid@gmail.com
Subject: Scope and staffing update

There is a scope creep issue and a change request for additional scope.
The team is understaffed and there is a resource shortage causing capacity issues.
Staffing levels need to be reviewed urgently.
```

> **Why it triggers signals:**
> - `risk:change_request` — keywords: "scope creep", "change request", "additional scope"
> - `risk:resource` — keywords: "understaffed", "resource shortage", "staffing", "capacity issue"

---

**Email F — Tests: `appreciation:thank` + `appreciation:positive` + positive sentiment**

```
To:      gruvesid@gmail.com
Subject: Great work on the project!

Thank you for the outstanding work. The team has been fantastic and I really
appreciate the effort. Great job on the delivery — well done everyone! Excellent result.
I am grateful for your dedication.
```

> **Why it triggers signals:**
> - `appreciation:thank` — keywords: "Thank you", "appreciate", "grateful"
> - `appreciation:positive` — keywords: "outstanding", "fantastic", "Great job", "well done", "Excellent"
>
> **Expected sentiment:** positive (thank, appreciate, excellent, great — all positive keywords)

---

**Email G — Tests: Neutral text (negative test — should produce ZERO signals)**

```
To:      gruvesid@gmail.com
Subject: Weekly status update

The team completed the review session today. All tasks were documented.
The client was updated on progress. No major blockers reported this week.
```

> **Why NO signals:**
> This email intentionally contains none of the trigger keywords. It should result in 0 signals.
>
> **Expected sentiment:** neutral (no positive or negative keywords)

---

## PART F — Ingest & Extract via UI

---

### Step 2 — Ingest the New Emails

🖥️ **On Screen:** Navigate to your Pulse project detail page (`/pulse/projects/{id}`)

🖱️ **Action:** Click the **"Ingest emails"** button (blue primary button, RefreshCw icon, top-right action row)

⏱️ **Wait** for the ingest to complete (~5–15 seconds).

✅ **Expected after ingest:**
- "Last ingested: just now" timestamp updates in the header
- Getting started checklist item 2 stays ✅ (already ingested before)
- KPI stats: **Emails ingested** count increases by 7 (the new test emails)

🔍 **API verify:**
```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/ingest \
  -d '{"sync": true}' | jq '{newCount}'
```
Expected: `{ "newCount": 7 }` (or however many test emails arrived)

---

### Step 3 — Re-extract Signals via UI Button (Button: ⚙ Re-extract signals — 2nd from right)

🖥️ **On Screen:** Same project detail page

🖱️ **Action:** Click the **"⚙ Re-extract signals"** button — the **2nd button from the right** in the action row (CPU/Zap icon, labeled "Re-extract signals"). Hover shows a tooltip explaining what it does.

> **Button order reminder:**
> ```
> [ CSV ] [ PDF ] [ ✨ Summary ] [ ⚡ Health ] [ ⏸ Pause ] [ ⊞ Dashboards ] [ ⚙ Re-extract signals ] [ 🔄 Ingest emails ]
>                                                                               ↑ click this (step 2)   ↑ you already did this (step 1)
> ```

⏱️ **Wait** for extraction to complete (~5–20 seconds depending on email count).

✅ **Expected on screen after extraction:**
- A green success banner appears at the top of the page:
  ```
  ✅  Extracted signals from 32 emails  (0 failed)       [×]
  ```
  (Or amber if some failed)
- Getting started checklist item 3 ("Extract signals") gets a ✅ checkmark
- The **"Recent signals"** card appears below the KPI grid — this was not visible before
- The **"Top risk keywords"** card appears with colored badges

If you prefer the API:
```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals/reextract | jq
```
Expected: `{ "processed": 32, "failed": 0, "total": 32 }`

---

### Step 4 — Read the Recent Signals Card

🖥️ **On Screen:** Scroll down the project detail page. A new card has appeared:

**"Recent signals"** card header shows:
- ⚠️ amber "Recent signals" label (with AlertTriangle icon)
- Feedback accuracy stats (once you start rating signals): `N rated`, accuracy badge

**Signal list** (scrollable, max 280px height):

Each signal item in the list shows:
```
☐  [escalation: urgent]    URGENT: Project delivery blocked   (Sarah Li)
     "...This is a critical and pressing matter. We are blocked..."
```

**Badge color coding:**
| Signal type | Badge color |
|------------|-------------|
| `escalation:*` | 🔴 Red (destructive) |
| `risk:*` | ⚫ Outline (black border) |
| `appreciation:*` | ⚫ Secondary (gray) |

**What to verify in the list:**
- You should see signals from Emails A, B, C, D, E, F
- Email G (neutral status update) should NOT appear in the signal list (no keywords matched)
- Each item shows: badge label, email subject, sender name, and a 2-line snippet

---

### Step 5 — Click a Signal to Open the Email Slide Panel

🖱️ **Action:** Click on any signal item in the Recent Signals card

🖥️ **On Screen:** A **slide panel opens from the right** side of the screen.

The slide panel shows:
```
┌─────────────────────────────────────────────┐
│  URGENT: Project delivery blocked           │
│  Sarah Li · Mon, 16 Mar 2026 10:00 AM      │
│─────────────────────────────────────────────│
│  Signals detected:                          │
│  [escalation: urgent]  [escalation: blocked]│
│─────────────────────────────────────────────│
│  Sentiment: ● negative  (score: −0.30)      │
│  Velocity: +0.10 vs previous (improving)    │   ← only in threaded conversations
│─────────────────────────────────────────────│
│  Email body:                                │
│  This is a critical and pressing matter.    │
│  We are blocked waiting on client...        │
│  (full scrollable body text)                │
└─────────────────────────────────────────────┘
```

**Key elements to verify:**
| Element | What to check |
|---------|---------------|
| Signal badges | Correct type + subtype badges (e.g. `escalation: urgent`) |
| Sentiment dot | Red dot = negative, gray = neutral, green = positive |
| Sentiment score | Number between −1.0 and 1.0 |
| Velocity delta | Only visible for emails in the same thread as a prior email |
| Email body | Full untruncated body text |

Close the panel by clicking **×** or clicking outside.

---

### Step 6 — View Signals Breakdown by Type

🖥️ **On Screen:** Same project page. Scroll down to find the **"Top risk keywords"** card.

It shows colored badge pills like:
```
[escalation: urgent (3)]  [escalation: issue (8)]  [risk: budget (2)]
[appreciation: thank (13)]  ...
```

🔍 **API verify — all 10 subtypes breakdown:**
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals | jq '.byType'
```
Expected after sending the 7 test emails:
```json
[
  {"signal_type": "escalation", "subtype": "urgent",          "count": 1},
  {"signal_type": "escalation", "subtype": "blocked",         "count": 1},
  {"signal_type": "escalation", "subtype": "delay",           "count": 1},
  {"signal_type": "escalation", "subtype": "missed_deadline", "count": 1},
  {"signal_type": "escalation", "subtype": "issue",           "count": 1},
  {"signal_type": "risk",       "subtype": "budget",          "count": 1},
  {"signal_type": "risk",       "subtype": "change_request",  "count": 1},
  {"signal_type": "risk",       "subtype": "resource",        "count": 1},
  {"signal_type": "appreciation","subtype": "thank",          "count": 1},
  {"signal_type": "appreciation","subtype": "positive",       "count": 1}
]
```

🔍 **API verify — filter by type:**
```bash
# Only escalation signals (byType counts + recent rows both scoped)
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals?byType=escalation" \
  | jq '{byTypeCount: (.byType | length), recentCount: (.recent | length)}'

# Limit to last 5 signals
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals?recent=5" \
  | jq '.recent | length'
```

---

### Step 7 — Verify Individual Signal Detail via API

🔍 **API verify — single signal full detail:**
```bash
SIGNAL_ID=$(curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals \
  | jq -r '.recent[0].id')

curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals/$SIGNAL_ID" | jq
```
Expected shape:
```json
{
  "id": "a3cbaf6d-...",
  "signal_type": "escalation",
  "subtype": "urgent",
  "confidence": 0.9,
  "snippet": "...This is a critical and pressing matter...",
  "raw_span": "critical",
  "feedback": null,
  "feedback_at": null,
  "created_at": "2026-03-16 10:00:00",
  "email": {
    "id": "...",
    "subject": "URGENT: Project delivery blocked",
    "sender_name": "...",
    "sender_email": "...",
    "received_at": "Mon, 16 Mar 2026 10:00:00 +0000"
  },
  "sentiment": {
    "score": -0.3,
    "label": "negative",
    "velocity_delta": null
  }
}
```

> **Field meanings:**
> - `confidence` — how certain the rule-based extractor is (0.85–0.95 for built-in rules)
> - `snippet` — 200-char window of text around the matched keyword
> - `raw_span` — the exact matched keyword (e.g. `"critical"`, `"ASAP"`)
> - `velocity_delta` — sentiment change vs. previous email in same thread (`null` if no thread)

> **Routing note (Session 6):** `GET /signals/feedback-stats` is protected by a routing guard. Even though `GET /signals/:signalId` is registered first, passing `feedback-stats` as the ID calls `return next()` so the correct handler responds.

---

### Step 8 — Verify KPI Stats Updated

🖥️ **On Screen:** KPI stats grid at the top of the project detail page now shows:
```
Emails ingested: 32  |  Escalations: 5  |  Risks: 3  |  Appreciation: 2  |  Avg sentiment: −0.05
```

Numbers in color:
- Escalations: amber-600
- Risks: red-600
- Appreciation: emerald-600

🔍 **API verify:**
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  | jq '.stats | {emailCount, escalationCount, riskCount, appreciationCount, avgSentiment}'
```
Expected:
```json
{
  "emailCount": 32,
  "escalationCount": 5,
  "riskCount": 3,
  "appreciationCount": 2,
  "avgSentiment": -0.05
}
```

---

### Step 9 — Compute Health Score with Signals Present

🖱️ **Action:** Click **"Compute Health"** button (Activity icon) in the top action row.

🖥️ **On Screen:** The **Account health** card updates:

With 5 escalations in the window (threshold was Amber: 3, Red: 5):
```
Account health
RED  (score: 0%)
● (pulsing red indicator)
Computed: just now

Factor breakdown:
  Escalation factor: 0.0
  Sentiment factor: 0.5
  Delay factor: 1.0
```

> **Tip:** If you set Amber at 1, Red at 2 during project creation, even 1 test email triggers health changes.

✅ **Expected:** Health turns AMBER or RED (because you have escalation signals).

🔍 **API verify:**
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/health \
  | jq '{score:.score, numeric:.history[-1].score_numeric}'
```

---

### Step 10 — View Trends Chart

🖥️ **On Screen:** Scroll down further. The **Trends (30 days)** card appears with two tabs.

**Tab 1 — Signals by type (default):**

A **stacked bar chart** shows:
- X-axis: dates (last 30 days)
- Y-axis: signal count
- Stacked bars per day:
  - 🔴 Red layer = escalation signals
  - 🟡 Amber layer = risk signals
  - 🟢 Green layer = appreciation signals

Today's bar should show height > 0 (your 7 test emails were processed today).

**Tab 2 — Sentiment:**

Click the **"Sentiment"** tab button (top-right of the card).

An **area chart** appears:
- X-axis: dates
- Y-axis: −1.0 to 1.0
- A dashed reference line at y=0
- The area fills in for days with data

Today should show a negative-ish value (~−0.05) because several test emails contained negative keywords.

🔍 **API verify:**
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/sentiment-trend?days=30" \
  | jq '.[0:3]'
```
Expected: array of `{ date, avg_score, label }` entries

---

### Step 11 — Verify Sentiment Directly per Email

🔍 **API verify — check Email F (appreciation email) sentiment:**
```bash
EMAIL_ID=$(curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails?q=fantastic&limit=1" \
  | jq -r '.emails[0].id')

curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails/$EMAIL_ID" \
  | jq '{subject, sentiment}'
```
Expected for Email F (full of thank/appreciate/excellent/outstanding):
```json
{
  "subject": "Great work on the project!",
  "sentiment": { "score": 0.4, "label": "positive", "velocity_delta": null }
}
```

🔍 **API verify — Email A (urgent/blocked) should be negative:**
```bash
EMAIL_ID=$(curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails?q=URGENT&limit=1" \
  | jq -r '.emails[0].id')

curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails/$EMAIL_ID" \
  | jq '.sentiment'
```
Expected: `{ "score": -0.30, "label": "negative" }`

🔍 **API verify — Email G (neutral) should have no signals and neutral sentiment:**
```bash
EMAIL_ID=$(curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails?q=weekly+status&limit=1" \
  | jq -r '.emails[0].id')

curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails/$EMAIL_ID" \
  | jq '{subject, signalCount: (.signals | length), sentiment}'
```
Expected: `signalCount: 0`, `sentiment.label: "neutral"`

---

### Step 12 — Configure and Test Competitor Signals

🖥️ **On Screen:** Project detail page → scroll to the **Account overview** card → click **"Edit"** (Pencil icon)

🖱️ **Action:** Find the **"Competitor names to watch"** field (⚠️ amber AlertCircle icon). Enter:
```
Accenture, Deloitte, ServiceNow
```

Click **"Save"**

✅ **Expected:** Account overview card now shows: `Competitor names: Accenture, Deloitte, ServiceNow`

🔍 **API verify the config was saved:**
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  | jq '.config.competitor_names'
```
Expected: `["Accenture", "Deloitte", "ServiceNow"]`

📧 **Send a competitor test email:**
```
To:      gruvesid@gmail.com
Subject: Vendor evaluation update

The client is comparing us to Accenture and Deloitte for the next phase.
They also mentioned ServiceNow as an alternative platform. We need to differentiate.
```

🖱️ **Action:** Ingest → then Re-extract signals

🔍 **API verify — competitor signals appear:**
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals \
  | jq '[.recent[] | select(.subtype == "competitor_mention") | {subtype, raw_span, snippet}]'
```
Expected: 3 entries — `raw_span: "Accenture"`, `raw_span: "Deloitte"`, `raw_span: "ServiceNow"`, all with `signal_type: "risk"`

---

### Step 13 — Test AI Service Signal Extraction Directly

The Python AI service (`localhost:8001`) handles signal extraction independently. You can test it directly:

🔍 **Rule-based extraction (no LLM):**
```bash
curl -s -X POST http://localhost:8001/pulse/extract-signals \
  -H "Content-Type: application/json" \
  -d '{
    "text": "This is critical and we are blocked. Budget overrun is now a concern.",
    "use_llm": false
  }' | jq '[.signals[] | {signal_type, subtype, confidence}]'
```
Expected: `escalation:urgent` (critical) + `escalation:blocked` (blocked) + `risk:budget` (budget overrun, concern)

🔍 **LLM fallback (vague text without exact keywords):**
```bash
curl -s -X POST http://localhost:8001/pulse/extract-signals \
  -H "Content-Type: application/json" \
  -d '{
    "text": "The client seems worried about the timeline. They hinted at reconsidering the engagement if we miss another milestone.",
    "use_llm": true
  }' | jq '.signals'
```
Expected: AI returns `risk` or `escalation` signals — even though no exact keyword matches exist in the text.

---

### Step 14 — Test AI Service Sentiment Analysis Directly

🔍 **Positive text:**
```bash
curl -s -X POST http://localhost:8001/pulse/sentiment \
  -H "Content-Type: application/json" \
  -d '{"text": "Thank you for the outstanding work. Great job! Excellent delivery. I appreciate the effort."}' \
  | jq '{score:.score, label:.label}'
```
Expected: `{ "score": > 0.15, "label": "positive" }`

🔍 **Negative text:**
```bash
curl -s -X POST http://localhost:8001/pulse/sentiment \
  -H "Content-Type: application/json" \
  -d '{"text": "The project is blocked and delayed. Critical issue with the urgent problem we face."}' \
  | jq '{score:.score, label:.label}'
```
Expected: `{ "score": < -0.15, "label": "negative" }`

🔍 **Neutral text:**
```bash
curl -s -X POST http://localhost:8001/pulse/sentiment \
  -H "Content-Type: application/json" \
  -d '{"text": "The team completed the review session today. All tasks were documented."}' \
  | jq '{score:.score, label:.label}'
```
Expected: `{ "score": ~0, "label": "neutral" }`

---

### Step 15 — Negative Test: Verify No False Positives

🔍 **Neutral text should produce 0 signals:**
```bash
curl -s -X POST http://localhost:8001/pulse/extract-signals \
  -H "Content-Type: application/json" \
  -d '{
    "text": "The team completed the review session today. All tasks were documented. No blockers.",
    "use_llm": false
  }' | jq '.signals | length'
```
Expected: `0`

🔍 **Word boundary check — "cancelling" must NOT match "cancel":**
```bash
curl -s -X POST http://localhost:8001/pulse/extract-signals \
  -H "Content-Type: application/json" \
  -d '{
    "text": "The client is cancelling the meeting but not the project.",
    "use_llm": false
  }' | jq '.signals'
```
Expected: `[]` — "cancelling" uses a `\b` word boundary so it does not match any built-in rule for "cancel". This is correct behaviour.

---

### Step 16 — Verify feedback-stats Endpoint (Routing Guard)

🔍 **Confirm the reserved path is not swallowed by the wildcard `:signalId` route:**
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals/feedback-stats"
```
Expected JSON response (not a 404):
```json
{
  "total": 0,
  "correct": 0,
  "false_positive": 0,
  "missed": 0,
  "accuracy_pct": null,
  "stats": {}
}
```

---

### ✅ Scenario 2 Complete When:

**Signal Extraction**
- [x] `byType` aggregation works — returns count per `signal_type/subtype` *(verified Session 6)*
- [x] `?byType=escalation` filter — `byType` and `recent` both scoped to escalation only *(verified Session 6)*
- [x] `?recent=N` limit — returns at most N results *(verified Session 6)*
- [ ] All 10 subtypes visible after sending 7 test emails
- [ ] `reextract` returns `{ processed: N, failed: 0 }`

**Signal Detail**
- [x] `GET /signals/:signalId` returns nested `email` + `sentiment` objects *(verified Session 6)*
- [x] Signal rows include `confidence`, `raw_span`, `velocity_delta` *(verified Session 6)*
- [x] `GET /signals/feedback-stats` returns JSON — not swallowed by wildcard route *(verified Session 6)*
- [ ] Signal badges visible in the email slide panel (UI)
- [ ] Slide panel shows `confidence`, `snippet`, `raw_span` text

**Sentiment & Velocity**
- [ ] Email F (appreciation) → `sentiment.label: "positive"`, score > 0.15
- [ ] Email A (urgent/blocked) → `sentiment.label: "negative"`, score < −0.15
- [ ] Email G (neutral status) → `sentiment.label: "neutral"`, 0 signals
- [ ] Thread emails show `velocity_delta` (non-null when prior email in thread exists)

**Trends & UI**
- [ ] Trends card → Signals by type bar chart shows today's data
- [ ] Trends card → Sentiment tab shows area chart for today
- [ ] Getting started checklist item 3 shows ✅ after re-extract

**Stats**
- [x] Project stats include `escalationCount`, `riskCount`, `appreciationCount`, `avgSentiment` as flat fields *(verified Session 6)*
- [ ] KPI stats grid in UI shows non-zero escalation + risk + appreciation counts
- [ ] Health score turns AMBER or RED after extracting escalation signals

**AI Service (direct)**
- [ ] `/pulse/extract-signals?use_llm=false` returns rule-based signals
- [ ] `/pulse/extract-signals?use_llm=true` returns LLM-inferred signals for vague text
- [ ] `/pulse/sentiment` returns correct label + score for positive/negative/neutral

**Competitor Signals**
- [ ] Competitor names saved in project config
- [ ] `competitor_mention` risk signals detected after ingesting vendor email

**Negative / Edge Cases**
- [ ] Email G (no keywords) → 0 signals
- [ ] "cancelling" does NOT trigger any signal (word boundary working)

---

## Scenario 3: Health Score KPI Dashboard

**Tier:** Dashboard Builder
**Features:** Dashboard creation, KPI Tile component, AI prompt, auto-refresh
**Status:** ✅ Implemented (2026-03-18)

> **Architecture note:** Dashboard components now run directly via the Node.js API using the user's LLM Connector configuration (OpenAI/Anthropic key stored in DB). The Python AI service is no longer required for this feature.

### Prerequisites
- LLM configured in **LLM Connector** (Settings → LLM Connector → add API key)
- At least 1 email ingested + signals extracted + health score computed

### Step 1 — Create Dashboard
1. Project detail → **Dashboards** tab → **New Dashboard** → name: `Project Health KPIs`
2. Note the `DASH_ID` from the URL or API response

```bash
# Via API
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/dashboards \
  -d '{"name": "Project Health KPIs"}' | jq '{id:.dashboard.id}'
```

### Step 2 — Add KPI: Current Health Status
```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/dashboards/$DASH_ID/components \
  -d '{
    "type": "kpi",
    "title": "Health Status",
    "prompt": "What is the current health status of this project? Return the health score label (Green, Amber, or Red) as the value.",
    "x": 0, "y": 0, "w": 4, "h": 2
  }' | jq '.component.id'
```
- UI: Dashboards → click component → **Run**
- Expected response: `{"type":"kpi","data":{"value":"GREEN","label":"Health Status","unit":null,"trend":"up"}}`

### Step 3 — Add KPI: Total Escalations (email count)
```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/dashboards/$DASH_ID/components \
  -d '{
    "type": "kpi",
    "title": "Escalation Emails",
    "prompt": "How many escalation emails have been detected? Return the count of distinct emails with escalation signals as a number.",
    "x": 4, "y": 0, "w": 4, "h": 2
  }' | jq '.component.id'
```
- Expected: `{"value": 1, "label": "Escalation Emails", "trend": "down"}`

### Step 4 — Add KPI: Average Sentiment
```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/dashboards/$DASH_ID/components \
  -d '{
    "type": "kpi",
    "title": "Avg Sentiment",
    "prompt": "What is the average sentiment score across all emails? Return a decimal score between -1 and 1.",
    "x": 8, "y": 0, "w": 4, "h": 2
  }' | jq '.component.id'
```
- Expected: `{"value": 0.05, "label": "Avg Sentiment", "unit": "score", "trend": "neutral"}`

### Step 5 — Run All & Verify
```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/dashboards/$DASH_ID/run-all \
  | jq '{ran:.ran, total:.total}'
```
- Expected: `{"ran": 3, "total": 3}`
- If `ran < total` some components failed — check API logs for LLM error details

### Step 6 — Fetch Results to Verify
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/dashboards/$DASH_ID \
  | jq '.components[] | {title:.title, result:.last_result}'
```

### What the LLM Receives (Context)
The LLM is given structured project data automatically:
```
Project: Kia Automotive
Total emails ingested: 2
Signal counts: {"escalation": 4, "appreciation": 2}
Current health: green (score: 97/100)
Health factors: {"escalation": 0.2, "sentiment": 0.05, ...}
Average sentiment: 0.05 (neutral)
Recent escalation signals: - critical delivery delay...
```

### Supported Component Types
| Type | LLM Output Format | Use Case |
|------|------------------|----------|
| `kpi` | `{value, label, unit, trend}` | Single number/status |
| `text` | `{content}` | Paragraphs of analysis |
| `table` | `{columns, rows}` | Signal breakdown, risk register |
| `chart` | `{chart_type, labels, datasets}` | Trends, distributions |

---

## Scenario 4: Client Satisfaction Insight

**Tier:** Dashboard Builder
**Features:** Insight Text component, AI-written analysis

### Step 1 — Add Insight: Client Satisfaction
- **Prompt:** `Based on all emails, signals, and sentiment data, what is the overall client satisfaction level? Describe whether the client seems happy, concerned, or at risk. Include specific signal evidence. Write 2-3 paragraphs.`
- Width: 12, Height: 4 → Save → Run

### Step 2 — Add Insight: Project Phase Assessment
- **Prompt:** `Based on escalation count, sentiment trend, and health score: Is this project GREEN (healthy), AMBER (caution), or RED (at risk)? Explain what factors are driving this and what should be done to move toward GREEN.`

### Step 3 — Add Insight: Recommendations
- **Prompt:** `Given current escalation signals, sentiment trends, and risk factors: what are the top 3 specific actions the PM should take right now to improve client satisfaction and move toward project success?`

---

## Scenario 5: Project Risk Report Table

**Tier:** Dashboard Builder
**Features:** Table component, structured AI output

### Step 1 — Signal Breakdown Table
- **Prompt:** `List all signal types detected with counts. Columns: Signal Type, Subtype, Count, Severity (High/Medium/Low).`
- Run → Expected: HTML table with one row per signal type

### Step 2 — Risk Register Table
- **Prompt:** `Create a risk register from escalation and risk signals. Columns: Risk Description, Signal Type, Evidence (quote from snippet), Recommended Action, Priority (1-5).`
- Width: 12, Height: 5 → Run

---

## Scenario 6: Sentiment Trend Chart

**Tier:** Dashboard Builder
**Features:** Chart component, bar/line/area chart

### Step 1 — Sentiment Over Time (Line)
- **Prompt:** `Show a line chart of average sentiment score over time. X-axis: dates. Y-axis: sentiment score (-1 to 1).`
- Chart type: Line → Run

### Step 2 — Signal Distribution (Bar)
- **Prompt:** `Show a bar chart comparing escalation, risk, and appreciation signal counts. Use signal types as labels.`
- Chart type: Bar → Run → Expected: 3-bar chart

### Step 3 — Health Score Trend (Area)
- **Prompt:** `Show health score numeric trend over time as an area chart. Values 0-100. Include reference lines at 50 (amber) and 80 (green threshold).`
- Chart type: Area → Run

---

## Scenario 7: RED Alert & Notification Configuration

**Tier:** Alerts
**Features:** Health thresholds, email alerts, Slack webhook

### Step 1 — Configure Low Thresholds to Force RED
1. Project detail → **Health settings** card
2. Set: Window: `7` days | Amber: `1` escalation | Red: `2` escalations
3. Alert email: `gruvesid@gmail.com`
4. Click **Save & recompute health**

### Step 2 — Configure Slack Webhook
```bash
curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  -d '{"config": {"slack_webhook_url": "https://hooks.slack.com/services/YOUR/WEBHOOK/URL"}}' | jq '.config.slack_webhook_url'
```

### Step 3 — Force Recompute Health
```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/health/recompute | jq '.score'
```
Expected: `"red"` if 2+ escalations in last 7 days

### Step 4 — Verify Alert Email
- Check `gruvesid@gmail.com` inbox for RED alert email
- Email should be Gruveon-branded, red-themed, with project name + CTA button

### Step 5 — Check Health History
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/health | jq '.history[-3:]'
```

---

## Scenario 8: Custom Signal Rules

**Tier:** Rules Engine
**Features:** Custom keywords, regex triggers, per-project signal extension
**Prerequisite:** Scenarios 1-2 complete

### Step 1 — Add Keyword Rule
```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/rules \
  -d '{
    "name": "Client unhappy",
    "signal_type": "escalation",
    "keywords": ["unhappy", "disappointed", "not satisfied", "very frustrated"],
    "confidence": 0.85
  }' | jq '{id, name, active}'
```

### Step 2 — Add Regex Rule
```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/rules \
  -d '{
    "name": "Contract risk",
    "signal_type": "risk",
    "keywords": ["terminate", "cancel", "end contract"],
    "regex": "(terminat|cancel).{0,30}(contract|agreement|engagement)",
    "confidence": 0.9
  }' | jq '{id, name}'
```

### Step 3 — Send Test Email & Re-ingest
Send to `gruvesid@gmail.com`:
```
Subject: Feedback on project
Body: The client is very unhappy with the recent deliverable.
They mentioned they might want to terminate the contract if things don't improve.
```
Re-ingest → verify signals show `escalation: Client unhappy` + `risk: Contract risk`

### Step 4 — Toggle Rule Off/On
```bash
RULE_ID="your-rule-id"

# Disable
curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/rules/$RULE_ID \
  -d '{"active": false}' | jq '.active'

# Re-enable
curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/rules/$RULE_ID \
  -d '{"active": true}' | jq '.active'
```

---

## Scenario 9: Compare Multiple Projects

**Tier:** Comparative Analysis
**Features:** `/pulse/compare` page, multi-project health comparison, signal breakdown bars

### Step 1 — Create a Second Project
```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects \
  -d "{\"name\": \"Client B Monitor\", \"connectorId\": \"gmail\", \"connectorInstanceId\": \"$CONN_ID\", \"monitoringEmail\": \"gruvesid@gmail.com\"}" | jq '{id, name}'
```

### Step 2 — Open Compare Page
1. UI → Pulse list → click **Compare** button (top right)
2. Both projects appear as selector chips
3. Verify summary table shows: health badge, score %, email count, escalations, risks, appreciation, avg sentiment

### Step 3 — Health Trend Chart
- Multi-line chart with one line per project
- Each project has a unique color
- Hover tooltip shows exact score per point

### Step 4 — Signal Breakdown Bars
- Stacked bars: amber = escalations, red = risks, green = appreciation
- Instantly compare which project has more risk

### Step 5 — API: Bulk Health Fetch for Compare
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/command-center" | jq '{red:.red, amber:.amber, green:.green, projects:(.projects | length)}'
```

---

## Scenario 10: Full Executive Intelligence Dashboard (Master Demo)

**Tier:** Master Demo
**Features:** All components combined — KPI tiles + Text insight + Table + Chart + Divider

### Layout

```
┌──────────────────────────────────────────────────────────────────┐
│ [Health: RED]     [Escalations: 4]     [Sentiment: -0.23 ↓]      │
├──────────────────────────────────────────────────────────────────┤
│                  Today's Project Intelligence                       │
│          (3-paragraph AI executive summary, full width)            │
├──────────────────────────────────────────────────────────────────┤
│  Sentiment Last 30 Days (line chart)   │  Active Risk Register     │
│                                        │  (table with 10 risks)    │
├──────────────────────────────────────────────────────────────────┤
│                Path to GREEN (3 action items, full width)          │
└──────────────────────────────────────────────────────────────────┘
```

### KPI Row — Health + Escalations + Sentiment
- **Overall Health** prompt: `What is the current health status? Return GREEN, AMBER, or RED as the value.`
- **Open Escalations** prompt: `How many escalation signals in the last 7 days? Return the count.`
- **Client Sentiment** prompt: `What is the average sentiment? Return -1.0 to 1.0. Trend up if positive.`

### Insight — Executive Summary
- Prompt: `Write a 3-paragraph morning briefing. P1: Current health and what's driving it. P2: Key risks and escalations needing attention today. P3: What's going well and recommended actions to stay on track.`

### Chart — Sentiment Trend
- Prompt: `Show a line chart of daily average sentiment scores over the last 30 days.`
- Type: Line, Width: 6

### Table — Risk Register
- Prompt: `List top 10 risk and escalation signals ordered by severity. Columns: Type, Subtype, Evidence, Urgency (High/Medium/Low).`
- Width: 6

### Insight — Path to GREEN
- Prompt: `What are the top 3 specific, actionable steps this team must take in the next 7 days to move health toward GREEN? Reference actual detected signals.`

```bash
# Run all components at once
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/dashboards/$DASH_ID/run-all | jq '{ran:.ran}'
```

---

## Scenario 11: Email Pagination, Search & Drill-Down

**Tier:** Email UX
**Features:** Paginated email list, search filter, email detail slide panel with signals + thread
**What was implemented:** `parseInt` NaN safety, pagination params (limit/offset), full drill-down

### Step 1 — Paginated Email List

```bash
# Page 1 — first 20 emails
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails?limit=20&offset=0" \
  | jq '{total:.total, count:(.emails|length), hasMore:.hasMore}'
```
Expected: `{ "total": 100, "count": 20, "hasMore": true }`

```bash
# Page 2
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails?limit=20&offset=20" \
  | jq '.emails[0].subject'
```

### Step 2 — Search by Keyword

```bash
# Search subject/sender for "urgent"
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails?q=urgent&limit=50" \
  | jq '{total:.total, emails:([.emails[].subject][:3])}'
```
Expected: only emails whose subject or sender contains "urgent"

```bash
# Search with no results
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails?q=zzznomatch" \
  | jq '{total:.total, count:(.emails|length)}'
```
Expected: `{ "total": 0, "count": 0 }`

### Step 3 — Email Drill-Down (Detail)

```bash
# Get an email ID
EMAIL_ID=$(curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails?limit=1" \
  | jq -r '.emails[0].id')

# Full email detail
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails/$EMAIL_ID" \
  | jq '{subject, sender_email, signals:(.signals|length), sentiment:.sentiment.label}'
```
Expected: full email with body_plain, signals array, sentiment object

### Step 4 — NaN Safety Verification

```bash
# Invalid limit/offset should not crash (NaN protection)
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails?limit=abc&offset=xyz" \
  | jq '{total:.total}'
```
Expected: returns valid response with default limit (50), NOT a 500 error

### ✅ Scenario 11 Complete When:
- [ ] Pagination returns correct `total` count and `hasMore` flag
- [ ] `offset` shifts the result window correctly
- [ ] Search filters emails by subject/sender
- [ ] Email drill-down returns `body_plain`, `signals[]`, and `sentiment`
- [ ] Invalid `limit=abc` falls back to default (no crash)

---

## Scenario 12: Body Masking & Email Privacy (mask_emails)

**Tier:** Privacy / GDPR
**Features:** `mask_emails` config flag, body redaction, sender partial masking in emails list, drill-down, chat, and index endpoints
**What was implemented:** mask_emails applied to drill-down endpoint, emails list, chat context, and AI index

### Step 1 — Enable mask_emails on a Project

```bash
curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  -d '{"config": {"mask_emails": true}}' \
  | jq '.config.mask_emails'
```
Expected: `true`

### Step 2 — Verify Email List Is Masked

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails?limit=5" \
  | jq '.emails[0] | {subject, sender_email, body_preview}'
```
Expected:
- `subject` → still visible (subjects are not masked)
- `sender_email` → `"jo***@example.com"` (first 2 chars + *** + domain)
- `body_preview` → `"[body masked]"`

### Step 3 — Verify Email Drill-Down Is Masked

```bash
EMAIL_ID=$(curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails?limit=1" | jq -r '.emails[0].id')

curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails/$EMAIL_ID" \
  | jq '{body_plain, body_html, sender_email}'
```
Expected:
```json
{
  "body_plain": "[body masked]",
  "body_html": null,
  "sender_email": "jo***@example.com"
}
```

### Step 4 — Verify Chat Context Is Masked

```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/chat \
  -d '{"query": "Who sent escalation emails?"}' \
  | jq '.answer' | grep -v "example.com" && echo "Senders masked in chat ✓"
```
Expected: AI answer uses masked context — no real email addresses visible

### Step 5 — Disable Masking & Verify Restored

```bash
curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  -d '{"config": {"mask_emails": false}}' | jq '.config.mask_emails'

# Now body should be visible again
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails/$EMAIL_ID" \
  | jq '.body_plain' | head -c 100
```
Expected: actual email body content visible

### ✅ Scenario 12 Complete When:
- [ ] `mask_emails: true` → `body_plain = "[body masked]"` in drill-down
- [ ] `body_html = null` in drill-down when masked
- [ ] `sender_email` shows `"xx***@domain.com"` format
- [ ] Chat endpoint uses masked sender/body when flag is on
- [ ] Disabling flag restores full email content

---

## Scenario 13: ReDoS Protection on Custom Rule Regex

**Tier:** Security
**Features:** Max 300-char regex limit, catastrophic backtracking pattern detection
**What was implemented:** Both server-side validation + frontend preview; `POST /rules` and `PATCH /rules/:id` both protected

### Step 1 — Test Regex Too Long (> 300 chars)

```bash
LONG_REGEX=$(python3 -c "print('a' * 301)")

curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/rules \
  -d "{
    \"name\": \"Too long\",
    \"signal_type\": \"escalation\",
    \"keywords\": [],
    \"regex\": \"$LONG_REGEX\"
  }" | jq '{error}'
```
Expected: `{ "error": "Regex pattern too long (max 300 chars)" }` with HTTP 400

### Step 2 — Test Catastrophic Backtracking (ReDoS) Pattern

```bash
# Pattern with nested quantifiers — a classic ReDoS trigger
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/rules \
  -d '{
    "name": "ReDoS attempt",
    "signal_type": "escalation",
    "keywords": [],
    "regex": "(a+)+"
  }' | jq '{error}'
```
Expected: `{ "error": "Regex pattern too complex (potential ReDoS)" }` with HTTP 400

### Step 3 — Test Another ReDoS Pattern

```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/rules \
  -d '{
    "name": "ReDoS 2",
    "signal_type": "risk",
    "keywords": [],
    "regex": "([a-zA-Z]+)*"
  }' | jq '{error}'
```
Expected: HTTP 400 with ReDoS error

### Step 4 — PATCH Rule Also Validates Regex

```bash
RULE_ID=$(curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/rules \
  -d '{"name":"Valid rule","signal_type":"escalation","keywords":["cancel"]}' | jq -r '.id')

# Attempt to update with bad regex
curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/rules/$RULE_ID \
  -d '{"regex": "(b+)+"}' | jq '{error}'
```
Expected: HTTP 400 — PATCH also protected

### Step 5 — Valid Complex Regex Still Accepted

```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/rules \
  -d '{
    "name": "Valid regex rule",
    "signal_type": "risk",
    "keywords": [],
    "regex": "(terminat|cancel).{0,30}(contract|agreement)"
  }' | jq '{id, name}'
```
Expected: HTTP 200 with created rule (safe alternation pattern accepted)

### ✅ Scenario 13 Complete When:
- [ ] Regex > 300 chars → 400 "too long"
- [ ] `(a+)+` → 400 "too complex"
- [ ] `([a-zA-Z]+)*` → 400 "too complex"
- [ ] PATCH also rejects bad regex
- [ ] Valid alternation regex `(a|b).{0,30}c` → 200 accepted

---

## Scenario 14: Compare Page — Max 6 Project Cap

**Tier:** Comparative Analysis
**Features:** Maximum 6 projects selectable, amber warning banner, disabled buttons on excess projects
**What was implemented:** UI cap at 6 with `setMaxWarning(true)` and disabled + opacity-40 styling

### Step 1 — Create 7 Projects

```bash
for i in 1 2 3 4 5 6 7; do
  curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
    http://localhost:4001/v1/pulse/projects \
    -d "{\"name\": \"Compare Test $i\", \"connectorId\": \"gmail\", \"connectorInstanceId\": \"$CONN_ID\"}" \
    | jq -r '.id'
done
```

### Step 2 — Open Compare Page
1. UI → Pulse → **Compare** button
2. All 7 project chips are visible

### Step 3 — Select Projects One by One
1. Select projects 1 through 6 — all select normally
2. Header shows `6 / 6 selected`
3. Try to select project 7 → **amber warning banner** appears:
   > _"Maximum 6 projects can be compared at once."_
4. Project 7 button stays un-selected and shows `opacity-40` + disabled state

### Step 4 — Deselect One & Re-add
1. Deselect project 3
2. Header shows `5 / 6 selected`
3. Warning banner disappears
4. Project 7 is now selectable again

### Step 5 — API: Verify All 7 Projects Exist
```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects" | jq '[.[] | .name] | length'
```
Expected: 7+ (API has no 6-project cap — only the UI does)

### ✅ Scenario 14 Complete When:
- [ ] 7th project chip appears disabled after 6 selected
- [ ] Amber warning banner visible when at max
- [ ] Header counter shows `6 / 6`
- [ ] Deselecting one removes warning and re-enables others

---

## Scenario 15: Signal Feedback & Accuracy Stats

**Tier:** ML Feedback Loop
**Features:** `correct` / `false_positive` / `missed` feedback on signals, bulk feedback, accuracy dashboard
**What was implemented:** PATCH `/signals/:id/feedback`, bulk-feedback, GET `feedback-stats`, UI accuracy badge

### Step 1 — Get a Signal ID

```bash
SIGNAL_ID=$(curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals \
  | jq -r '.recent[0].id')
echo "SIGNAL_ID=$SIGNAL_ID"
```

### Step 2 — Mark Signal as Correct

```bash
curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals/$SIGNAL_ID/feedback" \
  -d '{"feedback": "correct"}' | jq
```
Expected: `{ "success": true }`

### Step 3 — Mark Signal as False Positive

```bash
SIGNAL_ID_2=$(curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals \
  | jq -r '.recent[1].id')

curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals/$SIGNAL_ID_2/feedback" \
  -d '{"feedback": "false_positive"}' | jq
```

### Step 4 — Bulk Feedback

```bash
curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals/bulk-feedback" \
  -d "{
    \"signal_ids\": [\"$SIGNAL_ID\", \"$SIGNAL_ID_2\"],
    \"feedback\": \"correct\"
  }" | jq '{updated}'
```
Expected: `{ "updated": 2 }`

### Step 5 — Fetch Accuracy Stats

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals/feedback-stats" \
  | jq '{total, correct, false_positive, missed, accuracy_pct}'
```
Expected:
```json
{
  "total": 5,
  "correct": 4,
  "false_positive": 1,
  "missed": 0,
  "accuracy_pct": 80
}
```

### Step 6 — Verify Accuracy Badge in UI
1. Open project detail → **Recent Signals** card header
2. Should show accuracy badge: e.g. `80% accuracy` in amber/green

### ✅ Scenario 15 Complete When:
- [ ] Single signal feedback returns `{ success: true }`
- [ ] Bulk feedback updates multiple signals
- [ ] `feedback-stats` returns `accuracy_pct`
- [ ] UI accuracy badge visible in Recent Signals card header
- [ ] Invalid feedback value (e.g. `"wrong"`) returns HTTP 400

---

## Scenario 16: Webhook URL Validation (Slack / Teams)

**Tier:** Alerts Security
**Features:** Frontend + backend HTTPS URL validation, server-side rejection of non-https URLs
**What was implemented:** Backend `https?://` regex check on PATCH `/projects/:id` + frontend `urlPattern` check

### Step 1 — Backend Rejects Non-HTTPS Slack URL

```bash
curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  -d '{"config": {"slack_webhook_url": "http://hooks.slack.com/evil"}}' \
  | jq '{error}'
```
Expected: `{ "error": "slack_webhook_url must be a valid https:// URL" }` HTTP 400

### Step 2 — Backend Rejects Non-URL String

```bash
curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  -d '{"config": {"slack_webhook_url": "not-a-url-at-all"}}' \
  | jq '{error}'
```
Expected: HTTP 400

### Step 3 — Backend Rejects Bad Teams URL

```bash
curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  -d '{"config": {"teams_webhook_url": "ftp://not-https.com/hook"}}' \
  | jq '{error}'
```
Expected: `{ "error": "teams_webhook_url must be a valid https:// URL" }` HTTP 400

### Step 4 — Valid HTTPS URL Is Accepted

```bash
curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  -d '{"config": {"slack_webhook_url": "https://hooks.slack.com/services/T000/B000/xxxx"}}' \
  | jq '.config.slack_webhook_url'
```
Expected: `"https://hooks.slack.com/services/T000/B000/xxxx"` (saved)

### Step 5 — Null/Empty Clears the Webhook

```bash
curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  -d '{"config": {"slack_webhook_url": ""}}' \
  | jq '.config.slack_webhook_url'
```
Expected: `""` or `null` (empty is allowed to clear the webhook)

### ✅ Scenario 16 Complete When:
- [ ] `http://` URL → 400 error
- [ ] Plain string → 400 error
- [ ] `ftp://` URL → 400 error
- [ ] `https://` URL → 200 saved
- [ ] Both `slack_webhook_url` and `teams_webhook_url` validated independently

---

## Scenario 17: GDPR Data Erasure — Complete

**Tier:** Compliance
**Features:** Right to erasure, all 8 related tables purged, `last_ingested_at` reset, project metadata preserved
**What was implemented:** Erasure now deletes pulse_action_items, pulse_custom_rules, pulse_sla_rules, pulse_email_ingest_log, pulse_dashboard_components, pulse_dashboards + resets ingest pointer

### Step 1 — Set Up Data to Erase

```bash
# Verify data exists before erasure
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  | jq '{emails:.stats.emailCount, escalations:.stats.escalationCount}'
```
Expected: counts > 0

### Step 2 — Trigger GDPR Erasure

```bash
curl -s -X DELETE \
  -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/data" \
  | jq '{erased:.erased, tables:.tables}'
```
Expected response:
```json
{
  "erased": true,
  "tables": [
    "pulse_emails", "pulse_signals", "pulse_sentiments",
    "pulse_health_scores", "pulse_executive_summaries",
    "pulse_action_items", "pulse_custom_rules",
    "pulse_email_ingest_log", "pulse_dashboard_components",
    "pulse_dashboards"
  ]
}
```

### Step 3 — Verify All Email Data Gone

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails?limit=5" \
  | jq '{total:.total, count:(.emails|length)}'
```
Expected: `{ "total": 0, "count": 0 }`

### Step 4 — Verify Signals Gone

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals \
  | jq '.byType'
```
Expected: `[]`

### Step 5 — Verify Ingest Log Gone

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/ingest-log \
  | jq '.log | length'
```
Expected: `0`

### Step 6 — Verify Health History Gone

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/health \
  | jq '.history | length'
```
Expected: `0`

### Step 7 — Verify Project Record Still Exists

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  | jq '{id, name, status}'
```
Expected: project still exists with name/status intact (only data erased, not the project shell)

### Step 8 — Verify last_ingested_at Reset

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  | jq '.lastIngestedAt'
```
Expected: `null` (reset so next ingest starts fresh)

### Step 9 — Re-ingest Works After Erasure

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/ingest \
  -d '{"sync": true}' | jq '{newCount}'
```
Expected: `newCount > 0` (re-fetches from Gmail since pointer was reset)

### ✅ Scenario 17 Complete When:
- [ ] Erasure returns `erased: true`
- [ ] `emails` count → 0
- [ ] `signals` → empty
- [ ] `ingest-log` → empty
- [ ] `health history` → empty
- [ ] Custom rules → empty
- [ ] Dashboards → empty
- [ ] **Project record still exists** (name/status intact)
- [ ] `lastIngestedAt` is `null`
- [ ] Re-ingest after erasure fetches emails again

---

## Scenario 18: AI Chat (RAG over Project Emails)

**Tier:** AI Chat
**Features:** RAG-based chat, email context window, rate limiting (20 req/min), conversation history, fallback when no LLM
**What was implemented:** Full RAG pipeline with context building, 25-email context window, fallback chat

### Step 1 — Index Emails for RAG

```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/index \
  | jq '{indexed:.indexed, collection:.collection}'
```
Expected: `{ "indexed": 50, "collection": "pulse_proj-xxx" }` (or graceful note if Qdrant unavailable)

### Step 2 — Basic Chat Query

```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/chat \
  -d '{"query": "What are the main escalation issues in this project?"}' \
  | jq '{answer:.answer, sources:(.sources|length)}'
```
Expected: AI answer referencing specific email subjects

### Step 3 — Escalation Summary Query

```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/chat \
  -d '{"query": "Summarize all escalation emails from this week"}' \
  | jq '.answer'
```

### Step 4 — Conversation with History

```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/chat \
  -d '{
    "query": "What should we do about it?",
    "history": [
      {"role": "user", "content": "What are the main risks?"},
      {"role": "assistant", "content": "The main risk is a budget overrun flagged in 3 emails."}
    ]
  }' | jq '.answer'
```
Expected: AI references previous context from history

### Step 5 — Empty Query Returns 400

```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/chat \
  -d '{"query": ""}' \
  | jq '{status:.detail}'
```
Expected: HTTP 400 `{ "detail": "query required" }`

### Step 6 — Rate Limit Behavior (20 req/min)

```bash
# Fire 21 rapid requests and check for rate limit on the 21st
for i in {1..21}; do
  STATUS=$(curl -s -o /dev/null -w "%{http_code}" \
    -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
    http://localhost:4001/v1/pulse/projects/$PROJECT_ID/chat \
    -d '{"query": "ping"}')
  echo "Request $i: HTTP $STATUS"
done
```
Expected: first 20 return 200, 21st returns 429

### ✅ Scenario 18 Complete When:
- [ ] Index returns `indexed > 0`
- [ ] Chat returns coherent answer referencing email data
- [ ] History context carries over in follow-up
- [ ] Empty query → 400
- [ ] 21st request in 60s → 429 rate limit

---

## Scenario 19: Executive Summary Generation & PDF Export

**Tier:** Reporting
**Features:** AI-generated executive summaries, PDF export, CSV/JSON export formats

### Step 1 — Generate Executive Summary

```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/summaries/generate \
  | jq '{id, summary_text: (.summary_text[:150]+"..."), risk_themes, suggested_actions}'
```
Expected:
```json
{
  "id": "summ-xxx",
  "summary_text": "This project shows...",
  "risk_themes": ["Budget overrun", "Delivery delays"],
  "suggested_actions": ["Schedule urgent meeting", "Review scope"]
}
```

### Step 2 — List Summaries

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/summaries \
  | jq '[.[] | {id, created_at, period_start, period_end}]'
```

### Step 3 — Export as CSV

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/export?format=csv" \
  -o /tmp/pulse-export.csv
head -5 /tmp/pulse-export.csv
```
Expected: CSV with headers: `id, subject, sender, received_at, signal_type, sentiment_score, ...`

### Step 4 — Export as JSON

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/export?format=json" \
  | jq '{emailCount:(.emails|length), signalCount:(.signals|length), healthHistory:(.healthHistory|length)}'
```

### Step 5 — Export as PDF

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/export?format=pdf" \
  -o /tmp/pulse-export.pdf
file /tmp/pulse-export.pdf
```
Expected: `PDF document`

### ✅ Scenario 19 Complete When:
- [ ] Summary generation returns `summary_text`, `risk_themes`, `suggested_actions`
- [ ] Summaries list shows history
- [ ] CSV export has proper headers and rows
- [ ] JSON export contains emails + signals + health
- [ ] PDF export is a valid PDF file

---

## Scenario 20: Contacts View — Aggregated by Sender

**Tier:** CRM / Relationship Intelligence
**Features:** Contact-level aggregation, pagination, search by name/email, signal and sentiment per contact
**What was implemented:** Contacts endpoint with LIMIT/OFFSET/total/search (NaN-safe pagination)

### Step 1 — List All Contacts

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/contacts?limit=20&offset=0" \
  | jq '{total:.total, count:(.contacts|length)}'
```
Expected: `{ "total": 15, "count": 15 }` (one row per unique sender)

### Step 2 — Verify Contact Fields

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/contacts?limit=1" \
  | jq '.contacts[0]'
```
Expected fields:
```json
{
  "sender_email": "pm@client.com",
  "sender_name": "Project Manager",
  "email_count": 12,
  "signal_count": 5,
  "avg_sentiment": -0.23,
  "last_email_at": "2026-03-10T09:00:00Z"
}
```

### Step 3 — Search Contacts by Name/Email

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/contacts?q=client&limit=10" \
  | jq '{total:.total, contacts:([.contacts[].sender_email])}'
```
Expected: only contacts whose name or email contains "client"

### Step 4 — Pagination

```bash
# Get page 2 (offset 10)
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/contacts?limit=10&offset=10" \
  | jq '{total:.total, page2Count:(.contacts|length)}'
```
Expected: `total` same as page 1, different contacts returned

### Step 5 — NaN Safety Verification

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/contacts?limit=abc&offset=xyz" \
  | jq '{total:.total}'
```
Expected: defaults to `limit=100, offset=0` — no crash

### Step 6 — Contacts Ordered by Signal Count (Most Active First)

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/contacts?limit=5" \
  | jq '[.contacts[] | {sender_email, signal_count}]'
```
Expected: contacts sorted by `signal_count DESC` — highest first

### ✅ Scenario 20 Complete When:
- [ ] Contact list returns one row per unique sender
- [ ] Each contact shows `email_count`, `signal_count`, `avg_sentiment`
- [ ] Search filters by name/email
- [ ] Pagination: `total` consistent, `offset` shifts window
- [ ] `limit=abc` fallback works (no crash, uses default)

---

## Scenario 21: Action Items from Signals & Summaries

**Tier:** Workflow Management
**Features:** Manual action items, auto-create from summary, status tracking (open/done/dismissed)

### Step 1 — Create Manual Action Item

```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/actions \
  -d '{
    "title": "Schedule emergency call with client",
    "description": "Address the escalation flagged in the March 10 email",
    "priority": "high",
    "due_date": "2026-03-18"
  }' | jq '{id, title, status}'
```
Expected: `{ "id": "...", "title": "Schedule emergency call...", "status": "open" }`

### Step 2 — Auto-Create from Summary

```bash
SUMMARY_ID=$(curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/summaries \
  | jq -r '.[0].id')

curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/actions/from-summary/$SUMMARY_ID \
  | jq '{created:.created}'
```
Expected: action items auto-created from `suggested_actions` in summary

### Step 3 — List Action Items (Filter by Status)

```bash
# List open items
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/actions?status=open" \
  | jq '[.[] | {title, priority, due_date}]'
```

### Step 4 — Mark Action Item Done

```bash
ACTION_ID=$(curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/actions | jq -r '.[0].id')

curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/actions/$ACTION_ID \
  -d '{"status": "done"}' | jq '.status'
```
Expected: `"done"`

---

## Scenario 22: Notes on Emails & Signals

**Tier:** Collaboration
**Features:** Notes on emails or signals, per-entity filtering, note update/delete

### Step 1 — Add Note to an Email

```bash
EMAIL_ID=$(curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails?limit=1" | jq -r '.emails[0].id')

NOTE=$(curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/notes \
  -d "{
    \"entity_type\": \"email\",
    \"entity_id\": \"$EMAIL_ID\",
    \"body\": \"Called client PM — they confirmed the escalation is urgent. Scheduled follow-up for Friday.\"
  }")
NOTE_ID=$(echo $NOTE | jq -r '.id')
echo "NOTE_ID=$NOTE_ID"
```

### Step 2 — Add Note to a Signal

```bash
SIGNAL_ID=$(curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals \
  | jq -r '.recent[0].id')

curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/notes \
  -d "{
    \"entity_type\": \"signal\",
    \"entity_id\": \"$SIGNAL_ID\",
    \"body\": \"Verified with team lead — this is a real escalation, not noise.\"
  }" | jq '{id, entity_type, entity_id}'
```

### Step 3 — List Notes Filtered by Email

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/notes?entity_type=email&entity_id=$EMAIL_ID" \
  | jq '[.[] | {body: .body[:80], created_at}]'
```
Expected: only notes for that specific email

### Step 4 — Update & Delete a Note

```bash
# Update
curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/notes/$NOTE_ID \
  -d '{"body": "Updated: follow-up scheduled for Monday instead."}' | jq '.body'

# Delete
curl -s -X DELETE \
  -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/notes/$NOTE_ID \
  | jq '{deleted:.deleted}'
```

---

## Scenario 23: SLA Rules & Response Time Monitoring

**Tier:** SLA
**Features:** Response time SLA rules per signal type, window hours, alert email, SLA breach tracking

### Step 1 — Create SLA Rule for Escalations

```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/sla-rules \
  -d '{
    "name": "Urgent Escalation SLA",
    "window_hours": 4,
    "applies_to": "escalation",
    "alert_email": "gruvesid@gmail.com"
  }' | jq '{id, name, window_hours, applies_to}'
```

### Step 2 — Create SLA Rule for All Signals

```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/sla-rules \
  -d '{
    "name": "General Response SLA",
    "window_hours": 24,
    "applies_to": "all"
  }' | jq '{id, name}'
```

### Step 3 — List SLA Rules

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/sla-rules \
  | jq '[.[] | {name, window_hours, applies_to, active}]'
```

### Step 4 — Update SLA Rule

```bash
SLA_ID=$(curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/sla-rules | jq -r '.[0].id')

curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/sla-rules/$SLA_ID \
  -d '{"window_hours": 2}' | jq '.window_hours'
```
Expected: `2`

---

## Scenario 24: Data Retention & Auto-Purge

**Tier:** Data Management
**Features:** Configurable `retention_days` per project, purge endpoint removes old emails

### Step 1 — Set Retention Policy

```bash
curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  -d '{"config": {"retention_days": 90}}' \
  | jq '.config.retention_days'
```
Expected: `90`

### Step 2 — Trigger Retention Purge

```bash
curl -s -X POST \
  -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/retention/purge \
  | jq '{purged:.purged, retention_days:.retention_days}'
```
Expected: `{ "purged": N, "retention_days": 90 }` where N = emails older than 90 days deleted

### Step 3 — Very Short Retention (Test Deletion Works)

```bash
# Temporarily set 1-day retention
curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  -d '{"config": {"retention_days": 1}}' | jq '.config.retention_days'

# Purge
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/retention/purge | jq '{purged:.purged}'

# Restore to 90 days
curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  -d '{"config": {"retention_days": 90}}' | jq
```

---

## Scenario 25: Command Center — Multi-Project Overview

**Tier:** Enterprise
**Features:** Portfolio view, RED/AMBER/GREEN counts, trend per project, priority/client name
**What was implemented:** `GET /v1/pulse/command-center` with cached health scores + signal stats
**Bug fixed (Session 5):** Command Center page was blinking/re-rendering in a tight loop due to `useCallback(..., [api])` where `api` is a new object reference every render → effect re-fired every render → `setLoading(true)` triggered another render → infinite loop. Fixed by destructuring stable `get`/`post` references from `useApi()` instead of capturing the whole `api` object.

### Step 1 — Fetch Command Center Overview

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/command-center \
  | jq '{red:.red, amber:.amber, green:.green, noData:.no_data, total:(.projects|length)}'
```
Expected:
```json
{ "red": 1, "amber": 2, "green": 3, "noData": 1, "total": 7 }
```

### Step 2 — Verify Project Details in Command Center

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/command-center \
  | jq '.projects[0] | {name, health, scoreNumeric, emailCount, escalationCount, riskCount}'
```
Expected per-project row with all stats

### Step 3 — Set Client Name & Priority on Projects

```bash
curl -s -X PATCH \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  -d '{"config": {"client_name": "Acme Corp", "priority": "tier1"}}' \
  | jq '.config | {client_name, priority}'
```

### Step 4 — Verify Command Center Sorted by Priority

```bash
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/command-center \
  | jq '[.projects[] | {name, priority:.config.priority, health}]'
```
Expected: `tier1` projects appear first, then `tier2`, then `tier3`

### Step 5 — Health Cached for Performance

```bash
# Two rapid calls — second should use cache
time curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/command-center > /dev/null
time curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/command-center > /dev/null
```
Expected: second call is notably faster (cache hit, 60s TTL)

### Step 6 — Verify No Blinking / Re-render Loop (Session 5 fix)

1. Navigate to **Command Center** (`/pulse/command-center`)
2. Open DevTools → **Performance** tab → Record for 5 seconds
3. **Expected:** Page loads once, spinner disappears, cards appear — no repeated flashing
4. **Also verify:** Open DevTools → **Network** tab → filter by `/command-center` — should see exactly **1 request** on load, not a stream of repeated calls
5. Click **Refresh** button → 1 additional request, then stable

```bash
# API side: confirm endpoint returns cleanly
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/command-center \
  | jq '{summary, accountCount:(.accounts|length)}'
```
Expected: `{ "summary": { "red": N, "amber": N, "green": N, "noData": N, "total": N }, "accountCount": N }`

### Step 7 — Verify Auto-Refresh Does Not Blink (5-min timer)

The `setInterval(fetchData, 300000)` should silently update data without showing the loading spinner:
1. Leave the page open for 5+ minutes
2. Data should refresh in the background — **no full-page spinner** on auto-refresh
3. Only the Refresh button manually triggers the spinner

> **Root cause of old blinking:** `fetchData` had `[api]` in its `useCallback` deps. `api` is a plain object literal returned from `useApi()` — it's a new reference every render. So `fetchData` changed every render → effect with `[isReady, fetchData]` re-ran every render → `setLoading(true)` → re-render → loop.
> **Fix:** `const { get, post, isReady } = useApi()` — `get`/`post` come from a stable `useMemo` inside `useApi` and never change identity.

### ✅ Scenario 25 Complete When:
- [ ] RED / AMBER / GREEN counts correct
- [ ] Each project shows `scoreNumeric`, `emailCount`, `escalationCount`
- [ ] `client_name` and `priority` visible in command center
- [ ] Projects sorted by priority
- [ ] Second call faster than first (cache)
- [ ] **No blinking** on page load — exactly 1 network call to `/command-center`
- [ ] Auto-refresh after 5 min does NOT trigger the loading spinner

---

## Scenario 26: Frontend Auth Token Caching & Rate-Limit Resilience ✅

**Tier:** Infrastructure
**Features:** `sessionStorage` JWT cache (1-hour TTL), 429 auto-retry with 2s backoff, global rate limit 500/min
**What was implemented (Session 5):**
- `useApiToken.ts` — caches JWT in `sessionStorage` keyed by user email; skips `/api/auth/token` fetch if cache is fresh
- 429 handling — retries the token fetch once after 2 seconds when rate-limited
- Token cleared from cache on sign-out / session change
- `apps/api/src/index.ts` — global rate limit raised from `rateLimit(100, 60000)` → `rateLimit(500, 60000)`

**Why this was needed:** Every page navigation (and every React remount of the `useApiToken` hook) triggered a fresh `POST /api/auth/token` call. With the old 100 req/min limit shared across all browser traffic to localhost, this quickly exhausted the bucket → 429 → `token` stayed `null` → `api.isReady = false` → all Pulse pages (and other pages) showed an infinite loading spinner.

---

### Step 1 — Verify Token Is Cached in SessionStorage

1. Open browser DevTools → **Application** → **Session Storage** → `http://localhost:3001`
2. After login, look for key `gruveon_api_token`
3. Expected value (JSON):
```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "cachedEmail": "siddhrajsinh.atodaria@gruve.ai",
  "expiresAt": 1742000000000
}
```
4. `expiresAt` should be ~1 hour from now

### Step 2 — Verify No Repeated Token Calls on Navigation

1. Open DevTools → **Network** tab
2. Filter by `auth/token`
3. Navigate between: `/pulse` → `/pulse/command-center` → `/pulse/compare` → `/pulse` → settings
4. **Expected:** Only **1** call to `/api-backend/api/auth/token` (first page load)
5. **Old behavior (before fix):** A new token call on every page navigation

### Step 3 — Verify Token Cache Expiry Behaviour

```bash
# Manually expire the token by editing sessionStorage in DevTools Console:
sessionStorage.setItem('gruveon_api_token', JSON.stringify({
  token: 'expired',
  cachedEmail: 'siddhrajsinh.atodaria@gruve.ai',
  expiresAt: Date.now() - 1000  // 1 second in the past
}))
```
Then navigate to `/pulse` → the hook should detect the expired cache, clear it, and fetch a fresh token.

### Step 4 — Verify Rate Limit Is Now 500/min

```bash
# Fire 150 rapid requests (was impossible with old 100/min limit)
for i in $(seq 1 150); do
  curl -s -o /dev/null -w "%{http_code}\n" \
    http://localhost:4001/health
done | sort | uniq -c
```
Expected: all `200` (no 429s). With old 100/min limit, requests 101+ would return 429.

### Step 5 — Verify Sign-Out Clears Cache

1. Open DevTools → Application → Session Storage — confirm `gruveon_api_token` exists
2. Sign out from the app
3. Check Session Storage again → `gruveon_api_token` **should be gone**
4. Sign back in → new cache entry created

### Step 6 — Simulate 429 Retry Logic

```bash
# Temporarily hammer the rate limit, then verify the app recovers
# This tests that the 2s retry in useApiToken works

# 1. Delete the cached token so the app will try to fetch
# In browser console:
sessionStorage.removeItem('gruveon_api_token')

# 2. Hammer the API rate limit with 510 quick requests
for i in $(seq 1 510); do curl -s http://localhost:4001/health > /dev/null; done

# 3. Immediately navigate to /pulse in the browser
# Expected: brief delay (~2s for retry), then page loads normally
# The spinner should not stay forever — the retry recovers the token
```

### ✅ Scenario 26 Complete When:
- [ ] `gruveon_api_token` visible in Session Storage after login
- [ ] Only 1 `auth/token` network call for entire session (regardless of page navigations)
- [ ] Expired cache → fresh fetch on next navigation
- [ ] Sign-out clears the cache
- [ ] 150 rapid requests to API → no 429 errors (was 100 req/min, now 500 req/min)
- [ ] Pulse page loads without infinite spinner after rate-limit burst

### Implementation Notes

| File | Change |
|------|--------|
| `apps/web/src/hooks/useApiToken.ts` | Added `getCachedToken`, `setCachedToken`, `clearCachedToken` helpers; cache check before fetch; 429 retry logic |
| `apps/api/src/index.ts` | `rateLimit(100, 60000)` → `rateLimit(500, 60000)` |

---

## Quick API Reference (All Endpoints)

```bash
# ── Projects ────────────────────────────────────────────────────────
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:4001/v1/pulse/projects | jq '[.[] | {id, name, health}]'
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:4001/v1/pulse/projects/$PROJECT_ID | jq
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects \
  -d '{"name":"New Project","connectorId":"gmail","connectorInstanceId":"CONN_ID"}' | jq
curl -s -X PATCH -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID \
  -d '{"config":{"mask_emails":true,"retention_days":90}}' | jq

# ── Ingest ──────────────────────────────────────────────────────────
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/ingest -d '{"sync":true}' | jq
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/ingest-log | jq '.log[:3]'

# ── Emails ──────────────────────────────────────────────────────────
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails?limit=20&offset=0&q=urgent" | jq
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/emails/$EMAIL_ID | jq

# ── Signals ─────────────────────────────────────────────────────────
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals | jq '.byType'
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals/reextract | jq
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signals/feedback-stats | jq

# ── Health ──────────────────────────────────────────────────────────
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/health | jq '{score:.score}'
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/health/recompute | jq '.score'
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/command-center | jq '{red:.red, amber:.amber, green:.green}'

# ── Analytics ───────────────────────────────────────────────────────
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/sentiment-trend?days=30" | jq
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/signal-trend?days=30" | jq
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/risk-keywords | jq '.[0:5]'

# ── Contacts ────────────────────────────────────────────────────────
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/contacts?limit=20&q=client" | jq

# ── Custom Rules ────────────────────────────────────────────────────
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/rules | jq '.rules'
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/rules \
  -d '{"name":"Churn risk","signal_type":"risk","keywords":["cancel","churning"],"confidence":0.9}' | jq

# ── Dashboards ──────────────────────────────────────────────────────
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/dashboards | jq
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/dashboards \
  -d '{"name":"Executive Morning Brief"}' | jq
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/dashboards/$DASH_ID/run-all | jq

# ── AI Chat ─────────────────────────────────────────────────────────
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/index | jq '{indexed:.indexed}'
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/chat \
  -d '{"query":"What are the main risks?"}' | jq '.answer'

# ── Summaries & Export ──────────────────────────────────────────────
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/summaries/generate | jq
curl -s -H "Authorization: Bearer $TOKEN" \
  "http://localhost:4001/v1/pulse/projects/$PROJECT_ID/export?format=json" | jq '{emails:(.emails|length)}'

# ── GDPR ────────────────────────────────────────────────────────────
curl -s -X DELETE -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/data | jq '{erased:.erased}'

# ── Retention ───────────────────────────────────────────────────────
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/v1/pulse/projects/$PROJECT_ID/retention/purge | jq
```

---

## Master Verification Checklist

### Foundation (Scenario 1)
- [ ] Gmail connector active for `gruvesid@gmail.com`
- [ ] Project created with correct `connectorId` and `connectorInstanceId`
- [ ] First ingest shows `newCount > 0`, `skippedCount: 0`
- [ ] Ingest log: `status: success`, duration visible
- [ ] Second ingest → `newCount: 0, skippedCount: N` (dedup by `message_id`)
- [ ] Stats cards show `emailCount > 0` after ingest
- [ ] Health score computed: GREEN / AMBER / RED badge
- [ ] Connector type badge (Gmail / Outlook) visible in project list
- [ ] Email row clickable → drill-down slide panel opens
- [ ] Pause sets `status: paused`; scheduled ingest skips paused projects
- [ ] Resume sets `status: active`; auto-ingest resumes
- [ ] Outlook connector (if configured): connects, ingests, shows Outlook badge

### Signal Engine (Scenario 2)
- [ ] All 10 subtypes detected across test emails (5 escalation, 3 risk, 2 appreciation)
- [ ] `reextract` processes all unprocessed emails
- [x] Signal rows include `confidence`, `snippet`, `raw_span`, `velocity_delta` *(verified Session 6)*
- [x] `GET /signals/:signalId` returns nested `email` + `sentiment` objects *(verified Session 6)*
- [x] Filter `?byType=escalation` scopes both `byType` counts and `recent` rows *(verified Session 6)*
- [x] `?recent=N` returns at most N rows *(verified Session 6)*
- [x] `GET /signals/feedback-stats` returns JSON (routing guard working) *(verified Session 6)*
- [x] Project stats: `escalationCount`, `riskCount`, `appreciationCount`, `avgSentiment` as flat fields *(verified Session 6)*
- [ ] Appreciation email → `sentiment.label: positive`
- [ ] Urgent email → `sentiment.label: negative`
- [ ] Neutral status update → `sentiment.label: neutral`, no signals
- [ ] `velocity_delta` populated for emails in same thread
- [ ] Competitor names configured → `competitor_mention` risk signals detected
- [ ] Word boundary check: "cancelling" does NOT match `cancel`
- [ ] AI service `/pulse/extract-signals` returns correct signals
- [ ] AI service `/pulse/sentiment` returns correct label + score
- [ ] LLM fallback: vague text without keywords → AI still returns signals

### Dashboard Builder
- [ ] KPI Tile renders number from AI prompt
- [ ] Insight Text renders 2-3 paragraph AI analysis
- [ ] Table renders columns + rows
- [ ] Chart renders bar/line/area chart
- [ ] Run All populates all components simultaneously

### Privacy & Security
- [ ] `mask_emails: true` → body masked, sender partially masked
- [ ] Chat/index endpoints also respect masking
- [ ] Regex > 300 chars → 400 rejected
- [ ] `(a+)+` pattern → 400 rejected (ReDoS)
- [ ] Non-HTTPS webhook URL → 400 rejected

### Enterprise Features
- [ ] Compare page shows up to 6 projects (7th blocked with warning)
- [ ] Signal feedback marks correct/false_positive/missed
- [ ] Feedback stats show accuracy percentage
- [ ] GDPR erasure empties all 8 tables, resets ingest pointer
- [ ] Re-ingest after erasure works correctly
- [ ] Command center shows portfolio health counts
- [ ] Command center loads without blinking (no re-render loop)
- [ ] Auto-refresh (5 min) updates silently — no full-page spinner

### Frontend Infrastructure (Session 5)
- [ ] `gruveon_api_token` appears in Session Storage after login
- [ ] Only 1 `auth/token` API call per session regardless of page navigations
- [ ] Sign-out clears the session storage cache
- [ ] Pulse page loads even after rate-limit burst (429 retry works)

### Data Management
- [ ] Retention purge deletes emails older than N days
- [ ] CSV export has correct headers
- [ ] JSON export contains emails + signals + health
- [ ] PDF export is a valid PDF file

### AI Features
- [ ] RAG index returns `indexed > 0`
- [ ] Chat answers question about email data
- [ ] Conversation history carries context
- [ ] Empty query → 400
- [ ] Executive summary generation works
- [ ] Action items auto-created from summary

---

## Prompt Quality Guide

| Do | Avoid |
|----|-------|
| `"How many escalation signals? Return total count."` | `"Show me stuff"` |
| `"Bar chart: signal types as labels, counts as values"` | `"Make a chart"` |
| `"Columns: Type, Count, Severity (High/Medium/Low)"` | `"Give me a table"` |
| `"Write 3 paragraphs: health, risks, actions"` | `"Analyze the project"` |
| `"Trend up if score > 0, down if score < 0"` | (omitting direction) |
| `"Reference specific email signals in your answer"` | (generic request) |

The richer the prompt, the more precise the AI output.
