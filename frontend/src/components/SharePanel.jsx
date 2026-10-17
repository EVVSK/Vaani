import { useState } from "react";
import { api } from "../api/client.js";
import { useT } from "../data/ui.jsx";
export default function SharePanel({ published, onPublish, busy, mode, title }) {
  const t = useT();
  const [message, setMessage] = useState("");
  const url = published?.preview_url || published?.url;
  return <section className="card share-panel"><h3>{t("Shareable Web Portal")}</h3>
    <p>{t(mode === "awareness" ? "Publish a public web portal with your approved rules and recordings for community distribution." : "Publish a private web portal accessible to authorized parties with this session's access key.")}</p>
    <button className="btn btn-primary" disabled={busy || !!published} onClick={() => onPublish("")}>{published ? "✓ " + t("Version published") : t("Publish reviewed version")}</button>
    {published && <><label>{t("Shareable URL")}<input readOnly value={url} onFocus={e => e.target.select()} /></label>
      <a className="portal-direct-link" href={published.url} target="_blank" rel="noreferrer">{t("Open responsive portal")} ↗</a>
      <div className="qr-row">
        <figure><img src={api.qrUrl(url)} alt={t("QR code for the portal link")} width="168" height="168" onError={e => { e.currentTarget.closest("figure").hidden = true; }} /><figcaption>{t("Scan to open the BRD and voice clips")}</figcaption></figure>
        <figure><img src={api.qrUrl("https://wa.me/?text=" + encodeURIComponent((title ? title + " · " : "") + "Vaani BRD: " + url))} alt={t("QR code that opens WhatsApp with the link")} width="168" height="168" onError={e => { e.currentTarget.closest("figure").hidden = true; }} /><figcaption>{t("Scan to forward on WhatsApp")}</figcaption></figure>
      </div>
      <div style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
        <button className="btn btn-ghost" style={{ flex: 1 }} onClick={async () => { try { await navigator.clipboard.writeText(url); setMessage(t("Link copied to clipboard.")); } catch { setMessage(t("Select and copy the URL above.")); } }}>{t("Copy link")}</button>
        <a className="btn btn-ghost" style={{ flex: 1, textDecoration: "none", textAlign: "center" }} target="_blank" rel="noreferrer" href={"https://wa.me/?text=" + encodeURIComponent("Vaani Portal: " + url)}>WhatsApp</a>
      </div>
      <p className="source-note" style={{ marginTop: "10px" }}>{t("Published portals are preserved as permanent snapshots.")}</p></>}
    <p role="status">{message}</p>
  </section>;
}
