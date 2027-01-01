---
name: shopping-atlas
description: Manage a private personal Shopping Atlas buy list & gift tracker backed by a Google Sheet (Items tab, A:O) via the gsheets CLI and scripts/buylist.mjs. Use when adding, searching, sorting, filtering (by shop, Trustpilot score, category, recipient, price, date added, date bought, or date closed), updating status (Want, Ordered, Shipped, Ready for Pickup, Delivered, Bought, Archived), archiving, deleting, estimating DKK totals, or updating the private Google Apps Script Web App.
---
# Shopping Atlas Skill Template

Manage a strictly private Google Sheets shopping and gift tracker directly via the connected `gsheets` CLI (no `service-account.json`, `.env`, or `npm` packages required).

## Sheet Configuration
- **Spreadsheet ID:** Read from `BUYLIST_SPREADSHEET_ID` in the environment. If unset, locate it with `gsheets readonly list "Buy List"` or ask the user for their Spreadsheet ID.
- **Tab:** `Items` (Row 1 frozen, `Europe/Copenhagen` timezone by default)
- **Privacy:** Never commit a real Spreadsheet ID or personal URL back to a public fork.

## Exact Schema (`Items!A1:O1`)
`ID | Item | For | Occasion | Category | Price | Priority | Status | URL | Notes | AddedDate | Shop | BoughtDate | ClosedDate | TrustpilotScore`

| Col | Field | Allowed Values / Format | Default |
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

### `BoughtDate` & `ClosedDate` Lifecycle
- **Active statuses:** `Want`, `Ordered`, `Shipped`, `Ready for Pickup`, `Delivered`. Moving back to any active status clears `BoughtDate` and `ClosedDate` unless explicitly passed.
- **Closed statuses:** `Bought` and `Archived`.
  - Setting `Status` to **`Bought`** auto-stamps both `BoughtDate` and `ClosedDate` to today (`Europe/Copenhagen`) if blank.
  - Setting `Status` to **`Archived`** preserves any existing `BoughtDate` and auto-stamps `ClosedDate` to today if blank.

## Mandatory Guardrails
1. **Check for duplicates first:** Always read/search the Sheet before adding an item mentioned in conversation.
2. **Lookup exact row by `ID`:** Never guess a row number when updating or deleting. Always read `Items!A1:O` first and match column `A` (`ID`).
3. **Always use `RAW` writes:** Use `gsheets mutate batch <ID> -f ops.json --value-input RAW` (with `"data": [[...]]`, never `"values"`) or `scripts/buylist.mjs` so numeric DKK prices and Trustpilot scores stay numbers, dates stay `YYYY-MM-DD`, and commas or leading `=` characters stay literal text.
4. **Safe delete default:** Default delete sets `Status` (column `H`) to `Archived` and stamps `ClosedDate` (column `N`) if blank, preserving `BoughtDate`. Only run `mutate delete-rows` / `--hard` when the user explicitly asks to permanently delete a row.
5. **Strict privacy:** Keep the Google Sheet restricted (never public or link-shared), keep `"access": "MYSELF"` in `apps-script/appsscript.json`, and never add a `doPost()` webhook.

## Preferred Workflow (`scripts/buylist.mjs`)
Ensure `BUYLIST_SPREADSHEET_ID` is exported (or pass `--sheet-id "<YOUR_SPREADSHEET_ID>"`):

```bash
# List with filtering & sorting (Active = Want, Ordered, Shipped, Ready for Pickup, Delivered)
node scripts/buylist.mjs list --status Active --json
node scripts/buylist.mjs list --min-trustpilot 4.0 --sort trustpilot --json
node scripts/buylist.mjs list --shop "Elgiganten" --category "Tech" --min-price 500 --max-price 3000 --sort price --order desc
node scripts/buylist.mjs list --status All --closed-from 2027-01-01 --closed-to 2027-12-31 --sort closed --json

# Add item (validates enums, price, Trustpilot 1.0–5.0, http(s) URL, YYYY-MM-DD dates)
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

# Update status / Trustpilot score (comma decimals like "3,9" normalize to 3.9; "" clears)
node scripts/buylist.mjs update --id "ITM-20270101-120000" --trustpilot 4.6
node scripts/buylist.mjs update --id "ITM-20270101-120000" --status "Bought"

# Archive (default: Status=Archived, stamps ClosedDate, keeps BoughtDate) or permanently delete (--hard)
node scripts/buylist.mjs delete --id "ITM-20270101-120000"
node scripts/buylist.mjs delete --id "ITM-20270101-120000" --hard
```

Supported `--sort` values: `priority`, `shop`, `category`, `price`, `added`, `bought`, `closed`, `trustpilot` (with `--order asc|desc`).

## Direct `gsheets` Fallback Recipes
```bash
# Read all rows (UNFORMATTED_VALUE keeps DKK prices & Trustpilot scores numeric across locales)
gsheets readonly read "$BUYLIST_SPREADSHEET_ID" 'Items!A1:O' --value-render-option UNFORMATTED_VALUE --json

# Append or update via JSON batch file ("data", never "values")
gsheets mutate batch "$BUYLIST_SPREADSHEET_ID" -f ops.json --value-input RAW

# Permanently delete a verified row (explicit user request only)
gsheets mutate delete-rows "$BUYLIST_SPREADSHEET_ID" --range 'Items!2:2'
```

## Response Tips
- Confirm the exact item(s) added, updated, marked bought, archived, or matched, including DKK estimate totals when listing multiple items.
- When helpful after mutations, surface a link to the user's Google Sheet.

## Apps Script Web App Updates
The mobile Web App is container-bound to the Google Sheet (**Extensions → Apps Script**), keeping `"executeAs": "USER_DEPLOYING"` and `"access": "MYSELF"` in `appsscript.json` with `doGet()` only. After edits, push via `clasp push` + `clasp deploy --deploymentId <EXISTING_DEPLOYMENT_ID>` (or edit in the Apps Script UI and choose **Deploy → Manage deployments → Edit → New version**) so the bookmarked `/exec` URL never changes.
