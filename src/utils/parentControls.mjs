// #61 (Nov 29 2026): Parent Center says plainly which controls work today, which are only
// guidance, and which are not built yet. Keep this list honest: change a status only when the
// app really does the thing.
export const PARENT_CONTROL_STATUS = Object.freeze({
  works: "Works now",
  guidance: "Guidance only",
  planned: "Not built yet",
});

export const PARENT_CONTROLS = Object.freeze([
  { key: "private-details", status: "works", title: "Private details hidden", body: "Emails, phone numbers, street addresses, school names and children's names are hidden in public Community views." },
  { key: "post-review", status: "works", title: "Community posts reviewed", body: "Other members see a post only after the Code 3 TCG team approves it. A post that seems to share private or child details stays private to its author." },
  { key: "spark-review", status: "works", title: "Spark requests stay private", body: "A request to The Spark is never shown to other members." },
  { key: "workspace", status: "works", title: "Family workspace", body: "A family workspace keeps its collection apart from your other workspaces." },
  { key: "trades", status: "guidance", title: "Trade approval", body: "A checklist to go through together. The app doesn't hold or block a trade." },
  { key: "purchases", status: "guidance", title: "Purchase pause", body: "A reminder to check budget and fair price before buying. The app has no checkout to pause." },
  { key: "kid-profiles", status: "planned", title: "Kid profiles and parent sign-off", body: "Separate kid profiles, and parents approving what a kid does in the app, aren't built yet. Nothing here creates a child account." },
  { key: "trusted-adults", status: "planned", title: "Trusted adults", body: "Letting another adult help approve isn't built yet. Nothing here gives anyone access." },
]);

export function parentControlsByStatus(status) {
  return PARENT_CONTROLS.filter((control) => control.status === status);
}
