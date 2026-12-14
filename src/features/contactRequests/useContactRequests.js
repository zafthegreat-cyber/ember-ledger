import { useCallback, useEffect, useRef } from "react";
import { contactRequestsService } from "../../services/contactRequestsService.js";
import { EMPTY_CONTACT_REQUESTS } from "../../utils/contactRequests.mjs";

// Loads the signed-in family's own Spark request and, for admins, the request inbox.
// Both stay in memory: other families' details are never written to device storage.
export function useContactRequests({ userId = "", familyScreen = "", isAdmin = false, inboxOpen = false, setRequests }) {
  const ownerRef = useRef(userId);
  useEffect(() => { ownerRef.current = userId; }, [userId]);

  // Every change names the account it belongs to, so a late answer cannot land on the next one.
  const change = useCallback((ownerId, updates) => {
    if (ownerRef.current !== ownerId) return;
    setRequests((current) => {
      const base = current.ownerId === ownerId ? current : { ...EMPTY_CONTACT_REQUESTS, ownerId };
      return { ...base, ...(typeof updates === "function" ? updates(base) : updates) };
    });
  }, [setRequests]);

  useEffect(() => {
    if (!userId) { setRequests(EMPTY_CONTACT_REQUESTS); return undefined; }
    if (!familyScreen) return undefined;
    let active = true;
    void contactRequestsService.loadMySparkRequest().then((result) => {
      if (active && result.ok) change(userId, { mine: result.data });
    });
    return () => { active = false; };
  }, [userId, familyScreen, change, setRequests]);

  const refreshInbox = useCallback(async () => {
    if (!userId || !isAdmin) return;
    change(userId, { inboxStatus: "loading", inboxError: "" });
    const result = await contactRequestsService.loadInbox();
    if (result.ok) change(userId, { inbox: { spark: result.data?.spark || [], sponsor: result.data?.sponsor || [] }, inboxStatus: "ready", inboxError: "" });
    else change(userId, { inboxStatus: "error", inboxError: result.message || "Requests could not be loaded. Check your connection, then try again." });
  }, [userId, isAdmin, change]);

  // Once when an admin signs in, and again each time they open Admin.
  const loadedForRef = useRef("");
  useEffect(() => {
    if (!isAdmin) { loadedForRef.current = ""; return; }
    if (!inboxOpen && loadedForRef.current === userId) return;
    loadedForRef.current = userId;
    void refreshInbox();
  }, [refreshInbox, inboxOpen, isAdmin, userId]);
  useEffect(() => {
    if (userId && !isAdmin) change(userId, { inbox: null, inboxStatus: "idle", inboxError: "" });
  }, [userId, isAdmin, change]);

  const reviewRequest = useCallback(async (kind, id, updates) => {
    const result = await contactRequestsService.review(kind, id, updates);
    if (result.ok) change(userId, ({ inbox }) => ({ inbox: inbox && { ...inbox, [kind]: inbox[kind].map((entry) => (entry.id === id ? result.data : entry)) } }));
    return result;
  }, [userId, change]);

  const removeRequest = useCallback(async (kind, id) => {
    const result = await contactRequestsService.remove(kind, id);
    if (result.ok) change(userId, ({ inbox }) => ({ inbox: inbox && { ...inbox, [kind]: inbox[kind].filter((entry) => entry.id !== id) } }));
    return result;
  }, [userId, change]);

  const sendSparkRequest = useCallback(async (form) => {
    const result = await contactRequestsService.sendSparkRequest(form);
    if (result.ok) change(userId, { mine: result.data });
    return result;
  }, [userId, change]);

  return { refreshInbox, reviewRequest, removeRequest, sendSparkRequest, sendSponsorInterest: contactRequestsService.sendSponsorInterest };
}
