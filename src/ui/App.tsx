import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { type Game, type Snapshot, SPEED_LABELS } from '../app/game';
import type { GrowthParams } from '../engine/types';

function Meter({ value }: { value: number }) {
  const cls = value < 0.2 ? 'meter low' : value < 0.4 ? 'meter mid' : 'meter';
  return (
    <span className={cls} aria-hidden="true">
      <span style={{ width: `${Math.round(value * 100)}%` }} />
    </span>
  );
}

function Btn(p: { label: string; icon: string; onClick: () => void; active?: boolean; level?: number; disabled?: boolean; title?: string }) {
  return (
    <button className={'btn' + (p.active ? ' on' : '')} onClick={p.onClick} disabled={p.disabled} title={p.title ?? p.label} aria-pressed={p.active}>
      <span className="ico" aria-hidden="true">{p.icon}</span>
      <span className="lbl">{p.label}</span>
      {p.level !== undefined && <Meter value={p.level} />}
    </button>
  );
}

function Slider(p: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt?: (v: number) => string }) {
  return (
    <label className="row">
      <span>{p.label}</span>
      <input type="range" min={p.min} max={p.max} step={p.step} value={p.value} onChange={(e) => p.onChange(Number(e.target.value))} />
      <output>{p.fmt ? p.fmt(p.value) : p.value.toFixed(2)}</output>
    </label>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Advanced({ game, s, close }: { game: Game; s: Snapshot; close: () => void }) {
  const [seed, setSeed] = useState(String(s.seed));
  useEffect(() => setSeed(String(s.seed)), [s.seed]);
  const P = (k: keyof GrowthParams, label: string, min = 0.5, max = 1.8) => <Slider key={k} label={label} value={s.params[k]} min={min} max={max} step={0.05} onChange={(v) => game.setParam(k, v)} fmt={(v) => `×${v.toFixed(2)}`} />;
  const hh = Math.floor(s.hour), mm = Math.floor((s.hour - hh) * 60);
  return (
    <aside className="panel" role="dialog" aria-label="Advanced">
      <header>
        <h2>Advanced</h2>
        <button className="x" onClick={close} aria-label="Close">×</button>
      </header>
      <Section title="Seed">
        <div className="row">
          <input className="seed" inputMode="numeric" value={seed} onChange={(e) => setSeed(e.target.value.replace(/\D/g, '').slice(0, 9))} aria-label="Seed" />
          <button className="small" onClick={() => game.newPlant(Number(seed))}>Grow this seed</button>
        </div>
        <p className="hint">The same seed always gives the same plant. Sowing a seed replaces the current plant.</p>
      </Section>
      <Section title="Care">
        <label className="row check">
          <input type="checkbox" checked={s.carefree} onChange={(e) => game.setCarefree(e.target.checked)} />
          <span>Care-free growth</span>
        </label>
        <p className="hint">When on, the plant stays healthy and keeps growing well without watering, misting or feeding. You can still feed pitchers for fun.</p>
      </Section>
      <Section title="Support">
        <label className="row check">
          <input type="checkbox" checked={s.params.support !== 0} onChange={(e) => game.setSupport(e.target.checked)} />
          <span>A shrub to climb</span>
        </label>
        <p className="hint">Without it the vine trails over the ground. Changing this grows the same seed again to the same age.</p>
      </Section>
      <Section title="Growth (applies to new growth)">
        {P('growthRate', 'Growth rate', 0.3, 3)}
        {P('internode', 'Stem spacing')}
        {P('leafSize', 'Leaf size')}
        {P('pitcherSize', 'Pitcher size')}
        {P('branching', 'Branching', 0, 2)}
        {P('lightPull', 'Lean to light', 0, 3)}
      </Section>
      <Section title="Mutation and themes">
        {P('mutation', 'Mutation rate', 0, 8)}
        <p className="hint">This plant's mutation gene: {(s.mutationGene * 100).toFixed(0)}% of pitchers (now {Math.min(100, s.mutationGene * s.params.mutation * 100).toFixed(0)}% with the multiplier). A mutant has its own shape, size and colours, and may wear a theme. Applies to pitchers not yet formed.</p>
        <div className="row">
          <button className="small" onClick={() => game.shuffleThemes(true)}>Test: random themes</button>
          <button className="small" disabled={!s.themed} onClick={() => game.shuffleThemes(false)}>Natural colours</button>
        </div>
        <p className="hint">The test recolours every current pitcher with a random theme. It is only a preview: it is not saved and does not change the plant.</p>
      </Section>
      <Section title="Look">
        <Slider label="Light from" value={s.look.lightAz} min={-80} max={80} step={1} onChange={(v) => game.setLook({ lightAz: v })} fmt={(v) => (v < -3 ? `${-v}° left` : v > 3 ? `${v}° right` : 'front')} />
        <Slider label="Light height" value={s.look.lightEl} min={15} max={80} step={1} onChange={(v) => game.setLook({ lightEl: v })} fmt={(v) => `${v}°`} />
        <Slider label="Wind" value={s.look.wind} min={0.3} max={2.5} step={0.05} onChange={(v) => game.setLook({ wind: v })} fmt={(v) => `×${v.toFixed(2)}`} />
        <label className="row">
          <span>Lens (depth of field, contact shading)</span>
          <input type="checkbox" checked={s.look.lens !== false} onChange={(e) => game.setLook({ lens: e.target.checked })} />
        </label>
        <label className="row">
          <span>Dramatic colour (deep shadows, more contrast)</span>
          <input type="checkbox" checked={s.look.drama !== false} onChange={(e) => game.setLook({ drama: e.target.checked })} />
        </label>
        <label className="row">
          <span>Maximum quality (may heat a phone)</span>
          <input type="checkbox" checked={s.look.maxQuality === true} onChange={(e) => game.setLook({ maxQuality: e.target.checked })} />
        </label>
        <p className="hint">Off: two device pixels per point and 30 frames a second, which a phone can keep up without getting hot. On: the screen's full sharpness and no frame-rate limit.</p>
        <label className="row">
          <span>Reduce quality (for a slow device)</span>
          <input type="checkbox" checked={s.look.reduced === true} onChange={(e) => game.setLook({ reduced: e.target.checked })} />
        </label>
        <p className="hint">On: 60% resolution and a smaller shadow map. Nothing is lowered automatically.</p>
        <label className="row">
          <span>Time of day</span>
          <input type="range" min={0} max={24} step={0.25} value={s.look.hour ?? s.hour} onChange={(e) => game.setLook({ hour: Number(e.target.value) })} />
          <output>{String(hh).padStart(2, '0')}:{String(mm).padStart(2, '0')}</output>
        </label>
        <div className="row">
          <span className="hint">{s.look.hour === null ? 'Following your clock' : 'Overridden'}</span>
          <button className="small" disabled={s.look.hour === null} onClick={() => game.setLook({ hour: null })}>Use my clock</button>
        </div>
      </Section>
      <Section title="Statistics">
        <dl className="stats">
          <dt>Frame rate</dt><dd>{s.fps.toFixed(0)} fps</dd>
          <dt>Resolution</dt><dd>{Math.round(s.res * 100)}% ({s.renderSize[0]}×{s.renderSize[1]})</dd>
          <dt>Draw calls</dt><dd>{s.calls}</dd>
          <dt>Triangles drawn</dt><dd>{(s.triangles / 1000).toFixed(0)}k</dd>
          <dt>Plant triangles</dt><dd>{(s.plantTriangles / 1000).toFixed(0)}k</dd>
          <dt>Organs shown</dt><dd>{s.organs}</dd>
          <dt>Stems</dt><dd>{s.stems}</dd>
          <dt>Health</dt><dd>{Math.round(s.health * 100)}%</dd>
          <dt>Age</dt><dd>{s.day} days</dd>
        </dl>
        <p className="hint">Graphics: {s.gpu}</p>
        {s.softwareGpu && <p className="hint">This browser is drawing without the graphics processor, which is very slow. In Chrome, turn on "Use graphics acceleration when available" in Settings → System and restart it.</p>}
        <button className="small" onClick={() => game.resetAdvanced()}>Reset growth and look settings</button>
      </Section>
    </aside>
  );
}

export function App({ game }: { game: Game }) {
  const s = useSyncExternalStore(game.subscribe, game.getSnapshot);
  const [adv, setAdv] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const [now, setNow] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setNow(performance.now()), 500);
    return () => window.clearInterval(id);
  }, []);
  const toastOn = s.toast && now - s.toastAt < 2600 && performance.now() - s.toastAt < 2600;
  const status = s.replaying
    ? `Replaying growth · day ${s.replayDay}`
    : `${s.stage[0]!.toUpperCase()}${s.stage.slice(1)} · ${s.pitchers} pitcher${s.pitchers === 1 ? '' : 's'} · day ${s.day} · ${s.mood}`;
  return (
    <>
      <div className="top">
        <div className="title">
          <h1>Nepenthes</h1>
          <p className="status" aria-live="polite">{status}</p>
        </div>
        <div className="topbtns">
          {!s.wide && <button className="chip" onClick={() => game.home()}>Whole plant</button>}
          <button className={'chip' + (adv ? ' on' : '')} onClick={() => setAdv(!adv)}>Advanced</button>
        </div>
      </div>

      {s.selected && !s.replaying && (
        <div className="card" role="dialog" aria-label={`Pitcher ${s.selected.name}`}>
          <button className="x" onClick={() => game.select(null)} aria-label="Close">×</button>
          <h2>{s.selected.name}</h2>
          <p className="kind">{s.selected.kind}</p>
          <p className="kind">
            {s.selected.stage} · {s.selected.ageDays} days old · fed {s.selected.fedCount}× · fluid {Math.round(s.selected.fluid * 100)}%
          </p>
          <p className="hint">{s.selected.feedHint}</p>
          <div className="cardbtns">
            <button className="small primary" disabled={!s.selected.canFeed} onClick={() => game.feed(s.selected!.id)}>Feed</button>
            <button className="small" onClick={() => game.lookCloser()}>Look closer</button>
          </div>
        </div>
      )}

      {toastOn && <div className="toast" role="status">{s.toast}</div>}

      <nav className="bar" aria-label="Controls">
        {confirmNew ? (
          <div className="confirm">
            <span>Replace this plant with a new seed?</span>
            <button className="small primary" onClick={() => { setConfirmNew(false); game.newPlant(); }}>Sow new seed</button>
            <button className="small" onClick={() => setConfirmNew(false)}>Keep it</button>
          </div>
        ) : (
          <>
            <Btn label="New plant" icon="✿" onClick={() => setConfirmNew(true)} disabled={s.replaying} />
            <Btn label={s.playing ? 'Pause' : 'Grow'} icon={s.playing ? '❚❚' : '▶'} onClick={() => game.togglePlay()} active={s.playing} disabled={s.replaying} title="Play or pause time" />
            <Btn label={`Speed ${SPEED_LABELS[s.speedIdx]}`} icon="»" onClick={() => game.cycleSpeed()} disabled={s.replaying} />
            <span className="sep" />
            <Btn label="Water" icon="💧" onClick={() => game.water()} level={s.water} disabled={s.replaying} />
            <Btn label="Mist" icon="☁" onClick={() => game.mist()} level={s.mist} disabled={s.replaying} />
            <Btn label="Feed" icon="🪰" onClick={() => game.feed()} level={s.food} disabled={s.replaying} />
            <span className="sep" />
            <Btn label={s.replaying ? 'Stop' : 'Replay'} icon={s.replaying ? '■' : '↺'} onClick={() => game.replay()} active={s.replaying} title="Watch the plant grow from seed" />
            <Btn label="Photo" icon="◉" onClick={() => game.photo()} />
            <Btn label={s.sound ? 'Sound on' : 'Sound'} icon={s.sound ? '♪' : '♩'} onClick={() => game.toggleSound()} active={s.sound} />
          </>
        )}
      </nav>

      {adv && <Advanced game={game} s={s} close={() => setAdv(false)} />}

      {s.welcome && (
        <div className="veil">
          <div className="welcome" role="dialog" aria-label="Welcome">
            <h2>A seed has been sown</h2>
            <p>
              This is a <i>Nepenthes</i>, a tropical pitcher plant. It starts as a small rosette, then scrambles up a shrub as a vine, here in the mossy cloud forest it comes from. Every leaf ends in a tendril, and every tendril can grow a pitcher.
            </p>
            <p>Keep it watered and misted, and drop an insect into an open pitcher now and then. Drag to turn the plant round, scroll or pinch to zoom, drag with two fingers to slide the view, tap a pitcher to meet it.</p>
            <div className="cardbtns">
              <button className="small primary" onClick={() => game.dismissWelcome(true)}>Watch it grow</button>
              <button className="small" onClick={() => game.dismissWelcome(false)}>Start paused</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
