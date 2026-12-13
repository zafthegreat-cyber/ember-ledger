import { useState } from "react";
import {
  CONTACT_REQUEST_LIMITS, SPARK_AGE_RANGE_LABELS, SPARK_INBOX_LABELS, SPARK_INBOX_STATUSES,
  SPONSOR_INBOX_LABELS, SPONSOR_INBOX_STATUSES,
} from "../../utils/contactRequests.mjs";

const KINDS = {
  spark: {
    title: "Spark family requests", intro: "Sent by parents and guardians from The Spark page. Only the owner and admins can see these.",
    empty: "No Spark requests yet", emptyHelp: "New family requests appear here as soon as they are sent.",
    statuses: SPARK_INBOX_STATUSES, labels: SPARK_INBOX_LABELS, fresh: "interest_submitted",
    familyNote: "The family sees this status on The Spark page. They never see your notes.",
  },
  sponsor: {
    title: "Partner requests", intro: "Sent from the Shop Portal form by shops, donors and sponsors. Only the owner and admins can see these.",
    empty: "No partner requests yet", emptyHelp: "New partner requests appear here as soon as they are sent.",
    statuses: SPONSOR_INBOX_STATUSES, labels: SPONSOR_INBOX_LABELS, fresh: "new",
    familyNote: "The sender does not see this status or your notes.",
  },
};

function RequestCard({ kind, entry, onReview, onRemove, shortDate, DetailItem, Field }) {
  const config = KINDS[kind];
  const [notes, setNotes] = useState(entry.adminNotes || "");
  const [contactShown, setContactShown] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ text: "", failed: false });
  const archived = entry.status === "archived";
  const title = kind === "spark" ? entry.parentName : entry.businessName || entry.name;
  const notesChanged = notes.trim() !== (entry.adminNotes || "");

  async function run(action, done) {
    setBusy(true);
    setMessage({ text: "", failed: false });
    const result = await action();
    setBusy(false);
    // A deleted request leaves the list, so there is nothing left to say here.
    setMessage(result.ok ? { text: done, failed: false } : { text: result.message || "That did not go through. Check your connection, then try again.", failed: true });
  }

  return (
    <article className="inventory-card compact-card contact-request-card" data-contact-request={kind}>
      <div className="compact-card-header">
        <strong>{title}</strong>
        <span className="status-badge">{config.labels[entry.status] || entry.status}</span>
      </div>
      <small>Sent {entry.createdAt ? shortDate(entry.createdAt) : "date unknown"}</small>
      {kind === "spark" ? (
        <div className="detail-grid compact-detail-grid">
          <DetailItem label="Child age range" value={SPARK_AGE_RANGE_LABELS[entry.childAgeRange] || "Not given"} />
          <DetailItem label="ZIP code" value={entry.zipCode || "Not given"} />
          <DetailItem label="Would like" value={(entry.requestedAccess || []).join(", ") || "Not given"} />
          <DetailItem label="What would help" value={entry.collectingInterest || "Not given"} />
        </div>
      ) : (
        <div className="detail-grid compact-detail-grid">
          <DetailItem label="Contact" value={entry.name} />
          <DetailItem label="City" value={entry.city || "Not given"} />
          <DetailItem label="Interested in" value={(entry.partnershipTypes || []).join(", ") || "Not given"} />
          <DetailItem label="Website" value={entry.websiteUrl || "Not given"} />
          <DetailItem label="Message" value={entry.message || "No message"} />
        </div>
      )}
      <div className="quick-actions">
        <button type="button" className="secondary-button" aria-expanded={contactShown} onClick={() => setContactShown((shown) => !shown)}>
          {contactShown ? "Hide contact details" : "Show contact details"}
        </button>
      </div>
      {contactShown ? (
        <div className="contact-request-details">
          <a className="contact-request-link" href={`mailto:${encodeURIComponent(entry.email).replace("%40", "@")}`}>{entry.email}</a>
          {entry.phone ? <a className="contact-request-link" href={`tel:${entry.phone.replace(/[^\d+]/g, "")}`}>{entry.phone}</a> : null}
          <small>They agreed to: {entry.consentText}</small>
        </div>
      ) : null}
      <Field label="Private notes">
        <textarea value={notes} maxLength={CONTACT_REQUEST_LIMITS.adminNotes} onChange={(event) => setNotes(event.target.value)} placeholder="Only the owner and admins see these." />
      </Field>
      <div className="quick-actions">
        <button type="button" className="secondary-button" disabled={busy || !notesChanged} onClick={() => void run(() => onReview(kind, entry.id, { adminNotes: notes.trim() }), "Notes saved.")}>Save notes</button>
      </div>
      <div className="quick-actions" role="group" aria-label={`Status for ${title}`}>
        {archived ? (
          <button type="button" className="secondary-button" disabled={busy} onClick={() => void run(() => onReview(kind, entry.id, { status: config.fresh }), "Moved back to New.")}>Move back to New</button>
        ) : [...config.statuses.filter((status) => status !== entry.status), "archived"].map((status) => (
          <button type="button" className="secondary-button" key={status} disabled={busy} onClick={() => void run(() => onReview(kind, entry.id, { status }), status === "archived" ? "Archived." : `Marked ${config.labels[status]}.`)}>
            {status === "archived" ? "Archive" : `Mark ${config.labels[status]}`}
          </button>
        ))}
        {archived && !confirmingDelete ? <button type="button" className="secondary-button" disabled={busy} onClick={() => setConfirmingDelete(true)}>Delete</button> : null}
      </div>
      {archived && confirmingDelete ? (
        <div className="contact-request-confirm" role="group" aria-label="Confirm delete">
          <p>Delete this request and its contact details for good? This can't be undone.</p>
          <div className="quick-actions">
            <button type="button" className="secondary-button" onClick={() => setConfirmingDelete(false)}>Keep it</button>
            <button type="button" className="danger-button" disabled={busy} onClick={() => void run(() => onRemove(kind, entry.id), "Deleted.")}>Delete for good</button>
          </div>
        </div>
      ) : null}
      <p className="compact-subtitle" role={message.failed ? "alert" : "status"}>{message.text || config.familyNote}</p>
    </article>
  );
}

export default function ContactRequestInbox({ kind, inbox, status, error, onRefresh, onReview, onRemove, shortDate, DetailItem, Field }) {
  const [archivedShown, setArchivedShown] = useState(false);
  const config = KINDS[kind];
  const rows = inbox?.[kind] || [];
  const open = rows.filter((entry) => entry.status !== "archived");
  const archived = rows.filter((entry) => entry.status === "archived");
  const card = (entry) => <RequestCard key={entry.id} {...{ kind, entry, onReview, onRemove, shortDate, DetailItem, Field }} />;
  return (
    <section className="settings-subsection beta-review-queue" aria-label={config.title}>
      <div className="compact-card-header">
        <h3>{config.title}</h3>
        <button type="button" className="secondary-button" disabled={status === "loading"} onClick={() => void onRefresh()}>{status === "loading" ? "Loading..." : "Refresh"}</button>
      </div>
      <p>{config.intro}</p>
      {error ? <p role="alert">{error}</p> : null}
      <div className="inventory-list compact-inventory-list">
        {open.map(card)}
        {!open.length && status === "ready" ? (
          <div className="empty-state">
            <h3>{archived.length ? "Nothing waiting" : config.empty}</h3>
            <p>{config.emptyHelp}</p>
          </div>
        ) : null}
        {archived.length ? (
          <button type="button" className="secondary-button" aria-expanded={archivedShown} onClick={() => setArchivedShown((shown) => !shown)}>{archivedShown ? "Hide archived" : `Show archived (${archived.length})`}</button>
        ) : null}
        {archivedShown ? archived.map(card) : null}
      </div>
    </section>
  );
}
