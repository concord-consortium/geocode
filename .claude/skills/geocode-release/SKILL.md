---
name: geocode-release
description: Use when preparing or finishing a GeoCode release - choosing the version, writing release notes, creating the version PR, tagging, running the Release workflow to update production, publishing the GitHub release, or announcing it. Invoke with a phase name and version to resume.
---

# GeoCode Release

## Overview

Interactive workflow for a GeoCode release. Stories are tested on the `master` branch deploy before
the release starts, so the release itself is short: bump the version, tag it, point production at the
tagged build, and record it in GitHub, Jira and Slack.

`{version}` below is the bare number (`3.4.0`). The git tag, the S3 folder and the Release workflow's
input all carry a `v` prefix (`v3.4.0`).

## Quick Reference

| Phase | Command | What it does |
|-------|---------|--------------|
| 1 | `/geocode-release` | Prepare: workspace, version number, Jira version |
| 2 | `/geocode-release notes` | Write the release notes, set Fix Versions |
| 3 | `/geocode-release pr` | Create the version PR |
| 4 | `/geocode-release tag` | Tag the merge commit (CI deploys `version/v{version}/`) |
| 5 | `/geocode-release deploy {version}` | Check the tagged build, then update production |
| 6 | `/geocode-release finish {version}` | GitHub release, Slack, Jira, checklist |

When invoked without a phase, list the six phases in a sentence each and ask whether to start.
When invoked with a phase, first establish where things stand (see [Resuming](#resuming)).

## Where things are

| Thing | Value |
|-------|-------|
| Default branch | `master` |
| CI workflow | `ci.yml` ("Continuous Integration"); its `S3 Deploy` job publishes every branch and tag |
| Release workflow | `release.yml` ("Release"), input `version` = the tag, e.g. `v3.4.0` |
| Tagged build | `https://models-resources.concord.org/geocode-app/version/v{version}/index.html` |
| Production | `https://geocode-app.concord.org/` and `https://models-resources.concord.org/geocode-app/` |
| Report item | `https://models-resources.concord.org/geocode-app/report-item/index.html` |
| Master build | `https://models-resources.concord.org/geocode-app/branch/master/` |
| Jira | site `concord-consortium.atlassian.net`, project `GEOCODE` |
| Announcements | Slack `#releases` |

Use `index.html` in tagged-build URLs: `geocode-app.concord.org/version/v{version}/` without it
returns 404.

## Approval Gates

Every action below changes something other people see or depend on. For each one:

1. **Show** exactly what will happen: the full command, the Jira issues and fields, or the full
   text of the message, PR body or release notes.
2. **Wait** for the user's approval.
3. **Do it**, then **read the result back** and report it.

An approval covers only the actions it names. Approving the tag push does not approve the
production deploy, and "go ahead with everything" early in the session does not lift later gates.

| Action | Phase | Read back with |
|--------|-------|----------------|
| `git push` of the version branch, `gh pr create` | 3 | `gh pr view --json url,title` |
| Tag push | 4 | `git ls-remote --tags origin 'v{version}^{}'` |
| Release workflow dispatch | 5, Rollback | [Dispatch, watch, verify](#dispatch-watch-verify) |
| `gh release create` | 6 | `gh release view v{version} --json url,isDraft,isPrerelease` |
| Jira edits (Fix Versions, status, sprint) | 1, 2, 6 | re-fetch the changed fields |
| Slack posts outside the developer's self-DM | 5, 6 | the posted message's `ts` |

**Not gated:** reads, builds, local commits and tags, and previews posted to the developer's own
Slack self-DM.

## Phase 1: Prepare

**Goal:** a clean, current `master`, an agreed version number, and a Jira version to release.

1. **Check the workspace.** Run `git status`. If files are modified or staged, ask whether to
   stash, commit or discard them. Untracked files can stay.

2. **Update master:** `git checkout master`, `git pull`, then `npm ci` if `package-lock.json`
   changed.

3. **Show the context:** the last three releases with their dates (`gh release list -L 3`), the
   version in `package.json`, and how much has merged since the last tag
   (`git log v{previous}..HEAD --oneline | wc -l`).

4. **Propose the version.** Plain semver: patch for bug fixes only, minor when users get something
   new, major for a breaking change. Judge by what users can see. Dependency updates, error
   reporting and build changes alone don't make a release minor, but a large batch of them
   alongside features does. Confirm the number with the user.

5. **Check the Jira version.** The Atlassian MCP tools can't create, rename, date or release a
   version, so anything to change here is for the user to do in Jira (GEOCODE → Releases).
   - Search `project = GEOCODE AND fixVersion = "{version}" ORDER BY key` for the issues already
     on the version. A version with no issues doesn't show up in JQL, so an empty result doesn't
     mean the version is missing: ask the user to look.
   - If the version exists under a different number than the one agreed in step 4, ask the user to
     rename it.
   - Agree a release date (default today). It goes in the GitHub release title and the Jira
     version.

6. **Find the release tracking issue:** `project = GEOCODE AND issuetype = Release AND
   fixVersion = "{version}"`. Note its key as `{release-key}`; the version commit and PR title
   carry it. If its summary names an old version number, or it isn't in the active sprint or In
   Progress, offer to fix that (gated Jira edits). If there is none, say so and carry on without a
   key; don't create one.

## Phase 2: Release Notes

**Goal:** release notes the user has approved item by item, and Fix Versions that match them.

1. **List what merged since the last release.** Both merge commits and squash merges:
   ```bash
   git log v{previous}..HEAD --oneline | grep -E '\(#[0-9]+\)|Merge pull request #[0-9]+'
   ```
   For each PR: `gh pr view <number> --json number,title,headRefName,body`.

2. **Match PRs to Jira issues by `GEOCODE-NNN`.** Look in the branch name first, then the PR
   title, then the commit subjects (the convention is a trailing `[GEOCODE-NNN]`). Be careful
   with keys in a PR body: they often name related work, not the PR's own story. One PR can carry
   several stories, and one story several PRs.

3. **Add the issues already on the fix version** (Phase 1, step 5) that no PR matched. The
   candidate list is the union. Have a subagent fetch summary, issue type and status for all of
   them and report only those fields, since Jira responses are large.

4. **Walk through the items one at a time.** Don't batch them and don't ask for approval of the
   whole list. Text written in the same turn as an `AskUserQuestion` call isn't shown, so put each
   item's details in the `preview` of every option:
   ```
   Item 3/27: GEOCODE-181 (Bug) — Jira: Done

   | Source        | Title          |
   |---------------|----------------|
   | AI suggestion | {ai_title}     |
   | Jira          | {jira_summary} |
   | PR            | {pr_title}     |

   PR #473. {one or two lines: what a user would see, anything that bears on the section}
   ```
   Strip Jira keys from PR titles. If the issue isn't Done, add ⚠️ and its status to the first line.

   **Section question:** "Item N/M: GEOCODE-NNN ({type}) — which section?" with options Features /
   Bug Fixes / Under the Hood / Exclude, the recommended one first. Recommend from what users will
   see, not from the issue type alone:
   - New or changed behavior a user would notice → **Features**.
   - Something that was broken in a released version → **Bug Fixes**.
   - A fix to something no release has shipped → **Exclude**. Users never saw the bug. (A problem
     introduced by a dependency update after the last tag is the usual case.)
   - Dependency updates, performance work, error reporting, and build or CI changes → **Under the
     Hood** when they affect the shipped app, otherwise **Exclude**.
   - Docs, agent notes and planning documents → **Exclude**.

   **If included, a Title question:** options in this order: AI suggestion, Jira, PR, each with
   its full title as the option `description`. The user types their own in "Other". Titles are
   short and say what a user gets.

   **If excluded, a Fix Version question:** "Should GEOCODE-NNN's Fix Version be this release?"
   Recommend Yes when the work is complete in this release even though it isn't in the notes, No
   when more work will follow or it shipped earlier.

   After each item, confirm it in one line: `✓ GEOCODE-181 → Bug Fixes: "…"`.

5. **PRs with no Jira key:** show the PR title, recommend Exclude for docs and maintenance, and
   offer Under the Hood.

6. **Assemble the notes:**
   ```markdown
   ### ✨ Features & Improvements:
   - **GEOCODE-153:** Title here

   ### 🐞 Bug Fixes:
   - **GEOCODE-181:** Title here

   ### 🛠️ Under the Hood:
   - **GEOCODE-180:** Title here
   ```
   Order items by numeric key within each section, include only sections that have items, and give
   an item with no key the form `- **Title**`.

7. **Show the full notes for approval** as a markdown code block and end the turn with a plain
   question, not `AskUserQuestion` (the notes are too long for a preview). In the same message,
   list the Jira edits step 8 will make, so one reply can approve both. Expect edits: this is
   where the user reads the notes as a whole.

   Save the approved notes to a file outside the repository (the session's temp directory), for
   Phases 3 and 6. A release can span sessions, so tell the user where it is.

8. **Set Fix Versions** (gated) on every issue the user said yes to, and remove it from any they
   said no to. Delegate the edits to a subagent that reports only the success count and the keys
   that failed.

9. **Check from the Jira side.** Re-run `project = GEOCODE AND fixVersion = "{version}" ORDER BY
   key` with status and assignee, and show:
   - **Issues that aren't Done**, grouped by status. This is the release's real gate: the team
     tests each story on the master build before it is marked Done. For each one, ask whether to
     wait for it, release anyway, or move it out of the version.
   - **Issues on the version with no merged PR** that the walkthrough didn't already settle.

## Phase 3: Version PR

**Goal:** a merged PR that changes only the version number.

1. **Create the branch** from current `master`: `git checkout -b update-to-{version}`. Never
   commit to `master` directly.

2. **Set the version** with npm, which updates `package.json` and `package-lock.json` together:
   ```bash
   npm version --no-git-tag-version {version}
   ```
   Don't edit the files by hand, and don't drop `--no-git-tag-version`: the tag belongs on the
   merge commit (Phase 4), not on this branch.

3. **Build and test:** `npm run build` (lint, production build, ES2022 bundle-syntax check) and
   `npm test`. Stop if either fails. The tag's CI run builds the same way, so a failure here would
   fail the deploy. Don't commit `dist/`.

4. **Check the diff** is only the version lines in the two files: `git diff --stat`.

5. **Commit:** subject `Update version to {version} [{release-key}]`. Show the message first if
   the user's instructions ask for that.

6. **Push and create the PR** (gated; show the branch, the title and the full body, and get one
   approval for both). Title: the commit subject. Body: the approved release notes. Write the body
   to a file and pass it with `--body-file`.

7. **Tell the user** the PR's URL and that Phase 4 follows the merge. The PR's CI run includes
   Cypress; if a job stalls with no steps run, check `https://www.githubstatus.com` before
   suspecting the change. Don't merge the PR yourself.

## Phase 4: Tag

**Goal:** an annotated `v{version}` tag on the version PR's merge commit, built and deployed.

**Prerequisite:** the version PR is merged (`gh pr view <number> --json state,mergeCommit`).

1. **Update master:** `git checkout master`, `git pull`.

2. **Confirm what you're tagging:**
   ```bash
   git log --oneline -3
   node -p "require('./package.json').version"    # must print {version}
   ```
   `HEAD` should be the version PR's merge commit. If other PRs merged after it, tell the user and
   ask whether the tag goes on `HEAD` (their changes ship, and the notes may need them) or on the
   version merge commit.

3. **Create the tag locally and check it:**
   ```bash
   git tag -a v{version} -m "Version v{version}"
   git log -1 --format='%h %s' v{version}
   ```

4. **Push the tag** (gated; show the tag, its commit and the command):
   ```bash
   git push origin v{version}
   git ls-remote --tags origin 'v{version}^{}'    # must match: git rev-list -n1 v{version}
   ```

5. **Watch the tag's CI run.** It can take a few seconds to appear:
   ```bash
   gh run list --workflow ci.yml --branch v{version} --json databaseId,headSha,status,createdAt
   gh run watch <id> --exit-status
   ```
   What matters is the `S3 Deploy` job, which needs only the Jest job. If the run fails, look at
   which job failed (`gh run view <id> --json jobs --jq '.jobs[] | "\(.name)\t\(.conclusion)"'`):
   a Cypress failure with a successful `S3 Deploy` still deployed the build, but show the user the
   failure before going on. If `S3 Deploy` failed, stop and show `gh run view <id> --log-failed`.

6. **Confirm the tagged build is served:**
   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' \
     https://models-resources.concord.org/geocode-app/version/v{version}/index.html      # 200
   curl -s -o /dev/null -w '%{http_code}\n' \
     https://models-resources.concord.org/geocode-app/version/v{version}/index-top.html  # 200
   ```
   The Release workflow copies `index-top.html`, so it fails if this isn't there yet.

## Phase 5: Deploy

**Goal:** production serves the tagged build.

1. **Smoke-check the tagged build.** This is the only look anyone gets at the exact build that
   production will serve. Open
   `https://models-resources.concord.org/geocode-app/version/v{version}/index.html` with each of
   `?unit=Tephra`, `?unit=Seismic` and `?unit=LavaCoder`, with browser tools if they're available
   and otherwise by asking the user. For each: the page loads, the blocks and the map appear, the
   starter program runs, and the console shows no errors. Leave LavaCoder on its default Terrain
   map type; Terrain with Labels uses metered imagery. Report what was checked and what wasn't.

2. **Checkpoint: release now, or pause for team testing?** Ask the user. Recommend pausing when
   the release is large or carries risky changes (a major dependency upgrade, changes to how
   activities load or save), and releasing now when it is a few already-tested stories.

   **If pausing:** give the user the tagged build's URL and draft a short message asking the team
   to test it (gated if Claude posts it; follow [Slack Posts](#slack-posts)). Then stop. Resume
   with `/geocode-release deploy {version}` once testing is done.

   **If testing finds a problem:** production hasn't changed, so nothing needs undoing. Once the
   fix is merged to `master`, release it as the next patch version, starting again from Phase 1
   and folding this version's notes into the new one. Leave the `v{version}` tag in place, move
   its Jira issues to the new version, and never publish a GitHub release for it.

3. **Update production** (gated): [dispatch, watch and verify](#dispatch-watch-verify)
   `release.yml` with `version=v{version}`.

4. **Check production in a browser:** load `https://geocode-app.concord.org/?unit=LavaCoder` and
   confirm it comes up. If the user knows an Activity Player activity that embeds GeoCode, ask
   them to open it too, since that is how students reach it.

## Phase 6: Finish

Do these only after Phase 5 has verified that production serves `v{version}`.

1. **Publish the GitHub release** (gated). Title in the established form, with the release date
   agreed in Phase 1:
   ```bash
   gh release create v{version} --title "Version {version} - released {Month D, YYYY}" \
     --notes-file <notes file from Phase 2>
   gh release view v{version} --json url,isDraft,isPrerelease
   gh release list -L 1          # v{version} should be marked Latest
   ```

2. **Announce in `#releases`** (gated), following [Slack Posts](#slack-posts):
   ```markdown
   GeoCode v{version} was just released.

   It is available at https://geocode-app.concord.org/ and https://geocode-app.concord.org/version/v{version}/index.html

   ### ✨ Features & Improvements:
   - **[GEOCODE-153](https://concord-consortium.atlassian.net/browse/GEOCODE-153):** Title here

   ### 🐞 Bug Fixes:
   - **[GEOCODE-181](https://concord-consortium.atlassian.net/browse/GEOCODE-181):** Title here

   Release notes: {GitHub release URL}

   cc: {people}
   ```
   - Same items, titles and order as the GitHub release.
   - Every item starts with `- `, and every Jira key is a link. A bare key makes the Jira bot post
     a card for each item.
   - For the cc line, find the previous release's post in `#releases` (search "GeoCode v"), list
     who it cc'd, and ask the user who to cc this time.

3. **Check for unfinished issues:** `project = GEOCODE AND fixVersion = "{version}" AND
   statusCategory != Done ORDER BY key`. The release tracking issue is expected here. Show
   anything else and ask whether to move it to another version (gated) or leave it.

4. **Mark the Jira version released.** The user does this in Jira (GEOCODE → Releases →
   `{version}` → Release) with the agreed date. Then move `{release-key}` to Done (gated).

5. **Go through Done when**, reporting each item's status.

### Done when

- [ ] Both production URLs and the report item serve `version/v{version}/` (re-run the curl check)
- [ ] Rollbar's Deploys list shows the tag's commit for `production`
- [ ] The GitHub release `v{version}` is published, not a draft or pre-release, and marked Latest
- [ ] The `#releases` post is up
- [ ] The Jira version is marked Released and `{release-key}` is Done
- [ ] Unfinished issues on the version were reviewed with the user
- [ ] Local `master` is current and the `update-to-{version}` branch is deleted, locally and on
      the remote if GitHub didn't delete it on merge (ask before deleting the remote branch)

## Dispatch, Watch, Verify

`gh workflow run` returns before the new run exists, so `gh run list --limit 1` can return the
previous run and report a false success. Pick the run created after the dispatch:

```bash
date -u +%Y-%m-%dT%H:%M:%SZ          # note this as <dispatched>
gh workflow run release.yml -f version=v{version}
gh run list --workflow release.yml --event workflow_dispatch --json databaseId,createdAt \
  --jq '.[] | select(.createdAt >= "<dispatched>") | .databaseId'
gh run watch <id> --exit-status
```

If no id appears yet, re-run the `gh run list`. If more than one appears, stop and ask. A non-zero
exit from the watch means a job failed: show the user `gh run view <id> --log-failed`.

**Verify what is served.** A successful run isn't proof the pages changed:

```bash
for u in https://geocode-app.concord.org/ \
         https://models-resources.concord.org/geocode-app/ \
         https://models-resources.concord.org/geocode-app/report-item/index.html; do
  printf '%s  ' "$u"
  curl -s "$u" | grep -oE 'version/[^/"]+/' | sort -u | tr '\n' ' '
  echo
done
```

Each line must show `version/v{version}/` and nothing else. The pages are served with
`cache-control: no-cache`, so the change shows as soon as the run finishes.

**Verify the Rollbar deploy.** The workflow's `rollbar-deploy` job records the release in Rollbar
and fails if Rollbar didn't confirm it, so the watch covers it. The deploy's revision is the tag's
commit (`gh api repos/concord-consortium/geocode/commits/v{version} --jq .sha`). Confirm it with
the Rollbar MCP server's deployments tool if it's available, and otherwise ask the user to look at
the GeoCode project's Deploys page. If only `rollbar-deploy` failed, production has still been
updated, so don't redeploy; the usual cause is a missing or expired `ROLLBAR_ACCESS_TOKEN`
repository secret.

## Rollback

Production is two files copied from a tagged build, so restoring the previous release is the same
dispatch with the previous tag:

```bash
gh workflow run release.yml -f version=v{previous}
```

It is gated like any other dispatch, and verified the same way. It also records a `production`
deploy of the old commit in Rollbar, which is accurate. Afterwards, tell the team in `#releases`
(gated), and if the GitHub release for `v{version}` was already published, ask the user whether to
mark it as a pre-release or delete it.

## Slack Posts

Every message to a channel or to anyone but the developer goes through these steps:

1. **Find the developer's self-DM:** `mcp__slack__channels_me` with `channel_types: "im"`.
2. **Post the exact message there** with `mcp__slack__conversations_add_message`
   (`content_type: text/markdown`). This isn't gated. The preview renders as the channel will,
   which shows collapsed bullets and broken links before anyone else sees them.
3. **Ask the user to check the preview** and approve posting it. Claude can't edit or delete a
   message once it's posted, so any fix happens here.
4. **Post the same text to the channel** and report the message's `ts`.

If the Slack tools aren't available, show the user the text and ask them to post it.

## Resuming

A release can span days and sessions. When invoked with a phase, or when unsure how far a release
got, check before acting and continue from the first thing that isn't done:

```bash
node -p "require('./package.json').version"                # on master: is the version PR merged?
git ls-remote --tags origin 'v{version}^{}'                # is the tag pushed?
curl -s -o /dev/null -w '%{http_code}\n' \
  https://models-resources.concord.org/geocode-app/version/v{version}/index.html   # is it built?
curl -s https://geocode-app.concord.org/ | grep -oE 'version/[^/"]+/' | sort -u    # production?
gh release view v{version} --json url,isDraft              # is the GitHub release published?
```

If the release notes file from Phase 2 is gone, rebuild the notes from the version PR's body.

## Common Mistakes

| Mistake | What to do instead |
|---------|--------------------|
| Running `npm version {version}` without `--no-git-tag-version` | It tags the branch commit. Delete the local tag and tag the merge commit in Phase 4. |
| Passing `3.4.0` to the Release workflow | The input is the tag, `v3.4.0`. Without the `v` the copy fails: there's no such folder. |
| Dispatching the Release workflow right after the tag push | Wait for the tag's `S3 Deploy` job and a 200 on `index-top.html`. |
| Publishing the GitHub release at tag time | Publish it after production is verified, so a published release is always a live one. |
| Treating "the run succeeded" as "production changed" | Run the curl check. |
| Posting bare `GEOCODE-NNN` keys to Slack | Link every key. |
| Asking the user to approve all the release notes items at once | One item at a time, then the assembled notes as a whole. |
| Testing LavaCoder in Terrain with Labels | Stay in Terrain; the other map type is metered. |
