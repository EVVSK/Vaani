// Client-side exports of the compiled BRD as structured data: JSON (for tools and APIs) and YAML (readable, diff-friendly).
// Both carry the same content: every requirement with its exact source quote, speaker, audio span, verification and approval.
const ORIGIN = { spoken: "spoken", suggested: "AI suggestion: confirm" };
const clean = v => JSON.parse(JSON.stringify(v ?? null));  // drops undefined, keeps null

export function toData(brd, translations = null, language = "english") {
  const tr = text => translations?.[text] || undefined;
  return clean({
    format: "vaani-brd", format_version: 1, generated_at: new Date().toISOString(),
    project_name: brd.project_name, document_type: brd.document_type, status: brd.status, demo: !!brd.demo,
    translation_language: language === "english" ? undefined : language,
    metadata: Object.fromEntries(Object.entries(brd.metadata || {}).filter(([k, v]) => v && k !== "ticketSummary")),
    sections: Object.entries(brd.sections || {}).map(([key, items]) => ({
      key, title: brd.section_titles?.[key] || key,
      items: items.map(i => ({ text: i.text, origin: ORIGIN[i.origin] || i.origin, source_quote: i.source_quote || undefined, translation: tr(i.text) })),
    })),
    requirements: (brd.business_rules || []).map(r => ({
      id: r.req_id, title: r.title, rule: r.rule, translation: tr(r.rule), type: r.type,
      spoken_by: r.speaker || undefined, source_quote: r.source_quote,
      source_audio: r.start != null ? { evidence_id: r.evidence_id, start_seconds: r.start, end_seconds: r.end } : undefined,
      acceptance_criteria: r.acceptance?.length ? r.acceptance : undefined,
      verification: { status: r.verification?.status || "not_checked", numbers: r.verification?.numbers?.length ? r.verification.numbers : undefined },
      approved_by: r.approved_by || null, approved_at: r.approved_at || null,
    })),
    open_questions: (brd.open_questions || []).map(q => translations?.[q] ? { question: q, translation: translations[q] } : q),
    blocked_ai_content: brd.rejected?.length ? brd.rejected.map(r => ({ text: r.text, reason: r.reason })) : undefined,
    sign_off: brd.authorization,
  });
}

export const toJson = (brd, translations, language) => JSON.stringify(toData(brd, translations, language), null, 2) + "\n";

// Minimal YAML writer: every string is double-quoted with JSON escapes (valid YAML), so no value can change type.
const yKey = k => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) ? k : JSON.stringify(k);
const yScalar = v => v === null ? "null" : typeof v === "boolean" ? String(v) : typeof v === "number" ? (Number.isFinite(v) ? String(v) : "null") : JSON.stringify(String(v));
const isNode = v => v !== null && typeof v === "object";
function yValue(v, pad) {  // text after "key:" or "-"
  if (!isNode(v)) return " " + yScalar(v);
  if (Array.isArray(v)) return v.length ? "\n" + v.map(x => pad + "-" + yItem(x, pad + "  ")).join("\n") : " []";
  const keys = Object.keys(v);
  return keys.length ? "\n" + keys.map(k => pad + yKey(k) + ":" + yValue(v[k], pad + "  ")).join("\n") : " {}";
}
function yItem(x, pad) {  // a list item; an object's first key sits on the dash line
  if (!isNode(x) || Array.isArray(x)) return yValue(x, pad);
  const keys = Object.keys(x);
  if (!keys.length) return " {}";
  return " " + keys.map((k, i) => (i ? pad : "") + yKey(k) + ":" + yValue(x[k], pad + "  ")).join("\n");
}
export function toYaml(brd, translations, language) {
  const data = toData(brd, translations, language);
  return "# Business Requirements Document exported by Vaani\n" + Object.keys(data).map(k => yKey(k) + ":" + yValue(data[k], "  ")).join("\n") + "\n";
}

export function download(name, content, type) {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const fileName = brd => (brd.project_name || "BRD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "BRD";
