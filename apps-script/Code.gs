/**
 * Shopping Atlas — Private Google Apps Script backend.
 * Access: MYSELF (configured in appsscript.json).
 * Security: Intentionally NO doPost endpoint.
 */

var SHEET_NAME = 'Items';
var TIME_ZONE = 'Europe/Copenhagen';
var HEADERS = [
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
var CATEGORIES = ['Tech', 'Games', 'Books', 'Home', 'Clothing', 'Other'];
var PRIORITIES = ['High', 'Medium', 'Low'];
var STATUSES = [
  'Want',
  'Ordered',
  'Shipped',
  'Ready for Pickup',
  'Delivered',
  'Bought',
  'Archived',
];
var LOCK_TIMEOUT_MS = 15000;

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Shopping Atlas')
    .addMetaTag(
      'viewport',
      'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover'
    )
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

function isClosedStatus_(status) {
  return status === 'Bought' || status === 'Archived';
}

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
    return sheet;
  }
  // Automatically append missing trailing headers (e.g. migrating 11-, 13-, or 14-column sheets to A:O).
  var existingHeader = sheet.getRange(1, 1, 1, HEADERS.length).getValues()[0];
  var needsUpdate = false;
  for (var i = 11; i < HEADERS.length; i++) {
    if (String(existingHeader[i] === undefined || existingHeader[i] === null ? '' : existingHeader[i]).trim() === '') {
      existingHeader[i] = HEADERS[i];
      needsUpdate = true;
    }
  }
  if (needsUpdate) {
    sheet.getRange(1, 12, 1, HEADERS.length - 11).setValues([existingHeader.slice(11)]);
  }
  return sheet;
}

function todayCopenhagen_(date) {
  return Utilities.formatDate(date || new Date(), TIME_ZONE, 'yyyy-MM-dd');
}

function normalizeEnum_(value, allowed, fieldName) {
  var str = String(value === undefined || value === null ? '' : value).trim();
  for (var i = 0; i < allowed.length; i++) {
    if (allowed[i].toLowerCase() === str.toLowerCase()) {
      return allowed[i];
    }
  }
  throw new Error(
    'Invalid ' + fieldName + ' "' + str + '". Allowed: ' + allowed.join(', ') + '.'
  );
}

function parseTrustpilotScore_(value) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return null;
  }
  var num = Number(String(value).trim().replace(',', '.'));
  if (!isFinite(num) || isNaN(num) || num < 1 || num > 5) {
    throw new Error('TrustpilotScore must be between 1.0 and 5.0 (or empty).');
  }
  return Math.round(num * 10) / 10;
}

function parsePrice_(value) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return 0;
  }
  var num = Number(String(value).trim());
  if (!isFinite(num) || isNaN(num) || num < 0) {
    throw new Error('Price must be a non-negative number (DKK).');
  }
  return num;
}

function validateUrl_(value) {
  if (value === undefined || value === null) return '';
  var str = String(value).trim();
  if (str === '') return '';
  if (!/^https?:\/\/\S+$/i.test(str)) {
    throw new Error('URL must start with http:// or https://.');
  }
  return str;
}

function validateDate_(value, fieldName) {
  if (value === undefined || value === null) return '';
  if (value instanceof Date) {
    return todayCopenhagen_(value);
  }
  var str = String(value).trim();
  if (str === '') return '';
  var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (!match) {
    throw new Error(fieldName + ' must use YYYY-MM-DD format.');
  }
  var year = Number(match[1]);
  var month = Number(match[2]);
  var day = Number(match[3]);
  var check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error('Invalid calendar date for ' + fieldName + ': "' + str + '".');
  }
  return str;
}

function formatCellString_(val) {
  if (val === undefined || val === null) return '';
  if (val instanceof Date) {
    return todayCopenhagen_(val);
  }
  return String(val).trim();
}

function rowToItem_(row) {
  var rawPrice = row[5];
  var numPrice =
    rawPrice === undefined || rawPrice === null || String(rawPrice).trim() === ''
      ? 0
      : Number(rawPrice);

  return {
    id: formatCellString_(row[0]),
    item: formatCellString_(row[1]),
    for: formatCellString_(row[2]),
    occasion: formatCellString_(row[3]),
    category: formatCellString_(row[4]),
    price: isFinite(numPrice) && !isNaN(numPrice) ? numPrice : 0,
    priority: formatCellString_(row[6]),
    status: formatCellString_(row[7]),
    url: formatCellString_(row[8]),
    notes: formatCellString_(row[9]),
    addedDate: formatCellString_(row[10]),
    shop: formatCellString_(row[11]),
    boughtDate: formatCellString_(row[12]),
    closedDate: formatCellString_(row[13]),
    trustpilotScore: (function (raw) {
      if (raw === undefined || raw === null || String(raw).trim() === '') {
        return null;
      }
      var num = Number(String(raw).trim().replace(',', '.'));
      return isFinite(num) && !isNaN(num) ? Math.round(num * 10) / 10 : null;
    })(row[14]),
  };
}

function itemToRow_(item) {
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
    item.trustpilotScore === null || item.trustpilotScore === undefined || item.trustpilotScore === ''
      ? ''
      : item.trustpilotScore,
  ];
}

function applySafeRowFormats_(sheet, rowNum) {
  // Force text format '@' on string columns (A:E and G:N) to prevent formula evaluation and date reformatting.
  sheet.getRange(rowNum, 1, 1, 5).setNumberFormat('@');
  sheet.getRange(rowNum, 6, 1, 1).setNumberFormat('0.##');
  sheet.getRange(rowNum, 7, 1, 8).setNumberFormat('@');
  sheet.getRange(rowNum, 15, 1, 1).setNumberFormat('0.0');
}

function generateUniqueId_(existingIds, baseDate) {
  var ts = (baseDate || new Date()).getTime();
  for (var i = 0; i < 86400; i++) {
    var id = 'ITM-' + Utilities.formatDate(new Date(ts), TIME_ZONE, 'yyyyMMdd-HHmmss');
    if (!existingIds[id]) {
      return id;
    }
    ts += 1000;
  }
  throw new Error('Could not generate a unique ID.');
}

function isBlankRow_(row) {
  for (var i = 0; i < row.length; i++) {
    if (String(row[i] === undefined || row[i] === null ? '' : row[i]).trim() !== '') {
      return false;
    }
  }
  return true;
}

function getItems() {
  var sheet = getSheet_();
  var values = sheet.getDataRange().getValues();
  var items = [];
  for (var i = 1; i < values.length; i++) {
    if (isBlankRow_(values[i])) continue;
    items.push(rowToItem_(values[i]));
  }
  return items;
}

function addItem(input) {
  if (!input || typeof input !== 'object') {
    throw new Error('Invalid item payload.');
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(LOCK_TIMEOUT_MS);
  try {
    var itemName = String(input.item === undefined || input.item === null ? '' : input.item).trim();
    if (!itemName) {
      throw new Error('Item name is required.');
    }

    var forVal = input.for !== undefined && String(input.for).trim() !== ''
      ? String(input.for).trim()
      : 'Me';
    var occasionVal = input.occasion !== undefined && String(input.occasion).trim() !== ''
      ? String(input.occasion).trim()
      : 'Everyday';
    var categoryVal = input.category !== undefined && String(input.category).trim() !== ''
      ? normalizeEnum_(input.category, CATEGORIES, 'category')
      : 'Other';
    var priceVal = parsePrice_(input.price);
    var priorityVal = input.priority !== undefined && String(input.priority).trim() !== ''
      ? normalizeEnum_(input.priority, PRIORITIES, 'priority')
      : 'Medium';
    var statusVal = input.status !== undefined && String(input.status).trim() !== ''
      ? normalizeEnum_(input.status, STATUSES, 'status')
      : 'Want';
    var urlVal = validateUrl_(input.url);
    var notesVal = input.notes !== undefined && input.notes !== null
      ? String(input.notes).trim()
      : '';
    var shopVal = input.shop !== undefined && input.shop !== null
      ? String(input.shop).trim()
      : '';
    var boughtDateVal = validateDate_(input.boughtDate, 'BoughtDate');
    var closedDateVal = validateDate_(input.closedDate, 'ClosedDate');
    var trustpilotScoreVal = parseTrustpilotScore_(input.trustpilotScore);

    var sheet = getSheet_();
    var values = sheet.getDataRange().getValues();
    var existingIds = {};
    for (var i = 1; i < values.length; i++) {
      var existingId = formatCellString_(values[i][0]);
      if (existingId) existingIds[existingId] = true;
    }

    var now = new Date();
    var today = todayCopenhagen_(now);
    if (statusVal === 'Bought' && boughtDateVal === '') {
      boughtDateVal = today;
    }
    if (isClosedStatus_(statusVal) && closedDateVal === '') {
      closedDateVal = today;
    }

    var newItem = {
      id: generateUniqueId_(existingIds, now),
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

    var nextRow = sheet.getLastRow() + 1;
    applySafeRowFormats_(sheet, nextRow);
    sheet.getRange(nextRow, 1, 1, HEADERS.length).setValues([itemToRow_(newItem)]);
    SpreadsheetApp.flush();
    return newItem;
  } finally {
    lock.releaseLock();
  }
}

function updateItem(id, patch) {
  var targetId = String(id === undefined || id === null ? '' : id).trim();
  if (!targetId) {
    throw new Error('Item ID is required.');
  }
  if (!patch || typeof patch !== 'object') {
    throw new Error('Invalid update payload.');
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(LOCK_TIMEOUT_MS);
  try {
    var sheet = getSheet_();
    var values = sheet.getDataRange().getValues();
    var rowIndex = -1;
    for (var i = 1; i < values.length; i++) {
      if (formatCellString_(values[i][0]) === targetId) {
        rowIndex = i;
        break;
      }
    }
    if (rowIndex === -1) {
      throw new Error('Item "' + targetId + '" not found.');
    }

    var updated = rowToItem_(values[rowIndex]);
    var hasStatus = Object.prototype.hasOwnProperty.call(patch, 'status');
    var hasBoughtDate = Object.prototype.hasOwnProperty.call(patch, 'boughtDate');
    var hasClosedDate = Object.prototype.hasOwnProperty.call(patch, 'closedDate');

    if (Object.prototype.hasOwnProperty.call(patch, 'item')) {
      var itemName = String(patch.item === undefined || patch.item === null ? '' : patch.item).trim();
      if (!itemName) throw new Error('Item name cannot be empty.');
      updated.item = itemName;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'for')) {
      var forVal = String(patch.for === undefined || patch.for === null ? '' : patch.for).trim();
      if (!forVal) throw new Error('"For" cannot be empty.');
      updated.for = forVal;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'occasion')) {
      var occasionVal = String(patch.occasion === undefined || patch.occasion === null ? '' : patch.occasion).trim();
      if (!occasionVal) throw new Error('Occasion cannot be empty.');
      updated.occasion = occasionVal;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'category')) {
      updated.category = normalizeEnum_(patch.category, CATEGORIES, 'category');
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'price')) {
      updated.price = parsePrice_(patch.price);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'priority')) {
      updated.priority = normalizeEnum_(patch.priority, PRIORITIES, 'priority');
    }
    if (hasStatus) {
      updated.status = normalizeEnum_(patch.status, STATUSES, 'status');
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'url')) {
      updated.url = validateUrl_(patch.url);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'notes')) {
      updated.notes = String(patch.notes === undefined || patch.notes === null ? '' : patch.notes).trim();
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'shop')) {
      updated.shop = String(patch.shop === undefined || patch.shop === null ? '' : patch.shop).trim();
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'trustpilotScore')) {
      updated.trustpilotScore = parseTrustpilotScore_(patch.trustpilotScore);
    }

    var today = todayCopenhagen_(new Date());

    if (hasBoughtDate) {
      updated.boughtDate = validateDate_(patch.boughtDate, 'BoughtDate');
    } else if (hasStatus) {
      if (updated.status === 'Bought' && !updated.boughtDate) {
        updated.boughtDate = today;
      } else if (!isClosedStatus_(updated.status)) {
        updated.boughtDate = '';
      }
      // If status === 'Archived', preserve any existing boughtDate.
    }

    if (hasClosedDate) {
      updated.closedDate = validateDate_(patch.closedDate, 'ClosedDate');
    } else if (hasStatus) {
      if (isClosedStatus_(updated.status) && !updated.closedDate) {
        updated.closedDate = today;
      } else if (!isClosedStatus_(updated.status)) {
        updated.closedDate = '';
      }
    }

    var rowNum = rowIndex + 1;
    applySafeRowFormats_(sheet, rowNum);
    sheet.getRange(rowNum, 1, 1, HEADERS.length).setValues([itemToRow_(updated)]);
    SpreadsheetApp.flush();
    return updated;
  } finally {
    lock.releaseLock();
  }
}

function updateItemStatus(id, newStatus) {
  var canonical = normalizeEnum_(newStatus, STATUSES, 'status');
  return updateItem(id, { status: canonical });
}
