// Statements: a formal filing in the Court, in case-file style.
// Appeals against witness statements, exhibits admitted, a statement in your own words, and one request.
// You can keep it as a draft (only you can see it) until it's ready. Once filed it can't be changed; the other one rules on the request.

import { useState } from "react";
import { useChez } from "./data";
import { Icon, prettyDate, Sheet, useAction, when } from "./ui";
import type { Appeal, Statement } from "./types";

// From her Case File 1201-2026, for quick picking
const WITNESSES = ["Occasionally annoying", "Professional rage-baiter", "Self-appointed ice to her fire", "Funny and adorable", "Patient", "Calm and soft-spoken", "Thoughtful and intentional", "A good listener"];
const EXHIBITS = ["Exhibit A: The good morning messages", "Exhibit B: The random updates", "Exhibit C: The patience", "Exhibit D: The rage-baiting", "Exhibit E: The intentionality", "Exhibit F: The open-when app"];

export function StatementList() {
  const { t } = useChez();
  const list = [...t.statements].sort((a, b) => (b.filed_at ?? b.created_at).localeCompare(a.filed_at ?? a.created_at));
  if (!list.length) return null;
  return (
    <>
      <h2 className="section">Statements</h2>
      {list.map((s) => (
        <StatementCard key={s.id} s={s} />
      ))}
    </>
  );
}

export function FileStatementButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn wide statement-btn" onClick={() => setOpen(true)}>
        <Icon name="seal" size={18} /> File a statement
      </button>
      {open && <WriteStatement onClose={() => setOpen(false)} />}
    </>
  );
}

function StatementCard({ s }: { s: Statement }) {
  const { me, members, now, them, edit, remove } = useChez();
  const [editing, setEditing] = useState(false);
  const [remark, setRemark] = useState("");
  const { busy, error, run } = useAction();
  const author = members.find((m) => m.user_id === s.by);
  const mine = s.by === me.user_id;
  const draft = !s.filed_at;
  return (
    <article className={`dossier ${draft ? "draft" : ""}`}>
      <div className="dossier-bar">
        <span>
          <i className="rec-dot" /> {draft ? "DRAFT · ONLY YOU CAN SEE THIS" : `FILED · ${when(s.filed_at!, now).toUpperCase()}`}
        </span>
        <span>{s.filed_at ? prettyDate(s.filed_at.slice(0, 10), { day: "2-digit", month: "2-digit", year: "numeric" }) : ""}</span>
      </div>
      <div className="dossier-paper">
        {!draft && <span className="d-stamp">Filed</span>}
        {s.re && <small className="d-re">Re: {s.re}</small>}
        <h3>{s.title}</h3>
        <dl className="d-fields">
          <div>
            <dt>FILED BY</dt>
            <dd>{author?.name ?? "?"}</dd>
          </div>
          <div>
            <dt>FOR THE ATTENTION OF</dt>
            <dd>{mine ? them : "You"}</dd>
          </div>
        </dl>

        {s.appeals.length > 0 && (
          <>
            <h4 className="d-sub">Appeals</h4>
            {s.appeals.map((a, i) => (
              <div className="d-appeal" key={i}>
                <small>RE: WITNESS STATEMENT “{a.against.toUpperCase()}”</small>
                <p>{a.objection}</p>
              </div>
            ))}
          </>
        )}

        {s.admissions.length > 0 && (
          <>
            <h4 className="d-sub">Evidence admitted</h4>
            <ul className="d-admit">
              {s.admissions.map((x) => (
                <li key={x}>
                  <span>{x}</span>
                  <b>Admitted</b>
                </li>
              ))}
            </ul>
          </>
        )}

        {s.body && (
          <>
            <h4 className="d-sub">Statement</h4>
            <div className="d-body">{s.body}</div>
          </>
        )}

        {s.request && (
          <div className="d-request">
            <small>FORMAL REQUEST</small>
            <p>{s.request}</p>
            {s.ruling ? (
              <div className="d-ruling">
                <span className={`d-stamp big ${s.ruling}`}>{s.ruling === "granted" ? "Granted" : "Denied"}</span>
                {s.remark && <p className="d-remark">“{s.remark}”</p>}
              </div>
            ) : mine ? (
              !draft && <p className="d-wait">Awaiting {them}'s ruling.</p>
            ) : (
              <div className="d-rule">
                <input value={remark} onChange={(e) => setRemark(e.target.value)} maxLength={300} placeholder="Your remarks (optional)" />
                <div className="row">
                  <button
                    className="btn primary"
                    disabled={busy}
                    onClick={() => run(() => edit("statements", s.id, { ruling: "granted", remark: remark.trim() || null, ruled_at: new Date().toISOString() }, ["The Court", `${me.name} has ruled on your request: granted.`]))}
                  >
                    Grant it
                  </button>
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() => run(() => edit("statements", s.id, { ruling: "denied", remark: remark.trim() || null, ruled_at: new Date().toISOString() }, ["The Court", `${me.name} has ruled on your request: denied.`]))}
                  >
                    Deny it
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {draft && mine && (
          <div className="row d-actions">
            <button className="btn small" onClick={() => setEditing(true)}>
              Keep writing
            </button>
            <button
              className="btn primary small"
              disabled={busy}
              onClick={() =>
                confirm(`File it with the Court? ${them} will see it straight away, and it can't be changed after.`) &&
                run(() => edit("statements", s.id, { filed_at: new Date().toISOString() }, ["The Court", `${me.name} has filed a statement: ${s.title}`]))
              }
            >
              File it
            </button>
            <button className="link danger" disabled={busy} onClick={() => confirm("Throw this draft away?") && run(() => remove("statements", s.id))}>
              Discard
            </button>
          </div>
        )}
        {error && <p className="err">{error}</p>}
      </div>
      {editing && <WriteStatement onClose={() => setEditing(false)} draft={s} />}
    </article>
  );
}

function WriteStatement({ onClose, draft }: { onClose: () => void; draft?: Statement }) {
  const { add, edit } = useChez();
  const [title, setTitle] = useState(draft?.title ?? "Statement from the Subject");
  const [re, setRe] = useState(draft?.re ?? "Case File 1201-2026: The case of the unexpected boyfriend");
  const [appeals, setAppeals] = useState<Appeal[]>(draft?.appeals ?? []);
  const [admissions, setAdmissions] = useState<string[]>(draft?.admissions ?? []);
  const [body, setBody] = useState(draft?.body ?? "");
  const [request, setRequest] = useState(draft?.request ?? "");
  const [custom, setCustom] = useState("");
  const { busy, error, run } = useAction();
  const toggle = (x: string) => setAdmissions(admissions.includes(x) ? admissions.filter((a) => a !== x) : [...admissions, x]);
  const fields = () => ({
    title: title.trim() || "Statement",
    re: re.trim() || null,
    appeals: appeals.filter((a) => a.against.trim() && a.objection.trim()).map((a) => ({ against: a.against.trim(), objection: a.objection.trim() })),
    admissions,
    body: body.trim() || null,
    request: request.trim() || null,
  });
  return (
    <Sheet title={draft ? "Your statement" : "File a statement"} onClose={onClose} tone="royal">
      <p className="muted small">Saved as a draft that only you can see. File it when it's ready: after that it can't be changed.</p>
      <label className="field">
        <span>Title</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
      </label>
      <label className="field">
        <span>In response to (optional)</span>
        <input value={re} onChange={(e) => setRe(e.target.value)} maxLength={160} />
      </label>

      <div className="field">
        <span>Appeals against witness statements</span>
        {appeals.map((a, i) => (
          <div className="appeal-edit" key={i}>
            <div className="note-new">
              <input value={a.against} onChange={(e) => setAppeals(appeals.map((x, j) => (j === i ? { ...x, against: e.target.value } : x)))} placeholder="Witness statement" maxLength={80} />
              <button className="icon-btn" aria-label="Remove appeal" onClick={() => setAppeals(appeals.filter((_, j) => j !== i))}>
                <Icon name="trash" size={16} />
              </button>
            </div>
            <textarea rows={2} value={a.objection} onChange={(e) => setAppeals(appeals.map((x, j) => (j === i ? { ...x, objection: e.target.value } : x)))} placeholder="The defence objects…" maxLength={400} />
          </div>
        ))}
        <div className="chips">
          {WITNESSES.filter((w) => !appeals.some((a) => a.against === w)).map((w) => (
            <button key={w} className="chip" onClick={() => setAppeals([...appeals, { against: w, objection: "" }])}>
              + {w}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <span>Evidence you admit to</span>
        <div className="chips">
          {[...EXHIBITS, ...admissions.filter((a) => !EXHIBITS.includes(a))].map((x) => (
            <button key={x} className={`chip ${admissions.includes(x) ? "on" : ""}`} aria-pressed={admissions.includes(x)} onClick={() => toggle(x)}>
              {admissions.includes(x) ? "✓ " : ""}
              {x}
            </button>
          ))}
        </div>
        <div className="note-new">
          <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Admit to something else" maxLength={100} />
          <button
            className="btn small"
            disabled={!custom.trim()}
            onClick={() => {
              if (!admissions.includes(custom.trim())) setAdmissions([...admissions, custom.trim()]);
              setCustom("");
            }}
          >
            Add
          </button>
        </div>
      </div>

      <label className="field">
        <span>Your statement</span>
        <textarea rows={10} value={body} onChange={(e) => setBody(e.target.value)} maxLength={12000} placeholder="In your own words." />
      </label>
      <label className="field">
        <span>Your formal request (optional)</span>
        <input value={request} onChange={(e) => setRequest(e.target.value)} maxLength={300} placeholder="What you're asking the Court to grant" />
        <small className="muted">She'll grant it or deny it.</small>
      </label>
      {error && <p className="err">{error}</p>}
      <button
        className="btn primary wide"
        disabled={busy}
        onClick={() =>
          run(async () => {
            if (draft) await edit("statements", draft.id, fields());
            else await add("statements", { ...fields(), filed_at: null, ruling: null, remark: null, ruled_at: null });
            onClose();
          })
        }
      >
        {busy ? "Saving…" : "Save draft"}
      </button>
    </Sheet>
  );
}
