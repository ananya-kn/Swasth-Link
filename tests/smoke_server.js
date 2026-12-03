// End-to-end check of accounts, roles, privacy scoping, escalation and idempotency (file database in a temp folder).
const os = require('os'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-'));
Object.assign(process.env, { ESC_SCALE: '0.01', ESC_STEPS: '0,30,60', PORT: '8099', DATA_DIR: dir, ADMIN_PHONE: '9000000001', ADMIN_PASSWORD: 'Admin@1234', JWT_SECRET: 'test-secret', LEGACY_KEYS: 'on' });
const srv = spawn('node', ['server.js'], { cwd: __dirname + '/../server', env: process.env, stdio: ['ignore', 'pipe', 'inherit'] });
const base = 'http://localhost:8099', sleep = ms => new Promise(r => setTimeout(r, ms)), KEY = { 'x-api-key': 'doctor-demo' };
const call = async (m, p, b, tok, extra) => { const r = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}), ...(extra || {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
(async () => {
  await sleep(1500); let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
  const T = Date.now(), id1 = 'T-' + T, id2 = id1 + 'b', id3 = id1 + 'c';
  // ---- legacy demo keys still work (device + old pages)
  const c1 = (await call('POST', '/api/cases', { case_id: id1, vitals: { spo2: 89, pulse: 124, temp_c: 38.9 }, symptoms: ['breathless'], location: { lat: 13.0, lng: 76.1 } }, null, KEY)).j;
  ok(c1.level === 'URGENT' && c1.triage.score === 6, 'urgent case triaged on server (score 6)');
  ok((await call('POST', '/api/cases', { case_id: id1, vitals: { spo2: 99, pulse: 70, temp_c: 36.8 } }, null, KEY)).j.level === 'URGENT', 'duplicate post is idempotent (offline retry safe)');
  ok((await call('POST', '/api/cases', { case_id: id2, vitals: { spo2: 97, pulse: 78, temp_c: 36.8 } }, null, KEY)).j.level === 'ROUTINE', 'routine case not escalated');
  await call('POST', '/api/cases', { case_id: id3, vitals: { spo2: 90, pulse: 118, temp_c: 38.4 } }, null, KEY); await sleep(100);
  await call('POST', `/api/cases/${id3}/ack`, { by: 'Dr Test' }, null, KEY); await sleep(1200);
  const alerts = (await call('GET', '/api/alerts', null, null, KEY)).j;
  ok(alerts.filter(a => a.case_id === id1).map(a => a.stage).join() === '0,1,2', 'unacknowledged urgent case escalated through 3 stages');
  ok(alerts.filter(a => a.case_id === id3).length === 1, 'acknowledged case stopped escalating after stage 0');
  ok(!/patient_name/.test(JSON.stringify(alerts)), 'alert text contains no patient name field');
  ok((await call('GET', '/api/cases', null, null, { 'x-api-key': 'nope' })).s === 401, 'wrong API key rejected');
  ok((await call('GET', `/api/cases/${id1}`, null, null, KEY)).j.prompt_108 === true, '108 prompt flag set after final escalation stage');
  for (const pg of ['/login.html', '/worker.html', '/doctor.html', '/admin.html', '/patient.html', '/css/app.css', '/js/core.js', '/sw.js', '/logo.svg']) ok((await fetch(base + pg)).status === 200, 'page served: ' + pg);
  // ---- accounts
  const adm = (await call('POST', '/api/auth/login', { phone: '9000000001', password: 'Admin@1234' })).j; ok(!!adm.token && adm.user.role === 'admin', 'admin (seeded from env) can sign in');
  ok((await call('POST', '/api/phcs', { id: 'PHC-2', name: 'Second PHC' }, adm.token)).s === 201, 'admin creates a second PHC');
  const reg = (role, name, phone, phc) => call('POST', '/api/auth/register', { role, name, phone, password: 'Passw0rd!', phc_id: phc });
  ok((await reg('patient', 'X', '9111111111', 'PHC-1')).s === 400, 'patients cannot self-register (ASHA registers them)');
  ok((await reg('doctor', 'Dr One', '9111111101', 'PHC-1')).s === 201 && (await reg('doctor', 'Dr Two', '9111111102', 'PHC-2')).s === 201, 'doctors register (pending)');
  ok((await reg('doctor', 'Dup', '9111111101', 'PHC-1')).s === 409, 'duplicate mobile number rejected');
  ok((await call('POST', '/api/auth/login', { phone: '9111111101', password: 'Passw0rd!' })).s === 403, 'pending doctor cannot sign in');
  for (const u of (await call('GET', '/api/users', null, adm.token)).j) await call('POST', `/api/users/${u.id}/status`, { status: 'active' }, adm.token);
  const d1 = (await call('POST', '/api/auth/login', { phone: '9111111101', password: 'Passw0rd!' })).j, d2 = (await call('POST', '/api/auth/login', { phone: '9111111102', password: 'Passw0rd!' })).j;
  ok(!!d1.token && !!d2.token, 'doctors sign in after admin approval');
  ok((await reg('asha', 'Asha One', '9222222201', 'PHC-1')).s === 201, 'ASHA registers (pending)');
  const pend = (await call('GET', '/api/users', null, d1.token)).j, pend2 = (await call('GET', '/api/users', null, d2.token)).j;
  ok(pend.length === 1 && pend2.length === 0, 'doctor sees only pending ASHAs of their own PHC');
  ok((await call('POST', `/api/users/${pend[0].id}/status`, { status: 'active' }, d2.token)).s === 404, 'doctor of another PHC cannot approve');
  ok((await call('POST', `/api/users/${pend[0].id}/status`, { status: 'active' }, d1.token)).s === 200, 'doctor approves ASHA of own PHC');
  const as = (await call('POST', '/api/auth/login', { phone: '9222222201', password: 'Passw0rd!' })).j; ok(!!as.token, 'approved ASHA signs in');
  // ---- patients
  ok((await call('POST', '/api/patients', { age_group: 'adult', phone: '9333333301' }, as.token)).s === 400, 'patient registration needs consent');
  const pr = (await call('POST', '/api/patients', { age_group: 'adult', sex: 'f', village: 'Anekal', phone: '9333333301', consent: true }, as.token)).j;
  ok(/^P-[A-Z0-9]{5}$/.test(pr.patient.patient_ref) && /^\d{6}$/.test(pr.activation_code), 'ASHA registers patient: code + one-time activation code');
  ok(!('name' in pr.patient), 'no patient name is stored (privacy by design)');
  const act = b => call('POST', '/api/auth/patient/activate', b);
  ok((await act({ patient_ref: pr.patient.patient_ref, phone: '9333333301', code: '000000', password: 'Passw0rd!' })).s === 400, 'wrong activation code rejected');
  const pa = (await act({ patient_ref: pr.patient.patient_ref, phone: '9333333301', code: pr.activation_code, password: 'Passw0rd!' })).j; ok(!!pa.token && pa.user.role === 'patient', 'patient activates account with the ASHA code');
  ok((await act({ patient_ref: pr.patient.patient_ref, phone: '9333333301', code: pr.activation_code, password: 'Passw0rd!' })).s === 400, 'activation code is single-use');
  // ---- scoped cases
  const idA = 'A-' + T, idB = 'B-' + T;
  ok((await call('POST', '/api/cases', { case_id: idA, patient_ref: 'P-NOPE1', vitals: { spo2: 97, pulse: 70, temp_c: 36.7 } }, as.token)).s === 400, 'ASHA cannot file a case for an unknown patient');
  const ca = (await call('POST', '/api/cases', { case_id: idA, patient_ref: pr.patient.patient_ref, vitals: { spo2: 88, pulse: 130, temp_c: 39.2 }, symptoms: ['breathless'] }, as.token)).j;
  ok(ca.level === 'URGENT' && ca.phc_id === 'PHC-1', 'ASHA files an urgent case; PHC and worker come from the login, not the request');
  await call('POST', '/api/cases', { case_id: idB, vitals: { spo2: 98, pulse: 72, temp_c: 36.6 } }, as.token);
  ok((await call('GET', '/api/cases', null, d1.token)).j.some(c => c.case_id === idA), 'doctor at PHC-1 sees the case');
  ok(!(await call('GET', '/api/cases', null, d2.token)).j.some(c => c.case_id === idA), 'doctor at PHC-2 does not see it');
  ok((await call('GET', `/api/cases/${idA}`, null, d2.token)).s === 404, 'other PHC cannot open it by id');
  const pc = (await call('GET', '/api/cases', null, pa.token)).j; ok(pc.length === 1 && pc[0].case_id === idA && !('escalation_stage' in pc[0]) && !('worker_id' in pc[0]), 'patient sees only own case, without internal fields');
  ok((await call('POST', `/api/cases/${idA}/ack`, {}, pa.token)).s === 403 && (await call('POST', `/api/cases/${idA}/ack`, {}, as.token)).s === 403, 'patient and ASHA cannot acknowledge');
  ok((await call('POST', `/api/cases/${idA}/ack`, {}, d2.token)).s === 404, 'doctor of another PHC cannot acknowledge');
  const ak = (await call('POST', `/api/cases/${idA}/advice`, { text: 'Come to PHC today' }, d1.token)).j; ok(ak.acked_by === 'Dr One' && ak.advice.text.includes('PHC'), 'doctor sends advice (also acknowledges)');
  ok((await call('GET', '/api/cases', null, pa.token)).j[0].advice.text === 'Come to PHC today', 'patient can read the doctor advice');
  ok((await call('GET', `/api/patients/${pr.patient.patient_ref}/trend`, null, d2.token)).s === 404, 'trend is scoped to the right PHC');
  ok(!('phone' in (await call('GET', '/api/patients', null, d1.token)).j[0]), 'doctor view of patients hides the phone number');
  // ---- dashboards
  const st = (await call('GET', '/api/stats', null, d1.token)).j; ok(st.urgent_24h >= 1 && st.active_ashas === 1 && st.patients === 1, 'doctor stats count only own PHC');
  ok((await call('GET', '/api/cases', null, d1.token)).j.find(c => c.case_id === idA).worker_name === 'Asha One', 'doctor sees the ASHA name on a case');
  ok((await call('GET', '/api/audit', null, adm.token)).j.length > 5 && (await call('GET', '/api/audit', null, d1.token)).s === 403, 'audit log is admin-only');
  ok((await call('GET', '/api/users?status=all', null, adm.token)).j.length === 3, 'admin lists all staff accounts');
  // ---- brute force
  let last = 0; for (let i = 0; i < 6; i++) last = (await call('POST', '/api/auth/login', { phone: '9222222201', password: 'wrong' + i })).s; ok(last === 429, 'repeated wrong passwords get rate-limited');
  srv.kill(); await sleep(300); console.log(bad ? bad + ' FAILED' : 'server smoke test: ALL PASSED'); process.exit(bad ? 1 : 0);
})();
