import { useRef, useState } from "react";
import { api, playClips, speak } from "../api/client.js";
import { ruleText } from "../data/compiler.js";
import SourceAudio from "./SourceAudio.jsx";
import { plainRule, useT } from "../data/ui.jsx";
import { VerifyBadge } from "./Verifier.jsx";

// Sign-off card: the reviewer hears the original speaker AND the rule read back in their own language before approving.
export default function RuleCard({ r, check, lang, evidence = [], a11y, sarvamVoice, onSarvamUsed }) {
  const t = useT();
  const [message, setMessage] = useState(""), [playing, setPlaying] = useState(false);
  const stop = useRef(null);
  const readBack = async () => {
    stop.current?.(); setMessage("");
    if (!sarvamVoice) { speak(ruleText(r), lang); setMessage(t("Browser voice reading the English rule (Sarvam is not configured).")); return; }
    setPlaying(true);
    try {
      const result = await api.tts({ text: `${r.title}. ${ruleText(r).replace(/^IF /, "If ").replace(" THEN ", ", then ").replace(" UNLESS ", ", unless ")}.`, lang, translate: lang !== "english" });
      onSarvamUsed?.({ tts: true, translate: result.translated });
      setMessage(result.translated ? t("Sarvam translation:") + " " + result.text : "");
      stop.current = playClips(result.audios, error => { setPlaying(false); if (error) setMessage(error.message); });
    } catch (e) { setPlaying(false); setMessage(e.message); }
  };
  return <article className="rule"><div className="rh"><h3>{r.title}</h3>{r.speaker && <span className="speaker-chip">{t(r.speaker)}</span>}<span className="badge">{t(r.type)} · {t(r.confidence)}</span></div>
    <p className="plain-rule">{plainRule(r, t)}</p>
    <VerifyBadge check={check} />
    <blockquote>{r.source_quote}</blockquote>
    <SourceAudio evidence={evidence.find(e => e.id === r.evidence_id)} start={r.start} end={r.end} caption={r.start != null ? "🔊 " + t("Original voice · {start}s–{end}s", { start: r.start, end: r.end }) : undefined} />
    {a11y !== "deaf" && <button className="play" disabled={playing} onClick={readBack}>🔊 {playing ? t("Reading…") : sarvamVoice ? t("Read this rule back in my language (Sarvam)") : t("Read rule aloud (browser voice)")}</button>}
    {message && <p className="source-note">{message}</p>}
  </article>;
}
