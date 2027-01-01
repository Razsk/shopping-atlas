# Shopping Atlas

A strictly private personal shopping & gift tracker backed by a **single Google Sheet** (`Items` tab), a **mobile-first Google Apps Script Web App** (`Only myself` access, no public webhook), and an optional zero-dependency CLI helper (`scripts/buylist.mjs`) for AI/terminal workflows.

## Architecture

```text
                    ┌────────────────────────────────────────┐
                    │   Google Sheet ("Items" tab, A:K)      │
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
            │ • LockService on writes     │    │ • Schema & enum validation  │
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

- **No servers, no cloud DB costs, no service-account keys.**
- **Private by default:** `apps-script/appsscript.json` restricts access to `"MYSELF"` (`"executeAs": "USER_DEPLOYING"`), and `Code.gs` intentionally exposes no `doPost()` endpoint.
- **Fast mobile UI:** `apps-script/Index.html` is a single self-contained dark-mode page with live search, dynamic `For` recipient pills, `Status` pills (`Active` default), DKK formatting, sanitized external links, 1-tap status cycling, and an Add/Edit modal with optimistic rollback on error.

## Sheet Schema (`Items` Tab, Row 1 Headers)

Exact column order (`A` through `K`):

| Column | Field | Allowed Values / Format | Default |
| :--- | :--- | :--- | :--- |
| A | `ID` | `ITM-YYYYMMDD-HHMMSS` (`Europe/Copenhagen`, unique) | auto |
| B | `Item` | Non-empty item title | required |
| C | `For` | `Me` or recipient name | `Me` |
| D | `Occasion` | `Everyday`, `Birthday`, `Christmas`, `Anniversary`, or custom | `Everyday` |
| E | `Category` | `Tech`, `Games`, `Books`, `Home`, `Clothing`, `Other` | `Other` |
| F | `Price` | Non-negative number in DKK | `0` |
| G | `Priority` | `High`, `Medium`, `Low` | `Medium` |
| H | `Status` | `Want`, `Ordered`, `Bought`, `Archived` | `Want` |
| I | `URL` | Optional `http://` or `https://` link | `""` |
| J | `Notes` | Size, color, store, or gift context | `""` |
| K | `AddedDate` | `YYYY-MM-DD` (`Europe/Copenhagen`) | auto |

## Quick Start

1. **Create a private Google Sheet** with a tab named `Items` and Row 1 headers matching `A`–`K` above (freeze Row 1 and optionally add dropdown validations for `Category`, `Priority`, and `Status`).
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
   node scripts/buylist.mjs add --item "Sony WH-1000XM5" --category "Tech" --price 2499 --priority "High"
   node scripts/buylist.mjs list --status Active --json
   ```
   See [AGENTS.md](AGENTS.md) for the full command reference and schema rules.

## Optional: Local `clasp` & GitHub Actions CI/CD

Copy `.clasp.example.json` to `.clasp.json` (gitignored) and set your Apps Script `scriptId` to push locally:

```bash
clasp push
clasp deployments
clasp deploy --deploymentId <EXISTING_DEPLOYMENT_ID> --description "Update UI"
```

The included workflow ([`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)) automatically runs security and syntax checks on every push/PR (`MYSELF` access, no `doPost`, valid JS syntax). To enable automatic Web App deploys on pushes to `main` touching `apps-script/**`, add these repository secrets:

- `CLASPRC_JSON` — contents of `~/.clasprc.json` from `clasp login`
- `SCRIPT_ID` — your Apps Script project ID
- `DEPLOYMENT_ID` — your existing Web App deployment ID (from `clasp deployments`)

If any of those secrets are not configured, the `deploy` job skips gracefully while `verify` still runs.

## Security & Privacy

- Keep your Google Sheet private to your Google account.
- Never commit `.clasp.json`, `.clasprc.json`, `.env`, service-account keys, or spreadsheet IDs.
- All writes use literal/plain-text storage (`RAW` in `scripts/buylist.mjs`, `'@'` text format in `Code.gs`) to prevent formula injection and date reformatting.
- All user-supplied values in `Index.html` are HTML-escaped and URLs are restricted to `http://` and `https://`.

## License

[MIT](LICENSE)
