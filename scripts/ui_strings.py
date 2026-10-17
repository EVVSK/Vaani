"""Build shared/ui_strings.json: every visible English UI string, translated into each supported language.

Run from the repo root after changing UI text:
    python scripts/ui_strings.py               # translate only strings that have no translation yet
    python scripts/ui_strings.py --engine sarvam --refresh hindi   # retranslate one language with Sarvam Translate

Strings are collected from the source: every literal inside a t(...) call, plus labels the UI shows from data
(checklist labels, BRD section titles, verifier statuses, field labels). Existing translations are kept, so hand
corrections survive. Placeholders such as {n} must come back unchanged, or the English string is kept.
"""
import argparse, asyncio, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "frontend", "src")
OUT = os.path.join(ROOT, "shared", "ui_strings.json")
LANGS = ["hindi", "marathi", "tamil", "telugu", "bengali", "kannada"]
NAMES = {"hindi": "Hindi", "marathi": "Marathi", "tamil": "Tamil", "telugu": "Telugu", "bengali": "Bengali", "kannada": "Kannada"}
sys.path.insert(0, os.path.join(ROOT, "backend"))


EXTRA_LOWER = ["requirement", "critical", "moderate", "compliant", "commercial", "payment", "quality", "answered", "missing", "skipped", "pending"]
# Hand corrections (reviewed 17 Oct). They always win over generated text.
MANUAL = json.load(open(os.path.join(ROOT, "shared", "ui_strings_manual.json"), encoding="utf-8")) if os.path.exists(os.path.join(ROOT, "shared", "ui_strings_manual.json")) else {}


def t_call_literals(code):
    """Every double-quoted literal inside t( ... ), with balanced parentheses."""
    out = []
    for m in re.finditer(r"(?<![\w.])t\(", code):
        depth, i = 1, m.end()
        while i < len(code) and depth:
            c = code[i]
            if c == '"':
                j = i + 1
                while code[j] != '"':
                    j += 2 if code[j] == "\\" else 1
                out.append(json.loads(code[i:j + 1]))
                i = j
            elif c == "(":
                depth += 1
            elif c == ")":
                depth -= 1
            i += 1
    return out


def block_literals(code, start):
    """Double-quoted literals in the statement that begins with `start` (up to the next line ending in ';')."""
    i = code.index(start)
    j = code.index(";\n", i)
    return [json.loads(x) for x in re.findall(r'"(?:[^"\\]|\\.)*"', code[i:j])]


def collect():
    found = []
    for folder, _, files in os.walk(SRC):
        for f in files:
            if f.endswith((".jsx", ".js")):
                found += t_call_literals(open(os.path.join(folder, f), encoding="utf-8").read())
    read = lambda rel: open(os.path.join(SRC, rel), encoding="utf-8").read()
    found += [v for v in block_literals(read("App.jsx"), "const PHASE_LABEL") if not v.islower()]
    found += [v for v in block_literals(read("App.jsx"), "  return <LangContext") if v in (
        "Laptop / Desktop Webpage", "Mobile App", "Standard", "Low vision", "Deaf / HoH · type input")]
    found += [v for v in block_literals(read("components/MetadataForm.jsx"), "const FIELDS") if v[:1].isupper()]
    found += [v for v in block_literals(read("components/MetadataForm.jsx"), "  const rest") if v[:1].isupper()]
    found += [v for v in block_literals(read("components/MetadataForm.jsx"), "  const primary") if v[:1].isupper()]
    found += [v for v in block_literals(read("components/RuleEditor.jsx"), '    <div className="form-grid">') if v[:1].isupper()]
    found += [v for v in block_literals(read("data/verify.js"), "export const STATUS_LABEL") if not v.islower()]
    found += EXTRA_LOWER + ["HIGH", "MEDIUM", "LOW", "Owner", "Manager", "Notes", "Spoken", "AI suggestion: confirm", "already said"]
    shared = lambda f: json.load(open(os.path.join(ROOT, "shared", f), encoding="utf-8"))
    brd = shared("brd.json")
    found += [c["label"] for c in brd.get("CHECKLIST", [])] + [s["title"] for s in brd.get("SECTIONS", [])]
    found += [m["title"] for m in shared("demo.json")["INTENT_MODES"]]
    keep, seen = [], set()
    found = [s for s in found if not re.fullmatch(r"[a-z_]+:?", s) or s in EXTRA_LOWER]
    for s in found:
        if s and s not in seen and re.search(r"[A-Za-z]{2}", s) and not re.fullmatch(r"[\w.-]+\.(jsx?|json)", s):
            seen.add(s); keep.append(s)
    return keep


PROMPT = """Translate these user-interface strings of "Vaani", a voice app that small business owners in India use to
describe the software they need, from English into {language}.
Rules:
- Use simple everyday {language} that a shopkeeper understands, in the native script. Polite form. Short like the original.
- Keep these as they are: Vaani, Sarvam, Saaras, Bulbul, BRD, PDF, Word, JSON, YAML, WhatsApp, QR, AI, IT, ID, SHA-256, haan, nahi.
- Keep every placeholder in curly braces exactly, e.g. {{n}}, {{name}}. Keep emoji, arrows (→ ↗ ←), quotes and numbers.
- English words that Indians normally say in English (app, document, upload, link) may stay in English, written in {language} script or Latin.
Return JSON: {{"translations": [...]}} with exactly {count} strings, in the same order as the input list.

Input list:
{strings}"""


async def gemini_batch(strings, lang):
    from services import llm
    raw = await llm.complete_json(PROMPT.format(language=NAMES[lang], count=len(strings), strings=json.dumps(strings, ensure_ascii=False, indent=0)))
    data = raw if isinstance(raw, dict) else llm.parse_json(raw)
    out = data.get("translations") if isinstance(data, dict) else data
    if not isinstance(out, list) or len(out) != len(strings):
        raise ValueError(f"expected {len(strings)} translations, got {len(out) if isinstance(out, list) else type(out).__name__}")
    return {s: v for s, v in zip(strings, out) if isinstance(v, str)}


async def sarvam_batch(strings, lang):
    from services import sarvam
    return await sarvam.translate_many(strings, lang, concurrency=1)


SCRIPT = {"hindi": "\u0900-\u097F", "marathi": "\u0900-\u097F", "tamil": "\u0B80-\u0BFF", "telugu": "\u0C00-\u0C7F",
          "bengali": "\u0980-\u09FF", "kannada": "\u0C80-\u0CFF"}
# Allowed besides the language's own script: ASCII, Latin-1 punctuation, general punctuation, arrows (← → ↗ ↻), symbols, emoji.
COMMON = "\u0964\u0965\u200C\u200D\u0020-\u007E\u00A0-\u00BF\u00D7\u2000-\u206F\u20B9\u2190-\u21FF\u2300-\u23FF\u25A0-\u27BF\u2B00-\u2BFF\U0001F300-\U0001FAFF\uFE0F"
KEEP_AS_IS = re.compile(r"^[\W\d_]*(PDF|Word|JSON|YAML|AI|BRD|ID|QR|SHA-256|Vaani|Sarvam|WhatsApp|IT|B2B|SLA|GPS)?[\W\d_]*$")


def valid(lang, en, tr):
    """A translation must keep placeholders, use only the language's script (plus Latin/punctuation/emoji),
    and actually be translated (identical English counts as missing, except brand-only strings)."""
    if placeholders(tr) != placeholders(en):
        return False
    if re.search(f"[^{SCRIPT[lang]}{COMMON}]", tr):
        return False
    if tr.strip() == en.strip() and not KEEP_AS_IS.match(en):
        return False
    return bool(re.search(f"[{SCRIPT[lang]}]", tr)) or bool(KEEP_AS_IS.match(en))


def placeholders(s):
    return sorted(re.findall(r"\{\w+\}", s))


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--engine", choices=["gemini", "sarvam"], default="gemini")
    ap.add_argument("--refresh", nargs="*", default=[], help="languages to retranslate from scratch")
    ap.add_argument("--only", nargs="*", default=LANGS)
    args = ap.parse_args()
    strings = collect()
    old = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {}
    out = {"_about": "UI text per language, keyed by the English text. Made by scripts/ui_strings.py; hand corrections are kept."}
    batch = sarvam_batch if args.engine == "sarvam" else gemini_batch
    for lang in LANGS:
        have = {} if lang in args.refresh else {k: v for k, v in (old.get(lang) or {}).items() if k in strings and (k in MANUAL.get(lang, {}) or valid(lang, k, v))}
        have.update({k: v for k, v in MANUAL.get(lang, {}).items() if k in strings})
        missing = [s for s in strings if s not in have] if lang in args.only else []
        for i in range(0, len(missing), 30):
            chunk = missing[i:i + 30]
            try:
                got = await batch(chunk, lang)
            except Exception as e:
                print(lang, "batch failed:", type(e).__name__, str(e)[:120]); continue
            for s in chunk:
                v = (got.get(s) or "").strip()
                if v and valid(lang, s, v):
                    have[s] = v
                elif v:
                    print(lang, "rejected (placeholder, script or untranslated), kept English:", s, "=>", v[:60])
        out[lang] = {s: have[s] for s in strings if s in have}
        print(f"{lang}: {len(out[lang])}/{len(strings)} translated")
    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    asyncio.run(main())
