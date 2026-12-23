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
    const row = [id, new Date(), source].concat(TABLES[type].map(function (k) { return clean_(rec[k]); }));
    sh.appendRow(row);
    CacheService.getScriptCache().remove('data');
    if (type === 'Sites' || type === 'People') { try { refreshFormLists(); } catch (err) { /* forms not made yet */ } }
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
  return FormApp.openById(CONFIG.PPE_FORM_ID).getResponses().map(function (r) {
    const o = { submitted: Utilities.formatDate(r.getTimestamp(), 'Africa/Maseru', "yyyy-MM-dd'T'HH:mm") };
    r.getItemResponses().forEach(function (ir) {
      const k = pick(ir.getItem().getTitle());
      if (k) o[k] = String(ir.getResponse()).trim();
    });
    return o;
  });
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

/** Keeps the site and data collector lists in the forms up to date. */
function refreshFormLists() {
  const list = JSON.parse(PropertiesService.getScriptProperties().getProperty('FORMS') || '[]');
  if (!list.length) return;
  const sites = siteChoices_(), people = collectorChoices_();
  list.forEach(function (x) {
    const form = FormApp.openById(x.id);
    form.getItems(FormApp.ItemType.LIST).forEach(function (it) {
      const t = it.getTitle();
      if (t === 'Site') it.asListItem().setChoiceValues(sites);
      if (t === 'Your name') it.asListItem().setChoiceValues(people);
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
