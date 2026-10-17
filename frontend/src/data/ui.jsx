// Screen labels in the chosen language, with the English underneath in small text, so a speaker of any
// supported language can operate the app and an English-speaking helper can still guide them.
// The translations were made once with Sarvam Translate and checked by hand: shared/ui_strings.json.
import STRINGS from "../../../shared/ui_strings.json";

// Owners read a plain sentence; the IF / THEN form stays in the BRD for the software team.
const lowerFirst = t => /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
export const plainRule = r => [r.condition && "When " + lowerFirst(r.condition.replace(/^(if|when)\s+/i, "")) + ":", r.action, r.exception && "(except " + r.exception.replace(/^(unless|except)\s+/i, "") + ")"].filter(Boolean).join(" ");

export const tr = (lang, key) => STRINGS[lang]?.[key] || STRINGS.english[key] || key;

// en overrides the English text (keeps a precise English wording where the tests or helpers rely on it).
export function T({ lang, k, en }) {
  const english = en || STRINGS.english[k] || k, local = STRINGS[lang]?.[k];
  if (!local || lang === "english" || local === english) return <>{english}</>;
  return <span className="bi"><span className="bi-local">{local}</span> <small className="bi-en">{english}</small></span>;
}
