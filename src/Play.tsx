// The Duel: Daily Doodle.
// Each day you each draw a word in 60 seconds. The other watches it replay, stroke by stroke, and guesses.
// Faster guesses score more, for both of you: you get your guessing points, plus half of what they score guessing yours.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useChez } from "./data";
import { allDuelWins, dayKey, doodleChoices, doodleResults, isQuiet, strokesAt } from "./logic";
import { store } from "./store";
import { Icon, prettyDate, Sheet, useAction } from "./ui";
import type { Doodle, DoodleGuess, Stroke } from "./types";

const DRAW_MS = 60_000;
const EXTRA_MS = 30_000;
const COLOURS = ["#241e17", "#7a1f3d", "#d64545", "#f08c3a", "#f2c94c", "#3f8f5a", "#3a6fd8", "#8a5cc7", "#8b5a2b", "#ffffff"];
const SIZES = [8, 18, 40];

export default function Play() {
  const { me, partner, t, now, them } = useChez();
  const today = dayKey(now);
  const members = [me, ...(partner ? [partner] : [])];
  const wins = allDuelWins(t, members, now);
  const results = doodleResults(t.doodles, t.doodle_guesses, members);
  const mine = t.doodles.find((d) => d.day === today && d.by === me.user_id);
  const theirs = partner ? t.doodles.find((d) => d.day === today && d.by === partner.user_id) : undefined;
  // Theirs from yesterday, if you never got round to it
  const overdue = partner ? t.doodles.find((d) => d.by === partner.user_id && d.day < today && !t.doodle_guesses.some((g) => g.doodle_id === d.id && g.finished_at) && d.day >= dayKey(new Date(now.getTime() - 86400_000))) : undefined;
  const [drawing, setDrawing] = useState(false);
  const [guessing, setGuessing] = useState<Doodle | null>(null);
  const [viewing, setViewing] = useState<Doodle | null>(null);
  const todayResult = results.days.get(today);
  const past = [...results.days.keys()].filter((d) => d !== today).sort((a, b) => b.localeCompare(a)).slice(0, 14);

  if (drawing) return <DrawPad onDone={() => setDrawing(false)} />;
  if (guessing) return <GuessPad doodle={guessing} onDone={() => setGuessing(null)} />;

  return (
    <div className="page play">
      <header className="page-head">
        <p className="kicker">Daily duel</p>
        <h1>Doodle</h1>
        <p className="muted">Draw your word in 60 seconds. {them} watches it come to life and guesses. The faster they get it, the more you both score.</p>
      </header>
      <div className="record">
        <div>
          <b>{wins[me.user_id] ?? 0}</b>
          <small>you</small>
        </div>
        <span>days won</span>
        <div>
          <b>{partner ? wins[partner.user_id] ?? 0 : 0}</b>
          <small>{them}</small>
        </div>
      </div>

      <div className="doodle-today">
        <section className="card doodle-slot">
          <small className="kicker">Your drawing</small>
          {mine ? (
            <>
              <button className="sketch-btn" onClick={() => setViewing(mine)} aria-label="Watch your drawing">
                <Sketch strokes={mine.strokes} />
              </button>
              <b className="doodle-word">{wordOf(t.doodle_words, mine.id) ?? mine.mask}</b>
              <GuessLine guess={t.doodle_guesses.find((g) => g.doodle_id === mine.id)} who={them} drawer />
            </>
          ) : (
            <>
              <div className="sketch-empty">
                <Icon name="pen" size={30} />
              </div>
              <button className="btn primary wide" onClick={() => setDrawing(true)}>
                Draw today's word
              </button>
            </>
          )}
        </section>
        <section className="card doodle-slot">
          <small className="kicker">{them}'s drawing</small>
          {theirs ? (
            (() => {
              const g = t.doodle_guesses.find((x) => x.doodle_id === theirs.id);
              return g?.finished_at ? (
                <>
                  <button className="sketch-btn" onClick={() => setViewing(theirs)} aria-label={`Watch ${them}'s drawing`}>
                    <Sketch strokes={theirs.strokes} />
                  </button>
                  <b className="doodle-word">{wordOf(t.doodle_words, theirs.id)}</b>
                  <GuessLine guess={g} who="You" />
                </>
              ) : (
                <>
                  <div className="sketch-empty sealed">
                    <span className="mask">{theirs.mask}</span>
                  </div>
                  <button className="btn primary wide" onClick={() => setGuessing(theirs)}>
                    {g ? "Keep guessing" : "Guess it"}
                  </button>
                </>
              );
            })()
          ) : (
            <>
              <div className="sketch-empty">
                <Icon name="pen" size={30} />
              </div>
              <p className="muted small center">{them} hasn't drawn yet.</p>
            </>
          )}
        </section>
      </div>

      {todayResult?.done && partner && (
        <p className="verdict-line center">
          Today: you {todayResult.score[me.user_id]}, {them} {todayResult.score[partner.user_id]}.{" "}
          <b>{todayResult.winner === me.user_id ? "You win today." : todayResult.winner ? `${them} wins today.` : "A dead heat."}</b>
        </p>
      )}
      {overdue && (
        <button className="btn wide" onClick={() => setGuessing(overdue)}>
          You haven't guessed yesterday's from {them} yet
        </button>
      )}

      {past.length > 0 && (
        <section className="card">
          <h2>The gallery</h2>
          {past.map((day) => {
            const r = results.days.get(day)!;
            const list = t.doodles.filter((d) => d.day === day).sort((a) => (a.by === me.user_id ? -1 : 1));
            return (
              <div className="gallery-day" key={day}>
                <div className="gallery-head">
                  <span>{prettyDate(day, { weekday: "short", day: "numeric", month: "short" })}</span>
                  <b>{r.winner === me.user_id ? "You won" : r.winner ? `${them} won` : r.done ? "Dead heat" : ""}</b>
                </div>
                <div className="gallery-row">
                  {list.map((d) => (
                    <button key={d.id} className="gallery-item" onClick={() => setViewing(d)}>
                      <Sketch strokes={d.strokes} />
                      <small>
                        {d.by === me.user_id ? "You" : them}: <b>{wordOf(t.doodle_words, d.id) ?? "?"}</b>
                      </small>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </section>
      )}
      {viewing && <Watch doodle={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

const wordOf = (words: { doodle_id: string; word: string }[], id: string) => words.find((w) => w.doodle_id === id)?.word ?? null;
const secs = (ms: number) => `${Math.max(0, Math.round(ms / 1000))}s`;

function GuessLine({ guess, who, drawer }: { guess?: DoodleGuess; who: string; drawer?: boolean }) {
  if (!guess) return <p className="muted small center">Waiting for {who} to guess.</p>;
  if (!guess.finished_at) return <p className="muted small center">{who} {drawer ? "is" : "are"} guessing…</p>;
  const wrong = guess.guesses.filter((g) => !(guess.solved && g.at === guess.at_ms)).map((g) => g.g);
  return (
    <div className="guess-line">
      {guess.solved ? (
        <p className="small center">
          {who} got it in <b>{secs(guess.at_ms ?? 0)}</b>. +{drawer ? Math.floor(guess.points / 2) : guess.points}
        </p>
      ) : (
        <p className="small center">{who} gave up. +0</p>
      )}
      {wrong.length > 0 && (
        <p className="muted small center wrong-list">
          Guessed {wrong.slice(0, 6).map((w) => `“${w}”`).join(", ")}
          {wrong.length > 6 ? "…" : ""}
        </p>
      )}
    </div>
  );
}

/* ---------- Drawing ---------- */

function paint(canvas: HTMLCanvasElement, list: { c: string; w: number; p: number[] }[]) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(devicePixelRatio || 1, 3);
  const size = Math.round(rect.width * dpr);
  if (!size) return;
  if (canvas.width !== size) {
    canvas.width = size;
    canvas.height = size;
  }
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fffdf8";
  ctx.fillRect(0, 0, size, size);
  const k = size / 1000;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const s of list) {
    if (s.p.length < 3) continue;
    ctx.strokeStyle = s.c;
    ctx.lineWidth = s.w * k;
    ctx.beginPath();
    ctx.moveTo(s.p[0] * k, s.p[1] * k);
    if (s.p.length === 3) ctx.lineTo(s.p[0] * k + 0.01, s.p[1] * k);
    for (let i = 3; i < s.p.length; i += 3) ctx.lineTo(s.p[i] * k, s.p[i + 1] * k);
    ctx.stroke();
  }
}

/** A finished drawing, or one part-way through when `t` is given. */
function Sketch({ strokes, t }: { strokes: Stroke[]; t?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (ref.current) paint(ref.current, strokesAt(strokes, t ?? Infinity));
  }, [strokes, t]);
  useEffect(() => {
    const redo = () => ref.current && paint(ref.current, strokesAt(strokes, t ?? Infinity));
    addEventListener("resize", redo);
    return () => removeEventListener("resize", redo);
  }, [strokes, t]);
  return <canvas ref={ref} className="sketch" />;
}

/** Replays from `from` (ms since the replay began), in real time. */
function useReplayClock(start: number | null, endMs: number) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (start === null) return;
    let raf = 0;
    const tick = () => {
      const now = Date.now() - start;
      setT(now);
      if (now < endMs) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [start, endMs]);
  return t;
}

function Watch({ doodle, onClose }: { doodle: Doodle; onClose: () => void }) {
  const { t, me, them } = useChez();
  const [start, setStart] = useState(() => Date.now());
  const time = useReplayClock(start, doodle.duration_ms + 200);
  const word = wordOf(t.doodle_words, doodle.id);
  const guess = t.doodle_guesses.find((g) => g.doodle_id === doodle.id);
  return (
    <Sheet title={word ? `“${word}”` : "Drawing"} onClose={onClose}>
      <p className="muted small">
        Drawn by {doodle.by === me.user_id ? "you" : them} on {prettyDate(doodle.day, { weekday: "long", day: "numeric", month: "long" })}
      </p>
      <div className="pad-frame">
        <Sketch strokes={doodle.strokes} t={time} />
      </div>
      {guess?.guesses.length ? (
        <ol className="guess-log">
          {guess.guesses.map((g, i) => (
            <li key={i} className={guess.solved && g.at === guess.at_ms ? "right" : ""}>
              <span>{g.g}</span>
              <small>{secs(g.at)}</small>
            </li>
          ))}
        </ol>
      ) : null}
      <button className="btn wide" onClick={() => setStart(Date.now())}>
        <Icon name="play" size={16} /> Watch again
      </button>
    </Sheet>
  );
}

function DrawPad({ onDone }: { onDone: () => void }) {
  const { me, partner, t, now, them, reload } = useChez();
  const [choices, setChoices] = useState(() => doodleChoices());
  const [word, setWord] = useState<string | null>(null);
  const [own, setOwn] = useState("");
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [colour, setColour] = useState(COLOURS[0]);
  const [size, setSize] = useState(SIZES[1]);
  const [left, setLeft] = useState(DRAW_MS);
  const events = useRef<Stroke[]>([]);
  const live = useRef<{ c: string; w: number; p: number[] } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [, bump] = useState(0);
  const { busy, error, run } = useAction();

  const elapsed = () => (startedAt === null ? 0 : Date.now() - startedAt);
  const redraw = () => canvas.current && paint(canvas.current, strokesAt(events.current));
  useLayoutEffect(() => {
    if (startedAt !== null) redraw();
  }, [startedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const finish = () =>
    run(async () => {
      if (!events.current.some((e) => e.k === "s")) throw new Error("Draw something first.");
      const duration = Math.min(elapsed(), DRAW_MS);
      await store.saveDoodle(dayKey(now), word!, events.current, Math.max(duration, 1000));
      if (partner && !isQuiet(t.checkins, partner.user_id, new Date())) void store.notify("Daily doodle", `${me.name} has drawn today's doodle. Guess it.`);
      await reload();
      onDone();
    });

  useEffect(() => {
    if (startedAt === null) return;
    const id = setInterval(() => {
      const l = DRAW_MS - (Date.now() - startedAt);
      setLeft(l);
      if (l <= 0) {
        clearInterval(id);
        void finish();
      }
    }, 200);
    return () => clearInterval(id);
  }, [startedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * 1000), Math.round(((e.clientY - r.top) / r.height) * 1000), elapsed()];
  };
  const down = (e: React.PointerEvent) => {
    if (startedAt === null || left <= 0 || busy) return;
    canvas.current!.setPointerCapture(e.pointerId);
    const s = { k: "s" as const, c: colour, w: size, p: point(e) };
    live.current = s;
    events.current.push(s);
    redraw();
  };
  const move = (e: React.PointerEvent) => {
    const s = live.current;
    if (!s) return;
    const [x, y, tt] = point(e);
    const n = s.p.length;
    if (Math.hypot(x - s.p[n - 3], y - s.p[n - 2]) < 4) return;
    s.p.push(x, y, tt);
    // Draw just the new bit
    const c = canvas.current!;
    const ctx = c.getContext("2d")!;
    const k = c.width / 1000;
    ctx.strokeStyle = s.c;
    ctx.lineWidth = s.w * k;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(s.p[n - 3] * k, s.p[n - 2] * k);
    ctx.lineTo(x * k, y * k);
    ctx.stroke();
  };
  const up = () => {
    live.current = null;
  };

  if (!word)
    return (
      <div className="page play">
        <header className="page-head">
          <p className="kicker">Daily doodle</p>
          <h1>Pick your word</h1>
          <p className="muted">Only you can see it. {them} has to guess it from your drawing.</p>
        </header>
        <div className="word-picks">
          {choices.map((w) => (
            <button key={w} className="word-pick" onClick={() => setWord(w)}>
              {w}
            </button>
          ))}
        </div>
        <button className="link center-block" onClick={() => setChoices(doodleChoices())}>
          Different words
        </button>
        <form
          className="note-new own-word"
          onSubmit={(e) => {
            e.preventDefault();
            const w = own.trim().replace(/\s+/g, " ");
            if (/[\p{L}\p{N}]/u.test(w)) setWord(w);
          }}
        >
          <input value={own} onChange={(e) => setOwn(e.target.value)} maxLength={40} placeholder="Or choose your own word" />
          <button className="btn small" disabled={!own.trim()}>
            Use it
          </button>
        </form>
        <button className="btn wide" onClick={onDone}>
          Not now
        </button>
      </div>
    );

  return (
    <div className="page play drawing">
      <div className="draw-top">
        <span>
          Draw: <b>{word}</b>
        </span>
        <span className={`draw-clock ${left < 10_000 ? "low" : ""}`}>{startedAt === null ? "60s" : `${Math.ceil(Math.max(left, 0) / 1000)}s`}</span>
      </div>
      <div className="time-bar">
        <i style={{ width: `${(Math.max(left, 0) / DRAW_MS) * 100}%` }} />
      </div>
      <div className="pad-frame">
        <canvas ref={canvas} className="sketch pad" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
        {startedAt === null && (
          <div className="pad-cover">
            <p>
              You've got 60 seconds to draw <b>{word}</b>.
            </p>
            <button className="btn primary" onClick={() => setStartedAt(Date.now())}>
              Start drawing
            </button>
            <button className="link" onClick={() => setWord(null)}>
              Pick another word
            </button>
          </div>
        )}
      </div>
      <div className="palette">
        {COLOURS.map((c) => (
          <button key={c} className={`swatch ${colour === c ? "on" : ""} ${c === "#ffffff" ? "eraser" : ""}`} style={{ background: c }} onClick={() => setColour(c)} aria-label={c === "#ffffff" ? "Rubber" : `Colour ${c}`} />
        ))}
      </div>
      <div className="tools">
        {SIZES.map((s) => (
          <button key={s} className={`size ${size === s ? "on" : ""}`} onClick={() => setSize(s)} aria-label={`Brush size ${s}`}>
            <i style={{ width: s / 2 + 4, height: s / 2 + 4 }} />
          </button>
        ))}
        <button
          className="btn small"
          disabled={startedAt === null}
          onClick={() => {
            events.current.push({ k: "u", t: elapsed() });
            redraw();
            bump((n) => n + 1);
          }}
        >
          Undo
        </button>
        <button
          className="btn small"
          disabled={startedAt === null}
          onClick={() => {
            events.current.push({ k: "x", t: elapsed() });
            redraw();
            bump((n) => n + 1);
          }}
        >
          Clear
        </button>
      </div>
      {error && <p className="err">{error}</p>}
      <button className="btn primary wide" disabled={startedAt === null || busy} onClick={() => void finish()}>
        {busy ? "Sending…" : `Done. Send it to ${them}`}
      </button>
    </div>
  );
}

/* ---------- Guessing ---------- */

function GuessPad({ doodle, onDone }: { doodle: Doodle; onDone: () => void }) {
  const { me, partner, t, them, reload } = useChez();
  const [start, setStart] = useState<number | null>(null);
  const [mask, setMask] = useState(doodle.mask);
  const [guess, setGuess] = useState("");
  const [wrong, setWrong] = useState<string[]>(() => t.doodle_guesses.find((g) => g.doodle_id === doodle.id)?.guesses.map((g) => g.g) ?? []);
  const [shake, setShake] = useState(false);
  const [result, setResult] = useState<{ word: string; points: number; at?: number } | null>(null);
  const { busy, error, run } = useAction();
  const end = doodle.duration_ms + EXTRA_MS;
  const time = useReplayClock(result ? null : start, end + 500);
  const left = end - time;

  useEffect(() => {
    void run(async () => {
      const at = await store.startGuess(doodle.id);
      setStart(Date.parse(at));
      setMask(await store.doodleHint(doodle.id));
    });
  }, [doodle.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Hints arrive halfway and at 80%
  const hintsDue = start === null ? 0 : (time >= doodle.duration_ms * 0.5 ? 1 : 0) + (time >= doodle.duration_ms * 0.8 ? 1 : 0);
  useEffect(() => {
    if (start === null || result || hintsDue === 0) return;
    store.doodleHint(doodle.id).then(setMask, () => {});
  }, [hintsDue]); // eslint-disable-line react-hooks/exhaustive-deps

  const tell = (body: string) => partner && !isQuiet(t.checkins, partner.user_id, new Date()) && void store.notify("Daily doodle", body);
  const giveUp = () =>
    run(async () => {
      const word = await store.giveUpDoodle(doodle.id);
      setResult({ word, points: 0 });
      tell(`${me.name} couldn't guess your doodle. It was “${word}”.`);
      await reload();
    });
  useEffect(() => {
    if (start !== null && !result && left <= 0 && !busy) void giveUp();
  }, [left <= 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = () => {
    const g = guess.trim();
    if (!g) return;
    setGuess("");
    void run(async () => {
      const r = await store.guessDoodle(doodle.id, g);
      if (r.correct) {
        setResult({ word: r.word!, points: r.points!, at: r.at_ms });
        tell(`${me.name} guessed your doodle in ${secs(r.at_ms ?? 0)}: “${r.word}”.`);
        await reload();
      } else {
        setWrong((w) => [...w, g]);
        setShake(true);
        setTimeout(() => setShake(false), 450);
      }
    });
  };

  return (
    <div className="page play drawing">
      <div className="draw-top">
        <span>{them}'s drawing</span>
        {!result && <span className={`draw-clock ${left < 10_000 ? "low" : ""}`}>{start === null ? "…" : `${Math.ceil(Math.max(left, 0) / 1000)}s`}</span>}
      </div>
      <div className="time-bar">
        <i style={{ width: `${result ? 0 : (Math.max(left, 0) / end) * 100}%` }} />
      </div>
      <div className="pad-frame">
        <Sketch strokes={doodle.strokes} t={result ? Infinity : time} />
        {start === null && !error && <div className="pad-cover">Getting the drawing…</div>}
      </div>
      {result ? (
        <section className="card doodle-result">
          {result.points ? (
            <>
              <p className="kicker">Got it{result.at !== undefined ? ` in ${secs(result.at)}` : ""}</p>
              <h2>{result.word}</h2>
              <p>
                +{result.points} for you, +{Math.floor(result.points / 2)} for {them}.
              </p>
            </>
          ) : (
            <>
              <p className="kicker">It was</p>
              <h2>{result.word}</h2>
              <p className="muted">No points today. {them} will be thrilled.</p>
            </>
          )}
          <button className="btn primary wide" onClick={onDone}>
            Back to the Duel
          </button>
        </section>
      ) : (
        <>
          <p className="mask big">{mask}</p>
          {time > doodle.duration_ms && <p className="muted small center">The drawing's finished. {Math.ceil(Math.max(left, 0) / 1000)} seconds of extra time.</p>}
          <form
            className={`note-new guess-form ${shake ? "shake" : ""}`}
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <input value={guess} onChange={(e) => setGuess(e.target.value)} maxLength={60} placeholder="Your guess" autoComplete="off" autoCapitalize="none" enterKeyHint="send" disabled={start === null} />
            <button className="btn primary small" disabled={!guess.trim() || start === null}>
              Guess
            </button>
          </form>
          {wrong.length > 0 && (
            <p className="muted small center wrong-list">
              Not {wrong.slice(-5).map((w) => `“${w}”`).join(", ")}
            </p>
          )}
          {error && <p className="err">{error}</p>}
          <div className="row center-row">
            <button className="link" onClick={onDone}>
              Leave (your clock keeps running)
            </button>
            <button className="link danger" disabled={busy || start === null} onClick={() => confirm("Give up? You'll get no points, and see the word.") && void giveUp()}>
              Give up
            </button>
          </div>
        </>
      )}
    </div>
  );
}
