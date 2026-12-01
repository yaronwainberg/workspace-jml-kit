/**
 * Shared helpers: sheet I/O, audit logging, role lookup, passwords.
 */

/** Reads a tab as an array of row objects keyed by header. */
function readRows_(sheetName) {
  const sheet = getSheet_(sheetName);
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return { sheet, headers: values[0] || [], rows: [] };
  const headers = values[0].map(String);
  const rows = values.slice(1).map((row, i) => {
    const obj = { _row: i + 2 };
    headers.forEach((h, c) => { obj[h] = row[c]; });
    return obj;
  });
  return { sheet, headers, rows };
}

/** Writes selected fields back to one row. */
function writeFields_(sheet, headers, rowNumber, fields) {
  Object.keys(fields).forEach((key) => {
    const col = headers.indexOf(key);
    if (col === -1) throw new Error(`Column "${key}" not found in ${sheet.getName()}`);
    sheet.getRange(rowNumber, col + 1).setValue(fields[key]);
  });
}

function getSheet_(name) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sheet) throw new Error(`Missing sheet tab "${name}". Run JML > Set up sheets.`);
  return sheet;
}

/** Rows that are ready to process: Status "Ready" and effective date today or earlier. */
function readyRows_(rows, dateField) {
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  return rows.filter((r) => {
    if (String(r['Status']).trim().toLowerCase() !== 'ready') return false;
    if (!dateField || !r[dateField]) return true;
    return new Date(r[dateField]) <= today;
  });
}

/* ---------------- Audit log ---------------- */

let RUN_ID_ = null;
let RUN_EVENTS_ = [];

function startRun_(flow) {
  RUN_ID_ = `${flow}-${Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss')}`;
  RUN_EVENTS_ = [];
  return RUN_ID_;
}

/**
 * Records one action. In dry-run mode the action function is never called.
 * @param {string} flow   Joiner | Mover | Leaver
 * @param {string} user   Primary email the action is about
 * @param {string} action Human-readable description
 * @param {Function=} fn  The change to make. Omit for log-only entries.
 */
function step_(flow, user, action, fn) {
  let result = 'OK';
  let details = '';
  try {
    if (fn && !CONFIG.DRY_RUN) {
      const out = fn();
      if (out !== undefined && out !== null) details = typeof out === 'string' ? out : JSON.stringify(out);
    } else if (fn) {
      result = 'SKIPPED (dry run)';
    }
  } catch (e) {
    result = 'ERROR';
    details = e && e.message ? e.message : String(e);
  }
  const event = [new Date(), RUN_ID_, flow, user, action, result, details, CONFIG.DRY_RUN];
  RUN_EVENTS_.push(event);
  getSheet_(CONFIG.SHEETS.AUDIT).appendRow(event);
  if (result === 'ERROR') throw new Error(`${action} failed for ${user}: ${details}`);
  return details;
}

/** Logs a row-level failure (validation errors etc.) without throwing. */
function logFailure_(flow, user, message) {
  // Step errors are already logged by step_(); avoid a duplicate entry.
  if (/ failed for /.test(message)) return;
  const event = [new Date(), RUN_ID_, flow, user, 'Row rejected', 'ERROR', message, CONFIG.DRY_RUN];
  RUN_EVENTS_.push(event);
  getSheet_(CONFIG.SHEETS.AUDIT).appendRow(event);
}

/** Emails IT a summary of everything that happened in this run. */
function sendRunSummary_(flow, extraLines) {
  if (!RUN_EVENTS_.length) return;
  const errors = RUN_EVENTS_.filter((e) => e[5] === 'ERROR').length;
  const lines = RUN_EVENTS_.map((e) => `${e[5].padEnd(18)} ${e[3]} — ${e[4]}${e[6] ? ` (${e[6]})` : ''}`);
  const body = [
    `Run ${RUN_ID_}${CONFIG.DRY_RUN ? ' [DRY RUN — nothing was changed]' : ''}`,
    `${RUN_EVENTS_.length} actions, ${errors} errors.`,
    '',
    ...lines,
    ...(extraLines && extraLines.length ? ['', ...extraLines] : []),
  ].join('\n');
  MailApp.sendEmail({
    to: CONFIG.IT_NOTIFY_EMAIL,
    subject: `[JML] ${flow} run ${errors ? 'finished with errors' : 'completed'}${CONFIG.DRY_RUN ? ' (dry run)' : ''}`,
    body,
  });
}

/* ---------------- Roles ---------------- */

/** Looks up OU, groups and title for a role from the Roles tab. */
function getRole_(roleName) {
  const { rows } = readRows_(CONFIG.SHEETS.ROLES);
  const match = rows.find((r) => String(r['Role']).trim().toLowerCase() === String(roleName).trim().toLowerCase());
  if (!match) throw new Error(`Role "${roleName}" is not defined in the Roles tab`);
  return {
    ou: String(match['OU Path'] || '/').trim(),
    groups: String(match['Groups'] || '').split(/[,;\n]/).map((g) => g.trim()).filter(Boolean),
    title: String(match['Job Title'] || roleName).trim(),
    department: String(match['Department'] || '').trim(),
  };
}

/* ---------------- Identity helpers ---------------- */

/** Builds firstname.lastname@domain, adding a number if the address is taken. */
function buildPrimaryEmail_(first, last) {
  const clean = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]/g, '');
  const base = `${clean(first)}.${clean(last)}`;
  if (base === '.') throw new Error('First and last name must contain Latin letters or digits');
  for (let n = 0; n < 50; n++) {
    const candidate = `${base}${n ? n + 1 : ''}@${CONFIG.DOMAIN}`;
    if (!userExists_(candidate)) return candidate;
  }
  throw new Error(`Could not find a free address for ${base}`);
}

function userExists_(email) {
  try {
    AdminDirectory.Users.get(email, { fields: 'primaryEmail' });
    return true;
  } catch (e) {
    if (String(e.message).match(/Resource Not Found|notFound|404/i)) return false;
    throw e;
  }
}

/** 16-character temporary password with mixed character classes. */
function generateTempPassword_() {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '!@#$%*?-'];
  const all = sets.join('');
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    Utilities.getUuid() + Utilities.getUuid() + Date.now());
  const pick = (set, b) => set[(b + 256) % set.length];
  const chars = sets.map((s, i) => pick(s, bytes[i]));
  for (let i = sets.length; i < 16; i++) chars.push(pick(all, bytes[i]));
  // Shuffle so the guaranteed characters are not always first.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = (bytes[16 + (i % 16)] + 256) % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/** Adds a user to a group, treating "already a member" as success. */
function addToGroup_(groupEmail, userEmail) {
  try {
    AdminDirectory.Members.insert({ email: userEmail, role: 'MEMBER' }, groupEmail);
    return 'added';
  } catch (e) {
    if (String(e.message).match(/Member already exists|duplicate/i)) return 'already a member';
    throw e;
  }
}

/** Removes a user from a group, treating "not a member" as success. */
function removeFromGroup_(groupEmail, userEmail) {
  try {
    AdminDirectory.Members.remove(groupEmail, userEmail);
    return 'removed';
  } catch (e) {
    if (String(e.message).match(/Resource Not Found|notFound|404/i)) return 'was not a member';
    throw e;
  }
}

/** All groups a user directly belongs to. */
function listUserGroups_(userEmail) {
  const groups = [];
  let pageToken;
  do {
    const res = AdminDirectory.Groups.list({ userKey: userEmail, maxResults: 200, pageToken });
    (res.groups || []).forEach((g) => groups.push(g.email));
    pageToken = res.nextPageToken;
  } while (pageToken);
  return groups;
}

function nowStamp_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
}
