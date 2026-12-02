'use strict';

const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const derive = promisify(scrypt);
const sessionDuration = 30 * 60 * 1000;
const attemptWindow = 15 * 60 * 1000;

function createTechAccess({ env, canAccess, audit, notify, now = Date.now }) {
  const credentials = new Map();
  const sessions = new Map();
  const attempts = new Map();
  const salt = env.TECH_PANEL_SALT;
  if (/^[a-f0-9]{32}$/.test(salt ?? '')) {
    for (const entry of (env.TECH_PANEL_HASHES ?? '').split(',')) {
      const [id, hash, extra] = entry.split(':');
      if (!extra && /^\d{1,16}$/.test(id) && /^[a-f0-9]{64}$/.test(hash ?? '')) {
        credentials.set(id, Buffer.from(hash, 'hex'));
      }
    }
  }

  async function login(id, password) {
    if (!await canAccess(id)) return { status: 403 };
    if (!credentials.has(id)) return { status: 503 };
    if (typeof password !== 'string' || password.length < 1 || password.length > 128) return { status: 400 };
    const at = now();
    let attempt = attempts.get(id);
    if (!attempt || attempt.expires <= at) {
      attempt = { count: 0, expires: at + attemptWindow };
      attempts.set(id, attempt);
    }
    if (attempt.count >= 5) return { status: 429 };
    attempt.count++;

    const derived = await derive(password, salt, 32);
    const owners = [...credentials].filter(([, hash]) => timingSafeEqual(hash, derived)).map(([owner]) => owner);
    const success = owners.length === 1 && owners[0] === id;
    const foreign = owners.find(owner => owner !== id);
    const outcome = success ? 'own' : foreign ? 'foreign' : 'invalid';
    await audit({ id, foreign, outcome, success });
    if (foreign) {
      try { await notify(id, foreign); }
      catch { console.error('[TECH PANEL] Telegram warning delivery failed'); }
    }
    if (!success) return { status: 401 };

    const token = randomBytes(32).toString('hex');
    sessions.set(id, { token, expires: now() + sessionDuration });
    attempts.delete(id);
    return { status: 200, token };
  }

  async function authorize(req, res, next) {
    try {
      const id = req.auth.userId;
      res.set('Cache-Control', 'no-store');
      if (!await canAccess(id)) return res.status(403).json({ error: 'FORBIDDEN' });
      const session = sessions.get(id);
      const token = req.get('x-tech-session');
      if (!session || session.expires <= now() || !/^[a-f0-9]{64}$/.test(token ?? '') ||
          !timingSafeEqual(Buffer.from(token, 'hex'), Buffer.from(session.token, 'hex'))) {
        return res.status(401).json({ error: 'TECH_PASSWORD_REQUIRED' });
      }
      return next();
    } catch {
      return res.status(503).json({ error: 'Authorization unavailable' });
    }
  }

  return { login, authorize, logout: id => sessions.delete(id) };
}

module.exports = { createTechAccess };
