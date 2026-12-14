// Settings > Account. Families ask for help with one form, on the Kids & Community page.
// Someone who sent the earlier Little Sparks form still finds their request and its answer here.
export default function FamilyProgramLink({ earlierStatus = "not_applied", earlierStatusLabel = "", requestLabel = "", loading = false, loadFailed = false, onOpen, onEmailSupport }) {
  const earlier = earlierStatus !== "not_applied";
  const waiting = earlierStatus === "pending";
  const badge = earlier ? earlierStatusLabel : requestLabel;
  return (
    <section className="drawer-info-card family-program-link" aria-label="Family help" data-family-program-link="true">
      <div className="compact-card-header">
        <strong>{earlier ? "Your Little Sparks request" : "Family help"}</strong>
        {badge ? <span className="status-badge">{badge}</span> : null}
      </div>
      {earlier ? (
        <>
          <p className="compact-subtitle">{waiting ? "Your request is with the team." : "The team has answered your request."} To change it, email support.</p>
          <button type="button" className="secondary-button" onClick={onEmailSupport}>Email support</button>
        </>
      ) : (
        <>
          <p className="compact-subtitle">{requestLabel
            ? "Your family's request and its answer are on the Kids & Community page."
            : "A parent or guardian can ask for help on the Kids & Community page. Your Code 3 account works without it."}</p>
          {loading ? <p className="compact-subtitle" role="status">Checking for an earlier request...</p> : null}
          {loadFailed ? <p role="alert">We couldn't check for an earlier request. Please reload, or email support.</p> : null}
          <button type="button" className="secondary-button" onClick={onOpen}>{requestLabel ? "See your request" : "Open Kids & Community"}</button>
        </>
      )}
    </section>
  );
}
