// Passwords (bcrypt), sessions (JWT), phone normalisation and a small login rate limiter.
const crypto = require('crypto'), bcrypt = require('bcryptjs'), jwt = require('jsonwebtoken');
const secret = s => { if (s) return s; console.warn('[auth] JWT_SECRET not set: using a random secret, so sessions reset on restart. Set JWT_SECRET in production.'); return crypto.randomBytes(32).toString('hex'); };
const hash = p => bcrypt.hash(p, 10), check = (p, h) => bcrypt.compare(p, h);
// ASHA sessions last 7 days so a worker in a weak-signal village is not logged out mid-round; other roles 12 h.
const sign = (s, u) => jwt.sign({ uid: u.id, role: u.role }, s, { expiresIn: u.role === 'asha' ? '7d' : '12h' });
const read = (s, t) => { try { return jwt.verify(t, s); } catch (e) { return null; } };
function limiter(max, ms) {
  const m = new Map();
  return {
    blocked: k => { const e = m.get(k); return !!e && e.n >= max && Date.now() - e.t < ms; },
    fail: k => { const e = m.get(k); if (!e || Date.now() - e.t >= ms) m.set(k, { n: 1, t: Date.now() }); else e.n++; },
    reset: k => m.delete(k),
  };
}
const phone = p => { const d = String(p || '').replace(/\D/g, '').slice(-10); return /^[6-9]\d{9}$/.test(d) ? d : null; };
module.exports = { secret, hash, check, sign, read, limiter, phone };
