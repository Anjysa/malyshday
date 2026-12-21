(function () {
  'use strict';

  const CAT_ALL = 'cat_all';
  const CAT_BREAST = 'cat_breast';
  const CAT_BOTTLE = 'cat_bottle';
  const CAT_SOLID = 'cat_solid';
  const CAT_SLEEP = 'cat_sleep';
  const CAT_DIAPER = 'cat_diaper';
  const CAT_SPITUP = 'cat_spitup';
  const CAT_MEDS = 'cat_meds';

  const DB_NAME = 'malysh_diary_db';
  const DB_VERSION = 1;

  const state = {
    lang: 'ru',
    periodIndex: 0,
    selectedCategoryKey: CAT_ALL,
    activeBreastSide: null,
    activeBreastStart: 0,
    activeSleepStart: 0,
    lastBreast: null,
    medsDate: '',
    medCounts: {},
    profile: {
      isSetupDone: false,
      name: '',
      birthDateStr: '',
      isPremature: false,
      gestationWeeks: 40,
      themeMode: 0,
      languageCode: 'ru',
      medsList: []
    },
    events: [],
    weights: [],
    notes: []
  };

  function tr(key) {
    const dict = (window.MALYSH_LOCALES && window.MALYSH_LOCALES[state.lang]) ||
      (window.MALYSH_LOCALES && window.MALYSH_LOCALES.ru) || {};
    let str = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key;
    for (let i = 1; i < arguments.length; i++) {
      str = str.replace('{' + (i - 1) + '}', arguments[i]);
    }
    return str;
  }

  function applyStaticTranslations() {
    document.querySelectorAll('[data-i18n]').forEach(function (node) {
      const key = node.getAttribute('data-i18n');
      if (key) node.textContent = tr(key);
    });
    const obBirth = document.getElementById('ob-birth');
    if (obBirth) obBirth.placeholder = tr('onboard_date_placeholder');
    const obWeeks = document.getElementById('ob-weeks');
    if (obWeeks) obWeeks.placeholder = tr('gestation_weeks_placeholder');
    const profNote = document.getElementById('prof-new-note');
    if (profNote) profNote.placeholder = tr('new_note_hint');
  }

  function applyTheme(mode) {
    const m = Number(mode) || 0;
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = m === 2 || (m === 0 && prefersDark);
    document.body.classList.toggle('theme-dark', isDark);
    document.querySelectorAll('#theme-chips .filter-chip').forEach(function (btn) {
      btn.classList.toggle('active', Number(btn.dataset.theme) === m);
    });
  }

  function normalizeCategoryKey(cat) {
    if (!cat) return CAT_BREAST;
    const c = String(cat).trim();
    const valid = [CAT_ALL, CAT_BREAST, CAT_BOTTLE, CAT_SOLID, CAT_SLEEP, CAT_DIAPER, CAT_SPITUP, CAT_MEDS];
    if (valid.indexOf(c) >= 0) return c;
    const low = c.toLowerCase();
    if (low.indexOf('груд') >= 0 || low === 'breast') return CAT_BREAST;
    if (low.indexOf('бутыл') >= 0 || low === 'bottle') return CAT_BOTTLE;
    if (low.indexOf('прикорм') >= 0 || low.indexOf('знаком') >= 0 || low === 'solid') return CAT_SOLID;
    if (low.indexOf('сон') >= 0 || low === 'sleep') return CAT_SLEEP;
    if (low.indexOf('подгуз') >= 0 || low === 'diaper') return CAT_DIAPER;
    if (low.indexOf('срыг') >= 0 || low === 'spitup') return CAT_SPITUP;
    if (low.indexOf('препарат') >= 0 || low.indexOf('витамин') >= 0 || low === 'meds') return CAT_MEDS;
    return CAT_BREAST;
  }

  function getTodayIso() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function formatHHMM(ts) {
    const d = new Date(ts);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function formatDDMM(ts) {
    const d = new Date(ts);
    return String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0');
  }

  function parseRuDate(str) {
    const m = String(str || '').trim().match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (!m) return null;
    const dd = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    const yyyy = parseInt(m[3], 10);
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || yyyy < 1990 || yyyy > 2100) return null;
    const d = new Date(yyyy, mm - 1, dd, 0, 0, 0, 0);
    if (d.getFullYear() !== yyyy || d.getMonth() !== mm - 1 || d.getDate() !== dd) return null;
    return d;
  }

  function formatDateMask(raw) {
    const digits = String(raw || '').replace(/\D/g, '').slice(0, 8);
    if (digits.length <= 2) return digits;
    if (digits.length <= 4) return digits.slice(0, 2) + '.' + digits.slice(2);
    return digits.slice(0, 2) + '.' + digits.slice(2, 4) + '.' + digits.slice(4);
  }

  function formatShortDateMask(raw) {
    const digits = String(raw || '').replace(/\D/g, '').slice(0, 4);
    if (digits.length <= 2) return digits;
    return digits.slice(0, 2) + '.' + digits.slice(2);
  }

  function formatTimeMask(raw) {
    const digits = String(raw || '').replace(/\D/g, '').slice(0, 4);
    if (digits.length <= 2) return digits;
    return digits.slice(0, 2) + ':' + digits.slice(2);
  }

  function resolveEventTime(timeStr) {
    const now = new Date();
    const tm = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!tm) {
      return { timeStr: formatHHMM(now.getTime()), timestamp: now.getTime() };
    }
    const hh = Math.min(23, parseInt(tm[1], 10));
    const mm = Math.min(59, parseInt(tm[2], 10));
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
    if (target.getTime() - now.getTime() > 6 * 3600000) {
      target.setDate(target.getDate() - 1);
    }
    return {
      timeStr: String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'),
      timestamp: target.getTime()
    };
  }

  function formatAgeFromDate(startDate, nowDate) {
    if (!startDate) return tr('no_data');
    const start = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
    const today = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
    if (today < start) {
      const diff = Math.ceil((start - today) / 86400000);
      return tr('before_due_date', diff);
    }
    let months = (today.getFullYear() - start.getFullYear()) * 12 + (today.getMonth() - start.getMonth());
    let anchor = new Date(start.getFullYear(), start.getMonth() + months, start.getDate());
    if (anchor > today) {
      months -= 1;
      anchor = new Date(start.getFullYear(), start.getMonth() + months, start.getDate());
    }
    const days = Math.max(0, Math.round((today - anchor) / 86400000));
    if (months <= 0) return tr('age_days', days);
    if (days === 0) return tr('age_months_only', months);
    return tr('age_months_days', months, days);
  }

  function calcActualAgeText(birthDate) {
    return formatAgeFromDate(birthDate, new Date());
  }

  function calcCorrectedAgeText(birthDate, gestationWeeks) {
    if (!birthDate) return tr('no_data');
    const weeksShort = Math.max(0, 40 - (Number(gestationWeeks) || 40));
    const dueDate = new Date(birthDate.getFullYear(), birthDate.getMonth(), birthDate.getDate() + weeksShort * 7);
    return formatAgeFromDate(dueDate, new Date());
  }

  function openDb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        reject(new Error('No IndexedDB'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function (e) {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('backups')) db.createObjectStore('backups');
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  async function idbGet(storeName, key) {
    try {
      const db = await openDb();
      return await new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    } catch (e) {
      return localStorage.getItem(storeName + ':' + key);
    }
  }

  async function idbSet(storeName, key, val) {
    try {
      const db = await openDb();
      await new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readwrite');
        const req = tx.objectStore(storeName).put(val, key);
        req.onsuccess = function () { resolve(); };
        req.onerror = function () { reject(req.error); };
      });
    } catch (e) {
      try {
        localStorage.setItem(storeName + ':' + key, typeof val === 'string' ? val : JSON.stringify(val));
      } catch (err) {}
    }
  }

  async function idbDelete(storeName, key) {
    try {
      const db = await openDb();
      await new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readwrite');
        const req = tx.objectStore(storeName).delete(key);
        req.onsuccess = function () { resolve(); };
        req.onerror = function () { reject(req.error); };
      });
    } catch (e) {}
  }

  async function idbGetAllKeys(storeName) {
    try {
      const db = await openDb();
      return await new Promise(function (resolve, reject) {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAllKeys();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error); };
      });
    } catch (e) {
      return [];
    }
  }

  function buildAndroidCompatibleJson() {
    return JSON.stringify({
      version: 2,
      exportedAt: Date.now(),
      profile: state.profile,
      events: state.events,
      weights: state.weights,
      notes: state.notes,
      lastBreast: state.lastBreast,
      medsDate: state.medsDate,
      medCounts: state.medCounts
    }, null, 2);
  }

  function parseAndroidCompatibleJson(rawStr) {
    try {
      const data = JSON.parse(rawStr);
if (!data || typeof data !== 'object') return false;
if (!data.profile && !Array.isArray(data.events)) return false;
if (data.profile && typeof data.profile === 'object') {
state.profile = {
isSetupDone: data.profile.isSetupDone !== undefined ? !!data.profile.isSetupDone : true,
name: String(data.profile.name || ''),
birthDateStr: String(data.profile.birthDateStr || ''),
isPremature: !!data.profile.isPremature,
gestationWeeks: Number(data.profile.gestationWeeks) || 40,
themeMode: Number(data.profile.themeMode) || 0,
languageCode: String(data.profile.languageCode || 'ru'),
medsList: Array.isArray(data.profile.medsList) ? data.profile.medsList : []
};
}
if (Array.isArray(data.events)) {
state.events = data.events.map(function (ev, i) {
return {
id: ev.id || (Date.now() + i),
timestamp: Number(ev.timestamp) || Date.now(),
date: String(ev.date || formatDDMM(ev.timestamp || Date.now())),
time: String(ev.time || formatHHMM(ev.timestamp || Date.now())),
category: normalizeCategoryKey(ev.category),
title: String(ev.title || ''),
details: String(ev.details || '')
};
}).sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
}
if (Array.isArray(data.weights)) {
state.weights = data.weights.map(String);
}
if (Array.isArray(data.notes)) {
state.notes = data.notes.map(String);
}
if (data.lastBreast) state.lastBreast = String(data.lastBreast);
if (data.medsDate) state.medsDate = String(data.medsDate);
if (data.medCounts && typeof data.medCounts === 'object') state.medCounts = data.medCounts;
return true;
} catch (e) {
return false;
}
}
async function saveAllState(skipAutoBackup) {
const payload = {
lang: state.lang,
activeBreastSide: state.activeBreastSide,
activeBreastStart: state.activeBreastStart,
activeSleepStart: state.activeSleepStart,
lastBreast: state.lastBreast,
medsDate: state.medsDate,
medCounts: state.medCounts,
profile: state.profile,
events: state.events,
weights: state.weights,
notes: state.notes
};
await idbSet('kv', 'app_state', payload);
if (!skipAutoBackup && state.profile.isSetupDone) {
const todayKey = getTodayIso();
await idbSet('backups', todayKey, buildAndroidCompatibleJson());
const keys = (await idbGetAllKeys('backups')).sort();
while (keys.length > 7) {
const oldest = keys.shift();
if (oldest) await idbDelete('backups', oldest);
}
}
}
async function loadAllState() {
if (navigator.storage && navigator.storage.persist) {
navigator.storage.persist().catch(function () {});
}
let saved = await idbGet('kv', 'app_state');
if (typeof saved === 'string') {
try { saved = JSON.parse(saved); } catch (e) { saved = null; }
}
if (saved && typeof saved === 'object') {
if (saved.lang) state.lang = saved.lang;
if (saved.activeBreastSide) state.activeBreastSide = saved.activeBreastSide;
if (saved.activeBreastStart) state.activeBreastStart = Number(saved.activeBreastStart) || 0;
if (saved.activeSleepStart) state.activeSleepStart = Number(saved.activeSleepStart) || 0;
if (saved.lastBreast) state.lastBreast = saved.lastBreast;
if (saved.medsDate) state.medsDate = saved.medsDate;
if (saved.medCounts && typeof saved.medCounts === 'object') state.medCounts = saved.medCounts;
if (saved.profile && typeof saved.profile === 'object') {
state.profile = Object.assign({}, state.profile, saved.profile);
}
if (Array.isArray(saved.events)) state.events = saved.events;
if (Array.isArray(saved.weights)) state.weights = saved.weights;
if (Array.isArray(saved.notes)) state.notes = saved.notes;
}
}
function el(tag, props, children) {
const node = document.createElement(tag);
if (props) {
Object.keys(props).forEach(function (k) {
if (k === 'className') node.className = props[k];
else if (k === 'textContent') node.textContent = props[k];
else if (k === 'style') node.setAttribute('style', props[k]);
else if (k.indexOf('on') === 0) node[k] = props[k];
else node.setAttribute(k, props[k]);
});
}
if (children) {
children.forEach(function (ch) {
if (ch !== null && ch !== undefined && ch !== false) {
node.appendChild(typeof ch === 'string' ? document.createTextNode(ch) : ch);
}
});
}
return node;
}
function makeField(labelText, inputEl, extraClass) {
return el('label', { className: 'field ' + (extraClass || '') }, [
el('span', { textContent: labelText }),
inputEl
]);
}
function resolveEditedDateTime(dateStr, timeStr, fallbackTs) {
const fb = new Date(fallbackTs);
const tm = (timeStr || '').trim().match(/^(\d{1,2}):(\d{2})$/);
const hh = tm ? Math.min(23, parseInt(tm.at(1), 10)) : fb.getHours();
const mm = tm ? Math.min(59, parseInt(tm.at(2), 10)) : fb.getMinutes();
const dp = (dateStr || '').trim().split('.');
const dd = parseInt(dp.at(0), 10);
const mo = parseInt(dp.at(1), 10);
const target = dd && mo && mo >= 1 && mo <= 12
? new Date(fb.getFullYear(), mo - 1, dd, hh, mm, 0, 0)
: new Date(fb.getFullYear(), fb.getMonth(), fb.getDate(), hh, mm, 0, 0);
return {
timeStr: String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'),
timestamp: target.getTime()
};
}
function sanitizeDecimalInput(raw) {
const norm = String(raw || '').replace(',', '.');
let hasDot = false;
let out = '';
for (let i = 0; i < norm.length; i++) {
const c = norm.charAt(i);
if (/\d/.test(c)) {
out += c;
} else if (c === '.' && !hasDot) {
if (!out) out += '0';
out += '.';
hasDot = true;
}
}
return out.slice(0, 6);
}
function formatSolidAmountDisplay(amount, unit) {
    const clean = String(amount || '').replace(/\.$/, '').trim();
    if (!clean || clean === '0' || clean === '0.0') return '';
    return clean === '0.5' && unit === tr('unit_tsp') ? '½ ' + tr('unit_tsp') : clean + ' ' + unit;
}
function getBabyDayDate(ts) {
const d = new Date(ts);
if (d.getHours() < 6) d.setDate(d.getDate() - 1);
return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function dayKeyFromDate(d) {
return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function formatBabyDayHeader(dayDate, todayBabyDate) {
const diffDays = Math.round((todayBabyDate - dayDate) / 86400000);
const monthsRu = Array.of('января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря');
const dowsRu = Array.of('Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб');
const dayMonth = dayDate.getDate() + ' ' + monthsRu.at(dayDate.getMonth());
if (diffDays === 0) return tr('period_today') + ', ' + dayMonth;
if (diffDays === 1) return tr('period_yesterday') + ', ' + dayMonth;
return dowsRu.at(dayDate.getDay()) + ', ' + dayMonth;
}
function extractBottleMl(title) {
const after = (title || '').indexOf(':') >= 0 ? title.split(':').slice(1).join(':') : (title || '');
const digits = after.replace(/\D/g, '');
return digits ? parseInt(digits, 10) : 0;
}
function buildDayMiniSummary(dayEvents) {
const breastCount = dayEvents.filter(function (e) { return normalizeCategoryKey(e.category) === CAT_BREAST; }).length;
const bottleEvents = dayEvents.filter(function (e) { return normalizeCategoryKey(e.category) === CAT_BOTTLE; });
const milkMl = bottleEvents
.filter(function (e) { return (e.title || '').indexOf('Сцеженное') === 0 || (e.title || '').indexOf(tr('bottle_milk')) === 0; })
.reduce(function (s, e) { return s + extractBottleMl(e.title); }, 0);
const formulaMl = bottleEvents
.filter(function (e) { return (e.title || '').indexOf('Смесь') === 0 || (e.title || '').indexOf(tr('bottle_formula')) === 0; })
.reduce(function (s, e) { return s + extractBottleMl(e.title); }, 0);
const solidCount = dayEvents.filter(function (e) { return normalizeCategoryKey(e.category) === CAT_SOLID; }).length;
const sleepMins = dayEvents
.filter(function (e) { return normalizeCategoryKey(e.category) === CAT_SLEEP; })
.reduce(function (s, e) {
const after = (e.details || '').split(': ').at(1) || '';
const num = after.replace(/\D/g, '');
return s + (num ? parseInt(num, 10) : 0);
}, 0);
const parts = new Array();
if (breastCount > 0) parts.push('🤱 ' + breastCount);
if (milkMl > 0) parts.push('🥛 ' + milkMl + ' ' + tr('unit_ml'));
if (formulaMl > 0) parts.push('🍼 ' + formulaMl + ' ' + tr('unit_ml'));
if (solidCount > 0) parts.push('🥄 ' + solidCount);
if (sleepMins > 0) {
const sStr = sleepMins >= 60 ? Math.floor(sleepMins / 60) + tr('unit_hour') + ' ' + (sleepMins % 60) + 'м' : sleepMins + 'м';
parts.push('😴 ' + sStr);
}
return parts.join(' • ');
}
function addEvent(categoryKey, title, details, customTime) {
const ts = customTime ? customTime.timestamp : Date.now();
const tStr = customTime ? customTime.timeStr : formatHHMM(ts);
const dStr = formatDDMM(ts);
state.events.unshift({
id: Date.now() + Math.floor(Math.random() * 10000),
timestamp: ts,
date: dStr,
time: tStr,
category: categoryKey,
title: title,
details: details
});
state.events.sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
saveAllState(false);
renderAll();
}
function finishBreastTimer(saveRecord) {
const side = state.activeBreastSide;
if (!side) return;
if (saveRecord && state.activeBreastStart > 0) {
const mins = Math.max(1, Math.floor((Date.now() - state.activeBreastStart) / 60000));
const sideTitle = side === 'Левая' ? tr('breast_left') : tr('breast_right');
addEvent(CAT_BREAST, sideTitle, tr('duration_details', '~' + mins), {
timeStr: formatHHMM(state.activeBreastStart),
timestamp: state.activeBreastStart
});
state.lastBreast = side;
}
state.activeBreastSide = null;
state.activeBreastStart = 0;
saveAllState(false);
renderAll();
}
 function finishSleepTimer(saveRecord) {
    if (saveRecord && state.activeSleepStart > 0) {
      const mins = Math.max(1, Math.floor((Date.now() - state.activeSleepStart) / 60000));
      const h = new Date(state.activeSleepStart).getHours();
      const sleepType = h >= 7 && h <= 20 ? tr('sleep_day') : tr('sleep_night');
      addEvent(CAT_SLEEP, tr('cat_sleep') + ': ' + sleepType, tr('duration_details', mins), {
        timeStr: formatHHMM(state.activeSleepStart),
        timestamp: state.activeSleepStart
      });
    }
    state.activeSleepStart = 0;
    saveAllState(false);
    renderAll();
  }
function updateClocks() {
const breastBox = document.getElementById('active-breast-box');
const sleepBox = document.getElementById('active-sleep-box');
if (state.activeBreastSide && state.activeBreastStart > 0) {
breastBox.classList.remove('hidden');
document.getElementById('active-breast-label').textContent =
state.activeBreastSide === 'Левая' ? tr('feeding_left_active') : tr('feeding_right_active');
const sec = Math.max(0, Math.floor((Date.now() - state.activeBreastStart) / 1000));
document.getElementById('active-breast-clock').textContent =
String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
} else {
breastBox.classList.add('hidden');
}
if (state.activeSleepStart > 0) {
sleepBox.classList.remove('hidden');
const sec = Math.max(0, Math.floor((Date.now() - state.activeSleepStart) / 1000));
document.getElementById('active-sleep-clock').textContent =
String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
} else {
sleepBox.classList.add('hidden');
}
}
function getActualLastBreast() {
const ev = state.events.find(function (e) { return normalizeCategoryKey(e.category) === CAT_BREAST; });
if (ev && ev.title) {
if (ev.title.indexOf('Левая') === 0 || ev.title.indexOf(tr('breast_left')) === 0) return 'Левая';
if (ev.title.indexOf('Правая') === 0 || ev.title.indexOf(tr('breast_right')) === 0) return 'Правая';
}
return state.lastBreast;
}
function makeEventCard(ev) {
return el('div', {
className: 'event-card',
onclick: function () { openEditEventModal(ev); }
}, [
el('div', { className: 'row-gap flex-1' }, [
el('div', { className: 'event-time-col' }, [
el('div', { className: 'event-time', textContent: ev.time }),
el('div', { className: 'event-date', textContent: ev.date })
]),
el('div', { className: 'flex-1' }, [
el('div', { className: 'event-title', textContent: ev.title }),
el('div', { className: 'event-details', textContent: ev.details || '' })
])
]),
el('span', { className: 'small-muted', textContent: '✎' })
]);
}
function renderToday() {
const p = state.profile;
const bDate = parseRuDate(p.birthDateStr);
document.getElementById('hero-name').textContent = p.name || tr('default_baby_name');
document.getElementById('hero-birth').textContent = tr('birth_date_label') + ': ' + (p.birthDateStr || '—');
const agesWrap = document.getElementById('hero-ages');
agesWrap.innerHTML = '';
if (p.isPremature) {
agesWrap.appendChild(el('div', { className: 'age-badge' }, [
el('div', { className: 'age-badge-label', textContent: tr('actual_age') }),
el('div', { className: 'age-badge-val', textContent: calcActualAgeText(bDate) })
]));
agesWrap.appendChild(el('div', { className: 'age-badge' }, [
el('div', { className: 'age-badge-label', textContent: tr('corrected_age', p.gestationWeeks) }),
el('div', { className: 'age-badge-val', textContent: calcCorrectedAgeText(bDate, p.gestationWeeks) })
]));
} else {
agesWrap.appendChild(el('div', { className: 'age-badge' }, [
el('div', { className: 'age-badge-label', textContent: tr('baby_age') }),
el('div', { className: 'age-badge-val', textContent: calcActualAgeText(bDate) })
]));
}
const dailyMeds = (p.medsList || new Array()).filter(function (m) { return !m.isPerFeed; });
const medsCard = document.getElementById('today-meds-card');
const medsList = document.getElementById('today-meds-list');
if (dailyMeds.length > 0) {
medsCard.classList.remove('hidden');
if (state.medsDate !== getTodayIso()) {
state.medsDate = getTodayIso();
state.medCounts = {};
}
medsList.innerHTML = '';
dailyMeds.forEach(function (med) {
const cur = state.medCounts[med.name] || 0;
const done = cur >= (med.timesPerDay || 1);
const badge = med.timesPerDay > 1 ? med.name + ' (' + cur + '/' + med.timesPerDay + ')' : med.name;
medsList.appendChild(el('button', {
className: 'filter-chip' + (done ? ' active' : ''),
textContent: done ? '✓ ' + badge : badge,
onclick: function () {
const next = cur < (med.timesPerDay || 1) ? cur + 1 : 0;
state.medCounts[med.name] = next;
state.medsDate = getTodayIso();
if (next > 0) {
const note = med.timesPerDay > 1 ? tr('meds_taken_count', next, med.timesPerDay) : tr('meds_taken_schedule');
addEvent(CAT_MEDS, med.name, note);
} else {
saveAllState(false);
renderToday();
}
}
}));
});
} else {
medsCard.classList.add('hidden');
}
const lastB = getActualLastBreast();
const turnHint = document.getElementById('breast-turn-hint');
document.getElementById('btn-left-breast').classList.toggle('recommended', lastB === 'Правая');
document.getElementById('btn-right-breast').classList.toggle('recommended', lastB === 'Левая');
if (lastB === 'Левая' || lastB === 'Правая') {
turnHint.classList.remove('hidden');
turnHint.textContent = lastB === 'Левая'
? tr('breast_turn_hint', tr('side_left'), tr('side_right_gen'))
: tr('breast_turn_hint', tr('side_right'), tr('side_left_gen'));
} else {
turnHint.classList.add('hidden');
}
updateClocks();
const visible = state.events
.filter(function (e) { return !(normalizeCategoryKey(e.category) === CAT_MEDS && e.details === tr('meds_in_feed')); })
.slice(0, 15);
document.getElementById('recent-header').textContent = visible.length === 0 ? tr('no_recent_events') : tr('recent_events_title');
const recentList = document.getElementById('recent-list');
recentList.innerHTML = '';
visible.forEach(function (ev) {
recentList.appendChild(makeEventCard(ev));
});
}
function renderHistory() {
document.querySelectorAll('#period-tabs .period-chip').forEach(function (btn) {
btn.classList.toggle('active', Number(btn.dataset.period) === state.periodIndex);
});
const now = Date.now();
const todayBabyDate = getBabyDayDate(now);
const todaySixAm = new Date(todayBabyDate.getFullYear(), todayBabyDate.getMonth(), todayBabyDate.getDate(), 6, 0, 0, 0).getTime();
const yesterdaySixAm = todaySixAm - 86400000;
const periodEvents = state.events.filter(function (e) {
if (state.periodIndex === 0) return e.timestamp >= todaySixAm;
if (state.periodIndex === 1) return e.timestamp >= yesterdaySixAm && e.timestamp < todaySixAm;
if (state.periodIndex === 2) return e.timestamp >= now - 7 * 86400000;
if (state.periodIndex === 3) return e.timestamp >= now - 30 * 86400000;
return true;
});
const feedCats = Array.of(CAT_BREAST, CAT_BOTTLE, CAT_SOLID);
const feedEvents = periodEvents.filter(function (e) { return feedCats.indexOf(normalizeCategoryKey(e.category)) >= 0; });
const bottleEvents = periodEvents.filter(function (e) { return normalizeCategoryKey(e.category) === CAT_BOTTLE; });
const milkMl = bottleEvents
.filter(function (e) { return (e.title || '').indexOf('Сцеженное') === 0 || (e.title || '').indexOf(tr('bottle_milk')) === 0; })
.reduce(function (s, e) { return s + extractBottleMl(e.title); }, 0);
const formulaMl = bottleEvents
.filter(function (e) { return (e.title || '').indexOf('Смесь') === 0 || (e.title || '').indexOf(tr('bottle_formula')) === 0; })
.reduce(function (s, e) { return s + extractBottleMl(e.title); }, 0);
const diaperEvents = periodEvents.filter(function (e) { return normalizeCategoryKey(e.category) === CAT_DIAPER; });
const spitEvents = periodEvents.filter(function (e) { return normalizeCategoryKey(e.category) === CAT_SPITUP; });
const medEvents = periodEvents.filter(function (e) { return normalizeCategoryKey(e.category) === CAT_MEDS; });
const sleepEvents = periodEvents.filter(function (e) { return normalizeCategoryKey(e.category) === CAT_SLEEP; });
const totalSleepMins = sleepEvents.reduce(function (s, e) {
const after = (e.details || '').split(': ').at(1) || '';
const num = after.replace(/\D/g, '');
return s + (num ? parseInt(num, 10) : 0);
}, 0);
const sleepText = totalSleepMins >= 60
? Math.floor(totalSleepMins / 60) + ' ' + tr('unit_hour') + ' ' + (totalSleepMins % 60) + ' ' + tr('unit_min')
: totalSleepMins + ' ' + tr('unit_min');
document.getElementById('stat-feed').textContent = feedEvents.length;
document.getElementById('stat-diaper').textContent = diaperEvents.length;
document.getElementById('stat-spit').textContent = spitEvents.length;
document.getElementById('stat-meds').textContent = medEvents.length;
document.getElementById('stat-sleep-line').textContent = '😴 ' + tr('stat_total_sleep') + ': ' + sleepText + ' (' + sleepEvents.length + ')';
const bottleLine = document.getElementById('stat-bottle-line');
if (milkMl > 0 || formulaMl > 0) {
const bParts = new Array();
if (milkMl > 0) bParts.push('🥛 ' + tr('bottle_milk') + ': ' + milkMl + ' ' + tr('unit_ml'));
if (formulaMl > 0) bParts.push('🍼 ' + tr('bottle_formula') + ': ' + formulaMl + ' ' + tr('unit_ml'));
bottleLine.textContent = bParts.join('  •  ');
bottleLine.classList.remove('hidden');
} else {
bottleLine.classList.add('hidden');
}
const dayView = document.getElementById('history-day-view');
const archiveView = document.getElementById('history-archive-view');
if (state.periodIndex === 0 || state.periodIndex === 1) {
dayView.classList.remove('hidden');
archiveView.classList.add('hidden');
dayView.innerHTML = '';
const emptyHint = state.periodIndex === 0 ? tr('no_records_6am') : tr('no_records_yesterday');
if (sleepEvents.length > 0) {
const sh = state.periodIndex === 0 ? tr('sleep_for_today', sleepText) : tr('sleep_for_yesterday', sleepText);
const sCard = el('div', { className: 'card' }, [
el('div', { className: 'card-title', style: 'color:var(--tertiary)', textContent: sh })
]);
sleepEvents.forEach(function (ev) {
sCard.appendChild(el('div', {
className: 'small-muted mt-4',
style: 'cursor:pointer',
textContent: '• ' + ev.time + ' — ' + ev.title.split(': ').slice(1).join(': ') + ' (' + ev.details.split(': ').slice(1).join(': ') + ')',
onclick: function () { openEditEventModal(ev); }
}));
});
dayView.appendChild(sCard);
}
if (spitEvents.length > 0) {
const sph = state.periodIndex === 0 ? tr('spitup_for_today', spitEvents.length) : tr('spitup_for_yesterday', spitEvents.length);
const spCard = el('div', { className: 'card', style: 'background:var(--secondary-container);color:var(--on-secondary-container)' }, [
el('div', { className: 'card-title', textContent: sph })
]);
spitEvents.forEach(function (ev) {
spCard.appendChild(el('div', {
className: 'mt-4',
style: 'font-size:13px;cursor:pointer',
textContent: '• ' + ev.time + ' — ' + ev.title.split(': ').slice(1).join(': '),
onclick: function () { openEditEventModal(ev); }
}));
});
dayView.appendChild(spCard);
}
const feedCol = el('div', null, [
el('div', { className: 'section-label', style: 'color:var(--tertiary)', textContent: '🍼 ' + tr('stat_feeding') })
]);
if (feedEvents.length === 0) {
feedCol.appendChild(el('div', { className: 'small-muted', textContent: emptyHint }));
} else {
feedEvents.forEach(function (ev) {
feedCol.appendChild(el('div', {
className: 'card',
style: 'padding:10px;margin-bottom:8px;cursor:pointer',
onclick: function () { openEditEventModal(ev); }
}, [
el('div', { className: 'event-time', textContent: ev.time }),
el('div', { className: 'event-title', textContent: ev.title }),
el('div', { className: 'event-details', textContent: ev.details || '' })
]));
});
}
const diaperCol = el('div', null, [
el('div', { className: 'section-label', style: 'color:var(--secondary)', textContent: '🧷 ' + tr('stat_diapers') })
]);
if (diaperEvents.length === 0) {
diaperCol.appendChild(el('div', { className: 'small-muted', textContent: emptyHint }));
} else {
diaperEvents.forEach(function (ev) {
diaperCol.appendChild(el('div', {
className: 'card',
style: 'padding:10px;margin-bottom:8px;cursor:pointer',
onclick: function () { openEditEventModal(ev); }
}, [
el('div', { className: 'event-time', style: 'color:var(--secondary)', textContent: ev.time }),
el('div', { className: 'event-title', textContent: ev.title.split(': ').slice(1).join(': ') })
]));
});
}
dayView.appendChild(el('div', { className: 'two-col-history' }, [feedCol, diaperCol]));
} else {
dayView.classList.add('hidden');
archiveView.classList.remove('hidden');
const catChips = document.getElementById('history-cat-chips');
catChips.innerHTML = '';
Array.of(CAT_ALL, CAT_BREAST, CAT_BOTTLE, CAT_SOLID, CAT_SLEEP, CAT_DIAPER, CAT_SPITUP, CAT_MEDS).forEach(function (ck) {
catChips.appendChild(el('button', {
className: 'filter-chip' + (state.selectedCategoryKey === ck ? ' active' : ''),
textContent: tr(ck),
onclick: function () {
state.selectedCategoryKey = ck;
renderHistory();
}
}));
});
const filtered = state.selectedCategoryKey === CAT_ALL
? periodEvents
: periodEvents.filter(function (e) { return normalizeCategoryKey(e.category) === state.selectedCategoryKey; });
const groups = new Map();
filtered.forEach(function (ev) {
const d = getBabyDayDate(ev.timestamp);
const k = dayKeyFromDate(d);
if (!groups.has(k)) groups.set(k, { date: d, items: new Array() });
groups.get(k).items.push(ev);
});
const listEl = document.getElementById('history-grouped-list');
listEl.innerHTML = '';
Array.from(groups.values())
.sort(function (a, b) { return b.date - a.date; })
.forEach(function (grp) {
listEl.appendChild(el('div', { className: 'day-group-header' }, [
el('span', { className: 'day-group-title', textContent: formatBabyDayHeader(grp.date, todayBabyDate) }),
el('span', { className: 'day-group-mini', textContent: buildDayMiniSummary(grp.items) })
]));
grp.items.forEach(function (ev) {
listEl.appendChild(makeEventCard(ev));
});
});
}
}
function parseGrowthEntries() {
return state.weights
.map(function (raw) {
const parts = raw.split('|');
const grams = parseInt(parts.at(1), 10);
return grams ? { date: parts.at(0), grams: grams, height: parts.at(2) || '—', dt: parseRuDate(parts.at(0)) || new Date(0) } : null;
})
.filter(Boolean)
.sort(function (a, b) { return b.dt - a.dt; });
}
function renderGrowth() {
const parsed = parseGrowthEntries();
const curW = parsed.at(0) ? parsed.at(0).grams : null;
const firstW = parsed.length > 0 ? parsed.at(parsed.length - 1).grams : null;
const wGain = curW && firstW ? curW - firstW : null;
document.getElementById('growth-cur-weight').textContent = curW ? curW + ' ' + tr('unit_grams') : tr('no_data');
document.getElementById('growth-gain-weight').textContent =
wGain !== null ? tr('weight_gain') + ': ' + (wGain >= 0 ? '+' : '') + wGain + ' ' + tr('unit_grams') : '';
const heights = parsed.map(function (x) { return parseInt(String(x.height).replace(/\D/g, ''), 10); }).filter(function (n) { return !isNaN(n); });
const curH = heights.at(0);
const firstH = heights.length > 0 ? heights.at(heights.length - 1) : null;
const hGain = curH && firstH && heights.length > 1 ? curH - firstH : null;
document.getElementById('growth-cur-height').textContent = curH ? curH + ' ' + tr('unit_cm') : tr('no_data');
document.getElementById('growth-gain-height').textContent =
hGain !== null ? tr('weight_gain') + ': ' + (hGain >= 0 ? '+' : '') + hGain + ' ' + tr('unit_cm') : '';
const titleEl = document.getElementById('growth-list-title');
const listEl = document.getElementById('growth-list');
titleEl.classList.toggle('hidden', parsed.length === 0);
listEl.innerHTML = '';
parsed.forEach(function (item, idx) {
const prev = parsed.at(idx + 1) ? parsed.at(idx + 1).grams : null;
const diff = prev ? item.grams - prev : null;
const diffStr = diff !== null ? (diff >= 0 ? '+' : '') + diff + ' ' + tr('unit_grams') : tr('growth_start');
listEl.appendChild(el('div', {
className: 'event-card',
onclick: function () { openGrowthModal(idx, parsed); }
}, [
el('div', null, [
el('div', { className: 'event-date', textContent: item.date }),
el('div', { className: 'event-title', textContent: item.grams + ' ' + tr('unit_grams') + '  •  ' + item.height + ' ' + tr('unit_cm') })
]),
el('div', { className: 'row-gap' }, [
el('strong', { style: 'color:' + (diff !== null ? 'var(--tertiary)' : 'var(--muted)'), textContent: diffStr }),
el('span', { className: 'small-muted', textContent: '✎' })
])
]));
});
}
function renderProfile() {
const p = state.profile;
document.getElementById('prof-name').value = p.name || '';
document.getElementById('prof-birth').value = p.birthDateStr || '';
document.getElementById('prof-premature').checked = !!p.isPremature;
document.getElementById('prof-weeks').value = p.gestationWeeks || 36;
document.getElementById('prof-weeks-wrap').classList.toggle('hidden', !p.isPremature);
const medsList = document.getElementById('prof-meds-list');
medsList.innerHTML = '';
if (!p.medsList || p.medsList.length === 0) {
medsList.appendChild(el('div', { className: 'small-muted', textContent: tr('meds_empty_hint') }));
} else {
p.medsList.forEach(function (med, idx) {
const tag = med.isPerFeed ? tr('meds_in_feed').toLowerCase() : med.timesPerDay + 'р/день';
medsList.appendChild(el('button', {
className: 'filter-chip',
textContent: med.name + ' (' + tag + ') ✕',
onclick: function () {
openModal(tr('med_delete_title'), [el('div', { textContent: tr('med_delete_body', med.name) })], [
{ label: tr('btn_cancel'), cls: 'btn-outline', onClick: closeModal },
{
label: tr('btn_delete'),
cls: 'btn-danger',
onClick: function () {
delete state.medCounts[med.name];
p.medsList.splice(idx, 1);
saveAllState(false);
renderAll();
closeModal();
}
}
]);
}
}));
});
}
const notesList = document.getElementById('prof-notes-list');
notesList.innerHTML = '';
state.notes.forEach(function (note, idx) {
notesList.appendChild(el('div', { className: 'row-between' }, [
el('span', { textContent: '• ' + note }),
el('button', {
className: 'filter-chip',
textContent: '✕',
onclick: function () {
state.notes.splice(idx, 1);
saveAllState(false);
renderProfile();
}
})
]));
});
}
function renderAll() {
applyStaticTranslations();
applyTheme(state.profile.themeMode || 0);
const onb = document.getElementById('screen-onboarding');
const main = document.getElementById('main-content');
const nav = document.getElementById('bottom-nav');
if (!state.profile.isSetupDone) {
onb.classList.remove('hidden');
main.classList.add('hidden');
nav.classList.add('hidden');
return;
}
onb.classList.add('hidden');
main.classList.remove('hidden');
nav.classList.remove('hidden');
renderToday();
renderHistory();
renderGrowth();
renderProfile();
}
function openModal(title, bodyNodes, actions) {
document.getElementById('modal-title').textContent = title;
const bodyEl = document.getElementById('modal-body');
bodyEl.innerHTML = '';
bodyNodes.forEach(function (n) {
if (n) bodyEl.appendChild(n);
});
const actEl = document.getElementById('modal-actions');
actEl.innerHTML = '';
actions.forEach(function (a) {
actEl.appendChild(el('button', {
className: 'btn ' + (a.cls || 'btn-primary'),
textContent: a.label,
onclick: function () { a.onClick(); }
}));
});
document.getElementById('modal-backdrop').classList.remove('hidden');
}
function closeModal() {
document.getElementById('modal-backdrop').classList.add('hidden');
}
function buildPerFeedMedsBlock(selectedSet) {
const perFeed = (state.profile.medsList || new Array()).filter(function (m) { return m.isPerFeed; });
if (perFeed.length === 0) return null;
const wrap = el('div', { className: 'chip-wrap mt-6' });
perFeed.forEach(function (m) {
const chip = el('button', {
type: 'button',
className: 'filter-chip',
textContent: m.name,
onclick: function () {
if (selectedSet.has(m.name)) {
selectedSet.delete(m.name);
chip.classList.remove('active');
} else {
selectedSet.add(m.name);
chip.classList.add('active');
}
}
});
wrap.appendChild(chip);
});
return el('div', null, [
el('strong', { textContent: tr('meds_in_feed_prompt') }),
wrap
]);
}
function openBreastModal(side) {
const title = side === 'Левая' ? tr('breast_left') : tr('breast_right');
const selectedMeds = new Set();
const timeInp = el('input', {
type: 'text',
value: formatHHMM(Date.now()),
maxlength: '5',
inputmode: 'numeric',
oninput: function (e) { e.target.value = formatTimeMask(e.target.value); }
});
const minsInp = el('input', { type: 'number', value: '15', inputmode: 'numeric' });
openModal(title, [
el('button', {
type: 'button',
className: 'btn btn-primary btn-full',
textContent: tr('breast_start_timer'),
onclick: function () {
state.activeBreastSide = side;
state.activeBreastStart = Date.now();
saveAllState(false);
renderAll();
closeModal();
}
}),
el('hr', { className: 'divider-card' }),
el('div', { className: 'small-muted', textContent: tr('breast_or_manual') }),
makeField(tr('event_time_label'), timeInp),
makeField(tr('duration_min_label'), minsInp),
buildPerFeedMedsBlock(selectedMeds)
], [
{ label: tr('btn_cancel'), cls: 'btn-outline', onClick: closeModal },
{
label: tr('breast_btn_manual'),
cls: 'btn-primary',
onClick: function () {
const mins = parseInt(minsInp.value, 10) || 0;
if (mins > 0) {
const tObj = resolveEventTime(timeInp.value);
const given = Array.from(selectedMeds);
const det = Array.of(tr('duration_details', mins), given.length ? 'Препараты: ' + given.join(', ') : '').filter(Boolean).join(' • ');
addEvent(CAT_BREAST, title, det, tObj);
state.lastBreast = side;
given.forEach(function (m) { addEvent(CAT_MEDS, m, tr('meds_in_feed'), tObj); });
saveAllState(false);
renderAll();
}
closeModal();
}
}
]);
}
function openBottleModal() {
let bType = tr('bottle_milk');
const selectedMeds = new Set();
const timeInp = el('input', {
type: 'text',
value: formatHHMM(Date.now()),
maxlength: '5',
inputmode: 'numeric',
oninput: function (e) { e.target.value = formatTimeMask(e.target.value); }
});
const mlInp = el('input', { type: 'number', value: '90', inputmode: 'numeric' });
const btnM = el('button', { type: 'button', className: 'btn btn-purple flex-1', textContent: tr('bottle_milk_short') });
const btnF = el('button', { type: 'button', className: 'btn btn-outline flex-1', textContent: tr('bottle_formula') });
btnM.onclick = function () {
bType = tr('bottle_milk');
btnM.className = 'btn btn-purple flex-1';
btnF.className = 'btn btn-outline flex-1';
};
btnF.onclick = function () {
bType = tr('bottle_formula');
btnF.className = 'btn btn-primary flex-1';
btnM.className = 'btn btn-outline flex-1';
};
const presetsWrap = el('div', { className: 'chip-wrap' });
Array.of('60', '90', '100', '110', '150').forEach(function (p) {
presetsWrap.appendChild(el('button', {
type: 'button',
className: 'filter-chip',
textContent: p + ' ' + tr('unit_ml'),
onclick: function () { mlInp.value = p; }
}));
});
openModal(tr('btn_bottle'), [
makeField(tr('event_time_label'), timeInp),
el('div', { className: 'row-gap' }, [btnM, btnF]),
makeField(tr('bottle_volume_label'), mlInp),
presetsWrap,
buildPerFeedMedsBlock(selectedMeds)
], [
{ label: tr('btn_cancel'), cls: 'btn-outline', onClick: closeModal },
{
label: tr('btn_save'),
cls: 'btn-primary',
onClick: function () {
const ml = parseInt(mlInp.value, 10) || 0;
if (ml > 0) {
const tObj = resolveEventTime(timeInp.value);
const given = Array.from(selectedMeds);
const det = Array.of(tr('bottle_details'), given.length ? 'Препараты: ' + given.join(', ') : '').filter(Boolean).join(' • ');
addEvent(CAT_BOTTLE, bType + ': ' + ml + ' ' + tr('unit_ml'), det, tObj);
given.forEach(function (m) { addEvent(CAT_MEDS, m, tr('meds_in_feed'), tObj); });
}
closeModal();
}
}
]);
}
function openSolidModal() {
let unit = tr('unit_tsp');
let react = tr('react_ok');
const tspU = tr('unit_tsp');
const mlU = tr('unit_ml');
const timeInp = el('input', {
type: 'text',
value: formatHHMM(Date.now()),
maxlength: '5',
inputmode: 'numeric',
oninput: function (e) { e.target.value = formatTimeMask(e.target.value); }
});
const prodInp = el('input', { type: 'text' });
const amtInp = el('input', {
type: 'text',
placeholder: tr('solid_not_specified'),
inputmode: 'decimal',
oninput: function (e) { e.target.value = sanitizeDecimalInput(e.target.value); }
});
const btnTsp = el('button', { type: 'button', className: 'filter-chip active', textContent: tspU });
const btnMl = el('button', { type: 'button', className: 'filter-chip', textContent: mlU });
function syncUnitBtns() {
btnTsp.classList.toggle('active', unit === tspU);
btnMl.classList.toggle('active', unit === mlU);
}
btnTsp.onclick = function () { unit = tspU; syncUnitBtns(); };
btnMl.onclick = function () { unit = mlU; syncUnitBtns(); };
const rowSpoons = el('div', { className: 'row-gap-sm' });
Array.of({ l: '½ ' + tspU, v: '0.5' }, { l: '1 ' + tspU, v: '1' }, { l: '2 ' + tspU, v: '2' }).forEach(function (item) {
rowSpoons.appendChild(el('button', {
type: 'button',
className: 'filter-chip flex-1',
textContent: item.l,
onclick: function () { unit = tspU; amtInp.value = item.v; syncUnitBtns(); }
}));
});
const rowMls = el('div', { className: 'row-gap-sm' });
Array.of('10', '15', '20').forEach(function (v) {
rowMls.appendChild(el('button', {
type: 'button',
className: 'filter-chip flex-1',
textContent: v + ' ' + mlU,
onclick: function () { unit = mlU; amtInp.value = v; syncUnitBtns(); }
}));
});
const reactWrap = el('div', { className: 'chip-wrap mt-6' });
Array.of(tr('react_ok'), tr('react_rash'), tr('react_tummy'), tr('react_spitup')).forEach(function (r, idx) {
const rb = el('button', {
type: 'button',
className: 'filter-chip' + (idx === 0 ? ' active' : ''),
textContent: r,
onclick: function () {
react = r;
reactWrap.querySelectorAll('.filter-chip').forEach(function (x) { x.classList.toggle('active', x === rb); });
}
});
reactWrap.appendChild(rb);
});
openModal(tr('solid_dialog_title'), [
makeField(tr('event_time_label'), timeInp),
makeField(tr('solid_product'), prodInp),
el('div', { className: 'row-gap' }, [
makeField(tr('solid_amount_opt'), amtInp, 'flex-1'),
el('div', { className: 'stack-list' }, [btnTsp, btnMl])
]),
rowSpoons,
rowMls,
el('div', null, [el('strong', { textContent: tr('solid_reaction') }), reactWrap])
], [
{ label: tr('btn_cancel'), cls: 'btn-outline', onClick: closeModal },
{
label: tr('btn_save'),
cls: 'btn-primary',
onClick: function () {
const prod = prodInp.value.trim();
if (prod) {
const tObj = resolveEventTime(timeInp.value);
const fmtAmt = formatSolidAmountDisplay(amtInp.value, unit);
const titleText = fmtAmt ? tr('cat_solid') + ': ' + prod + ' (' + fmtAmt + ')' : tr('cat_solid') + ': ' + prod;
addEvent(CAT_SOLID, titleText, 'Реакция: ' + react, tObj);
}
closeModal();
}
}
]);
}
function openSimpleChoiceModal(title, choices, onConfirm) {
let selected = choices.at(0);
const timeInp = el('input', {
type: 'text',
value: formatHHMM(Date.now()),
maxlength: '5',
inputmode: 'numeric',
oninput: function (e) { e.target.value = formatTimeMask(e.target.value); }
});
const listWrap = el('div', { className: 'stack-list' });
choices.forEach(function (c, i) {
const cb = el('button', {
type: 'button',
className: 'filter-chip' + (i === 0 ? ' active' : ''),
textContent: c,
onclick: function () {
selected = c;
listWrap.querySelectorAll('.filter-chip').forEach(function (x) { x.classList.toggle('active', x === cb); });
}
});
listWrap.appendChild(cb);
});
openModal(title, [makeField(tr('event_time_label'), timeInp), listWrap], [
{ label: tr('btn_cancel'), cls: 'btn-outline', onClick: closeModal },
{
label: tr('btn_save'),
cls: 'btn-primary',
onClick: function () {
onConfirm(selected, resolveEventTime(timeInp.value));
closeModal();
}
}
]);
}
function openSleepModal() {
const h = new Date().getHours();
let sType = h >= 7 && h <= 20 ? tr('sleep_day') : tr('sleep_night');
const timeInp = el('input', {
type: 'text',
value: formatHHMM(Date.now()),
maxlength: '5',
inputmode: 'numeric',
oninput: function (e) { e.target.value = formatTimeMask(e.target.value); }
});
const minsInp = el('input', { type: 'number', value: '45', inputmode: 'numeric' });
const typeRow = el('div', { className: 'row-gap' });
Array.of(tr('sleep_day'), tr('sleep_night')).forEach(function (t) {
const tb = el('button', {
type: 'button',
className: 'filter-chip flex-1' + (sType === t ? ' active' : ''),
textContent: t,
onclick: function () {
sType = t;
typeRow.querySelectorAll('.filter-chip').forEach(function (x) { x.classList.toggle('active', x === tb); });
}
});
typeRow.appendChild(tb);
});
openModal(tr('sleep_dialog_title'), [
el('button', {
type: 'button',
className: 'btn btn-primary btn-full',
textContent: tr('sleep_start_timer'),
onclick: function () {
state.activeSleepStart = Date.now();
saveAllState(false);
renderAll();
closeModal();
}
}),
el('hr', { className: 'divider-card' }),
el('div', { className: 'small-muted', textContent: tr('sleep_or_manual') }),
typeRow,
makeField(tr('event_time_label'), timeInp),
makeField(tr('duration_min_label'), minsInp)
], [
{ label: tr('btn_cancel'), cls: 'btn-outline', onClick: closeModal },
{
label: tr('sleep_btn_manual'),
cls: 'btn-primary',
onClick: function () {
const m = parseInt(minsInp.value, 10) || 0;
if (m > 0) {
addEvent(CAT_SLEEP, tr('cat_sleep') + ': ' + sType, tr('duration_details', m), resolveEventTime(timeInp.value));
}
closeModal();
}
}
]);
}
function openEditEventModal(ev) {
const dateInp = el('input', {
type: 'text',
value: ev.date,
maxlength: '5',
inputmode: 'numeric',
oninput: function (e) { e.target.value = formatShortDateMask(e.target.value); }
});
const timeInp = el('input', {
type: 'text',
value: ev.time,
maxlength: '5',
inputmode: 'numeric',
oninput: function (e) { e.target.value = formatTimeMask(e.target.value); }
});
const titleInp = el('input', { type: 'text', value: ev.title });
const detInp = el('input', { type: 'text', value: ev.details || '' });
openModal(tr('edit_title', tr(normalizeCategoryKey(ev.category))), [
el('div', { className: 'row-gap' }, [
makeField(tr('date_short_label'), dateInp, 'flex-1'),
makeField(tr('time_short_label'), timeInp, 'flex-1')
]),
makeField(tr('title_label'), titleInp),
makeField(tr('note_label'), detInp)
], [
{
label: tr('btn_delete'),
cls: 'btn-danger',
onClick: function () {
state.events = state.events.filter(function (x) { return x.id !== ev.id; });
saveAllState(false);
renderAll();
closeModal();
}
},
{ label: tr('btn_cancel'), cls: 'btn-outline', onClick: closeModal },
{
label: tr('btn_save'),
cls: 'btn-primary',
onClick: function () {
const target = state.events.find(function (x) { return x.id === ev.id; }) || ev;
const res = resolveEditedDateTime(dateInp.value, timeInp.value, target.timestamp);
target.timestamp = res.timestamp;
target.time = res.timeStr;
target.date = formatDDMM(res.timestamp);
target.title = titleInp.value.trim() || target.title;
target.details = detInp.value.trim();
state.events.sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
saveAllState(false);
renderAll();
closeModal();
}
}
]);
}
function openGrowthModal(editIdx, parsedList) {
const isEdit = editIdx !== null && parsedList.at(editIdx);
const target = isEdit ? parsedList.at(editIdx) : null;
const todayStr = formatDDMM(Date.now()) + '.' + new Date().getFullYear();
const dateInp = el('input', {
type: 'text',
value: isEdit ? target.date : todayStr,
maxlength: '10',
inputmode: 'numeric',
oninput: function (e) { e.target.value = formatDateMask(e.target.value); }
});
const gramsInp = el('input', { type: 'number', value: isEdit ? String(target.grams) : '', inputmode: 'numeric' });
const heightInp = el('input', { type: 'number', value: isEdit && target.height !== '—' ? String(target.height) : '', inputmode: 'numeric' });
const actions = new Array();
if (isEdit) {
actions.push({
label: tr('btn_delete'),
cls: 'btn-danger',
onClick: function () {
parsedList.splice(editIdx, 1);
state.weights = parsedList.map(function (x) { return x.date + '|' + x.grams + '|' + x.height; });
saveAllState(false);
renderGrowth();
closeModal();
}
});
}
actions.push({ label: tr('btn_cancel'), cls: 'btn-outline', onClick: closeModal });
actions.push({
label: tr('btn_save'),
cls: 'btn-primary',
onClick: function () {
const dStr = dateInp.value.trim();
const g = parseInt(gramsInp.value, 10);
const h = heightInp.value.trim() || '—';
if (parseRuDate(dStr) && g > 0) {
if (isEdit) {
parsedList.splice(editIdx, 1, { date: dStr, grams: g, height: h });
} else {
parsedList.push({ date: dStr, grams: g, height: h });
}
state.weights = parsedList.map(function (x) { return x.date + '|' + x.grams + '|' + x.height; });
saveAllState(false);
renderGrowth();
closeModal();
}
}
});
openModal(isEdit ? tr('growth_edit_title') : tr('growth_new_title'), [
makeField(tr('growth_date_label'), dateInp),
makeField(tr('growth_grams_hint'), gramsInp),
makeField(tr('growth_height_opt'), heightInp)
], actions);
}
function bindEvents() {
document.getElementById('ob-birth').oninput = function (e) { e.target.value = formatDateMask(e.target.value); };
document.getElementById('prof-birth').oninput = function (e) { e.target.value = formatDateMask(e.target.value); };
document.getElementById('ob-premature').onchange = function (e) {
document.getElementById('ob-weeks-wrap').classList.toggle('hidden', !e.target.checked);
};
document.getElementById('prof-premature').onchange = function (e) {
document.getElementById('prof-weeks-wrap').classList.toggle('hidden', !e.target.checked);
};
document.getElementById('ob-submit').onclick = function () {
const name = document.getElementById('ob-name').value.trim();
const dateStr = document.getElementById('ob-birth').value.trim();
const parsed = parseRuDate(dateStr);
const errEl = document.getElementById('ob-error');
const now = new Date();
if (!name) {
errEl.textContent = tr('onboard_err_name');
errEl.classList.remove('hidden');
return;
}
if (!parsed) {
errEl.textContent = tr('onboard_err_date');
errEl.classList.remove('hidden');
return;
}
if (parsed > now) {
errEl.textContent = tr('onboard_err_future');
errEl.classList.remove('hidden');
return;
}
errEl.classList.add('hidden');
const isPrem = document.getElementById('ob-premature').checked;
const weeks = isPrem ? Math.min(37, Math.max(22, parseInt(document.getElementById('ob-weeks').value, 10) || 36)) : 40;
state.profile = {
isSetupDone: true,
name: name,
birthDateStr: dateStr,
isPremature: isPrem,
gestationWeeks: weeks,
themeMode: 0,
languageCode: state.lang,
medsList: new Array()
};
const wVal = document.getElementById('ob-weight').value.trim();
const hVal = document.getElementById('ob-height').value.trim() || '—';
if (wVal) state.weights = Array.of(dateStr + '|' + wVal + '|' + hVal);
saveAllState(false);
renderAll();
};
document.querySelectorAll('#bottom-nav .nav-item').forEach(function (btn) {
btn.onclick = function () {
const tab = btn.dataset.tab;
document.querySelectorAll('#bottom-nav .nav-item').forEach(function (x) { x.classList.toggle('active', x === btn); });
document.querySelectorAll('.tab-view').forEach(function (v) { v.classList.add('hidden'); });
document.getElementById('tab-' + tab).classList.remove('hidden');
if (tab === 'history') renderHistory();
if (tab === 'growth') renderGrowth();
};
});
function handleBreastClick(side) {
const lastB = getActualLastBreast();
if (lastB === side) {
const oppNom = side === 'Левая' ? 'Правая' : 'Левая';
const oppGen = side === 'Левая' ? tr('side_right_gen') : tr('side_left_gen');
const oppAcc = side === 'Левая' ? tr('side_right_acc') : tr('side_left_acc');
const curInst = side === 'Левая' ? tr('side_left_inst') : tr('side_right_inst');
openModal(tr('same_breast_title', side), [el('div', { textContent: tr('same_breast_body', oppGen, oppAcc, curInst) })], [
{
label: tr('btn_still_side', side),
cls: 'btn-outline',
onClick: function () { closeModal(); openBreastModal(side); }
},
{
label: tr('btn_choose_side', oppAcc),
cls: 'btn-primary',
onClick: function () { closeModal(); openBreastModal(oppNom); }
}
]);
} else {
openBreastModal(side);
}
}
document.getElementById('btn-left-breast').onclick = function () { handleBreastClick('Левая'); };
document.getElementById('btn-right-breast').onclick = function () { handleBreastClick('Правая'); };
document.getElementById('btn-bottle').onclick = openBottleModal;
document.getElementById('btn-solid').onclick = openSolidModal;
document.getElementById('btn-diaper').onclick = function () {
openSimpleChoiceModal(tr('diaper_dialog_title'), Array.of(tr('diaper_wet'), tr('diaper_dirty'), tr('diaper_both')), function (val, tObj) {
addEvent(CAT_DIAPER, tr('cat_diaper') + ': ' + val, tr('diaper_details'), tObj);
});
};
document.getElementById('btn-spitup').onclick = function () {
openSimpleChoiceModal(tr('spitup_dialog_title'), Array.of(tr('spitup_small'), tr('spitup_medium'), tr('spitup_large')), function (val, tObj) {
addEvent(CAT_SPITUP, tr('cat_spitup') + ': ' + val, tr('spitup_details'), tObj);
});
};
document.getElementById('btn-sleep').onclick = openSleepModal;
document.getElementById('btn-finish-breast').onclick = function () {
const sec = Math.floor((Date.now() - state.activeBreastStart) / 1000);
if (sec < 60) {
openModal(tr('short_timer_title'), [el('div', { textContent: tr('short_timer_body') })], [
{ label: tr('btn_cancel_record'), cls: 'btn-outline', onClick: function () { finishBreastTimer(false); closeModal(); } },
{ label: tr('btn_save_1m'), cls: 'btn-primary', onClick: function () { finishBreastTimer(true); closeModal(); } }
]);
} else {
finishBreastTimer(true);
}
};
document.getElementById('btn-finish-sleep').onclick = function () {
const sec = Math.floor((Date.now() - state.activeSleepStart) / 1000);
if (sec < 60) {
openModal(tr('short_timer_title'), [el('div', { textContent: tr('short_timer_body') })], [
{ label: tr('btn_cancel_record'), cls: 'btn-outline', onClick: function () { finishSleepTimer(false); closeModal(); } },
{ label: tr('btn_save_1m'), cls: 'btn-primary', onClick: function () { finishSleepTimer(true); closeModal(); } }
]);
} else {
finishSleepTimer(true);
}
};
document.querySelectorAll('#period-tabs .period-chip').forEach(function (btn) {
btn.onclick = function () {
state.periodIndex = Number(btn.dataset.period);
renderHistory();
};
});
document.getElementById('btn-6am-help').onclick = function () {
openModal(tr('help_6am_title'), [el('div', { style: 'white-space:pre-line', textContent: tr('help_6am_body') })], [
{ label: tr('btn_understood'), cls: 'btn-primary', onClick: closeModal }
]);
};
document.getElementById('btn-add-growth').onclick = function () {
openGrowthModal(null, parseGrowthEntries());
};
document.querySelectorAll('#theme-chips .filter-chip').forEach(function (btn) {
btn.onclick = function () {
state.profile.themeMode = Number(btn.dataset.theme);
saveAllState(false);
applyTheme(state.profile.themeMode);
};
});
document.getElementById('btn-add-med').onclick = function () {
let isPerFeed = false;
let times = 1;
const medInp = el('input', { type: 'text' });
const btnSched = el('button', { type: 'button', className: 'filter-chip active flex-1', textContent: tr('med_by_schedule') });
const btnFeed = el('button', { type: 'button', className: 'filter-chip flex-1', textContent: tr('meds_in_feed') });
const timesWrap = el('div', null, [el('strong', { textContent: tr('med_times_per_day_label') })]);
const timesRow = el('div', { className: 'row-gap mt-6' });
Array.of(1, 2, 3, 4).forEach(function (c) {
const tb = el('button', {
type: 'button',
className: 'filter-chip' + (c === 1 ? ' active' : ''),
textContent: tr('med_times_short', c),
onclick: function () {
times = c;
timesRow.querySelectorAll('.filter-chip').forEach(function (x) { x.classList.toggle('active', x === tb); });
}
});
timesRow.appendChild(tb);
});
timesWrap.appendChild(timesRow);
btnSched.onclick = function () {
isPerFeed = false;
btnSched.classList.add('active');
btnFeed.classList.remove('active');
timesWrap.classList.remove('hidden');
};
btnFeed.onclick = function () {
isPerFeed = true;
btnFeed.classList.add('active');
btnSched.classList.remove('active');
timesWrap.classList.add('hidden');
};
openModal(tr('med_dialog_new'), [
makeField(tr('title_label'), medInp),
el('div', null, [
el('strong', { textContent: tr('med_how_to_take') }),
el('div', { className: 'row-gap mt-6' }, [btnSched, btnFeed])
]),
timesWrap
], [
{ label: tr('btn_cancel'), cls: 'btn-outline', onClick: closeModal },
{
label: tr('btn_add_plain'),
cls: 'btn-primary',
onClick: function () {
const mName = medInp.value.trim();
if (mName) {
state.profile.medsList.push({
name: mName,
isPerFeed: isPerFeed,
timesPerDay: isPerFeed ? 1 : times,
reminderEnabled: false,
reminderHours: Array.of(10)
});
saveAllState(false);
renderAll();
}
closeModal();
}
}
]);
};
document.getElementById('btn-add-note').onclick = function () {
const inp = document.getElementById('prof-new-note');
const val = inp.value.trim();
if (val) {
state.notes.unshift(val);
inp.value = '';
saveAllState(false);
renderProfile();
}
};
    document.getElementById('btn-save-profile').onclick = function () {
      const p = state.profile;
      const dateStr = document.getElementById('prof-birth').value.trim();
      const parsed = parseRuDate(dateStr);
      const st = document.getElementById('prof-status');

      if (!parsed || parsed > new Date()) {
        st.style.color = 'var(--error)';
        st.textContent = !parsed ? tr('onboard_err_date') : tr('onboard_err_future');
        st.classList.remove('hidden');
        setTimeout(function () {
          st.classList.add('hidden');
          st.style.color = '';
        }, 3500);
        return;
      }

      p.name = document.getElementById('prof-name').value.trim() || tr('default_baby_name');
      p.birthDateStr = dateStr;
      p.isPremature = document.getElementById('prof-premature').checked;
      p.gestationWeeks = p.isPremature
        ? Math.min(37, Math.max(22, parseInt(document.getElementById('prof-weeks').value, 10) || 36))
        : 40;
      saveAllState(false);
      renderAll();

      st.style.color = '';
      st.textContent = tr('profile_saved_msg');
      st.classList.remove('hidden');
      setTimeout(function () { st.classList.add('hidden'); }, 3000);
    };
document.getElementById('btn-share-report').onclick = async function () {
const p = state.profile;
const bDate = parseRuDate(p.birthDateStr);
const actAge = calcActualAgeText(bDate);
const corr = p.isPremature ? ' (скорр. ' + p.gestationWeeks + ' нед.: ' + calcCorrectedAgeText(bDate, p.gestationWeeks) + ')' : '';
const firstW = state.weights.at(0) ? state.weights.at(0).split('|') : null;
const lastW = firstW ? firstW.at(1) + ' ' + tr('unit_grams') + ' (' + firstW.at(0) + ')' : tr('no_data');
const lines = Array.of(
tr('app_name') + ': ' + p.name,
tr('baby_age') + ': ' + actAge + corr,
tr('current_weight') + ': ' + lastW
);
if (state.notes.length > 0) {
lines.push('', tr('doctor_notes_title') + ':');
state.notes.forEach(function (n) { lines.push('• ' + n); });
}
lines.push('', tr('recent_events_title') + ':');
state.events.slice(0, 20).forEach(function (e) { lines.push('• ' + e.date + ' ' + e.time + ' — ' + e.title + ' (' + (e.details || '') + ')'); });
const text = lines.join('\n');
if (navigator.share) {
try {
await navigator.share({ title: tr('app_name'), text: text });
return;
} catch (e) {}
}
if (navigator.clipboard) {
try {
await navigator.clipboard.writeText(text);
openModal(tr('send_doctor_report'), [el('div', { textContent: 'Сводка скопирована в буфер обмена — вставьте её в чат с врачом!' })], [
{ label: tr('btn_understood'), cls: 'btn-primary', onClick: closeModal }
]);
} catch (e) {}
}
};
document.getElementById('btn-autobackup').onclick = async function () {
const keys = (await idbGetAllKeys('backups')).sort().reverse();
if (keys.length === 0) {
openModal(tr('autobackup_title'), [
el('div', { textContent: tr('autobackup_desc') }),
el('div', { className: 'mt-8', style: 'color:var(--tertiary)', textContent: tr('autobackup_empty') })
], [{ label: tr('btn_close'), cls: 'btn-outline', onClick: closeModal }]);
return;
}
const listWrap = el('div', { className: 'stack-list mt-8' });
keys.forEach(function (k) {
listWrap.appendChild(el('button', {
type: 'button',
className: 'btn btn-purple btn-full',
textContent: tr('autobackup_restore_btn', k),
onclick: async function () {
const json = await idbGet('backups', k);
if (json && parseAndroidCompatibleJson(json)) {
await saveAllState(true);
renderAll();
const st = document.getElementById('prof-status');
st.textContent = tr('autobackup_restored_msg', k);
st.classList.remove('hidden');
}
closeModal();
}
}));
});
openModal(tr('autobackup_title'), [el('div', { textContent: tr('autobackup_desc') }), listWrap], [
{ label: tr('btn_close'), cls: 'btn-outline', onClick: closeModal }
]);
};
document.getElementById('btn-export-json').onclick = function () {
const blob = new Blob(Array.of(buildAndroidCompatibleJson()), { type: 'application/json' });
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
a.href = url;
a.download = 'malysh_backup_' + getTodayIso() + '.json';
document.body.appendChild(a);
a.click();
a.remove();
URL.revokeObjectURL(url);
const st = document.getElementById('prof-status');
st.textContent = tr('backup_saved_msg');
st.classList.remove('hidden');
};
document.getElementById('input-import-json').onchange = function (e) {
const file = e.target.files && e.target.files.item(0);
if (!file) return;
const reader = new FileReader();
reader.onload = async function () {
const st = document.getElementById('prof-status');
if (parseAndroidCompatibleJson(String(reader.result || ''))) {
await saveAllState(false);
renderAll();
st.textContent = tr('backup_restored_msg');
} else {
st.textContent = tr('backup_error_msg');
}
st.classList.remove('hidden');
};
reader.readAsText(file);
e.target.value = '';
};
document.getElementById('btn-about-app').onclick = function () {
openModal(tr('about_title'), [
el('div', { className: 'hero-card', style: 'margin-bottom:8px' }, [
el('div', { style: 'font-weight:700;font-size:16px', textContent: '🌙 ' + tr('app_name') }),
el('div', { className: 'hero-sub', textContent: tr('about_version') })
]),
el('div', { style: 'white-space:pre-line', textContent: tr('about_story') }),
el('div', { textContent: tr('about_bullet_1') }),
el('div', { textContent: tr('about_bullet_2') }),
el('div', { textContent: tr('about_bullet_3') }),
el('div', { textContent: tr('about_bullet_4') }),
el('div', { className: 'small-muted mt-6', textContent: tr('about_footer_care') + '\n' + tr('about_copyright') + '\nfirstyear.app@mail.ru' })
], [{ label: tr('btn_close'), cls: 'btn-primary', onClick: closeModal }]);
};
document.getElementById('modal-backdrop').onclick = function (e) {
if (e.target.id === 'modal-backdrop') closeModal();
};
}
async function init() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    }
    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onThemeChange = function () {
        if ((Number(state.profile.themeMode) || 0) === 0) applyTheme(0);
      };
      if (mq.addEventListener) mq.addEventListener('change', onThemeChange);
      else if (mq.addListener) mq.addListener(onThemeChange);
    }
    await loadAllState();
    bindEvents();
    renderAll();
    setInterval(function () {
      if (state.activeBreastSide || state.activeSleepStart > 0) updateClocks();
    }, 1000);
  }init();
})();