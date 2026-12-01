// Where Chez Bébé keeps things. Your Supabase project when connected, otherwise a demo in this
// browser where you can switch between being him and her, to try both sides.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { dayKey, doodlePoints, letterReady, monthsaryNow, passportMatches, passportProgress } from "./logic";
import { COUNTRIES } from "./countries";
import { emptyTables, TABLES, type Stroke, type MonthsaryAnswer, type MonthsaryStatus, type Choice, type Envelope, type Letter, type LetterContent, type Member, type Occasion, type TableName, type Tables } from "./types";

export interface Store {
  demo: boolean;
  /** Who's signed in on this phone, or null */
  me(): Promise<Member | null>;
  members(): Promise<Member[]>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  /** Her first visit: the key from your text, then a password of her own */
  acceptKeys(email: string, key: string, newPassword: string): Promise<void>;
  load(): Promise<Tables>;
  add<K extends TableName>(table: K, row: Partial<Tables[K][number]>): Promise<Tables[K][number]>;
  edit<K extends TableName>(table: K, id: string, patch: Partial<Tables[K][number]>): Promise<void>;
  remove(table: TableName, id: string): Promise<void>;
  setting(key: string, value: string | null): Promise<void>;
  upload(file: Blob, ext: string): Promise<string>;
  url(path: string): Promise<string>;
  /** Calls back when anything changes on the other phone */
  onChange(cb: () => void): () => void;
  /** A notification on the other one's phone */
  notify(title: string, body: string, open?: "vault"): Promise<void>;
  enablePush(): Promise<"on" | "unsupported" | "denied" | "not-configured">;
  /* The Vault */
  writeLetter(l: Letter): Promise<Envelope>;
  editLetter(id: string, l: Partial<Letter>): Promise<void>;
  /** The words, photo and voice note: only once its moment has come (or if you wrote it) */
  openLetter(id: string): Promise<LetterContent>;
  /** Returns true once you've both turned your keys */
  turnKey(o: Occasion): Promise<boolean>;
  /** Tears off one "take what you need" tab; returns all the torn ones */
  tearTab(id: string, index: number): Promise<number[]>;
  /* Passport */
  swipe(country: string, choice: Choice): Promise<void>;
  /** Take a swipe back (not once it's made a match, or once your passport is sealed) */
  unswipe(country: string): Promise<void>;
  /** Seal your passport. Returns the first trip once you've both sealed yours. */
  sealPassport(): Promise<string | null>;
  /* Monthsary */
  /** Your three answers for a month. Sent is sent: they can't be changed. */
  answerMonthsary(month: number, answers: string[]): Promise<void>;
  /* Daily Doodle */
  saveDoodle(day: string, word: string, strokes: Stroke[], durationMs: number): Promise<string>;
  /** Starts your guessing clock (once). Returns when it started. */
  startGuess(id: string): Promise<string>;
  /** The word's blanks, with any letters you've earned so far */
  doodleHint(id: string): Promise<string>;
  guessDoodle(id: string, guess: string): Promise<{ correct: boolean; word?: string; points?: number; at_ms?: number }>;
  giveUpDoodle(id: string): Promise<string>;
}

const ENVELOPE = "id,created_at,by,title,seal,open_on,opened_at,envelope,envelope_photo";
const NO_DATES: TableName[] = ["doodle_words", "doodle_guesses", "settings", "vault_keys", "vault_unlocks", "passport_ready", "passport_trip"];

export class ChezError extends Error {}

/** The two accounts' sign-in names. They only need to look like emails: nothing is ever sent to them. */
export const LOGIN = { her: "her@chez-bebe.local", him: "him@chez-bebe.local" } as const;

export function friendly(e: unknown) {
  const m = (e as Error)?.message ?? String(e);
  if (/NOT_YOURS/.test(m)) return "That's for the other one to do.";
  if (/ALREADY_RULED/.test(m)) return "The court has already ruled on this case.";
  if (/STILL_SEALED/.test(m)) return "Not yet. This one is still sealed.";
  if (/duplicate key.*duels|duels_day_by/.test(m)) return "You've already played today's puzzle.";
  if (/(monthsary_\w+|ious|thoughts)\b.*(does not exist|schema cache)|(does not exist|schema cache).*(monthsary_|ious|thoughts)/.test(m)) return "Monthsary, IOUs and Same Sky aren't set up yet: run db/migrations/005-monthsary-ious-sky.sql in Supabase.";
  if (/statements\b.*(does not exist|schema cache)|(does not exist|schema cache).*statements/.test(m)) return "Statements aren't set up yet: run db/migrations/006-statements.sql in Supabase.";
  if (/(doodles|doodle_\w+)\b.*(does not exist|schema cache)|(does not exist|schema cache).*doodle/.test(m)) return "The Doodle isn't set up yet: run db/migrations/007-doodle.sql in Supabase.";
  if (/duplicate key.*doodles|doodles_day_by/.test(m)) return "You've already drawn today. Come back tomorrow.";
  if (/ALREADY_GUESSED/.test(m)) return "You've already had your go at this one.";
  if (/WRONG_DAY/.test(m)) return "That day's doodle has closed. Try today's.";
  if (/BAD_WORD/.test(m)) return "That word won't work. Letters and numbers only, up to 40.";
  if (/TOO_MANY/.test(m)) return "That's enough guesses for one drawing.";
  if (/duplicate key.*monthsary|monthsary_answers_pkey/.test(m)) return "You've already answered this month.";
  if (/IOU_CLOSED/.test(m)) return "That IOU is already settled.";
  if (/passport_\w+.*(does not exist|schema cache)|(does not exist|schema cache).*passport_/.test(m)) return "Passport isn't set up yet: run db/migrations/004-passport.sql in Supabase.";
  if (/passport_one_super/.test(m)) return "You've already used your Super Like.";
  if (/duplicate key.*passport|passport_swipes_pkey/.test(m)) return "You've already swiped on that one.";
  if (/row-level security.*passport_swipes/.test(m)) return "Your passport is sealed. No more swiping.";
  if (/Invalid login|invalid_credentials/i.test(m)) return "That key doesn't fit this door.";
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "No connection. Try again in a moment.";
  if (/row-level security|JWT/.test(m)) return "You've been signed out. Sign in again.";
  return m;
}

/* ---------------- Supabase ---------------- */
function supabaseStore(url: string, key: string): Store {
  const sb: SupabaseClient = createClient(url, key, { auth: { persistSession: true, storageKey: "chez-bebe" } });
  const signed = new Map<string, { url: string; until: number }>();
  const uid = async () => (await sb.auth.getSession()).data.session?.user.id ?? null;
  const check = <T,>(r: { data: T; error: { message: string } | null }) => {
    if (r.error) throw new ChezError(friendly(r.error));
    return r.data;
  };
  return {
    demo: false,
    async me() {
      const id = await uid();
      if (!id) return null;
      const r = await sb.from("members").select("*").eq("user_id", id).maybeSingle();
      return (r.data as Member) ?? null;
    },
    async members() {
      return check(await sb.from("members").select("*")) as Member[];
    },
    async signIn(email, password) {
      const r = await sb.auth.signInWithPassword({ email, password });
      if (r.error) throw new ChezError(friendly(r.error));
      if (!(await this.me())) {
        await sb.auth.signOut();
        throw new ChezError("This house only has two keys, and this isn't one of them.");
      }
    },
    async signOut() {
      await sb.auth.signOut();
    },
    async acceptKeys(email, key, newPassword) {
      await this.signIn(email, key);
      if (newPassword) {
        const r = await sb.auth.updateUser({ password: newPassword });
        if (r.error) throw new ChezError(friendly(r.error));
      }
      await sb.rpc("accept_keys");
    },
    async load() {
      const t = emptyTables();
      await Promise.all([
        ...TABLES.map(async (name) => {
          // Only ever the envelopes from the Vault, never the letters
          const q = sb.from(name).select(name === "vault_letters" ? ENVELOPE : "*");
          const r = NO_DATES.includes(name) ? await q : await q.order("created_at", { ascending: true });
          // Passport arrived later: until its SQL has been run, the rest of the house still works
          // (and the same for anything newer)
          if (r.error && (name.startsWith("passport_") || name.startsWith("monthsary_") || name === "ious" || name === "thoughts" || name === "statements" || name.startsWith("doodle"))) return;
          (t as Record<string, unknown>)[name] = check(r) ?? [];
        }),
        (async () => {
          const r = await sb.rpc("passport_matches");
          if (!r.error) t.passport_matches = (r.data as Tables["passport_matches"]) ?? [];
        })(),
        (async () => {
          const r = await sb.rpc("passport_progress");
          if (!r.error) t.passport_progress = (r.data as Tables["passport_progress"]) ?? [];
        })(),
        (async () => {
          const r = await sb.rpc("monthsary_status");
          if (!r.error) t.monthsary_status = (r.data as Tables["monthsary_status"]) ?? [];
        })(),
      ]);
      return t;
    },
    async add(table, row) {
      return check(await sb.from(table).insert(row as never).select().single()) as never;
    },
    async edit(table, id, patch) {
      check(await sb.from(table).update(patch as never).eq("id", id));
    },
    async remove(table, id) {
      check(await sb.from(table).delete().eq("id", id));
    },
    async setting(key, value) {
      check(await sb.from("settings").upsert({ key, value }));
    },
    async upload(file, ext) {
      const path = `${await uid()}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const r = await sb.storage.from("chez").upload(path, file, { contentType: file.type || undefined });
      if (r.error) throw new ChezError(friendly(r.error));
      return path;
    },
    async url(path) {
      const hit = signed.get(path);
      if (hit && hit.until > Date.now()) return hit.url;
      const r = await sb.storage.from("chez").createSignedUrl(path, 3600);
      if (r.error || !r.data) throw new ChezError(friendly(r.error));
      signed.set(path, { url: r.data.signedUrl, until: Date.now() + 50 * 60_000 });
      return r.data.signedUrl;
    },
    onChange(cb) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const later = () => {
        clearTimeout(timer);
        timer = setTimeout(cb, 250);
      };
      const ch = sb.channel("chez").on("postgres_changes", { event: "*", schema: "public" }, later).subscribe();
      // Catch up when the app comes back from the background
      const vis = () => document.visibilityState === "visible" && later();
      document.addEventListener("visibilitychange", vis);
      return () => {
        document.removeEventListener("visibilitychange", vis);
        void sb.removeChannel(ch);
      };
    },
    async notify(title, body, open) {
      try {
        await sb.functions.invoke("notify", { body: { title, body, url: open === "vault" ? "vault.html" : "./" } });
      } catch {
        // notifications are a bonus; the app still updates live
      }
    },
    async enablePush() {
      const vapid = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;
      if (!vapid) return "not-configured";
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return "denied";
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapid) }));
      const json = sub.toJSON();
      check(await sb.from("push_subs").upsert({ endpoint: json.endpoint, keys: json.keys }));
      return "on";
    },
    async writeLetter(l) {
      return check(await sb.from("vault_letters").insert(l).select(ENVELOPE).single()) as unknown as Envelope;
    },
    async editLetter(id, l) {
      check(await sb.from("vault_letters").update(l).eq("id", id));
    },
    async openLetter(id) {
      return check(await sb.rpc("open_letter", { p_id: id })) as LetterContent;
    },
    async turnKey(o) {
      return check(await sb.rpc("turn_key", { p_occasion: o })) as boolean;
    },
    async tearTab(id, index) {
      return check(await sb.rpc("tear_tab", { p_id: id, p_index: index })) as number[];
    },
    async swipe(country, choice) {
      check(await sb.from("passport_swipes").insert({ country, choice }));
    },
    async unswipe(country) {
      const r = check(await sb.from("passport_swipes").delete().eq("country", country).select("country"));
      if (!(r as unknown[])?.length) throw new ChezError("That one's stamped now. A stamp is a stamp.");
    },
    async sealPassport() {
      return check(await sb.rpc("passport_seal")) as string | null;
    },
    async answerMonthsary(month, answers) {
      check(await sb.from("monthsary_answers").insert({ month, answers }));
    },
    async saveDoodle(day, word, strokes, durationMs) {
      return check(await sb.rpc("doodle_save", { p_day: day, p_word: word, p_strokes: strokes, p_duration: Math.round(durationMs) })) as string;
    },
    async startGuess(id) {
      return check(await sb.rpc("doodle_start", { p_id: id })) as string;
    },
    async doodleHint(id) {
      return check(await sb.rpc("doodle_hint", { p_id: id })) as string;
    },
    async guessDoodle(id, guess) {
      return check(await sb.rpc("doodle_guess", { p_id: id, p_guess: guess })) as { correct: boolean; word?: string; points?: number; at_ms?: number };
    },
    async giveUpDoodle(id) {
      return check(await sb.rpc("doodle_give_up", { p_id: id })) as string;
    },
  };
}

function urlBase64ToUint8Array(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/* ---------------- Demo, in this browser ---------------- */
const DEMO_KEY = "chez:demo";
const AS_KEY = "chez:demo-as";
export const DEMO_HIM = "demo-him";
export const DEMO_HER = "demo-her";
const demoMembers: Member[] = [
  { user_id: DEMO_HIM, who: "him", name: "Abdulmalik", title: "Guest (on probation)", accepted_at: null },
  { user_id: DEMO_HER, who: "her", name: "Her Majesty", title: "Owner of Chez Bébé", accepted_at: null },
];

// Photos and voice notes live in the browser's own database
const idb = () =>
  new Promise<IDBDatabase>((ok, fail) => {
    const r = indexedDB.open("chez-bebe-demo", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("files");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
const idbDo = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => {
  const db = await idb();
  return new Promise<T>((ok, fail) => {
    const r = fn(db.transaction("files", mode).objectStore("files"));
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
};

function demoSeed(): Tables {
  const t = emptyTables();
  const at = (daysAgo: number, hour = 10) => {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    d.setHours(hour, 0, 0, 0);
    return d.toISOString();
  };
  let n = 0;
  const base = (by: string, created_at: string) => ({ id: `seed-${n++}`, by, created_at });
  t.dates = [
    { ...base(DEMO_HIM, at(90)), date: "2026-08-18", title: "We matched", note: "Chapter one.", kind: "yearly" },
    { ...base(DEMO_HIM, at(16)), date: "2026-11-01", title: "Together", note: "I asked. She said yes.", kind: "anniversary" },
  ];
  t.pins = [
    { ...base(DEMO_HER, at(3, 22)), title: "Eilean Donan Castle", place: "Scotland", kind: "castle", image: null, link: null, note: "This one. Obviously." },
    { ...base(DEMO_HER, at(2, 23)), title: "Château de Chambord", place: "France", kind: "castle", image: null, link: null, note: null },
    { ...base(DEMO_HIM, at(1, 21)), title: "A house by the sea", place: "Lagos", kind: "house", image: null, link: null, note: null },
  ];
  t.goals = [
    { ...base(DEMO_HER, at(10)), title: "The castle", for_who: "her", target: 5000, pin_id: t.pins[0].id },
    { ...base(DEMO_HIM, at(10)), title: "GTA 6", for_who: "him", target: 1500, pin_id: null },
  ];
  t.lore = [
    { ...base(DEMO_HIM, at(1)), kind: "quote", text: "your efforts have been noted, citizen", said_by: "her", image: null, audio: null, trim_start: null, trim_end: null, peaks: null, happened_on: null },
    { ...base(DEMO_HIM, at(2)), kind: "quote", text: "yet? … there it is", said_by: "her", image: null, audio: null, trim_start: null, trim_end: null, peaks: null, happened_on: null },
    { ...base(DEMO_HER, at(4)), kind: "moment", text: "He drew a castle. It was, allegedly, a castle.", said_by: null, image: null, audio: null, trim_start: null, trim_end: null, peaks: null, happened_on: null },
  ];
  t.greetings = [1, 2, 3].map((d) => ({ ...base(DEMO_HIM, at(d, 8)), text: "Good morning to Her Imperial Majesty.", reply: "Acknowledged.", replied_at: at(d, 9) }));
  t.saved_notes = [{ ...base(DEMO_HIM, at(5)), text: "I love you so much. My day isn't the best, but I hope yours is going better. How's it going?" }];
  t.vault_letters = [
    { ...base(DEMO_HIM, at(3)), title: "Open now!", seal: "now", open_on: null, opened_at: null, envelope: { style: "stripes" }, envelope_photo: null },
    { ...base(DEMO_HIM, at(2)), title: "For your birthday", seal: "date", open_on: "2026-12-20", opened_at: null, envelope: { style: "balloon" }, envelope_photo: null },
    { ...base(DEMO_HIM, at(2)), title: "Open when you've had a bad day", seal: "when", open_on: null, opened_at: null, envelope: { style: "clouds" }, envelope_photo: null },
    { ...base(DEMO_HIM, at(2)), title: "Open when you miss me", seal: "when", open_on: null, opened_at: null, envelope: { style: "sunburst" }, envelope_photo: null },
    { ...base(DEMO_HIM, at(1)), title: "For our wedding day", seal: "wedding", open_on: null, opened_at: null, envelope: { style: "rings" }, envelope_photo: null },
  ];
  t.cases = [
    {
      ...base(DEMO_HER, at(1, 20)),
      title: "My gut",
      charge: "My gut is telling me to be mad at you. Confess.",
      defence: "I promise I have not done anything wrong yet.",
      defended_at: at(1, 20),
      verdict: "guilty",
      sentence: "“Yet?” There it is.",
      ruled_at: at(1, 21),
    },
  ];
  // Her side of the Passport is already swiped, so his matches land as he goes
  t.passport_swipes = COUNTRIES.map((c, i) => ({
    by: DEMO_HER,
    country: c.code,
    choice: c.code === "FR" ? "super" : (i * 37) % 100 < 45 ? "yes" : "no",
    created_at: at(1, 21),
  }));
  t.settings = [
    { key: "sky:him", value: JSON.stringify({ name: "Birmingham", country: "United Kingdom", lat: 52.48, lon: -1.9, tz: "Europe/London" }) },
    { key: "sky:her", value: JSON.stringify({ name: "Abuja", country: "Nigeria", lat: 9.06, lon: 7.5, tz: "Africa/Lagos" }) },
  ];
  t.thoughts = [{ ...base(DEMO_HER, new Date(Date.now() - 12 * 60_000).toISOString()) }];
  t.ious = [
    { ...base(DEMO_HER, at(4, 21)), owed_by: "him", what: "A plate of jollof, made by you", why: "Lost the duel. Twice.", status: "accepted", answered_at: at(4, 22), paid_at: null },
    { ...base(DEMO_HIM, at(3, 20)), owed_by: "her", what: "One whole day of no teasing", why: "Lost the bet about the castle", status: "accepted", answered_at: at(3, 21), paid_at: null },
    { ...base(DEMO_HER, at(0, 8)), owed_by: "him", what: "A forehead kiss", why: "Admitted I was right", status: "pending", answered_at: null, paid_at: null },
  ];
  // Doodles: hers for today is waiting to be guessed; yesterday's are both done
  const today = dayKey(new Date());
  const yesterday = dayKey(new Date(Date.now() - 86400_000));
  const hers = { ...base(DEMO_HER, at(0, 8)), day: today, strokes: demoCastle(), duration_ms: 41000, mask: "______" };
  const sunHer = { ...base(DEMO_HER, at(1, 9)), day: yesterday, strokes: demoSun(), duration_ms: 18000, mask: "___" };
  const houseHim = { ...base(DEMO_HIM, at(1, 20)), day: yesterday, strokes: demoHouse(), duration_ms: 24000, mask: "_____" };
  t.doodles = [sunHer, houseHim, hers];
  t.doodle_words = [
    { doodle_id: hers.id, word: "castle" },
    { doodle_id: sunHer.id, word: "sun" },
    { doodle_id: houseHim.id, word: "house" },
  ];
  t.doodle_guesses = [
    { doodle_id: sunHer.id, by: DEMO_HIM, started_at: at(1, 21), guesses: [{ g: "flower", at: 4000 }, { g: "sun", at: 7000 }], solved: true, at_ms: 7000, points: 85, finished_at: at(1, 21) },
    { doodle_id: houseHim.id, by: DEMO_HER, started_at: at(1, 22), guesses: [{ g: "shed", at: 9000 }, { g: "hut", at: 12000 }, { g: "house", at: 15000 }], solved: true, at_ms: 15000, points: 72, finished_at: at(1, 22) },
  ];
  // Her answers for this month are in, so his reveal can happen
  const m = monthsaryNow("2026-11-01");
  if (m) t.monthsary_answers = [{ by: DEMO_HER, month: m.month, answers: ["(Demo) The night you sent the castle reel back with 'one day'.", "(Demo) I reread your good mornings.", "(Demo) Finish the Passport together."], created_at: at(0, 9) }];
  return t;
}

function demoStore(): Store {
  const load = (): Tables => {
    try {
      const raw = localStorage.getItem(DEMO_KEY);
      if (raw) return { ...emptyTables(), ...(JSON.parse(raw) as Tables) };
    } catch {
      // start fresh
    }
    const seed = demoSeed();
    saveWords(
      Object.fromEntries(
        seed.vault_letters.map((e) => [
          e.id,
          {
            id: e.id,
            body: `(Demo) ${e.title}.\n\nThis is where the letter goes, in your own words.`,
            image: null,
            audio: null,
            peaks: null,
            opened_at: null,
            paper: e.title.includes("bad day") ? "lined" : "cream",
            tabs: e.title.includes("bad day")
              ? ["Inspiration", "Confidence", "Strength", "Happiness", "Laughter", "Peace"].map((label) => ({ label, note: `(Demo) A little note about ${label.toLowerCase()}.` }))
              : null,
            cards: e.title.includes("bad day") ? ["A bad day only lasts 24 hours."] : null,
            torn: [],
          } satisfies LetterContent,
        ]),
      ),
    );
    save(seed);
    return seed;
  };
  const save = (t: Tables) => {
    try {
      localStorage.setItem(DEMO_KEY, JSON.stringify(t));
    } catch {
      // full or blocked: changes last until reload
    }
    channel?.postMessage("changed");
  };
  const as = () => {
    try {
      return localStorage.getItem(AS_KEY) ?? DEMO_HIM;
    } catch {
      return DEMO_HIM;
    }
  };
  const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("chez-demo") : null;
  const urls = new Map<string, string>();
  return {
    demo: true,
    async me() {
      return demoMembers.find((m) => m.user_id === as()) ?? null;
    },
    async members() {
      return demoMembers;
    },
    async signIn() {},
    async signOut() {},
    async acceptKeys() {},
    async load() {
      const t = load();
      // Like the real thing: you only see your own swipes, and the matches
      t.passport_matches = passportMatches(t.passport_swipes, demoMembers);
      t.passport_progress = passportProgress(t.passport_swipes, t.passport_ready, demoMembers);
      t.passport_swipes = t.passport_swipes.filter((x) => x.by === as());
      // Monthsary: who's answered, and only your answers until you both have
      t.monthsary_status = monthsaryStatus(t.monthsary_answers);
      const both = (month: number) => t.monthsary_status.filter((x) => x.month === month).length >= 2;
      t.monthsary_answers = t.monthsary_answers.filter((a) => a.by === as() || both(a.month));
      // Doodle words: yours, and theirs once you've guessed or given up
      t.doodle_words = t.doodle_words.filter((w) => t.doodles.find((d) => d.id === w.doodle_id)?.by === as() || t.doodle_guesses.some((g) => g.doodle_id === w.doodle_id && g.by === as() && g.finished_at));
      // Drafts are only yours
      t.statements = t.statements.filter((x) => x.filed_at || x.by === as());
      return t;
    },
    async add(table, row) {
      const t = load();
      const full = { id: crypto.randomUUID(), created_at: new Date().toISOString(), by: as(), ...row };
      if (table === "duels" && t.duels.some((d) => d.by === full.by && d.day === (row as unknown as { day: string }).day)) throw new ChezError(friendly("duels_day_by"));
      (t[table] as unknown[]).push(full);
      save(t);
      return full as Tables[typeof table][number];
    },
    async edit(table, id, patch) {
      const t = load();
      (t as unknown as Record<string, { id: string }[]>)[table] = (t[table] as { id: string }[]).map((r) => (r.id === id ? { ...r, ...patch } : r));
      save(t);
    },
    async remove(table, id) {
      const t = load();
      (t as unknown as Record<string, { id: string }[]>)[table] = (t[table] as { id: string }[]).filter((r) => r.id !== id);
      save(t);
    },
    async setting(key, value) {
      const t = load();
      t.settings = [...t.settings.filter((s) => s.key !== key), { key, value }];
      save(t);
    },
    async upload(file, ext) {
      const path = `demo/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      try {
        await idbDo("readwrite", (s) => s.put(file, path));
      } catch {
        // private browsing: keep it for this visit only
      }
      urls.set(path, URL.createObjectURL(file));
      return path;
    },
    async url(path) {
      const hit = urls.get(path);
      if (hit) return hit;
      const blob = await idbDo<Blob | undefined>("readonly", (s) => s.get(path)).catch(() => undefined);
      if (!blob) throw new ChezError("This file was only saved for one visit.");
      const u = URL.createObjectURL(blob);
      urls.set(path, u);
      return u;
    },
    onChange(cb) {
      const on = () => cb();
      channel?.addEventListener("message", on);
      return () => channel?.removeEventListener("message", on);
    },
    async notify() {},
    async enablePush() {
      return "not-configured";
    },
    async writeLetter(l) {
      const t = load();
      const { body, image, audio, peaks, paper, tabs, cards, ...env } = l;
      const e: Envelope = { id: crypto.randomUUID(), created_at: new Date().toISOString(), by: as(), opened_at: null, ...env };
      t.vault_letters.push(e);
      const words = vaultWords();
      words[e.id] = { id: e.id, body, image, audio, peaks, paper, tabs, cards, torn: [], opened_at: null };
      saveWords(words);
      save(t);
      return e;
    },
    async editLetter(id, l) {
      const t = load();
      const { body, image, audio, peaks, paper, tabs, cards, ...env } = l;
      t.vault_letters = t.vault_letters.map((e) => (e.id === id ? { ...e, ...env } : e));
      const words = vaultWords();
      words[id] = { ...words[id], ...Object.fromEntries(Object.entries({ body, image, audio, peaks, paper, tabs, cards }).filter(([, v]) => v !== undefined)) };
      saveWords(words);
      save(t);
    },
    async openLetter(id) {
      const t = load();
      const e = t.vault_letters.find((x) => x.id === id);
      if (!e) throw new ChezError("That letter isn't here any more.");
      if (e.by !== as()) {
        if (!letterReady(e, t.vault_unlocks)) throw new ChezError(friendly("STILL_SEALED"));
        if (!e.opened_at) {
          e.opened_at = new Date().toISOString();
          save(t);
        }
      }
      const blank: LetterContent = { id, body: null, image: null, audio: null, peaks: null, paper: null, tabs: null, cards: null, torn: [], opened_at: null };
      return { ...blank, ...vaultWords()[id], opened_at: e.opened_at };
    },
    async tearTab(id, index) {
      const t = load();
      const e = t.vault_letters.find((x) => x.id === id);
      const words = vaultWords();
      const w = words[id];
      if (!e || !w || e.by === as() || !e.opened_at || !w.tabs?.[index]) throw new ChezError("That tab isn't there.");
      if (!w.torn?.includes(index)) w.torn = [...(w.torn ?? []), index];
      saveWords(words);
      channel?.postMessage("changed");
      return w.torn;
    },
    async swipe(country, choice) {
      const t = load();
      if (t.passport_ready.some((r) => r.user_id === as())) throw new ChezError(friendly("row-level security passport_swipes"));
      if (t.passport_swipes.some((x) => x.by === as() && x.country === country)) throw new ChezError(friendly("passport_swipes_pkey"));
      if (choice === "super" && t.passport_swipes.some((x) => x.by === as() && x.choice === "super")) throw new ChezError(friendly("passport_one_super"));
      t.passport_swipes.push({ by: as(), country, choice, created_at: new Date().toISOString() });
      save(t);
    },
    async unswipe(country) {
      const t = load();
      if (t.passport_ready.some((r) => r.user_id === as())) throw new ChezError(friendly("row-level security passport_swipes"));
      if (passportMatches(t.passport_swipes, demoMembers).some((m) => m.country === country)) throw new ChezError("That one's stamped now. A stamp is a stamp.");
      t.passport_swipes = t.passport_swipes.filter((x) => !(x.by === as() && x.country === country));
      save(t);
    },
    async sealPassport() {
      const t = load();
      if (!t.passport_ready.some((r) => r.user_id === as())) t.passport_ready.push({ user_id: as(), at: new Date().toISOString() });
      const matches = passportMatches(t.passport_swipes, demoMembers);
      if (t.passport_ready.length >= 2 && !t.passport_trip.length && matches.length)
        t.passport_trip = [{ country: matches[Math.floor(Math.random() * matches.length)].country, drawn_at: new Date().toISOString() }];
      save(t);
      return t.passport_trip[0]?.country ?? null;
    },
    async saveDoodle(day, word, strokes, durationMs) {
      const t = load();
      if (t.doodles.some((d) => d.by === as() && d.day === day)) throw new ChezError(friendly("doodles_day_by"));
      const id = crypto.randomUUID();
      t.doodles.push({ id, by: as(), created_at: new Date().toISOString(), day, strokes, duration_ms: Math.round(durationMs), mask: word.replace(/\S/g, "_") });
      t.doodle_words.push({ doodle_id: id, word });
      save(t);
      return id;
    },
    async startGuess(id) {
      const t = load();
      let g = t.doodle_guesses.find((x) => x.doodle_id === id);
      if (!g) {
        g = { doodle_id: id, by: as(), started_at: new Date().toISOString(), guesses: [], solved: null, at_ms: null, points: 0, finished_at: null };
        t.doodle_guesses.push(g);
        save(t);
      }
      return g.started_at;
    },
    async doodleHint(id) {
      const t = load();
      const d = t.doodles.find((x) => x.id === id)!;
      const g = t.doodle_guesses.find((x) => x.doodle_id === id)!;
      const w = t.doodle_words.find((x) => x.doodle_id === id)!.word;
      if (g.finished_at) return w;
      const elapsed = Date.now() - Date.parse(g.started_at);
      const n = Math.min((elapsed >= d.duration_ms * 0.5 ? 1 : 0) + (elapsed >= d.duration_ms * 0.8 ? 1 : 0), Math.max(w.replace(/\s/g, "").length - 1, 0));
      const picks = [1, Math.ceil(w.length / 2) + 1];
      return [...w].map((ch, i) => (/\s/.test(ch) ? " " : (n >= 1 && i + 1 === picks[0]) || (n >= 2 && i + 1 === picks[1]) ? ch : "_")).join("");
    },
    async guessDoodle(id, guess) {
      const t = load();
      const d = t.doodles.find((x) => x.id === id)!;
      const g = t.doodle_guesses.find((x) => x.doodle_id === id);
      if (!g || g.by !== as()) throw new ChezError("That isn't yours to guess.");
      if (g.finished_at) throw new ChezError(friendly("ALREADY_GUESSED"));
      const w = t.doodle_words.find((x) => x.doodle_id === id)!.word;
      const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
      const ms = Date.now() - Date.parse(g.started_at);
      g.guesses.push({ g: guess.trim(), at: ms });
      if (norm(guess) === norm(w)) {
        Object.assign(g, { solved: true, at_ms: ms, points: doodlePoints(ms, d.duration_ms), finished_at: new Date().toISOString() });
        save(t);
        return { correct: true, word: w, points: g.points, at_ms: ms };
      }
      save(t);
      return { correct: false };
    },
    async giveUpDoodle(id) {
      const t = load();
      const g = t.doodle_guesses.find((x) => x.doodle_id === id && x.by === as());
      if (g && !g.finished_at) Object.assign(g, { solved: false, points: 0, finished_at: new Date().toISOString() });
      save(t);
      return t.doodle_words.find((x) => x.doodle_id === id)!.word;
    },
    async answerMonthsary(month, answers) {
      const t = load();
      if (t.monthsary_answers.some((a) => a.by === as() && a.month === month)) throw new ChezError(friendly("monthsary_answers_pkey"));
      t.monthsary_answers.push({ by: as(), month, answers, created_at: new Date().toISOString() });
      save(t);
    },
    async turnKey(o) {
      const t = load();
      const now = new Date().toISOString();
      t.vault_keys = [...t.vault_keys.filter((k) => !(k.user_id === as() && k.occasion === o)), { user_id: as(), occasion: o, turned_at: now }];
      const turned = t.vault_keys.filter((k) => k.occasion === o && Date.now() - Date.parse(k.turned_at) < 24 * 3600_000);
      if (turned.length >= 2 && !t.vault_unlocks.some((u) => u.occasion === o)) t.vault_unlocks.push({ occasion: o, unlocked_at: now });
      save(t);
      return t.vault_unlocks.some((u) => u.occasion === o);
    },
  };
}

const monthsaryStatus = (answers: MonthsaryAnswer[]): MonthsaryStatus[] =>
  answers.map((a) => ({ who: demoMembers.find((m) => m.user_id === a.by)?.who ?? "him", month: a.month, at: a.created_at }));

// Demo letters' words are kept apart from the envelopes, like the real thing
const WORDS_KEY = "chez:demo-vault";
const vaultWords = (): Record<string, LetterContent> => {
  try {
    return JSON.parse(localStorage.getItem(WORDS_KEY) ?? "{}") as Record<string, LetterContent>;
  } catch {
    return {};
  }
};
const saveWords = (w: Record<string, LetterContent>) => {
  try {
    localStorage.setItem(WORDS_KEY, JSON.stringify(w));
  } catch {
    // fine
  }
};

/** Demo only: switch between his side and hers. */
export function demoSwitch() {
  try {
    localStorage.setItem(AS_KEY, localStorage.getItem(AS_KEY) === DEMO_HER ? DEMO_HIM : DEMO_HER);
  } catch {
    // fine
  }
  location.reload();
}
export function demoReset() {
  try {
    localStorage.removeItem(DEMO_KEY);
    localStorage.removeItem(WORDS_KEY);
  } catch {
    // fine
  }
  location.reload();
}

export function makeStore(): Store {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  return url && key ? supabaseStore(url.replace(/\/+$/, ""), key) : demoStore();
}

export const store = makeStore();

/* Demo drawings, made of straight lines drawn at a steady pace */
function demoLines(lines: { c: string; w: number; pts: [number, number][] }[]): Stroke[] {
  let t = 300;
  return lines.map(({ c, w, pts }) => {
    const p: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pts[i];
      if (i > 0) {
        const [px, py] = pts[i - 1];
        const steps = Math.max(1, Math.round(Math.hypot(x - px, y - py) / 25));
        for (let k = 1; k <= steps; k++) p.push(Math.round(px + ((x - px) * k) / steps), Math.round(py + ((y - py) * k) / steps), (t += 28));
      } else p.push(x, y, t);
    }
    t += 400;
    return { k: "s" as const, c, w, p };
  });
}
const INK = "#241e17";
function demoCastle() {
  return demoLines([
    { c: INK, w: 12, pts: [[180, 820], [180, 420], [260, 420], [260, 370], [320, 370], [320, 420], [400, 420], [400, 370], [460, 370], [460, 420], [540, 420], [540, 370], [600, 370], [600, 420], [680, 420], [680, 370], [740, 370], [740, 420], [820, 420], [820, 820], [180, 820]] },
    { c: INK, w: 12, pts: [[430, 820], [430, 660], [500, 600], [570, 660], [570, 820]] },
    { c: INK, w: 12, pts: [[500, 370], [500, 180]] },
    { c: "#d64545", w: 14, pts: [[500, 180], [610, 215], [500, 250]] },
    { c: "#3a6fd8", w: 10, pts: [[260, 520], [320, 520], [320, 600], [260, 600], [260, 520]] },
    { c: "#3a6fd8", w: 10, pts: [[680, 520], [740, 520], [740, 600], [680, 600], [680, 520]] },
  ]);
}
function demoSun() {
  const ring: [number, number][] = Array.from({ length: 25 }, (_, i) => [500 + 160 * Math.cos((i / 24) * 2 * Math.PI), 500 + 160 * Math.sin((i / 24) * 2 * Math.PI)]);
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * 2 * Math.PI;
    return { c: "#f08c3a", w: 14, pts: [[500 + 220 * Math.cos(a), 500 + 220 * Math.sin(a)], [500 + 330 * Math.cos(a), 500 + 330 * Math.sin(a)]] as [number, number][] };
  });
  return demoLines([{ c: "#f2c94c", w: 30, pts: ring }, ...rays]);
}
function demoHouse() {
  return demoLines([
    { c: INK, w: 12, pts: [[250, 820], [250, 480], [750, 480], [750, 820], [250, 820]] },
    { c: "#7a1f3d", w: 14, pts: [[200, 500], [500, 230], [800, 500]] },
    { c: INK, w: 12, pts: [[440, 820], [440, 640], [560, 640], [560, 820]] },
    { c: "#3a6fd8", w: 10, pts: [[300, 540], [390, 540], [390, 620], [300, 620], [300, 540]] },
  ]);
}
