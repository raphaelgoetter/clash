// Redis en mémoire (sous-ensemble de l'API @upstash/redis) pour les tests et outils locaux.
const store = new Map();
const hash = (k) => { if (!store.has(k)) store.set(k, new Map()); return store.get(k); };
// Ensembles triés : membre → score, dans un espace séparé.
const zsets = new Map();
const zset = (k) => { if (!zsets.has(k)) zsets.set(k, new Map()); return zsets.get(k); };
const present = (k) => (store.has(k) && !(store.get(k) instanceof Map && store.get(k).size === 0)) || zsets.has(k);
export class Redis {
  // Permet à un test de vérifier qu'il ne tourne pas sur l'Upstash de production.
  static isFake = true;
  async get(k) { const v = store.get(k); return typeof v === "string" ? v : null; }
  async mget(...ks) { return ks.flat().map((k) => { const v = store.get(k); return typeof v === "string" ? v : null; }); }
  // Pipeline : commandes enregistrées puis jouées dans l'ordre par exec(), qui renvoie leurs résultats.
  pipeline() {
    const ops = [];
    const p = new Proxy({}, {
      get: (_, name) => {
        if (name === "then") return undefined;
        if (name === "exec") return async () => { const out = []; for (const [n, a] of ops) out.push(await this[n](...a)); return out; };
        if (typeof this[name] !== "function") throw new Error(`fakeRedis : commande ${String(name)} non supportée`);
        return (...args) => { ops.push([name, args]); return p; };
      },
    });
    return p;
  }
  async set(k, v, opts = {}) { if (opts.nx && store.has(k)) return null; store.set(k, v); return "OK"; }
  async setnx(k, v) { if (store.has(k)) return 0; store.set(k, String(v)); return 1; }
  async del(...ks) { let n = 0; for (const k of ks) n += store.delete(k) | zsets.delete(k) ? 1 : 0; return n; }
  async exists(...ks) { return ks.filter(present).length; }
  async hget(k, f) { return hash(k).get(f) ?? null; }
  async hmget(k, ...fs) { const h = hash(k); return Object.fromEntries(fs.map((f) => [f, h.get(f) ?? null])); }
  async hdel(k, ...fs) { let n = 0; for (const f of fs) n += hash(k).delete(f) ? 1 : 0; return n; }
  async hlen(k) { const h = store.get(k); return h instanceof Map ? h.size : 0; }
  async hset(k, obj) { for (const [f, v] of Object.entries(obj)) hash(k).set(f, String(v)); return 1; }
  async hincrby(k, f, n) { const v = Number(hash(k).get(f) || 0) + Number(n); hash(k).set(f, String(v)); return v; }
  async hsetnx(k, f, v) { if (hash(k).has(f)) return 0; hash(k).set(f, v); return 1; }
  async hkeys(k) { const h = store.get(k); return h instanceof Map ? [...h.keys()] : []; }
  async hvals(k) { const h = store.get(k); return h instanceof Map ? [...h.values()] : []; }
  async hgetall(k) { const h = store.get(k); return h instanceof Map ? [...h].flat() : []; }
  async expire() { return 1; }
  // Pas d'expiration simulée : -1 (sans TTL) ou -2 (absente), comme Redis
  async ttl(k) { return present(k) ? -1 : -2; }
  async sadd(k, ...ms) { if (!store.has(k)) store.set(k, new Set()); const s = store.get(k); const n = s.size; ms.forEach((m) => s.add(String(m))); return s.size - n; }
  async scard(k) { const s = store.get(k); return s instanceof Set ? s.size : 0; }
  async smembers(k) { const s = store.get(k); return s instanceof Set ? [...s] : []; }
  async srem(k, ...ms) { const s = store.get(k); if (!(s instanceof Set)) return 0; let n = 0; ms.forEach((m) => { if (s.delete(String(m))) n++; }); return n; }
  async sismember(k, m) { const s = store.get(k); return s instanceof Set && s.has(String(m)) ? 1 : 0; }
  // Listes : tableau de chaînes
  async rpush(k, ...vs) { if (!Array.isArray(store.get(k))) store.set(k, []); const l = store.get(k); l.push(...vs.map(String)); return l.length; }
  async lpop(k) { const l = store.get(k); if (!Array.isArray(l) || !l.length) return null; const v = l.shift(); if (!l.length) store.delete(k); return v; }
  async lrange(k, start, stop) { const l = store.get(k); return Array.isArray(l) ? l.slice(start, stop === -1 ? undefined : stop + 1) : []; }
  async incr(k) { const n = Number(store.get(k) || 0) + 1; store.set(k, String(n)); return n; }
  async incrby(k, d) { const n = Number(store.get(k) || 0) + Number(d); store.set(k, String(n)); return n; }
  async decrby(k, d) { const n = Number(store.get(k) || 0) - Number(d); store.set(k, String(n)); return n; }
  async scan(_c, { match }) { const re = new RegExp("^" + match.replace(/\*/g, ".*") + "$"); return ["0", [...new Set([...store.keys(), ...zsets.keys()])].filter((k) => re.test(k))]; }
  // zadd(clé, [{ nx }], { score, member }…), comme @upstash/redis
  async zadd(k, ...args) {
    const opts = args[0] && !("member" in args[0]) ? args.shift() : {};
    const z = zset(k);
    let n = 0;
    for (const { score, member } of args) {
      if (opts.nx && z.has(String(member))) continue;
      if (!z.has(String(member))) n++;
      z.set(String(member), Number(score));
    }
    return n;
  }
  async zcard(k) { return zsets.get(k)?.size ?? 0; }
  async zincrby(k, inc, m) { const z = zset(k); z.set(String(m), (z.get(String(m)) || 0) + Number(inc)); return z.get(String(m)); }
  async zrange(k, start, stop, { rev = false, withScores = false } = {}) {
    const sorted = [...(zsets.get(k) || [])].sort((a, b) => (rev ? b[1] - a[1] : a[1] - b[1]));
    const sliced = sorted.slice(start, stop === -1 ? undefined : stop + 1);
    return withScores ? sliced.flat() : sliced.map(([m]) => m);
  }
}
