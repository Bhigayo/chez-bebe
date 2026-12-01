import { describe, expect, it } from "vitest";
import { doodleResults, doodlePoints, strokesAt, apart, clockIn, iouTally, monthsaryDate, monthsaryNow, monthsaryQuestions, monthsaryState, recentThought, skyPhase, thoughtsToday, tzOffset, weatherWord, deckFor, passportMatches, passportProgress, keysTurned, letterReady, caseWinner, courtRecord, crowns, dayKey, duelResults, goalProgress, greetingStreak, isQuiet, recentHere, together, upcoming } from "./logic";
import { emptyTables, type Iou, type Case, type Checkin, type Duel, type Goal, type Greeting, type KeyDate, type Member } from "./types";

const HIM = "u-him";
const HER = "u-her";
const members: Member[] = [
  { user_id: HIM, who: "him", name: "Abdulmalik", title: "Guest", accepted_at: null },
  { user_id: HER, who: "her", name: "Her Majesty", title: "Owner", accepted_at: null },
];
const now = new Date("2026-12-10T15:00:00Z");
let n = 0;
const row = (by: string, created_at: string) => ({ id: `r${n++}`, by, created_at });

describe("days", () => {
  it("uses the UK date for both of you", () => {
    expect(dayKey("2026-12-10T23:30:00Z")).toBe("2026-12-10");
    expect(dayKey("2026-07-10T23:30:00Z")).toBe("2026-07-11"); // summer time
  });

  it("counts a good-morning streak, even before today's is sent", () => {
    const g = (d: string): Greeting => ({ ...row(HIM, `${d}T08:00:00Z`), text: "gm", reply: null, replied_at: null });
    const rows = [g("2026-12-07"), g("2026-12-08"), g("2026-12-09")];
    expect(greetingStreak(rows, HIM, now)).toBe(3);
    expect(greetingStreak([...rows, g("2026-12-10")], HIM, now)).toBe(4);
    expect(greetingStreak([g("2026-12-05"), g("2026-12-09")], HIM, now)).toBe(1);
    expect(greetingStreak(rows, HER, now)).toBe(0);
  });
});

describe("quiet days", () => {
  const c = (mood: Checkin["mood"], at: string): Checkin => ({ ...row(HER, at), mood, line: null, note: null, audio: null });
  it("goes quiet on a rough day, and back when it gets better", () => {
    expect(isQuiet([c("rain", "2026-12-10T09:00:00Z")], HER, now)).toBe(true);
    expect(isQuiet([c("rain", "2026-12-10T09:00:00Z"), c("sun", "2026-12-10T13:00:00Z")], HER, now)).toBe(false);
    expect(isQuiet([c("rain", "2026-12-09T09:00:00Z")], HER, now)).toBe(false);
  });
  it("shows 'I'm here' for six hours", () => {
    expect(recentHere([row(HIM, "2026-12-10T10:00:00Z")], HIM, now)).not.toBeNull();
    expect(recentHere([row(HIM, "2026-12-10T08:00:00Z")], HIM, now)).toBeNull();
  });
});

describe("court", () => {
  const k = (by: string, verdict: Case["verdict"]): Case => ({ ...row(by, "2026-12-01T10:00:00Z"), title: "", charge: "", defence: null, defended_at: null, verdict, sentence: null, ruled_at: null });
  it("guilty goes to the accuser, pardoned to the accused", () => {
    expect(caseWinner(k(HER, "guilty"), members)).toBe(HER);
    expect(caseWinner(k(HER, "pardoned"), members)).toBe(HIM);
    expect(caseWinner(k(HER, "dismissed"), members)).toBeNull();
    expect(courtRecord([k(HER, "guilty"), k(HER, "guilty"), k(HIM, "pardoned"), k(HIM, null)], members)).toEqual({ [HER]: 3, [HIM]: 0 });
  });
});

describe("duels", () => {
  const d = (by: string, day: string, seconds: number, mistakes = 0): Duel => ({ ...row(by, `${day}T12:00:00Z`), day, seconds, mistakes });
  it("fastest wins, mistakes cost 10 seconds, and today waits for both", () => {
    const { wins, days } = duelResults([d(HIM, "2026-12-08", 300), d(HER, "2026-12-08", 280, 3), d(HER, "2026-12-09", 400), d(HIM, "2026-12-10", 200)], members, now);
    expect(days.get("2026-12-08")!.winner).toBe(HIM); // 300 vs 310
    expect(days.get("2026-12-09")!.winner).toBe(HER); // only one finished, and the day is over
    expect(days.get("2026-12-10")!.winner).toBeNull(); // she hasn't played yet
    expect(wins).toEqual({ [HIM]: 1, [HER]: 1 });
  });
});

describe("crowns and goals", () => {
  it("adds up crowns and fills each other's goals in order", () => {
    const t = emptyTables();
    t.greetings = ["2026-12-08", "2026-12-09", "2026-12-09"].map((day) => ({ ...row(HIM, `${day}T08:00:00Z`), text: "gm", reply: null, replied_at: null }));
    t.checkins = [{ ...row(HIM, "2026-12-09T10:00:00Z"), mood: "sun", line: null, note: null, audio: null }];
    t.decrees = [{ ...row(HER, "2026-12-09T10:00:00Z"), text: "Send a voice note", done_at: "2026-12-09T11:00:00Z" }];
    const earned = crowns(t, members, now);
    expect(earned[HIM].total).toBe(10 * 2 + 5 + 10); // two days of greetings, one check-in, one decree obeyed
    expect(earned[HER].total).toBe(0);
    const goals: Goal[] = [
      { ...row(HER, "2026-12-01T00:00:00Z"), title: "Castle", for_who: "her", target: 30, pin_id: null },
      { ...row(HER, "2026-12-02T00:00:00Z"), title: "Second castle", for_who: "her", target: 100, pin_id: null },
      { ...row(HIM, "2026-12-01T00:00:00Z"), title: "GTA 6", for_who: "him", target: 50, pin_id: null },
    ];
    const p = goalProgress(goals, members, earned);
    expect(p.get(goals[0].id)).toMatchObject({ saved: 30, achieved: true });
    expect(p.get(goals[1].id)).toMatchObject({ saved: 5, achieved: false });
    expect(p.get(goals[2].id)).toMatchObject({ saved: 0, achieved: false });
  });
});

describe("timeline", () => {
  const k = (date: string, title: string, kind: KeyDate["kind"]): KeyDate => ({ ...row(HIM, "2026-11-01T00:00:00Z"), date, title, note: null, kind });
  it("lists what's next: monthly and yearly anniversaries, and the first meeting", () => {
    const list = upcoming([k("2026-08-18", "Matched", "yearly"), k("2026-11-01", "Together", "anniversary")], "2027-03-01", now);
    expect(list.map((u) => [u.title, u.date, u.kind])).toEqual([
      ["Together", "2027-01-01", "monthly"],
      ["The first time in the same room", "2027-03-01", "first-meeting"],
      ["Matched", "2027-08-18", "yearly"],
      ["Together", "2027-11-01", "yearly"],
    ]);
    expect(list[0]).toMatchObject({ months: 2, inDays: 22 });
  });
  it("marks a month-iversary on the day itself", () => {
    const list = upcoming([k("2026-11-01", "Together", "anniversary")], null, new Date("2026-12-01T09:00:00Z"));
    expect(list[0]).toMatchObject({ date: "2026-12-01", inDays: 0, months: 1 });
  });
  it("says how long you've been together", () => {
    expect(together("2026-11-01", now)).toEqual({ months: 1, days: 9, total: 39 });
    expect(together("2026-11-01", new Date("2026-11-17T12:00:00Z"))).toEqual({ months: 0, days: 16, total: 16 });
  });
});

describe("vault", () => {
  it("knows when a letter's moment has come", () => {
    expect(letterReady({ seal: "date", open_on: "2026-12-20" }, [], now)).toBe(false);
    expect(letterReady({ seal: "date", open_on: "2026-12-20" }, [], new Date("2026-12-20T00:30:00Z"))).toBe(true);
    expect(letterReady({ seal: "when", open_on: null }, [], now)).toBe(true);
    expect(letterReady({ seal: "wedding", open_on: null }, [], now)).toBe(false);
    expect(letterReady({ seal: "wedding", open_on: null }, [{ occasion: "wedding", unlocked_at: "x" }], now)).toBe(true);
    expect(letterReady({ seal: "meeting", open_on: null }, [{ occasion: "wedding", unlocked_at: "x" }], now)).toBe(false);
  });
  it("only counts keys turned in the last day", () => {
    const keys = [
      { user_id: HIM, occasion: "wedding" as const, turned_at: "2026-12-10T10:00:00Z" },
      { user_id: HER, occasion: "wedding" as const, turned_at: "2026-12-08T10:00:00Z" },
    ];
    expect(keysTurned(keys, "wedding", now)).toEqual([HIM]);
    expect(keysTurned(keys, "meeting", now)).toEqual([]);
  });
});

describe("passport", () => {
  const sw = (by: string, country: string, choice: "yes" | "no" | "super", t = "2026-12-01T10:00:00Z") => ({ by, country, choice, created_at: t });
  it("stamps only what you both want, or what a Super Like carries", () => {
    const swipes = [sw(HIM, "JP", "yes"), sw(HER, "JP", "yes", "2026-12-02T10:00:00Z"), sw(HIM, "IS", "yes"), sw(HER, "IS", "no"), sw(HIM, "PF", "no"), sw(HER, "PF", "super"), sw(HIM, "FR", "yes")];
    expect(passportMatches(swipes, members)).toEqual([
      { country: "PF", matched_at: "2026-12-01T10:00:00Z", super_by: "her" },
      { country: "JP", matched_at: "2026-12-02T10:00:00Z", super_by: null },
    ]);
    expect(passportProgress(swipes, [{ user_id: HER, at: "x" }], members)).toEqual([
      { who: "him", swiped: 4, sealed: false, super_used: false },
      { who: "her", swiped: 3, sealed: true, super_used: true },
    ]);
  });
  it("shuffles the deck the same way each time, differently for each of you", () => {
    const codes = Array.from({ length: 50 }, (_, i) => `C${i}`);
    expect(deckFor(HIM, codes)).toEqual(deckFor(HIM, codes));
    expect(deckFor(HIM, codes)).not.toEqual(deckFor(HER, codes));
    expect([...deckFor(HER, codes)].sort()).toEqual([...codes].sort());
  });
});

describe("monthsary", () => {
  it("comes on the same day every month, starting a month after the anniversary", () => {
    expect(monthsaryNow("2026-11-01", new Date("2026-10-31T12:00:00Z"))).toBeNull();
    expect(monthsaryNow("2026-11-01", new Date("2026-11-20T12:00:00Z"))).toBeNull();
    expect(monthsaryNow("2026-11-01", new Date("2026-12-01T09:00:00Z"))).toEqual({ month: 1, date: "2026-12-01", today: true });
    expect(monthsaryNow("2026-11-01", new Date("2026-12-15T09:00:00Z"))).toEqual({ month: 1, date: "2026-12-01", today: false });
    expect(monthsaryNow("2026-11-01", new Date("2027-01-01T00:30:00Z"))?.month).toBe(2);
    expect(monthsaryNow("2026-11-01", new Date("2027-11-01T10:00:00Z"))).toEqual({ month: 12, date: "2027-11-01", today: true });
    // UK midnight, not UTC: 23:30 UTC on 30 June is already 1 July in London
    expect(monthsaryNow("2026-11-01", new Date("2027-06-30T23:30:00Z"))?.today).toBe(true);
    expect(monthsaryNow(null)).toBeNull();
  });

  it("works out each month's date, the 28th at most", () => {
    expect(monthsaryDate("2026-11-01", 2)).toBe("2027-01-01");
    expect(monthsaryDate("2026-01-31", 1)).toBe("2026-02-28");
  });

  it("asks three new questions every month", () => {
    const seen = new Set<string>();
    for (let m = 1; m <= 12; m++) for (const q of monthsaryQuestions(m)) seen.add(q);
    expect(seen.size).toBe(36);
    expect(monthsaryQuestions(1)).toEqual(["Best moment this month", "Something you've never told me", "One thing I want us to do next month"]);
  });

  it("knows who has answered", () => {
    const status = [{ who: "her" as const, month: 1, at: "x" }];
    expect(monthsaryState(status, 1, "him")).toEqual({ mine: false, theirs: true, both: false });
    expect(monthsaryState([...status, { who: "him", month: 1, at: "y" }], 1, "him").both).toBe(true);
    expect(monthsaryState(status, 2, "her").mine).toBe(false);
  });
});

describe("ious", () => {
  it("counts only what's accepted and not paid", () => {
    const iou = (owed_by: "her" | "him", status: Iou["status"]): Iou => ({ id: Math.random().toString(), created_at: "", by: HIM, owed_by, what: "x", why: null, status, answered_at: null, paid_at: null });
    expect(iouTally([iou("him", "accepted"), iou("him", "accepted"), iou("her", "accepted"), iou("her", "pending"), iou("him", "paid"), iou("her", "declined")])).toEqual({ him: 2, her: 1 });
  });
});

describe("same sky", () => {
  const winter = new Date("2026-12-01T10:12:00Z");
  const summer = new Date("2027-07-01T10:12:00Z");
  it("knows the time where each of you is", () => {
    expect(tzOffset("Europe/London", winter)).toBe(0);
    expect(tzOffset("Europe/London", summer)).toBe(60);
    expect(tzOffset("Africa/Lagos", winter)).toBe(60);
    expect(clockIn("Africa/Lagos", winter)).toBe("11:12");
    expect(clockIn("Europe/London", summer)).toBe("11:12");
  });

  it("says how far apart you are", () => {
    expect(apart("Europe/London", "Africa/Lagos", winter)).toBe("1 hour ahead of you");
    expect(apart("Europe/London", "Africa/Lagos", summer)).toBe("the same time as you");
    expect(apart("Africa/Lagos", "Europe/London", winter)).toBe("1 hour behind you");
    expect(apart("Europe/London", "Asia/Kolkata", winter)).toBe("5 hours 30 minutes ahead of you");
  });

  it("paints the sky for the time of day", () => {
    expect(skyPhase(12 * 60, 420, 1080)).toBe("day");
    expect(skyPhase(2 * 60, 420, 1080)).toBe("night");
    expect(skyPhase(430, 420, 1080)).toBe("dawn");
    expect(skyPhase(1070, 420, 1080)).toBe("dusk");
    expect(weatherWord(0).draw).toBe("clear");
    expect(weatherWord(63).word).toBe("Rain");
    expect(weatherWord(95).draw).toBe("storm");
  });

  it("counts 'thinking of you' for today, and shows the latest for an hour", () => {
    const t = (by: string, iso: string) => ({ id: iso, by, created_at: iso });
    const rows = [t(HER, "2026-12-10T14:30:00Z"), t(HER, "2026-12-10T09:00:00Z"), t(HER, "2026-12-09T22:00:00Z"), t(HIM, "2026-12-10T13:00:00Z")];
    expect(thoughtsToday(rows, HER, now)).toBe(2);
    expect(recentThought(rows, HER, now)?.created_at).toBe("2026-12-10T14:30:00Z");
    expect(recentThought(rows, HIM, now)).toBeNull();
  });
});

describe("daily doodle", () => {
  it("replays a drawing as it was drawn, undos and clears included", () => {
    const s = (t0: number) => ({ k: "s" as const, c: "#000", w: 8, p: [0, 0, t0, 10, 10, t0 + 100, 20, 20, t0 + 200] });
    const strokes = [s(0), s(1000), { k: "u" as const, t: 2000 }, s(3000), { k: "x" as const, t: 4000 }, s(5000)];
    expect(strokesAt(strokes, 150)).toEqual([{ c: "#000", w: 8, p: [0, 0, 0, 10, 10, 100] }]);
    expect(strokesAt(strokes, 1500)).toHaveLength(2);
    expect(strokesAt(strokes, 2500)).toHaveLength(1);
    expect(strokesAt(strokes, 3500)).toHaveLength(2);
    expect(strokesAt(strokes, 4500)).toHaveLength(0);
    expect(strokesAt(strokes)).toHaveLength(1);
  });

  it("scores fast guesses higher, never below 10", () => {
    expect(doodlePoints(0, 30_000)).toBe(100);
    expect(doodlePoints(30_000, 30_000)).toBe(50);
    expect(doodlePoints(60_000, 30_000)).toBe(10);
  });

  it("gives the day to whoever scored more, drawing included", () => {
    const d = (id: string, by: string, day: string) => ({ id, by, day, created_at: "", strokes: [], duration_ms: 20000, mask: "" });
    const g = (doodle_id: string, by: string, points: number) => ({ doodle_id, by, started_at: "", guesses: [], solved: points > 0, at_ms: 0, points, finished_at: "x" });
    const doodles = [d("a", HER, "2026-12-09"), d("b", HIM, "2026-12-09"), d("c", HER, "2026-12-10")];
    // He guesses hers for 80 (+40 to her); she guesses his for 60 (+30 to him): him 110, her 100
    const r = doodleResults(doodles, [g("a", HIM, 80), g("b", HER, 60)], members);
    expect(r.days.get("2026-12-09")).toMatchObject({ done: true, winner: HIM, score: { [HIM]: 110, [HER]: 100 } });
    expect(r.days.get("2026-12-10")?.done).toBe(false);
    expect(r.wins).toEqual({ [HIM]: 1, [HER]: 0 });
  });
});
