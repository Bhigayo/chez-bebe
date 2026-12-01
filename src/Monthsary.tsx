// Monthsary: on the same day every month, three questions each, answered in secret.
// Nobody sees anything until you've both answered; then the answers open side by side.

import { useEffect, useState } from "react";
import { useChez } from "./data";
import { monthsaryDate, monthsaryNow, monthsaryQuestions, monthsaryState, plural } from "./logic";
import { store } from "./store";
import { Icon, prettyDate, Sheet, useAction } from "./ui";

const seenKey = (id: string, month: number) => `chez:seen-monthsary:${id}:${month}`;
const wasSeen = (id: string, month: number) => {
  try {
    return localStorage.getItem(seenKey(id, month)) === "1";
  } catch {
    return false;
  }
};
const markSeen = (id: string, month: number) => {
  try {
    localStorage.setItem(seenKey(id, month), "1");
  } catch {
    // fine
  }
};

export const monthsaryTitle = (month: number) => (month % 12 === 0 ? plural(month / 12, "year") : plural(month, "month"));

/** On Home: on the day itself, and after it until you've answered and seen theirs. */
export function MonthsaryCard() {
  const { me, t, now, them } = useChez();
  const [answering, setAnswering] = useState(false);
  const anniversary = t.dates.find((d) => d.kind === "anniversary")?.date ?? null;
  const m = monthsaryNow(anniversary, now);
  if (!m) return null;
  const st = monthsaryState(t.monthsary_status, m.month, me.who);
  if (!m.today && st.mine && (!st.both || wasSeen(me.user_id, m.month))) return null;
  return (
    <section className="monthsary-card">
      <p className="kicker">Monthsary No. {m.month}</p>
      <h2>{monthsaryTitle(m.month)} together</h2>
      {!st.mine ? (
        <>
          <p>Three questions, answered in secret. Nothing opens until you've both answered.</p>
          <p className="small soft">{st.theirs ? `${them} has already answered. Your turn.` : `${them} hasn't answered yet.`}</p>
          <button className="btn gold wide" onClick={() => setAnswering(true)}>
            Answer this month's questions
          </button>
        </>
      ) : !st.both ? (
        <p>Yours are sealed. Waiting for {them} to answer.</p>
      ) : (
        <>
          <p>You've both answered.</p>
          <a className="btn gold wide" href="#/us/monthsary">
            Open the answers
          </a>
        </>
      )}
      {answering && <AnswerSheet month={m.month} onClose={() => setAnswering(false)} />}
    </section>
  );
}

function AnswerSheet({ month, onClose }: { month: number; onClose: () => void }) {
  const { me, t, them, reload } = useChez();
  const qs = monthsaryQuestions(month);
  const [answers, setAnswers] = useState(["", "", ""]);
  const { busy, error, run } = useAction();
  const theyAnswered = monthsaryState(t.monthsary_status, month, me.who).theirs;
  return (
    <Sheet title={`Monthsary No. ${month}`} onClose={onClose} tone="royal">
      <p className="muted small">{them} won't see these until they've answered too. Once sent, they're sealed: no changes.</p>
      {qs.map((q, i) => (
        <label className="field" key={q}>
          <span>{q}</span>
          <textarea rows={3} maxLength={500} value={answers[i]} onChange={(e) => setAnswers(answers.map((a, j) => (j === i ? e.target.value : a)))} />
        </label>
      ))}
      {error && <p className="err">{error}</p>}
      <button
        className="btn primary wide"
        disabled={busy || answers.some((a) => !a.trim())}
        onClick={() =>
          run(async () => {
            await store.answerMonthsary(
              month,
              answers.map((a) => a.trim()),
            );
            void store.notify("Monthsary", theyAnswered ? `${me.name} has answered. Your monthsary answers are open.` : `${me.name} has answered this month's questions. Your turn.`);
            await reload();
            onClose();
          })
        }
      >
        {busy ? "Sealing…" : "Seal my answers"}
      </button>
    </Sheet>
  );
}

/** Us → Monthsary: every month so far, newest first. */
export function MonthsaryList() {
  const { me, partner, t, now, them } = useChez();
  const [answering, setAnswering] = useState<number | null>(null);
  const anniversary = t.dates.find((d) => d.kind === "anniversary")?.date ?? null;
  const current = monthsaryNow(anniversary, now);
  const months = current ? Array.from({ length: current.month }, (_, i) => current.month - i) : [];
  useEffect(() => {
    for (const month of months) if (monthsaryState(t.monthsary_status, month, me.who).both) markSeen(me.user_id, month);
  });
  if (!anniversary)
    return (
      <p className="empty">
        Add your anniversary in the <a href="#/us/timeline">Timeline</a> first (as “Anniversary”). Then on that day every month, three new questions arrive here.
      </p>
    );
  return (
    <>
      <p className="muted">On the {ordinal(Number(anniversary.slice(8, 10)))} of every month: three questions each, answered in secret. Nothing opens until you've both answered.</p>
      {months.length === 0 && <p className="empty">The first one arrives on {prettyDate(monthsaryDate(anniversary, 1))}.</p>}
      {months.map((month) => {
        const st = monthsaryState(t.monthsary_status, month, me.who);
        const qs = monthsaryQuestions(month);
        const mine = t.monthsary_answers.find((a) => a.month === month && a.by === me.user_id);
        const theirs = partner && t.monthsary_answers.find((a) => a.month === month && a.by === partner.user_id);
        return (
          <article className={`monthsary ${st.both ? "open" : ""}`} key={month}>
            <header>
              <small className="kicker">
                No. {month} · {prettyDate(monthsaryDate(anniversary, month), { day: "numeric", month: "long" })}
              </small>
              <h3>{monthsaryTitle(month)} together</h3>
            </header>
            {st.both && mine && theirs ? (
              qs.map((q, i) => (
                <div className="ms-q" key={q}>
                  <p className="ms-question">{q}</p>
                  <div className="ms-pair">
                    <div className={`ms-a who-${me.who}`}>
                      <small>You</small>
                      <p>{mine.answers[i]}</p>
                    </div>
                    <div className={`ms-a who-${partner!.who}`}>
                      <small>{them}</small>
                      <p>{theirs.answers[i]}</p>
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div className="ms-sealed">
                <Icon name="seal" size={26} />
                <div>
                  <p>
                    {st.mine ? "Your answers are sealed" : "You haven't answered yet"}. {st.theirs ? `${them} has answered.` : `${them} hasn't answered yet.`}
                  </p>
                  {!st.mine && (
                    <button className="btn primary small" onClick={() => setAnswering(month)}>
                      Answer
                    </button>
                  )}
                </div>
              </div>
            )}
          </article>
        );
      })}
      {answering !== null && <AnswerSheet month={answering} onClose={() => setAnswering(null)} />}
    </>
  );
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
