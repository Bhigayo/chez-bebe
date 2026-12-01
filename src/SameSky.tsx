// Same Sky: your time and weather next to theirs, as two little skies, and a one-tap "thinking of you".
// Weather and city search come from Open-Meteo: free, no key, nothing to set up.

import { useEffect, useState } from "react";
import { useChez } from "./data";
import { apart, clockIn, localMinutes, recentThought, skyPhase, thoughtsToday, weatherWord, type Phase } from "./logic";
import { Icon, Sheet, useAction, when } from "./ui";
import type { Member, Place } from "./types";

type Weather = { temp: number; code: number; sunrise: number | null; sunset: number | null };

const parsePlace = (v: string | null): Place | null => {
  try {
    const p = v ? (JSON.parse(v) as Place) : null;
    return p && typeof p.lat === "number" && p.tz ? p : null;
  } catch {
    return null;
  }
};
const minutesOf = (iso: string | undefined) => (iso ? Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16)) : null);

/** The weather where they are, kept for 20 minutes so the app doesn't keep asking. */
function useWeather(place: Place | null) {
  const [w, setW] = useState<Weather | null>(null);
  const key = place ? `chez:sky:${place.lat.toFixed(2)},${place.lon.toFixed(2)}` : null;
  useEffect(() => {
    if (!place || !key) return setW(null);
    let gone = false;
    try {
      const hit = JSON.parse(localStorage.getItem(key) ?? "null") as { at: number; w: Weather } | null;
      if (hit && Date.now() - hit.at < 20 * 60_000) return setW(hit.w);
    } catch {
      // fine
    }
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&current=temperature_2m,weather_code&daily=sunrise,sunset&timezone=auto&forecast_days=1`;
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j: { current: { temperature_2m: number; weather_code: number }; daily?: { sunrise?: string[]; sunset?: string[] } }) => {
        const next: Weather = { temp: Math.round(j.current.temperature_2m), code: j.current.weather_code, sunrise: minutesOf(j.daily?.sunrise?.[0]), sunset: minutesOf(j.daily?.sunset?.[0]) };
        if (gone) return;
        setW(next);
        try {
          localStorage.setItem(key, JSON.stringify({ at: Date.now(), w: next }));
        } catch {
          // fine
        }
      })
      .catch(() => !gone && setW(null));
    return () => {
      gone = true;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return w;
}

export default function SameSky() {
  const { me, partner, t, now, them, add, get } = useChez();
  const [choosing, setChoosing] = useState(false);
  const [sentAt, setSentAt] = useState(0);
  const { busy, error, run } = useAction();
  const mine = parsePlace(get(`sky:${me.who}`));
  const theirs = partner ? parsePlace(get(`sky:${partner.who}`)) : null;
  const fromThem = partner ? recentThought(t.thoughts, partner.user_id, now) : null;
  const myCount = thoughtsToday(t.thoughts, me.user_id, now);
  const theirCount = partner ? thoughtsToday(t.thoughts, partner.user_id, now) : 0;
  const justSent = Date.now() - sentAt < 60_000;
  useEffect(() => {
    if (!justSent) return;
    const id = setTimeout(() => setSentAt(0), 60_000 - (Date.now() - sentAt));
    return () => clearTimeout(id);
  }, [justSent, sentAt]);
  const pronoun = partner?.who === "him" ? "he's" : "she's";

  return (
    <section className="card same-sky">
      <div className="card-head">
        <h2>Same sky</h2>
        {(myCount > 0 || theirCount > 0) && (
          <span className="streak">
            <Icon name="us" size={13} /> {myCount + theirCount} today
          </span>
        )}
      </div>
      {fromThem && (
        <div className="thinking" role="status">
          <span className="here-heart small" aria-hidden="true">
            <Icon name="us" size={18} />
          </span>
          <span>
            <b>{them} is thinking of you</b> <small className="muted">{when(fromThem.created_at, now)}</small>
          </span>
        </div>
      )}
      <div className="skies">
        <SkyPanel who={me} place={mine} you onChoose={() => setChoosing(true)} />
        {partner && <SkyPanel who={partner} place={theirs} />}
      </div>
      {mine && theirs && (
        <p className="sky-apart small">
          It's {clockIn(theirs.tz, now)} for {them}: {apart(mine.tz, theirs.tz, now)}.
          {localMinutes(theirs.tz, now) < 360 && ` ${pronoun[0].toUpperCase()}${pronoun.slice(1)} probably asleep.`}
        </p>
      )}
      <button
        className={`btn wide think ${justSent ? "sent" : ""}`}
        disabled={busy || justSent || !partner}
        onClick={() =>
          run(async () => {
            await add("thoughts", {}, ["Chez Bébé", `${me.name} is thinking of you.`]);
            setSentAt(Date.now());
          })
        }
      >
        <Icon name={justSent ? "check" : "us"} size={18} /> {justSent ? `Sent. ${them} will see it` : "Thinking of you"}
      </button>
      {error && <p className="err">{error}</p>}
      {choosing && <ChoosePlace onClose={() => setChoosing(false)} current={mine} />}
    </section>
  );
}

function SkyPanel({ who, place, you, onChoose }: { who: Member; place: Place | null; you?: boolean; onChoose?: () => void }) {
  const { now } = useChez();
  const w = useWeather(place);
  if (!place)
    return (
      <div className="sky-panel empty">
        <Scene phase="night" draw="clear" progress={0.5} />
        <div className="sky-info">
          <b>{you ? "You" : who.name}</b>
          {you ? (
            <button className="btn small" onClick={onChoose}>
              Set your city
            </button>
          ) : (
            <small className="muted">Hasn't set a city yet</small>
          )}
        </div>
      </div>
    );
  const mins = localMinutes(place.tz, now);
  const rise = w?.sunrise ?? 390;
  const set = w?.sunset ?? 1110;
  const phase = skyPhase(mins, rise, set);
  const look = w ? weatherWord(w.code) : null;
  // How far the sun (or moon) is across the sky
  const progress = mins > rise && mins < set ? (mins - rise) / (set - rise) : ((mins - set + 1440) % 1440) / ((rise - set + 1440) % 1440 || 1);
  return (
    <div className={`sky-panel ${phase}`}>
      <Scene phase={phase} draw={look?.draw ?? "clear"} progress={progress} />
      <div className="sky-info">
        <small className="muted">{you ? "You" : who.name}</small>
        <b className="sky-time">{clockIn(place.tz, now)}</b>
        <span className="sky-place">{place.name}</span>
        <small className="muted">{look ? `${look.word}, ${w!.temp}°C` : PHASE_WORD[phase]}</small>
        {you && (
          <button className="link small" onClick={onChoose}>
            Change city
          </button>
        )}
      </div>
    </div>
  );
}

const PHASE_WORD: Record<Phase, string> = { night: "Night", dawn: "Sunrise", day: "Daytime", dusk: "Sunset" };

/** A little sky: the colour of the time of day, the sun or moon on its way across, and the weather. */
function Scene({ phase, draw, progress }: { phase: Phase; draw: ReturnType<typeof weatherWord>["draw"]; progress: number }) {
  const p = Math.min(1, Math.max(0, progress));
  const x = 18 + p * 124;
  const y = 66 - Math.sin(p * Math.PI) * 46;
  const night = phase === "night";
  const dim = draw === "cloud" || draw === "rain" || draw === "storm" || draw === "fog" || draw === "snow";
  return (
    <svg className="scene" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={`sky-${phase}`} x1="0" y1="0" x2="0" y2="1">
          {SKY[phase].map((c, i) => (
            <stop key={i} offset={`${(i / (SKY[phase].length - 1)) * 100}%`} stopColor={c} />
          ))}
        </linearGradient>
      </defs>
      <rect width="160" height="90" fill={`url(#sky-${phase})`} />
      {night && [[20, 14], [48, 26], [76, 10], [104, 22], [132, 12], [148, 34], [34, 40], [120, 44]].map(([sx, sy], i) => <circle key={i} cx={sx} cy={sy} r={i % 3 ? 0.9 : 1.3} fill="#fff" opacity={dim ? 0.25 : 0.8} />)}
      {night ? (
        <g opacity={dim ? 0.55 : 1}>
          <circle cx={x} cy={y} r="9" fill="#f7efd9" />
          <circle cx={x + 4} cy={y - 3} r="8" fill={SKY.night[0]} />
        </g>
      ) : (
        <circle cx={x} cy={y} r={phase === "day" ? 9 : 11} fill={phase === "day" ? "#ffd56b" : "#ffb06b"} opacity={dim ? 0.6 : 1} />
      )}
      <path d="M0 78 Q 40 70 80 76 T 160 72 V90 H0z" fill={night ? "#141a30" : phase === "day" ? "#6f8a6a" : "#4a3049"} opacity="0.85" />
      {(draw === "cloud" || draw === "rain" || draw === "storm" || draw === "snow") && (
        <g fill={draw === "storm" ? "#5c6070" : night ? "#7d8099" : "#fff"} opacity={night ? 0.7 : 0.92}>
          <ellipse cx="58" cy="34" rx="22" ry="9" />
          <ellipse cx="72" cy="28" rx="14" ry="10" />
          <ellipse cx="108" cy="42" rx="18" ry="7" />
          <ellipse cx="118" cy="37" rx="10" ry="7" />
        </g>
      )}
      {(draw === "rain" || draw === "storm") && (
        <g stroke={night ? "#9fb3d1" : "#5d7fa8"} strokeWidth="1.3" strokeLinecap="round" opacity="0.8">
          {[44, 54, 64, 74, 98, 108, 118].map((rx, i) => (
            <line key={i} x1={rx} y1={46 + (i % 2) * 4} x2={rx - 3} y2={56 + (i % 2) * 4} />
          ))}
        </g>
      )}
      {draw === "storm" && <path d="M70 44 l-6 12 h6 l-4 10 l11 -14 h-6 l4 -8z" fill="#ffd56b" />}
      {draw === "snow" && (
        <g fill="#fff">
          {[44, 56, 68, 80, 100, 112, 124].map((sx, i) => (
            <circle key={i} cx={sx} cy={50 + (i % 3) * 6} r="1.6" />
          ))}
        </g>
      )}
      {draw === "fog" && (
        <g stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity="0.5">
          <line x1="20" y1="44" x2="110" y2="44" />
          <line x1="44" y1="54" x2="144" y2="54" />
          <line x1="14" y1="64" x2="96" y2="64" />
        </g>
      )}
    </svg>
  );
}

const SKY: Record<Phase, string[]> = {
  night: ["#1b2140", "#2e2e58", "#4a3a68"],
  dawn: ["#7b6aa6", "#f0a48a", "#ffd7a8"],
  day: ["#6fb2e6", "#a9d4f2", "#e3f2fb"],
  dusk: ["#3f2d63", "#b5577a", "#f39c6b"],
};

type Found = { name: string; country?: string; admin1?: string; latitude: number; longitude: number; timezone: string };

function ChoosePlace({ onClose, current }: { onClose: () => void; current: Place | null }) {
  const { me, setting } = useChez();
  const [q, setQ] = useState(current?.name ?? "");
  const [found, setFound] = useState<Found[] | null>(null);
  const { busy, error, run } = useAction();
  const search = () =>
    run(async () => {
      const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q.trim())}&count=6&language=en&format=json`).catch(() => null);
      if (!r?.ok) throw new Error("Couldn't search right now. Try again in a moment.");
      setFound(((await r.json()) as { results?: Found[] }).results ?? []);
    });
  return (
    <Sheet title="Where are you?" onClose={onClose}>
      <p className="muted small">Just your city, for the time and the weather. Nothing more precise than that.</p>
      <form
        className="note-new"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) search();
        }}
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Birmingham" autoFocus />
        <button className="btn small" disabled={!q.trim() || busy}>
          {busy ? "…" : "Search"}
        </button>
      </form>
      {error && <p className="err">{error}</p>}
      {found && found.length === 0 && <p className="small muted">No city by that name. Try another spelling.</p>}
      <ul className="place-list">
        {found?.map((f) => (
          <li key={`${f.latitude},${f.longitude}`}>
            <button
              onClick={() =>
                run(async () => {
                  const place: Place = { name: f.name, country: f.country ?? null, lat: f.latitude, lon: f.longitude, tz: f.timezone };
                  await setting(`sky:${me.who}`, JSON.stringify(place));
                  onClose();
                })
              }
            >
              <b>{f.name}</b>
              <small className="muted">{[f.admin1, f.country].filter(Boolean).join(", ")}</small>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
