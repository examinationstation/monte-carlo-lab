# Personal-information scan: current tree and full git history

Values are never written here. Redacted form: first 4 characters then an ellipsis. The Windows username is written as `<user>`.

## Method

- Read-only. Scanned all 886 tracked files with `git grep -n -I -i` (and `grep -a` over tracked binaries), the uncommitted `docs/GOAL.md` diff, and the full patch text of all 28 commits on all refs (`git log --all -p`, about 113k lines).
- Patterns: owner name parts (first and last), email addresses, gmail, the Windows username, `C:\Users`, `/c/Users`, `AppData`, the machine name, note-vault paths, phone numbers, IP addresses, street and school words.
- Metadata: author and committer name and email for every commit, full commit messages, `git tag -l`, `git notes list`, branches, remotes.

## Summary

| Class | Count | Where |
|---|---|---|
| MUST FIX | 1 value, 2 commits | commit metadata only (author email) |
| LOW | 0 | none |
| OK | 3 items | see below |

No personal data was found in any current tracked file, in any file's history, in commit messages, tags or notes.

## Findings by category

| Category | Current tree | History (file content) | Metadata |
|---|---|---|---|
| Real name (first or last) | none | none | none in name fields (author name is the handle); appears only inside the email below |
| Personal email | none | none | 2 commits (MUST FIX) |
| Windows username `<user>`, home paths | none | none | none |
| Machine name | none | none | none |
| Phone, street address, school | none | none | none |
| Vault paths | none (docs say `<Obsidian vault>`) | none | none |
| IP addresses | only 127.0.0.1 (ignored) | same | none |

Details of the OK items:

- `AppData` / `%LOCALAPPDATA%\Programs\Python\Python312\python.exe`: in `README.md`, `docs/CLARIFICATIONS.md`, `docs/TROUBLESHOOTING.md`, `scripts/dev.ps1`, `scripts/doctor.ps1` (about 7 lines). These use the environment variable, not a username. OK.
- `docs/audit/a1-backend-api-data.md:14` and `docs/verify/final.md:116-117` mention `C:\Users` and "first name" only as a description of an earlier scrub (the earlier cleanup already replaced the real values with `<user home>` and similar placeholders). No real value present. OK.
- Public handle `examinationstation` (author, committer, remote URL, noreply email): intentional. OK.
- Co-Authored-By lines use `noreply@anthropic.com`. OK.
- `.claude/`, `backend/.venv/`, caches are git-ignored and not in history (not scanned for content; ignored files are not published).

## Commit metadata

Authors/committers: all 28 commits use the handle `examinationstation`. 26 use the `*@users.noreply.github.com` address for author and committer. Two do not:

| Commit | Role | Detail |
|---|---|---|
| `b1db55a` (Merge pull request #2, wave14-appeal-revamp) | author email | a personal gmail address; committer is GitHub `noreply@github.com` |
| `fb30de2` (Merge pull request #1, wave13-design-system) | author email | same personal gmail address; committer GitHub |

Both are the two GitHub merge commits (made through the web UI, which used the account's primary email). No tags, no notes. Branches: `main`, `release-v1` (current), `origin/main`. Both commits are already on `origin/main` (and `b1db55a` is the current HEAD), so the address is already on the remote.

Suggested fix (MUST FIX):

1. Rewrite history with `git filter-repo --mailmap` mapping the gmail address to `examinationstation <examinationstation@users.noreply.github.com>` (author only; committer is already GitHub). This changes both merge hashes and all descendants, so it needs a force-push to a fresh or reset remote.
2. Because the repo is public-bound, safest is to do it before first making it public, then confirm with `git log --all --format='%ae %ce' | sort -u`. If the remote was ever public or forked, consider the address exposed and also set GitHub Settings > Emails to "Keep my email address private" and "Block command line pushes that expose my email" so future web merges use the noreply address.
3. Alternative that avoids rewriting: publish a fresh single-commit or squashed history (orphan branch) as the public repo.

## Conclusion

The working tree and file history are clean of personal information. The only issue is the personal gmail address in the author field of two merge commits (`fb30de2`, `b1db55a`). Fix it with a mailmap history rewrite (or a squashed fresh history) and the GitHub email-privacy settings before making the repo public.
