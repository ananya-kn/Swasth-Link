// SwasthLink server, phase 1: accounts + roles + database + cases + escalation + live stream.
// Roles: asha (registers patients, sends cases) | doctor (PHC: reviews cases, approves ASHAs) | patient (own readings) | admin (PHCs, approves doctors).
// Run: npm install && npm start    Env: PORT, JWT_SECRET, MONGODB_URI, DATA_DIR, ADMIN_PHONE, ADMIN_PASSWORD, ESC_SCALE, ESC_STEPS, ALERT_WEBHOOK, PUBLIC_URL, LEGACY_KEYS=on (dev only)
const express = require('express'), path = require('path'), crypto = require('crypto');
const { triage, DANGER } = require('./public/triage.js');
const { open } = require('./db.js');
const A = require('./auth.js');
const WHO = ['PHC doctor + ANM', 'Medical officer', 'ASHA worker (prompt: call 108)'];
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

async function createApp(db, env = process.env) {
  const SCALE = Number(env.ESC_SCALE || 1), STEPS = (env.ESC_STEPS || '0,300,600').split(',').map(Number);
  const PUBLIC_URL = env.PUBLIC_URL || `http://localhost:${env.PORT || 8080}`;
  const LEGACY = env.LEGACY_KEYS === 'on',   // demo keys are a backdoor: off unless explicitly turned on (local dev/tests only)
  KEYS = { worker: env.WORKER_KEY || 'worker-demo', doctor: env.DOCTOR_KEY || 'doctor-demo' };
  const SECRET = A.secret(env.JWT_SECRET);
  const loginLim = A.limiter(5, 15 * 60 * 1000), actLim = A.limiter(5, 15 * 60 * 1000);
  const timers = {}, clients = new Set(), now = () => new Date().toISOString();
  const audit = (p, action, target) => db.insert('audit', { at: now(), by: (p && p.id) || null, role: (p && p.role) || null, action, target: target || null }).catch(() => {});
  const pub = u => ({ id: u.id, role: u.role, name: u.name, phc_id: u.phc_id || null, patient_ref: u.patient_ref || null, status: u.status });

  // ---- bootstrap: default PHC and optional admin from env
  if (!(await db.find('phcs')).length) await db.insert('phcs', { id: 'PHC-1', name: 'Demo PHC' });
  if (env.ADMIN_PHONE && env.ADMIN_PASSWORD && !(await db.findOne('users', { role: 'admin' }))) {
    await db.insert('users', { role: 'admin', name: 'Admin', phone: A.phone(env.ADMIN_PHONE), password_hash: await A.hash(env.ADMIN_PASSWORD), phc_id: null, status: 'active', created_at: now() });
  }

  // ---- who is calling: JWT (real accounts) or the legacy demo keys (device + old pages; only when LEGACY_KEYS=on)
  async function principal(req) {
    const h = req.get('authorization') || '', tok = h.startsWith('Bearer ') ? h.slice(7) : req.query.token;
    if (tok) { const t = A.read(SECRET, tok); if (!t) return null; const u = await db.get('users', t.uid); return u && u.status === 'active' ? pub(u) : null; }
    const k = req.get('x-api-key') || req.query.key;
    if (LEGACY && k) { if (k === KEYS.doctor) return { id: 'legacy-doctor', role: 'doctor', legacy: true }; if (k === KEYS.worker) return { id: 'legacy-worker', role: 'asha', legacy: true }; }
    return null;
  }
  const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const need = (...roles) => wrap(async (req, res, next) => {
    const p = await principal(req); if (!p) return res.status(401).json({ error: 'please sign in' });
    if (roles.length && !roles.includes(p.role)) return res.status(403).json({ error: 'not allowed for your role' });
    req.p = p; next();
  });
  const scope = p => (p.role === 'admin' || p.legacy ? {} : p.role === 'doctor' ? { phc_id: p.phc_id } : p.role === 'asha' ? { worker_id: p.id } : { patient_ref: p.patient_ref });
  const canSee = (p, c) => Object.entries(scope(p)).every(([k, v]) => c[k] === v) && (p.role !== 'patient' || !!c.patient_ref);
  const view = (p, c) => (p.role === 'patient' ? { case_id: c.case_id, captured_at: c.captured_at, vitals: c.vitals, symptoms: c.symptoms, level: c.level, triage: c.triage, advice: c.advice, seen_by_doctor: !!c.acked_at } : c);
  const ptView = (p, pt) => { const o = { patient_ref: pt.id, age_group: pt.age_group, sex: pt.sex, village: pt.village, phc_id: pt.phc_id, created_at: pt.created_at }; if (p.role === 'asha' || p.role === 'admin') { o.phone = pt.phone; o.has_account = !!pt.user_id; } return o; };
  const canPt = async (p, ref) => {
    if (p.role === 'admin' || p.legacy) return true; if (p.role === 'patient') return p.patient_ref === ref;
    const pt = await db.get('patients', ref); if (!pt) return false; return p.role === 'doctor' ? pt.phc_id === p.phc_id : pt.asha_id === p.id;
  };

  // ---- live stream + escalation
  const emit = (type, data) => { const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; clients.forEach(c => { if (!c.phc || c.phc === data.phc_id) c.res.write(msg); }); };
  function message(c) {
    const v = c.vitals || {}, ds = (c.symptoms || []).map(s => DANGER[s] || s);
    const loc = c.location && c.location.lat ? ` | map: https://maps.google.com/?q=${c.location.lat},${c.location.lng}` : '';
    return `URGENT case ${c.case_id} | SpO2 ${v.spo2 ?? '-'} HR ${v.pulse ?? '-'} T ${v.temp_c ?? '-'}${ds.length ? ' | ' + ds.join(', ') : ''}${loc} | ack: ${PUBLIC_URL}/doctor.html#${c.case_id}`; // no patient name by design
  }
  async function notify(c, to, stage) {
    const a = await db.insert('alerts', { at: now(), case_id: c.case_id, phc_id: c.phc_id, to, stage, text: message(c) });
    emit('alert', a); console.log(`[ALERT ${stage}] -> ${to}: ${a.text}`);
    if (env.ALERT_WEBHOOK) { try { await fetch(env.ALERT_WEBHOOK, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(a) }); } catch (e) { console.log('webhook failed', e.message); } }
  }
  function startEscalation(c) {
    const id = c.case_id; if (timers[id]) return; const elapsed = Date.now() - Date.parse(c.received_at);
    timers[id] = STEPS.map((s, i) => {
      if (c.escalation_stage != null && i <= c.escalation_stage) return null;   // already fired before a restart
      return setTimeout(async () => {
        try {
          const cur = await db.get('cases', id); if (!cur || cur.acked_at) return;
          const u = await db.update('cases', id, { escalation_stage: i, ...(i === 2 ? { prompt_108: true } : {}) });
          await notify(u, WHO[i] || 'next contact', i); emit('case', u);
        } catch (e) { console.error('escalation error', e.message); }
      }, Math.max(0, s * 1000 * SCALE - elapsed));
    }).filter(Boolean);
  }
  const stopEscalation = id => { (timers[id] || []).forEach(clearTimeout); delete timers[id]; };

  const app = express(); app.use(express.json({ limit: '100kb' }));
  app.get('/api/health', (_, res) => res.json({ ok: true, db: db.kind, demo: env.DEMO_MODE === '1' }));
  app.get('/', (_, res) => res.redirect('/login.html'));

  // ---- PHCs
  app.get('/api/phcs', wrap(async (_, res) => res.json((await db.find('phcs')).map(p => ({ id: p.id, name: p.name })))));
  app.post('/api/phcs', need('admin'), wrap(async (req, res) => {
    const b = req.body || {}; if (!/^[A-Z0-9-]{3,20}$/.test(b.id || '') || !String(b.name || '').trim()) return res.status(400).json({ error: 'id (A-Z, 0-9, -) and name required' });
    if (await db.get('phcs', b.id)) return res.status(409).json({ error: 'PHC exists' });
    const p = await db.insert('phcs', { id: b.id, name: String(b.name).trim().slice(0, 80) }); await audit(req.p, 'phc.create', p.id); res.status(201).json(p);
  }));

  // ---- accounts
  app.post('/api/auth/register', wrap(async (req, res) => {
    const b = req.body || {}, phone = A.phone(b.phone), name = String(b.name || '').trim();
    if (!['asha', 'doctor'].includes(b.role)) return res.status(400).json({ error: 'role must be asha or doctor (patients are registered by their ASHA)' });
    if (!phone) return res.status(400).json({ error: 'valid 10-digit mobile number required' });
    if (name.length < 2 || name.length > 80) return res.status(400).json({ error: 'name required' });
    if (String(b.password || '').length < 8) return res.status(400).json({ error: 'password must be at least 8 characters' });
    const phc = await db.get('phcs', b.phc_id); if (!phc) return res.status(400).json({ error: 'unknown PHC' });
    if (await db.findOne('users', { phone })) return res.status(409).json({ error: 'this mobile number is already registered' });
    const u = await db.insert('users', { role: b.role, name, phone, password_hash: await A.hash(b.password), phc_id: phc.id, reg_no: String(b.reg_no || '').slice(0, 40) || null, status: 'pending', created_at: now() });
    await audit(u, 'register', u.id);
    res.status(201).json({ id: u.id, status: 'pending', message: b.role === 'asha' ? 'Registered. A doctor at your PHC must approve your account before you can sign in.' : 'Registered. The admin must approve your account before you can sign in.' });
  }));
  app.post('/api/auth/login', wrap(async (req, res) => {
    const b = req.body || {}, phone = A.phone(b.phone), key = req.ip + '|' + phone;
    if (loginLim.blocked(key)) return res.status(429).json({ error: 'too many attempts, try again in 15 minutes' });
    const u = phone && (await db.findOne('users', { phone }));
    if (!u || !(await A.check(String(b.password || ''), u.password_hash))) { loginLim.fail(key); return res.status(401).json({ error: 'wrong mobile number or password' }); }
    if (u.status === 'pending') return res.status(403).json({ error: 'your account is waiting for approval', status: 'pending' });
    if (u.status !== 'active') return res.status(403).json({ error: 'account is not active' });
    loginLim.reset(key); await audit(u, 'login', u.id); const ph = u.phc_id && (await db.get('phcs', u.phc_id)); res.json({ token: A.sign(SECRET, u), user: { ...pub(u), phc_name: ph ? ph.name : null } });
  }));
  app.post('/api/auth/patient/activate', wrap(async (req, res) => {
    const b = req.body || {}, phone = A.phone(b.phone), key = req.ip + '|' + b.patient_ref;
    if (actLim.blocked(key)) return res.status(429).json({ error: 'too many attempts, ask your ASHA for a new code' });
    const bad = () => { actLim.fail(key); return res.status(400).json({ error: 'details do not match' }); };
    const pt = await db.get('patients', String(b.patient_ref || '').toUpperCase());
    if (!pt || !phone || pt.phone !== phone || !pt.activation_hash || Date.now() > pt.activation_expires) return bad();
    if (!(await A.check(String(b.code || ''), pt.activation_hash))) return bad();
    if (String(b.password || '').length < 8) return res.status(400).json({ error: 'password must be at least 8 characters' });
    if (await db.findOne('users', { phone })) return res.status(409).json({ error: 'this mobile number already has an account' });
    const u = await db.insert('users', { role: 'patient', name: null, phone, password_hash: await A.hash(b.password), phc_id: pt.phc_id, patient_ref: pt.id, status: 'active', created_at: now() });
    await db.update('patients', pt.id, { user_id: u.id, activation_hash: null }); actLim.reset(key); await audit(u, 'patient.activate', pt.id);
    res.status(201).json({ token: A.sign(SECRET, u), user: pub(u) });
  }));
  app.get('/api/me', need(), wrap(async (req, res) => { const phc = req.p.phc_id && (await db.get('phcs', req.p.phc_id)); res.json({ ...req.p, phc_name: phc ? phc.name : null }); }));
  app.get('/api/users', need('doctor', 'admin'), wrap(async (req, res) => {
    const st = req.query.status || 'pending'; let list = await db.find('users', st === 'all' ? {} : { status: st });
    list = req.p.role === 'admin' || req.p.legacy ? list.filter(u => u.role !== 'admin' && u.role !== 'patient') : list.filter(u => u.role === 'asha' && u.phc_id === req.p.phc_id);
    res.json(list.map(u => ({ ...pub(u), phone: u.phone, reg_no: u.reg_no, created_at: u.created_at })));
  }));
  app.post('/api/users/:id/status', need('doctor', 'admin'), wrap(async (req, res) => {
    const u = await db.get('users', req.params.id), st = req.body && req.body.status;
    if (!['active', 'rejected'].includes(st)) return res.status(400).json({ error: 'status must be active or rejected' });
    const allowed = u && u.status === 'pending' && (req.p.role === 'admin' || (u.role === 'asha' && u.phc_id === req.p.phc_id));
    if (!allowed) return res.status(404).json({ error: 'no such pending account for you' });
    const r = await db.update('users', u.id, { status: st, decided_by: req.p.id, decided_at: now() }); await audit(req.p, 'user.' + st, u.id); res.json(pub(r));
  }));

  // ---- patients (ASHA registers; no names are stored, by design)
  app.post('/api/patients', need('asha'), wrap(async (req, res) => {
    if (req.p.legacy) return res.status(403).json({ error: 'sign in with an ASHA account' });
    const b = req.body || {}; if (b.consent !== true) return res.status(400).json({ error: 'patient consent is required' });
    if (!['adult', 'child'].includes(b.age_group)) return res.status(400).json({ error: 'age_group must be adult or child' });
    const ph = b.phone ? A.phone(b.phone) : null; if (b.phone && !ph) return res.status(400).json({ error: 'invalid patient mobile number' });
    let ref; do { ref = 'P-' + Array.from(crypto.randomBytes(5), x => CODE_CHARS[x % CODE_CHARS.length]).join(''); } while (await db.get('patients', ref));
    const code = ph ? String(crypto.randomInt(100000, 1000000)) : null;
    const pt = await db.insert('patients', { id: ref, asha_id: req.p.id, phc_id: req.p.phc_id, age_group: b.age_group, sex: ['f', 'm', 'o'].includes(b.sex) ? b.sex : null, village: String(b.village || '').slice(0, 60) || null, phone: ph, consent_at: now(), activation_hash: code ? await A.hash(code) : null, activation_expires: code ? Date.now() + 7 * 864e5 : null, created_at: now() });
    await audit(req.p, 'patient.create', ref); res.status(201).json({ patient: ptView(req.p, pt), activation_code: code });
  }));
  app.post('/api/patients/:ref/activation', need('asha'), wrap(async (req, res) => {
    const pt = await db.get('patients', req.params.ref);
    if (!pt || pt.asha_id !== req.p.id || !pt.phone || pt.user_id) return res.status(404).json({ error: 'no such patient waiting for activation' });
    const code = String(crypto.randomInt(100000, 1000000)); await db.update('patients', pt.id, { activation_hash: await A.hash(code), activation_expires: Date.now() + 7 * 864e5 });
    res.json({ activation_code: code });
  }));
  app.get('/api/patients', need('asha', 'doctor', 'admin'), wrap(async (req, res) => {
    const p = req.p, f = p.role === 'asha' ? { asha_id: p.id } : p.role === 'doctor' && !p.legacy ? { phc_id: p.phc_id } : {};
    res.json((await db.find('patients', f)).map(pt => ptView(p, pt)));
  }));
  app.get('/api/patients/:ref/trend', need(), wrap(async (req, res) => {
    if (!(await canPt(req.p, req.params.ref))) return res.status(404).json({ error: 'not found' });
    const list = (await db.find('cases', { patient_ref: req.params.ref })).sort((a, b) => a.captured_at.localeCompare(b.captured_at));
    res.json(list.map(c => ({ at: c.captured_at, ...c.vitals, level: c.level })));
  }));

  // ---- cases
  app.post('/api/cases', need('asha', 'doctor'), wrap(async (req, res) => {
    const p = req.p; if (p.role === 'doctor' && !p.legacy) return res.status(403).json({ error: 'doctors do not submit cases' });
    const b = req.body || {}, v = b.vitals || {};
    if (!b.case_id || typeof b.case_id !== 'string') return res.status(400).json({ error: 'case_id required' });
    const ex = await db.get('cases', b.case_id); if (ex) return res.json(ex);   // idempotent: offline retries are safe
    let phc = b.phc_id || 'PHC-1', worker = b.worker_id || null;
    if (!p.legacy) {
      phc = p.phc_id; worker = p.id;
      if (b.patient_ref) { const pt = await db.get('patients', b.patient_ref); if (!pt || pt.asha_id !== p.id) return res.status(400).json({ error: 'unknown patient code' }); }
    }
    const t = triage({ spo2: v.spo2, pulse: v.pulse, temp_c: v.temp_c, danger_signs: b.symptoms || [], age_group: b.age_group || 'adult' });
    const c = await db.insert('cases', { id: b.case_id, case_id: b.case_id, patient_ref: b.patient_ref || null, worker_id: worker, phc_id: phc, vitals: v, symptoms: b.symptoms || [], age_group: b.age_group || 'adult', location: b.location || null, captured_at: b.captured_at || now(), received_at: now(), triage: t, level: t.level, acked_at: null, acked_by: null, advice: null, ambulance: null, escalation_stage: null, prompt_108: false });
    emit('case', c); if (c.level === 'URGENT') startEscalation(c); res.status(201).json(c);
  }));
  app.get('/api/cases', need(), wrap(async (req, res) => {
    const p = req.p; let list = await db.find('cases', scope(p));
    if (req.query.level) list = list.filter(c => c.level === req.query.level.toUpperCase());
    if (req.query.phc && (p.role === 'admin' || p.legacy)) list = list.filter(c => c.phc_id === req.query.phc);
    const rank = { URGENT: 0, MONITOR: 1, RETAKE: 2, ROUTINE: 3 };
    list.sort((a, b) => rank[a.level] - rank[b.level] || b.received_at.localeCompare(a.received_at));
    if (p.role === 'doctor' || p.role === 'admin') { const nm = {}; (await db.find('users', { role: 'asha' })).forEach(u => (nm[u.id] = u.name)); list = list.map(c => ({ ...c, worker_name: nm[c.worker_id] || null })); }
    res.json(list.map(c => view(p, c)));
  }));
  app.get('/api/cases/:id', need(), wrap(async (req, res) => {
    const c = await db.get('cases', req.params.id); if (!c || !canSee(req.p, c)) return res.status(404).json({ error: 'not found' });
    if (c.worker_id && (req.p.role === 'doctor' || req.p.role === 'admin')) { const w = await db.get('users', c.worker_id); c.worker_name = w ? w.name : null; }
    res.json(view(req.p, c));
  }));
  const act = field => wrap(async (req, res) => {
    const c = await db.get('cases', req.params.id); if (!c || !canSee(req.p, c)) return res.status(404).json({ error: 'not found' });
    const at = now(), by = req.p.legacy ? (req.body && req.body.by) || 'doctor' : req.p.name || req.p.id; let patch = {};
    if (field === 'advice') patch.advice = { text: String((req.body && req.body.text) || '').slice(0, 500), by, at };
    if (field === 'ambulance') patch.ambulance = { by, at };
    if (!c.acked_at) patch = { ...patch, acked_at: at, acked_by: by };
    const u = Object.keys(patch).length ? await db.update('cases', c.id, patch) : c; stopEscalation(c.id); await audit(req.p, 'case.' + field, c.id); emit('case', u); res.json(u);
  });
  app.post('/api/cases/:id/ack', need('doctor', 'admin'), act('ack'));
  app.post('/api/cases/:id/advice', need('doctor', 'admin'), act('advice'));
  app.post('/api/cases/:id/ambulance', need('doctor', 'admin'), act('ambulance'));
  app.get('/api/alerts', need('doctor', 'admin'), wrap(async (req, res) => {
    const f = req.p.role === 'doctor' && !req.p.legacy ? { phc_id: req.p.phc_id } : {};
    res.json((await db.find('alerts', f)).sort((a, b) => a.at.localeCompare(b.at)).slice(-200));
  }));
  app.get('/api/stream', need('doctor', 'admin'), (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' }); res.flushHeaders(); res.write('retry: 3000\n\n');
    const cl = { res, phc: req.p.role === 'doctor' && !req.p.legacy ? req.p.phc_id : null }; clients.add(cl); req.on('close', () => clients.delete(cl));
  });

  app.get('/api/stats', need('doctor', 'admin'), wrap(async (req, res) => {
    const cs = await db.find('cases', scope(req.p)), day = Date.now() - 864e5, wk = Date.now() - 7 * 864e5, T = c => Date.parse(c.received_at);
    const last = cs.filter(c => T(c) > day), urg = cs.filter(c => c.level === 'URGENT'), ack = urg.filter(c => c.acked_at && T(c) > wk).map(c => (Date.parse(c.acked_at) - T(c)) / 6e4);
    const users = await db.find('users', {}), mine = u => req.p.legacy || req.p.role === 'admin' || u.phc_id === req.p.phc_id;
    res.json({ cases_24h: last.length, urgent_24h: last.filter(c => c.level === 'URGENT').length, monitor_24h: last.filter(c => c.level === 'MONITOR').length, urgent_waiting: urg.filter(c => !c.acked_at).length,
      seen_24h: last.filter(c => c.acked_at).length, avg_ack_min_7d: ack.length ? Math.round((ack.reduce((a, b) => a + b, 0) / ack.length) * 10) / 10 : null,
      pending_approvals: users.filter(u => u.status === 'pending' && mine(u) && (req.p.role === 'admin' || req.p.legacy || u.role === 'asha')).length,
      active_ashas: users.filter(u => u.role === 'asha' && u.status === 'active' && mine(u)).length, patients: (await db.find('patients', req.p.role === 'doctor' && !req.p.legacy ? { phc_id: req.p.phc_id } : {})).length });
  }));
  app.get('/api/audit', need('admin'), wrap(async (req, res) => res.json((await db.find('audit')).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 150))));

  app.use(express.static(path.join(__dirname, 'public')));
  app.use((e, req, res, next) => { console.error(e); res.status(500).json({ error: 'server error' }); });
  for (const c of await db.find('cases', { level: 'URGENT' })) if (!c.acked_at) startEscalation(c);   // resume timers after a restart
  return { app, stop: () => Object.keys(timers).forEach(stopEscalation) };
}

if (require.main === module) {
  (async () => {
    const db = await open(process.env), { app } = await createApp(db), PORT = process.env.PORT || 8080;
    app.listen(PORT, () => console.log(`SwasthLink server on :${PORT} | database: ${db.kind} | sign in at http://localhost:${PORT}/login.html`));
    for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { await db.close(); process.exit(0); });
  })();
}
module.exports = { createApp };
