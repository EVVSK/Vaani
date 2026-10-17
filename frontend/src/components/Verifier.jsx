import { STATUS_LABEL } from "../data/verify.js";
import SourceAudio from "./SourceAudio.jsx";
import { plainRule, useT } from "../data/ui.jsx";

const NUMBER_ICON = { exact: "✅", interpreted: "🔶", unsupported: "⛔" };

export function VerifyBadge({ check }) {
  const t = useT();
  if (!check) return null;
  return <div className={"verify verify-" + check.status}>
    <span className="verify-status">{t(STATUS_LABEL[check.status] || check.status)}</span>
    {!!check.numbers?.length && <span className="num-chips">{check.numbers.map(n =>
      <span key={n.value} className={"num num-" + n.status} title={t(n.status === "interpreted" ? "The AI read this number from the spoken words. Please confirm." : n.status === "unsupported" ? "Nobody said this number." : "This number appears in the speech.")}>
        {NUMBER_ICON[n.status]} {n.value}{n.status === "interpreted" ? <> ← <q>{n.spoken}</q></> : n.status === "unsupported" ? " (" + t("not spoken") + ")" : ""}
      </span>)}</span>}
    {!!check.vague?.length && <span className="num-chips">{check.vague.map(v => <span key={v.term} className="num num-vague" title={v.question}>🔎 “{v.term}” · {v.question}</span>)}</span>}
    {check.quote_note && <span className="quote-note">🔧 {check.quote_note}</span>}
  </div>;
}

export function VerifierSummary({ rules, checks, rejected = [], brain }) {
  const t = useT();
  const count = status => checks.filter(c => c.status === status).length;
  const problems = count("unsupported_number") + count("rejected"), vague = checks.reduce((n, c) => n + (c.vague?.length || 0), 0);
  return <aside className="card verifier" aria-label={t("Verifier")}>
    <div className="verifier-head"><h2>🛡️ {t("Verifier")}</h2><span className="source-note">{t("Every requirement must quote the speaker exactly, and every number must have been said.")}{brain ? " " + t("Drafted by {brain}.", { brain }) : ""}</span></div>
    <div className="verifier-counts">
      <span className="vc vc-ok">✅ {t("{n} verified", { n: count("verified") })}</span>
      <span className="vc vc-warn">🔶 {t("{n} numbers to confirm", { n: count("needs_confirmation") })}</span>
      <span className="vc vc-bad">⛔ {t(problems === 1 ? "{n} problem" : "{n} problems", { n: problems })}</span>
      <span className="vc vc-bad">🚫 {t(rejected.length === 1 ? "{n} AI claim blocked" : "{n} AI claims blocked", { n: rejected.length })}</span>
      <span className="vc vc-warn">🔎 {t(vague === 1 ? "{n} vague term to clarify" : "{n} vague terms to clarify", { n: vague })}</span>
    </div>
    {!!rejected.length && <ul className="rejected-list">{rejected.map((r, i) => <li key={i}><s>{r.title ? r.title + ": " : ""}{r.text}</s> <span className="reason">{r.reason}{r.source_quote ? " · " + t("claimed quote:") + ` “${r.source_quote}”` : ""}</span></li>)}</ul>}
    {!rules.length && <p>{t("No requirements yet.")}</p>}
  </aside>;
}

export function ConflictCard({ conflict, rules, evidence, onKeep, onLater }) {
  const t = useT();
  const pair = conflict.rule_ids.map(id => rules.find(r => r.id === id)).filter(Boolean);
  if (pair.length !== 2) return null;
  return <article className="card conflict-card" role="alert">
    <h2>⚠️ {t("Stakeholders disagree:")} {conflict.topic}</h2>
    <p>{conflict.explanation}</p>
    <div className="conflict-pair">{pair.map(r => <div key={r.id} className="conflict-side">
      <span className="speaker-chip">{r.speaker ? t(r.speaker) : t("Unknown speaker")}</span>
      <h3>{r.title}</h3><p className="plain-rule">{plainRule(r, t)}</p><blockquote>{r.source_quote}</blockquote>
      <SourceAudio evidence={evidence.find(e => e.id === r.evidence_id)} start={r.start} end={r.end} />
      <button className="btn btn-ok" onClick={() => onKeep(r.id, pair.find(o => o.id !== r.id).id)}>{r.speaker ? t("Keep {name}'s version", { name: t(r.speaker) }) : t("Keep this version")}</button>
    </div>)}</div>
    <button className="btn btn-ghost" onClick={onLater}>{t("Decide later (keep both, list as open question)")}</button>
  </article>;
}
