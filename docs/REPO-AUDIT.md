# Repo hygiene audit (read-only)

Run on 3 Dec 2026 at about 01:35 WIB by ab-program. It gates making the repository public.

- **Scope:** every branch (`main`, `program`, `bots`, `web`), the full history (195 commits, `git log -p --all`), and what is on disk in all four worktrees.
- **Remotes:** none.
- **Nothing was rewritten or deleted.**
- **Reproduce:** `python3 program/scripts/repo_audit.py <repo path>`. It prints only commit, path, pattern and a fingerprint, never a matched value.

## Verdict

**No secret is in the history of any branch.** Nothing needs rewriting. There is one privacy decision for Tama (commit author email, below), plus small recommendations.

## Findings

| # | Check | Result | Where |
|---|---|---|---|
| 1 | API keys in URLs (`api-key=`) | **clean.** Only test placeholders: `x`, `0000…`, `abc1…`. The real Helius key and URL (compared by value, not printed) appear in **no** commit | `bots/test/infra.test.ts` (commits `2c74634a`, `7018430c`) |
| 2 | Helius URLs | **clean.** Documentation of how the key is read from `~/.config/…`, never the key | `bots/README.md` (`d2a65631`) |
| 3 | Keypairs: 64-byte JSON arrays, 87–88-char base58 secrets, PEM private keys | **clean.** No JSON keypair, no PEM block. All 188 unique 87–88-char base58 strings are transaction signatures in explorer links or logs | docs, READMEs, `program/deployments/devnet.json` |
| 4 | Privy secrets (`privy_app_secret`, `sk_live/test`); the Privy test account's email and OTP | **clean** (the email and OTP were compared by value: not in history). The Privy **app id** is public by design | — |
| 5 | `.env` files | **clean.** Only `web/.env.example` and `bots/.env.example`, which hold names and comments, no values. The real `web/.env.local` and `bots/.env` are gitignored | `4dc2aa4`, `725add8` |
| 6 | `~/.config` paths with values | **clean.** Seven files name the paths (`~/.config/abhaya/...`) where keys live outside the repo; none contains a value | bots README, scripts, docs |
| 7 | Other generic secrets (`SECRET=`, `TOKEN=`, `PASSWORD=`, seed phrases) | **clean** | — |
| 8 | `CLAUDE.md`, `AGENTS.md`, `.claude/` | **never committed** on any branch. All four `.gitignore`s exclude them. On disk, `web/AGENTS.md` and `bots/.claude/` exist but are ignored | — |
| 9 | Large binaries: `.blend`, render caches, media, anything over 5 MB | **none.** The largest blob in history is 266 KB (`bots/fixtures/replay-2025-10-10.coinbase.json`). No blob is over 1 MB. The whole packed repo is 1.45 MB | — |
| 10 | Absolute home paths (`/Users/<name>/`) | **none** in history | — |
| 11 | **Commit author email** | **kept (owner's decision, 4 Dec 2026).** All commits carry the owner's personal email address as author and committer; the repo is public, and history is not rewritten | every commit |
| 12 | Email addresses in content | only a placeholder (`…@example.com`, `web/src/components/shell/AccountCluster.tsx`) and the font foundry's public contact in its licence (`web/src/fonts/OFL.txt`) | — |

## Ignored on disk (will not ship while `.gitignore` holds)

`web/.env.local` (server RPC URL, relay keypair path), `web/.next-*`, `web/.scratch/`, `web/.shots/`, `web/AGENTS.md`, `bots/.claude/`, `bots/logs/`, and the PM's `.pm-inbox` at the root.

## Recommendations (none blocking)

1. **Author email (finding 11).**
   - Keep it, or use a GitHub no-reply address for future commits: `git config user.email <id>+<user>@users.noreply.github.com`.
   - Changing past commits would rewrite history. Not done, and not proposed without Tama's decision.
2. **Ignore rules.** Add `*keypair*.json` and `*.pem` to the root `.gitignore`. Today only `bots/.gitignore` has the keypair rule; no keypair was ever committed.
3. **Before the first push:**
   - re-run `program/scripts/repo_audit.py` on the merged `main`;
   - check `git status --ignored` in each worktree;
   - the other worktrees still have uncommitted changes, which were not part of this scan.
