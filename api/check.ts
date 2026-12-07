import type { VercelRequest, VercelResponse } from '@vercel/node';
import net from 'node:net';

// Vercel не позволяет ICMP-ping, поэтому проверяем доступность через TCP-connect или HTTP(S).
const HOST_RE = /^[a-zA-Z0-9.-]{1,253}$/;
const BLOCKED = /^(localhost|127\.|0\.|169\.254\.)/;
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
    return { up: res.status < 500, ms: Math.round(performance.now() - t0), error: res.status >= 500 ? `HTTP ${res.status}` : undefined };
  } catch (e) {
    return { up: false, ms: null, error: (e as Error).name === 'TimeoutError' ? 'timeout' : 'unreachable' };
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const host = String(req.query.host ?? '');
  const port = Number(req.query.port ?? 0);
  const kind = String(req.query.kind ?? 'tcp');

  if (!HOST_RE.test(host) || BLOCKED.test(host) || !Number.isInteger(port) || port < 1 || port > 65535 || !['tcp', 'http', 'https'].includes(kind)) {
    return res.status(400).json({ up: false, ms: null, error: 'bad request' });
  }
  const result = kind === 'tcp' ? await tcp(host, port) : await http(kind, host, port);
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json(result);
}
