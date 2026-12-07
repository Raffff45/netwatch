import { useCallback, useEffect, useRef, useState } from 'react';
import type { Probe, Target } from './types';

const DEMO: Target[] = [
  { id: 'd1', name: 'Cloudflare DNS', host: '1.1.1.1', port: 53, kind: 'tcp' },
  { id: 'd2', name: 'Google DNS', host: '8.8.8.8', port: 53, kind: 'tcp' },
  { id: 'd3', name: 'GitHub', host: 'github.com', port: 443, kind: 'https' },
  { id: 'd4', name: 'Vercel', host: 'vercel.com', port: 443, kind: 'https' },
];

function load(): Target[] {
  try {
    const raw = localStorage.getItem('netwatch.targets');
    return raw ? (JSON.parse(raw) as Target[]) : DEMO;
  } catch {
    return DEMO;
  }
}

export function useMonitor() {
  const [targets, setTargets] = useState<Target[]>(load);
  const [history, setHistory] = useState<Record<string, Probe[]>>({});
  const [every, setEvery] = useState(15);
  const [busy, setBusy] = useState(false);
  const ref = useRef(targets);
  ref.current = targets;

  const run = useCallback(async () => {
    setBusy(true);
    await Promise.all(
      ref.current.map(async (t) => {
        let p: Probe;
        try {
          const q = new URLSearchParams({ host: t.host, port: String(t.port), kind: t.kind });
          const j = await (await fetch(`/api/check?${q}`)).json();
          p = { up: !!j.up, ms: j.ms ?? null, at: Date.now() };
        } catch {
          p = { up: false, ms: null, at: Date.now() };
        }
        setHistory((h) => ({ ...h, [t.id]: [...(h[t.id] ?? []), p].slice(-30) }));
      }),
    );
    setBusy(false);
  }, []);

  useEffect(() => {
    try { localStorage.setItem('netwatch.targets', JSON.stringify(targets)); } catch { /* storage unavailable */ }
  }, [targets]);

  useEffect(() => {
    run();
    const i = setInterval(run, every * 1000);
    return () => clearInterval(i);
  }, [every, run, targets.length]);

  const add = (t: Omit<Target, 'id'>) => setTargets((x) => [...x, { ...t, id: crypto.randomUUID() }]);
  const remove = (id: string) => setTargets((x) => x.filter((t) => t.id !== id));

  return { targets, history, every, setEvery, busy, run, add, remove };
}
