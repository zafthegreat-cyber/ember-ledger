import { safeExternalWebUrl } from "../utils/externalLink.mjs";

// #66 (Nov 29 2026): showHost writes the destination site next to the link text.
export default function ExternalWebLink({ href, children, className, style, showHost = false }) {
  const url = safeExternalWebUrl(href);
  if (!url) return <span className={className} style={style}>{children} (link unavailable)</span>;
  const host = new URL(url).hostname.replace(/^www\./, "");
  return <a className={className} style={style} href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
    {children}{showHost ? <><span className="external-web-link__host"> · {host}</span><span className="sr-only"> (opens a new tab)</span></> : <span className="sr-only"> at {host} (opens a new tab)</span>}
  </a>;
}
