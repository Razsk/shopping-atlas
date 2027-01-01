#!/usr/bin/env node
/**
 * Zero-dependency Shopping Atlas helper wrapping the authenticated `gsheets` CLI.
 * Enforces the 15-column A:O schema, enum/price/URL/date/Trustpilot validation,
 * Europe/Copenhagen IDs/dates, auto-BoughtDate/ClosedDate lifecycle, full sort/filter,
 * and RAW batch writes (no service-account key or npm dependencies needed).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_SPREADSHEET_ID = '';
export const DEFAULT_SHEET_NAME = 'Items';
export const TIME_ZONE = 'Europe/Copenhagen';

export const HEADERS = [
  'ID',
  'Item',
  'For',
  'Occasion',
  'Category',
  'Price',
  'Priority',
  'Status',
  'URL',
  'Notes',
  'AddedDate',
  'Shop',
  'BoughtDate',
  'ClosedDate',
  'TrustpilotScore',
];

export const CATEGORIES = ['Tech', 'Games', 'Books', 'Home', 'Clothing', 'Other'];
export const PRIORITIES = ['High', 'Medium', 'Low'];
export const ACTIVE_STATUSES = ['Want', 'Ordered', 'Shipped', 'Ready for Pickup', 'Delivered'];
export const STATUSES = [...ACTIVE_STATUSES, 'Bought', 'Archived'];
export const SORT_FIELDS = ['priority', 'shop', 'category', 'price', 'added', 'bought', 'closed', 'trustpilot'];
const SORT_DEFAULT_ORDER = {
  priority: 'asc',
  shop: 'asc',
  category: 'asc',
  price: 'asc',
  added: 'desc',
  bought: 'desc',
  closed: 'desc',
  trustpilot: 'desc',
};
const PRIORITY_RANK = { High: 0, Medium: 1, Low: 2 };
const STATUS_RANK = {
  Want: 0,
  Ordered: 1,
  Shipped: 2,
  'Ready for Pickup': 3,
  Delivered: 4,
  Bought: 5,
  Archived: 6,
};

const BOOLEAN_FLAGS = new Set(['hard', 'json', 'table', 'help']);
const VALUE_FLAGS = new Set([
  'sheet-id',
  'sheet-name',
  'id',
  'item',
  'for',
  'occasion',
  'category',
  'price',
  'priority',
  'status',
  'url',
  'notes',
  'shop',
  'bought-date',
  'closed-date',
  'trustpilot',
  'search',
  'min-price',
  'max-price',
  'added-from',
  'added-to',
  'bought-from',
  'bought-to',
  'closed-from',
  'closed-to',
  'min-trustpilot',
  'sort',
  'order',
]);
const UPDATE_FIELDS = [
  'item',
  'for',
  'occasion',
  'category',
  'price',
  'priority',
  'status',
  'url',
  'notes',
  'shop',
  'bought-date',
  'closed-date',
  'trustpilot',
];

class CliError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CliError';
  }
}

function isClosedStatus(status) {
  return status === 'Bought' || status === 'Archived';
}

export function normalizeEnum(value, allowed, fieldName) {
  const str = String(value ?? '').trim();
  const match = allowed.find((opt) => opt.toLowerCase() === str.toLowerCase());
  if (!match) {
    throw new CliError(
      `Invalid ${fieldName} "${str}". Allowed values: ${allowed.join(', ')}.`
    );
  }
  return match;
}

export function parseTrustpilotScore(value, fieldName = 'trustpilot') {
  if (value === undefined || value === null || String(value).trim() === '') {
    return null;
  }
  const str = String(value).trim();
  const num = Number(str.replace(',', '.'));
  if (!Number.isFinite(num) || num < 1 || num > 5) {
    throw new CliError(
      `Invalid ${fieldName} "${str}". Must be between 1.0 and 5.0 (or empty).`
    );
  }
  return Math.round(num * 10) / 10;
}

export function parsePrice(value, fieldName = 'price') {
  if (value === undefined || value === null || String(value).trim() === '') {
    return 0;
  }
  const str = String(value).trim();
  const num = Number(str);
  if (!Number.isFinite(num) || num < 0) {
    throw new CliError(
      `Invalid ${fieldName} "${str}". Must be a non-negative finite number (DKK).`
    );
  }
  return num;
}

export function validateUrl(value) {
  if (value === undefined || value === null) return '';
  const str = String(value).trim();
  if (str === '') return '';
  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    throw new CliError(`Invalid URL "${str}". Must be a valid http:// or https:// URL.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new CliError(
      `Invalid URL protocol "${parsed.protocol}". Only http:// and https:// URLs are allowed.`
    );
  }
  return str;
}

export function validateDate(value, fieldName = 'date') {
  if (value === undefined || value === null) return '';
  const str = String(value).trim();
  if (str === '') return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (!match) {
    throw new CliError(`Invalid ${fieldName} "${str}". Use YYYY-MM-DD format.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new CliError(`Invalid calendar date for ${fieldName}: "${str}".`);
  }
  return str;
}

function getDatePartsCopenhagen(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const map = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  return map;
}

export function formatDateCopenhagen(date = new Date()) {
  const p = getDatePartsCopenhagen(date);
  return `${p.year}-${p.month}-${p.day}`;
}

export function generateUniqueId(existingIds = new Set(), now = new Date()) {
  const idSet = existingIds instanceof Set ? existingIds : new Set(existingIds);
  let candidateTime = now instanceof Date ? now.getTime() : new Date(now).getTime();
  for (let i = 0; i < 86400; i++) {
    const p = getDatePartsCopenhagen(new Date(candidateTime));
    const id = `ITM-${p.year}${p.month}${p.day}-${p.hour}${p.minute}${p.second}`;
    if (!idSet.has(id)) return id;
    candidateTime += 1000;
  }
  throw new CliError('Unable to generate a unique ID.');
}

function sheetRange(sheetName, a1) {
  const safeName = /^[A-Za-z0-9_]+$/.test(sheetName)
    ? sheetName
    : `'${sheetName.replace(/'/g, "''")}'`;
  return `${safeName}!${a1}`;
}

function isRowEmpty(row) {
  return !row || row.every((cell) => String(cell ?? '').trim() === '');
}

function assertHeadersMatch(headerRow) {
  const actual = HEADERS.map((_, i) => String(headerRow[i] ?? '').trim());
  const extra = headerRow
    .slice(HEADERS.length)
    .some((cell) => String(cell ?? '').trim() !== '');
  if (extra || actual.some((val, i) => val !== HEADERS[i])) {
    throw new CliError(
      `Header mismatch in Row 1.\nExpected: ${HEADERS.join(' | ')}\nActual:   ${headerRow.map((c) => String(c ?? '')).join(' | ')}`
    );
  }
}

export function rowToItem(row = []) {
  const rawPrice = row[5];
  const parsedPrice =
    rawPrice === undefined || rawPrice === null || String(rawPrice).trim() === ''
      ? 0
      : Number(rawPrice);

  return {
    id: String(row[0] ?? '').trim(),
    item: String(row[1] ?? '').trim(),
    for: String(row[2] ?? '').trim(),
    occasion: String(row[3] ?? '').trim(),
    category: String(row[4] ?? '').trim(),
    price: Number.isFinite(parsedPrice) ? parsedPrice : 0,
    priority: String(row[6] ?? '').trim(),
    status: String(row[7] ?? '').trim(),
    url: String(row[8] ?? '').trim(),
    notes: String(row[9] ?? '').trim(),
    addedDate: String(row[10] ?? '').trim(),
    shop: String(row[11] ?? '').trim(),
    boughtDate: String(row[12] ?? '').trim(),
    closedDate: String(row[13] ?? '').trim(),
    trustpilotScore: (() => {
      const raw = row[14];
      if (raw === undefined || raw === null || String(raw).trim() === '') return null;
      const num = Number(String(raw).trim().replace(',', '.'));
      return Number.isFinite(num) ? Math.round(num * 10) / 10 : null;
    })(),
  };
}

export function itemToRow(item) {
  return [
    item.id,
    item.item,
    item.for,
    item.occasion,
    item.category,
    item.price,
    item.priority,
    item.status,
    item.url,
    item.notes,
    item.addedDate,
    item.shop || '',
    item.boughtDate || '',
    item.closedDate || '',
    item.trustpilotScore === null || item.trustpilotScore === undefined ? '' : item.trustpilotScore,
  ];
}

function runGsheets(args) {
  try {
    return execFileSync('gsheets', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    const stderr = err.stderr ? String(err.stderr).trim() : '';
    const stdout = err.stdout ? String(err.stdout).trim() : '';
    throw new CliError(`gsheets command failed: ${stderr || stdout || err.message}`);
  }
}

function readRows(spreadsheetId, sheetName) {
  const raw = runGsheets([
    'readonly',
    'read',
    spreadsheetId,
    sheetRange(sheetName, 'A1:O'),
    '--value-render-option',
    'UNFORMATTED_VALUE',
    '--json',
  ]);
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'null') return [];
  const parsed = JSON.parse(trimmed);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.values)) return parsed.values;
  throw new CliError(`Unexpected JSON shape from gsheets readonly read: ${trimmed.slice(0, 200)}`);
}

function runBatchRaw(spreadsheetId, ops) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'buylist-'));
  const opsFile = path.join(tmpDir, 'ops.json');
  try {
    fs.writeFileSync(opsFile, JSON.stringify(ops, null, 2), 'utf8');
    runGsheets(['mutate', 'batch', spreadsheetId, '-f', opsFile, '--value-input', 'RAW']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function parseCliArgs(argv) {
  const args = Array.from(argv);
  let command = '';
  const options = {};

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === '-h') {
      options.help = true;
      continue;
    }
    if (token.startsWith('--')) {
      const rawFlag = token.slice(2);
      const eqIdx = rawFlag.indexOf('=');
      let key;
      let val;
      let hasInlineValue = false;

      if (eqIdx !== -1) {
        key = rawFlag.slice(0, eqIdx);
        val = rawFlag.slice(eqIdx + 1);
        hasInlineValue = true;
      } else {
        key = rawFlag;
      }

      if (BOOLEAN_FLAGS.has(key)) {
        if (hasInlineValue) {
          const lower = val.toLowerCase();
          if (lower === 'true' || lower === '1') options[key] = true;
          else if (lower === 'false' || lower === '0') options[key] = false;
          else throw new CliError(`Invalid boolean value for --${key}: "${val}".`);
        } else {
          options[key] = true;
        }
        continue;
      }

      if (!VALUE_FLAGS.has(key)) {
        throw new CliError(`Unknown flag "--${key}". Run with --help for usage.`);
      }

      if (hasInlineValue) {
        options[key] = val;
      } else {
        if (i + 1 >= args.length) {
          throw new CliError(`Missing value for flag --${key}.`);
        }
        const next = args[i + 1];
        const isNegativeNumber = /^-\d+(\.\d+)?$/.test(next);
        if (next.startsWith('--') || (next.startsWith('-') && !isNegativeNumber)) {
          throw new CliError(`Missing value for flag --${key}.`);
        }
        options[key] = next;
        i++;
      }
      continue;
    }

    if (!command) {
      command = token;
    } else {
      throw new CliError(`Unexpected positional argument "${token}".`);
    }
  }

  return { command, options };
}

function compareNullableStrings(a, b, dir) {
  const sA = String(a ?? '').trim();
  const sB = String(b ?? '').trim();
  if (!sA && !sB) return 0;
  if (!sA) return 1;
  if (!sB) return -1;
  return sA.localeCompare(sB) * dir;
}

function cmdList(spreadsheetId, sheetName, opts) {
  const rows = readRows(spreadsheetId, sheetName);
  if (rows.length === 0) return [];
  if (!isRowEmpty(rows[0])) {
    assertHeadersMatch(rows[0]);
  }

  let items = rows
    .slice(1)
    .filter((row) => !isRowEmpty(row))
    .map(rowToItem);

  if (opts.for !== undefined) {
    const target = String(opts.for).trim().toLowerCase();
    items = items.filter((it) => it.for.toLowerCase() === target);
  }
  if (opts.shop !== undefined) {
    const rawShop = String(opts.shop).trim();
    if (rawShop === '__none__' || rawShop === '') {
      items = items.filter((it) => it.shop === '');
    } else {
      const target = rawShop.toLowerCase();
      items = items.filter((it) => it.shop.toLowerCase() === target);
    }
  }
  if (opts.status !== undefined) {
    const rawStatus = String(opts.status).trim().toLowerCase();
    if (rawStatus === 'active') {
      items = items.filter((it) => ACTIVE_STATUSES.includes(it.status));
    } else if (rawStatus !== 'all') {
      const canonical = normalizeEnum(rawStatus, STATUSES, 'status');
      items = items.filter((it) => it.status === canonical);
    }
  }
  if (opts.category !== undefined) {
    const canonical = normalizeEnum(opts.category, CATEGORIES, 'category');
    items = items.filter((it) => it.category === canonical);
  }
  if (opts.priority !== undefined) {
    const canonical = normalizeEnum(opts.priority, PRIORITIES, 'priority');
    items = items.filter((it) => it.priority === canonical);
  }
  if (opts.occasion !== undefined) {
    const target = String(opts.occasion).trim().toLowerCase();
    items = items.filter((it) => it.occasion.toLowerCase() === target);
  }
  if (opts['min-price'] !== undefined) {
    const minPrice = parsePrice(opts['min-price'], 'min-price');
    items = items.filter((it) => it.price >= minPrice);
  }
  if (opts['max-price'] !== undefined) {
    const maxPrice = parsePrice(opts['max-price'], 'max-price');
    items = items.filter((it) => it.price <= maxPrice);
  }
  if (opts['added-from'] !== undefined) {
    const from = validateDate(opts['added-from'], 'added-from');
    if (from) items = items.filter((it) => it.addedDate && it.addedDate >= from);
  }
  if (opts['added-to'] !== undefined) {
    const to = validateDate(opts['added-to'], 'added-to');
    if (to) items = items.filter((it) => it.addedDate && it.addedDate <= to);
  }
  if (opts['bought-from'] !== undefined) {
    const from = validateDate(opts['bought-from'], 'bought-from');
    if (from) items = items.filter((it) => it.boughtDate && it.boughtDate >= from);
  }
  if (opts['bought-to'] !== undefined) {
    const to = validateDate(opts['bought-to'], 'bought-to');
    if (to) items = items.filter((it) => it.boughtDate && it.boughtDate <= to);
  }
  if (opts['closed-from'] !== undefined) {
    const from = validateDate(opts['closed-from'], 'closed-from');
    if (from) items = items.filter((it) => it.closedDate && it.closedDate >= from);
  }
  if (opts['closed-to'] !== undefined) {
    const to = validateDate(opts['closed-to'], 'closed-to');
    if (to) items = items.filter((it) => it.closedDate && it.closedDate <= to);
  }
  if (opts['min-trustpilot'] !== undefined) {
    const minTp = parseTrustpilotScore(opts['min-trustpilot'], 'min-trustpilot');
    if (minTp !== null) {
      items = items.filter((it) => it.trustpilotScore !== null && it.trustpilotScore >= minTp);
    }
  }
  if (opts.search !== undefined && String(opts.search).trim() !== '') {
    const needle = String(opts.search).trim().toLowerCase();
    items = items.filter((it) =>
      [
        it.id,
        it.item,
        it.shop,
        it.for,
        it.occasion,
        it.category,
        it.priority,
        it.status,
        it.url,
        it.notes,
        it.addedDate,
        it.boughtDate,
        it.closedDate,
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    );
  }

  const sortField = opts.sort !== undefined
    ? normalizeEnum(opts.sort, SORT_FIELDS, 'sort')
    : 'priority';
  const order = opts.order !== undefined
    ? normalizeEnum(opts.order, ['asc', 'desc'], 'order')
    : SORT_DEFAULT_ORDER[sortField];
  const dir = order === 'desc' ? -1 : 1;

  items.sort((a, b) => {
    let cmp = 0;
    if (sortField === 'shop') {
      cmp = compareNullableStrings(a.shop, b.shop, dir);
    } else if (sortField === 'category') {
      cmp = compareNullableStrings(a.category, b.category, dir);
    } else if (sortField === 'price') {
      cmp = (a.price - b.price) * dir;
    } else if (sortField === 'added') {
      cmp = compareNullableStrings(a.addedDate, b.addedDate, dir);
    } else if (sortField === 'bought') {
      cmp = compareNullableStrings(a.boughtDate, b.boughtDate, dir);
    } else if (sortField === 'closed') {
      cmp = compareNullableStrings(a.closedDate, b.closedDate, dir);
    } else if (sortField === 'trustpilot') {
      const hasA = a.trustpilotScore !== null && a.trustpilotScore !== undefined;
      const hasB = b.trustpilotScore !== null && b.trustpilotScore !== undefined;
      if (!hasA && !hasB) cmp = 0;
      else if (!hasA) cmp = 1;
      else if (!hasB) cmp = -1;
      else cmp = (a.trustpilotScore - b.trustpilotScore) * dir;
    } else {
      const pA = PRIORITY_RANK[a.priority] ?? 9;
      const pB = PRIORITY_RANK[b.priority] ?? 9;
      cmp = (pA - pB) * dir;
    }
    if (cmp !== 0) return cmp;
    const sA = STATUS_RANK[a.status] ?? 9;
    const sB = STATUS_RANK[b.status] ?? 9;
    if (sA !== sB) return sA - sB;
    if (a.addedDate !== b.addedDate) return b.addedDate.localeCompare(a.addedDate);
    return b.id.localeCompare(a.id);
  });

  return items;
}

function cmdAdd(spreadsheetId, sheetName, opts, now = new Date()) {
  const itemName = String(opts.item ?? '').trim();
  if (!itemName) throw new CliError('Missing required flag --item "<name>".');

  const forVal = opts.for !== undefined ? String(opts.for).trim() : 'Me';
  if (!forVal) throw new CliError('--for cannot be empty.');

  const occasionVal = opts.occasion !== undefined ? String(opts.occasion).trim() : 'Everyday';
  if (!occasionVal) throw new CliError('--occasion cannot be empty.');

  const categoryVal =
    opts.category !== undefined
      ? normalizeEnum(opts.category, CATEGORIES, 'category')
      : 'Other';
  const priceVal = parsePrice(opts.price);
  const priorityVal =
    opts.priority !== undefined
      ? normalizeEnum(opts.priority, PRIORITIES, 'priority')
      : 'Medium';
  const statusVal =
    opts.status !== undefined
      ? normalizeEnum(opts.status, STATUSES, 'status')
      : 'Want';
  const urlVal = validateUrl(opts.url);
  const notesVal = opts.notes !== undefined ? String(opts.notes).trim() : '';
  const shopVal = opts.shop !== undefined ? String(opts.shop).trim() : '';
  let boughtDateVal = validateDate(opts['bought-date'], 'bought-date');
  let closedDateVal = validateDate(opts['closed-date'], 'closed-date');
  const trustpilotScoreVal = parseTrustpilotScore(opts.trustpilot, 'trustpilot');

  const rows = readRows(spreadsheetId, sheetName);
  if (rows.length > 0 && !isRowEmpty(rows[0])) {
    assertHeadersMatch(rows[0]);
  }
  const existingIds = new Set(
    rows
      .slice(1)
      .map((r) => String(r[0] ?? '').trim())
      .filter(Boolean)
  );

  const today = formatDateCopenhagen(now);
  if (statusVal === 'Bought' && !boughtDateVal) {
    boughtDateVal = today;
  }
  if (isClosedStatus(statusVal) && !closedDateVal) {
    closedDateVal = today;
  }

  const newItem = {
    id: generateUniqueId(existingIds, now),
    item: itemName,
    for: forVal,
    occasion: occasionVal,
    category: categoryVal,
    price: priceVal,
    priority: priorityVal,
    status: statusVal,
    url: urlVal,
    notes: notesVal,
    addedDate: today,
    shop: shopVal,
    boughtDate: boughtDateVal,
    closedDate: closedDateVal,
    trustpilotScore: trustpilotScoreVal,
  };

  runBatchRaw(spreadsheetId, [
    {
      op: 'append',
      range: sheetRange(sheetName, 'A:O'),
      value_input: 'RAW',
      data: [itemToRow(newItem)],
    },
  ]);

  return newItem;
}

function cmdUpdate(spreadsheetId, sheetName, opts, now = new Date()) {
  const targetId = String(opts.id ?? '').trim();
  if (!targetId) throw new CliError('Missing required flag --id "<ID>".');

  const hasUpdate = UPDATE_FIELDS.some((field) =>
    Object.prototype.hasOwnProperty.call(opts, field)
  );
  if (!hasUpdate) {
    throw new CliError(
      `No update fields provided. Specify at least one of: ${UPDATE_FIELDS.map((f) => `--${f}`).join(', ')}.`
    );
  }

  const rows = readRows(spreadsheetId, sheetName);
  if (rows.length <= 1) throw new CliError(`Item "${targetId}" not found.`);
  assertHeadersMatch(rows[0]);

  const rowIndex = rows.findIndex(
    (row, idx) => idx > 0 && String(row[0] ?? '').trim() === targetId
  );
  if (rowIndex === -1) throw new CliError(`Item "${targetId}" not found.`);

  const updated = { ...rowToItem(rows[rowIndex]) };
  const hasStatus = Object.prototype.hasOwnProperty.call(opts, 'status');
  const hasBoughtDate = Object.prototype.hasOwnProperty.call(opts, 'bought-date');
  const hasClosedDate = Object.prototype.hasOwnProperty.call(opts, 'closed-date');

  if (Object.prototype.hasOwnProperty.call(opts, 'item')) {
    const val = String(opts.item ?? '').trim();
    if (!val) throw new CliError('--item cannot be empty.');
    updated.item = val;
  }
  if (Object.prototype.hasOwnProperty.call(opts, 'for')) {
    const val = String(opts.for ?? '').trim();
    if (!val) throw new CliError('--for cannot be empty.');
    updated.for = val;
  }
  if (Object.prototype.hasOwnProperty.call(opts, 'occasion')) {
    const val = String(opts.occasion ?? '').trim();
    if (!val) throw new CliError('--occasion cannot be empty.');
    updated.occasion = val;
  }
  if (Object.prototype.hasOwnProperty.call(opts, 'category')) {
    updated.category = normalizeEnum(opts.category, CATEGORIES, 'category');
  }
  if (Object.prototype.hasOwnProperty.call(opts, 'price')) {
    updated.price = parsePrice(opts.price);
  }
  if (Object.prototype.hasOwnProperty.call(opts, 'priority')) {
    updated.priority = normalizeEnum(opts.priority, PRIORITIES, 'priority');
  }
  if (hasStatus) {
    updated.status = normalizeEnum(opts.status, STATUSES, 'status');
  }
  if (Object.prototype.hasOwnProperty.call(opts, 'url')) {
    updated.url = validateUrl(opts.url);
  }
  if (Object.prototype.hasOwnProperty.call(opts, 'notes')) {
    updated.notes = String(opts.notes ?? '').trim();
  }
  if (Object.prototype.hasOwnProperty.call(opts, 'shop')) {
    updated.shop = String(opts.shop ?? '').trim();
  }
  if (Object.prototype.hasOwnProperty.call(opts, 'trustpilot')) {
    updated.trustpilotScore = parseTrustpilotScore(opts.trustpilot, 'trustpilot');
  }

  const today = formatDateCopenhagen(now);

  if (hasBoughtDate) {
    updated.boughtDate = validateDate(opts['bought-date'], 'bought-date');
  } else if (hasStatus) {
    if (updated.status === 'Bought' && !updated.boughtDate) {
      updated.boughtDate = today;
    } else if (!isClosedStatus(updated.status)) {
      updated.boughtDate = '';
    }
    // If status === 'Archived', preserve existing boughtDate.
  }

  if (hasClosedDate) {
    updated.closedDate = validateDate(opts['closed-date'], 'closed-date');
  } else if (hasStatus) {
    if (isClosedStatus(updated.status) && !updated.closedDate) {
      updated.closedDate = today;
    } else if (!isClosedStatus(updated.status)) {
      updated.closedDate = '';
    }
  }

  const rowNum = rowIndex + 1;
  runBatchRaw(spreadsheetId, [
    {
      op: 'write',
      range: sheetRange(sheetName, `A${rowNum}:O${rowNum}`),
      value_input: 'RAW',
      data: [itemToRow(updated)],
    },
  ]);

  return updated;
}

function cmdDelete(spreadsheetId, sheetName, opts, now = new Date()) {
  const targetId = String(opts.id ?? '').trim();
  if (!targetId) throw new CliError('Missing required flag --id "<ID>".');

  const rows = readRows(spreadsheetId, sheetName);
  if (rows.length <= 1) throw new CliError(`Item "${targetId}" not found.`);
  assertHeadersMatch(rows[0]);

  const rowIndex = rows.findIndex(
    (row, idx) => idx > 0 && String(row[0] ?? '').trim() === targetId
  );
  if (rowIndex === -1) throw new CliError(`Item "${targetId}" not found.`);

  const rowNum = rowIndex + 1;
  if (!opts.hard) {
    const existing = rowToItem(rows[rowIndex]);
    const closedDate = existing.closedDate || formatDateCopenhagen(now);
    const ops = [
      {
        op: 'write',
        range: sheetRange(sheetName, `H${rowNum}`),
        value_input: 'RAW',
        data: [['Archived']],
      },
    ];
    if (!existing.closedDate) {
      ops.push({
        op: 'write',
        range: sheetRange(sheetName, `N${rowNum}`),
        value_input: 'RAW',
        data: [[closedDate]],
      });
    }
    runBatchRaw(spreadsheetId, ops);
    return { ...existing, status: 'Archived', closedDate };
  }

  runGsheets([
    'mutate',
    'delete-rows',
    spreadsheetId,
    '--range',
    sheetRange(sheetName, `${rowNum}:${rowNum}`),
  ]);
  return { deleted: true, hard: true, id: targetId };
}

function truncate(str, max) {
  const s = String(str ?? '');
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

export function formatTable(items) {
  if (!items || items.length === 0) return 'No matching items.';
  const cols = [
    { key: 'id', label: 'ID', max: 19 },
    { key: 'item', label: 'Item', max: 26 },
    { key: 'for', label: 'For', max: 10 },
    { key: 'shop', label: 'Shop', max: 12 },
    { key: 'trustpilotScore', label: 'TP', max: 4, format: (v) => (v === null || v === undefined ? '' : Number(v).toFixed(1)) },
    { key: 'category', label: 'Category', max: 9 },
    {
      key: 'price',
      label: 'Price',
      max: 11,
      format: (v) => `${Number(v || 0).toLocaleString('da-DK')} kr.`,
    },
    { key: 'priority', label: 'Priority', max: 8 },
    { key: 'status', label: 'Status', max: 16 },
    { key: 'addedDate', label: 'Added', max: 10 },
    { key: 'boughtDate', label: 'Bought', max: 10 },
    { key: 'closedDate', label: 'Closed', max: 10 },
  ];
  const rows = items.map((it) =>
    cols.map((c) => truncate(c.format ? c.format(it[c.key]) : it[c.key], c.max))
  );
  const widths = cols.map((c, idx) =>
    Math.max(c.label.length, ...rows.map((r) => r[idx].length))
  );
  const line = (cells) => cells.map((cell, i) => cell.padEnd(widths[i])).join('  ');
  const sep = widths.map((w) => '-'.repeat(w)).join('  ');
  return [line(cols.map((c) => c.label)), sep, ...rows.map(line)].join('\n');
}

function printUsage() {
  console.log(`Usage: node buylist.mjs <command> [options]

Commands:
  list [--for <name>] [--shop <shop|__none__>] [--status <status>] [--category <cat>]
       [--priority <prio>] [--occasion <occ>] [--min-price <n>] [--max-price <n>]
       [--added-from <YYYY-MM-DD>] [--added-to <YYYY-MM-DD>]
       [--bought-from <YYYY-MM-DD>] [--bought-to <YYYY-MM-DD>]
       [--closed-from <YYYY-MM-DD>] [--closed-to <YYYY-MM-DD>]
       [--min-trustpilot <1.0-5.0>]
       [--search <text>] [--sort <${SORT_FIELDS.join('|')}>] [--order <asc|desc>]
       [--json | --table]

  add --item "<name>" [--for "Me"] [--shop ""] [--occasion "Everyday"] [--category "Other"]
      [--price 0] [--priority "Medium"] [--status "Want"]
      [--bought-date <YYYY-MM-DD>] [--closed-date <YYYY-MM-DD>]
      [--trustpilot <1.0-5.0>] [--url ""] [--notes ""]

  update --id "<ID>" [--item ...] [--for ...] [--shop ...] [--occasion ...] [--category ...]
         [--price ...] [--priority ...] [--status ...]
         [--bought-date <YYYY-MM-DD>] [--closed-date <YYYY-MM-DD>]
         [--trustpilot <1.0-5.0>] [--url ...] [--notes ...]

  delete --id "<ID>" [--hard]
      Archive (Status=Archived, stamps ClosedDate if blank, preserves BoughtDate).
      Pass --hard to remove the row.

Statuses: ${STATUSES.join(', ')} (or Active / All in list)

Global options:
  --sheet-id <id>     Override spreadsheet ID (default: ${DEFAULT_SPREADSHEET_ID})
  --sheet-name <name> Override tab name (default: ${DEFAULT_SHEET_NAME})`);
}

function main() {
  const { command, options } = parseCliArgs(process.argv.slice(2));
  if (options.help || !command || command === 'help') {
    printUsage();
    return;
  }

  const spreadsheetId = String(
    options['sheet-id'] ?? process.env.BUYLIST_SPREADSHEET_ID ?? DEFAULT_SPREADSHEET_ID
  ).trim();
  if (!spreadsheetId) {
    throw new CliError(
      'Missing Spreadsheet ID. Pass --sheet-id <ID> or set BUYLIST_SPREADSHEET_ID.'
    );
  }
  const sheetName = String(options['sheet-name'] ?? DEFAULT_SHEET_NAME).trim() || DEFAULT_SHEET_NAME;

  if (command === 'list') {
    const items = cmdList(spreadsheetId, sheetName, options);
    console.log(options.json ? JSON.stringify(items) : formatTable(items));
  } else if (command === 'add') {
    console.log(JSON.stringify(cmdAdd(spreadsheetId, sheetName, options)));
  } else if (command === 'update') {
    console.log(JSON.stringify(cmdUpdate(spreadsheetId, sheetName, options)));
  } else if (command === 'delete') {
    console.log(JSON.stringify(cmdDelete(spreadsheetId, sheetName, options)));
  } else {
    throw new CliError(`Unknown command "${command}". Run with --help for usage.`);
  }
}

const __filename = fileURLToPath(import.meta.url);
const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule) {
  try {
    main();
  } catch (err) {
    console.error(`Error: ${err?.message || String(err)}`);
    process.exit(1);
  }
}
