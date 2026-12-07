import { useLayoutEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useMonitor } from './useMonitor';
import type { Kind, Probe, Target } from './types';

const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Число, которое плавно «доезжает» до нового значения. */
function Num({ value }: { value: number | null }) {
  const el = useRef<HTMLSpanElement>(null);
  const cur = useRef({ v: 0 });
  useLayoutEffect(() => {
    if (value === null || !el.current) return;
    const node = el.current;
    if (reduce()) { node.textContent = String(value); return; }
    const tween = gsap.to(cur.current, {
      v: value, duration: 0.8, ease: 'power3.out',
      onUpdate: () => { node.textContent = String(Math.round(cur.current.v)); },
    });
    return () => { tween.kill(); };
  }, [value]);
  return value === null ? <span>—</span> : <span ref={el}>{value}</span>;
}

function Spark({ data }: { data: Probe[] }) {
  const max = Math.max(50, ...data.map((d) => d.ms ?? 0));
  const w = 160, h = 36, step = w / 29;
  const pts = data.map((d, i) => `${i * step},${d.ms === null ? h : h - 3 - (d.ms / max) * (h - 8)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="spark" preserveAspectRatio="none" aria-hidden>
      {data.map((d, i) => !d.up && <rect key={i} x={i * step - 2} y={0} width={4} height={h} className="gap" />)}
      <polyline points={pts} fill="none" />
    </svg>
  );
}

function Card({ t, h, onRemove }: { t: Target; h: Probe[]; onRemove: () => void }) {
  const ref = useRef<HTMLElement>(null);
  const last = h[h.length - 1];
  const ok = h.filter((p) => p.up);
  const avg = ok.length ? Math.round(ok.reduce((s, p) => s + (p.ms ?? 0), 0) / ok.length) : null;
  const loss = h.length ? Math.round((1 - ok.length / h.length) * 100) : 0;
  const state = !last ? 'wait' : last.up ? 'up' : 'down';

  useLayoutEffect(() => {
    if (reduce()) return;
    const tween = gsap.from(ref.current, { y: 24, opacity: 0, duration: 0.6, ease: 'power3.out' });
    return () => { tween.kill(); };
  }, []);

  // при падении узла карточка коротко «вздрагивает»
  useLayoutEffect(() => {
    if (state === 'down' && !reduce()) gsap.fromTo(ref.current, { x: -6 }, { x: 0, duration: 0.6, ease: 'elastic.out(1.2, 0.3)' });
  }, [state]);

  return (
    <article ref={ref} className={`card ${state}`}>
      <header>
        <span className="dot" />
        <div>
          <h3>{t.name}</h3>
          <p className="mono">{t.kind}://{t.host}:{t.port}</p>
        </div>
        <button className="x" onClick={onRemove} aria-label={`Удалить ${t.name}`}>×</button>
      </header>
      <div className="big mono">
        {state === 'down' ? 'нет ответа' : <><Num value={last?.ms ?? null} /><small> мс</small></>}
      </div>
      <Spark data={h} />
      <footer className="mono">
        <span>среднее <b><Num value={avg} /></b> мс</span>
        <span>потери <b>{loss}%</b></span>
      </footer>
    </article>
  );
}

export default function App() {
  const m = useMonitor();
  const root = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState({ name: '', host: '', port: '443', kind: 'https' as Kind });

  const lasts = m.targets.map((t) => m.history[t.id]?.at(-1));
  const known = lasts.filter(Boolean).length;
  const up = lasts.filter((p) => p?.up).length;
  const lat = lasts.filter((p) => p?.up && p.ms !== null).map((p) => p!.ms as number);
  const avg = lat.length ? Math.round(lat.reduce((a, b) => a + b, 0) / lat.length) : null;
  const allUp = known > 0 && up === m.targets.length;

  // единственный «большой» момент: линия пульса прорисовывается при загрузке и бежит по кругу
  useLayoutEffect(() => {
    if (reduce()) return;
    const ctx = gsap.context(() => {
      const line = document.querySelector<SVGPathElement>('.pulse path');
      if (line) {
        const len = line.getTotalLength();
        gsap.set(line, { strokeDasharray: len, strokeDashoffset: len });
        gsap.timeline()
          .to(line, { strokeDashoffset: 0, duration: 1.8, ease: 'power2.inOut' })
          .to(line, { strokeDashoffset: -len, duration: 3.2, ease: 'none', repeat: -1, repeatDelay: 0.4 });
      }
      gsap.from('.hero h1 span', { yPercent: 110, duration: 0.9, stagger: 0.08, ease: 'expo.out' });
      gsap.from('.stats > *, .add', { opacity: 0, y: 12, duration: 0.5, stagger: 0.06, delay: 0.5 });
    }, root);
    return () => ctx.revert();
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const port = Number(form.port);
    if (!form.host.trim() || !port) return;
    m.add({ name: form.name.trim() || form.host.trim(), host: form.host.trim(), port, kind: form.kind });
    setForm({ ...form, name: '', host: '' });
  };

  return (
    <div className="page" ref={root}>
      <section className="hero">
        <h1>
          <span>{known === 0 ? 'Проверяем' : allUp ? 'Всё работает.' : `${m.targets.length - up} из ${m.targets.length}`}</span>{' '}
          <span>{known === 0 ? 'узлы…' : allUp ? `${up} из ${m.targets.length} узлов отвечают` : 'узлов не отвечают'}</span>
        </h1>
        <svg className="pulse" viewBox="0 0 1200 80" preserveAspectRatio="none" aria-hidden>
          <path d="M0 40 H300 l20-8 20 8 H430 l15-36 25 72 20-36 H700 l20-8 20 8 H860 l15-36 25 72 20-36 H1200" fill="none" />
        </svg>
        <div className="stats">
          <div><b className="mono"><Num value={avg} /></b><span>средний отклик, мс</span></div>
          <div><b className="mono">{m.targets.length}</b><span>узлов под наблюдением</span></div>
          <div className="ctl">
            <label>Опрос каждые{' '}
              <select value={m.every} onChange={(e) => m.setEvery(Number(e.target.value))}>
                {[5, 15, 30, 60].map((s) => <option key={s} value={s}>{s} с</option>)}
              </select>
            </label>
            <button onClick={m.run} disabled={m.busy}>{m.busy ? 'Проверяем…' : 'Проверить сейчас'}</button>
          </div>
        </div>
      </section>

      <form className="add" onSubmit={submit}>
        <input placeholder="Название (ПК бухгалтерии)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input placeholder="Адрес: 8.8.8.8 или site.ru" required value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} />
        <input className="port" type="number" min={1} max={65535} value={form.port} onChange={(e) => setForm({ ...form, port: e.target.value })} aria-label="Порт" />
        <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Kind })} aria-label="Тип проверки">
          <option value="https">HTTPS</option><option value="http">HTTP</option><option value="tcp">TCP-порт</option>
        </select>
        <button type="submit">Добавить узел</button>
      </form>

      {m.targets.length === 0 && <p className="empty">Список пуст. Добавьте адрес выше — проверка начнётся сразу.</p>}
      <main className="grid">
        {m.targets.map((t) => <Card key={t.id} t={t} h={m.history[t.id] ?? []} onRemove={() => m.remove(t.id)} />)}
      </main>

      <p className="note">
        Проверки идут с серверов Vercel, поэтому видны только узлы, доступные из интернета. ICMP-ping в serverless недоступен — используется TCP-соединение или HTTP-запрос.
      </p>
    </div>
  );
}
