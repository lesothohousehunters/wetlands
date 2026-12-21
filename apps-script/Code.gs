/**
 * Wetlands Monitoring, Evaluation and Learning backend (free, Google Apps Script + Google Sheets).
 * Plant One Tree (POT): youth-led wetlands restoration, Berea, Leribe, Mokhotlong, Thaba-Tseka.
 *
 * - Login: the same username and password as yoma.plantonetree.eco (only a SHA-256 fingerprint is stored).
 * - Data: every record is a row in a Google Sheet, one tab per record type.
 * - The page at wetlands.plantonetree.eco talks to this script through doPost.
 * - KoboToolbox can push submissions here too (REST Service, see koboHook_ below).
 */

const CONFIG = {
  // 1) The Google Sheet that holds the data. Leave empty to use the sheet this script is attached to
  //    (Extensions > Apps Script from inside the sheet). Or paste a sheet link here.
  SHEET_URL: '',
  // 2) Login: identical to the YOMA dashboard.
  LOGIN_USER: 'yoma@plantonetree.eco',
  PASSWORD_SHA256: '88949db1057176466d9f01f0b9ef3a2d9ef38bae02400af62657b7932bb4d45b',
  SESSION_HOURS: 336, // 14 days, so field phones stay signed in offline
  // 3) Secret word for the KoboToolbox REST Service link (?kobo=...). Change it before using Kobo.
  KOBO_KEY: 'change-me',
  // 4) The YOMA Wetlands PPE registration Google Form (raincoat and gumboot sizes).
  PPE_FORM_ID: '1XSyYGlUj8n0zuwEXj2W_NMkJwP_YvxyUsxArOpyq65c',
  CACHE_SECONDS: 15
};

/* Tabs and their columns. id, created and source are added automatically. */
const TABLES = {
  Sites:       ['name', 'district', 'village', 'lat', 'lon', 'notes'],
  Clarity:     ['date', 'site_id', 'visit', 'reader1', 'reading1_cm', 'reader2', 'reading2_cm', 'weather', 'notes'],
  Flow:        ['date', 'site_id', 'visit', 'depth_m', 'head_rise_cm', 'width_m', 'notes'],
  Condition:   ['date', 'site_id', 'visit', 'vegetation_pct', 'bare_pct', 'gullies', 'water', 'grazing', 'invasive', 'notes'],
  People:      ['name', 'role', 'district', 'phone', 'sex', 'age', 'oriented', 'trained', 'pre_test', 'post_test', 'shoe_size', 'coat_size', 'notes'],
  Enterprises: ['name', 'district', 'activity', 'members', 'mentor', 'growth_plan', 'registered', 'notes'],
  Mentoring:   ['date', 'enterprise_id', 'mentor', 'topic', 'next_step'],
  Activities:  ['date', 'type', 'district', 'participants', 'female', 'notes']
};
const META = ['id', 'created', 'source'];

/* ---------- web requests ---------- */

function doGet() {
  return ContentService.createTextOutput('Wetlands Monitoring, Evaluation and Learning backend is running.');
}

function doPost(e) {
  if (e && e.parameter && e.parameter.kobo) return koboHook_(e);
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const a = req.args || [];
    if (req.fn === 'login') out = { result: login(a[0], a[1]) };
    else if (req.fn === 'logout') out = { result: logout(a[0]) };
    else if (req.fn === 'getData') out = { result: getData(a[0]) };
    else if (req.fn === 'addRecord') out = { result: addRecord(a[0], a[1], a[2]) };
    else if (req.fn === 'deleteRecord') out = { result: deleteRecord(a[0], a[1], a[2]) };
    else out = { error: 'Unknown request' };
  } catch (err) {
    out = { error: String(err && err.message ? err.message : err) };
  }
  return json_(out);
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- login (same as YOMA) ---------- */

function sha256Hex_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

function login(user, pass) {
  const okUser = String(user || '').trim().toLowerCase() === CONFIG.LOGIN_USER.toLowerCase();
  const okPass = sha256Hex_(pass || '') === CONFIG.PASSWORD_SHA256;
  if (!okUser || !okPass) {
    Utilities.sleep(1200); // slows down guessing
    throw new Error('Wrong username or password');
  }
  const token = Utilities.getUuid();
  const props = PropertiesService.getScriptProperties(), now = Date.now();
  Object.keys(props.getProperties()).forEach(function (k) {
    if (k.indexOf('tok_') === 0 && Number(props.getProperty(k)) < now) props.deleteProperty(k);
  });
  props.setProperty('tok_' + token, String(now + CONFIG.SESSION_HOURS * 3600 * 1000));
  CacheService.getScriptCache().put('tok_' + token, '1', 21600);
  return token;
}

function logout(token) {
  if (token) {
    CacheService.getScriptCache().remove('tok_' + token);
    PropertiesService.getScriptProperties().deleteProperty('tok_' + token);
  }
  return true;
}

function checkToken_(token) {
  if (!token) throw new Error('SIGN_IN_NEEDED');
  const cache = CacheService.getScriptCache();
  if (cache.get('tok_' + token)) return;
  const until = Number(PropertiesService.getScriptProperties().getProperty('tok_' + token) || 0);
  if (until < Date.now()) throw new Error('SIGN_IN_NEEDED');
  cache.put('tok_' + token, '1', 21600);
}

/* ---------- data ---------- */

function book_() {
  return CONFIG.SHEET_URL ? SpreadsheetApp.openByUrl(CONFIG.SHEET_URL) : SpreadsheetApp.getActiveSpreadsheet();
}

function tab_(name) {
  if (!TABLES[name]) throw new Error('Unknown record type: ' + name);
  const ss = book_();
  let sh = ss.getSheetByName(name);
  const headers = META.concat(TABLES[name]);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  } else if (sh.getLastRow() <= 1) {
    const cur = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(String);
    if (cur.join('|') !== headers.join('|')) {
      sh.clear();
      sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  }
  return sh;
}

function readTab_(name) {
  const sh = tab_(name);
  const v = sh.getDataRange().getValues();
  if (v.length < 2) return [];
  const h = v[0].map(String);
  return v.slice(1).filter(function (r) { return r[0] !== ''; }).map(function (r) {
    const o = {};
    h.forEach(function (k, i) {
      let x = r[i];
      if (x instanceof Date) x = Utilities.formatDate(x, 'Africa/Maseru', k === 'created' ? "yyyy-MM-dd'T'HH:mm" : 'yyyy-MM-dd');
      o[k] = x;
    });
    return o;
  });
}

/** Everything the dashboard needs, after login. */
function getData(token) {
  checkToken_(token);
  const cache = CacheService.getScriptCache();
  const hit = cache.get('data');
  if (hit) return JSON.parse(hit);
  const out = { updated: new Date().toISOString() };
  Object.keys(TABLES).forEach(function (t) { out[t] = readTab_(t); });
  try { out.PPE = readPPE_(); } catch (err) { out.PPE = []; out.PPE_error = String(err.message || err); }
  try { cache.put('data', JSON.stringify(out), CONFIG.CACHE_SECONDS); } catch (err) { /* too big for cache */ }
  return out;
}

function clean_(v) {
  if (v === null || v === undefined) return '';
  const s = String(v).trim().slice(0, 500);
  return /^[=+\-@]/.test(s) && isNaN(Number(s)) ? "'" + s : s; // stop formulas being typed in
}

function append_(type, rec, source) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = tab_(type);
    const id = Utilities.getUuid().slice(0, 8);
    const row = [id, new Date(), source].concat(TABLES[type].map(function (k) { return clean_(rec[k]); }));
    sh.appendRow(row);
    CacheService.getScriptCache().remove('data');
    return id;
  } finally {
    lock.releaseLock();
  }
}

function addRecord(token, type, rec) {
  checkToken_(token);
  return append_(type, rec || {}, 'dashboard');
}

function deleteRecord(token, type, id) {
  checkToken_(token);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = tab_(type);
    const ids = sh.getRange(1, 1, sh.getLastRow(), 1).getValues();
    for (let i = ids.length - 1; i >= 1; i--) {
      if (String(ids[i][0]) === String(id)) { sh.deleteRow(i + 1); break; }
    }
    CacheService.getScriptCache().remove('data');
    return true;
  } finally {
    lock.releaseLock();
  }
}

/* ---------- PPE registration form ---------- */
/** Answers from the PPE Google Form, matched by question title. */
function readPPE_() {
  if (!CONFIG.PPE_FORM_ID) return [];
  const pick = function (title) {
    const t = title.toLowerCase();
    if (/name/.test(t)) return 'name';
    if (/district/.test(t)) return 'district';
    if (/rain|coat/.test(t)) return 'coat_size';
    if (/gum|boot|shoe/.test(t)) return 'boot_size';
    if (/phone|contact|cell/.test(t)) return 'phone';
    return '';
  };
  return FormApp.openById(CONFIG.PPE_FORM_ID).getResponses().map(function (r) {
    const o = { submitted: Utilities.formatDate(r.getTimestamp(), 'Africa/Maseru', "yyyy-MM-dd'T'HH:mm") };
    r.getItemResponses().forEach(function (ir) {
      const k = pick(ir.getItem().getTitle());
      if (k) o[k] = String(ir.getResponse()).trim();
    });
    return o;
  });
}

/* ---------- KoboToolbox ---------- */
/**
 * In Kobo: Project > Settings > REST Services > Register a new service.
 * Endpoint URL: <this web app link>?kobo=<KOBO_KEY>   Type: JSON.
 * Name the Kobo questions like the columns above (site_id, reading1_cm, ...) and add a
 * hidden calculate question called record_type (for example Clarity). Every submission is
 * also kept whole in the Kobo tab.
 */
function koboHook_(e) {
  if (e.parameter.kobo !== CONFIG.KOBO_KEY || CONFIG.KOBO_KEY === 'change-me') return json_({ error: 'Bad key' });
  const body = JSON.parse((e.postData && e.postData.contents) || '{}');
  const flat = {};
  Object.keys(body).forEach(function (k) { flat[k.split('/').pop()] = body[k]; });
  const ss = book_();
  let raw = ss.getSheetByName('Kobo');
  if (!raw) { raw = ss.insertSheet('Kobo'); raw.appendRow(['uuid', 'received', 'record_type', 'json']); }
  const uuid = String(flat._uuid || '');
  if (uuid && raw.createTextFinder(uuid).matchEntireCell(true).findNext()) return json_({ result: 'duplicate' });
  raw.appendRow([uuid, new Date(), flat.record_type || '', JSON.stringify(body).slice(0, 49000)]);
  if (TABLES[flat.record_type]) {
    if (!flat.date) flat.date = String(flat.today || flat._submission_time || '').slice(0, 10);
    append_(flat.record_type, flat, 'kobo');
  }
  return json_({ result: 'ok' });
}

/* ---------- one-time set-up ---------- */

/** Run once from the editor: creates the tabs and asks for permission to use the sheet. */
function setup() {
  const ss = book_();
  ss.rename('Wetlands Monitoring, Evaluation and Learning data (POT)');
  Object.keys(TABLES).forEach(tab_);
  Logger.log('PPE form responses: ' + readPPE_().length);
  const first = ss.getSheetByName('Sheet1');
  if (first && first.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(first);
  Logger.log('Tabs ready: ' + Object.keys(TABLES).join(', '));
}

/**
 * To change the password: type it between the quotes, run makePasswordHash,
 * paste the result into PASSWORD_SHA256 above, then clear the quotes again.
 */
function makePasswordHash() {
  const NEW_PASSWORD = '';
  if (!NEW_PASSWORD) { Logger.log('Type the new password in NEW_PASSWORD first.'); return; }
  Logger.log(sha256Hex_(NEW_PASSWORD));
}
