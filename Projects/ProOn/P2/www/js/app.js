(async function () {
'use strict';
var $ = function (s, r) { return (r || document).querySelector(s); };
var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
var K = 'kwh.';
var store = {
  get: function (k, d) { try { var v = localStorage.getItem(K + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: function (k, v) { try { localStorage.setItem(K + k, JSON.stringify(v)); } catch (e) {} }
};
var getJSON = async function (p) { var r = await fetch(p); if (!r.ok) throw new Error(p); return r.json(); };
var pad = function (n) { return String(n).padStart(2, '0'); };
var todayKey = function () { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

var cfg, wcodes;
try { cfg = await getJSON('data/config.json'); wcodes = await getJSON('data/weather-codes.json'); }
catch (e) { document.body.innerHTML = '<p style="padding:24px;color:#fff;font-size:1.1rem">فائلیں لوڈ نہیں ہوئیں۔ ایپ کو ویب ایڈریس (https) سے کھولیں، فون کی فائلوں سے نہیں۔</p>'; return; }

var S = { loc: store.get('loc', cfg.defaultLocation), prayer: null, hijri: null, weather: null, wxErr: false, route: 'home' };
var pref = function () {
  return { theme: store.get('theme', 'emerald'), fs: store.get('fs', 1), adj: store.get('adj', 0),
           method: store.get('method', cfg.prayer.method), school: store.get('school', cfg.prayer.school) };
};
function applyPref() {
  var p = pref(); document.body.dataset.theme = p.theme; document.documentElement.style.setProperty('--fs', p.fs);
}
function toast(m) { var t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(function () { t.classList.remove('on'); }, 2200); }

// ---------- IndexedDB (voice sample) ----------
function idb() { return new Promise(function (res, rej) { var r = indexedDB.open('kwh', 1); r.onupgradeneeded = function () { r.result.createObjectStore('kv'); }; r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
async function idbGet(k) { try { var d = await idb(); return await new Promise(function (res) { var q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = function () { res(q.result || null); }; q.onerror = function () { res(null); }; }); } catch (e) { return null; } }
async function idbSet(k, v) { try { var d = await idb(); return await new Promise(function (res) { var t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = function () { res(true); }; t.onerror = function () { res(false); }; }); } catch (e) { return false; } }
async function idbDel(k) { try { var d = await idb(); return await new Promise(function (res) { var t = d.transaction('kv', 'readwrite'); t.objectStore('kv').delete(k); t.oncomplete = function () { res(true); }; t.onerror = function () { res(false); }; }); } catch (e) { return false; } }

// ---------- data loaders ----------
var PN = [['Fajr', 'فجر'], ['Dhuhr', 'ظہر'], ['Asr', 'عصر'], ['Maghrib', 'مغرب'], ['Isha', 'عشاء']];
var mins = function (s) { var a = s.split(' ')[0].split(':'); return +a[0] * 60 + +a[1]; };
function nextPrayer() {
  if (!S.prayer) return null;
  var n = new Date(), cur = n.getHours() * 60 + n.getMinutes() + n.getSeconds() / 60;
  for (var i = 0; i < PN.length; i++) { var m = mins(S.prayer[PN[i][0]]); if (m > cur) return { k: PN[i][0], u: PN[i][1], inMin: m - cur }; }
  return { k: 'Fajr', u: 'فجر', inMin: mins(S.prayer.Fajr) + 1440 - cur };
}
async function loadPrayer() {
  try {
    var n = new Date(), p = pref();
    var ds = pad(n.getDate()) + '-' + pad(n.getMonth() + 1) + '-' + n.getFullYear();
    var r = await getJSON('https://api.aladhan.com/v1/timings/' + ds + '?latitude=' + S.loc.latitude + '&longitude=' + S.loc.longitude + '&method=' + p.method + '&school=' + p.school);
    S.prayer = r.data.timings;
    var a = new Date(n.getFullYear(), n.getMonth(), n.getDate() + p.adj);
    var h = await getJSON('https://api.aladhan.com/v1/gToH/' + pad(a.getDate()) + '-' + pad(a.getMonth() + 1) + '-' + a.getFullYear());
    S.hijri = h.data.hijri;
  } catch (e) {}
  if (['home', 'prayer', 'calendar'].indexOf(S.route) > -1) go(S.route, true);
}
async function loadWeather() {
  try {
    var u = 'https://api.open-meteo.com/v1/forecast?latitude=' + S.loc.latitude + '&longitude=' + S.loc.longitude +
      '&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1' +
      (cfg.weather.units === 'fahrenheit' ? '&temperature_unit=fahrenheit' : '');
    S.weather = await getJSON(u); S.wxErr = false;
  } catch (e) { S.wxErr = true; }
  if (S.route === 'home') go('home', true);
}
function getLocation() {
  return new Promise(function (res) {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(
      function (p) { res({ name: 'آپ کا مقام', latitude: p.coords.latitude, longitude: p.coords.longitude }); },
      function () { res(null); }, { timeout: 7000, maximumAge: 600000 });
  });
}
async function refreshLocation(manual) {
  var l = await getLocation();
  if (l) { S.loc = l; store.set('loc', l); if (manual) toast('مقام اپ ڈیٹ ہو گیا'); loadPrayer(); loadWeather(); }
  else if (manual) toast('مقام نہیں ملا، اجازت چیک کریں');
}

// ---------- share card (HAITech mark is a text placeholder for now) ----------
async function shareCard(title, body) {
  var c = document.createElement('canvas'); c.width = 1080; c.height = 1080; var x = c.getContext('2d');
  var g = x.createLinearGradient(0, 0, 1080, 1080); g.addColorStop(0, '#14473a'); g.addColorStop(1, '#0b1f1a'); x.fillStyle = g; x.fillRect(0, 0, 1080, 1080);
  x.strokeStyle = '#d4af37'; x.lineWidth = 6; x.strokeRect(36, 36, 1008, 1008);
  x.direction = 'rtl'; x.textAlign = 'center';
  x.fillStyle = '#d4af37'; x.font = 'bold 56px "Noto Naskh Arabic",serif'; x.fillText(title, 540, 170);
  x.fillStyle = '#f4f1e6'; x.font = '48px "Noto Naskh Arabic",serif';
  var words = body.split(' '), line = '', y = 380;
  words.forEach(function (w) { var t = line ? line + ' ' + w : w; if (x.measureText(t).width > 860 && line) { x.fillText(line, 540, y); y += 84; line = w; } else line = t; });
  if (line) x.fillText(line, 540, y);
  x.direction = 'ltr'; x.fillStyle = '#d4af37'; x.font = 'bold 46px Georgia,serif'; x.fillText('HAITech', 540, 975);
  x.fillStyle = 'rgba(244,241,230,.6)'; x.font = '28px system-ui,sans-serif'; x.fillText('KW-Hidaya · test build', 540, 1020);
  var blob = await new Promise(function (r) { c.toBlob(r, 'image/png'); });
  if (!blob) return toast('تصویر نہیں بن سکی');
  var f = new File([blob], 'kw-hidaya.png', { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: title }); } catch (e) {} return; }
  var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'kw-hidaya.png'; a.click(); toast('تصویر ڈاؤن لوڈ ہو گئی');
}

// ---------- helpers for screens ----------
function prayerList() {
  if (!S.prayer) return '<p class="muted">اوقات لوڈ ہو رہے ہیں… (انٹرنیٹ چیک کریں)</p>';
  var np = nextPrayer();
  return '<ul class="pl">' + PN.map(function (p) { return '<li class="' + (np && np.k === p[0] ? 'on' : '') + '"><span>' + p[1] + '</span><span dir="ltr">' + S.prayer[p[0]].split(' ')[0] + '</span></li>'; }).join('') + '</ul>';
}
function weatherCard() {
  var body;
  if (S.weather) {
    var c = S.weather.current, d = S.weather.daily, w = wcodes[c.weather_code] || ['—', 'Unknown', '🌡️'];
    var u = cfg.weather.units === 'fahrenheit' ? '°F' : '°C';
    body = '<div class="wx"><span class="big">' + w[2] + '</span><div><div class="t" dir="ltr">' + Math.round(c.temperature_2m) + u + '</div><div>' + w[0] + '</div></div></div>' +
      '<div class="wxm"><span dir="ltr">⬆️ ' + Math.round(d.temperature_2m_max[0]) + u + '</span><span dir="ltr">⬇️ ' + Math.round(d.temperature_2m_min[0]) + u + '</span><span>💧 ' + c.relative_humidity_2m + '%</span><span dir="ltr">💨 ' + c.wind_speed_10m + ' km/h</span></div>';
  } else body = '<p class="muted">' + (S.wxErr ? 'موسم دستیاب نہیں (انٹرنیٹ چیک کریں)' : 'لوڈ ہو رہا ہے…') + '</p>';
  return '<section class="card glass"><h2>موسم <small>Weather</small></h2>' + body + '</section>';
}
function sel(key, label, list) {
  var cur = store.get('opt.' + key, 0);
  return '<label class="field"><span>' + label + '</span><select data-opt="' + key + '">' + list.map(function (v, i) { return '<option value="' + i + '"' + (i === cur ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('') + '</select></label>';
}
function soon(ic, ur, desc, extra) {
  return { t: ur, html: function () { return '<section class="card glass center"><div class="bigic">' + ic + '</div><h2>' + ur + '</h2><p class="muted">' + desc + '</p><span class="chip">جلد</span></section>' + (extra || ''); } };
}
function prayChecks() { return store.get('pray.' + todayKey(), [false, false, false, false, false]); }
function lovedCard(L, locked) {
  var cnt = store.get('cnt.' + L.id, { a: 0, b: 0 }), hay = L.kind === 'hayat';
  return '<section class="card glass q ' + (hay ? 'green' : '') + '"><span class="chip">' + (locked ? '🔒 ' : '') + (hay ? 'دعائے صحت و عافیت' : 'ایصالِ ثواب') + '</span>' +
    '<div class="nm">' + esc(L.name) + '</div>' + (L.dua ? '<p class="muted">' + esc(L.dua) + '</p>' : '') +
    '<div class="row"><span class="muted">' + (hay ? 'دعائیں' : 'فاتحہ') + ': <b>' + cnt.a + '</b>' + (hay ? '' : ' · درود: <b>' + cnt.b + '</b>') + '</span>' +
    '<span>' + (hay ? '<button class="btn sm" data-act="count" data-id="' + L.id + '" data-k="a">🤲 +1 آمین</button>'
      : '<button class="btn sm" data-act="count" data-id="' + L.id + '" data-k="a">+1 فاتحہ</button> <button class="btn ghost sm" data-act="count" data-id="' + L.id + '" data-k="b">+10 درود</button>') + '</span></div>' +
    (locked ? '' : '<div style="margin-top:8px"><button class="btn ghost sm" data-act="del-loved" data-id="' + L.id + '">حذف</button></div>') + '</section>';
}
function qiblaInfo() {
  var r = Math.PI / 180, a = S.loc.latitude * r, b = 21.4225 * r, dl = (39.8262 - S.loc.longitude) * r;
  var br = (Math.atan2(Math.sin(dl) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(dl)) / r + 360) % 360;
  var dp = (21.4225 - S.loc.latitude) * r, h = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(a) * Math.cos(b) * Math.sin(dl / 2) * Math.sin(dl / 2);
  return { bearing: br, km: 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) };
}

// ---------- screens ----------
var R = {};
R.home = { t: 'KW-Hidaya', html: function () {
  var h = S.hijri, mods = cfg.modules.filter(function (m) { return m.id !== 'home' && m.id !== 'settings'; }), d = cfg.daily, pc = prayChecks();
  var done = pc.filter(Boolean).length;
  return '<section class="card glass hero"><div class="hijri">' + (h ? h.day + ' ' + esc(h.month.ar) + ' ' + h.year + ' ھ' : '—') + '</div>' +
    '<div class="muted">' + new Date().toLocaleDateString('ur-PK', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) + '</div>' +
    '<div class="clock" id="clock" dir="ltr">--:--:--</div><div class="muted">📍 ' + esc(S.loc.name) + '</div></section>' +
    '<section class="card glass"><h2>اگلی نماز</h2><div class="next"><b id="npName">—</b><span id="npCount" dir="ltr">--:--:--</span></div>' + prayerList() + '</section>' +
    weatherCard() +
    '<section class="card glass"><h2>آج کی آیت</h2><p class="muted">' + esc(d.ayahNote) + '</p></section>' +
    '<section class="card glass"><h2>آج کی حدیث</h2><p>' + esc(d.hadith.ur) + '</p><div class="row"><span class="muted">(' + esc(d.hadith.src) + ')</span>' +
    '<button class="btn ghost sm" data-act="share" data-t="آج کی حدیث" data-b="' + esc(d.hadith.ur + ' (' + d.hadith.src + ')') + '">شیئر</button></div></section>' +
    '<section class="card glass"><h2>آج کا قول</h2><p>' + esc(d.qaul) + '</p><button class="btn ghost sm" data-act="share" data-t="آج کا قول" data-b="' + esc(d.qaul) + '">شیئر</button></section>' +
    '<section class="card glass"><div class="row"><h2>5 وقت نماز حاضری</h2><b>' + done * 20 + '%</b></div><div class="bar"><div style="width:' + done * 20 + '%"></div></div>' +
    PN.map(function (p, i) { return '<button class="chk ' + (pc[i] ? 'on' : '') + '" data-act="pray" data-i="' + i + '"><i>' + (pc[i] ? '✓' : '') + '</i>' + p[1] + ' (فرض)</button>'; }).join('') + '</section>' +
    '<div class="tiles">' + mods.map(function (m) { return '<button class="tile ' + (m.live ? '' : 'soon') + '" data-go="' + m.id + '"><b>' + m.ic + '</b><span>' + m.ur + '</span>' + (m.live ? '' : '<em class="chip">جلد</em>') + '</button>'; }).join('') + '</div>';
} };
R.prayer = { t: 'نماز کے اوقات', html: function () {
  var p = pref(), M = { 1: 'University of Islamic Sciences, Karachi', 2: 'ISNA', 3: 'Muslim World League', 4: 'Umm al-Qura, Makkah', 5: 'Egyptian General Authority' };
  return '<section class="card glass"><h2>آج کے اوقات</h2><div class="next"><b id="npName">—</b><span id="npCount" dir="ltr">--:--:--</span></div>' + prayerList() + '</section>' +
    '<section class="card glass"><h2>حساب کا طریقہ</h2><label class="field"><span>Method</span><select data-pref="method">' +
    Object.keys(M).map(function (k) { return '<option value="' + k + '"' + (+k === +p.method ? ' selected' : '') + '>' + M[k] + '</option>'; }).join('') + '</select></label>' +
    '<label class="field"><span>عصر</span><select data-pref="school"><option value="0"' + (+p.school === 0 ? ' selected' : '') + '>شافعی</option><option value="1"' + (+p.school === 1 ? ' selected' : '') + '>حنفی</option></select></label></section>';
} };
R.quran = { t: 'قرآن و تفسیر', html: function () {
  var o = cfg.quranOptions;
  return '<section class="card glass"><h2>قرآن مجید</h2>' + sel('layout', 'مصحف', o.layouts) + sel('trans', 'اردو / انگریزی ترجمہ', o.translations) +
    sel('tafsir', 'تفسیر', o.tafsirs) + sel('qari', 'قاری', o.qaris) + '</section>' +
    '<section class="card glass center"><div class="bigic">📖</div><p class="muted">تاج کمپنی کے 16 لائن مصحف کا ڈیٹا QUL سے جوڑا جائے گا۔ آیت پر ٹیپ سے ترجمہ اور ترجمے پر ٹیپ سے تفسیر کھلے گی۔ ترجمے، تفسیر اور قاری ایک سے زیادہ ہوں گے۔</p><span class="chip">جلد</span></section>';
} };
R.hadith = soon('📜', 'حدیث', 'حدیث کی کتب یہاں آئیں گی۔ حدیث پر ٹیپ سے ترجمہ اور تشریح کھلے گی۔');
R.azkar = { t: 'ذکر و اذکار', html: function () {
  var k = 'azk.' + todayKey(), st = store.get(k, []);
  return '<section class="card glass"><h2>صبح و شام اور سونے کے اذکار</h2>' +
    cfg.azkar.map(function (a, i) { var on = st.indexOf(i) > -1; return '<button class="chk ' + (on ? 'on' : '') + '" data-act="azk" data-i="' + i + '"><i>' + (on ? '✓' : '') + '</i>' + esc(a) + '</button>'; }).join('') + '</section>';
} };
R.tasbih = { t: 'تسبیح', html: function () {
  var s = store.get('tasbih', { n: 0, goal: 33 });
  return '<section class="card glass center"><h2>ڈیجیٹل تسبیح</h2><div class="muted">ہدف: <b id="tg">' + s.goal + '</b></div>' +
    '<button class="tas" data-act="tas" id="tn">' + s.n + '</button>' +
    '<div class="row" style="justify-content:center"><button class="btn ghost sm" data-act="tgoal" data-g="33">33</button><button class="btn ghost sm" data-act="tgoal" data-g="99">99</button><button class="btn ghost sm" data-act="tgoal" data-g="100">100</button><button class="btn sm" data-act="treset">ری سیٹ</button></div></section>';
} };
R.qibla = { t: 'قبلہ', html: function () {
  var q = qiblaInfo();
  return '<section class="card glass center"><h2>قبلہ کی سمت</h2><div class="compass"><span class="n">N</span><div class="arrow" id="qarrow" style="transform:rotate(' + q.bearing.toFixed(1) + 'deg)">🕋</div></div>' +
    '<p>شمال سے <b dir="ltr">' + q.bearing.toFixed(1) + '°</b> · کعبہ تک <b dir="ltr">' + Math.round(q.km) + ' km</b></p>' +
    '<p class="muted">فون سیدھا پکڑ کر کمپاس آن کریں، تیر خود قبلہ کی طرف گھومے گا۔</p><button class="btn" data-act="compass">🧭 کمپاس آن کریں</button></section>';
} };
R.calendar = { t: 'کیلنڈر', html: function () {
  var h = S.hijri, p = pref();
  return '<section class="card glass center"><h2>ہجری تاریخ</h2><div class="hijri">' + (h ? h.day + ' ' + esc(h.month.ar) + ' ' + h.year + ' ھ' : '—') + '</div>' +
    '<p class="muted">عیسوی: ' + new Date().toLocaleDateString('ur-PK', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) + '</p>' +
    '<div class="row" style="justify-content:center"><button class="btn ghost sm" data-act="adj" data-d="-1">−1 دن</button><b dir="ltr">' + (p.adj > 0 ? '+' : '') + p.adj + '</b><button class="btn ghost sm" data-act="adj" data-d="1">+1 دن</button></div>' +
    '<p class="muted">چاند کے مطابق ہجری تاریخ ایک دن آگے پیچھے کرنے کے لیے۔</p></section>' +
    '<section class="card glass center"><h2>بکرمی کیلنڈر</h2><span class="chip">جلد</span></section>';
} };
R.isal = { t: 'ایصالِ ثواب و دعا', html: function () {
  var mine = store.get('loved', []);
  return cfg.lovedLocked.map(function (l) { return lovedCard(l, true); }).join('') +
    '<section class="card glass"><h2>اپنے پیاروں کے لیے</h2>' + (mine.length ? '' : '<p class="muted">ابھی کوئی نام شامل نہیں۔</p>') + '</section>' +
    mine.map(function (l) { return lovedCard(l, false); }).join('') +
    '<section class="card glass"><label class="field"><span>نام</span><input type="text" id="lname" placeholder="مثلاً: والد صاحب"></label>' +
    '<label class="field"><span>قسم</span><select id="lkind"><option value="marhoom">مرحوم (ایصالِ ثواب)</option><option value="hayat">حیات (دعائے صحت)</option></select></label>' +
    '<button class="btn" data-act="add-loved">شامل کریں</button></section>';
} };
R.voice = { t: 'وائس اسٹوڈیو', html: function () {
  return '<section class="card glass center"><h2>اپنی آواز کا سیمپل</h2><p class="muted">صرف ایک بار سیمپل ریکارڈ کریں۔ باقی تلاوت، درود اور اذکار تجوید کے ساتھ قاری کی ریکارڈنگ سے تیار ہوں گے۔</p>' +
    '<div class="wave" id="wave"><i></i><i></i><i></i><i></i><i></i></div>' +
    '<div class="row" style="justify-content:center"><button class="btn" id="recBtn" data-act="rec">🎙️ ریکارڈنگ شروع کریں</button><button class="btn ghost" id="saveBtn" data-act="vsave" disabled>Default بنائیں</button></div>' +
    '<audio id="player" controls style="width:100%;margin-top:12px;display:none"></audio><p class="muted" id="vstat">اسٹیٹس: ریکارڈنگ کے لیے تیار</p>' +
    '<p class="muted">آپ کی آواز صرف آپ کے فون میں محفوظ ہوتی ہے۔</p><button class="btn ghost sm" data-act="vdel">محفوظ سیمپل حذف کریں</button></section>';
}, after: async function () { if (await idbGet('voice')) $('#vstat').textContent = 'اسٹیٹس: آپ کی آواز کا سیمپل محفوظ ہے ✓'; } };
R.chat = { t: 'دینی چیٹ بوٹ', html: function () {
  return '<section class="card glass"><div class="msgs" id="msgs"><div class="msg b">السلام علیکم! یہاں دینی سوالات پوچھے جا سکیں گے۔ ابھی چیٹ بوٹ سرور سے نہیں جڑا۔</div></div>' +
    '<label class="field"><input type="text" id="cin" placeholder="اپنا سوال لکھیں…"></label><button class="btn" data-act="chat">بھیجیں</button></section>';
} };
R.library = soon('📚', 'لائبریری', 'حدیث، فقہ، سیرت اور تاریخ کی کتب۔');
R.media = soon('🎵', 'نعت، درود و ویڈیو', 'درود ابراہیمی، درود تاج اور منتخب نعتیں اپنی یا قاری کی آواز میں۔');
R.guide = { t: 'رہنمائی', html: function () {
  return '<section class="card glass"><h2>ایپ کا استعمال</h2><ol class="steps"><li>بائیں کنارے سے دائیں سوائپ کریں: پورا مینو کھلے گا۔</li><li>دائیں کنارے سے بائیں سوائپ کریں: فوری سیٹنگز (تھیم، فونٹ سائز، ہجری تاریخ) کھلیں گی۔</li><li>نیچے کی پٹی سے اہم حصوں پر جائیں۔</li><li>ڈیش بورڈ پر نماز حاضری کے خانے ٹک کریں۔</li><li>وائس اسٹوڈیو میں اپنی آواز کا سیمپل ریکارڈ کریں۔</li><li>کارڈ کے "شیئر" بٹن سے تصویر بھیجیں۔</li></ol></section>';
} };
R.settings = { t: 'سیٹنگز', html: function () {
  var p = pref();
  return '<section class="card glass"><h2>ظاہری شکل</h2>' + themeBtns() + '<div class="row"><span>فونٹ سائز</span><span><button class="btn ghost sm" data-act="fs" data-d="-0.1">A−</button> <button class="btn ghost sm" data-act="fs" data-d="0.1">A+</button></span></div></section>' +
    '<section class="card glass"><h2>مقام</h2><p class="muted">📍 ' + esc(S.loc.name) + '</p><button class="btn" data-act="loc">مقام دوبارہ حاصل کریں</button></section>' +
    '<section class="card glass"><h2>نماز اور کیلنڈر</h2><button class="btn ghost" data-go="prayer">نماز کا طریقہ</button> <button class="btn ghost" data-go="calendar">ہجری تاریخ ایڈجسٹ</button></section>' +
    '<section class="card glass"><h2>ڈیٹا</h2><button class="btn ghost" data-act="clear">ایپ کا مقامی ڈیٹا صاف کریں</button></section>';
} };
R.about = { t: 'HAITech کے بارے میں', html: function () {
  return '<section class="card glass center"><div class="bigic">🕌</div><h2>' + esc(cfg.app.name) + '</h2><p class="muted">' + esc(cfg.app.build) + '<br>' + esc(cfg.app.company) + '</p><p class="muted">ٹیسٹ ورژن، نام عارضی ہے۔</p></section>' +
    '<section class="card glass"><h2>شکریہ</h2><p class="muted">قرآن کا ڈیٹا جڑنے پر یہاں Quranic Universal Library (Tarteel) اور DigitalKhatt کا ذکر اور لائسنس (CC BY 4.0) کا لنک دیا جائے گا۔</p></section>';
} };
R.more = { t: 'مزید', html: function () {
  return '<div class="tiles">' + cfg.modules.filter(function (m) { return m.g !== 'main' || m.id === 'prayer' || m.id === 'hadith'; }).map(function (m) {
    return '<button class="tile ' + (m.live ? '' : 'soon') + '" data-go="' + m.id + '"><b>' + m.ic + '</b><span>' + m.ur + '</span>' + (m.live ? '' : '<em class="chip">جلد</em>') + '</button>'; }).join('') + '</div>';
} };

function themeBtns() {
  var cur = pref().theme;
  return '<div class="sw">' + [['emerald', '#14473a', 'زمرد'], ['royal', '#1b2d6b', 'شاہی'], ['sand', '#5b4630', 'ریتیلا']].map(function (t) {
    return '<button class="' + (cur === t[0] ? 'on' : '') + '" style="background:' + t[1] + '" data-act="theme" data-v="' + t[0] + '">' + t[2] + '</button>'; }).join('') + '</div>';
}

// ---------- router ----------
var view = $('#view');
function go(id, keep) {
  if (!R[id]) id = 'home';
  S.route = id;
  var top = keep ? view.scrollTop : 0;
  view.innerHTML = R[id].html();
  view.scrollTop = top;
  $('#title').textContent = R[id].t || 'KW-Hidaya';
  if (location.hash !== '#' + id) { try { history.replaceState(null, '', '#' + id); } catch (e) {} }
  drawNav(); drawLeft(); tick();
  if (R[id].after) R[id].after();
}
function drawNav() {
  $('#bottom').innerHTML = cfg.nav.map(function (id) {
    var m = id === 'more' ? { ic: '☰', ur: 'مینو' } : cfg.modules.filter(function (x) { return x.id === id; })[0];
    return '<button class="' + (S.route === id ? 'on' : '') + '" data-nav="' + id + '"><b>' + m.ic + '</b>' + m.ur + '</button>'; }).join('');
}
function drawLeft() {
  var html = '<div class="dh"><div style="font-size:2.4rem">🕌</div><h3>' + esc(cfg.app.name) + '</h3><span class="chip">TEST</span></div>';
  Object.keys(cfg.groups).forEach(function (g) {
    html += '<div class="dg">' + cfg.groups[g] + '</div>' + cfg.modules.filter(function (m) { return m.g === g; }).map(function (m) {
      return '<button class="dl ' + (S.route === m.id ? 'on' : '') + '" data-go="' + m.id + '"><b>' + m.ic + '</b>' + m.ur + (m.live ? '' : '<span class="chip">جلد</span>') + '</button>'; }).join('');
  });
  html += '<p class="muted center" style="margin-top:16px">HAITech Services</p>';
  $('#drawerL').innerHTML = html;
  $('#drawerR').innerHTML = '<div class="dh"><h3>فوری سیٹنگز</h3></div><div class="dg">تھیم</div>' + themeBtns() +
    '<div class="dg">فونٹ سائز</div><div class="row" style="margin-bottom:12px"><button class="btn ghost" data-act="fs" data-d="-0.1">A−</button><button class="btn ghost" data-act="fs" data-d="0.1">A+</button></div>' +
    '<div class="dg">ہجری تاریخ (دن)</div><div class="row" style="margin-bottom:12px"><button class="btn ghost" data-act="adj" data-d="-1">−1</button><b dir="ltr">' + (pref().adj > 0 ? '+' : '') + pref().adj + '</b><button class="btn ghost" data-act="adj" data-d="1">+1</button></div>' +
    '<button class="btn" style="width:100%;margin-bottom:8px" data-act="loc">📍 مقام اپ ڈیٹ</button><button class="btn ghost" style="width:100%" data-go="settings">تمام سیٹنگز</button>';
}

// ---------- drawers + swipe ----------
var openSide = null;
function setDrawer(s) { openSide = s; $('#drawerL').classList.toggle('open', s === 'L'); $('#drawerR').classList.toggle('open', s === 'R'); $('#scrim').classList.toggle('on', !!s); }
$('#btnL').onclick = function () { setDrawer(openSide === 'L' ? null : 'L'); };
$('#btnR').onclick = function () { setDrawer(openSide === 'R' ? null : 'R'); };
$('#scrim').onclick = function () { setDrawer(null); };
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setDrawer(null); });
(function () {
  var EDGE = 44, sx = 0, sy = 0, dx = 0, mode = null;
  document.addEventListener('touchstart', function (e) {
    var t = e.touches[0]; sx = t.clientX; sy = t.clientY; dx = 0;
    mode = openSide ? 'close' : (sx < EDGE ? 'L' : (sx > innerWidth - EDGE ? 'R' : null));
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (!mode) return; var t = e.touches[0]; dx = t.clientX - sx;
    if (Math.abs(t.clientY - sy) > Math.abs(dx) * 1.2 && Math.abs(t.clientY - sy) > 14) mode = null;
  }, { passive: true });
  document.addEventListener('touchend', function () {
    if (!mode) return;
    if (mode === 'L' && dx > 60) setDrawer('L');
    else if (mode === 'R' && dx < -60) setDrawer('R');
    else if (mode === 'close') { if (openSide === 'L' && dx < -60) setDrawer(null); if (openSide === 'R' && dx > 60) setDrawer(null); }
    mode = null;
  });
})();

// ---------- clock / countdown ----------
function tick() {
  var c = $('#clock'); if (c) c.textContent = new Date().toLocaleTimeString('en-GB');
  var np = nextPrayer(), a = $('#npName'), b = $('#npCount');
  if (a && np) a.textContent = np.u;
  if (b && np) { var s = Math.max(0, Math.round(np.inMin * 60)); b.textContent = pad(Math.floor(s / 3600)) + ':' + pad(Math.floor(s % 3600 / 60)) + ':' + pad(s % 60); }
}
setInterval(tick, 1000);

// ---------- voice recording ----------
var rec = { mr: null, chunks: [], blob: null };
async function recStart() {
  try {
    var st = await navigator.mediaDevices.getUserMedia({ audio: true });
    rec.chunks = []; rec.mr = new MediaRecorder(st);
    rec.mr.ondataavailable = function (e) { if (e.data.size) rec.chunks.push(e.data); };
    rec.mr.onstop = function () {
      st.getTracks().forEach(function (t) { t.stop(); });
      rec.blob = new Blob(rec.chunks, { type: rec.mr.mimeType || 'audio/webm' });
      var p = $('#player'); if (p) { p.src = URL.createObjectURL(rec.blob); p.style.display = 'block'; }
      var sb = $('#saveBtn'); if (sb) sb.disabled = false;
      var w = $('#wave'); if (w) w.classList.remove('rec');
      var rb = $('#recBtn'); if (rb) { rb.textContent = '🎙️ دوبارہ ریکارڈ کریں'; rb.dataset.act = 'rec'; }
      var vs = $('#vstat'); if (vs) vs.textContent = 'اسٹیٹس: ریکارڈنگ تیار، سن کر Default بنائیں';
    };
    rec.mr.start(); $('#wave').classList.add('rec'); var rb = $('#recBtn'); rb.textContent = '⏹ روکیں'; rb.dataset.act = 'recstop'; $('#vstat').textContent = 'اسٹیٹس: ریکارڈنگ جاری…';
  } catch (e) { toast('مائیکروفون کی اجازت نہیں ملی'); }
}

// ---------- compass ----------
var compassOn = false;
async function compassStart() {
  try { if (window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission) { var r = await DeviceOrientationEvent.requestPermission(); if (r !== 'granted') return toast('اجازت نہیں ملی'); } } catch (e) {}
  if (compassOn) return; compassOn = true;
  var h = function (e) {
    var hd = e.webkitCompassHeading != null ? e.webkitCompassHeading : (e.alpha != null ? 360 - e.alpha : null);
    var el = $('#qarrow'); if (hd == null || !el) return;
    el.style.transform = 'rotate(' + (qiblaInfo().bearing - hd).toFixed(1) + 'deg)';
  };
  window.addEventListener('deviceorientationabsolute', h, true); window.addEventListener('deviceorientation', h, true);
  toast('کمپاس آن ہو گیا');
}

// ---------- events ----------
document.addEventListener('click', async function (e) {
  var el = e.target.closest('[data-go],[data-nav],[data-act]'); if (!el) return;
  if (el.dataset.nav) { if (el.dataset.nav === 'more') { setDrawer('L'); } else go(el.dataset.nav); return; }
  if (el.dataset.go) { setDrawer(null); go(el.dataset.go); return; }
  var a = el.dataset.act, d = el.dataset;
  if (a === 'pray') { var k = 'pray.' + todayKey(), v = prayChecks(); v[+d.i] = !v[+d.i]; store.set(k, v); go(S.route, true); }
  else if (a === 'azk') { var k2 = 'azk.' + todayKey(), s = store.get(k2, []), ix = s.indexOf(+d.i); if (ix > -1) s.splice(ix, 1); else s.push(+d.i); store.set(k2, s); go(S.route, true); }
  else if (a === 'share') shareCard(d.t, d.b);
  else if (a === 'tas') { var t = store.get('tasbih', { n: 0, goal: 33 }); t.n++; store.set('tasbih', t); $('#tn').textContent = t.n; if (navigator.vibrate) navigator.vibrate(t.n % t.goal === 0 ? [80, 60, 80] : 12); if (t.n % t.goal === 0) toast('ہدف مکمل ✓'); }
  else if (a === 'tgoal') { var t2 = store.get('tasbih', { n: 0, goal: 33 }); t2.goal = +d.g; store.set('tasbih', t2); $('#tg').textContent = d.g; }
  else if (a === 'treset') { var t3 = store.get('tasbih', { n: 0, goal: 33 }); t3.n = 0; store.set('tasbih', t3); $('#tn').textContent = 0; }
  else if (a === 'compass') compassStart();
  else if (a === 'theme') { store.set('theme', d.v); applyPref(); go(S.route, true); }
  else if (a === 'fs') { var f = Math.min(1.4, Math.max(.8, +(pref().fs + parseFloat(d.d)).toFixed(2))); store.set('fs', f); applyPref(); }
  else if (a === 'adj') { var ad = Math.max(-2, Math.min(2, pref().adj + parseInt(d.d, 10))); store.set('adj', ad); loadPrayer(); drawLeft(); }
  else if (a === 'loc') refreshLocation(true);
  else if (a === 'clear') { try { Object.keys(localStorage).filter(function (k) { return k.indexOf(K) === 0; }).forEach(function (k) { localStorage.removeItem(k); }); } catch (x) {} await idbDel('voice'); applyPref(); toast('مقامی ڈیٹا صاف'); go('home'); }
  else if (a === 'count') { var key = 'cnt.' + d.id, c = store.get(key, { a: 0, b: 0 }); c[d.k] += d.k === 'b' ? 10 : 1; store.set(key, c); go(S.route, true); }
  else if (a === 'add-loved') { var nm = $('#lname').value.trim(); if (!nm) return toast('نام لکھیں'); var lv = store.get('loved', []); lv.push({ id: 'u' + Date.now(), name: nm, kind: $('#lkind').value }); store.set('loved', lv); go('isal'); }
  else if (a === 'del-loved') { store.set('loved', store.get('loved', []).filter(function (l) { return l.id !== d.id; })); go('isal'); }
  else if (a === 'rec') recStart();
  else if (a === 'recstop') { if (rec.mr && rec.mr.state === 'recording') rec.mr.stop(); }
  else if (a === 'vsave') { if (rec.blob && await idbSet('voice', rec.blob)) { $('#vstat').textContent = 'اسٹیٹس: Default سیمپل محفوظ ہو گیا ✓'; toast('محفوظ ہو گیا'); } else toast('محفوظ نہیں ہو سکا'); }
  else if (a === 'vdel') { await idbDel('voice'); $('#vstat').textContent = 'اسٹیٹس: سیمپل حذف ہو گیا'; toast('حذف ہو گیا'); }
  else if (a === 'chat') { var i = $('#cin'), q = i.value.trim(); if (!q) return; var m = $('#msgs'); m.insertAdjacentHTML('beforeend', '<div class="msg u">' + esc(q) + '</div><div class="msg b">چیٹ بوٹ ابھی سرور سے نہیں جڑا۔ جڑنے پر آپ کو جواب ملے گا۔</div>'); i.value = ''; }
});
document.addEventListener('change', function (e) {
  var t = e.target;
  if (t.dataset.opt) store.set('opt.' + t.dataset.opt, +t.value);
  if (t.dataset.pref) { store.set(t.dataset.pref, +t.value); loadPrayer(); }
});
window.addEventListener('hashchange', function () { var id = location.hash.slice(1); if (id && id !== S.route) go(id); });

// ---------- start ----------
applyPref();
drawLeft(); go(location.hash.slice(1) || 'home');
loadPrayer(); loadWeather();
if (!store.get('loc', null)) refreshLocation(false);
})();
