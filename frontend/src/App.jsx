import { useEffect, useRef, useState } from "react";
import { api } from "./api/client.js";
import { audioStore } from "./api/storage.js";
import { LANGS, INTENT_MODES, MODE_DOMAIN } from "./data/mock.js";
import { MEETING, clipFor, speakerLine, speakerOf } from "./data/brd.js";
import { compileDocument, compileScreens } from "./data/compiler.js";
import { verifyRule } from "./data/verify.js";
import { requirementsApp } from "./data/requirementsApp.js";
import Wave from "./components/Wave.jsx";
import RuleCard from "./components/RuleCard.jsx";
import RuleEditor from "./components/RuleEditor.jsx";
import MetadataForm from "./components/MetadataForm.jsx";
import BrdView from "./components/BrdView.jsx";
import SourceAudio from "./components/SourceAudio.jsx";
import SharePanel from "./components/SharePanel.jsx";
import Portal from "./components/Portal.jsx";
import Interview from "./components/Interview.jsx";
import { ConflictCard, VerifierSummary, VerifyBadge } from "./components/Verifier.jsx";
import useRecorder from "./components/useRecorder.js";
import HelpBot from "./components/HelpBot.jsx";
import { LangContext, translate, plainRule } from "./data/ui.jsx";

const PHASES = ["landing", "record", "interview", "extract", "signoff", "brd"];
const PHASE_LABEL = { landing: "Start", record: "Speak", interview: "Questions", extract: "Check", signoff: "Approve", brd: "Document and app" };
const LANG_TAG = { english: "en", hindi: "hi", marathi: "mr", tamil: "ta", telugu: "te", bengali: "bn", kannada: "kn" };
const STORAGE_KEY = "vaani_session";
// The landing page shows only the BRD flow. The three older document types stay reachable with ?modes=all.
const SHOW_ALL_MODES = typeof location !== "undefined" && new URLSearchParams(location.search).get("modes") === "all";
const YES_WORDS = ["हाँ", "हां", "हा ", "ठीक", "सही", "मंज़ूर", "मंजूर", "ಹೌದು", "ಸರಿ", "ಒಪ್ಪಿಗೆ", "ஆம்", "சரி", "అవును", "సరే", "হ্যাঁ", "ঠিক", "होय", "haan", "han ", "yes", "okay", "ok", "approve", "theek", "sahi", "howdu", "sari"];
const NO_WORDS = ["नहीं", "नही", "ना ", "गलत", "ಇಲ್ಲ", "ಬೇಡ", "இல்லை", "కాదు", "না", "নয়", "नाही", "नको", "nahi", "nahin", "illa", "no ", "no.", "skip", "reject", "wrong", "galat"];
const spokenDecision = text => {
  const t = " " + (text || "").toLowerCase().replace(/[।.,!?]/g, " ") + " ";
  const no = NO_WORDS.some(w => t.includes(w.toLowerCase())), yes = YES_WORDS.some(w => t.includes(w.toLowerCase()));
  return no ? "no" : yes ? "yes" : null;
};
const DEMO_OWNER = { kannada: "Spice wholesaler, K.R. Market, Bengaluru", hindi: "Spice wholesaler, Indore" };
// Order-independent fingerprint of an exact rule set: drafts and apps are reused only for the input they were made for.
const ruleKey = rules => rules.map(r => [r.id, r.title, r.condition, r.action, r.exception || ""].join("|")).sort().join("~");
const textKey = text => { let h = 5381; for (let i = 0; i < (text || "").length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0; return h.toString(36) + ":" + (text || "").length; };
// Show an answer as done immediately; the AI re-check runs in the background.
const applyAnswered = (gaps, keys) => {
  if (!gaps) return gaps;
  const answered = new Set(keys);
  const items = gaps.items.map(i => answered.has(i.key) && i.status === "missing" ? { ...i, status: "answered" } : i);
  const done = items.filter(i => i.status !== "missing").length;
  return { ...gaps, items, questions: gaps.questions.filter(q => !answered.has(q.key)), completeness: Math.round(100 * done / items.length) };
};
// When the transcript changes, keep only what is still grounded in it. In the failed test of 17 Oct, interview
// answers and the demo's title/owner/domain survived a new transcript and leaked into the next BRD and app.
const isDemoValue = v => typeof v === "string" && (
  v.startsWith("Demo · ") || v === "Demo reviewer" || Object.values(DEMO_OWNER).includes(v) ||
  v === MEETING.title || v === MEETING.domain || v.toLowerCase().includes("spice wholesale")
);
const groundedTo = (p, tx) => ({
  answers: p.answers.filter(a => (a.answer || "").trim() && tx.includes(a.answer.trim())),
  evidence: p.evidence.filter(e => !e.transcript || tx.includes(e.transcript.trim())),
  skipped: [], gaps: null, conflicts: [], rejected: [], draftAnswer: "",
  metadata: Object.fromEntries(Object.entries(p.metadata || {}).filter(([, v]) => !isDemoValue(v))),
  domain: isDemoValue(p.domain) || p.demo ? MODE_DOMAIN[p.mode] : (p.domain || MODE_DOMAIN[p.mode]),
});
const lineParts = line => { const m = line.match(/^\[([^\]]{1,60})\]\s*([\s\S]*)$/); return m ? { speaker: m[1], text: m[2] } : { speaker: null, text: line }; };
// Saaras v4 keyterms: names, products and units already known in this session bias speech recognition.
function keytermsFor(s) {
  const out = new Set();
  const add = v => { const t = String(v || "").trim(); if (t.length >= 2 && t.length <= 64) out.add(t); };
  ["title", "owner", "site"].forEach(k => { add(s.metadata[k]); String(s.metadata[k] || "").split(/[\s,/]+/).forEach(w => w.length >= 4 && add(w)); });
  // Only a domain the user actually gave: the generic default ("Business operations") made Saaras write those words
  // in place of real speech ("dental clinic", "WhatsApp") in the live test of 17 Oct.
  if (s.domain && s.domain !== MODE_DOMAIN[s.mode]) { add(s.domain); String(s.domain).split(/[\s,/]+/).forEach(w => w.length >= 4 && add(w)); }
  s.speakers.filter(n => n !== "Owner").forEach(add);  // the default label is not a spoken word; Saaras inserted it into speech
  return [...out].slice(0, 50);
}
const fresh = (mode = "business", lang = "english", a11y = "standard", targetDevice = typeof window !== "undefined" && window.innerWidth <= 768 ? "mobile" : "desktop") => ({
  version: 3, phase: "landing", mode, lang, a11y, targetDevice, tx: "", rules: [], approved: [], soIdx: 0,
  evidence: [], metadata: {}, widgets: {}, demo: false, reviewNotes: [], published: null, domain: MODE_DOMAIN[mode],
  speakers: ["Owner"], speaker: "Owner", answers: [], skipped: [], gaps: null, draftAnswer: "", conflicts: [], rejected: [],
  extractBrain: null, ai: null, aiError: "", aiErrorKey: null, app: null, sarvamUsed: {}, docLang: "english", translations: null, voiceHeard: null,
  queue: [], appCache: {}, trCache: {},
});
function restore() {
  try {
    const value = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
    if (value?.version !== 3 || !PHASES.includes(value.phase) || !MODE_DOMAIN[value.mode] || !LANGS.some(([c]) => c === value.lang)) return fresh();
    if (!Array.isArray(value.rules) || !Array.isArray(value.approved) || !Array.isArray(value.evidence) || typeof value.tx !== "string") return fresh();
    if (value.rules.some(r => !r || typeof r.id !== "string" || typeof r.action !== "string")) return fresh();
    const state = { ...fresh(), ...value };
    state.soIdx = Math.min(Math.max(0, state.soIdx || 0), Math.max(0, state.rules.length - 1));
    if (state.phase === "signoff" && !state.rules.length) state.phase = "extract";
    return state;
  } catch { return fresh(); }
}
export default function App() {
  const id = new URLSearchParams(location.search).get("portal");
  if (id) return <Portal id={id} accessKey={new URLSearchParams(location.hash.slice(1)).get("key") || ""} />;
  return <Workspace />;
}

function SarvamStrip({ health, used, t }) {
  const on = !!health?.live_stt;
  const sv = health?.sarvam || {};
  const ver = id => (id || "").replace(/^[a-z-]+:/, "");
  const chip = (key, label) => <span className={"sv-chip" + (used[key] ? " sv-used" : "")} title={used[key] ? t("Used in this session") : on ? t("Available") : t("Not configured")}>{used[key] ? "●" : "○"} {label}</span>;
  // One quiet line for users; the model details stay one tap away for judges and developers.
  return <details className="sarvam-strip" aria-label="Sarvam APIs">
    <summary><span className="sv-brand">Powered by Sarvam AI</span>{health && !on && <span className="sv-off"> · {t("voice service not set up")}</span>}</summary>
    <div className="sv-chips">
      {chip("stt", "Saaras " + (on ? ver(sv.stt) + (sv.stt_mode ? " · " + sv.stt_mode : "") : "speech-to-text"))}
      {chip("translate", "Sarvam Translate")}
      {chip("tts", "Bulbul " + (on ? ver(sv.tts) : "voice"))}
      {on && sv.diarization && chip("diarization", "Speaker diarization (batch)")}
      {on && sv.doc_ai && chip("doc_ai", "Doc AI notes")}
      {on && sv.agent_llm && <span className="sv-chip sv-used">● Interview agent: {sv.agent_llm}</span>}
      {health?.live_llm && <span className="sv-brain">Drafting: {health.llm_model}</span>}
    </div>
  </details>;
}

function Workspace() {
  const [s, set] = useState(restore), [error, setError] = useState(""), [busy, setBusy] = useState(false), [storageError, setStorageError] = useState("");
  const [health, setHealth] = useState(null), [uploading, setUploading] = useState("");
  const [pending, setPending] = useState([]), [rechecking, setRechecking] = useState(false), [langBusy, setLangBusy] = useState(false);
  // The transcript box stays open while there is nothing to show and in Deaf/HoH mode; otherwise the feed is the view.
  const [txOpen, setTxOpen] = useState(() => !s.tx.trim() || s.a11y === "deaf");
  useEffect(() => { setTxOpen(!s.tx.trim() || s.a11y === "deaf"); }, [s.tx.trim() === "", s.a11y, s.phase]);
  // Review view and per-card editing live in the session so a reload keeps them.
  const reviewView = s.reviewView || "owner", editing = s.editing || [];
  const setReviewView = v => patch({ reviewView: v });
  const setEditing = fn => patch({ editing: typeof fn === "function" ? fn(editing) : fn });
  const heading = useRef(null), requestVersion = useRef(0), gapVersion = useRef(0), active = useRef(true), pendingRef = useRef(new Set());
  const patch = value => set(p => ({ ...p, ...value }));
  const invalidate = value => set(p => ({ ...p, ...value, approved: [], soIdx: 0, published: null, widgets: {}, ai: null, aiError: "", aiErrorKey: null, app: null,
    docLang: "english", translations: null, queue: [], appCache: {}, trCache: {} }));
  // A new or edited transcript: also drop answers, recordings and demo identity that are no longer in it.
  const replaceTranscript = (tx, extra = {}) => set(p => ({ ...p, ...groundedTo(p, tx), tx, rules: [], demo: false, approved: [], soIdx: 0, published: null, widgets: {},
    ai: null, aiError: "", aiErrorKey: null, app: null, docLang: "english", translations: null, queue: [], appCache: {}, trCache: {}, ...extra }));
  const markUsed = flags => set(p => ({ ...p, sarvamUsed: { ...p.sarvamUsed, ...Object.fromEntries(Object.entries(flags).filter(([, v]) => v)) } }));
  const recorder = useRecorder({
    lang: s.lang, mode: s.mode, keyterms: keytermsFor(s),
    onEvidence: (item, oldId) => set(p => p.phase === "signoff" ? p : ({ ...p, demo: p.phase === "interview" ? p.demo : false, approved: [], published: null,
      evidence: oldId ? p.evidence.map(e => e.id === oldId ? { ...item, speaker: e.speaker } : e) : [...p.evidence, { ...item, speaker: p.speaker }] })),
    onTranscript: (text, item, timestamps, heard) => set(p => p.phase === "signoff" ? { ...p, voiceHeard: { text, evidenceId: item.id, at: Date.now() }, sarvamUsed: { ...p.sarvamUsed, stt: true } } : ({
      ...p, heardLang: heard || p.heardLang, tx: [p.tx, speakerLine(p.speaker, text)].filter(Boolean).join("\n"), demo: p.phase === "interview" ? p.demo : false,
      draftAnswer: p.phase === "interview" ? [p.draftAnswer, text].filter(Boolean).join(" ") : p.draftAnswer,
      evidence: p.evidence.map(e => e.id === item.id ? { ...e, transcript: text, timestamps } : e), sarvamUsed: { ...p.sarvamUsed, stt: true } })),
    onError: setError,
  });
  const locked = busy || recorder.requesting || recorder.recording || recorder.processing > 0;
  useEffect(() => { active.current = true; api.health().then(h => active.current && setHealth(h)).catch(() => setHealth(null)); return () => { active.current = false; requestVersion.current++; }; }, []);
  useEffect(() => {
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(s)); setStorageError(""); }
    catch { setStorageError(t("Session storage is unavailable or full. Keep this page open to preserve your progress.")); }
  }, [s]);
  useEffect(() => {
    document.body.classList.remove("a11y-standard", "a11y-lowVision", "a11y-deaf");
    document.body.classList.add("a11y-" + s.a11y);
  }, [s.a11y]);
  useEffect(() => { heading.current?.focus(); }, [s.phase]);
  useEffect(() => {
    if (!locked) return;
    const handler = event => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [locked]);

  const langLabel = LANGS.find(([c]) => c === s.lang)?.[1];
  const t = (en, vars) => translate(s.lang, en, vars);
  const heardLabel = LANGS.find(([c]) => c === s.heardLang)?.[1];
  useEffect(() => { document.documentElement.lang = LANG_TAG[s.lang] || "en"; }, [s.lang]);
  const index = PHASES.indexOf(s.phase);
  const approved = s.approved;
  const sarvamVoice = !!health?.live_stt;
  const currentRules = s.phase === "brd" ? approved : s.rules;
  // Everything the BRD depends on. A draft or app is shown only if it was made for exactly this input.
  const draftKey = rules => ruleKey(rules) + "#" + textKey(s.tx) + "#" + textKey(JSON.stringify(s.answers.map(a => [a.key, a.answer])));
  const approvedKey = draftKey(approved);
  const aiCurrent = s.ai?.key === approvedKey ? s.ai : null;
  const currentApp = s.appCache[approvedKey + "|" + s.docLang] || null;
  const docInput = { rules: currentRules, mode: s.mode, metadata: { ...s.metadata, language: langLabel }, domain: s.domain, demo: s.demo,
    transcript: s.tx, answers: s.answers, ai: s.phase === "brd" ? aiCurrent : null, coverage: s.gaps?.items || [], conflicts: s.conflicts };
  const brd = compileDocument(docInput);
  // Without the AI app: BRDs get the rule-driven requirement simulator, other modes their templates.
  const templateApp = s.mode === "business"
    ? requirementsApp(brd.project_name, brd.business_rules.map((r, i) => ({ ...currentRules[i], ...r })), brd.open_questions)
    : compileScreens(docInput).appHtml;
  const bodyFor = (rules, extra = {}) => ({ rules, mode: s.mode, metadata: docInput.metadata, domain: s.domain, demo: s.demo, transcript: s.tx, answers: s.answers,
    sections: null, acceptance: [], coverage: s.gaps?.items || [], conflicts: s.conflicts, app_language: "english", translations: {}, ...extra });
  const serverBody = bodyFor(approved, { sections: aiCurrent?.sections || null, acceptance: aiCurrent?.acceptance || [], app_language: s.docLang, translations: s.translations || {} });
  const checks = s.rules.map(r => ({ ...verifyRule(r, s.tx), quote_note: r.quote_note || null }));
  const metadata = { ...s.metadata, mode: s.mode, ticketSummary: currentRules.map(r => r.action).join("\n") };

  // ── Agent: what does the BRD still need? ──
  const runGaps = async (tx, answered, background = false) => {
    if (background) setRechecking(true); else setBusy(true);
    setError("");
    const version = ++gapVersion.current;
    try {
      const gaps = await api.gaps({ transcript: tx, mode: s.mode, lang: s.lang, answered, demo: s.demo });
      if (active.current && version === gapVersion.current)
        set(p => p.tx !== tx ? p : ({ ...p, gaps: applyAnswered(gaps, p.answers.map(a => a.key)), sarvamUsed: { ...p.sarvamUsed, ...(gaps.translated_with_sarvam ? { translate: true } : {}) } }));
    } catch (e) { if (active.current && version === gapVersion.current && !background) setError(e.message); }
    finally { if (active.current && version === gapVersion.current) { setBusy(false); setRechecking(false); } }
  };
  const startInterview = () => { setError(""); patch({ phase: "interview" }); runGaps(s.tx, s.answers.map(a => a.key)); };
  const saveAnswer = (question, text) => {
    const tx = s.tx.includes(text) ? s.tx : [s.tx, speakerLine(s.speaker, text)].filter(Boolean).join("\n");
    const answers = [...s.answers.filter(a => a.key !== question.key), { key: question.key, question: question.question, answer: text, speaker: s.speaker }];
    const keys = answers.map(a => a.key);
    // The next question appears at once; the agent re-checks coverage in the background (the answer may cover more).
    set(p => ({ ...p, tx, answers, draftAnswer: "", skipped: p.skipped.filter(k => k !== question.key), gaps: applyAnswered(p.gaps, keys), ai: null, app: null, appCache: {}, trCache: {}, published: null }));
    runGaps(tx, keys, true);
  };

  // ── Recorded meeting (Sarvam batch diarization) and notes photo (Sarvam Doc AI) as input ──
  const importMeeting = async file => {
    if (!file) return;
    setError(""); setUploading(t("Sarvam is transcribing the recording and separating speakers (about 10 seconds per minute of audio)…"));
    try {
      const out = await api.meeting(file, s.lang, 2, keytermsFor(s));
      // First voice heard is the Owner, second the Manager; rename below if that is wrong.
      const names = out.speakers.map((n, i) => i === 0 ? "Owner" : i === 1 ? "Manager" : n);
      let tx = out.transcript;
      out.speakers.forEach((n, i) => { tx = tx.split("[" + n + "] ").join("[" + names[i] + "] "); });
      const evidence = { ...out.evidence, local: false, duration: out.lines.reduce((m, l) => Math.max(m, l.end || 0), 0) || undefined, speaker: null, uploaded: true };
      replaceTranscript(tx, { answers: [], evidence: [evidence], speakers: names, speaker: names[0], sarvamUsed: { ...s.sarvamUsed, stt: true, diarization: true } });
    } catch (e) { setError(e.message); }
    finally { setUploading(""); }
  };
  const importNotes = async file => {
    if (!file) return;
    setError(""); setUploading(t("Sarvam Doc AI is reading the notes…"));
    try {
      const out = await api.notes(file, s.lang);
      const speakers = s.speakers.includes("Notes") ? s.speakers : [...s.speakers, "Notes"];
      invalidate({ tx: [s.tx, out.transcript].filter(Boolean).join("\n"), demo: false, rules: [], gaps: null, speakers, sarvamUsed: { ...s.sarvamUsed, doc_ai: true } });
    } catch (e) { setError(e.message); }
    finally { setUploading(""); }
  };
  // Roman-script Hindi/Kannada ("delivery 2 ghante me") typed or pasted -> native script via Sarvam.
  const romanLines = s.lang !== "english" && /[A-Za-z]{3,}/.test(s.tx) && !/[\u0900-\u0DFF]/.test(s.tx.replace(/^\[[^\]]*\]/gm, ""));
  const toNativeScript = async () => {
    setError(""); setUploading(t("Converting Roman script to {language} script…", { language: langLabel }));
    try { const out = await api.transliterate({ text: s.tx, target: s.lang }); if (out.changed) invalidate({ tx: out.text, rules: [], gaps: null }); else setError(t("Nothing to convert.")); }
    catch (e) { setError(e.message); } finally { setUploading(""); }
  };
  const renameSpeaker = (from, to) => {
    const name = to.trim().slice(0, 40);
    if (!name || name === from || s.speakers.includes(name)) return;
    const prefix = new RegExp("^\\[" + from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\] ", "gm");
    invalidate({ tx: s.tx.replace(prefix, "[" + name + "] "), speakers: s.speakers.map(x => x === from ? name : x), speaker: s.speaker === from ? name : s.speaker,
      evidence: s.evidence.map(e => e.speaker === from ? { ...e, speaker: name } : e), rules: [], gaps: null });
  };

  // ── Background extraction while the interview is still going: the server caches by transcript, so the
  //    "Extract requirements" click is instant when the transcript has not changed since the last answer. ──
  const extractPrefetched = useRef("");
  useEffect(() => {
    if (s.phase !== "interview" || !health?.live_llm || !s.tx.trim() || busy) return;
    const key = s.tx + "|" + s.domain + "|" + s.mode;
    if (extractPrefetched.current === key) return;
    extractPrefetched.current = key;
    (async () => {
      try {
        const result = await api.extract(s.tx, s.domain, s.mode, s.demo);
        const rules = result.rules.map(r => ({ ...r, speaker: r.speaker || speakerOf(r.source_quote, s.tx) || null }));
        if (new Set(rules.map(r => r.speaker).filter(Boolean)).size >= 2) await api.conflicts({ rules, transcript: s.tx, demo: result.demo });
      } catch { /* best effort */ }
    })();
  }, [s.phase, s.tx, health?.live_llm, busy]);

  // ── Extraction, verification, conflicts ──
  const extract = async () => {
    setError(""); setBusy(true); invalidate({ phase: "extract", rules: [], reviewNotes: [], rejected: [], conflicts: [] });
    const version = ++requestVersion.current;
    try {
      const txAtStart = s.tx;
      const result = await api.extract(txAtStart, s.domain, s.mode, s.demo);
      if (!active.current || version !== requestVersion.current) return;
      const rules = result.rules.map(r => {
        const e = r.source_quote ? s.evidence.find(e => e.transcript?.includes(r.source_quote)) : null;
        return { ...r, quote_note: r.verification?.quote_note || null, speaker: r.speaker || speakerOf(r.source_quote, s.tx) || (e?.speaker ?? null), evidence_id: e?.id || null, ...clipFor(r.source_quote, e) };
      });
      set(p => p.tx !== txAtStart ? p : ({ ...p, rules, reviewNotes: result.review_notes || [], rejected: result.rejected || [], demo: result.demo, extractBrain: result.brain,
        ...(Array.isArray(result.conflicts) ? { conflicts: result.conflicts } : {}) }));
      if (!Array.isArray(result.conflicts) && new Set(rules.map(r => r.speaker).filter(Boolean)).size >= 2) {
        const found = await api.conflicts({ rules, transcript: s.tx, demo: result.demo }).catch(e => ({ conflicts: [], note: e.message }));
        if (active.current && version === requestVersion.current) patch({ conflicts: found.conflicts || [] });
      }
    } catch (e) { if (active.current && version === requestVersion.current) setError(e.message); }
    finally { if (active.current && version === requestVersion.current) setBusy(false); }
  };
  const updateRules = rules => invalidate({ rules });
  const validateRules = () => {
    const invalid = s.rules.find(r => !r.title.trim() || !r.condition.trim() || !r.action.trim() ||
      (r.source_quote && !s.tx.includes(r.source_quote)) ||
      ((r.start == null) !== (r.end == null)) || (r.start != null && (r.end <= r.start || r.start < 0)) ||
      (r.start != null && (!r.evidence_id || r.end > (s.evidence.find(e => e.id === r.evidence_id)?.duration || Infinity))));
    if (invalid) { setError(t("Fix “{title}”: complete each field, copy the source text exactly, and use a valid clip range.", { title: invalid.title || t("untitled") })); return false; }
    return s.rules.length > 0;
  };
  const queueIds = s.queue.length ? s.queue : s.rules.map(r => r.id);
  const reviewRule = s.rules.find(r => r.id === queueIds[s.soIdx]) || null;
  const reviewCheck = reviewRule ? checks[s.rules.indexOf(reviewRule)] : null;
  const decide = (approve, spoken = null) => {
    if (!s.metadata.reviewer?.trim()) { setError(t("Enter the reviewer's name before recording a decision.")); return; }
    setError("");
    const r = reviewRule;
    if (!r) return;
    const next = approved.filter(a => a.id !== r.id);
    if (approve) next.push({ ...r, approved_at: new Date().toISOString(), approved_by: spoken ? `${s.metadata.reviewer} · by voice ("${spoken}")` : s.metadata.reviewer });
    next.sort((a, b) => s.rules.findIndex(x => x.id === a.id) - s.rules.findIndex(x => x.id === b.id));  // FR-01… stay in spoken order
    patch({ approved: next, published: null, docLang: "english", translations: null, voiceHeard: null, voiceNote: spoken ? t(approve ? "Heard “{words}” → approved" : "Heard “{words}” → skipped", { words: spoken }) : "", ...(s.soIdx + 1 >= queueIds.length ? { phase: "brd" } : { soIdx: s.soIdx + 1 }) });
  };
  // Fast approval: every requirement the verifier fully checked, in one step. Flagged ones and rules in an unresolved
  // stakeholder conflict still get individual human review.
  const conflicted = new Set(s.conflicts.filter(c => c.rule_ids.every(id => s.rules.some(r => r.id === id))).flatMap(c => c.rule_ids));
  const autoOk = s.rules.filter((r, i) => checks[i]?.status === "verified" && !conflicted.has(r.id));
  const startReview = bulk => {
    if (!validateRules()) return;
    const reviewer = (s.metadata.reviewer || s.metadata.owner || s.speakers[0] || "").trim();
    if (bulk && !reviewer) { setError(t("Enter the reviewer's name to approve the verified requirements.")); return; }
    setError("");
    const now = new Date().toISOString();
    const okIds = new Set(bulk ? autoOk.map(r => r.id) : []);
    const queue = s.rules.filter(r => !okIds.has(r.id)).map(r => r.id);
    patch({ approved: bulk ? autoOk.map(r => ({ ...r, approved_at: now, approved_by: reviewer })) : [], queue, soIdx: 0, published: null, metadata: { ...s.metadata, reviewer },
      phase: queue.length ? "signoff" : "brd" });
    prefetch(s.rules);  // start drafting the BRD and building the app while the human reviews
  };
  // Spoken sign-off: "haan / ಹೌದು / yes" approves, "nahi / ಇಲ್ಲ / no" skips. Anything else asks again. Buttons always remain.
  const voiceTimer = useRef(null);
  const listenForDecision = () => {
    setError(""); patch({ voiceHeard: null, voiceNote: "" });
    recorder.start();
    clearTimeout(voiceTimer.current);
    voiceTimer.current = setTimeout(() => recorder.stop(), 4000);
  };
  useEffect(() => {
    if (s.phase !== "signoff" || !s.voiceHeard) return;
    const heard = s.voiceHeard.text.trim();
    const verdict = spokenDecision(heard);
    if (verdict === "yes") decide(true, heard);
    else if (verdict === "no") decide(false, heard);
    else patch({ voiceHeard: null, voiceNote: t("Heard “{words}”. Say haan or nahi, or use the buttons.", { words: heard }) });
  }, [s.voiceHeard]);

  // ── Final BRD: the AI drafts the sections (verified) and builds the app in parallel, starting during sign-off.
  // Every result is stored under the exact input it was made for, so a late answer can never land in another session.
  const track = async (key, fn) => {
    if (pendingRef.current.has(key)) return;
    pendingRef.current.add(key); setPending([...pendingRef.current]);
    try { await fn(); } finally { pendingRef.current.delete(key); if (active.current) setPending([...pendingRef.current]); }
  };
  const runDraft = rules => {
    const key = draftKey(rules), body = bodyFor(rules);
    return track("draft:" + key, async () => {
      try { const ai = await api.draftBrd(body); if (active.current) patch({ ai: { ...ai, key }, aiError: "", aiErrorKey: null }); }
      catch (e) { if (active.current) patch({ aiError: e.message, aiErrorKey: key }); }
    });
  };
  const runApp = (rules, language = "english", translations = {}) => {
    const key = draftKey(rules) + "|" + language;
    const ai = s.ai?.key === draftKey(rules) ? s.ai : null;
    const body = bodyFor(rules, { sections: ai?.sections || null, acceptance: ai?.acceptance || [], app_language: language, translations });
    return track("app:" + key, async () => {
      let app;
      try { app = await api.generateApp(body); }
      catch (e) { app = { html: null, generator: "template", language: "english", note: e.message }; }
      if (active.current) set(p => ({ ...p, appCache: { ...p.appCache, [key]: app } }));
    });
  };
  const prefetch = rules => { if (rules.length && health?.live_llm) { runDraft(rules); runApp(rules); } };
  useEffect(() => {
    if (s.phase !== "brd" || !approved.length) return;
    if (s.ai?.key !== approvedKey && s.aiErrorKey !== approvedKey) runDraft(approved);
    if (!s.appCache[approvedKey + "|" + s.docLang]) runApp(approved, s.docLang, s.translations || {});
  }, [s.phase, approvedKey, s.ai?.key, s.aiErrorKey, s.docLang, !!currentApp]);

  // Translations are cached per language for this exact BRD; the session language is prepared in the background.
  const brdTexts = () => [...new Set([...Object.values(brd.sections || {}).flat().map(i => i.text), ...brd.business_rules.map(r => r.rule), ...(brd.open_questions || [])])];
  const trKey = approvedKey + "|" + (aiCurrent ? "ai" : "base");
  const translateBrd = async language => {
    const cached = s.trCache[language];
    if (cached?.key === trKey) return cached.map;
    const texts = brdTexts();
    const { translations: out } = await api.translate({ texts, target: language });
    const map = Object.fromEntries(texts.map((t, i) => [t, out[i]]));
    if (active.current) set(p => ({ ...p, trCache: { ...p.trCache, [language]: { key: trKey, map } }, sarvamUsed: { ...p.sarvamUsed, translate: true } }));
    return map;
  };
  useEffect(() => {
    if (s.phase !== "brd" || s.lang === "english" || !sarvamVoice || !aiCurrent || !currentApp || s.trCache[s.lang]?.key === trKey) return;
    track("tr:" + s.lang + trKey, async () => {
      try { const map = await translateBrd(s.lang); if (!s.appCache[approvedKey + "|" + s.lang]) runApp(approved, s.lang, map); } catch { /* the switch button retries visibly */ }
    });
  }, [s.phase, s.lang, sarvamVoice, !!aiCurrent, !!currentApp, trKey]);
  const switchLanguage = async language => {
    if (language === "english") { patch({ docLang: "english", translations: null }); return 0; }
    const cached = s.trCache[language];
    if (cached?.key === trKey) { patch({ docLang: language, translations: cached.map }); return Object.keys(cached.map).length; }
    patch({ docLang: language, translations: null });  // the app build starts now, in parallel with the BRD translation
    setLangBusy(true);
    try {
      const map = await translateBrd(language);
      if (active.current) set(p => p.docLang === language ? { ...p, translations: map } : p);
      return Object.keys(map).length;
    } finally { if (active.current) setLangBusy(false); }
  };

  const publish = async key => {
    setBusy(true); setError("");
    try {
      if (!approved.length) throw new Error(t("Approve at least one requirement before publishing."));
      const mapping = {}, evidence = [];
      for (const e of s.evidence) {
        if (!e.local) { evidence.push(e); continue; }
        const blob = await audioStore("get", e.localId || e.id);
        if (!blob) throw new Error(t("A source recording is missing. Return to review and remove its reference or re-record."));
        const remote = await api.upload(blob, e.captured_at);
        mapping[e.id] = remote.id;
        evidence.push({ ...e, ...remote, local: false });
      }
      const remap = r => ({ ...r, evidence_id: mapping[r.evidence_id] || r.evidence_id || null });
      const rules = approved.map(remap);
      patch({ evidence, rules: s.rules.map(remap), approved: rules });
      const published = await api.publish({ ...serverBody, rules, evidence, language: s.lang, app_html: currentApp?.html || null, app_generator: currentApp?.generator || "template" }, key);
      patch({ published });
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const reset = () => { requestVersion.current++; set(fresh(s.mode, s.lang, s.a11y, s.targetDevice)); setError(""); };
  const useMeetingDemo = () => {
    setError("");
    invalidate({ queue: [],  tx: MEETING.transcript[s.lang], demo: true, rules: [], evidence: [], answers: [], skipped: [], gaps: null, conflicts: [], rejected: [],
      speakers: [...MEETING.speakers], speaker: MEETING.speakers[0], domain: MEETING.domain,
      metadata: { title: "Demo · " + MEETING.title, owner: DEMO_OWNER[s.lang] || "Spice wholesaler, Indore", reviewer: "Demo reviewer" } });
  };
  const addSpeaker = name => { const v = name.trim().slice(0, 40); if (v && !s.speakers.includes(v)) patch({ speakers: [...s.speakers, v], speaker: v }); };
  const appLanguage = LANGS.find(([c]) => c === (currentApp?.language || "english"))?.[1];
  const appLabel = t(currentApp?.generator?.startsWith("ai:") ? "AI-generated from your BRD" : s.mode === "business" ? "Requirement simulator (built from the BRD, no AI)" : "Template filled with your requirements") + " · " + appLanguage;
  const draftPending = pending.includes("draft:" + approvedKey), appPending = pending.includes("app:" + approvedKey + "|" + s.docLang);
  const visibleConflicts = s.conflicts.filter(c => !c.deferred && c.rule_ids.every(id => s.rules.some(r => r.id === id)));
  const transcriptLines = s.tx.split("\n").filter(l => l.trim()).map(lineParts);

  return <LangContext.Provider value={s.lang}><main className="wrap">
    <header className="topbar">
      <div className="brand"><span className="logo">Vaani</span><span className="dev" lang="hi">वाणी</span><span className="tagline">{t("Voice-first BRD agent")}</span></div>
      <nav aria-label={t("Workflow")}><ol className="phase-list">{PHASES.map((p, i) => <li key={p} aria-current={s.phase === p ? "step" : undefined} className={i < index ? "done" : ""}><span className="step-n">{i + 1}</span><span className="step-l">{t(PHASE_LABEL[p])}</span></li>)}</ol></nav>
      <span className="lang-pill" title={t("Language")}>{langLabel}</span>
    </header>
    <SarvamStrip health={health} used={s.sarvamUsed} t={t} />
    {index > 0 && <button className="btn-back" disabled={locked} onClick={() => { setError(""); patch({ phase: PHASES[index - 1] }); }}>← {t("Back")}</button>}
    <div ref={heading} tabIndex="-1" className="phase-focus" aria-label={t("Step {n}", { n: index + 1 })} />
    {error && <div className="notice error" role="alert">{error}</div>}
    {storageError && <div className="notice" role="status">{storageError}</div>}
    {busy && s.phase !== "interview" && <p role="status" className="agent-thinking">{s.phase === "extract" ? "🧠 " + t("Writing down each point in your exact words, then checking that everyone agrees… (about 10 seconds)") : t("Working…")}</p>}

    {s.phase === "landing" && <>
      <fieldset className="choice-group lang-pick lang-first"><legend>{t("Choose your language")}</legend>
        <div className="chips">{LANGS.map(([c, label]) => <button aria-pressed={s.lang === c} key={c} lang={LANG_TAG[c]} className={"chip" + (s.lang === c ? " on" : "")} onClick={() => { if (c !== s.lang) set(fresh(s.mode, c, s.a11y, s.targetDevice)); }}>{label}</button>)}</div>
        <p className="source-note">{t("The whole tool switches to this language. You can speak in any language.")}</p>
      </fieldset>
      <section className="hero">
        <h1 className="big">{t("Speak your requirements.")}<br /><span className="accent">{t("Get a checked BRD")}</span> {t("and a working app.")}</h1>
        <p className="lead">{t("Talk in your own language. Vaani writes it down, asks about anything you missed, and makes the document and a first version of the app.")}</p>
      </section>
      <button className="btn btn-primary btn-full btn-start" onClick={() => patch({ phase: "record" })}>{t("Start capturing →")}</button>
      <ul className="hero-points">
        <li><b>{t("Your words")}</b> {t("Every point in the document quotes the speaker exactly.")}</li>
        <li><b>{t("Checked")}</b> {t("A number nobody said is stopped and shown to you.")}</li>
        <li><b>{t("Every voice")}</b> {t("When the owner and manager disagree, you hear both and choose.")}</li>
      </ul>
      {SHOW_ALL_MODES
        ? <fieldset className="choice-group"><legend>{t("What are you capturing?")}</legend><div className="intent-grid">{INTENT_MODES.map(m => <button key={m.id} aria-pressed={s.mode === m.id} className={"intent-card" + (s.mode === m.id ? " on" : "")} onClick={() => { if (m.id !== s.mode) set(fresh(m.id, s.lang, s.a11y, s.targetDevice)); }}><span className="intent-icon">{m.icon}</span><span><strong>{m.title}</strong><span className="intent-desc">{m.desc}</span></span></button>)}</div></fieldset>
        : <p className="landing-mode"><span>{t("Making:")} <b>{t(INTENT_MODES[0].title)}</b></span><a href="?modes=all">{t("Other document types")}</a></p>}
      <details className="more-options" open={s.a11y !== "standard"}><summary>{t("More options: phone or computer app, large text, typing instead of speaking")}</summary>
        <fieldset className="choice-group"><legend>{t("The app should be built for")}</legend><div className="modes">{[["desktop", "💻 ", "Laptop / Desktop Webpage"], ["mobile", "📱 ", "Mobile App"]].map(([c, icon, label]) => <button aria-pressed={s.targetDevice === c} className={"mode" + (s.targetDevice === c ? " on" : "")} key={c} onClick={() => patch({ targetDevice: c })}>{icon + t(label)}</button>)}</div></fieldset>
        <fieldset className="choice-group"><legend>{t("Accessibility")}</legend><div className="modes">{[["standard", "Standard"], ["lowVision", "Low vision"], ["deaf", "Deaf / HoH · type input"]].map(([c, label]) => <button aria-pressed={s.a11y === c} className={"mode" + (s.a11y === c ? " on" : "")} key={c} onClick={() => patch({ a11y: c })}>{t(label)}</button>)}</div></fieldset>
      </details>
    </>}

    {s.phase === "record" && <>
      <h1>{t("Speak in any language")}</h1>
      <p className="lead">{t("Say what the app or process should do, in your own words. Mixing languages is fine. If more than one person talks, tap who is speaking first.")}</p>
      <section className={"card speak-stage" + (recorder.recording ? " is-recording" : "")} aria-label={t("Recording")}>
        <fieldset className="choice-group speakers"><legend>{t("Who is speaking?")}</legend><div className="chips">
          {s.speakers.map(name => <button key={name} aria-pressed={s.speaker === name} className={"chip" + (s.speaker === name ? " on" : "")} disabled={recorder.recording} onClick={() => patch({ speaker: name })}>{t(name)}</button>)}
          <form className="add-speaker" onSubmit={e => { e.preventDefault(); addSpeaker(e.currentTarget.speaker.value); e.currentTarget.reset(); }}><input name="speaker" aria-label={t("Add speaker")} placeholder={t("Add a person (e.g. Manager)")} /><button className="btn btn-ghost">{t("Add")}</button></form>
        </div></fieldset>
        {s.a11y !== "deaf" && <div className="mic-row">
          <button className={"mic-btn" + (recorder.recording ? " on" : "")} aria-label={recorder.recording ? t("Stop recording") : t("Record microphone")}
            disabled={busy || (!recorder.recording && recorder.processing > 0)}
            onClick={recorder.recording ? recorder.stop : () => { replaceTranscript(s.demo ? "" : s.tx); setError(""); recorder.start(); }}>
            <span aria-hidden="true">{recorder.recording ? "■" : "🎙"}</span></button>
          <div className="mic-status"><Wave active={recorder.recording} />
            <p role="status">{recorder.recording ? "🔴 " + t("Listening to {name}… Tap again when you finish.", { name: t(s.speaker) }) : recorder.processing ? "✍️ " + t("Writing down what you said…") : t("Tap the button and speak ({name})", { name: t(s.speaker) })}</p>
            {heardLabel && heardLabel !== langLabel && <p className="heard-note">{t("Heard: {language}", { language: heardLabel })}</p>}
            <p className="mic-hint">{t("Speak normally, as long as you like, in any language. Numbers and names are written exactly as you say them. Your voice recording is kept safely as proof.")}</p></div>
        </div>}
        {uploading && <p role="status" className="agent-thinking">⏳ {uploading}</p>}
        {romanLines && !uploading && <p className="rename-row"><span>{t("Typed in Roman script?")}</span><button className="btn btn-ghost" disabled={locked} onClick={toNativeScript}>{t("Convert to {language} script (Sarvam)", { language: langLabel })}</button></p>}
        {s.evidence.some(e => e.uploaded) && <div className="rename-row">
          <span>{t("Voices named in the order they were heard. Wrong? Rename:")}</span>
          {s.speakers.map(n => <form key={n} className="add-speaker" onSubmit={e => { e.preventDefault(); renameSpeaker(n, e.currentTarget.name_input.value); e.currentTarget.reset(); }}>
            <input name="name_input" aria-label={t("Rename {name}", { name: n })} placeholder={n + " → …"} /><button className="btn btn-ghost">{t("Rename")}</button></form>)}
        </div>}
        {transcriptLines.length > 0 && <ol className="feed" aria-label={t("What was said")}>{transcriptLines.map((l, i) => <li key={i} className={"feed-line" + (l.speaker ? " spk-" + (Math.max(0, s.speakers.indexOf(l.speaker)) % 4) : "")}>
          {l.speaker && <span className="speaker-chip">{t(l.speaker)}</span>}<span>{l.text}</span></li>)}</ol>}
        <details className="tx-edit" open={txOpen} onToggle={e => setTxOpen(e.currentTarget.open)}>
          <summary>{s.tx.trim() ? t("Edit the words") : t("Type or paste the words instead")}</summary>
          <label htmlFor="transcript-input">{t("Transcript")}</label><textarea id="transcript-input" className="transcript" value={s.tx} disabled={recorder.requesting || recorder.recording || recorder.processing > 0 || !!uploading} placeholder={t("Type or paste the speaker's words, or paste a WhatsApp chat export. Start a line with [Name] to mark who said it.")} onChange={e => replaceTranscript(e.target.value)} />
        </details>
      </section>
      <MetadataForm mode={s.mode} metadata={s.metadata} onChange={metadata => invalidate({ metadata })} />
      <button className="btn btn-primary btn-full btn-next" disabled={!s.tx.trim() || locked} onClick={startInterview}>{t("Next: agent checks for gaps →")}</button>
      {!s.tx.trim() && <p className="source-note next-hint">{t("The Next button turns on once something has been said or typed.")}</p>}
      <details className="more-options other-ways"><summary>{t("Other ways: upload a recording, a photo of notes, or try a sample")}</summary>
        <div className="import-row">
          <label className={"btn btn-ghost import-btn" + (locked || uploading ? " disabled" : "")}>📼 {t("Upload a recorded meeting")}
            <input type="file" accept="audio/*,video/mp4,.m4a,.mp3,.wav,.ogg,.webm" disabled={locked || !!uploading} onChange={e => { importMeeting(e.target.files?.[0]); e.target.value = ""; }} /></label>
          <label className={"btn btn-ghost import-btn" + (locked || uploading ? " disabled" : "")}>📝 {t("Photo or PDF of notes")}
            <input type="file" accept="image/*,application/pdf" disabled={locked || !!uploading} onChange={e => { importNotes(e.target.files?.[0]); e.target.value = ""; }} /></label>
          <span className="import-hint">{t("Vaani tells the speakers in a recording apart and can read handwritten notes.")}</span>
        </div>
        <div className="actions small-actions">
          {s.mode === "business" && MEETING.transcript[s.lang] && <button className="btn btn-ghost" disabled={locked} onClick={useMeetingDemo}>{t("Use 2-speaker meeting demo")}</button>}
          <button className="btn btn-ghost" disabled={locked} onClick={() => { setError(""); invalidate({ tx: api.demoTranscript(s.lang, s.mode), demo: true, rules: [], evidence: [], answers: [], gaps: null, domain: MODE_DOMAIN[s.mode], metadata: { title: "Demo · " + INTENT_MODES.find(m => m.id === s.mode).title, reviewer: "Demo reviewer" } }); }}>{t("Use demo")}</button>
          <button className="btn btn-ghost" disabled={!s.tx.trim() || locked} onClick={() => patch({ phase: "extract" })}>{t("Enter rules manually")}</button></div>
      </details>
      {s.demo && <p className="demo-banner">{t("Sample transcript selected. No original speaker audio is supplied.")}</p>}
      {s.evidence.map(e => <SourceAudio key={e.id} evidence={e} caption={(e.speaker ? t(e.speaker) + " · " : "") + t("Original recording · full segment")} />)}
    </>}

    {s.phase === "interview" && <>
      <h1>{t("The agent's questions")}</h1><p>{t("A complete document needs 8 things. The ones you already covered are ticked. Answer only the questions still open, or skip them.")}</p>
      <Interview gaps={s.gaps} busy={busy} rechecking={rechecking} lang={s.lang} langLabel={langLabel} a11y={s.a11y} sarvamVoice={sarvamVoice} recorder={recorder} demo={s.demo}
        draft={s.draftAnswer} onDraft={draftAnswer => patch({ draftAnswer })} skipped={s.skipped} onSave={saveAnswer}
        onSkip={key => patch({ skipped: [...new Set([...s.skipped, key])], draftAnswer: "" })} onRetry={() => runGaps(s.tx, s.answers.map(a => a.key))}
        onContinue={extract} onVoiceUsed={translated => markUsed({ tts: true, translate: translated })} keyterms={keytermsFor(s)} />
    </>}

    {s.phase === "extract" && <>
      <h1>{t("Check what Vaani understood")}</h1><p>{t("Each point below is written from your own words. Tap “Fix this” if something is wrong, or “Not needed” to remove it. Then approve.")}</p>
      {visibleConflicts.map(c => <ConflictCard key={c.rule_ids.join("-")} conflict={c} rules={s.rules} evidence={s.evidence}
        onKeep={(keep, drop) => updateRules(s.rules.filter(r => r.id !== drop))}
        onLater={() => patch({ conflicts: s.conflicts.map(x => x === c ? { ...x, deferred: true } : x) })} />)}
      <VerifierSummary rules={s.rules} checks={checks} rejected={s.rejected} brain={s.extractBrain} />
      {!!s.rules.length && <section className="card fast-approve" aria-label="Fast approval">
        <div><h2>{t("Approve the checked points")}</h2><p className="source-note">{autoOk.length === s.rules.length ? t("All {n} points passed the check. Approve them in one step.", { n: s.rules.length }) : !autoOk.length ? t("Every point needs a quick look from you (a number to confirm or a disagreement). Check them one by one.") : t("{ok} of {n} points passed the check and can be approved in one step. The other {left} need a quick look from you.", { ok: autoOk.length, n: s.rules.length, left: s.rules.length - autoOk.length })} {t("The document starts building right away.")}</p></div>
        <label>{t("Reviewer name")}<input value={s.metadata.reviewer ?? (s.metadata.owner || s.speakers[0] || "")} placeholder={t("Your name")} onChange={e => patch({ metadata: { ...s.metadata, reviewer: e.target.value }, published: null })} /></label>
        <div className="fast-buttons">
          {!!autoOk.length && <button className="btn btn-ok" disabled={busy} onClick={() => startReview(true)}>{s.rules.length - autoOk.length ? t("Approve {ok} verified · review {left} flagged →", { ok: autoOk.length, left: s.rules.length - autoOk.length }) : t("Approve {ok} verified →", { ok: autoOk.length })}</button>}
          <button className={"btn " + (autoOk.length ? "btn-ghost" : "btn-ok")} disabled={busy} onClick={() => startReview(false)}>{t("Check one by one")}</button>
        </div>
      </section>}
      {!!s.reviewNotes.length && <aside className="notice"><h2>{t("Review notes")}</h2><ul>{s.reviewNotes.map((n, i) => <li key={i}>{n}</li>)}</ul></aside>}
      {!!s.rules.length && <div className="view-toggle" role="group" aria-label={t("Review view")}>
        <button className={"chip" + (reviewView === "owner" ? " on" : "")} aria-pressed={reviewView === "owner"} onClick={() => setReviewView("owner")}>{t("Owner view")}</button>
        <button className={"chip" + (reviewView === "vendor" ? " on" : "")} aria-pressed={reviewView === "vendor"} onClick={() => setReviewView("vendor")}>{t("Vendor view (edit everything)")}</button>
        <span className="source-note">{t("Owner view is the simple one. Vendor view shows every field for the software team.")}</span></div>}
      {s.rules.map((r, i) => (reviewView === "vendor" || editing.includes(r.id) || !r.title)
        ? <RuleEditor key={r.id} rule={r} check={checks[i]} evidence={s.evidence} onChange={next => updateRules(s.rules.map(v => v.id === r.id ? next : v))} onDelete={() => updateRules(s.rules.filter(v => v.id !== r.id))} />
        : <article key={r.id} className={"rule owner-card rule-" + (checks[i]?.status || "none")}>
            <div className="rh"><h3>{r.title}</h3>{r.speaker && <span className="speaker-chip">{t(r.speaker)}</span>}</div>
            <p className="plain-rule">{plainRule(r, t)}</p>
            <VerifyBadge check={checks[i]} />
            {r.source_quote && <blockquote>{r.source_quote}</blockquote>}
            <SourceAudio evidence={s.evidence.find(e => e.id === r.evidence_id)} start={r.start} end={r.end} caption={r.start != null ? "🔊 " + t("Original voice · {start}s–{end}s", { start: r.start, end: r.end }) : undefined} />
            <div className="actions owner-actions"><button className="btn btn-ghost" onClick={() => setEditing(ids => [...ids, r.id])}>{t("Fix this")}</button><button className="btn btn-ghost" onClick={() => updateRules(s.rules.filter(v => v.id !== r.id))}>{t("Not needed")}</button></div>
          </article>)}
      <div className="actions"><button className="btn btn-ghost" disabled={busy} onClick={() => { const id = crypto.randomUUID(); set(p => ({ ...p, editing: [...(p.editing || []), id] })); updateRules([...s.rules, { id, title: "", condition: "", action: "", exception: null, confidence: "MEDIUM", type: "requirement", source_quote: "", numbers: [], speaker: s.speaker, evidence_id: null, start: null, end: null }]); }}>{t("Add requirement")}</button>
        <button className="btn btn-primary" disabled={busy || !s.rules.length} onClick={() => startReview(false)}>{t("Review and approve →")}</button></div>
      {s.rules.length > 3 && <p className="source-note">{t("The approve buttons are also at the top of this page.")}</p>}
    </>}

    {s.phase === "signoff" && reviewRule && <><h1>{t("Approve each point")}</h1><p>{t("Point {n} of {total}.", { n: s.soIdx + 1, total: queueIds.length })}{approved.length && s.queue.length < s.rules.length ? " " + t("({n} checked points already approved)", { n: s.rules.length - s.queue.length }) : ""} {t("Listen if you like, then tap Approve or Skip.")}</p><progress aria-label={t("Review progress")} max={queueIds.length} value={s.soIdx} />
      {pending.some(k => k.startsWith("draft:") || k.startsWith("app:")) && <p className="source-note prefetch-note">{t("The BRD and the app are already being prepared in the background.")}</p>}
      <label>{t("Reviewer name")}<input value={s.metadata.reviewer || ""} placeholder={t("Your name")} onChange={e => patch({ metadata: { ...s.metadata, reviewer: e.target.value }, published: null })} /></label>
      <div className="actions decide-top"><button className="btn btn-ok" onClick={() => decide(true)}>{["needs_confirmation", "unsupported_number"].includes(reviewCheck?.status) ? t("Approve: I confirm the numbers") : t("Approve requirement")}</button><button className="btn btn-ghost" onClick={() => decide(false)}>{t("Skip requirement")}</button></div>
      <RuleCard r={reviewRule} check={reviewCheck} lang={s.lang} evidence={s.evidence} a11y={s.a11y} sarvamVoice={sarvamVoice} onSarvamUsed={markUsed} />
      <div className="actions">
        {s.a11y !== "deaf" && <button className={"btn " + (recorder.recording ? "btn-rec" : "btn-ghost")} disabled={!recorder.recording && recorder.processing > 0} onClick={recorder.recording ? recorder.stop : listenForDecision}>
          🎙 {recorder.recording ? t("Listening… say haan or nahi") : recorder.processing ? t("Listening…") : t("Or say haan / nahi out loud")}</button>}
        {s.voiceNote && <span role="status" className="source-note">{s.voiceNote}</span>}</div>
      <p className="source-note">{t("Your approval and the time are saved with the document (this is not a legal signature). After the last point you get the full document, ready to download.")}</p></>}

    {s.phase === "brd" && <BrdView brd={brd} appHtml={currentApp?.html || templateApp} appLabel={currentApp ? appLabel : t("Requirement simulator (the AI app is still being built)")} appNote={currentApp?.note}
      evidence={s.evidence} langs={LANGS} lang={s.lang} reset={reset} widgets={s.widgets} onWidgets={widgets => patch({ widgets })} metadata={metadata}
      ai={{ busy: draftPending ? "draft" : appPending ? "app" : "", error: s.aiErrorKey === approvedKey ? s.aiError : "", stats: aiCurrent?.stats }}
      onRedraft={() => patch({ ai: null, aiError: "", aiErrorKey: null, docLang: "english", translations: null, trCache: {} })}
      onRegenerateApp={() => set(p => { const appCache = { ...p.appCache }; delete appCache[approvedKey + "|" + p.docLang]; return { ...p, appCache }; })}
      docLang={s.docLang} translations={s.translations} onLanguage={switchLanguage} langBusy={langBusy}
      serverBody={serverBody} sarvamVoice={sarvamVoice} onSarvamUsed={markUsed} completeness={s.gaps?.completeness} a11y={s.a11y}
      shareUrl={s.published?.preview_url || s.published?.url} share={<SharePanel published={s.published} onPublish={publish} busy={busy} mode={s.mode} />} targetDevice={s.targetDevice} />}
    <HelpBot phase={s.phase} lang={s.lang} langLabel={langLabel} sarvamVoice={sarvamVoice} a11y={s.a11y} onSarvamUsed={markUsed}
      counts={{ requirements: s.rules.length, approved: approved.length, speakers: s.speakers.length, completeness: s.gaps?.completeness ?? 0, conflicts: visibleConflicts.length }} />
  </main></LangContext.Provider>;
}
