(async function () {
  const $ = id => document.getElementById(id);
  const get = async p => (await fetch(p)).json();
  const cfg = await get('data/config.json');
  const wcodes = await get('data/weather-codes.json');

  document.title = cfg.app.name + ' (TEST)';
  $('appName').textContent = cfg.app.name;

  // theme
  const saved = (() => { try { return localStorage.getItem('theme'); } catch { return null; } })();
  if (saved) { document.body.dataset.theme = saved; $('theme').value = saved; }
  $('theme').onchange = e => {
    document.body.dataset.theme = e.target.value;
    try { localStorage.setItem('theme', e.target.value); } catch {}
  };

  // tiles
  $('tiles').innerHTML = cfg.dashboardTiles.map(t =>
    `<div class="tile ${t.status}"><b>${t.ur}</b><small>${t.en}${t.status === 'planned' ? ' · soon' : ''}</small></div>`).join('');

  // location: device GPS, else default from config.json
  function getLocation() {
    return new Promise(res => {
      const d = cfg.defaultLocation;
      if (!navigator.geolocation) return res({ ...d });
      navigator.geolocation.getCurrentPosition(
        p => res({ name: 'آپ کا مقام', latitude: p.coords.latitude, longitude: p.coords.longitude }),
        () => res({ ...d }), { timeout: 6000, maximumAge: 600000 });
    });
  }
  const loc = await getLocation();
  $('place').textContent = '📍 ' + loc.name;

  // ---- WEATHER (Open-Meteo, no API key) ----
  async function loadWeather() {
    try {
      const u = `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}` +
        `&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code` +
        `&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1` +
        (cfg.weather.units === 'fahrenheit' ? '&temperature_unit=fahrenheit' : '');
      const w = await get(u);
      const c = w.current, code = wcodes[c.weather_code] || ['—', 'Unknown', '🌡️'];
      const unit = cfg.weather.units === 'fahrenheit' ? '°F' : '°C';
      $('weatherBody').innerHTML = `
        <div class="wx"><span class="big">${code[2]}</span>
          <div><div class="t">${Math.round(c.temperature_2m)}${unit}</div><div>${code[0]} · ${code[1]}</div></div></div>
        <div class="wx-meta">
          <span>⬆️ ${Math.round(w.daily.temperature_2m_max[0])}${unit}</span>
          <span>⬇️ ${Math.round(w.daily.temperature_2m_min[0])}${unit}</span>
          <span>💧 ${c.relative_humidity_2m}%</span>
          <span>💨 ${c.wind_speed_10m} km/h</span>
        </div>`;
    } catch (e) {
      $('weatherBody').textContent = 'موسم کی معلومات دستیاب نہیں (انٹرنیٹ چیک کریں)';
    }
  }

  // ---- PRAYER TIMES + HIJRI (Aladhan) ----
  const NAMES = { Fajr: 'فجر', Dhuhr: 'ظہر', Asr: 'عصر', Maghrib: 'مغرب', Isha: 'عشاء' };
  async function loadPrayer() {
    try {
      const now = new Date();
      const ds = `${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()}`;
      const r = await get(`https://api.aladhan.com/v1/timings/${ds}?latitude=${loc.latitude}&longitude=${loc.longitude}` +
        `&method=${cfg.prayer.method}&school=${cfg.prayer.school}`);
      const t = r.data.timings, h = r.data.date.hijri;
      $('hijri').textContent = `${h.day} ${h.month.en} ${h.year} ھ`;
      $('gregorian').textContent = now.toLocaleDateString('ur-PK', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
      const mins = s => { const [a, b] = s.split(' ')[0].split(':').map(Number); return a * 60 + b; };
      const cur = now.getHours() * 60 + now.getMinutes();
      let next = null;
      const keys = Object.keys(NAMES);
      for (const k of keys) if (mins(t[k]) > cur) { next = k; break; }
      $('prayerList').innerHTML = keys.map(k =>
        `<li class="${k === next ? 'on' : ''}"><span>${NAMES[k]}</span><span dir="ltr">${t[k].split(' ')[0]}</span></li>`).join('');
      $('nextPrayer').textContent = next ? `اگلی نماز: ${NAMES[next]} — ${t[next].split(' ')[0]}` : 'اگلی نماز: فجر (کل)';
    } catch (e) {
      $('nextPrayer').textContent = 'اوقات دستیاب نہیں (انٹرنیٹ چیک کریں)';
    }
  }

  loadWeather(); loadPrayer();
  setInterval(loadWeather, cfg.weather.refreshMinutes * 60000);
})();
