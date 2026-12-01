import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

const schema = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");
const standIn = `
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
`;

const HIM = "aaaaaaaa-0000-0000-0000-000000000001";
const HER = "aaaaaaaa-0000-0000-0000-000000000002";
const STRANGER = "bbbbbbbb-0000-0000-0000-000000000003";
let db: PGlite;

const as = async <T>(user: string | null, sql: string, params: unknown[] = []) =>
  db.transaction(async (tx) => {
    if (user) await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [user]);
    await tx.query(`set local role ${user ? "authenticated" : "anon"}`);
    return (await tx.query<T>(sql, params)).rows;
  });

beforeEach(async () => {
  db = new PGlite();
  await db.exec(standIn);
  await db.exec(schema);
  await db.exec(schema); // safe to run twice
  await db.query("insert into auth.users values ($1,'him@x.test'),($2,'her@x.test'),($3,'other@x.test')", [HIM, HER, STRANGER]);
  await db.query("insert into members values ($1,'him','Abdulmalik','Guest',null),($2,'her','Her Majesty','Owner',null)", [HIM, HER]);
});

describe("chez bébé database", () => {
  it("lets only the two of you in", async () => {
    await as(HIM, "insert into lore (kind, text) values ('quote', 'your efforts have been noted, citizen')");
    expect(await as(HER, "select text from lore")).toHaveLength(1);
    expect(await as(STRANGER, "select text from lore")).toHaveLength(0);
    expect(await as(STRANGER, "select * from members")).toHaveLength(0);
    await expect(as(STRANGER, "insert into lore (kind, text) values ('quote', 'hi')")).rejects.toThrow(/row-level security/);
    await expect(as(null, "select * from lore")).rejects.toThrow(/permission denied/);
  });

  it("stamps who made each thing, and nobody can fake it", async () => {
    const [{ by }] = await as<{ by: string }>(HIM, "insert into pins (title) values ('Château de Chambord') returning by");
    expect(by).toBe(HIM);
    await expect(as(HIM, "insert into pins (title, by) values ('x', $1)", [HER])).rejects.toThrow(/row-level security/);
  });

  it("keeps the court fair", async () => {
    const [{ id }] = await as<{ id: string }>(HER, "insert into cases (title, charge) values ('My gut', 'Suspected of future wrongdoing') returning id");
    // The accuser can't write the defence, and the accused can't rule
    await expect(as(HER, "update cases set defence = 'he did it' where id = $1", [id])).rejects.toThrow(/NOT_YOURS/);
    await as(HIM, "update cases set defence = 'I have not done anything wrong yet', defended_at = now() where id = $1", [id]);
    await expect(as(HIM, "update cases set verdict = 'pardoned' where id = $1", [id])).rejects.toThrow(/NOT_YOURS/);
    await as(HER, "update cases set verdict = 'guilty', sentence = 'yet? there it is', ruled_at = now() where id = $1", [id]);
    await expect(as(HER, "update cases set verdict = 'pardoned' where id = $1", [id])).rejects.toThrow(/ALREADY_RULED/);
    expect((await as<{ verdict: string; by: string }>(HIM, "select verdict, by from cases"))[0]).toEqual({ verdict: "guilty", by: HER });
  });

  it("only lets the other one reply to a good morning or carry out a decree", async () => {
    const [{ id: g }] = await as<{ id: string }>(HIM, "insert into greetings (text) values ('Good morning, Your Majesty') returning id");
    await expect(as(HIM, "update greetings set reply = 'Acknowledged' where id = $1", [g])).rejects.toThrow(/NOT_YOURS/);
    await as(HER, "update greetings set reply = 'Noted, citizen', replied_at = now() where id = $1", [g]);
    const [{ id: d }] = await as<{ id: string }>(HER, "insert into decrees (text) values ('Voice note before 9pm') returning id");
    await expect(as(HER, "update decrees set done_at = now() where id = $1", [d])).rejects.toThrow(/NOT_YOURS/);
    await as(HIM, "update decrees set done_at = now() where id = $1", [d]);
    // Nobody can rewrite who made it or when
    await as(HIM, "update decrees set by = $1, created_at = '2020-01-01' where id = $2", [HIM, d]);
    expect((await as<{ by: string; y: number }>(HER, "select by, extract(year from created_at)::int as y from decrees"))[0]).toEqual({ by: HER, y: new Date().getFullYear() });
  });

  it("only lets you edit or delete your own pins and memories", async () => {
    const [{ id }] = await as<{ id: string }>(HER, "insert into pins (title) values ('Eilean Donan') returning id");
    await expect(as(HIM, "update pins set title = 'mine now' where id = $1", [id])).rejects.toThrow(/NOT_YOURS/);
    await as(HIM, "delete from pins where id = $1", [id]);
    expect(await as(HER, "select * from pins")).toHaveLength(1);
    await as(HER, "delete from pins where id = $1", [id]);
    expect(await as(HER, "select * from pins")).toHaveLength(0);
  });

  it("allows one go each at the daily puzzle", async () => {
    await as(HER, "insert into duels (day, seconds) values ('2026-12-01', 300)");
    await expect(as(HER, "insert into duels (day, seconds) values ('2026-12-01', 200)")).rejects.toThrow(/duplicate key/);
    await as(HIM, "insert into duels (day, seconds, mistakes) values ('2026-12-01', 250, 1)");
  });

  it("marks when she accepts her keys, once", async () => {
    await as(HER, "select accept_keys()");
    const [{ accepted_at }] = await as<{ accepted_at: string }>(HIM, "select accepted_at from members where who = 'her'");
    expect(accepted_at).not.toBeNull();
    await as(HER, "select accept_keys()");
    expect((await as<{ accepted_at: string }>(HIM, "select accepted_at from members where who = 'her'"))[0].accepted_at).toEqual(accepted_at);
  });

  it("keeps notification subscriptions private to each phone's owner", async () => {
    await as(HER, `insert into push_subs (endpoint, keys) values ('https://push/1', '{}')`);
    expect(await as(HIM, "select * from push_subs")).toHaveLength(0);
    expect(await as(HER, "select * from push_subs")).toHaveLength(1);
  });

  it("shares settings like the first-meeting date", async () => {
    await as(HIM, "insert into settings values ('first_meeting', '2027-06-01') on conflict (key) do update set value = excluded.value");
    expect(await as(HER, "select value from settings where key = 'first_meeting'")).toEqual([{ value: "2027-06-01" }]);
    expect(await as(STRANGER, "select value from settings")).toHaveLength(0);
  });

  describe("the vault", () => {
    const write = (by: string, seal: string, openOn: string | null = null, title = "A letter") =>
      as<{ id: string }>(by, "insert into vault_letters (title, seal, open_on, body, audio) values ($1, $2, $3, 'the words', 'voice.wav') returning id", [title, seal, openOn]);
    const open = (user: string, id: string) => as<{ r: { body: string; opened_at: string | null } }>(user, "select open_letter($1) as r", [id]);

    it("shows the envelope but never the words before it opens", async () => {
      const [{ id }] = await write(HIM, "date", "2099-12-20", "For your birthday");
      expect(await as(HER, "select id, title, seal, open_on::text as open_on, opened_at from vault_letters")).toEqual([{ id, title: "For your birthday", seal: "date", open_on: "2099-12-20", opened_at: null }]);
      await expect(as(HER, "select body from vault_letters")).rejects.toThrow(/permission denied/);
      await expect(as(HER, "select * from vault_letters")).rejects.toThrow(/permission denied/);
      await expect(open(HER, id)).rejects.toThrow(/STILL_SEALED/);
      // The writer can always read and change their own, until it's opened
      expect((await open(HIM, id))[0].r).toMatchObject({ body: "the words", opened_at: null });
      await as(HIM, "update vault_letters set body = 'better words' where id = $1", [id]);
      await expect(as(HER, "update vault_letters set body = 'mine' where id = $1", [id])).resolves.toEqual([]);
      expect((await open(HIM, id))[0].r.body).toBe("better words");
      expect(await as(STRANGER, "select id from vault_letters")).toHaveLength(0);
    });

    it("opens on its date, and marks it opened for the writer to see", async () => {
      const [{ id }] = await write(HIM, "date", "2020-01-01");
      const [{ r }] = await open(HER, id);
      expect(r.body).toBe("the words");
      expect(r.opened_at).not.toBeNull();
      // Once opened it's hers: no more changes or deleting
      await as(HIM, "update vault_letters set body = 'changed' where id = $1", [id]);
      await as(HIM, "delete from vault_letters where id = $1", [id]);
      expect((await open(HER, id))[0].r.body).toBe("the words");
      await expect(as(HER, "update vault_letters set opened_at = null where id = $1", [id])).rejects.toThrow(/permission denied/);
    });

    it("lets 'open when' letters open whenever she decides", async () => {
      const [{ id }] = await write(HER, "when", null, "Open when you miss me");
      expect((await open(HIM, id))[0].r.body).toBe("the words");
    });

    it("only opens the first-meeting and wedding letters when you both turn your keys", async () => {
      const [{ id }] = await write(HIM, "wedding");
      await expect(open(HER, id)).rejects.toThrow(/STILL_SEALED/);
      expect((await as<{ r: boolean }>(HER, "select turn_key('wedding') as r"))[0].r).toBe(false);
      await expect(open(HER, id)).rejects.toThrow(/STILL_SEALED/);
      // Turning yours again doesn't count twice
      expect((await as<{ r: boolean }>(HER, "select turn_key('wedding') as r"))[0].r).toBe(false);
      // A key turned more than a day ago doesn't count
      await db.query("update vault_keys set turned_at = now() - interval '2 days'");
      expect((await as<{ r: boolean }>(HIM, "select turn_key('wedding') as r"))[0].r).toBe(false);
      expect((await as<{ r: boolean }>(HER, "select turn_key('wedding') as r"))[0].r).toBe(true);
      expect((await open(HER, id))[0].r.body).toBe("the words");
      // The meeting letters are still sealed
      const [{ id: m }] = await write(HIM, "meeting");
      await expect(open(HER, m)).rejects.toThrow(/STILL_SEALED/);
      await expect(as(STRANGER, "select turn_key('meeting')")).rejects.toThrow(/NOT_MEMBER/);
      await expect(as(HER, "insert into vault_unlocks values ('meeting')")).rejects.toThrow(/permission denied/);
    });
  });

  describe("vault extras", () => {
    it("shows the envelope front, keeps the paper, tabs and cards sealed, and lets each tab be torn once", async () => {
      const [{ id }] = await as<{ id: string }>(
        HIM,
        `insert into vault_letters (title, seal, envelope, envelope_photo, body, paper, tabs, cards)
         values ('Open when you have a bad day', 'when', '{"style":"clouds"}', 'him/front.jpg', 'baby,', 'lined',
                 '[{"label":"Strength","note":"You are stronger than this day."},{"label":"Laughter","note":"Remember the citizen?"}]',
                 '["A bad day only lasts 24 hours"]') returning id`,
      );
      expect(await as(HER, "select envelope, envelope_photo from vault_letters")).toEqual([{ envelope: { style: "clouds" }, envelope_photo: "him/front.jpg" }]);
      await expect(as(HER, "select tabs from vault_letters")).rejects.toThrow(/permission denied/);
      await expect(as(HER, "select cards from vault_letters")).rejects.toThrow(/permission denied/);
      await expect(as(HER, "select tear_tab($1, 0)", [id])).rejects.toThrow(/STILL_SEALED/);
      const [{ r }] = await as<{ r: { paper: string; tabs: unknown[]; cards: string[]; torn: number[] } }>(HER, "select open_letter($1) as r", [id]);
      expect(r).toMatchObject({ paper: "lined", cards: ["A bad day only lasts 24 hours"], torn: [] });
      expect(r.tabs).toHaveLength(2);
      expect((await as<{ t: number[] }>(HER, "select tear_tab($1, 1) as t", [id]))[0].t).toEqual([1]);
      expect((await as<{ t: number[] }>(HER, "select tear_tab($1, 1) as t", [id]))[0].t).toEqual([1]);
      await expect(as(HER, "select tear_tab($1, 5)", [id])).rejects.toThrow(/NOT_FOUND/);
      await expect(as(HIM, "select tear_tab($1, 0)", [id])).rejects.toThrow(/NOT_YOURS/);
      await expect(as(HER, "update vault_letters set torn = '[]' where id = $1", [id])).rejects.toThrow(/permission denied/);
    });

    it("opens an 'Open now!' letter straight away", async () => {
      const [{ id }] = await as<{ id: string }>(HIM, "insert into vault_letters (title, seal, body) values ('Open now!', 'now', 'Welcome to the Vault.') returning id");
      expect((await as<{ r: { body: string } }>(HER, "select open_letter($1) as r", [id]))[0].r.body).toBe("Welcome to the Vault.");
      await expect(as(HIM, "insert into vault_letters (title, seal, paper) values ('x', 'now', 'glitter')")).rejects.toThrow(/check constraint/);
    });
  });
  describe("passport", () => {
    const swipe = (user: string, country: string, choice: string) => as(user, "insert into passport_swipes (country, choice) values ($1, $2)", [country, choice]);
    const matches = (user: string) => as<{ country: string; super_by: string | null }>(user, "select country, super_by from passport_matches()");

    it("keeps each of you's swipes private, and only stamps what you both want", async () => {
      await swipe(HIM, "JP", "yes");
      await swipe(HIM, "IS", "yes");
      await swipe(HIM, "FR", "no");
      await swipe(HER, "JP", "yes");
      await swipe(HER, "IS", "no");
      // She can't see a single one of his swipes, only her own
      expect(await as(HER, "select country from passport_swipes order by country")).toEqual([{ country: "IS" }, { country: "JP" }]);
      expect(await as(STRANGER, "select * from passport_swipes")).toHaveLength(0);
      await expect(as(HER, "insert into passport_swipes (by, country, choice) values ($1, 'NG', 'no')", [HIM])).rejects.toThrow(/permission denied/);
      expect(await matches(HER)).toEqual([{ country: "JP", super_by: null }]);
      expect(await matches(STRANGER)).toEqual([]);
      // France isn't a match until she's swiped too
      await swipe(HER, "FR", "yes");
      expect((await matches(HIM)).map((m) => m.country)).toEqual(["JP"]);
      const progress = await as<{ who: string; swiped: number; sealed: boolean }>(HIM, "select who, swiped, sealed from passport_progress() order by who");
      expect(progress).toEqual([{ who: "her", swiped: 3, sealed: false }, { who: "him", swiped: 3, sealed: false }]);
    });

    it("lets one Super Like each overrule a no", async () => {
      await swipe(HER, "PF", "super");
      await expect(swipe(HER, "MV", "super")).rejects.toThrow(/duplicate key/);
      await swipe(HIM, "PF", "no");
      expect(await matches(HIM)).toEqual([{ country: "PF", super_by: "her" }]);
      await expect(swipe(HIM, "PF", "yes")).rejects.toThrow(/duplicate key/);
    });

    it("lets you take a swipe back, but not a stamp", async () => {
      await swipe(HIM, "IT", "no");
      await as(HIM, "delete from passport_swipes where country = 'IT'");
      await swipe(HIM, "IT", "yes");
      await swipe(HER, "IT", "yes");
      await as(HIM, "delete from passport_swipes where country = 'IT'");
      expect((await matches(HER)).map((m) => m.country)).toEqual(["IT"]);
      // and nobody can take back the other's
      await swipe(HER, "GH", "no");
      await as(HIM, "delete from passport_swipes where country = 'GH'");
      expect(await as(HER, "select country from passport_swipes where country = 'GH'")).toHaveLength(1);
    });

    it("draws the first trip from your matches once you've both sealed your passports", async () => {
      for (const c of ["JP", "IT", "GH"]) {
        await swipe(HIM, c, "yes");
        await swipe(HER, c, c === "GH" ? "no" : "yes");
      }
      expect((await as<{ t: string | null }>(HIM, "select passport_seal() as t"))[0].t).toBeNull();
      // Sealed: no more swiping or taking back
      await expect(swipe(HIM, "NG", "yes")).rejects.toThrow(/row-level security/);
      await as(HIM, "delete from passport_swipes where country = 'GH'");
      expect(await as(HIM, "select * from passport_swipes")).toHaveLength(3);
      const [{ t }] = await as<{ t: string }>(HER, "select passport_seal() as t");
      expect(["JP", "IT"]).toContain(t);
      // Drawn once, for good
      expect((await as<{ t: string }>(HIM, "select passport_seal() as t"))[0].t).toBe(t);
      expect(await as(HIM, "select country from passport_trip")).toEqual([{ country: t }]);
      await expect(as(HER, "update passport_trip set country = 'PF'")).rejects.toThrow(/permission denied/);
      await expect(as(STRANGER, "select passport_seal()")).rejects.toThrow(/NOT_MEMBER/);
    });
  });

  describe("monthsary", () => {
    const answer = (who: string, month: number, words = ["a", "b", "c"]) => as(who, "insert into monthsary_answers (month, answers) values ($1, $2)", [month, JSON.stringify(words)]);

    it("keeps your answers sealed until you've both answered", async () => {
      await answer(HER, 1, ["the castle reel", "I reread them", "finish the passport"]);
      // He can see that she's answered, but not what she said
      expect(await as(HIM, "select * from monthsary_answers")).toHaveLength(0);
      expect(await as(HIM, "select who, month from monthsary_status()")).toEqual([{ who: "her", month: 1 }]);
      expect(await as(HER, "select * from monthsary_answers")).toHaveLength(1);
      await answer(HIM, 1);
      expect(await as(HIM, "select * from monthsary_answers where month = 1")).toHaveLength(2);
      expect(await as(HER, "select * from monthsary_answers where month = 1")).toHaveLength(2);
      // A new month starts sealed again
      await answer(HIM, 2);
      expect(await as(HER, "select * from monthsary_answers where month = 2")).toHaveLength(0);
      expect(await as(STRANGER, "select * from monthsary_answers")).toHaveLength(0);
      expect(await as(STRANGER, "select * from monthsary_status()")).toHaveLength(0);
    });

    it("lets you answer once, only for yourself, and never change it", async () => {
      await answer(HIM, 1);
      await expect(answer(HIM, 1)).rejects.toThrow(/duplicate key/);
      await expect(as(HIM, "insert into monthsary_answers (month, answers, by) values (3, '[\"a\",\"b\",\"c\"]', $1)", [HER])).rejects.toThrow(/permission denied/);
      await expect(as(HIM, "update monthsary_answers set answers = '[\"x\",\"y\",\"z\"]'")).rejects.toThrow(/permission denied/);
      await expect(as(HIM, "delete from monthsary_answers")).rejects.toThrow(/permission denied/);
      await expect(answer(HIM, 4, ["only two", "answers"])).rejects.toThrow(/check constraint/);
      await expect(answer(STRANGER, 1)).rejects.toThrow(/row-level security/);
    });
  });

  describe("ious", () => {
    const write = async (who: string, owed_by: string, what = "A plate of jollof") =>
      (await as<{ id: string }>(who, "insert into ious (owed_by, what) values ($1, $2) returning id", [owed_by, what]))[0].id;
    const status = async (id: string) => (await as<{ status: string }>(HIM, "select status from ious where id = $1", [id]))[0].status;

    it("needs the other one to accept, and only the one who's owed marks it paid", async () => {
      const id = await write(HER, "him");
      await expect(as(HER, "update ious set status = 'accepted' where id = $1", [id])).rejects.toThrow(/NOT_YOURS/);
      await as(HIM, "update ious set status = 'accepted' where id = $1", [id]);
      // He owes it, so he can't say it's paid; she can
      await expect(as(HIM, "update ious set status = 'paid' where id = $1", [id])).rejects.toThrow(/NOT_YOURS/);
      await as(HER, "update ious set status = 'paid' where id = $1", [id]);
      expect(await status(id)).toBe("paid");
      const [{ answered_at, paid_at }] = await as<{ answered_at: string; paid_at: string }>(HER, "select answered_at, paid_at from ious where id = $1", [id]);
      expect(answered_at).toBeTruthy();
      expect(paid_at).toBeTruthy();
      // Paid is paid
      await expect(as(HER, "update ious set status = 'accepted' where id = $1", [id])).rejects.toThrow(/IOU_CLOSED/);
      await expect(as(HER, "delete from ious where id = $1 returning id", [id])).resolves.toHaveLength(0);
    });

    it("can't be rewritten once it's been answered, or by the other one", async () => {
      const id = await write(HIM, "her", "One whole day of no teasing");
      await expect(as(HER, "update ious set what = 'nothing' where id = $1", [id])).rejects.toThrow(/NOT_YOURS/);
      await as(HIM, "update ious set what = 'Two whole days of no teasing' where id = $1", [id]);
      await as(HER, "update ious set status = 'declined' where id = $1", [id]);
      await expect(as(HIM, "update ious set what = 'Three' where id = $1", [id])).rejects.toThrow(/NOT_YOURS/);
      await expect(as(HER, "update ious set status = 'accepted' where id = $1", [id])).rejects.toThrow(/IOU_CLOSED/);
      // Declined: the one who wrote it can let it go, the other can't delete it
      expect(await as(HER, "delete from ious where id = $1 returning id", [id])).toHaveLength(0);
      expect(await as(HIM, "delete from ious where id = $1 returning id", [id])).toHaveLength(1);
      await expect(as(HIM, "insert into ious (owed_by, what, status) values ('her', 'x', 'accepted')")).rejects.toThrow(/row-level security/);
      await expect(as(STRANGER, "insert into ious (owed_by, what) values ('her', 'x')")).rejects.toThrow(/row-level security/);
    });
  });

  it("shares 'thinking of you' between just the two of you", async () => {
    await as(HER, "insert into thoughts default values");
    expect(await as(HIM, "select * from thoughts")).toHaveLength(1);
    expect(await as(STRANGER, "select * from thoughts")).toHaveLength(0);
    await expect(as(HIM, "delete from thoughts")).rejects.toThrow(/permission denied/);
  });

  describe("statements", () => {
    const draft = async () =>
      (await as<{ id: string }>(HIM, "insert into statements (title, appeals, admissions, body, request) values ('Statement from the Subject', $1, $2, 'my words', 'Our first proper call') returning id", [JSON.stringify([{ against: "Occasionally annoying", objection: "objection" }]), JSON.stringify(["Exhibit F"])]))[0].id;

    it("keeps a draft private until it's filed, then locks it", async () => {
      const id = await draft();
      expect(await as(HER, "select * from statements")).toHaveLength(0);
      await as(HIM, "update statements set body = 'better words' where id = $1", [id]);
      // She can't rule on (or even touch) a draft
      expect(await as(HER, "update statements set ruling = 'granted' where id = $1 returning id", [id])).toHaveLength(0);
      await as(HIM, "update statements set filed_at = now() where id = $1", [id]);
      const [row] = await as<{ body: string; filed_at: string }>(HER, "select body, filed_at from statements where id = $1", [id]);
      expect(row.body).toBe("better words");
      expect(row.filed_at).toBeTruthy();
      await expect(as(HIM, "update statements set body = 'changed my mind' where id = $1", [id])).rejects.toThrow(/NOT_YOURS/);
      await expect(as(HER, "update statements set body = 'what he meant' where id = $1", [id])).rejects.toThrow(/NOT_YOURS/);
      expect(await as(HIM, "delete from statements where id = $1 returning id", [id])).toHaveLength(0);
      expect(await as(STRANGER, "select * from statements")).toHaveLength(0);
    });

    it("lets only the other one rule on the request, once", async () => {
      const id = await draft();
      await as(HIM, "update statements set filed_at = now() where id = $1", [id]);
      await expect(as(HIM, "update statements set ruling = 'granted' where id = $1", [id])).rejects.toThrow(/NOT_YOURS/);
      await as(HER, "update statements set ruling = 'granted', remark = '9pm. Do not be late.' where id = $1", [id]);
      const [r] = await as<{ ruling: string; ruled_at: string }>(HIM, "select ruling, ruled_at from statements where id = $1", [id]);
      expect(r.ruling).toBe("granted");
      expect(r.ruled_at).toBeTruthy();
      await expect(as(HER, "update statements set ruling = 'denied' where id = $1", [id])).rejects.toThrow(/ALREADY_RULED/);
      await expect(as(HIM, "insert into statements (title, ruling) values ('x', 'granted')")).rejects.toThrow(/row-level security/);
    });

    it("lets you throw away a draft", async () => {
      const id = await draft();
      expect(await as(HIM, "delete from statements where id = $1 returning id", [id])).toHaveLength(1);
    });
  });

  describe("doodle", () => {
    const today = async () => (await db.query<{ d: string }>("select ((now() at time zone 'Europe/London')::date)::text as d")).rows[0].d;
    const draw = async (who: string, word = "castle") =>
      (await as<{ id: string }>(who, "select doodle_save($1::date, $2, $3::jsonb, 20000) as id", [await today(), word, JSON.stringify([{ k: "s", c: "#000", w: 8, p: [1, 2, 3] }])]))[0].id;

    it("hides the word from the guesser until they've guessed it", async () => {
      const id = await draw(HER, "Puff puff");
      expect((await as<{ mask: string }>(HIM, "select mask from doodles"))[0].mask).toBe("____ ____");
      expect(await as(HIM, "select * from doodle_words")).toHaveLength(0);
      expect(await as(HER, "select word from doodle_words")).toEqual([{ word: "Puff puff" }]);
      await expect(as(HIM, "select doodle_hint($1)", [id])).rejects.toThrow(/NOT_YOURS/); // not started
      await as(HIM, "select doodle_start($1)", [id]);
      // No letters yet, right at the start
      expect((await as<{ h: string }>(HIM, "select doodle_hint($1) as h", [id]))[0].h).toBe("____ ____");
      expect((await as<{ r: { correct: boolean } }>(HIM, "select doodle_guess($1, 'cookies') as r", [id]))[0].r.correct).toBe(false);
      expect(await as(HIM, "select * from doodle_words")).toHaveLength(0);
      const [{ r }] = await as<{ r: { correct: boolean; word: string; points: number } }>(HIM, "select doodle_guess($1, ' PUFF-PUFF ') as r", [id]);
      expect(r.correct).toBe(true);
      expect(r.word).toBe("Puff puff");
      expect(r.points).toBeGreaterThan(90);
      expect(await as(HIM, "select word from doodle_words")).toEqual([{ word: "Puff puff" }]);
      const [g] = await as<{ guesses: unknown[]; solved: boolean }>(HER, "select guesses, solved from doodle_guesses");
      expect(g.guesses).toHaveLength(2);
      expect(g.solved).toBe(true);
      await expect(as(HIM, "select doodle_guess($1, 'puff puff')", [id])).rejects.toThrow(/ALREADY_GUESSED/);
    });

    it("gives hints as the clock runs, and the word when you give up", async () => {
      const id = await draw(HER, "castle");
      await as(HIM, "select doodle_start($1)", [id]);
      await db.query("update doodle_guesses set started_at = now() - interval '17 seconds'"); // 85% of 20s
      expect((await as<{ h: string }>(HIM, "select doodle_hint($1) as h", [id]))[0].h).toBe("c__t__");
      expect((await as<{ w: string }>(HIM, "select doodle_give_up($1) as w", [id]))[0].w).toBe("castle");
      expect((await as<{ points: number; solved: boolean }>(HIM, "select points, solved from doodle_guesses"))[0]).toEqual({ points: 0, solved: false });
      await expect(as(HIM, "select doodle_guess($1, 'castle')", [id])).rejects.toThrow(/ALREADY_GUESSED/);
    });

    it("keeps the rules: one drawing a day, no guessing your own, no writing round the rules", async () => {
      const id = await draw(HIM);
      await expect(draw(HIM, "again")).rejects.toThrow(/duplicate key/);
      await expect(as(HIM, "select doodle_start($1)", [id])).rejects.toThrow(/NOT_YOURS/);
      await expect(as(STRANGER, "select doodle_start($1)", [id])).rejects.toThrow(/NOT_YOURS/);
      await expect(as(HER, "select doodle_save('2020-01-01', 'x', '[]', 5000)")).rejects.toThrow(/WRONG_DAY/);
      await expect(as(HER, "insert into doodle_guesses (doodle_id, by, solved, points, finished_at) values ($1, $2, true, 100, now())", [id, HER])).rejects.toThrow(/permission denied/);
      await expect(as(HER, "update doodles set mask = 'x'")).rejects.toThrow(/permission denied/);
      expect(await as(STRANGER, "select * from doodles")).toHaveLength(0);
    });
  });
});
