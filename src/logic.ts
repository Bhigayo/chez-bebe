// The rules of Chez Bébé: crowns, streaks, the court record, quiet days and the timeline.
// Worked out from what's stored, so nothing can drift out of step.

import type { Doodle, DoodleGuess, Stroke, Iou, MonthsaryStatus, Thought, PassportMatch, PassportProgress, PassportReady, Swipe, Case, Checkin, Duel, Envelope, Goal, Greeting, Here, KeyDate, Member, Occasion, Tables, VaultKey, VaultUnlock, Who } from "./types";

/** "Today" is the same for both of you: the UK date. */
export const dayKey = (d: Date | string = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(typeof d === "string" ? new Date(d) : d);

const addDays = (key: string, n: number) => {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

export const partnerOf = (members: Member[], userId: string) => members.find((m) => m.user_id !== userId) ?? null;
export const memberWho = (members: Member[], who: Who) => members.find((m) => m.who === who) ?? null;

const latestBy = <T extends { by: string; created_at: string }>(rows: T[], by: string, now: Date) => {
  const today = dayKey(now);
  return rows.filter((r) => r.by === by && dayKey(r.created_at) === today).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
};
export const checkinToday = (rows: Checkin[], by: string, now = new Date()) => latestBy(rows, by, now);
export const greetingToday = (rows: Greeting[], by: string, now = new Date()) => latestBy(rows, by, now);

/** Days in a row, counting back from today (or yesterday, if today isn't done yet). */
export function streak(days: Iterable<string>, now = new Date()) {
  const set = new Set(days);
  let day = dayKey(now);
  if (!set.has(day)) day = addDays(day, -1);
  let n = 0;
  while (set.has(day)) {
    n++;
    day = addDays(day, -1);
  }
  return n;
}
export const greetingStreak = (rows: Greeting[], by: string, now = new Date()) => streak(rows.filter((g) => g.by === by).map((g) => dayKey(g.created_at)), now);

/** A rough day: banter pauses for them until tomorrow, or until they say it's better. */
export const isQuiet = (rows: Checkin[], userId: string, now = new Date()) => checkinToday(rows, userId, now)?.mood === "rain";

/** The latest "I'm here" from someone, if it was in the last 6 hours. */
export const recentHere = (rows: Here[], from: string, now = new Date()) =>
  rows.filter((h) => h.by === from && now.getTime() - Date.parse(h.created_at) < 6 * 3600_000).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;

/** Who won each day's puzzle. Today's is only decided once you've both finished. */
export function duelResults(duels: Duel[], members: Member[], now = new Date()) {
  const today = dayKey(now);
  const days = new Map<string, { times: Record<string, Duel>; winner: string | null }>();
  for (const d of duels) {
    const day = days.get(d.day) ?? { times: {}, winner: null };
    // Only the first finish counts
    if (!day.times[d.by] || d.created_at < day.times[d.by].created_at) day.times[d.by] = d;
    days.set(d.day, day);
  }
  const wins: Record<string, number> = Object.fromEntries(members.map((m) => [m.user_id, 0]));
  for (const [key, day] of days) {
    const finished = Object.values(day.times);
    if (key === today && finished.length < members.length) continue;
    if (key > today) continue;
    // Fastest wins; mistakes cost 10 seconds each
    const score = (d: Duel) => d.seconds + d.mistakes * 10;
    const best = finished.reduce((a, b) => (score(b) < score(a) ? b : a));
    const tie = finished.filter((d) => score(d) === score(best)).length > 1;
    if (!tie) {
      day.winner = best.by;
      wins[best.by] = (wins[best.by] ?? 0) + 1;
    }
  }
  return { days, wins };
}

/** Who has won the most cases. Guilty means the accuser wins; pardoned means the accused does. */
export function courtRecord(cases: Case[], members: Member[]) {
  const wins: Record<string, number> = Object.fromEntries(members.map((m) => [m.user_id, 0]));
  for (const c of cases) {
    const winner = caseWinner(c, members);
    if (winner) wins[winner] = (wins[winner] ?? 0) + 1;
  }
  return wins;
}
export function caseWinner(c: Case, members: Member[]) {
  if (c.verdict === "guilty") return c.by;
  if (c.verdict === "pardoned") return partnerOf(members, c.by)?.user_id ?? null;
  return null;
}

export const CROWNS = { checkin: 5, greeting: 10, decree: 10, duel: 20, case: 15, lore: 3 } as const;

/** Crowns each of you has earned, and what for. */
export function crowns(t: Tables, members: Member[], now = new Date()) {
  const result: Record<string, { total: number; parts: Record<keyof typeof CROWNS, number> }> = {};
  const once = (rows: { by: string; created_at: string }[], by: string) => new Set(rows.filter((r) => r.by === by).map((r) => dayKey(r.created_at))).size;
  const duel = allDuelWins(t, members, now);
  const court = courtRecord(t.cases, members);
  for (const m of members) {
    const other = partnerOf(members, m.user_id)?.user_id;
    const parts = {
      checkin: once(t.checkins, m.user_id) * CROWNS.checkin,
      greeting: once(t.greetings, m.user_id) * CROWNS.greeting,
      // A decree counts for the one who carried it out
      decree: t.decrees.filter((d) => d.done_at && d.by === other).length * CROWNS.decree,
      duel: (duel[m.user_id] ?? 0) * CROWNS.duel,
      case: (court[m.user_id] ?? 0) * CROWNS.case,
      lore: t.lore.filter((l) => l.by === m.user_id).length * CROWNS.lore,
    };
    result[m.user_id] = { total: Object.values(parts).reduce((a, b) => a + b, 0), parts };
  }
  return result;
}

/** Goals for her are earned by him, and the other way round. Crowns fill them in order, oldest first. */
export function goalProgress(goals: Goal[], members: Member[], earned: Record<string, { total: number }>) {
  const out = new Map<string, { saved: number; target: number; achieved: boolean; earner: Member | null }>();
  for (const who of ["her", "him"] as Who[]) {
    const earner = members.find((m) => m.who !== who) ?? null;
    let left = earner ? earned[earner.user_id]?.total ?? 0 : 0;
    for (const g of goals.filter((x) => x.for_who === who).sort((a, b) => a.created_at.localeCompare(b.created_at))) {
      const saved = Math.min(left, g.target);
      left -= saved;
      out.set(g.id, { saved, target: g.target, achieved: saved >= g.target, earner });
    }
  }
  return out;
}

export type Upcoming = { title: string; date: string; inDays: number; note: string | null; kind: "yearly" | "monthly" | "once" | "first-meeting"; years?: number; months?: number };

const nextYearly = (date: string, today: string) => {
  const [, m, d] = date.split("-");
  let y = Number(today.slice(0, 4));
  let next = `${y}-${m}-${d}`;
  if (next < today) next = `${++y}-${m}-${d}`;
  return next;
};
const monthsBetween = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
const nextMonthly = (date: string, today: string) => {
  const day = Math.min(Number(date.slice(8, 10)), 28);
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  let next = `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  if (next < today) {
    m = m === 12 ? 1 : m + 1;
    if (m === 1) y++;
    next = `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  return next;
};

/** What's coming up, soonest first. Today's moments have inDays 0. */
export function upcoming(dates: KeyDate[], firstMeeting: string | null, now = new Date()): Upcoming[] {
  const today = dayKey(now);
  const list: Upcoming[] = [];
  for (const d of dates) {
    if (d.kind === "once") {
      if (d.date >= today) list.push({ title: d.title, date: d.date, inDays: daysBetween(today, d.date), note: d.note, kind: "once" });
      continue;
    }
    if (d.date > today) {
      list.push({ title: d.title, date: d.date, inDays: daysBetween(today, d.date), note: d.note, kind: "once" });
      continue;
    }
    const y = nextYearly(d.date, today);
    list.push({ title: d.title, date: y, inDays: daysBetween(today, y), note: d.note, kind: "yearly", years: Number(y.slice(0, 4)) - Number(d.date.slice(0, 4)) });
    if (d.kind === "anniversary") {
      const m = nextMonthly(d.date, today);
      const months = monthsBetween(d.date, m);
      // The yearly one already covers whole years
      if (months % 12 !== 0) list.push({ title: d.title, date: m, inDays: daysBetween(today, m), note: d.note, kind: "monthly", months });
    }
  }
  if (firstMeeting && firstMeeting >= today) list.push({ title: "The first time in the same room", date: firstMeeting, inDays: daysBetween(today, firstMeeting), note: null, kind: "first-meeting" });
  return list.filter((u) => u.inDays > 0 || u.kind === "first-meeting" || (u.years ?? 1) > 0 || (u.months ?? 1) > 0).sort((a, b) => a.inDays - b.inDays);
}

/** "2 months, 5 days" since a date. */
export function together(since: string, now = new Date()) {
  const today = dayKey(now);
  if (since > today) return null;
  let months = monthsBetween(since, today);
  if (Number(today.slice(8, 10)) < Number(since.slice(8, 10))) months--;
  const anchor = new Date(`${since}T12:00:00Z`);
  anchor.setUTCMonth(anchor.getUTCMonth() + months);
  const days = daysBetween(anchor.toISOString().slice(0, 10), today);
  return { months, days, total: daysBetween(since, today) };
}

export const plural = (n: number, word: string, many = word.endsWith("y") && !/[aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies` : `${word}s`) => `${n} ${n === 1 ? word : many}`;

/* ---------- The Vault (the database decides for real; this is for showing it) ---------- */
export const letterReady = (e: Pick<Envelope, "seal" | "open_on">, unlocks: VaultUnlock[], now = new Date()) =>
  e.seal === "when" || e.seal === "now" ? true : e.seal === "date" ? !!e.open_on && e.open_on <= dayKey(now) : unlocks.some((u) => u.occasion === e.seal);

/** Who has turned their key for an occasion, in the last 24 hours. */
export const keysTurned = (keys: VaultKey[], occasion: Occasion, now = new Date()) =>
  keys.filter((k) => k.occasion === occasion && now.getTime() - Date.parse(k.turned_at) < 24 * 3600_000).map((k) => k.user_id);

/* ---------------- Passport ---------------- */
/** Every country you both want: yes from both, or a Super Like from either. Only once both have swiped. */
export function passportMatches(swipes: Swipe[], members: Member[]): PassportMatch[] {
  const him = memberWho(members, "him")?.user_id;
  const her = memberWho(members, "her")?.user_id;
  const hers = new Map(swipes.filter((s) => s.by === her).map((s) => [s.country, s]));
  const out: PassportMatch[] = [];
  for (const a of swipes) {
    if (a.by !== him) continue;
    const b = hers.get(a.country);
    if (!b) continue;
    if (!(a.choice === "super" || b.choice === "super" || (a.choice === "yes" && b.choice === "yes"))) continue;
    const super_by = a.choice === "super" && b.choice === "super" ? "both" : a.choice === "super" ? "him" : b.choice === "super" ? "her" : null;
    out.push({ country: a.country, matched_at: a.created_at > b.created_at ? a.created_at : b.created_at, super_by });
  }
  return out.sort((x, y) => x.matched_at.localeCompare(y.matched_at));
}

export const passportProgress = (swipes: Swipe[], ready: PassportReady[], members: Member[]): PassportProgress[] =>
  members.map((m) => ({
    who: m.who,
    swiped: swipes.filter((s) => s.by === m.user_id).length,
    sealed: ready.some((r) => r.user_id === m.user_id),
    super_used: swipes.some((s) => s.by === m.user_id && s.choice === "super"),
  }));

/** The deck in your own order: shuffled the same way every time for you, differently for them. */
export function deckFor<T>(userId: string, items: T[]): T[] {
  let h = 2166136261;
  for (const ch of userId) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const rand = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/* ---------------- Monthsary ---------------- */
/** Three questions a month: one looking back, one to confess, one looking ahead. A new set every month. */
export const MONTHSARY_QUESTIONS = {
  back: [
    "Best moment this month",
    "When did you laugh hardest at me this month?",
    "A message from me this month that you read more than once",
    "When did you miss me most this month?",
    "The moment you felt closest to me this month",
    "A small thing I did that made your day",
    "When were you most proud of me this month?",
    "The funniest argument we had this month",
    "Your favourite voice note from me this month",
    "Something from this month you'll want to remember in ten years",
    "What surprised you most about us this month?",
    "Something I did this month that you never mentioned",
  ],
  tell: [
    "Something you've never told me",
    "Something you pretended not to care about",
    "A time you were right but let me win",
    "Something you've been meaning to ask me",
    "A habit of mine you secretly like",
    "What you really thought the first time we spoke",
    "Something you've looked up because of me",
    "A guilty plea you've been holding back",
    "Something you want me to know but never say",
    "The thing I do that makes you smile when I'm not looking",
    "Something you're a little nervous about",
    "Something you'd change about how we talk",
  ],
  ahead: [
    "One thing I want us to do next month",
    "A promise for the month ahead",
    "Something you want me to do more of",
    "A place we should add to the Board",
    "A decree you're planning to issue",
    "Something you want to do the first time we're in the same room",
    "A goal for us next month",
    "A question you want me to answer next month",
    "A small tradition we should start",
    "What should we celebrate next month?",
    "One thing you'd plan for our first day together",
    "Something you want to learn about me",
  ],
};

export const monthsaryQuestions = (month: number): [string, string, string] => {
  const i = (month - 1) % 12;
  return [MONTHSARY_QUESTIONS.back[i], MONTHSARY_QUESTIONS.tell[i], MONTHSARY_QUESTIONS.ahead[i]];
};

/** The date of a month's monthsary: the same day as the anniversary, n months on (the 28th at most). */
export function monthsaryDate(anniversary: string, month: number) {
  const day = Math.min(Number(anniversary.slice(8, 10)), 28);
  const total = Number(anniversary.slice(0, 4)) * 12 + Number(anniversary.slice(5, 7)) - 1 + month;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** This month's monthsary: which one it is, and whether today is the day. Null before the first one. */
export function monthsaryNow(anniversary: string | null, now = new Date()) {
  if (!anniversary) return null;
  const today = dayKey(now);
  let month = 0;
  while (monthsaryDate(anniversary, month + 1) <= today) month++;
  if (month < 1) return null;
  const date = monthsaryDate(anniversary, month);
  return { month, date, today: date === today };
}

/** Who has answered a month. Their answers only show once both have. */
export function monthsaryState(status: MonthsaryStatus[], month: number, me: Who) {
  const mine = status.some((s) => s.month === month && s.who === me);
  const theirs = status.some((s) => s.month === month && s.who !== me);
  return { mine, theirs, both: mine && theirs };
}

/* ---------------- IOUs ---------------- */
/** How many each of you still owes: accepted and not yet paid. */
export function iouTally(ious: Iou[]): Record<Who, number> {
  const out: Record<Who, number> = { her: 0, him: 0 };
  for (const i of ious) if (i.status === "accepted") out[i.owed_by]++;
  return out;
}
/** The one who's owed: the other one from whoever owes it. */
export const owedTo = (i: Pick<Iou, "owed_by">): Who => (i.owed_by === "her" ? "him" : "her");

/* ---------------- Same Sky ---------------- */
/** Minutes ahead of UTC in a time zone, right now. */
export function tzOffset(tz: string, now = new Date()) {
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
        .formatToParts(now)
        .map((p) => [p.type, p.value]),
    );
    const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    return Math.round((local - Math.floor(now.getTime() / 60_000) * 60_000) / 60_000);
  } catch {
    return 0;
  }
}

/** "1 hour ahead of you", "30 minutes behind you", or "the same time as you". */
export function apart(myTz: string, theirTz: string, now = new Date()) {
  const diff = tzOffset(theirTz, now) - tzOffset(myTz, now);
  if (diff === 0) return "the same time as you";
  const h = Math.floor(Math.abs(diff) / 60);
  const m = Math.abs(diff) % 60;
  const amount = [h ? plural(h, "hour") : "", m ? plural(m, "minute") : ""].filter(Boolean).join(" ");
  return `${amount} ${diff > 0 ? "ahead of" : "behind"} you`;
}

/** Minutes past midnight in a time zone. */
export const localMinutes = (tz: string, now = new Date()) => {
  const utc = now.getUTCHours() * 60 + now.getUTCMinutes();
  return (((utc + tzOffset(tz, now)) % 1440) + 1440) % 1440;
};
export const clockIn = (tz: string, now = new Date()) => {
  const m = localMinutes(tz, now);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export type Phase = "night" | "dawn" | "day" | "dusk";
/** Night, dawn, day or dusk, from the local time and that day's sunrise and sunset (minutes past midnight). */
export function skyPhase(minutes: number, sunrise = 390, sunset = 1110): Phase {
  if (Math.abs(minutes - sunrise) <= 40) return "dawn";
  if (Math.abs(minutes - sunset) <= 40) return "dusk";
  return minutes > sunrise && minutes < sunset ? "day" : "night";
}

/** Open-Meteo's weather codes, in words, plus what to draw. */
export function weatherWord(code: number): { word: string; draw: "clear" | "cloud" | "rain" | "storm" | "snow" | "fog" } {
  if (code === 0) return { word: "Clear", draw: "clear" };
  if (code <= 2) return { word: "A few clouds", draw: "cloud" };
  if (code === 3) return { word: "Cloudy", draw: "cloud" };
  if (code === 45 || code === 48) return { word: "Foggy", draw: "fog" };
  if (code >= 51 && code <= 57) return { word: "Drizzle", draw: "rain" };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { word: "Rain", draw: "rain" };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { word: "Snow", draw: "snow" };
  if (code >= 95) return { word: "Thunder", draw: "storm" };
  return { word: "Mixed", draw: "cloud" };
}

/** "Thinking of you"s sent today (UK day), and the latest from someone in the last hour. */
export const thoughtsToday = (rows: Thought[], by: string, now = new Date()) => rows.filter((r) => r.by === by && dayKey(r.created_at) === dayKey(now)).length;
export const recentThought = (rows: Thought[], from: string, now = new Date(), withinMin = 60) =>
  rows.filter((r) => r.by === from && now.getTime() - Date.parse(r.created_at) < withinMin * 60_000).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;

/* ---------------- Daily Doodle ---------------- */
/** Words to draw: everyday things, plus a few of yours. */
export const DOODLE_WORDS = [
  // yours
  "castle", "jollof", "crown", "gavel", "passport", "suya", "puff puff", "aeroplane", "wedding ring", "good morning", "voice note", "Birmingham", "Abuja", "GTA", "Her Majesty",
  // everyday
  "apple", "banana", "pineapple", "watermelon", "pizza", "burger", "ice cream", "cupcake", "doughnut", "popcorn", "egg", "cheese", "carrot", "mushroom", "chilli",
  "cat", "dog", "fish", "shark", "whale", "octopus", "snail", "spider", "butterfly", "bee", "owl", "penguin", "giraffe", "elephant", "lion", "snake", "frog", "camel", "dinosaur", "unicorn",
  "house", "bridge", "lighthouse", "tent", "igloo", "pyramid", "windmill", "volcano", "island", "mountain", "rainbow", "tornado", "snowman", "moon", "sun", "star", "cloud", "lightning",
  "car", "bus", "train", "bicycle", "rocket", "boat", "submarine", "helicopter", "skateboard", "traffic light",
  "phone", "laptop", "headphones", "camera", "television", "lightbulb", "clock", "key", "lock", "umbrella", "glasses", "backpack", "scissors", "toothbrush", "candle", "balloon", "kite", "gift",
  "guitar", "drum", "trophy", "football", "basketball", "medal", "dice", "chess", "magnet", "anchor", "compass", "map", "envelope", "stamp", "telescope",
  "ghost", "robot", "alien", "pirate", "mermaid", "dragon", "wizard", "superhero", "zombie", "vampire",
  "heart", "kiss", "hug", "sleep", "dream", "rain", "snow", "fire", "smile", "tears", "laugh",
  "bed", "sofa", "door", "window", "stairs", "ladder", "chair", "mirror", "shower", "fridge", "toaster", "kettle", "teapot",
  "tree", "flower", "cactus", "palm tree", "leaf", "rose", "sunflower", "mushroom",
];

/** Three words to choose from (random each time). */
export function doodleChoices(rand = Math.random) {
  const pool = [...new Set(DOODLE_WORDS)];
  const out: string[] = [];
  while (out.length < 3) {
    const w = pool[Math.floor(rand() * pool.length)];
    if (!out.includes(w)) out.push(w);
  }
  return out;
}

/** What's on the paper at a moment in the replay: strokes so far (each cut to that moment), after undos and clears. */
export function strokesAt(strokes: Stroke[], t = Infinity) {
  const shown: { c: string; w: number; p: number[] }[] = [];
  for (const s of strokes) {
    if (s.k === "u") {
      if (s.t <= t) shown.pop();
      continue;
    }
    if (s.k === "x") {
      if (s.t <= t) shown.length = 0;
      continue;
    }
    if (s.p.length < 3 || s.p[2] > t) continue;
    if (t === Infinity) {
      shown.push(s);
      continue;
    }
    let end = s.p.length;
    for (let i = 2; i < s.p.length; i += 3) {
      if (s.p[i] > t) {
        end = i - 2;
        break;
      }
    }
    shown.push({ c: s.c, w: s.w, p: s.p.slice(0, end) });
  }
  return shown;
}

/** Points for guessing right: 100 at once, down to 10, over the drawing plus 30 seconds (the server keeps the real score). */
export const doodlePoints = (atMs: number, durationMs: number) => Math.max(10, Math.round(100 * (1 - atMs / (durationMs + 30_000))));

/**
 * Who won each day's doodle. Your score: what you scored guessing theirs, plus half of what they scored guessing yours
 * (so drawing well pays too). Decided once you've both drawn and both guessed.
 */
export function doodleResults(doodles: Doodle[], guesses: DoodleGuess[], members: Member[]) {
  const days = new Map<string, { score: Record<string, number>; winner: string | null; done: boolean }>();
  const wins: Record<string, number> = Object.fromEntries(members.map((m) => [m.user_id, 0]));
  const byDay = new Map<string, Doodle[]>();
  for (const d of doodles) byDay.set(d.day, [...(byDay.get(d.day) ?? []), d]);
  for (const [day, list] of byDay) {
    const score: Record<string, number> = Object.fromEntries(members.map((m) => [m.user_id, 0]));
    let finished = 0;
    for (const d of list) {
      const g = guesses.find((x) => x.doodle_id === d.id && x.finished_at);
      if (!g) continue;
      finished++;
      score[g.by] = (score[g.by] ?? 0) + g.points;
      score[d.by] = (score[d.by] ?? 0) + Math.floor(g.points / 2);
    }
    const done = members.length === 2 && list.length === 2 && finished === 2;
    let winner: string | null = null;
    if (done) {
      const [a, b] = members.map((m) => m.user_id);
      if (score[a] !== score[b]) winner = score[a] > score[b] ? a : b;
      if (winner) wins[winner]++;
    }
    days.set(day, { score, winner, done });
  }
  return { days, wins };
}

/** Days won in the Duel: the old Sudoku days and the doodle days together. */
export function allDuelWins(t: Tables, members: Member[], now = new Date()) {
  const a = duelResults(t.duels, members, now).wins;
  const b = doodleResults(t.doodles, t.doodle_guesses, members).wins;
  return Object.fromEntries(members.map((m) => [m.user_id, (a[m.user_id] ?? 0) + (b[m.user_id] ?? 0)]));
}
