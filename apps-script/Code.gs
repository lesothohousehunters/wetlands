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
  Clarity:     ['date', 'site_id', 'visit', 'collector', 'reader1', 'reading1_cm', 'reader2', 'reading2_cm', 'weather', 'notes'],
  Flow:        ['date', 'site_id', 'visit', 'collector', 'depth_m', 'head_rise_cm', 'width_m', 'notes'],
  Condition:   ['date', 'site_id', 'visit', 'collector', 'vegetation_pct', 'bare_pct', 'gullies', 'water', 'grazing', 'invasive', 'notes'],
  People:      ['name', 'role', 'district', 'phone', 'sex', 'age', 'oriented', 'trained', 'pre_test', 'post_test', 'shoe_size', 'coat_size', 'notes'],
  Enterprises: ['name', 'district', 'activity', 'members', 'mentor', 'growth_plan', 'registered', 'notes'],
  Mentoring:   ['date', 'enterprise_id', 'mentor', 'topic', 'next_step'],
  Activities:  ['date', 'type', 'district', 'participants', 'female', 'notes'],
  Media:       ['date', 'site_id', 'district', 'pilot', 'kind', 'title', 'file_id', 'mime', 'size_mb', 'notes'],
  // The Wetlands Monitoring Form (F5), in the same order as the printed form.
  Monitoring:  ['district', 'site_id', 'classification', 'system_type', 'elevation_m', 'lat', 'date', 'collector', 'catchment', 'slope_aspect', 'area_ha', 'lon', 'visit', 'weather', 'water_appearance', 'temp_1', 'temp_2', 'temp_3', 'ph_1', 'ph_2', 'ph_3', 'cond_1', 'cond_2', 'cond_3', 'tds_1', 'tds_2', 'tds_3', 'do_1', 'do_2', 'do_3', 'sal_1', 'sal_2', 'sal_3', 'clarity_1', 'clarity_2', 'clarity_3', 'velocity_1', 'velocity_2', 'velocity_3', 'buffer_veg', 'buffer_bank', 'impacts', 'impacts_other', 'veg_cover_pct', 'dominant_species', 'other_species', 'status', 'health_signs', 'mitigation', 'animals_present', 'animals_other', 'obs_cattle', 'n_cattle', 'obs_horse', 'n_horse', 'obs_donkey', 'n_donkey', 'obs_sheep', 'n_sheep', 'obs_goat', 'n_goat', 'obs_icerat', 'n_icerat', 'obs_birds', 'n_birds', 'obs_other', 'n_other', 'soil_colour_1', 'soil_colour_2', 'soil_colour_3', 'soil_wetness_1', 'soil_wetness_2', 'soil_wetness_3', 'soil_texture_1', 'soil_texture_2', 'soil_texture_3', 'soil_structure_1', 'soil_structure_2', 'soil_structure_3', 'soil_layers', 'soil_organisms', 'soil_mottling', 'water_source', 'water_source_other', 'depth_1', 'depth_2', 'depth_3', 'hole_1', 'hole_2', 'hole_3', 'movement_1', 'movement_2', 'movement_3', 'indicators_1', 'indicators_2', 'indicators_3', 'comments'],
  // PPE answers that belong to the same person but share no phone number (phone -> same_as phone).
  PPEClean:    ['phone', 'same_as', 'name', 'notes'],
  // Sizes corrected by phone after the PPE form (the form answers stay as they were).
  PPEFix:      ['key', 'name', 'boot_size', 'coat_size', 'notes']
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
    else if (req.fn === 'startUpload') out = { result: startUpload(a[0], a[1]) };
    else if (req.fn === 'finishUpload') out = { result: finishUpload(a[0], a[1], a[2]) };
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
  } else if (sh.getLastRow() > 1) {
    const cur = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    const missing = headers.filter(function (h) { return cur.indexOf(h) < 0; });
    if (missing.length) sh.getRange(1, cur.length + 1, 1, missing.length).setValues([missing]).setFontWeight('bold');
  } else {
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
  try { out.FORMS = JSON.parse(PropertiesService.getScriptProperties().getProperty('FORMS') || '[]'); } catch (err) { out.FORMS = []; }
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
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    const meta = { id: id, created: new Date(), source: source };
    sh.appendRow(head.map(function (k) { return k in meta ? meta[k] : clean_(rec[k]); }));
    CacheService.getScriptCache().remove('data');
    if (type === 'Sites' || type === 'People') { try { refreshFormLists(); } catch (err) { /* forms not made yet */ } }
    return id;
  } finally {
    lock.releaseLock();
  }
}

function addRecord(token, type, rec) {
  checkToken_(token);
  rec = rec || {};
  // pages opened before 29 Dec evening still send the old name of Water Velocity
  if (type === 'Monitoring') [1, 2, 3].forEach(function (n) { if (rec['density_' + n] && !rec['velocity_' + n]) rec['velocity_' + n] = rec['density_' + n]; });
  return append_(type, rec, 'dashboard');
}

function deleteRecord(token, type, id) {
  checkToken_(token);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = tab_(type);
    const ids = sh.getRange(1, 1, sh.getLastRow(), 1).getValues();
    for (let i = ids.length - 1; i >= 1; i--) {
      if (String(ids[i][0]) === String(id)) {
        if (type === 'Media') {
          const col = META.concat(TABLES.Media).indexOf('file_id') + 1;
          try { DriveApp.getFileById(String(sh.getRange(i + 1, col).getValue())).setTrashed(true); } catch (err) { /* already gone */ }
        }
        sh.deleteRow(i + 1); break;
      }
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
  const raw = FormApp.openById(CONFIG.PPE_FORM_ID).getResponses().map(function (r) {
    const o = { submitted: Utilities.formatDate(r.getTimestamp(), 'Africa/Maseru', "yyyy-MM-dd'T'HH:mm") };
    r.getItemResponses().forEach(function (ir) {
      const k = pick(ir.getItem().getTitle());
      if (k) o[k] = String(ir.getResponse()).trim();
    });
    return o;
  });
  return cleanPPE_(raw);
}

/** "MphoMafitoe" -> "Mpho Mafitoe", "NTHABELENG MOSESE" -> "Nthabeleng Mosese", extra spaces removed. */
function titleName_(s) {
  s = String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim().toLowerCase();
  return s.replace(/(^|[\s-])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); });
}
/** All phone numbers written in one answer, as 8 digits where possible. */
function phones_(s) {
  return (String(s || '').replace(/\s+/g, '').match(/\d{7,}/g) || []).map(function (d) {
    return d.length === 11 && d.indexOf('266') === 0 ? d.slice(3) : d;
  }).filter(function (d) { return !/^0+$/.test(d); });
}

/**
 * One person can submit the PPE form several times, with the name joined or split and
 * sometimes another phone number. This groups the answers by person (shared phone numbers,
 * plus the matches listed in the PPEClean tab), gives every answer of a person the same
 * name and main phone, and drops test answers. The form answers themselves are not changed.
 */
function cleanPPE_(raw) {
  const rows = raw.filter(function (r) { return !/^test\b/i.test(String(r.name || '').trim()) && !/^0*$/.test(String(r.phone || '').replace(/\D/g, '') || 'x'); });
  let alias = [];
  try { alias = readTab_('PPEClean'); } catch (err) { alias = []; }
  const ppl = readTab_('People').filter(function (p) { return p.role === 'Data collector'; });
  const listPhone = {};
  ppl.forEach(function (p) { phones_(p.phone).forEach(function (d) { listPhone[d] = p; }); });
  const parent = {};
  const find = function (x) { while (parent[x] && parent[x] !== x) x = parent[x]; return x; };
  const join = function (a, b) { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
  rows.forEach(function (r) {
    r._ph = phones_(r.phone);
    r._keys = r._ph.length ? r._ph : ['n:' + titleName_(r.name).toLowerCase()];
    r._keys.forEach(function (k) { if (!parent[k]) parent[k] = k; });
    for (let i = 1; i < r._keys.length; i++) join(r._keys[i], r._keys[0]);
  });
  const fixName = {};
  alias.forEach(function (a) {
    const p = String(a.phone || '').replace(/\D/g, ''), t = String(a.same_as || '').replace(/\D/g, '');
    if (p && !parent[p]) parent[p] = p;
    if (t && !parent[t]) parent[t] = t;
    if (p && t) join(p, t);
    if (a.name) fixName[p || t] = String(a.name).trim();
  });
  const groups = {};
  rows.sort(function (a, b) { return a.submitted < b.submitted ? -1 : 1; }).forEach(function (r) {
    const g = find(r._keys[0]);
    (groups[g] = groups[g] || []).push(r);
  });
  const out = [];
  Object.keys(groups).forEach(function (g) {
    const rs = groups[g], all = [];
    rs.forEach(function (r) { r._ph.forEach(function (d) { if (all.indexOf(d) < 0) all.push(d); }); });
    Object.keys(parent).forEach(function (k) { if (/^\d+$/.test(k) && find(k) === g && all.indexOf(k) < 0) all.push(k); });
    const onList = all.filter(function (d) { return listPhone[d]; })[0];
    const latestPh = rs[rs.length - 1]._ph[0];
    const main = onList || latestPh || all[0] || '';
    let best = '';
    rs.forEach(function (r) { const n = titleName_(r.name); if (n.split(' ').length >= best.split(' ').length) best = n; });
    let name = all.map(function (d) { return fixName[d]; }).filter(Boolean)[0];
    if (!name) name = best.split(' ').length >= 2 ? best : (onList ? titleName_(listPhone[onList].name) : best);
    rs.forEach(function (r) {
      out.push({ submitted: r.submitted, name: name, district: r.district, coat_size: r.coat_size, boot_size: r.boot_size,
        phone: main, phone2: all.filter(function (d) { return d !== main; }).join(' / '), raw_name: r.name, raw_phone: r.phone });
    });
  });
  return out;
}

/* ---------- drone photos and videos (Google Drive) ---------- */
/**
 * The page uploads each file straight to Google Drive in pieces (a "resumable upload"),
 * so large drone videos do not pass through this script. This script only opens the
 * upload, then records the finished file. Files go to the folder MEDIA_FOLDER and are
 * shared as "anyone with the link can view" so they can play inside the dashboard.
 */
const MEDIA_FOLDER = 'Wetlands drone photos and videos (POT)';
const SITE_ORIGIN = 'https://wetlands.plantonetree.eco';

function mediaFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('MEDIA_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (err) { /* deleted: make a new one */ } }
  const f = DriveApp.createFolder(MEDIA_FOLDER);
  props.setProperty('MEDIA_FOLDER_ID', f.getId());
  return f;
}

function startUpload(token, meta) {
  checkToken_(token);
  meta = meta || {};
  const mime = String(meta.mime || '');
  if (!/^(image|video)\//.test(mime)) throw new Error('Only photos and videos can be uploaded.');
  const size = Number(meta.size || 0);
  if (!size || size > 5 * 1024 * 1024 * 1024) throw new Error('Files must be smaller than 5 GB.');
  const res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size', {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
      'X-Upload-Content-Type': mime,
      'X-Upload-Content-Length': String(size),
      Origin: SITE_ORIGIN
    },
    payload: JSON.stringify({ name: String(meta.name || 'upload').slice(0, 200), parents: [mediaFolder_().getId()] }),
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error('Google Drive refused the upload: ' + res.getContentText().slice(0, 200));
  const h = res.getAllHeaders();
  return h.Location || h.location;
}

function finishUpload(token, fileId, meta) {
  checkToken_(token);
  const file = DriveApp.getFileById(String(fileId));
  const folderId = mediaFolder_().getId();
  let inFolder = false;
  const ps = file.getParents();
  while (ps.hasNext()) if (ps.next().getId() === folderId) inFolder = true;
  if (!inFolder) throw new Error('That file is not in the media folder.');
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  meta = meta || {};
  const mime = file.getMimeType();
  return append_('Media', {
    date: meta.date, site_id: meta.site_id, district: meta.district, pilot: meta.pilot,
    kind: /^video\//.test(mime) ? 'Video' : 'Photo', title: meta.title || file.getName(),
    file_id: file.getId(), mime: mime, size_mb: (file.getSize() / 1048576).toFixed(1), notes: meta.notes
  }, 'dashboard');
}

/* ---------- Google Forms for the 60 data collectors ---------- */
/**
 * createFieldForms() makes three Google Forms (clarity tube, velocity head rod, wetland
 * scorecard). Answers are written into the same tabs as the dashboard, the moment they
 * are submitted. The site and data collector lists in the forms update by themselves
 * when sites or people are added. Google Forms need internet when you press Submit.
 */
const VISITS = ['Baseline (December)', 'Monitoring (January)', 'Endline (February)'];
const DISTRICTS_ = ['Berea', 'Leribe', 'Mokhotlong', 'Thaba-Tseka'];
const NOT_LISTED = 'Not on the list (write it below)';

/** Google Forms refuse two identical choices, so people with the same name get (F)/(M) or a number. */
function unique_(labels, extra) {
  const count = {};
  labels.forEach(function (l) { count[l] = (count[l] || 0) + 1; });
  const seen = {};
  return labels.map(function (l, i) {
    let v = count[l] > 1 && extra[i] ? l + ' (' + extra[i] + ')' : l;
    while (seen[v]) v = v + ' ' + (seen[v] + 1);
    seen[v] = (seen[v] || 0) + 1;
    return v;
  });
}
function siteChoices_() {
  const rows = readTab_('Sites').sort(function (a, b) { return (a.name + a.district).localeCompare(b.name + b.district); });
  return unique_(rows.map(function (x) { return x.name + ' · ' + x.district; }), rows.map(function (x) { return x.village; })).concat([NOT_LISTED]);
}
function collectorChoices_() {
  const rows = readTab_('People').filter(function (x) { return x.role === 'Data collector'; })
    .sort(function (a, b) { return (a.district + a.name).localeCompare(b.district + b.name); });
  return unique_(rows.map(function (x) { return x.name + ' · ' + x.district; }), rows.map(function (x) { return x.sex ? String(x.sex).charAt(0) : ''; })).concat([NOT_LISTED]);
}

function addCommon_(form) {
  form.addListItem().setTitle('Your name').setHelpText('Choose your name. If it is missing, choose "Not on the list" and write it in the next question.').setChoiceValues(collectorChoices_()).setRequired(true);
  form.addTextItem().setTitle('Your name if not on the list');
  form.addListItem().setTitle('District').setChoiceValues(DISTRICTS_).setRequired(true);
  form.addListItem().setTitle('Site').setHelpText('The wetland, exactly as your coordinator named it.').setChoiceValues(siteChoices_()).setRequired(true);
  form.addTextItem().setTitle('Site name if not on the list');
  form.addDateItem().setTitle('Date of the reading').setRequired(true);
  form.addMultipleChoiceItem().setTitle('Visit').setChoiceValues(VISITS).setRequired(true);
}
function num_(lo, hi, msg) { return FormApp.createTextValidation().setHelpText(msg).requireNumberBetween(lo, hi).build(); }

function createFieldForms() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('FORMS')) { Logger.log('Forms already exist: ' + props.getProperty('FORMS')); return; }
  const made = [];
  const intro = 'Wetlands Monitoring, Evaluation and Learning · Plant One Tree (POT). Same questions as the paper form. You need internet only when you press Submit. If there is no signal, use the paper form or the Add data page on wetlands.plantonetree.eco, which works offline.';

  let f = FormApp.create('Wetlands · F2 Clarity tube reading');
  f.setDescription(intro + '\n\nFill the tube with wetland water (no bubbles). Reader 1 looks down the tube while a colleague slides the magnet until the black disc just disappears. Reader 2 repeats it. If the readings differ by more than 10 cm, measure both again.');
  addCommon_(f);
  f.addTextItem().setTitle('Reader 1 name').setRequired(true);
  f.addTextItem().setTitle('Reading 1 (cm)').setValidation(num_(0, 120, 'A number from 0 to 120')).setRequired(true);
  f.addTextItem().setTitle('Reader 2 name').setRequired(true);
  f.addTextItem().setTitle('Reading 2 (cm)').setValidation(num_(0, 120, 'A number from 0 to 120')).setRequired(true);
  f.addMultipleChoiceItem().setTitle('Weather').setChoiceValues(['Sunny', 'Cloudy', 'Rain in last 24 hours', 'Rain now']);
  f.addParagraphTextItem().setTitle('Notes');
  made.push({ type: 'Clarity', form: f });

  f = FormApp.create('Wetlands · F3 Velocity head rod (water flow)');
  f.setDescription(intro + '\n\nAt the left, middle and right of the channel: A = depth with the sharp edge facing upstream; B = level with the flat face to the flow. Write both in cm. The dashboard works out speed and flow.');
  addCommon_(f);
  f.addTextItem().setTitle('Channel width (m)').setValidation(num_(0, 100, 'A number in metres, e.g. 1.8')).setRequired(true);
  ['Left', 'Middle', 'Right'].forEach(function (p) {
    f.addTextItem().setTitle(p + ': A depth, sharp edge upstream (cm)').setValidation(num_(0, 300, 'A number in cm')).setRequired(true);
    f.addTextItem().setTitle(p + ': B level, flat face to the flow (cm)').setValidation(num_(0, 300, 'A number in cm')).setRequired(true);
  });
  f.addParagraphTextItem().setTitle('Notes');
  made.push({ type: 'Flow', form: f });

  f = FormApp.create('Wetlands · F4 Wetland condition scorecard');
  f.setDescription(intro + '\n\nWalk the whole wetland first. Estimate by eye.');
  addCommon_(f);
  f.addTextItem().setTitle('Vegetation cover (%)').setHelpText('% of the wetland covered by live plants').setValidation(num_(0, 100, 'A number from 0 to 100')).setRequired(true);
  f.addTextItem().setTitle('Bare ground (%)').setHelpText('% bare soil or rock').setValidation(num_(0, 100, 'A number from 0 to 100')).setRequired(true);
  f.addTextItem().setTitle('Active gullies (count)').setHelpText('Fresh erosion channels with raw sides').setValidation(num_(0, 200, 'A whole number')).setRequired(true);
  f.addMultipleChoiceItem().setTitle('Water presence').setChoiceValues(['Standing water', 'Saturated', 'Moist', 'Dry']).setRequired(true);
  f.addMultipleChoiceItem().setTitle('Grazing pressure').setChoiceValues(['Low', 'Medium', 'High']).setRequired(true);
  f.addMultipleChoiceItem().setTitle('Invasive plants seen').setChoiceValues(['No', 'Yes']).setRequired(true);
  f.addParagraphTextItem().setTitle('Notes');
  made.push({ type: 'Condition', form: f });

  const list = made.map(function (m) {
    m.form.setCollectEmail(false).setLimitOneResponsePerUser(false).setProgressBar(false).setConfirmationMessage('Thank you. Your reading is on the dashboard. Fill in another one for the next site.');
    ScriptApp.newTrigger('onFieldForm').forForm(m.form).onFormSubmit().create();
    return { type: m.type, id: m.form.getId(), title: m.form.getTitle(), url: m.form.getPublishedUrl(), short: m.form.shortenFormUrl(m.form.getPublishedUrl()), edit: m.form.getEditUrl() };
  });
  props.setProperty('FORMS', JSON.stringify(list));
  CacheService.getScriptCache().remove('data');
  list.forEach(function (x) { Logger.log(x.type + ': ' + x.short); });
}

/* ---------- F5 Wetlands Monitoring Form (Google Form) ---------- */
/* Questions, order and wording follow the printed "Wetlands Monitoring Form" exactly. */
const MON_PTS = ['Point 1', 'Point 2', 'Point 3 (Wetland Mouth)'];
const MON_STN = ['Station 1', 'Station 2', 'Station 3'];
const MON_WQ = [['temp', 'Temperature (°C)'], ['ph', 'pH'], ['cond', 'Conductivity (µS)'], ['tds', 'TDS (mg/L or ppm)'], ['do', 'Dissolved Oxygen'], ['sal', 'Salinity'], ['clarity', 'Water Clarity'], ['velocity', 'Water Velocity']];
const MON_ANIM = [['cattle', 'Cattle'], ['horse', 'Horse'], ['donkey', 'Donkey'], ['sheep', 'Sheep'], ['goat', 'Goat'], ['icerat', 'Ice rats'], ['birds', 'Birds'], ['other', 'Other-Specify']];
const MON_IMPACTS = ['Animal grazing', 'Quarrying', 'Clearing of Vegetation', 'Crop fields within the wetland', 'Dumping of Sand, dirt, gravel', 'Fire', 'Roads Construction/ Access road', 'Animal trailing/ trampling'];
const MON_OBS = ['Dung', 'Tracks', 'Burrows', 'Nests'];
const MON_IND = ['Water marks', 'Drift lines', 'Sediment deposit', 'Water-stained leaves', 'Drainage patterns'];
const MON_T = {
  district: 'District', wetland: 'Wetland Name', wetland2: 'Wetland Name (if not on the list)', classification: 'Wetland Classification',
  system: 'Type of System', elevation: 'Elevation (m)', lat: 'Coordinates: S', date: 'Date', observer: 'Observer', observer2: 'Observer (if not on the list)',
  catchment: 'Catchment', slope: 'Slope Aspect', area: 'Area (ha)', lon: 'E', weather: 'Weather Conditions', water: 'Surface Water Appearance',
  buffer: 'Wetland Buffer (Within 30m from Wetland)', impacts: 'Impacts to the Wetland', veg: '% Vegetation Cover', dom: 'Dominant Species', others: 'Others',
  status: 'Wetland Status', signs: 'Visual Signs for the decision made above (Health or degradation signs)',
  mitigation: 'Any mitigation measures required for the wetland, and how can they be successfully be implemented?',
  animals: 'Animals in Wetland', observed: 'How were they observed?', colour: 'Colour (from colour chart)', wetness: 'Degree of wetness (wet, damp, sticky)',
  texture: 'Texture (Clay, sandy, sticky)', structure: 'Structure (not defined, blocky, angular blocky, etc)',
  layers: 'Are there any defined layers to the wetland soil? If so, describe', organisms: 'What organisms are living in the soil',
  mottling: 'Is there mottling (Concentrated areas of red or yellow soil?', source: 'Visual Survey: Water source',
  depth: 'Depth of Surface water', hole: 'If no surface water, is there water filling the hole', movement: 'Surface water movement (slow, fast, none).',
  indicators: 'If no water, name hydrology indicators (water marks, drift lines, sediment deposit, water-stained leaves, drainage patterns)',
  comments: 'Further comments on the wetland'
};
const MON_SOIL = [['colour', null], ['wetness', ['Wet', 'Damp', 'Sticky']], ['texture', ['Clay', 'Sandy', 'Sticky']], ['structure', ['Not defined', 'Blocky', 'Angular blocky']]];
const visitOf_ = function (d) { return ({ '12': 'Baseline', '01': 'Monitoring', '02': 'Endline' })[String(d || '').slice(5, 7)] || ''; };

function buildMonitoringForm_(f) {
  const anyNum = FormApp.createTextValidation().setHelpText('A number').requireNumber().build();
  f.setTitle('Wetlands · F5 Wetlands Monitoring Form');
  f.setDescription('Wetlands Monitoring Form · Plant One Tree (POT). The same questions as the printed form. Fill what you measured and leave the rest empty. You need internet only when you press Submit; with no signal, use the printed form or Add data on wetlands.plantonetree.eco.');
  f.addListItem().setTitle(MON_T.district).setChoiceValues(DISTRICTS_).setRequired(true);
  f.addListItem().setTitle(MON_T.wetland).setChoiceValues(siteChoices_()).setRequired(true);
  f.addTextItem().setTitle(MON_T.wetland2);
  f.addTextItem().setTitle(MON_T.classification);
  f.addTextItem().setTitle(MON_T.system);
  f.addTextItem().setTitle(MON_T.elevation).setValidation(anyNum);
  f.addTextItem().setTitle(MON_T.lat).setHelpText('Decimal degrees with a minus sign, e.g. -29.15432').setValidation(num_(-31, -28, 'A latitude in Lesotho, e.g. -29.15432'));
  f.addDateItem().setTitle(MON_T.date).setRequired(true);
  f.addListItem().setTitle(MON_T.observer).setChoiceValues(collectorChoices_()).setRequired(true);
  f.addTextItem().setTitle(MON_T.observer2);
  f.addTextItem().setTitle(MON_T.catchment);
  f.addListItem().setTitle(MON_T.slope).setChoiceValues(['North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West', 'North-west', 'Flat']);
  f.addTextItem().setTitle(MON_T.area).setValidation(anyNum);
  f.addTextItem().setTitle(MON_T.lon).setHelpText('Decimal degrees, e.g. 28.95210').setValidation(num_(27, 30, 'A longitude in Lesotho, e.g. 28.95210'));

  f.addPageBreakItem().setTitle('Weather Conditions and Surface Water Appearance');
  f.addCheckboxItem().setTitle(MON_T.weather).setChoiceValues(['Clear', 'Cloudy', 'Rainy', 'Snow', 'Rain within 24 to 48 hours']);
  f.addCheckboxItem().setTitle(MON_T.water).setChoiceValues(['Clear', 'Muddy', 'Oily', 'Foamy', 'Scum', 'Milky/Grey', 'Green', 'Brown', 'Black']);

  f.addPageBreakItem().setTitle('In Situ Water Quality');
  MON_WQ.forEach(function (w) {
    f.addSectionHeaderItem().setTitle(w[1]);
    MON_PTS.forEach(function (pt) { f.addTextItem().setTitle(w[1] + ' · ' + pt).setValidation(w[0] === 'ph' ? num_(0, 14, 'pH is a number from 0 to 14') : anyNum); });
  });

  f.addPageBreakItem().setTitle('Wetland Buffer and Impacts to the Wetland');
  f.addGridItem().setTitle(MON_T.buffer).setRows(['Natural Vegetation cover', 'Bank stability-No erosion']).setColumns(['Excellent', 'Good', 'Fair']);
  f.addCheckboxItem().setTitle(MON_T.impacts).setHelpText('Tick every impact you see. Use "Other" for Other, Specify.').setChoiceValues(MON_IMPACTS).showOtherOption(true);

  f.addPageBreakItem().setTitle('Vegetation Survey and Wetland Health');
  f.addTextItem().setTitle(MON_T.veg).setValidation(num_(0, 100, 'A number from 0 to 100'));
  f.addTextItem().setTitle(MON_T.dom);
  f.addTextItem().setTitle(MON_T.others);
  f.addMultipleChoiceItem().setTitle(MON_T.status).setChoiceValues(['Healthy', 'Fair', 'Degraded']);
  f.addParagraphTextItem().setTitle(MON_T.signs);
  f.addParagraphTextItem().setTitle(MON_T.mitigation);

  f.addPageBreakItem().setTitle('Vertebrate Presence');
  f.addCheckboxItem().setTitle(MON_T.animals).setHelpText('Use "Other" for Other-Specify.').setChoiceValues(MON_ANIM.slice(0, 7).map(function (a) { return a[1]; })).showOtherOption(true);
  f.addCheckboxGridItem().setTitle(MON_T.observed).setHelpText('Tick the signs seen for each animal. Sightings (Estimate #) are the next questions.').setRows(MON_ANIM.map(function (a) { return a[1]; })).setColumns(MON_OBS);
  MON_ANIM.forEach(function (a) { f.addTextItem().setTitle('Sightings (Estimate #) · ' + a[1]).setValidation(num_(0, 100000, 'A whole number')); });

  f.addPageBreakItem().setTitle('Soil Survey').setHelpText('Soil Characteristics: the printed table has three columns (1, 2, 3), one per soil sample.');
  MON_SOIL.forEach(function (x) {
    f.addSectionHeaderItem().setTitle(MON_T[x[0]]);
    [1, 2, 3].forEach(function (i) {
      if (x[1]) f.addMultipleChoiceItem().setTitle(MON_T[x[0]] + ' · ' + i).setChoiceValues(x[1]).showOtherOption(true);
      else f.addTextItem().setTitle(MON_T[x[0]] + ' · ' + i);
    });
  });
  f.addSectionHeaderItem().setTitle('Observations of the Wetland Soil');
  f.addParagraphTextItem().setTitle(MON_T.layers);
  f.addTextItem().setTitle(MON_T.organisms);
  f.addParagraphTextItem().setTitle(MON_T.mottling);
  f.addCheckboxItem().setTitle(MON_T.source).setHelpText('Use "Other" for Others/ Specify.').setChoiceValues(['Precipitation', 'Groundwater', 'Stream/ River/ Lake']).showOtherOption(true);

  f.addPageBreakItem().setTitle('Hydrology Survey');
  MON_STN.forEach(function (st) { f.addTextItem().setTitle(MON_T.depth + ' · ' + st).setHelpText('cm').setValidation(anyNum); });
  f.addGridItem().setTitle(MON_T.hole).setRows(MON_STN).setColumns(['Yes', 'No']);
  f.addGridItem().setTitle(MON_T.movement).setRows(MON_STN).setColumns(['Slow', 'Fast', 'None']);
  f.addCheckboxGridItem().setTitle(MON_T.indicators).setRows(MON_STN).setColumns(MON_IND);
  f.addParagraphTextItem().setTitle(MON_T.comments);
  f.setCollectEmail(false).setLimitOneResponsePerUser(false).setProgressBar(true).setConfirmationMessage('Thank you. Your Wetlands Monitoring Form is on the dashboard.');
}

/** Makes F5, or rebuilds it in place (same link) if it exists. Run it from the editor. */
function createMonitoringForm() {
  const props = PropertiesService.getScriptProperties();
  const list = JSON.parse(props.getProperty('FORMS') || '[]');
  const have = list.filter(function (x) { return x.type === 'Monitoring'; })[0];
  let f;
  if (have) {
    f = FormApp.openById(have.id);
    f.getItems().forEach(function (it) { f.deleteItem(it); });
  } else {
    f = FormApp.create('Wetlands · F5 Wetlands Monitoring Form');
  }
  buildMonitoringForm_(f);
  if (!have) {
    ScriptApp.newTrigger('onFieldForm').forForm(f).onFormSubmit().create();
    list.push({ type: 'Monitoring', id: f.getId(), title: f.getTitle(), url: f.getPublishedUrl(), short: f.shortenFormUrl(f.getPublishedUrl()), edit: f.getEditUrl() });
    props.setProperty('FORMS', JSON.stringify(list));
  }
  CacheService.getScriptCache().remove('data');
  Logger.log('F5 ready: ' + (have ? have.short : list[list.length - 1].short) + ' · questions: ' + f.getItems().length);
}

/** Adds Water Clarity and Water Velocity to the live F5 form, after Salinity. Nothing else in the form is touched. */
function addWaterFields() {
  const list = JSON.parse(PropertiesService.getScriptProperties().getProperty('FORMS') || '[]');
  const me = list.filter(function (x) { return x.type === 'Monitoring'; })[0];
  const f = FormApp.openById(me.id), titles = function () { return f.getItems().map(function (it) { return it.getTitle(); }); };
  const before = titles().length;
  const anyNum = FormApp.createTextValidation().setHelpText('A number').requireNumber().build();
  let at = titles().indexOf('Salinity · ' + MON_PTS[2]);
  if (at < 0) throw new Error('Salinity question not found');
  ['Water Clarity', 'Water Velocity'].forEach(function (name) {
    if (titles().indexOf(name + ' · ' + MON_PTS[0]) >= 0) return;
    const h = f.addSectionHeaderItem().setTitle(name); f.moveItem(h.getIndex(), ++at);
    MON_PTS.forEach(function (pt) { const q = f.addTextItem().setTitle(name + ' · ' + pt).setValidation(anyNum); f.moveItem(q.getIndex(), ++at); });
  });
  tab_('Monitoring');
  CacheService.getScriptCache().remove('data');
  const t = titles(), i = t.indexOf('Salinity · ' + MON_PTS[2]);
  Logger.log('WATER: items ' + before + ' -> ' + t.length + ' | ' + t.slice(i, i + 10).join(' | ') + ' | saved forms: ' + readTab_('Monitoring').length + ' | responses: ' + f.getResponses().length);
}

/** Renames Water Density to Water Velocity in the live F5 form and the Sheet. Readings already captured are kept. */
function renameDensityToVelocity() {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const me = JSON.parse(PropertiesService.getScriptProperties().getProperty('FORMS') || '[]').filter(function (x) { return x.type === 'Monitoring'; })[0];
    const f = FormApp.openById(me.id); let titles = 0, moved = 0;
    f.getItems().forEach(function (it) { const t = it.getTitle(); if (t.indexOf('Water Density') === 0) { it.setTitle(t.replace('Water Density', 'Water Velocity')); titles++; } });
    const sh = tab_('Monitoring'), rows = sh.getLastRow() - 1;
    const head = function () { return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String); };
    [1, 2, 3].forEach(function (n) {
      const h = head(), d = h.indexOf('density_' + n) + 1, v = h.indexOf('velocity_' + n) + 1;
      if (!d) return;
      if (!v) { sh.getRange(1, d).setValue('velocity_' + n); return; }
      for (let r = 2; r <= rows + 1; r++) {
        const x = sh.getRange(r, d).getValue();
        if (x !== '' && sh.getRange(r, v).getValue() === '') { sh.getRange(r, v).setValue(x); moved++; }
      }
      sh.deleteColumn(d);
    });
    SpreadsheetApp.flush(); CacheService.getScriptCache().remove('data');
    const recs = readTab_('Monitoring');
    Logger.log('VELOCITY: titles ' + titles + ' | moved ' + moved + ' | saved forms ' + recs.length + ' | with velocity ' + recs.filter(function (r) { return r.velocity_1 !== '' || r.velocity_2 !== '' || r.velocity_3 !== ''; }).length + ' | columns ' + head().filter(function (x) { return /density|velocity/.test(x); }).join(',') + ' | form answers ' + f.getResponses().length);
  } finally { lock.releaseLock(); }
}

/** Turns an F5 answer set (title -> raw response) into a Monitoring record. */
function monFromForm_(a) {
  const s = function (k) { const v = a[k]; return v === undefined || v === null ? '' : String(v).trim(); };
  const arr = function (k) { const v = a[k]; return Array.isArray(v) ? v : (v ? [v] : []); };
  const split = function (k, known) { const v = arr(k); return [v.filter(function (x) { return known.indexOf(x) >= 0; }).join('; '), v.filter(function (x) { return x && known.indexOf(x) < 0; }).join('; ')]; };
  const rec = {}, notes = [];
  rec.district = s(MON_T.district);
  const site = s(MON_T.wetland);
  if (site === NOT_LISTED) notes.push('Wetland written in: ' + s(MON_T.wetland2));
  else if (site) {
    const nm = site.split(' · ')[0], dist = String(site.split(' · ')[1] || '').replace(/ \(.*$/, '');
    const hit = readTab_('Sites').filter(function (x) { return x.name === nm && (!dist || x.district === dist); })[0];
    if (hit) { rec.site_id = hit.id; if (!rec.district) rec.district = hit.district; } else notes.push('Wetland not found: ' + site);
  }
  let obs = s(MON_T.observer);
  if (obs === NOT_LISTED) obs = s(MON_T.observer2);
  rec.collector = obs.replace(/ · [^·]*$/, '').trim();
  rec.date = s(MON_T.date); rec.visit = visitOf_(rec.date);
  rec.classification = s(MON_T.classification); rec.system_type = s(MON_T.system); rec.elevation_m = s(MON_T.elevation);
  rec.lat = s(MON_T.lat); rec.lon = s(MON_T.lon); rec.catchment = s(MON_T.catchment); rec.slope_aspect = s(MON_T.slope); rec.area_ha = s(MON_T.area);
  rec.weather = arr(MON_T.weather).join('; '); rec.water_appearance = arr(MON_T.water).join('; ');
  MON_WQ.forEach(function (w) { MON_PTS.forEach(function (pt, i) { rec[w[0] + '_' + (i + 1)] = s(w[1] + ' · ' + pt); }); });
  const buf = arr(MON_T.buffer); rec.buffer_veg = buf[0] || ''; rec.buffer_bank = buf[1] || '';
  const im = split(MON_T.impacts, MON_IMPACTS); rec.impacts = im[0]; rec.impacts_other = im[1];
  rec.veg_cover_pct = s(MON_T.veg); rec.dominant_species = s(MON_T.dom); rec.other_species = s(MON_T.others);
  rec.status = s(MON_T.status); rec.health_signs = s(MON_T.signs); rec.mitigation = s(MON_T.mitigation);
  const an = split(MON_T.animals, MON_ANIM.map(function (x) { return x[1]; }));
  rec.animals_present = an[0] + (an[1] ? (an[0] ? '; ' : '') + 'Other-Specify' : ''); rec.animals_other = an[1];
  const ob = arr(MON_T.observed);
  MON_ANIM.forEach(function (x, i) { const row = ob[i]; rec['obs_' + x[0]] = Array.isArray(row) ? row.join('; ') : (row || ''); rec['n_' + x[0]] = s('Sightings (Estimate #) · ' + x[1]); });
  MON_SOIL.forEach(function (x) { [1, 2, 3].forEach(function (i) { rec['soil_' + x[0] + '_' + i] = s(MON_T[x[0]] + ' · ' + i); }); });
  rec.soil_layers = s(MON_T.layers); rec.soil_organisms = s(MON_T.organisms); rec.soil_mottling = s(MON_T.mottling);
  const ws = split(MON_T.source, ['Precipitation', 'Groundwater', 'Stream/ River/ Lake']); rec.water_source = ws[0]; rec.water_source_other = ws[1];
  const hole = arr(MON_T.hole), mov = arr(MON_T.movement), ind = arr(MON_T.indicators);
  MON_STN.forEach(function (st, i) {
    rec['depth_' + (i + 1)] = s(MON_T.depth + ' · ' + st);
    rec['hole_' + (i + 1)] = hole[i] || ''; rec['movement_' + (i + 1)] = mov[i] || '';
    rec['indicators_' + (i + 1)] = Array.isArray(ind[i]) ? ind[i].join('; ') : (ind[i] || '');
  });
  rec.comments = [s(MON_T.comments)].concat(notes).filter(String).join(' · ');
  return rec;
}

/** Closes the old F2, F3 and F4 Google Forms (they stop taking answers) and takes them off the dashboard. */
function closeOldForms() {
  const props = PropertiesService.getScriptProperties();
  const list = JSON.parse(props.getProperty('FORMS') || '[]');
  const f5 = list.filter(function (x) { return x.type === 'Monitoring'; })[0];
  const old = list.filter(function (x) { return x.type !== 'Monitoring'; });
  old.forEach(function (x) {
    const f = FormApp.openById(x.id);
    f.setAcceptingResponses(false);
    try { f.setCustomClosedFormMessage('This form is closed. Please use the Wetlands Monitoring Form' + (f5 ? ': ' + f5.short : '.')); }
    catch (err) { try { f.setCustomClosedFormMessage('This form is closed. Please use the Wetlands Monitoring Form.'); } catch (err2) { /* keep Google's default message */ } }
    Logger.log('Closed: ' + x.title);
  });
  props.setProperty('OLD_FORMS', JSON.stringify(old));
  props.setProperty('FORMS', JSON.stringify(f5 ? [f5] : []));
  CacheService.getScriptCache().remove('data');
}

/** Keeps the site and data collector lists in the forms up to date. */
function refreshFormLists() {
  const list = JSON.parse(PropertiesService.getScriptProperties().getProperty('FORMS') || '[]');
  if (!list.length) return;
  const sites = siteChoices_(), people = collectorChoices_();
  list.forEach(function (x) {
    const form = FormApp.openById(x.id);
    form.getItems(FormApp.ItemType.LIST).forEach(function (it) {
      const t = it.getTitle();
      if (t === 'Site' || t === 'Wetland Name') it.asListItem().setChoiceValues(sites);
      if (t === 'Your name' || t === 'Observer') it.asListItem().setChoiceValues(people);
    });
  });
}

/** Runs on every Google Form submission and saves it like a dashboard record. */
function onFieldForm(e) {
  const list = JSON.parse(PropertiesService.getScriptProperties().getProperty('FORMS') || '[]');
  const me = list.filter(function (x) { return x.id === e.source.getId(); })[0];
  if (!me) return;
  const a = {};
  e.response.getItemResponses().forEach(function (ir) { a[ir.getItem().getTitle()] = ir.getResponse(); });
  if (me.type === 'Monitoring') { append_('Monitoring', monFromForm_(a), 'google form'); return; }
  const val = function (k) { return a[k] === undefined || a[k] === null ? '' : String(a[k]).trim(); };
  let collector = val('Your name');
  if (collector === NOT_LISTED) collector = val('Your name if not on the list');
  collector = collector.replace(/ · [^·]*$/, '').trim();
  let site = val('Site'), siteId = '', note = '';
  if (site === NOT_LISTED) { note = 'Site written in: ' + val('Site name if not on the list'); }
  else {
    const nm = site.split(' · ')[0], dist = String(site.split(' · ')[1] || '').replace(/ \(.*$/, '');
    const hit = readTab_('Sites').filter(function (x) { return x.name === nm && (!dist || x.district === dist); })[0];
    if (hit) siteId = hit.id; else note = 'Site not found: ' + site;
  }
  const rec = { date: val('Date of the reading'), site_id: siteId, visit: val('Visit').split(' ')[0], collector: collector };
  const notes = [val('Notes'), note].filter(String).join(' · ');
  if (me.type === 'Clarity') {
    rec.reader1 = val('Reader 1 name'); rec.reading1_cm = val('Reading 1 (cm)');
    rec.reader2 = val('Reader 2 name'); rec.reading2_cm = val('Reading 2 (cm)'); rec.weather = val('Weather');
  } else if (me.type === 'Flow') {
    const A = [], B = [], parts = [];
    ['Left', 'Middle', 'Right'].forEach(function (p) {
      const x = Number(val(p + ': A depth, sharp edge upstream (cm)')), y = Number(val(p + ': B level, flat face to the flow (cm)'));
      A.push(x); B.push(y); parts.push(p + ' A ' + x + ' / B ' + y);
    });
    const avg = function (v) { return v.reduce(function (s, n) { return s + n; }, 0) / v.length; };
    rec.width_m = val('Channel width (m)');
    rec.depth_m = (avg(A) / 100).toFixed(3);
    rec.head_rise_cm = Math.max(0, avg(B) - avg(A)).toFixed(1);
    rec.notes = [parts.join('; '), notes].filter(String).join(' · ');
  } else if (me.type === 'Condition') {
    rec.vegetation_pct = val('Vegetation cover (%)'); rec.bare_pct = val('Bare ground (%)'); rec.gullies = val('Active gullies (count)');
    rec.water = val('Water presence'); rec.grazing = val('Grazing pressure'); rec.invasive = val('Invasive plants seen');
  }
  if (!rec.notes) rec.notes = notes;
  append_(me.type, rec, 'google form');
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
