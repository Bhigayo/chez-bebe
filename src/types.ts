// Everything stored in Chez Bébé. Each row knows who made it ("by") and when.

export type Who = "her" | "him";
export type Mood = "sun" | "cloud" | "rain";

export type Member = { user_id: string; who: Who; name: string; title: string; accepted_at: string | null };

type Row = { id: string; created_at: string; by: string };

/** "How's your day?" */
export type Checkin = Row & { mood: Mood; line: string | null; note: string | null; audio: string | null };
/** Good morning, and the royal reply */
export type Greeting = Row & { text: string; reply: string | null; replied_at: string | null };
/** A court case: "by" is the one bringing the charge */
export type Case = Row & {
  title: string;
  charge: string;
  defence: string | null;
  defended_at: string | null;
  verdict: "guilty" | "pardoned" | "dismissed" | null;
  sentence: string | null;
  ruled_at: string | null;
};
export type Decree = Row & { text: string; done_at: string | null };
export type Pin = Row & { title: string; place: string | null; kind: "castle" | "house" | "place" | "dream"; image: string | null; link: string | null; note: string | null };
/** Something to save up crowns for. for_who: who it's for (the other one earns it) */
export type Goal = Row & { title: string; for_who: Who; target: number; pin_id: string | null };
/** One finished daily puzzle */
export type Duel = Row & { day: string; seconds: number; mistakes: number };
export type Lore = Row & {
  kind: "quote" | "moment" | "photo" | "voice";
  text: string | null;
  said_by: Who | null;
  image: string | null;
  audio: string | null;
  trim_start: number | null;
  trim_end: number | null;
  peaks: number[] | null;
  happened_on: string | null;
};
/** anniversary: also celebrated on the same day every month */
export type KeyDate = Row & { date: string; title: string; note: string | null; kind: "yearly" | "anniversary" | "once" };
/** "I'm here" */
export type Here = Row;
/** One-tap messages, written once in your own words */
export type SavedNote = Row & { text: string };
export type Setting = { key: string; value: string | null };

/* The Vault. Only the envelope is ever loaded; the words come when it opens. */
export type Seal = "date" | "when" | "meeting" | "wedding" | "now";
export type EnvelopeStyle = "hearts" | "clouds" | "sunburst" | "rings" | "balloon" | "corners" | "stripes" | "kraft";
export type Paper = "lined" | "cream" | "kraft";
export type Tab = { label: string; note: string };
/** What's visible before it opens: the envelope, front and all */
export type Envelope = Row & { title: string; seal: Seal; open_on: string | null; opened_at: string | null; envelope: { style: EnvelopeStyle } | null; envelope_photo: string | null };
export type LetterContent = {
  id: string;
  body: string | null;
  image: string | null;
  audio: string | null;
  peaks: number[] | null;
  opened_at: string | null;
  paper: Paper | null;
  tabs: Tab[] | null;
  cards: string[] | null;
  torn: number[];
};
export type Letter = {
  title: string;
  seal: Seal;
  open_on: string | null;
  body: string | null;
  image: string | null;
  audio: string | null;
  peaks: number[] | null;
  envelope: { style: EnvelopeStyle } | null;
  envelope_photo: string | null;
  paper: Paper;
  tabs: Tab[] | null;
  cards: string[] | null;
};
export type Occasion = "meeting" | "wedding";
export type VaultKey = { user_id: string; occasion: Occasion; turned_at: string };
export type VaultUnlock = { occasion: Occasion; unlocked_at: string };

/* Passport. You only ever load your own swipes; the matches and counts come from the server. */
export type Choice = "yes" | "no" | "super";
export type Swipe = { by: string; country: string; choice: Choice; created_at: string };
export type PassportMatch = { country: string; matched_at: string; super_by: Who | "both" | null };
export type PassportProgress = { who: Who; swiped: number; sealed: boolean; super_used: boolean };
export type PassportReady = { user_id: string; at: string };
export type PassportTrip = { country: string; drawn_at: string };

/* Monthsary. Their answers only arrive once you've both answered that month. */
export type MonthsaryAnswer = { by: string; month: number; answers: string[]; created_at: string };
export type MonthsaryStatus = { who: Who; month: number; at: string };

/* IOUs. owed_by: who owes it. The other one accepts it; the one who's owed marks it paid. */
export type IouStatus = "pending" | "accepted" | "declined" | "paid";
export type Iou = Row & { owed_by: Who; what: string; why: string | null; status: IouStatus; answered_at: string | null; paid_at: string | null };

/* Same Sky */
/** "Thinking of you" */
export type Thought = Row;
/** Where each of you is, kept in settings as sky:him and sky:her */
export type Place = { name: string; country: string | null; lat: number; lon: number; tz: string };

/* Statements: a formal filing in the Court. Drafts are only ever seen by the one writing them. */
export type Appeal = { against: string; objection: string };
export type Statement = Row & {
  title: string;
  re: string | null;
  appeals: Appeal[];
  admissions: string[];
  body: string | null;
  request: string | null;
  filed_at: string | null;
  ruling: "granted" | "denied" | null;
  remark: string | null;
  ruled_at: string | null;
};

/* Daily Doodle. A drawing is a list of strokes (and undo/clear), in a 1000×1000 square, with times in ms. */
export type Stroke = { k: "s"; c: string; w: number; p: number[] /* x, y, t, x, y, t… */ } | { k: "u"; t: number } | { k: "x"; t: number };
export type Doodle = Row & { day: string; strokes: Stroke[]; duration_ms: number; mask: string };
/** Only arrives for your own drawings, and theirs once you've guessed or given up */
export type DoodleWord = { doodle_id: string; word: string };
export type DoodleGuess = { doodle_id: string; by: string; started_at: string; guesses: { g: string; at: number }[]; solved: boolean | null; at_ms: number | null; points: number; finished_at: string | null };

export type Tables = {
  checkins: Checkin[];
  greetings: Greeting[];
  cases: Case[];
  decrees: Decree[];
  pins: Pin[];
  goals: Goal[];
  duels: Duel[];
  lore: Lore[];
  dates: KeyDate[];
  here: Here[];
  saved_notes: SavedNote[];
  settings: Setting[];
  vault_letters: Envelope[];
  vault_keys: VaultKey[];
  vault_unlocks: VaultUnlock[];
  passport_swipes: Swipe[];
  passport_ready: PassportReady[];
  passport_trip: PassportTrip[];
  passport_matches: PassportMatch[];
  passport_progress: PassportProgress[];
  monthsary_answers: MonthsaryAnswer[];
  monthsary_status: MonthsaryStatus[];
  ious: Iou[];
  thoughts: Thought[];
  statements: Statement[];
  doodles: Doodle[];
  doodle_words: DoodleWord[];
  doodle_guesses: DoodleGuess[];
};
export type TableName = keyof Tables;
export const TABLES: TableName[] = ["checkins", "greetings", "cases", "decrees", "pins", "goals", "duels", "lore", "dates", "here", "saved_notes", "settings", "vault_letters", "vault_keys", "vault_unlocks", "passport_swipes", "passport_ready", "passport_trip", "monthsary_answers", "ious", "thoughts", "statements", "doodles", "doodle_words", "doodle_guesses"];

export const emptyTables = (): Tables => ({
  checkins: [],
  greetings: [],
  cases: [],
  decrees: [],
  pins: [],
  goals: [],
  duels: [],
  lore: [],
  dates: [],
  here: [],
  saved_notes: [],
  settings: [],
  vault_letters: [],
  vault_keys: [],
  vault_unlocks: [],
  passport_swipes: [],
  passport_ready: [],
  passport_trip: [],
  passport_matches: [],
  passport_progress: [],
  monthsary_answers: [],
  monthsary_status: [],
  ious: [],
  thoughts: [],
  statements: [],
  doodles: [],
  doodle_words: [],
  doodle_guesses: [],
});
