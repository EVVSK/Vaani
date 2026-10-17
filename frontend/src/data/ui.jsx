// The whole interface follows the language chosen on the start page. Every visible English string goes through
// t("English text", { vars }); shared/ui_strings.json maps it per language. The file is generated from the source
// by scripts/ui_strings.py (Sarvam Translate, or Gemini when Sarvam is unavailable) and can be corrected by hand.
// A string with no translation yet shows in English, so nothing ever disappears.
import { createContext, useContext } from "react";
import STRINGS from "../../../shared/ui_strings.json";

export const LangContext = createContext("english");
const fill = (text, vars) => vars ? text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m)) : text;
export const translate = (lang, en, vars) => fill((lang !== "english" && STRINGS[lang]?.[en]) || en, vars);
export const useT = () => { const lang = useContext(LangContext); return (en, vars) => translate(lang, en, vars); };

// Owners read a plain sentence; the IF / THEN form stays in the BRD for the software team.
const lowerFirst = t => /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
export const plainRule = (r, t = translate.bind(null, "english")) => [
  r.condition && t("When {condition}:", { condition: lowerFirst(r.condition.replace(/^(if|when)\s+/i, "")) }),
  r.action,
  r.exception && t("(except {exception})", { exception: r.exception.replace(/^(unless|except)\s+/i, "") }),
].filter(Boolean).join(" ");
