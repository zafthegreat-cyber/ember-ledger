import { useEffect, useState } from "react";

// #51 (Nov 29 2026): a start-up wait that runs long says so and offers a safe retry, instead of
// leaving a spinner and a disabled button on screen. `attempt` restarts the clock after a retry.
export const SLOW_WAIT_MS = 10000;

export function useSlowWait(active, { after = SLOW_WAIT_MS, attempt = 0 } = {}) {
  const [slowAttempt, setSlowAttempt] = useState(null);
  useEffect(() => {
    if (!active) return undefined;
    const timer = setTimeout(() => setSlowAttempt(attempt), after);
    return () => clearTimeout(timer);
  }, [active, after, attempt]);
  return Boolean(active) && slowAttempt === attempt;
}
