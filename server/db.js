// Tiny data layer with two interchangeable backends:
//   - JSON file (default, zero setup, used by tests)  - MongoDB (set MONGODB_URI)
// Same calls either way: insert / get / findOne / find / update. Documents carry a string `id`.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const newId = () => crypto.randomBytes(8).toString('hex');
const clone = d => (d == null ? d : structuredClone(d));

function fileBackend(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let data = {}; try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* first run */ }
  let t = null;
  const flush = () => { clearTimeout(t); const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(data)); fs.renameSync(tmp, file); };
  const save = () => { clearTimeout(t); t = setTimeout(flush, 150); };
  const tbl = n => data[n] || (data[n] = {});
  const match = (d, f) => Object.entries(f || {}).every(([k, v]) => d[k] === v);
  return {
    kind: 'file',
    async insert(n, doc) { doc.id = doc.id || newId(); if (tbl(n)[doc.id]) throw new Error('duplicate id'); tbl(n)[doc.id] = clone(doc); save(); return doc; },
    async get(n, id) { return clone(tbl(n)[id]) || null; },
    async findOne(n, f) { return clone(Object.values(tbl(n)).find(d => match(d, f))) || null; },
    async find(n, f) { return Object.values(tbl(n)).filter(d => match(d, f)).map(clone); },
    async update(n, id, patch) { const d = tbl(n)[id]; if (!d) return null; Object.assign(d, clone(patch)); save(); return clone(d); },
    async close() { flush(); },
  };
}

async function mongoBackend(uri, name) {
  const { MongoClient } = require('mongodb');   // optional dependency: npm i mongodb
  const cl = new MongoClient(uri); await cl.connect(); const db = cl.db(name || 'swasthlink');
  await db.collection('users').createIndex({ phone: 1 }, { unique: true });
  for (const c of ['users', 'cases', 'patients', 'phcs', 'alerts', 'audit']) await db.collection(c).createIndex({ id: 1 }, { unique: true });
  await db.collection('cases').createIndex({ phc_id: 1, received_at: -1 });
  const c = n => db.collection(n), strip = d => { if (d) delete d._id; return d || null; };
  return {
    kind: 'mongo',
    async insert(n, doc) { doc.id = doc.id || newId(); await c(n).insertOne({ ...doc }); return doc; },
    async get(n, id) { return strip(await c(n).findOne({ id })); },
    async findOne(n, f) { return strip(await c(n).findOne(f || {})); },
    async find(n, f) { return (await c(n).find(f || {}).toArray()).map(strip); },
    async update(n, id, patch) { const r = await c(n).findOneAndUpdate({ id }, { $set: patch }, { returnDocument: 'after' }); return strip(r && r.value !== undefined ? r.value : r); },
    async close() { await cl.close(); },
  };
}

async function open(env = process.env) {
  if (env.MONGODB_URI) return mongoBackend(env.MONGODB_URI, env.MONGODB_DB);
  return fileBackend(path.join(env.DATA_DIR || path.join(__dirname, 'data'), 'db.json'));
}
module.exports = { open, newId };
