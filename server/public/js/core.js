/* SwasthLink shared client code: API, session, icons, charts, live stream, Bluetooth, offline queue. */
(function () {
  const SL = (window.SL = {});
  const LS = localStorage;
  SL.token = () => LS.sl_token || '';
  SL.user = () => { try { return JSON.parse(LS.sl_user || 'null'); } catch (e) { return null; } };
  SL.HOME = { asha: '/worker.html', doctor: '/doctor.html', admin: '/admin.html', patient: '/patient.html' };
  SL.signout = (expired) => { LS.removeItem('sl_token'); LS.removeItem('sl_user'); location.replace('/login.html' + (expired ? '?expired=1' : '')); };
  SL.guard = roles => {
    const u = SL.user();
    if (!SL.token() || !u) { location.replace('/login.html'); return null; }
    if (roles && !roles.includes(u.role)) { location.replace(SL.HOME[u.role] || '/login.html'); return null; }
    return u;
  };
  SL.api = async (path, o = {}) => {
    const r = await fetch(path, { method: o.method || (o.body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(SL.token() ? { authorization: 'Bearer ' + SL.token() } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && !o.quiet) { SL.signout(true); throw Object.assign(new Error('Session expired'), { status: 401 }); }
    if (!r.ok) throw Object.assign(new Error(j.error || 'Request failed'), { status: r.status });
    return j;
  };
  /* text helpers */
  SL.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  SL.init = n => (n || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  SL.lang = () => LS.sl_lang || 'en';
  SL.setLang = l => { LS.sl_lang = l; };
  SL.t = k => ((window.SL_I18N[SL.lang()] || {})[k]) || window.SL_I18N.en[k] || k;
  SL.danger = k => ((window.SL_DANGER[SL.lang()] || {})[k]) || window.SL_DANGER.en[k] || k;
  const rtf = () => new Intl.RelativeTimeFormat(SL.lang() === 'en' ? 'en' : SL.lang(), { numeric: 'auto', style: 'short' });
  SL.ago = t => { const s = (Date.now() - new Date(t)) / 1000; if (s < 45) return rtf().format(0, 'second'); if (s < 3300) return rtf().format(-Math.round(s / 60), 'minute'); if (s < 86400 * 1.5) return rtf().format(-Math.round(s / 3600), 'hour'); return rtf().format(-Math.round(s / 86400), 'day'); };
  SL.dt = t => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  SL.d = t => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  SL.LV = { URGENT: { c: '#C62828', bg: '#FDECEC' }, MONITOR: { c: '#B45309', bg: '#FEF3D8' }, ROUTINE: { c: '#15803D', bg: '#E6F4EA' }, RETAKE: { c: '#64748B', bg: '#EEF1F5' } };
  SL.RANK = { URGENT: 0, MONITOR: 1, RETAKE: 2, ROUTINE: 3 };
  /* icons (24px stroke set) + symptom pictograms */
  const I = {
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/>', plus: '<path d="M12 5v14M5 12h14"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2 .8 3.5 2.7 3.5 5.5"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r=".8"/><circle cx="3.5" cy="12" r=".8"/><circle cx="3.5" cy="18" r=".8"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.5-7 8-7s8 3 8 7"/>', bt: '<path d="M6.5 7.5l11 9-5.5 4.5V3l5.5 4.5-11 9"/>',
    check: '<path d="M4 12.5l5 5L20 6.5"/>', alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18.5v.01"/>',
    phone: '<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/>',
    pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>', temp: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/>', o2: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    out: '<path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    sync: '<path d="M20 11a8 8 0 0 0-14-4M4 4v4h4M4 13a8 8 0 0 0 14 4M20 20v-4h-4"/>', chev: '<path d="M9 5l7 7-7 7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
    pin: '<path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>', shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
    bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4z"/><path d="M10 21a2 2 0 0 0 4 0"/>', building: '<path d="M4 21V5l8-2v18M12 9h8v12M7 9h2M7 13h2M7 17h2M15 13h2M15 17h2"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>', copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>', doc: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/>',
    /* symptom pictograms */
    breathless: '<path d="M12 3v8"/><path d="M12 11c-1 3.5-3 6-6 6-2 0-3-1.5-3-3.5C3 9.500 6 6 9 5.500"/><path d="M12 11c1 3.5 3 6 6 6 2 0 3-1.5 3-3.5C21 9.500 18 6 15 5.500"/><path d="M5 21c2-1 3-1 4 0M15 21c2-1 3-1 4 0"/>',
    chest_pain: '<path d="M12 20s-8-4.5-8-10.5A4.500 4.500 0 0 1 12 7a4.500 4.500 0 0 1 8 2.500C20 15.500 12 20 12 20z"/><path d="M12 9.500l-2 3h4l-2 3"/>',
    convulsion: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>', unconscious: '<path d="M4 7h5L4 13h5M13 11h4l-4 5h4M17 4h3l-3 3.500h3"/>',
    bleeding_pregnancy: '<path d="M12 3s6 6.500 6 11a6 6 0 0 1-12 0c0-4.500 6-11 6-11z"/><path d="M12 17a2.500 2.500 0 0 1-2.500-2.500"/>',
    severe_headache_vision: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/>',
    severe_abdominal_pain: '<path d="M8 3c0 4-3.500 5-3.500 9.500 0 3 2 5 3.500 8.500h8c1.500-3.500 3.500-5.500 3.500-8.500C19.500 8 16 7 16 3"/><path d="M9 12c1.500 1 4.500 1 6 0M10 15.500c1 .7 3 .7 4 0"/>',
    cannot_drink_feed: '<path d="M6 4h12l-1.500 15a2 2 0 0 1-2 1.800h-5A2 2 0 0 1 7.500 19z"/><path d="M4 3l16 18"/>',
  };
  SL.icon = (n, size) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"${size ? ` style="width:${size}px;height:${size}px"` : ''}>${I[n] || ''}</svg>`;
  /* toast, sheet, beep */
  SL.toast = (msg, type) => {
    let box = document.getElementById('toasts'); if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
    const e = document.createElement('div'); e.className = 'toast ' + (type || ''); e.textContent = msg; box.appendChild(e); setTimeout(() => e.remove(), 5200);
  };
  SL.sheet = html => {
    const bg = document.createElement('div'); bg.className = 'sheet-bg'; bg.innerHTML = `<div class="sheet" role="dialog">${html}</div>`; document.body.appendChild(bg);
    const close = () => { bg.remove(); document.removeEventListener('keydown', esc); }, esc = e => e.key === 'Escape' && close();
    bg.addEventListener('mousedown', e => e.target === bg && close()); document.addEventListener('keydown', esc);
    return { el: bg.firstChild, close };
  };
  SL.beep = () => { try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(a.destination); o.start(); setTimeout(() => { o.frequency.value = 660; }, 160); setTimeout(() => { o.stop(); a.close(); }, 340); } catch (e) { /* no audio */ } };
  /* line chart: points [{at, v, level}] ; o {min,max,band:[lo,hi],unit,color,dec,label} */
  SL.chart = (el, pts, o) => {
    pts = pts.filter(p => p.v != null); if (!pts.length) { el.innerHTML = '<div class="empty xs">No readings yet</div>'; return; }
    const W = 640, H = 190, L = 38, R = 12, T = 12, B = 26, xs = pts.map(p => Date.parse(p.at)), x0 = Math.min(...xs), x1 = Math.max(...xs, x0 + 1);
    const X = t => L + (pts.length < 2 ? (W - L - R) / 2 : ((t - x0) / (x1 - x0)) * (W - L - R)), cl = v => Math.max(o.min, Math.min(o.max, v)), Y = v => T + (1 - (cl(v) - o.min) / (o.max - o.min)) * (H - T - B);
    let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${SL.esc(o.label)} trend" style="display:block">`;
    for (let i = 0; i <= 3; i++) { const v = o.min + ((o.max - o.min) * i) / 3, y = Y(v); s += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="#E8EDF3"/><text x="${L - 6}" y="${y + 4}" text-anchor="end" font-size="11" fill="#76849A">${Math.round(v * 10) / 10}</text>`; }
    if (o.band) s += `<rect x="${L}" width="${W - L - R}" y="${Y(o.band[1])}" height="${Y(o.band[0]) - Y(o.band[1])}" fill="#15803D" opacity=".09"/>`;
    s += `<polyline fill="none" stroke="${o.color}" stroke-width="2.4" stroke-linejoin="round" points="${pts.map(p => X(Date.parse(p.at)) + ',' + Y(p.v)).join(' ')}"/>`;
    pts.forEach(p => { const c = p.level && SL.LV[p.level] ? SL.LV[p.level].c : o.color; s += `<circle cx="${X(Date.parse(p.at))}" cy="${Y(p.v)}" r="4" fill="#fff" stroke="${c}" stroke-width="2.4"><title>${SL.esc(o.label)} ${p.v}${o.unit || ''} on ${SL.dt(p.at)}</title></circle>`; });
    s += `<text x="${L}" y="${H - 6}" font-size="11" fill="#76849A">${SL.d(x0)}</text><text x="${W - R}" y="${H - 6}" font-size="11" text-anchor="end" fill="#76849A">${SL.d(x1)}</text></svg>`;
    el.innerHTML = s;
  };
  SL.METRICS = [{ k: 'spo2', label: 'SpO2', unit: '%', color: '#0369A1', min: 85, max: 100, band: [96, 100] }, { k: 'pulse', label: 'Pulse', unit: ' bpm', color: '#B45309', min: 40, max: 140, band: [51, 90] }, { k: 'temp_c', label: 'Temperature', unit: ' C', color: '#7C3AED', min: 35, max: 40, band: [36.1, 38] }];
  /* live updates (doctor/admin) with automatic reconnect */
  SL.stream = on => { let es, t, dead = false; const open = () => { if (dead) return; es = new EventSource('/api/stream?token=' + encodeURIComponent(SL.token())); ['case', 'alert'].forEach(k => es.addEventListener(k, e => on(k, JSON.parse(e.data)))); es.onopen = () => on('open'); es.onerror = () => { on('error'); es.close(); t = setTimeout(open, 3000); }; }; open(); return () => { dead = true; clearTimeout(t); es && es.close(); }; };
  /* Bluetooth: connects to the SwasthLink device and delivers each reading. Needs Chrome/Edge (desktop) or Chrome on Android, over HTTPS or localhost. */
  const SVC = '6e400001-b5a3-f393-e0a9-e50e3c8e0001', CHR = '6e400001-b5a3-f393-e0a9-e50e3c8e0002';
  SL.ble = {
    dev: null, supported: () => !!navigator.bluetooth,
    async connect(onReading, onState) {
      if (!navigator.bluetooth) throw new Error('This browser has no Bluetooth support. Use Chrome on Android or on a laptop.');
      this.on = onReading; this.state = onState;
      this.dev = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'SwasthLink' }], optionalServices: [SVC] });
      this.dev.addEventListener('gattserverdisconnected', () => onState('disconnected'));
      await this.attach();
    },
    async attach() {
      const srv = await this.dev.gatt.connect(), ch = await (await srv.getPrimaryService(SVC)).getCharacteristic(CHR); await ch.startNotifications();
      let buf = ''; ch.addEventListener('characteristicvaluechanged', e => { buf += new TextDecoder().decode(e.target.value); let i, j; while ((i = buf.indexOf('{')) >= 0 && (j = buf.indexOf('}', i)) >= 0) { const raw = buf.slice(i, j + 1); buf = buf.slice(j + 1); try { this.on(JSON.parse(raw)); } catch (x) { /* partial packet */ } } });
      this.state('connected', this.dev.name);
    },
    async reconnect() { if (this.dev) await this.attach(); }, disconnect() { if (this.dev && this.dev.gatt.connected) this.dev.gatt.disconnect(); },
  };
  /* offline queue: cases are saved on the phone and sent when the network returns; case_id makes retries safe */
  SL.queue = {
    get: () => { try { return JSON.parse(LS.sl_queue || '[]'); } catch (e) { return []; } }, set: q => { LS.sl_queue = JSON.stringify(q); },
    add(c) { const q = this.get(); q.push(c); this.set(q); },
    async flush() {
      const q = this.get(), left = [], sent = []; let auth = true; if (!q.length || !navigator.onLine) return { sent, left: q.length, auth };
      for (const c of q) { try { const r = await fetch('/api/cases', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + SL.token() }, body: JSON.stringify(c) }); if (r.status === 401) { auth = false; left.push(c); } else if (r.ok) sent.push(c.case_id); else if (r.status >= 500) left.push(c); } catch (e) { left.push(c); } }
      this.set(left); return { sent, left: left.length, auth };
    },
  };
  SL.cache = { get: (k, d) => { try { return JSON.parse(LS['slc_' + k] || 'null') ?? d; } catch (e) { return d; } }, set: (k, v) => { LS['slc_' + k] = JSON.stringify(v); } };
})();
