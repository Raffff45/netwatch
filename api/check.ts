import type { VercelRequest, VercelResponse } from '@vercel/node';
import net from 'node:net';

// Vercel не позволяет ICMP-ping, поэтому проверяем доступность через TCP-connect или HTTP(S).
const ALLOWED = new Set(['tcp:1.1.1.1:53', 'tcp:8.8.8.8:53', 'https:github.com:443', 'https:vercel.com:443']);
const TIMEOUT = 3000;

type Result = { up: boolean; ms: number | null; error?: string };

function tcp(host: string, port: number): Promise<Result> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const s = new net.Socket();
    let done = false;
    const end = (up: boolean, error?: string) => {
      if (done) return;
      done = true;
      s.destroy();
      resolve({ up, ms: up ? Math.round(performance.now() - t0) : null, error });
    };
    s.setTimeout(TIMEOUT);
    s.once('connect', () => end(true));
    s.once('timeout', () => end(false, 'timeout'));
    s.once('error', (e) => end(false, e.message));
    s.connect(port, host);
  });
}

async function http(kind: string, host: string, port: number): Promise<Result> {
  const t0 = performance.now();
  try {
    const res = await fetch(`${kind}://${host}:${port}`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT + 1000),
    });
    await res.body?.cancel();
    return { up: res.status < 500, ms: Math.round(performance.now() - t0), error: res.status >= 500 ? `HTTP ${res.status}` : undefined };
  } catch (e) {
    return { up: false, ms: null, error: (e as Error).name === 'TimeoutError' ? 'timeout' : 'unreachable' };
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return res.status(405).json({ error: 'method not allowed' }); }
  const host = String(req.query.host ?? '').toLowerCase();
  const port = Number(req.query.port ?? 0);
  const kind = String(req.query.kind ?? 'tcp');

  if (!ALLOWED.has(`${kind}:${host}:${port}`)) {
    return res.status(403).json({ up: false, ms: null, error: 'target not allowed in cloud mode' });
  }
  const result = kind === 'tcp' ? await tcp(host, port) : await http(kind, host, port);
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json(result);
}
