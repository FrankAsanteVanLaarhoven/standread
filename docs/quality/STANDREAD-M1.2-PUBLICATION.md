# M1.2 publication controls

Scope: publish the reviewed renderer for GitHub review, without a hosted deployment or merge. Gameplay source remains exactly as reviewed at `69a3abc115d1ae079487ea24bb2b46f991de513e`.

## Exact deployment exclusion

The repository-root `vercel.json` sets only:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "git": {
    "deploymentEnabled": {
      "codex/standread-m1-renderer": false
    }
  }
}
```

Previous value: absent, therefore default `true`. New value: `false` for the exact M1.2 branch. No wildcard or enabled rule overlaps it. Main, the M1.1 branch and every unspecified branch retain their existing default behavior. No dashboard/project-wide deployment setting, protection, environment variable or production branch is changed.

This is the documented Git trigger exclusion, not an ignored-build command: https://vercel.com/docs/project-configuration/git-configuration . The official schema was retrieved from https://openapi.vercel.sh/vercel.json . The Git section and exact single-branch map were validated locally. The full published schema contains unrelated experimental function properties with a numeric exclusiveMinimum despite a draft-04 declaration; those unrelated schema portions were not used to weaken validation of the Git configuration.

Project identity verified read-only: `nq-fin-ui`, `prj_cClhHMoNAYgzVvjQN9dbzUaLZD0x`, repository `FrankAsanteVanLaarhoven/standread`, repository-root configuration, production branch `main`. Before publication there were nine deployment records. Record verification after push in the publication evidence report; the configuration check alone is not represented as proof of the eventual integration outcome.

Rollback: remove this branch entry or revert the publication-control commit through review. That restores automatic deployment for M1.2, so do not execute rollback without separate deployment authorization. Main and project-wide deployment protection must stay unchanged.

## CI corrections

The existing synthetic authentication compatibility test reads `a677b55810769fe88fab84dc279246a8b32a834a:lib/auth.ts`. The sole checkout now uses `fetch-depth: 0` so that gate has its historical source. Workflow token permission remains `contents: read`; authentication tests and production session semantics are unchanged.

The workflow additionally runs existing renderer/Pass mutations and the responsive training browser suite. No gameplay, authentication, package, payment, backend or Preview credential changes are introduced by this publication increment.

Final local checks: 247 tests; TypeScript; ESLint; 3 renderer, 4 Pass and 4 core mutations; whitespace. Production build/browser/independent review evidence for unchanged gameplay remains in the M1.2 and Pass-remediation records. Remote CI must be checked on the final pushed SHA; local legacy test success alone is insufficient.

The feed/crawler implementation is isolated on a different local branch and is excluded from this PR.
