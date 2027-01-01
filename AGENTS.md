# Shopping Atlas — Agent Guide

Private personal shopping & gift tracker backed by a single private Google Sheet (`Items` tab, `A:O`), a private Google Apps Script Web App (`apps-script/`), and an optional zero-dependency helper script (`scripts/buylist.mjs`) wrapping the `gsheets` CLI (no `service-account.json` or `node_modules/` required).

## Sheet Configuration
- **Spreadsheet ID:** `<YOUR_SPREADSHEET_ID>` (pass via `--sheet-id` or `BUYLIST_SPREADSHEET_ID`)
- **URL:** `https://docs.google.com/spreadsheets/d/<YOUR_SPREADSHEET_ID>/edit`
- **Tab Name:** `Items` (Row 1 frozen, `Europe/Copenhagen` timezone)

## Security Rules
- **Private access only:** Keep the Google Sheet private to your Google account (never share publicly or with a link).
- **Web App access:** `apps-script/appsscript.json` must keep `"webapp": { "executeAs": "USER_DEPLOYING", "access": "MYSELF" }`.
- **No public webhooks:** Never add `doPost()` or unauthenticated HTTP endpoints.
- **No committed secrets:** `.clasp.json`, `.clasprc.json`, `.env`, service-account keys, and `node_modules/` are gitignored. Copy `.clasp.example.json` to `.clasp.json` locally and set your `scriptId`.

## Google Sheet Schema (`Items` Tab, Row 1 Headers)
Exact column order (`A` through `O`):
`ID | Item | For | Occasion | Category | Price | Priority | Status | URL | Notes | AddedDate | Shop | BoughtDate | ClosedDate | TrustpilotScore`

| Column | Field | Allowed Values / Format | Default |
| :--- | :--- | :--- | :--- |
| A | `ID` | `ITM-YYYYMMDD-HHMMSS` (`Europe/Copenhagen`, unique) | auto |
| B | `Item` | Non-empty item title | required |
| C | `For` | `Me` (main recipient) or reusable recipient name | `Me` |
| D | `Occasion` | `Everyday`, `Birthday`, `Christmas`, `Anniversary`, or custom | `Everyday` |
| E | `Category` | `Tech`, `Games`, `Books`, `Home`, `Clothing`, `Other` *(dropdown validated)* | `Other` |
| F | `Price` | Non-negative number in DKK | `0` |
| G | `Priority` | `High`, `Medium`, `Low` *(dropdown validated)* | `Medium` |
| H | `Status` | `Want`, `Ordered`, `Shipped`, `Ready for Pickup`, `Delivered`, `Bought`, `Archived` *(dropdown validated)* | `Want` |
| I | `URL` | Optional `http://` or `https://` link | `""` |
| J | `Notes` | Size, color, or gift context | `""` |
| K | `AddedDate` | `YYYY-MM-DD` (`Europe/Copenhagen`) | auto |
| L | `Shop` | Optional store/merchant name | `""` |
| M | `BoughtDate` | Optional `YYYY-MM-DD` (auto-stamped on `Bought`, preserved on `Archived`) | `""` |
| N | `ClosedDate` | Optional `YYYY-MM-DD` (auto-stamped on `Bought` or `Archived`) | `""` |
| O | `TrustpilotScore` | Optional numeric `1.0`–`5.0` score for the webshop (`""` if absent) | `""` |

## Managing Items (`scripts/buylist.mjs` & `gsheets`)
Always read/search before adding to prevent duplicates, look up the exact row by `ID` before updating or deleting, and write with `--value-input RAW` (using `"data"`, never `"values"`) so prices and Trustpilot scores stay numeric, dates stay `YYYY-MM-DD`, and formulas/commas are stored literally.

### Option A — Helper Script (`scripts/buylist.mjs`)
```bash
export BUYLIST_SPREADSHEET_ID="<YOUR_SPREADSHEET_ID>"

# List with filtering & sorting (sort: priority|shop|category|price|added|bought|closed|trustpilot)
node scripts/buylist.mjs list --status Active --json
node scripts/buylist.mjs list --min-trustpilot 4.0 --sort trustpilot --json
node scripts/buylist.mjs list --shop "Elgiganten" --category "Tech" --min-price 500 --max-price 3000 --sort price --order desc
node scripts/buylist.mjs list --status All --closed-from 2027-01-01 --closed-to 2027-12-31 --sort closed

# Add an item (validates enums/price/Trustpilot 1.0–5.0/URL/dates, generates unique ITM- ID, writes RAW)
node scripts/buylist.mjs add \
  --item "Sony WH-1000XM5" \
  --for "Me" \
  --shop "Elgiganten" \
  --trustpilot 4.2 \
  --occasion "Everyday" \
  --category "Tech" \
  --price 2499 \
  --priority "High" \
  --status "Shipped" \
  --url "https://example.com/product" \
  --notes "Black"

# Update fields / status / Trustpilot score ("" clears TrustpilotScore; Bought stamps BoughtDate + ClosedDate)
node scripts/buylist.mjs update --id "ITM-20270101-120000" --trustpilot 4.6
node scripts/buylist.mjs update --id "ITM-20270101-120000" --status "Bought"

# Archive (default: Status=Archived, stamps ClosedDate, preserves BoughtDate) or permanently delete (--hard)
node scripts/buylist.mjs delete --id "ITM-20270101-120000"
node scripts/buylist.mjs delete --id "ITM-20270101-120000" --hard
```

### Option B — Direct `gsheets` CLI
```bash
# Read all rows (UNFORMATTED_VALUE keeps numeric prices & Trustpilot scores clean across locales)
gsheets readonly read <YOUR_SPREADSHEET_ID> 'Items!A1:O' --value-render-option UNFORMATTED_VALUE --json

# Write/append safely via JSON batch file (RAW input, "data" key — never "values")
gsheets mutate batch <YOUR_SPREADSHEET_ID> -f ops.json --value-input RAW

# Permanently remove a row (only when explicitly requested)
gsheets mutate delete-rows <YOUR_SPREADSHEET_ID> --range 'Items!2:2'
```

## Deploying & Updating the Apps Script Web App

### Apps Script UI (No `clasp` required)
1. Open your Google Sheet → **Extensions → Apps Script**.
2. Open **Project Settings** and enable **Show "appsscript.json" manifest file in editor**.
3. Copy `apps-script/appsscript.json`, `apps-script/Code.gs`, and `apps-script/Index.html` (as an HTML file named `Index`).
4. Click **Deploy → New deployment → Web app**:
   - **Execute as:** `Me`
   - **Who has access:** `Only myself`
5. Bookmark the `/exec` URL on your phone's home screen.

To update later without changing your URL: **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**.

### Local `clasp` Workflow
1. Copy `.clasp.example.json` to `.clasp.json` and fill in your `scriptId` (keeping `"rootDir": "./apps-script"`).
2. Push files and update the **existing** deployment:
   ```bash
   clasp push
   clasp deployments
   clasp deploy --deploymentId <EXISTING_DEPLOYMENT_ID> --description "Update description"
   ```
