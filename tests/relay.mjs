// A tiny introduction server on this computer, so tests do not depend on the internet.
import { WebSocketServer } from 'ws';
export function startRelay() {
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' }), seen = [], subs = new Map();
  const fits = (f, e) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.since || e.created_at >= f.since) && Object.entries(f).every(([k, v]) => k[0] !== '#' || e.tags.some(t => t[0] === k.slice(1) && v.includes(t[1])));
  wss.on('connection', s => {
    subs.set(s, new Map()); s.on('close', () => subs.delete(s));
    s.on('message', m => {
      const [type, a, ...rest] = JSON.parse(m);
      if (type === 'REQ') { subs.get(s).set(a, rest); for (const e of seen) if (!(e.kind >= 20000 && e.kind < 30000) /* real relays never store these */ && rest.some(f => fits(f, e))) s.send(JSON.stringify(['EVENT', a, e])); s.send(JSON.stringify(['EOSE', a])); }
      if (type === 'CLOSE') subs.get(s)?.delete(a);
      if (type === 'EVENT') { seen.push(a); s.send(JSON.stringify(['OK', a.id, true, ''])); for (const [c, m] of subs) for (const [id, fs] of m) if (fs.some(f => fits(f, a))) c.send(JSON.stringify(['EVENT', id, a])); }
    });
  });
  return new Promise(ok => wss.on('listening', () => ok({ url: `ws://localhost:${wss.address().port}`, log: seen, close: () => { for (const c of wss.clients) c.terminate(); wss.close(); } })));
}
