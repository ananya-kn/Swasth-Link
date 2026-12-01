// Local test accounts:  npm run seed            (accounts only)
//                       npm run seed:demo       (accounts + two weeks of clearly-labelled DEMO cases for screenshots and rehearsal)
// Run BEFORE starting the server. DEMO passwords: never use on a deployed server. Demo cases carry demo:true and show a DEMO tag in the dashboards.
const { open } = require('../db.js'), A = require('../auth.js'), { triage } = require('../public/triage.js');
const DEMO = process.argv.includes('--demo');
let seed = 20261128; const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const between = (a, b) => a + rnd() * (b - a), pick = a => a[Math.floor(rnd() * a.length)];
(async () => {
  const db = await open(process.env), now = Date.now(), iso = t => new Date(t).toISOString();
  const phc = await db.get('phcs', 'PHC-1'); if (!phc) await db.insert('phcs', { id: 'PHC-1', name: DEMO ? 'Anekal PHC (demo)' : 'Demo PHC' }); else if (DEMO) await db.update('phcs', 'PHC-1', { name: 'Anekal PHC (demo)' });
  const mk = async (role, name, phone, pw, extra = {}) => {
    let u = await db.findOne('users', { phone });
    if (!u) u = await db.insert('users', { role, name, phone, password_hash: await A.hash(pw), phc_id: role === 'admin' ? null : 'PHC-1', status: 'active', created_at: iso(now - 20 * 864e5), ...extra });
    console.log(`${role.padEnd(8)} ${phone}  ${pw}  ${name || ''}`); return u;
  };
  await mk('admin', 'Admin', '9000000001', 'Admin@1234'); const doc = await mk('doctor', 'Dr Demo', '9000000002', 'Doctor@1234');
  const asha = await mk('asha', 'Asha Demo', '9000000003', 'Asha@12345');
  if (!(await db.get('patients', 'P-DEMO1'))) await db.insert('patients', { id: 'P-DEMO1', asha_id: asha.id, phc_id: 'PHC-1', age_group: 'adult', sex: 'f', village: 'Attibele', phone: '9000000004', consent_at: iso(now - 15 * 864e5), activation_hash: null, activation_expires: null, created_at: iso(now - 15 * 864e5) });
  const pu = await mk('patient', null, '9000000004', 'Patient@123', { patient_ref: 'P-DEMO1' }); await db.update('patients', 'P-DEMO1', { user_id: pu.id });
  if (!DEMO) { await db.close(); return console.log('done. Start the server with: npm start'); }

  const asha2 = await mk('asha', 'Meena R', '9000000005', 'Asha@12345'), asha3 = await mk('asha', 'Lakshmi K', '9000000006', 'Asha@12345');
  await mk('asha', 'Rekha S', '9000000007', 'Asha@12345', { status: 'pending', created_at: iso(now - 3600e3) });   // waiting for the doctor to approve
  const villages = ['Attibele', 'Hebbagodi', 'Jigani', 'Sarjapura', 'Chandapura', 'Huskur'], pts = [];
  for (let i = 0; i < 14; i++) {
    const w = [asha, asha2, asha3][i % 3], id = i === 0 ? 'P-DEMO1' : 'P-' + Array.from({ length: 5 }, () => 'ABCDEFGHJKMNPQRSTVWXYZ23456789'[Math.floor(rnd() * 30)]).join('');
    if (i && !(await db.get('patients', id))) await db.insert('patients', { id, asha_id: w.id, phc_id: 'PHC-1', age_group: i % 5 === 4 ? 'child' : 'adult', sex: pick(['f', 'm', 'f']), village: pick(villages), phone: null, consent_at: iso(now - 14 * 864e5), activation_hash: null, activation_expires: null, created_at: iso(now - 14 * 864e5) });
    pts.push({ id, w, age: i && i % 5 === 4 ? 'child' : 'adult' });
  }
  let n = 0; const add = async (pt, ago, v, symptoms = []) => {
    const t = triage({ spo2: v[0], pulse: v[1], temp_c: v[2], danger_signs: symptoms, age_group: pt.age }), at = now - ago, rec = at + 40e3;
    const urgent = t.level === 'URGENT', open = ago < 5 * 60e3 && urgent, delay = urgent ? (3 + rnd() * 6) * 60e3 : 0;
    const c = { id: 'D-' + (++n), case_id: 'D-' + n, patient_ref: pt.id, worker_id: pt.w.id, phc_id: 'PHC-1', vitals: { spo2: v[0], pulse: v[1], temp_c: v[2] }, symptoms, age_group: pt.age, location: { lat: +(12.78 + rnd() * 0.12).toFixed(5), lng: +(77.60 + rnd() * 0.12).toFixed(5) }, captured_at: iso(at), received_at: iso(rec), triage: t, level: t.level, demo: true,
      acked_at: urgent && !open ? iso(rec + delay) : (t.level === 'MONITOR' && ago > 3 * 3600e3 ? iso(rec + 40 * 60e3) : null), acked_by: null, advice: null, ambulance: null, escalation_stage: urgent ? 0 : null, prompt_108: false };
    if (c.acked_at) { c.acked_by = doc.name; if (urgent) c.advice = { text: pick(['Bring the patient to the PHC today. Keep sitting upright, avoid exertion.', 'Recheck in 2 hours and call me if SpO2 stays below 92.', 'Ambulance arranged. Do not leave the patient alone.']), by: doc.name, at: c.acked_at }; }
    await db.insert('cases', c); if (urgent) await db.insert('alerts', { at: iso(rec), case_id: c.case_id, phc_id: 'PHC-1', to: 'PHC doctor + ANM', stage: 0, text: `URGENT case ${c.case_id} | SpO2 ${v[0]} HR ${v[1]} T ${v[2]}` });
  };
  const day = 864e5;   // the story patient: slow decline over two weeks, then an urgent reading five minutes ago
  const story = [[13, [97, 76, 36.7]], [10, [96, 78, 36.8]], [7, [95, 84, 37.2]], [4, [93, 92, 37.6]], [2, [91, 101, 38.0]], [0.8, [90, 112, 38.4]]];
  for (const [d, v] of story) await add(pts[0], d * day, v);
  for (let i = 1; i < pts.length; i++) {
    const k = 2 + Math.floor(rnd() * 4); for (let j = 0; j < k; j++) {
      const bad = rnd() < 0.16, v = bad ? [Math.round(between(87, 93)), Math.round(between(105, 128)), +between(37.9, 39.4).toFixed(1)] : [Math.round(between(96, 99)), Math.round(between(64, 92)), +between(36.3, 37.4).toFixed(1)];
      await add(pts[i], (0.2 + rnd() * 13.5) * day + (j * 3600e3), v, bad && rnd() < 0.4 ? ['breathless'] : []);
    }
  }
  await add(pts[0], 2 * 60e3, [89, 124, 38.9], ['breathless']);          // open urgent case right now
  await add(pts[3], 25 * 60e3, [94, 96, 38.4]);                           // a monitor case waiting
  console.log(`demo data: ${n} cases for ${pts.length} patients (flagged demo:true). Pending approval: Rekha S (9000000007).`);
  await db.close(); console.log('done. Start the server with: npm start');
})();
