// Provider retry guidance (tracker #94, Nov 29 2026): when a price service says to wait,
// say how long, in plain words. Nothing here retries or calls a provider on its own.
export function retryGuidance(error = {}) {
  const seconds = Math.ceil(Number(error?.retryAfterSeconds) || 0);
  if (seconds > 0) {
    if (seconds < 90) return ` Try again in about ${seconds} second${seconds === 1 ? "" : "s"}.`;
    const minutes = Math.ceil(seconds / 60);
    return ` Try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`;
  }
  if (Number(error?.status) === 429) return " The price service has had too many checks. Wait a minute before trying again.";
  return "";
}
