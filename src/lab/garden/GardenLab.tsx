// The app's look on this page is hypergarden's own; this sheet adds the garden to it.
import './garden.css';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Droplet, Moon, Plus, Scissors, Search, Sprout, Sun, Trash2, X } from 'lucide-react';
import { gridMinColumn } from '@memex/core';
import { ToggleGroup } from '../../components/cards/Controls';
import ScrollRail from '../../components/cards/ScrollRail';
import Sheet from '../../components/cards/Sheet';
import { useScrollRail } from '../../components/cards/scrollRailFeed';
import { monotoneTops } from '../../components/cards/scrollRailRules';
import MasonryLayout from '../../components/stream/MasonryLayout';
import Wordmark from '../../components/ui/Wordmark';
import { useDarkMode } from '../../hooks/useDarkMode';
import { usePhone } from '../../hooks/usePhone';
import type { MasonryResult } from '../../utils/masonry';
import { setDarkMode } from '../../utils/theme';
import { BedIndex, BedRow, ColourKey, LivingBeds, UNTENDED } from './Beds';
import { Bloom } from './Bloom';
import { createGarden, flowerOf, newcomer, type Specimen } from './data';
import { GardenCard } from './GardenCard';
import { DAY, agoLong, pickWalk, seasonOf, stageOf } from './life';
import { bedOf } from './petals';
import { PetalCanvas } from './PetalCanvas';
import { setPetalStrength, swell } from './petalFluid';
import { plateDate, plateNo, type Concept } from './plate';
import { RingRail } from './RingRail';
import { Walk } from './Walk';

/*
 * /lab/garden (README.md beside this file): four “-garden” directions for
 * HyperGarden and the one that puts them together, on one made-up garden of
 * links. Dev with made-up data only, as every lab page (src/router/index.tsx).
 */

const CONCEPTS: readonly { id: Concept; name: string; line: string }[] = [
  { id: 'herbarium', name: 'Floral herbarium', line: 'Every link a numbered plate, every deck a bed with its own flower.' },
  { id: 'living', name: 'Living blooms', line: 'Fresh links bloom, then settle. Tend them or let them go.' },
  { id: 'walk', name: 'Walk the garden', line: 'A short path through links from other seasons.' },
  { id: 'rings', name: 'Fluid & growth rings', line: 'A watercolour canvas, and the years as petals and rings.' },
  { id: 'full', name: 'Full HyperGarden', line: 'The quietest part of each, together.' },
];
const isConcept = (value: string | null): value is Concept => CONCEPTS.some((one) => one.id === value);
type Mode = 'all' | 'tend' | 'prune';
/** Tending is offered a dozen at a time, longest left first: a job with an end, never a backlog. */
const HANDFUL = 12;
const number = new Intl.NumberFormat();

export const GardenLab = () => {
  const [params, setParams] = useSearchParams();
  const put = useCallback(
    (changes: Record<string, string | null>) =>
      setParams(
        (before) => {
          const next = new URLSearchParams(before);
          for (const [key, value] of Object.entries(changes)) {
            if (value === null) next.delete(key);
            else next.set(key, value);
          }
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  const asked = params.get('concept');
  const concept: Concept = isConcept(asked) ? asked : 'herbarium';
  const about = CONCEPTS.find((one) => one.id === concept) ?? CONCEPTS[0];
  const bed = params.get('bed');
  const wash = params.get('wash') === 'bloom' ? 'bloom' : 'whisper';
  const cares = concept === 'living' || concept === 'full';
  const show = params.get('show');
  const mode: Mode = cares && (show === 'tend' || show === 'prune') ? show : 'all';
  const fluid = concept === 'rings' || concept === 'full';

  /* ---------- Light and dark ---------- */

  const { isDark } = useDarkMode();
  const theme = params.get('theme');
  useLayoutEffect(() => {
    document.documentElement.dataset.garden = '';
    return () => {
      delete document.documentElement.dataset.garden;
    };
  }, []);
  useLayoutEffect(() => {
    if (theme === 'dark' || theme === 'light') setDarkMode(theme === 'dark');
  }, [theme]);
  useEffect(() => {
    document.title = `${about.name} · Garden lab · HyperGarden`;
  }, [about.name]);
  useEffect(() => {
    setPetalStrength(concept === 'full' ? 0.62 : wash === 'bloom' ? 1 : 0.8);
    swell(0.4);
  }, [concept, wash]);

  /* ---------- The garden ---------- */

  const [born] = useState(() => Date.now());
  const [items, setItems] = useState<Specimen[]>(() => createGarden(born));
  const [ahead, setAhead] = useState(0);
  // Later plantings are made “now” too, so the clock never runs behind them
  const now = Math.max(born, ...items.slice(0, 1).map((one) => one.planted)) + (concept === 'living' ? ahead : 0) * DAY;
  const [arrivals, setArrivals] = useState<Record<string, number>>({ quiet: 3, colour: 2, botany: 5, sound: 1 });
  const [text, setText] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [planted, setPlanted] = useState(false);
  const [note, setNote] = useState<{ words: string; undo?: Specimen[] } | null>(null);
  const [seed, setSeed] = useState(3);
  const [stop, setStop] = useState<number | null>(null);
  const [walkOut, setWalkOut] = useState(true);

  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(null), 6000);
    return () => window.clearTimeout(timer);
  }, [note]);
  useEffect(() => {
    if (!planted) return;
    const timer = window.setTimeout(() => setPlanted(false), 1200);
    return () => window.clearTimeout(timer);
  }, [planted]);

  const counts = useMemo(() => {
    const map = new Map<string | null, number>();
    for (const one of items) map.set(one.bed, (map.get(one.bed) ?? 0) + 1);
    return map;
  }, [items]);
  const untended = useMemo(
    () =>
      items
        .filter((one) => !one.dead && stageOf(now - one.tended) === 'dormant')
        .sort((a, b) => a.tended - b.tended)
        .slice(0, HANDFUL),
    [items, now],
  );
  const gone = useMemo(() => items.filter((one) => one.dead), [items]);
  const shown = useMemo(() => {
    const words = text.trim().toLowerCase();
    const from = mode === 'tend' ? untended : mode === 'prune' ? gone : items;
    return from.filter(
      (one) => (bed === null || (bed === UNTENDED ? one.bed === null : one.bed === bed)) && (!words || `${one.title} ${one.host} ${bedOf(one.bed)?.name ?? ''} ${one.excerpt ?? ''}`.toLowerCase().includes(words)),
    );
  }, [bed, gone, items, mode, text, untended]);
  const byId = useMemo(() => new Map(items.map((one) => [one.id, one])), [items]);
  // The path holds still while you tend along it: only wandering again lays another
  const walkIds = useMemo(() => pickWalk(createGarden(born), born, seed, flowerOf).map((one) => one.id), [born, seed]);
  const walk = useMemo(() => walkIds.flatMap((id) => byId.get(id) ?? []), [byId, walkIds]);

  const change = useCallback(
    (words: string, act: (before: Specimen[]) => Specimen[]) => {
      setItems(act(items));
      setNote({ words, undo: items });
    },
    [items],
  );
  const tend = useCallback(
    (id: string) => {
      const one = byId.get(id);
      if (one) change(one.dead ? 'Archived copy kept. It lives again.' : 'Tended. It blooms again.', (all) => all.map((each) => (each.id === id ? { ...each, tended: now, dead: false } : each)));
    },
    [byId, change, now],
  );
  const compost = useCallback((id: string) => change('Composted.', (all) => all.filter((each) => each.id !== id)), [change]);
  const replant = useCallback(
    (id: string) => {
      const one = byId.get(id);
      if (!one) return;
      change('Replanted among today’s links.', (all) => [{ ...one, planted: Date.now(), tended: Date.now() }, ...all.filter((each) => each.id !== id)]);
      setStop(null);
      swell(0.6);
    },
    [byId, change],
  );
  const welcome = useCallback(
    (id: string) => {
      const fresh = Array.from({ length: arrivals[id] ?? 0 }, (_, i) => newcomer({ bed: id, n: items.length + i + 1, at: Date.now() }));
      setItems([...fresh, ...items]);
      setArrivals({ ...arrivals, [id]: 0 });
      put({ bed: id, show: null });
      swell(0.4);
    },
    [arrivals, items, put],
  );
  const plant = (event: FormEvent) => {
    event.preventDefault();
    const title = text.trim();
    if (!title) {
      fieldRef.current?.focus();
      return;
    }
    const home = bed && bed !== UNTENDED ? bed : null;
    setItems([newcomer({ bed: home, n: items.length + 1, at: Date.now(), title }), ...items]);
    setNote({ words: home ? `Planted in ${bedOf(home)?.name}.` : 'Planted. It is in no bed yet.', undo: items });
    setText('');
    setPlanted(true);
    swell(0.6);
  };

  /* ---------- The grid and the rail ---------- */

  const phone = usePhone();
  const scroller = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const rail = useScrollRail();
  useEffect(() => rail.setOrder({ count: shown.length, dateAt: mode === 'tend' ? null : (i) => shown[i]?.planted ?? NaN }), [mode, rail, shown]);
  const onLayout = useCallback(
    (layout: MasonryResult, container: HTMLDivElement) => {
      const tops = monotoneTops(layout.y);
      rail.setPlace({ container, topAt: (i) => tops[Math.min(i, tops.length - 1)] ?? 0 });
    },
    [rail],
  );
  const plate = concept === 'herbarium';
  const grid = useMemo(() => shown.map((one) => ({ key: one.id })), [shown]);
  const estimate = useCallback(
    (key: string, width: number) => {
      const one = byId.get(key);
      if (!one) return 160;
      const lines = Math.min(plate ? 4 : 2, Math.ceil((one.title.length * 7.6) / (width - 24)));
      const pictureHeight = one.image ? (width - (plate ? 24 : 8)) * (plate ? one.ratio : 1) : 0;
      return pictureHeight + lines * (plate ? 20 : 18) + (one.excerpt ? 76 : 0) + (plate ? 104 : 50) + (mode === 'all' ? 0 : 40);
    },
    [byId, mode, plate],
  );
  const renderItem = useCallback(
    (key: string) => {
      const one = byId.get(key);
      return one ? <GardenCard one={one} concept={concept} now={now} mode={mode} onOpen={setOpenId} onTend={tend} onCompost={compost} /> : null;
    },
    [byId, compost, concept, mode, now, tend],
  );

  /* ---------- Keys: 1 to 5 the concepts, D the theme, / the field ---------- */

  const switchTo = useCallback((id: Concept) => {
    put({ concept: id, show: null, bed: null });
    setStop(null);
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [put]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]')) return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select')) return;
      const next = CONCEPTS[Number(event.key) - 1];
      if (next) switchTo(next.id);
      else if (event.key === 'd') put({ theme: isDark ? 'light' : 'dark' });
      else if (event.key === '/') {
        event.preventDefault();
        fieldRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isDark, put, switchTo]);

  const open = openId ? byId.get(openId) : undefined;
  const openBed = open ? bedOf(open.bed) : null;
  const pickBed = (next: string | null) => put({ bed: next });
  const bedProps = { counts, total: items.length, value: bed, onChange: pickBed };
  const care = (
    <div className="gd-care-chips" role="group" aria-label="Care">
      {(
        [
          ['all', 'Everything', null, 0],
          ['tend', 'Tend', <Droplet key="tend" aria-hidden="true" />, untended.length],
          ['prune', 'Prune', <Scissors key="prune" aria-hidden="true" />, gone.length],
        ] as const
      ).map(([id, name, icon, n]) => (
        <button key={id} type="button" className={`mc-ev-facet${mode === id ? ' is-on' : ''}`} aria-pressed={mode === id} onClick={() => put({ show: id === 'all' ? null : id })}>
          {icon}
          <span>{name}</span>
          {n > 0 && <span className="gd-num">{n}</span>}
        </button>
      ))}
    </div>
  );

  return (
    <div className="gd">
      <header className="gd-lab">
        <span className="gd-lab-name">Garden lab</span>
        <nav className="gd-lab-tabs" aria-label="Concepts">
          {CONCEPTS.map((one, i) => (
            <button key={one.id} type="button" aria-current={one.id === concept ? 'page' : undefined} onClick={() => switchTo(one.id)} title={one.line}>
              <span aria-hidden="true">{i + 1}</span>
              {one.name}
            </button>
          ))}
        </nav>
        <p className="gd-lab-line">{about.line}</p>
        <ToggleGroupTheme dark={isDark} onChange={(dark) => put({ theme: dark ? 'dark' : 'light' })} />
      </header>

      <div className={`mc-shell gd-shell is-${concept}`}>
        {fluid && <PetalCanvas />}
        <main ref={scroller} className="mc-shell-main" id="mc-main" tabIndex={-1}>
          <div className="mc-top">
            <span className="mc-wm">
              <Wordmark />
            </span>
            <p className="gd-tally">
              <span>
                <b>{number.format(items.length)}</b> links
              </span>
              <span>
                <b>19</b> beds
              </span>
              <span>
                <b>{number.format(counts.get(null) ?? 0)}</b> {cares ? 'in no bed' : 'untended'}
              </span>
            </p>
          </div>

          <div className="mc-page mc-cards-page mc-ev-page is-grid mc-density-compact gd-page">
            <h1 className="mc-sr-only">{about.name}</h1>
            <div className="mc-ev-head">
              {fluid && <PetalCanvas />}
              <div className="mc-ev-bar">
                <form className={`mc-field mc-ev-field${text ? '' : ' is-empty'}`} role="search" onSubmit={plant}>
                  <div className="mc-ev-input-box">
                    <span className="mc-field-glyph" aria-hidden="true">
                      <Search />
                    </span>
                    <label className="mc-sr-only" htmlFor="gd-field">
                      Search the garden, or plant a link
                    </label>
                    <input id="gd-field" ref={fieldRef} name="search" type="text" autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="Plant a link, or search the garden…" value={text} onChange={(event) => setText(event.target.value)} />
                    {text ? (
                      <button type="button" className="mc-ev-clear-btn" aria-label="Clear" onClick={() => setText('')}>
                        <X aria-hidden="true" />
                      </button>
                    ) : (
                      <kbd className="mc-kb" aria-hidden="true">
                        /
                      </kbd>
                    )}
                  </div>
                  <button type="submit" className={`mc-plus${planted ? ' is-done' : ''}`} aria-label="Plant this link">
                    <span className="mc-glyphs" aria-hidden="true">
                      <Plus />
                      <Check />
                    </span>
                  </button>
                </form>
                <div className="mc-ev-meta">
                  <p className="mc-ev-count" aria-live="polite">
                    <strong>{number.format(shown.length)}</strong> {plate ? (shown.length === 1 ? 'plate' : 'plates') : shown.length === 1 ? 'link' : 'links'}
                  </p>
                  {concept === 'walk' && (
                    <button type="button" className="mc-btn gd-walk-btn" aria-pressed={stop !== null} onClick={() => setStop(stop === null ? 0 : null)}>
                      <Bloom flower="rose" size={16} />
                      {stop === null ? 'Walk the garden' : 'Leave the path'}
                    </button>
                  )}
                  {concept === 'full' && (
                    <button
                      type="button"
                      className="mc-btn gd-walk-btn"
                      aria-pressed={walkOut}
                      onClick={() => {
                        setWalkOut(!walkOut);
                        setStop(null);
                      }}
                    >
                      <Bloom flower="rose" size={16} />
                      Walk the garden
                    </button>
                  )}
                  {concept === 'rings' && (
                    <ToggleGroup
                      label="Canvas"
                      value={wash}
                      options={[
                        { value: 'whisper', label: 'Whisper' },
                        { value: 'bloom', label: 'In bloom' },
                      ]}
                      onChange={(value) => put({ wash: value === 'bloom' ? value : null })}
                    />
                  )}
                </div>
              </div>
              {concept === 'living' && (
                <div className="gd-tools">
                  {care}
                  <p className="gd-stages" aria-label="How a link ages">
                    {(
                      [
                        [8, 'Fresh'],
                        [6, 'Open'],
                        [3, 'Settling'],
                        [0, 'Dormant'],
                      ] as const
                    ).map(([petals, name]) => (
                      <span key={name}>
                        <Bloom flower="cornflower" size={16} open={petals} />
                        {name}
                      </span>
                    ))}
                  </p>
                  <label className="gd-time">
                    <span>Let time pass</span>
                    <input type="range" min={0} max={120} step={1} value={ahead} onChange={(event) => setAhead(Number(event.target.value))} aria-valuetext={ahead ? `${ahead} days from now` : 'Today'} />
                    <output>{ahead ? `+${ahead}d` : 'Today'}</output>
                  </label>
                </div>
              )}
              {concept === 'full' && (
                <div className="gd-tools">
                  {care}
                  <BedRow {...bedProps} arrivals={arrivals} onWelcome={welcome} />
                </div>
              )}
            </div>

            {plate && (
              <>
                <BedIndex {...bedProps} />
                <div className="gd-plate-line">
                  <ColourKey />
                  <p>
                    {bed ? (bed === UNTENDED ? 'Untended' : bedOf(bed)?.name) : 'All beds'}, newest planting first
                  </p>
                </div>
              </>
            )}
            {concept === 'living' && mode === 'all' && <LivingBeds {...bedProps} items={items} now={now} arrivals={arrivals} onWelcome={welcome} />}
            {(concept === 'walk' || (concept === 'full' && walkOut && mode === 'all')) && (
              <Walk
                walk={walk}
                now={now}
                at={stop}
                slim={concept === 'full'}
                onStop={setStop}
                onClose={concept === 'full' ? () => setWalkOut(false) : undefined}
                onWander={() => {
                  setSeed(seed + 1);
                  setStop(stop === null ? null : 0);
                  swell(0.5);
                }}
                onReplant={replant}
                onOpen={setOpenId}
              />
            )}
            {mode !== 'all' && (
              <p className="gd-mode-line">
                {mode === 'tend' ? 'A handful at a time, longest left first. Tend what still matters; the rest can go.' : 'These addresses no longer answer. Keep an archived copy, or compost them.'}
              </p>
            )}

            {shown.length ? (
              <MasonryLayout
                className="mc-grid"
                items={grid}
                renderItem={renderItem}
                estimateHeight={estimate}
                sizeToken={(key) => `${key} ${byId.get(key)?.title ?? ''}`}
                scrollKey={`garden ${concept} ${mode} ${bed ?? ''} ${text}`}
                onLayout={onLayout}
                minColumnWidth={phone ? gridMinColumn('compact', true) : plate ? 250 : concept === 'full' ? 204 : gridMinColumn('compact', false)}
                measureScope={`garden-${plate ? 'plate' : 'card'}-${mode}`}
              />
            ) : (
              <div className="gd-empty">
                <Bloom flower={bedOf(bed)?.flower ?? 'sage'} size={56} open={0} />
                <h2>{mode === 'all' ? 'Nothing growing here yet' : 'All looked after'}</h2>
                <p>{text ? `No link matches “${text}”. Press Enter to plant it.` : mode === 'all' ? 'Plant a link above and it will open here.' : 'There is nothing left to do. Go and enjoy it.'}</p>
                <button
                  type="button"
                  className="mc-btn"
                  onClick={() => {
                    setText('');
                    put({ bed: null, show: null });
                  }}
                >
                  Back to everything
                </button>
              </div>
            )}
          </div>
        </main>
        {fluid && !phone ? shown.length > 24 && <RingRail scroller={scroller} items={shown} wide={concept === 'rings'} /> : <ScrollRail scroller={scroller} />}
      </div>

      <div className="gd-note-host" role="status" aria-live="polite">
        {note && (
          <div className="mc-toast hg-eink" key={note.words}>
            <span>{note.words}</span>
            {note.undo && (
              <button
                type="button"
                onClick={() => {
                  if (note.undo) setItems(note.undo);
                  setNote(null);
                }}
              >
                Undo
              </button>
            )}
          </div>
        )}
      </div>

      <Sheet open={Boolean(open)} onClose={() => setOpenId(null)} title={open?.title} width={560} titleSize="h2">
        {open && (
          <div className="gd-sheet">
            {open.image && <img src={open.image} alt="" />}
            <dl>
              <dt>Plate</dt>
              <dd>{plateNo(open.no)}</dd>
              <dt>Bed</dt>
              <dd className="is-words">
                <Bloom flower={openBed?.flower ?? null} size={16} /> {openBed?.name ?? 'Untended'}
              </dd>
              <dt>Source</dt>
              <dd translate="no">{open.host}</dd>
              <dt>Planted</dt>
              <dd>
                {plateDate(open.planted)} · {seasonOf(open.planted).season}
              </dd>
              <dt>Tended</dt>
              <dd>{open.dead ? 'The page no longer answers' : agoLong(now - open.tended)}</dd>
            </dl>
            <div className="gd-sheet-keys">
              <button
                type="button"
                className="mc-btn"
                onClick={() => {
                  tend(open.id);
                  setOpenId(null);
                }}
              >
                <Sprout aria-hidden="true" /> {open.dead ? 'Keep an archived copy' : 'Tend'}
              </button>
              <button
                type="button"
                className="mc-btn is-quiet"
                onClick={() => {
                  compost(open.id);
                  setOpenId(null);
                }}
              >
                <Trash2 aria-hidden="true" /> Compost
              </button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
};

/** Light or dark, both named, so a comparison is one press either way. */
const ToggleGroupTheme = ({ dark, onChange }: { dark: boolean; onChange: (dark: boolean) => void }) => (
  <div className="gd-lab-theme" role="group" aria-label="Theme">
    <button type="button" aria-pressed={!dark} onClick={() => onChange(false)}>
      <Sun aria-hidden="true" /> Light
    </button>
    <button type="button" aria-pressed={dark} onClick={() => onChange(true)}>
      <Moon aria-hidden="true" /> Dark
    </button>
  </div>
);
