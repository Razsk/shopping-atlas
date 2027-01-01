# Shopping Atlas

A strictly private personal shopping & gift tracker backed by a **single Google Sheet** (`Items` tab, `A:O`), a **mobile-first Google Apps Script Web App** (`Only myself` access, no public webhook), and an optional zero-dependency CLI helper (`scripts/buylist.mjs`) for AI/terminal workflows.

## Architecture

```text
                    ┌────────────────────────────────────────┐
                    │   Google Sheet ("Items" tab, A:O)      │
                    │   Single source of truth (private)     │
                    └──────▲──────────────────────────▲──────┘
                           │                          │
     SpreadsheetApp        │                          │ gsheets CLI
     (container-bound)     │                          │ (OAuth, RAW writes)
                           │                          │
            ┌──────────────┴──────────────┐    ┌──────┴──────────────────────┐
            │ Apps Script Backend         │    │ Optional Helper Script      │
            │ apps-script/Code.gs         │    │ scripts/buylist.mjs         │
            │ • doGet() only (no doPost)  │    │ • Zero npm dependencies     │
            │ • LockService on writes     │    │ • Sort, filter & validation │
            └──────────────▲──────────────┘    └─────────────────────────────┘
                           │
             google.script.run RPC
                           │
            ┌──────────────┴──────────────┐
            │ Mobile Web App UI           │
            │ apps-script/Index.html      │
            │ • Dark-mode, zero build     │
            │ • Optimistic UI + rollback  │
            └─────────────────────────────┘
```

## Key Features
- **Full Delivery Lifecycle:** Track items across `Want`, `Ordered`, `Shipped`, `Ready for Pickup`, `Delivered`, `Bought`, and `Archived`. The default `Active` view shows all open/in-transit items and hides closed (`Bought` / `Archived`) entries.
- **Automatic `BoughtDate` & `ClosedDate`:** Marking an item **`Bought`** stamps both `BoughtDate` and `ClosedDate` (`Europe/Copenhagen`). Archiving an item stamps `ClosedDate` while preserving any existing `BoughtDate`. Moving an item back to an active status clears both dates unless explicitly specified.
- **Sort & Filter Everything:** Sort ascending or descending (blanks always last) and filter by **Shop**, **Trustpilot score (`1.0`–`5.0`)**, **Category**, **Price (DKK range)**, **Date Added**, **Date Bought**, and **Date Closed**—plus live search, **Recipient (`For`)** pills, and **Status** pills.
- **1-Tap Bought, Archive & Restore:** Direct card action buttons with optimistic UI and per-item rollback on error.
- **Reusable Recipients & Shops:** `Me` is the default main recipient; adding any new recipient or shop name saves it to quick-pick chips (merged from the sheet and `localStorage`) so you can reuse names in one tap, and selecting a known shop automatically prefills its saved Trustpilot score if empty.
- **Private & Zero-Infra:** No servers, no cloud DB costs, no service-account keys. `apps-script/appsscript.json` restricts access to `"MYSELF"` (`"executeAs": "USER_DEPLOYING"`), and `Code.gs` intentionally exposes no `doPost()` endpoint.

## Sheet Schema (`Items` Tab, Row 1 Headers)

Exact column order (`A` through `O`). Existing 11-, 13-, or 14-column sheets automatically receive the missing trailing headers (`Shop`, `BoughtDate`, `ClosedDate`, `TrustpilotScore`) on first load.

| Column | Field | Allowed Values / Format | Default |
| :--- | :--- | :--- | :--- |
| A | `ID` | `ITM-YYYYMMDD-HHMMSS` (`Europe/Copenhagen`, unique) | auto |
| B | `Item` | Non-empty item title | required |
| C | `For` | `Me` (main recipient) or reusable recipient name | `Me` |
| D | `Occasion` | `Everyday`, `Birthday`, `Christmas`, `Anniversary`, or custom | `Everyday` |
| E | `Category` | `Tech`, `Games`, `Books`, `Home`, `Clothing`, `Other` | `Other` |
| F | `Price` | Non-negative number in DKK | `0` |
| G | `Priority` | `High`, `Medium`, `Low` | `Medium` |
| H | `Status` | `Want`, `Ordered`, `Shipped`, `Ready for Pickup`, `Delivered`, `Bought`, `Archived` | `Want` |
| I | `URL` | Optional `http://` or `https://` link | `""` |
| J | `Notes` | Size, color, or gift context | `""` |
| K | `AddedDate` | `YYYY-MM-DD` (`Europe/Copenhagen`) | auto |
| L | `Shop` | Optional store/merchant name | `""` |
| M | `BoughtDate` | Optional `YYYY-MM-DD` (auto-stamped on `Bought`, preserved on `Archived`) | `""` |
| N | `ClosedDate` | Optional `YYYY-MM-DD` (auto-stamped on `Bought` or `Archived`) | `""` |
| O | `TrustpilotScore` | Optional numeric `1.0`–`5.0` score for the webshop (`""` if absent) | `""` |

## Quick Start

### Step 1: Create Your Private Google Sheet

You can let an AI assistant create the entire spreadsheet for you automatically, or set it up manually in about a minute.

#### Option A — Use an LLM to Create It Automatically (Recommended)

If you use an AI assistant with Google Sheets write access (such as Antigravity with the **Google Sheets** plugin connected), paste this prompt verbatim:

```text
Create a brand-new, strictly private Google Sheet titled "Buy List" in my Google Drive.
Do NOT share it publicly or enable link sharing.

Configure it as follows:
1. Rename the first tab to: Items
2. Set the spreadsheet timezone to: Europe/Copenhagen (replace with your timezone if different)
   and set the locale to: da_DK (replace with your local locale if different).
3. Write these exact 15 column headers into Items!A1:O1 using RAW value input:
   ID | Item | For | Occasion | Category | Price | Priority | Status | URL | Notes | AddedDate | Shop | BoughtDate | ClosedDate | TrustpilotScore
4. Freeze Row 1, bold the header row, set its background to #161B22 and text color to #F0F6FC,
   and align headers left.
5. Set clean column widths (pixels):
   A=180, B=260, C=110, D=120, E=100, F=95, G=90, H=130, I=220, J=260, K=105, L=140, M=115, N=115, O=120
6. Add strict dropdown data validation rules:
   - Items!E2:E1000 (Category): Tech, Games, Books, Home, Clothing, Other
   - Items!G2:G1000 (Priority): High, Medium, Low
   - Items!H2:H1000 (Status): Want, Ordered, Shipped, Ready for Pickup, Delivered, Bought, Archived
7. Read back Items!A1:O1 to verify all 15 headers match exactly, then reply with my new
   Spreadsheet ID and Google Sheet URL.
```

#### Option B — Create It Manually

1. Open [https://sheets.new](https://sheets.new) to create a blank Google Sheet. Keep sharing set to **Restricted** (private to your account).
2. Rename the spreadsheet to **`Buy List`** (top-left title) and rename the bottom tab from `Sheet1` to **`Items`**.
3. Put these exact 15 headers in Row 1 (`A1` through `O1`):
   - `A1`: `ID` · `B1`: `Item` · `C1`: `For` · `D1`: `Occasion` · `E1`: `Category` · `F1`: `Price` · `G1`: `Priority` · `H1`: `Status` · `I1`: `URL` · `J1`: `Notes` · `K1`: `AddedDate` · `L1`: `Shop` · `M1`: `BoughtDate` · `N1`: `ClosedDate` · `O1`: `TrustpilotScore`
4. Freeze Row 1 via **View → Freeze → 1 row**.
5. *(Optional)* Add dropdown rules via **Data → Data validation** on `E2:E1000` (`Category`), `G2:G1000` (`Priority`), and `H2:H1000` (`Status`) using the allowed values in the schema table above.

> **Where to find your Spreadsheet ID:** Open the sheet and copy the string between `/d/` and `/edit` in your browser URL:
> `https://docs.google.com/spreadsheets/d/<YOUR_SPREADSHEET_ID>/edit`

---

### Step 2: Deploy the Private Google Apps Script Web App

**Google Apps Script** ([https://script.google.com](https://script.google.com)) is Google's built-in serverless runtime for Sheets and Workspace—it hosts your mobile UI on Google's infrastructure for free with no servers or API keys. By opening it **directly from inside your Sheet**, the script becomes *container-bound* to that spreadsheet, so you don't even need to paste your Spreadsheet ID into `Code.gs`.

1. **Open the Apps Script editor from your Sheet:**
   - Open your **`Buy List`** Google Sheet.
   - In the top menu bar, click **Extensions → Apps Script**.
   - A new browser tab opens at `https://script.google.com/home/projects/.../edit`.
   - Click **Untitled project** in the top-left corner and rename it to **`Shopping Atlas`**.
2. **Expose the manifest file (`appsscript.json`):**
   - Click the **gear icon (Project Settings)** in the left sidebar.
   - Check the box **Show "appsscript.json" manifest file in editor**.
   - *(Tip: your **Script ID** is also displayed on this page—copy it later if you want to use `clasp` or GitHub Actions.)*
   - Click the **Editor (`<>`)** icon in the left sidebar to return to the file list.
3. **Copy the three files from [`apps-script/`](apps-script/) into the editor:**
   - **`appsscript.json`**: Click `appsscript.json`, replace its entire contents with [`apps-script/appsscript.json`](apps-script/appsscript.json), and press **Ctrl+S** (**Cmd+S** on Mac). *(Change `"timeZone"` if you are outside `Europe/Copenhagen`.)*
   - **`Code.gs`**: Click `Code.gs`, delete the default `function myFunction() {}` stub, paste [`apps-script/Code.gs`](apps-script/Code.gs), and save.
   - **`Index.html`**: Click the **`+`** button next to **Files**, choose **HTML**, and name it **`Index`** *(case-sensitive—Apps Script appends `.html` automatically)*. Replace the default HTML template with [`apps-script/Index.html`](apps-script/Index.html) and save.
4. **Deploy as a private Web App:**
   - Click the blue **Deploy** button (top-right) → **New deployment**.
   - Next to **Select type**, click the **gear icon** and pick **Web app**.
   - Configure the fields:
     - **Description:** `Initial deploy`
     - **Execute as:** `Me`
     - **Who has access:** **`Only myself`** *(critical—keeps the app strictly private to your Google account)*
   - Click **Deploy**.
5. **Approve the one-time personal authorization prompt:**
   - Click **Authorize access** and select your Google account.
   - Because this is your own private, unpublished script, Google displays *"Google hasn't verified this app"*. This is normal for personal Apps Script projects: click **Advanced → Go to Shopping Atlas (unsafe) → Allow**. Only your own script gains access to your own Sheet.
6. **Bookmark the Web App URL on your phone:**
   - Copy the generated **Web app URL** (`https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec`).
   - Open it in your phone's browser while signed in to the same Google account, then pin it to your home screen:
     - **iOS Safari:** Share icon → **Add to Home Screen**
     - **Android Chrome:** Menu (`⋮`) → **Add to home screen**
   - You can always reopen your Apps Script project later from [https://script.google.com/home](https://script.google.com/home) (or **Extensions → Apps Script** inside the Sheet).
7. **Updating later without changing your bookmarked URL:**
   - After editing any file in the Apps Script editor and saving, click **Deploy → Manage deployments → Edit (pencil icon) → Version: New version → Deploy**. Your `/exec` URL stays identical.

---

### Step 3: Optional — Manage Items from the Terminal or AI Agents (`scripts/buylist.mjs`)

This step is **completely optional** if you only use the mobile Web App and Google Sheet UI.

[`scripts/buylist.mjs`](scripts/buylist.mjs) is a **zero-dependency Node.js CLI wrapper** around the `gsheets` CLI. It enforces the 15-column `A:O` schema, validates categories/priorities/statuses/prices/Trustpilot scores (`1.0`–`5.0`)/`http(s)` URLs/`YYYY-MM-DD` dates, generates unique `ITM-YYYYMMDD-HHMMSS` IDs (`Europe/Copenhagen`), automatically stamps/preserves `BoughtDate` and `ClosedDate`, and writes every row with `--value-input RAW` (no `npm install`, `node_modules/`, or `service-account.json` required).

#### Prerequisites
1. **Node.js 18+** (`node -v`)
2. **Authenticated `gsheets` CLI** on your `PATH` (for example, inside Antigravity with the Google Sheets plugin connected; verify with `gsheets auth status`)
3. Your **Spreadsheet ID** from Step 1

#### Clone & Configure

```bash
git clone https://github.com/Razsk/shopping-atlas.git
cd shopping-atlas

# Option A — Export once for your shell session (macOS / Linux / bash / zsh)
export BUYLIST_SPREADSHEET_ID="<YOUR_SPREADSHEET_ID>"

# Option B — PowerShell (Windows)
$env:BUYLIST_SPREADSHEET_ID = "<YOUR_SPREADSHEET_ID>"

# Option C — Or skip the env var and pass --sheet-id "<YOUR_SPREADSHEET_ID>" on any command
node scripts/buylist.mjs --help
```

#### Common Commands

- **Add an item** *(prints compact JSON including the newly generated `id` you can pass to `update`/`delete`)*:
  ```bash
  node scripts/buylist.mjs add \
    --item "Sony WH-1000XM5" \
    --for "Me" \
    --shop "Elgiganten" \
    --trustpilot 4.2 \
    --occasion "Everyday" \
    --category "Tech" \
    --price 2499 \
    --priority "High" \
    --status "Want" \
    --url "https://example.com/product" \
    --notes "Black"
  ```
- **List, search, filter & sort** *(prints a readable table by default; add `--json` for compact JSON)*:
  ```bash
  # Active items (Want, Ordered, Shipped, Ready for Pickup, Delivered)
  node scripts/buylist.mjs list --status Active

  # Filter by shop, Trustpilot score, category, and DKK price range
  node scripts/buylist.mjs list --shop "Elgiganten" --category "Tech" --min-price 500 --max-price 3000 --sort price --order desc
  node scripts/buylist.mjs list --min-trustpilot 4.0 --sort trustpilot --json

  # Filter by recipient, delivery status, or free-text search
  node scripts/buylist.mjs list --for "Me" --status "Ready for Pickup"
  node scripts/buylist.mjs list --search "headphones" --json

  # Filter by Added, Bought, or Closed date ranges
  node scripts/buylist.mjs list --status All --added-from 2027-01-01 --sort added
  node scripts/buylist.mjs list --status All --bought-from 2027-01-01 --bought-to 2027-12-31 --sort bought
  node scripts/buylist.mjs list --status All --closed-from 2027-01-01 --closed-to 2027-12-31 --sort closed
  ```
- **Update fields & advance delivery status** *(only specified flags change; untouched columns are preserved)*:
  ```bash
  node scripts/buylist.mjs update --id "ITM-20270101-120000" --status "Shipped"
  node scripts/buylist.mjs update --id "ITM-20270101-120000" --status "Ready for Pickup"
  node scripts/buylist.mjs update --id "ITM-20270101-120000" --status "Delivered"

  # Marking Bought auto-stamps both BoughtDate and ClosedDate (Europe/Copenhagen)
  node scripts/buylist.mjs update --id "ITM-20270101-120000" --status "Bought"
  node scripts/buylist.mjs update --id "ITM-20270101-120000" --shop "Proshop" --trustpilot 4.6 --price 2299
  ```
- **Archive vs. permanently delete**:
  ```bash
  # Safe default: sets Status to "Archived", stamps ClosedDate (if blank), and preserves BoughtDate
  node scripts/buylist.mjs delete --id "ITM-20270101-120000"

  # Permanent removal: deletes the spreadsheet row completely (cannot be undone)
  node scripts/buylist.mjs delete --id "ITM-20270101-120000" --hard
  ```

- **Global flags & options:** `--sheet-id <id>`, `--sheet-name <name>` (default `Items`), `--sort <priority|shop|category|price|added|bought|closed|trustpilot>`, and `--order <asc|desc>`.
- See [AGENTS.md](AGENTS.md) for the complete schema reference, safety rules, and direct `gsheets` CLI fallback recipes.

> **Antigravity Skill Template:** This repository includes a sanitized, ready-to-use workspace skill at [`.agents/skills/shopping-atlas/SKILL.md`](.agents/skills/shopping-atlas/SKILL.md). Antigravity auto-discovers it when you open this repo—just export `BUYLIST_SPREADSHEET_ID`, or copy it into your personal Antigravity skills with your own Sheet ID (never commit your real Spreadsheet ID to a public fork).

## Optional: Local `clasp` & GitHub Actions CI/CD

Copy `.clasp.example.json` to `.clasp.json` (gitignored) and set your Apps Script `scriptId` to push locally:

```bash
clasp push
clasp deployments
clasp deploy --deploymentId <EXISTING_DEPLOYMENT_ID> --description "Update UI"
```

The included workflow ([`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)) runs [`gitleaks`](https://github.com/gitleaks/gitleaks-action) secret scanning and [`scripts/verify.mjs`](scripts/verify.mjs) (manifest `MYSELF` access, no `doPost`, valid JS syntax, no hardcoded Spreadsheet ID, forbidden tracked files, and secret/ID pattern checks) on every push and PR. You can also run `node scripts/verify.mjs` locally before committing. To enable automatic Web App deploys on pushes to `main`, add these repository secrets:

- `CLASPRC_JSON` — contents of `~/.clasprc.json` from `clasp login`
- `SCRIPT_ID` — your Apps Script project ID
- `DEPLOYMENT_ID` — your existing Web App deployment ID (from `clasp deployments`)

If any of those secrets are not configured, the `deploy` job skips gracefully while `verify` still runs.

## Security & Privacy

- Keep your Google Sheet private to your Google account.
- Never commit `.clasp.json`, `.clasprc.json`, `.env`, service-account keys, spreadsheet exports (`*.csv`, `*.tsv`, `*.xlsx`, `*.xls`, `*.ods`), or real spreadsheet IDs.
- Enable **GitHub Secret Scanning & Push Protection** on public forks (**Settings → Code security**) so GitHub blocks pushes containing real OAuth tokens or keys automatically.
- All writes use literal/plain-text storage (`RAW` in `scripts/buylist.mjs`, `'@'` text format across `A:E` and `G:N`, and `0.0` numeric format on `O` in `Code.gs`) to prevent formula injection and date reformatting.
- All user-supplied values in `Index.html` are HTML-escaped and URLs are restricted to `http://` and `https://`.

## License

[MIT](LICENSE)
