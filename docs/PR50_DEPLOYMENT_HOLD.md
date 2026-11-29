# PR #50 production deployment hold

Owner instruction, November 29, 2026: update and test the feature branch. Do not
merge PR #50, deploy or promote production, apply production database/function
changes, or create another paid Supabase branch without new approval.

## Verified controls

- PR #50 is draft. Earlier merge authorization in the PR history is superseded.
- `vercel.json` sets `git.deploymentEnabled.main` to `false`; feature previews
  remain enabled. This repository guard takes effect for main when that config
  reaches main. It does not block manual CLI deployments or promotions.
- Vercel `code3-tcg` Production has **Auto-Assign Custom Production Domains off**
  (saved, verified November 29). Its UI requires manual promotion. Preserve this
  setting and the existing live domain assignments; do not pause the project.
- Supabase parent `gxsfququorfczvhrkudl` has **Deploy to production off** and
  **Automatic branching off** (saved, verified November 29). Pushing the feature
  branch must not provision a paid database branch.
- The Supabase branch inventory contains only the original main branch. The
  previously approved temporary Auth test branch has been deleted.

These controls are a release hold, not an access-control boundary against an
administrator issuing a manual deployment. No manual production action is
authorized by this document. The Vercel branch setting is documented at
https://vercel.com/docs/project-configuration/git-configuration#gitdeploymentenabled.

## Candidate evidence

Use the exact head commit, CI run links and automatic Vercel preview recorded in
PR #50. A green result from an older commit does not certify a new candidate.
Fresh migration replay must include the complete current directory (95 files at
the November 29 main reconciliation), with inactive scheduled jobs, private RLS
and a second no-op CLI migration run. No migration-history repair is allowed.

The real hosted Auth/browser result belongs to commit
`7c232c0423d44c2df39bed67465d05cb6596adbf`. The data-less branch
`pr50-native-acceptance-20261128` (`sboyvymbuxvqstpqzzdf`) completed native setup
and real Auth/preferences/warehouse checks at 390px and 1440px, and was deleted
November 29 at 03:30:37 UTC. This is historical evidence, not a new hosted run on
the reconciled head. Social OAuth and email delivery were not tested. No new
paid branch is approved by the current instruction.

## Before any separately approved release

1. Recheck latest main, exact candidate CI and preview, and review any drift.
2. Obtain explicit approval to merge; keep the deployment holds in place. A
   merge approval alone does not authorize production migrations or publishing.
3. Prepare a production-specific migration/function plan from the actual stored
   history. Compare existing tables, grants and RLS; take the required backup and
   verify restoration readiness. Do not replay the fresh-branch baseline over
   existing production data or use migration repair as a shortcut.
4. Obtain approval for the exact database/functions and staged frontend release.
   Keep source intake disconnected, jobs inactive and alerts unsent. Verify API
   compatibility before exposing the frontend. Preferences and warehouse
   functions are not currently certified as deployed to production.
5. Verify the staged production build and rollback target, then obtain explicit
   publication/promotion approval. Keep automatic domain assignment off unless
   enabling it is separately approved. Frontend rollback does not roll back SQL;
   prefer reviewed forward fixes rather than destructive schema reversal.

Until these approvals, leave the current live deployment, production database,
Edge Function versions, environment variables and integration settings unchanged.
