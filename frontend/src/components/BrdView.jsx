import { cloneElement, useRef, useState } from "react";
import { api, playClips } from "../api/client.js";
import { toJson, toYaml, download, fileName } from "../data/export.js";
import PhoneFrame, { openSandboxed } from "./PhoneFrame.jsx";
import SourceAudio from "./SourceAudio.jsx";
import { VerifyBadge } from "./Verifier.jsx";
import { useT } from "../data/ui.jsx";

const ORIGIN = { spoken: ["🗣️", "Spoken"], suggested: ["💡", "AI suggestion: confirm"] };
const Tr = ({ text, translations }) => translations?.[text] ? <span className="tr" lang="mul">{translations[text]}</span> : null;

export function Document({ brd, evidence = [], portal, translations }) {
  const t = useT();
  let n = 0;
  return <article className="brd-doc">
    <header className="doc-head"><div className="eyebrow">{brd.document_type}</div><h2>{brd.project_name}</h2><p className="source-note">{brd.status}</p>
      {brd.demo && <p className="demo-banner">{t("DEMONSTRATION: sample content, not a client's signed requirements.")}</p>}</header>
    {Object.entries(brd.metadata || {}).some(([k, v]) => v && !["ticketSummary", "review_notes"].includes(k)) && <dl className="metadata">
      {Object.entries(brd.metadata).filter(([k, v]) => v && !["ticketSummary", "review_notes"].includes(k)).map(([k, v]) => <div key={k}><dt>{t(k.replaceAll("_", " "))}</dt><dd>{v}</dd></div>)}
    </dl>}

    {Object.entries(brd.sections || {}).map(([key, items]) => <section className="brd-sec" key={key}>
      <h3>{++n}. {t(brd.section_titles?.[key] || key)}</h3>
      {items.length ? <ul className="doc-items">{items.map((item, i) => <li key={i} className={"origin-" + item.origin}>
        <span>{item.text}</span> <span className="origin-tag" title={t(item.origin === "suggested" ? "Not said by anyone. The AI suggests it; confirm or remove." : "Backed by the exact words below.")}>{ORIGIN[item.origin]?.[0]} {t(ORIGIN[item.origin]?.[1] || item.origin)}</span>
        <Tr text={item.text} translations={translations} />
        {item.source_quote && item.source_quote !== item.text.replace(/^[^:]+: /, "") && <q className="item-quote">{item.source_quote}</q>}
      </li>)}</ul> : <p className="empty">{t("Not captured yet.")}</p>}
    </section>)}

    <section className="brd-sec">
      <h3>{++n}. {t("Functional requirements and traceability")}</h3>
      <p className="source-note">{t("Each requirement links to the exact words and the original audio of the person who said it.")}</p>
      {brd.business_rules.length ? brd.business_rules.map(r => <article className="document-rule" key={r.id}>
        <div className="fr-head"><span className="fr-id">{r.req_id}</span><h4>{r.title}</h4>{r.speaker && <span className="speaker-chip">{r.speaker}</span>}</div>
        <p className="logic">{r.rule}</p><Tr text={r.rule} translations={translations} />
        <VerifyBadge check={r.verification} />
        {!!r.acceptance?.length && <div className="acceptance"><b>{t("Acceptance criteria")}</b><ul>{r.acceptance.map((a, i) => <li key={i}>{a}</li>)}</ul></div>}
        <blockquote>{r.source_quote || t("No source quote")}</blockquote>
        <SourceAudio evidence={evidence.find(e => e.id === r.evidence_id)} start={r.start} end={r.end} portal={portal}
          caption={r.start != null ? "🔊 " + t("Hear {name} say it · {start}s–{end}s", { name: r.speaker ? t(r.speaker) : t("the speaker"), start: r.start, end: r.end }) : undefined} />
        <p className="source-note">{t("Approved by {name}", { name: r.approved_by || t("pending") })}{r.approved_at ? " · " + new Date(r.approved_at).toLocaleString() : ""}</p>
      </article>) : <p className="empty">{t("No approved requirements.")}</p>}
    </section>

    <section className="brd-sec"><h3>{++n}. {t("Open questions")}</h3>
      {brd.open_questions?.length ? <ul>{brd.open_questions.map((q, i) => <li key={i}>{q}<Tr text={q} translations={translations} /></li>)}</ul> : <p>{t("None.")}</p>}</section>

    {!!brd.rejected?.length && <section className="brd-sec verification-report"><h3>{++n}. {t("Verification report: blocked AI content")}</h3>
      <p className="source-note">{t("The AI drafted these, but the verifier blocked them because they could not be traced to what was said.")}</p>
      <ul className="rejected-list">{brd.rejected.map((r, i) => <li key={i}><s>{r.text}</s> <span className="reason">{r.reason}</span></li>)}</ul></section>}

    <section className="brd-sec"><h3>{++n}. {t("Evidence register")}</h3>{evidence.length ? evidence.map(e => <div className="evidence-row" key={e.id}>
      <p>{t("Recording {n}", { n: e.id })}{e.speaker ? " · " + t(e.speaker) : ""} · {t("Captured {time}", { time: e.captured_at })}</p><p>SHA-256: <code>{e.sha256}</code></p>
    </div>) : <p>{t("Text-only input. No original voice recording is attached.")}</p>}
      <p className="source-note">{t("Hashes show the recording was not altered. They do not prove speaker identity or replace signatures.")}</p></section>
    <section className="brd-sec"><h3>{++n}. {t("Sign-off")}</h3><p>{brd.authorization}</p></section>
  </article>;
}

// One screen the IT vendor actually receives: every requirement with its acceptance criteria, who said it,
// whether it was verified, plus the open questions. Prints cleanly and matches the JSON and YAML exports.
const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
function HearClip({ evidence, start, end }) {
  const [open, setOpen] = useState(false);
  return <span className="hear-clip"><button className="play" onClick={() => setOpen(o => !o)}>🔊 {fmt(start)}–{fmt(end)}</button>
    {open && <SourceAudio evidence={evidence} start={start} end={end} caption=" " />}</span>;
}

export function VendorPack({ brd, translations, evidence = [] }) {
  const t = useT();
  const rules = brd.business_rules || [];
  const verified = rules.filter(r => r.verification?.status === "verified").length;
  const confirm = rules.filter(r => ["needs_confirmation", "unsupported_number"].includes(r.verification?.status)).length;
  const criteria = rules.reduce((n, r) => n + (r.acceptance?.length || 0), 0);
  return <section className="vendor-pack" aria-label={t("Vendor hand-off")}>
    <div className="vendor-head"><div><div className="eyebrow">{t("Vendor hand-off")}</div><h2>{t("What the IT vendor builds")}</h2></div>
      <dl className="vendor-stats">
        <div><dt>{t("Requirements")}</dt><dd>{rules.length}</dd></div>
        <div><dt>{t("Verified against speech")}</dt><dd>{verified}</dd></div>
        <div><dt>{t("Numbers to confirm")}</dt><dd>{confirm}</dd></div>
        <div><dt>{t("Acceptance criteria")}</dt><dd>{criteria}</dd></div>
        <div><dt>{t("Open questions")}</dt><dd>{brd.open_questions?.length || 0}</dd></div>
      </dl></div>
    <div className="tbl"><table className="vendor-table">
      <thead><tr><th>ID</th><th>{t("Requirement")}</th><th>{t("Said by")}</th><th>{t("Acceptance")}</th><th>{t("Status")}</th><th>{t("Evidence")}</th></tr></thead>
      <tbody>{rules.map(r => <tr key={r.id}>
        <td className="n"><span className="fr-id">{r.req_id}</span></td>
        <td><b>{r.title}</b><div className="logic">{r.rule}</div>{translations?.[r.rule] && <span className="tr">{translations[r.rule]}</span>}</td>
        <td>{r.speaker ? <span className="speaker-chip">{t(r.speaker)}</span> : <span className="source-note">—</span>}</td>
        <td>{r.acceptance?.length ? <ol className="vendor-ac">{r.acceptance.map((a, i) => <li key={i}>{a}</li>)}</ol> : <span className="source-note">{t("To be written")}</span>}</td>
        <td><span className={"vp-status vp-" + (r.verification?.status || "none")}>{t({ verified: "Verified", needs_confirmation: "Confirm number", unsupported_number: "Unspoken number", rejected: "Quote mismatch" }[r.verification?.status] || "—")}</span></td>
        <td className="n">{r.start != null && evidence.find(e => e.id === r.evidence_id) ? <HearClip evidence={evidence.find(e => e.id === r.evidence_id)} start={r.start} end={r.end} /> : <span className="source-note">{r.source_quote ? t("quote only") : "—"}</span>}</td>
      </tr>)}</tbody></table></div>
    {!!brd.open_questions?.length && <div className="vendor-open"><b>{t("Open questions for the client")}</b><ol>{brd.open_questions.map((q, i) => <li key={i}>{q}</li>)}</ol></div>}
  </section>;
}

function summaryText(brd) {
  const items = key => (brd.sections?.[key] || []).map(i => i.text);
  return [brd.project_name + ".", ...items("executive_summary"), ...items("objectives"),
    `This document has ${brd.business_rules.length} requirements.`, ...brd.business_rules.map(r => `${r.title}: ${r.rule.replace(/^IF /, "If ").replace(" THEN ", ", then ").replace(" UNLESS ", ", unless ")}.`),
    brd.open_questions?.length ? `${brd.open_questions.length} questions are still open.` : ""].filter(Boolean).join(" ");
}

export default function BrdView({ brd, appHtml, appLabel, appNote, evidence, langs, lang, reset, widgets, onWidgets, metadata, share, shareUrl, targetDevice,
  ai, onRedraft, onRegenerateApp, serverBody, sarvamVoice, onSarvamUsed, completeness, a11y, docLang, translations, onLanguage, langBusy }) {
  const t = useT();
  const [listenLang, setListenLang] = useState(lang);
  const [status, setStatus] = useState(""), [busy, setBusy] = useState("");
  const stop = useRef(null);
  const listenLabel = langs.find(([c]) => c === listenLang)?.[1];

  const listen = async () => {
    stop.current?.(); setBusy("listen"); setStatus("");
    try {
      const result = await api.tts({ text: summaryText(brd), lang: listenLang, translate: listenLang !== "english" });
      onSarvamUsed({ tts: true, translate: result.translated });
      setStatus(t("Playing in {language}", { language: listenLabel }) + ` (Sarvam Bulbul${result.translated ? " + Sarvam Translate" : ""}).`);
      stop.current = playClips(result.audios, error => { setBusy(""); if (error) setStatus(error.message); });
    } catch (e) { setBusy(""); setStatus(e.message); }
  };
  const docLabel = langs.find(([c]) => c === docLang)?.[1] || "English";
  // One switch for both: the BRD gets Sarvam translations under each English line, and the app switches language.
  // Translations and apps are cached per language, and the session language is prepared in the background.
  const switchLanguage = async () => {
    setStatus("");
    try {
      const lines = await onLanguage(listenLang);
      setStatus(listenLang === "english" ? t("BRD and app switched back to English.") : t("BRD shown in {language} ({n} lines, Sarvam Translate; English stays the reference).", { language: listenLabel, n: lines }));
    } catch (e) { setStatus(e.message); }
  };
  const word = async () => {
    setBusy("docx"); setStatus("");
    try { download(fileName(brd) + ".docx", await api.docx(serverBody)); } catch (e) { setStatus(e.message); } finally { setBusy(""); }
  };

  return <div className="brd-final">
    <header className="brd-header"><div><div className="eyebrow">{t("Business Requirements Document + generated web app")}</div><h1>{brd.project_name}</h1>
      <p>{t("{n} approved requirements", { n: brd.business_rules.length })} · {t("BRD completeness {pct}%", { pct: completeness ?? "n/a" })}{brd.ai_brain ? " · " + t("drafted by {brain}", { brain: brd.ai_brain }) : ""}</p></div>
      <button className="btn btn-ghost" onClick={reset}>{t("Start over")}</button></header>

    <VendorPack brd={brd} translations={translations} evidence={evidence} />

    <section className="download-bar card" aria-label="Download BRD" title={t("Download BRD")}>
      <div><h2>⬇ {t("Download BRD")}</h2><p className="source-note">{docLang === "english" ? t("English.") : t("English with the {language} translation under each line.", { language: docLabel })} {t("PDF and Word are for reading and signing; JSON and YAML are for software teams and tools.")}</p></div>
      <div className="brd-actions">
        <button className="btn btn-pdf" onClick={() => window.print()}>PDF</button>
        <button className="btn btn-primary" disabled={busy === "docx"} onClick={word}>{busy === "docx" ? t("Preparing…") : "Word (.docx)"}</button>
        <button className="btn btn-ghost" onClick={() => download(fileName(brd) + (docLang === "english" ? "" : "-" + docLang) + ".json", toJson(brd, translations, docLang), "application/json;charset=utf-8")}>JSON (.json)</button>
        <button className="btn btn-ghost" onClick={() => download(fileName(brd) + (docLang === "english" ? "" : "-" + docLang) + ".yaml", toYaml(brd, translations, docLang), "application/yaml;charset=utf-8")}>YAML (.yaml)</button>
      </div>
    </section>

    <div className={"ai-bar" + (ai.error ? " ai-error" : "")} role="status">
      {ai.busy === "draft" && <span>🧠 {t("The agent is drafting the remaining BRD sections. The verifier will check every line…")}</span>}
      {ai.busy === "app" && <span>🛠️ {t("Generating the web app from the approved BRD…")}</span>}
      {!ai.busy && ai.stats && <span>🧠 {t("AI drafted {n} items", { n: ai.stats.kept })} · 🚫 {t("{n} blocked by the verifier", { n: ai.stats.rejected })} · {t("{n} acceptance criteria", { n: ai.stats.acceptance })}</span>}
      {!ai.busy && ai.error && <span>{ai.error}</span>}
      {!ai.busy && <button className="btn-link" onClick={onRedraft}>{ai.stats ? t("Redraft") : t("Draft sections with AI")}</button>}
    </div>

    <div className="listen-bar card">
      <label>{t("Language")}<select value={listenLang} onChange={e => setListenLang(e.target.value)}>{langs.map(([c, label]) => <option key={c} value={c}>{label}</option>)}</select></label>
      <button className="btn btn-primary" disabled={(!sarvamVoice && listenLang !== "english") || listenLang === docLang || langBusy} onClick={switchLanguage}>
        🌐 {langBusy ? t("Translating…") : listenLang === docLang ? t("BRD + app in {language}", { language: docLabel }) : t("Switch BRD + app to {language}", { language: listenLabel })}</button>
      {a11y !== "deaf" && <button className="btn btn-ghost" disabled={!sarvamVoice || busy === "listen"} onClick={listen}>🔊 {busy === "listen" ? t("Playing…") : t("Listen to BRD summary")}</button>}
      {busy === "listen" && <button className="btn btn-ghost" onClick={() => { stop.current?.(); setBusy(""); }}>{t("Stop")}</button>}
      {!sarvamVoice && <span className="source-note">{t("Sarvam is not configured, so voice and translation are unavailable.")}</span>}
      {status && <span className="source-note">{status}</span>}
    </div>

    <div className="brd-dual">
      <div className="brd-doc-column"><Document brd={brd} evidence={evidence} translations={translations} /></div>
      <aside className="brd-app-col">
        <div className="brd-app-header-row"><h2>💻 {t("Web app generated from this BRD")}</h2>
          <button className="btn-app-tab" onClick={() => openSandboxed(appHtml)}>{t("Open full page")} ↗</button></div>
        {appNote && <p className="notice">{appNote}</p>}
        <button className="btn-link" disabled={!!ai.busy} onClick={onRegenerateApp}>↻ {t("Regenerate app")}</button>
        <PhoneFrame screens={[]} appHtml={appHtml} appLabel={appLabel} evidence={evidence} widgets={widgets} onWidgets={onWidgets} metadata={{ ...metadata, mode: brd.mode }} shareUrl={shareUrl} previewOnly={true} targetDevice={targetDevice} />
        {share && cloneElement(share, { title: brd.project_name })}
      </aside>
    </div>
  </div>;
}
