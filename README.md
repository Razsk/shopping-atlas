# Shopping Atlas

A strictly private personal shopping & gift tracker backed by a **single Google Sheet** (`Items` tab, `A:N`), a **mobile-first Google Apps Script Web App** (`Only myself` access, no public webhook), and an optional zero-dependency CLI helper (`scripts/buylist.mjs`) for AI/terminal workflows.

## Architecture

```text
                    ┌────────────────────────────────────────┐
                    │   Google Sheet ("Items" tab, A:N)      │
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
- **Sort & Filter Everything:** Sort ascending or descending (blanks always last) and filter by **Shop**, **Category**, **Price (DKK range)**, **Date Added**, **Date Bought**, and **Date Closed**—plus live search, **Recipient (`For`)** pills, and **Status** pills.
- **1-Tap Bought, Archive & Restore:** Direct card action buttons with optimistic UI and per-item rollback on error.
- **Reusable Recipients & Shops:** `Me` is the default main recipient; adding any new recipient or shop name saves it to quick-pick chips (merged from the sheet and `localStorage`) so you can reuse names in one tap.
- **Private & Zero-Infra:** No servers, no cloud DB costs, no service-account keys. `apps-script/appsscript.json` restricts access to `"MYSELF"` (`"executeAs": "USER_DEPLOYING"`), and `Code.gs` intentionally exposes no `doPost()` endpoint.

## Sheet Schema (`Items` Tab, Row 1 Headers)

Exact column order (`A` through `N`). Existing 11- or 13-column sheets automatically receive the missing trailing headers (`Shop`, `BoughtDate`, `ClosedDate`) on first load.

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

## Quick Start

1. **Create a private Google Sheet** with a tab named `Items` and Row 1 headers matching `A`–`N` above (freeze Row 1 and optionally add dropdown validations for `Category`, `Priority`, and `Status`).
2. **Deploy the Apps Script Web App (one-time setup):**
   - Open your Sheet → **Extensions → Apps Script**.
   - In **Project Settings**, enable **Show "appsscript.json" manifest file in editor**.
   - Copy:
     - `apps-script/appsscript.json` → `appsscript.json`
     - `apps-script/Code.gs` → `Code.gs`
     - `apps-script/Index.html` → new HTML file named `Index`
   - Click **Deploy → New deployment → Web app** → **Execute as:** `Me` → **Who has access:** `Only myself`.
   - Bookmark the `/exec` URL on your phone's home screen.
3. **Optional — Use `scripts/buylist.mjs` with the `gsheets` CLI:**
   ```bash
   export BUYLIST_SPREADSHEET_ID="<YOUR_SPREADSHEET_ID>"
   node scripts/buylist.mjs add --item "Sony WH-1000XM5" --shop "Elgiganten" --category "Tech" --price 2499 --status "Shipped"
   node scripts/buylist.mjs list --status "Ready for Pickup"
   node scripts/buylist.mjs list --status All --closed-from 2027-01-01 --sort closed
   ```
   See [AGENTS.md](AGENTS.md) for the full command reference and schema rules.

## Optional: Local `clasp` & GitHub Actions CI/CD

Copy `.clasp.example.json` to `.clasp.json` (gitignored) and set your Apps Script `scriptId` to push locally:

```bash
clasp push
clasp deployments
clasp deploy --deploymentId <EXISTING_DEPLOYMENT_ID> --description "Update UI"
```

The included workflow ([`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)) automatically runs security and syntax checks on every push/PR (`MYSELF` access, no `doPost`, valid JS syntax). To enable automatic Web App deploys on pushes to `main`, add these repository secrets:

- `CLASPRC_JSON` — contents of `~/.clasprc.json` from `clasp login`
- `SCRIPT_ID` — your Apps Script project ID
- `DEPLOYMENT_ID` — your existing Web App deployment ID (from `clasp deployments`)

If any of those secrets are not configured, the `deploy` job skips gracefully while `verify` still runs.

## Security & Privacy

- Keep your Google Sheet private to your Google account.
- Never commit `.clasp.json`, `.clasprc.json`, `.env`, service-account keys, or spreadsheet IDs.
- All writes use literal/plain-text storage (`RAW` in `scripts/buylist.mjs`, `'@'` text format across `A:E` and `G:N` in `Code.gs`) to prevent formula injection and date reformatting.
- All user-supplied values in `Index.html` are HTML-escaped and URLs are restricted to `http://` and `https://`.

## License

[MIT](LICENSE)
