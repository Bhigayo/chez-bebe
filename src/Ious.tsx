// IOUs: lost bets, dares and "you owe me". Either of you writes one; the other has to accept it.
// The one who's owed marks it paid. Everything outstanding gets paid the first time you're in the same room.

import { useState } from "react";
import { useChez } from "./data";
import { iouTally, isQuiet, owedTo } from "./logic";
import { Icon, Sheet, useAction, when } from "./ui";
import type { Iou, Who } from "./types";

const WHY = ["Lost a bet", "Lost the duel", "A dare", "Admitted I was right", "Lost the court case"];
const WHAT = ["A plate of jollof", "A forehead kiss", "A whole day of no teasing", "A long voice note", "Breakfast, my choice"];

export default function Ious({ quiet }: { quiet: boolean }) {
  const { me, partner, t, them } = useChez();
  const [adding, setAdding] = useState(false);
  const tally = iouTally(t.ious);
  const newest = (a: Iou, b: Iou) => b.created_at.localeCompare(a.created_at);
  const forMe = t.ious.filter((i) => i.status === "pending" && i.by !== me.user_id).sort(newest);
  const sent = t.ious.filter((i) => i.status === "pending" && i.by === me.user_id).sort(newest);
  const outstanding = t.ious.filter((i) => i.status === "accepted").sort(newest);
  const declined = t.ious.filter((i) => i.status === "declined" && i.by === me.user_id).sort(newest);
  const paid = t.ious.filter((i) => i.status === "paid").sort((a, b) => (b.paid_at ?? "").localeCompare(a.paid_at ?? ""));
  const theirWho: Who = partner?.who ?? (me.who === "him" ? "her" : "him");
  return (
    <>
      <div className="record">
        <div>
          <b>{tally[me.who]}</b>
          <small>you owe</small>
        </div>
        <span>outstanding</span>
        <div>
          <b>{tally[theirWho]}</b>
          <small>{them} owes</small>
        </div>
      </div>
      <p className="muted small iou-lead">Everything outstanding gets paid the first time you're in the same room. No exceptions.</p>
      <button className="btn primary wide" disabled={quiet} onClick={() => setAdding(true)}>
        <Icon name="iou" size={18} /> Write an IOU
      </button>

      {forMe.length > 0 && <h2 className="section">Waiting for you</h2>}
      {forMe.map((i) => (
        <IouCard key={i.id} i={i} />
      ))}
      {outstanding.length > 0 && <h2 className="section">Outstanding</h2>}
      {outstanding.map((i) => (
        <IouCard key={i.id} i={i} />
      ))}
      {sent.length > 0 && <h2 className="section">Waiting for {them}</h2>}
      {sent.map((i) => (
        <IouCard key={i.id} i={i} />
      ))}
      {declined.length > 0 && <h2 className="section">Declined</h2>}
      {declined.map((i) => (
        <IouCard key={i.id} i={i} />
      ))}
      {paid.length > 0 && <h2 className="section">Paid off</h2>}
      {paid.map((i) => (
        <IouCard key={i.id} i={i} />
      ))}
      {t.ious.length === 0 && <p className="empty">Nobody owes anybody anything. For now.</p>}
      {adding && <AddIou onClose={() => setAdding(false)} />}
    </>
  );
}

function IouCard({ i }: { i: Iou }) {
  const { me, partner, members, t, now, them, edit, remove, add } = useChez();
  const courtClosed = partner ? isQuiet(t.checkins, partner.user_id, now) : false;
  const { busy, error, run } = useAction();
  const debtor = members.find((m) => m.who === i.owed_by);
  const creditor = members.find((m) => m.who === owedTo(i));
  const name = (m: typeof debtor) => (m?.user_id === me.user_id ? "You" : m?.name ?? "?");
  const iWrote = i.by === me.user_id;
  const iAmOwed = owedTo(i) === me.who;
  const owes = `${name(debtor)} ${debtor?.user_id === me.user_id ? "owe" : "owes"} ${creditor?.user_id === me.user_id ? "you" : creditor?.name ?? "?"}`;
  return (
    <article className={`iou ${i.status}`}>
      <div className="iou-top">
        <small className="kicker">{owes}</small>
        <small className="muted">{when(i.created_at, now)}</small>
      </div>
      <h3>{i.what}</h3>
      {i.why && <p className="iou-why">{i.why}</p>}
      {i.status === "paid" && <span className="iou-paid">Paid</span>}

      {i.status === "pending" && !iWrote && (
        <div className="row">
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => run(() => edit("ious", i.id, { status: "accepted", answered_at: new Date().toISOString() }, ["IOUs", `${me.name} accepted: ${i.what}`]))}
          >
            <Icon name="check" size={16} /> Accept
          </button>
          <button className="btn" disabled={busy} onClick={() => run(() => edit("ious", i.id, { status: "declined", answered_at: new Date().toISOString() }, ["IOUs", `${me.name} declined: ${i.what}`]))}>
            Decline
          </button>
        </div>
      )}
      {i.status === "pending" && iWrote && (
        <p className="muted small">
          Waiting for {them} to accept.{" "}
          <button className="link" disabled={busy} onClick={() => run(() => remove("ious", i.id))}>
            Take it back
          </button>
        </p>
      )}
      {i.status === "accepted" &&
        (iAmOwed ? (
          <button className="btn small" disabled={busy} onClick={() => run(() => edit("ious", i.id, { status: "paid", paid_at: new Date().toISOString() }, ["IOUs", `${me.name} says you've paid up: ${i.what}`]))}>
            Mark as paid
          </button>
        ) : (
          <p className="muted small">{creditor?.name ?? them} marks it paid once you've paid up.</p>
        ))}
      {i.status === "declined" && iWrote && (
        <div className="row">
          <span className="small muted">{them} declined.</span>
          {iAmOwed && !courtClosed && (
            <button
              className="btn small"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await add("cases", { title: "Refusing to pay up", charge: `Declined the IOU “${i.what}”${i.why ? ` (${i.why.toLowerCase()})` : ""}. Let the court decide.` }, ["The Court", `${me.name} has filed a case against you: Refusing to pay up`]);
                  await remove("ious", i.id);
                  location.hash = "#/court";
                })
              }
            >
              <Icon name="gavel" size={16} /> Take it to court
            </button>
          )}
          <button className="link" disabled={busy} onClick={() => run(() => remove("ious", i.id))}>
            Let it go
          </button>
        </div>
      )}
      {error && <p className="err">{error}</p>}
    </article>
  );
}

function AddIou({ onClose }: { onClose: () => void }) {
  const { me, partner, them, add } = useChez();
  const theirWho: Who = partner?.who ?? (me.who === "him" ? "her" : "him");
  const [owedBy, setOwedBy] = useState<Who>(theirWho);
  const [what, setWhat] = useState("");
  const [why, setWhy] = useState("");
  const { busy, error, run } = useAction();
  return (
    <Sheet title="Write an IOU" onClose={onClose} tone="royal">
      <div className="seg-btns">
        <button className={owedBy === theirWho ? "on" : ""} onClick={() => setOwedBy(theirWho)}>
          {them} owes me
        </button>
        <button className={owedBy === me.who ? "on" : ""} onClick={() => setOwedBy(me.who)}>
          I owe {them}
        </button>
      </div>
      <label className="field">
        <span>What's owed</span>
        <input value={what} onChange={(e) => setWhat(e.target.value)} maxLength={200} placeholder={WHAT[0]} />
      </label>
      <div className="chips">
        {WHAT.map((w) => (
          <button key={w} className="chip" onClick={() => setWhat(w)}>
            {w}
          </button>
        ))}
      </div>
      <label className="field">
        <span>Why (optional)</span>
        <input value={why} onChange={(e) => setWhy(e.target.value)} maxLength={200} placeholder="Lost the bet about the castle" />
      </label>
      <div className="chips">
        {WHY.map((w) => (
          <button key={w} className="chip" onClick={() => setWhy(w)}>
            {w}
          </button>
        ))}
      </div>
      <p className="muted small">{them} has to accept it before it counts.</p>
      {error && <p className="err">{error}</p>}
      <button
        className="btn primary wide"
        disabled={!what.trim() || busy}
        onClick={() =>
          run(async () => {
            await add("ious", { owed_by: owedBy, what: what.trim(), why: why.trim() || null, status: "pending", answered_at: null, paid_at: null }, [
              "IOUs",
              owedBy === me.who ? `${me.name} says ${me.who === "him" ? "he owes" : "she owes"} you: ${what.trim()}` : `${me.name} says you owe ${me.who === "him" ? "him" : "her"}: ${what.trim()}`,
            ]);
            onClose();
          })
        }
      >
        {busy ? "Sending…" : `Send it to ${them}`}
      </button>
    </Sheet>
  );
}
