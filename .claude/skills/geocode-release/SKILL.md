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
     version. Ask whether production has to be updated by a particular date; a deadline decides
     what happens at the Phase 5 checkpoint if a story is still in review.

   Run every Jira search in this skill through a subagent that reports only the fields asked
   for (see [Jira searches](#jira-searches)). A direct search of a 30-issue version returns
   tens of thousands of tokens.

6. **Find the release tracking issue:** `project = GEOCODE AND issuetype = Release AND
   fixVersion = "{version}"`. Note its key as `{release-key}`; the version commit and PR title
   carry it. If its summary or description names an old version number, or it isn't in the active
   sprint or In Progress, offer to fix that (gated Jira edits). If there is none, say so and carry
   on without a key; don't create one.

   Two transitions on the release issue are named "In Progress", so asking for the status by
   name is refused as ambiguous. The refusal lists both transition ids; pass either one as the
   id, since both land in In Progress.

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
   candidate list is the union. Fetch summary, issue type, status and Fix Version for all of
   them (see [Jira searches](#jira-searches)).

4. **Walk through the items one at a time.** Don't ask for approval of the whole list. Each item
   is one `AskUserQuestion` call holding two questions, Section and Title. Text written in the
   same turn as the call isn't shown, and option previews aren't available, so everything the
   user needs goes in the question text and the option descriptions.

   Before writing an item's question, read enough of its PR to say what a user would see, and
   check anything the section depends on (for a bug, whether the released version has it:
   `git grep` or `git log` against `v{previous}`). Check the suggested title against the PR too.
   A title that misstates the change is easy to approve.

   **Section question:**
   ```
   Item 3/35: GEOCODE-NNN (Bug, Done, PR #NNN). {One or two sentences: what a user
   would see, and anything that bears on the section.} Which release notes section?
   ```
   Options are Features / Bug Fixes / Under the Hood / Exclude, the recommended one first, each
   with a one-line reason as its description. Name the PR's author when it isn't the user. If
   the issue isn't Done, or isn't on the fix version, say so at the start of the question with
   ⚠️, and say that including it adds it to the version. Recommend from what users will see, not
   from the issue type alone:
   - New or changed behavior a user would notice → **Features**.
   - Something that was broken in a released version → **Bug Fixes**.
   - A fix to something no release has shipped → **Exclude**. Users never saw the bug. (A problem
     introduced by a dependency update after the last tag is the usual case.)
   - Dependency updates, performance work, error reporting, and build or CI changes → **Under the
     Hood** when they affect the shipped app, otherwise **Exclude**.
   - Docs, agent notes and planning documents → **Exclude**.

   **Title question,** in the same call: "GEOCODE-NNN: which title? (Skip if excluded; type your
   own in Other.)" Options in this order: AI suggestion, Jira, PR, each with its full title as
   the option `description`, and Jira keys stripped from PR titles. If the user excludes the
   item, ignore the title answer.

   **Titles** are short and say what a user gets. GeoCode is three units, and the notes group
   items by unit (step 6), so a title doesn't name its unit. In each question, say which unit the
   item belongs to: Tephra, Seismic, LavaCoder, or all units for a change such as a dependency
   update or faster startup. Say so when the unit is a judgment call.

   **Fix Version** is asked only for an item that isn't already on the version. Including such
   an item adds it. If the user excludes it, ask in a follow-up call, since the Section answer
   isn't known until the first call returns: "Should GEOCODE-NNN's Fix Version be set to
   {version}?" Recommend Yes when the work is complete in this release even though it isn't in
   the notes, No when more work will follow or it shipped earlier.
   An excluded item that is already on the version stays on it.

   After each item, confirm it in one line: `✓ GEOCODE-NNN → Bug Fixes: "…"`.

5. **PRs with no Jira key:** one question each, with the PR title and what it changes. Recommend
   Exclude for docs, CI and maintenance, and offer Under the Hood. Up to four of these can share
   one `AskUserQuestion` call.

6. **Assemble the notes:**
   ```markdown
   ### ✨ Features & Improvements:
   _LavaCoder_
   - **GEOCODE-NNN:** Title here

   ### 🐞 Bug Fixes:
   _LavaCoder_
   - **GEOCODE-NNN:** Title here

   _All units_
   - **GEOCODE-NNN:** Title here

   ### 🛠️ Under the Hood:
   _All units_
   - **GEOCODE-NNN:** Title here
   ```
   Within each section, group the items under an italic sub-heading for their unit, with the
   single units first and "All units" last. Keep the sub-heading even when a section has one
   group, since it is what says which unit the items are for. Order items by numeric key within
   each group, include only sections and groups that have items, and give an item with no key the
   form `- **Title**`.

7. **Show the full notes for approval** as a markdown code block and end the turn with a plain
   question, not `AskUserQuestion` (the notes are too long for one). In the same message, list
   the titles that differ from what the user picked, the unit prefixes that were judgment calls,
   and the Jira edits step 8 will make, so one reply can approve all of it. Count the items from
   the assembled text, not from memory. Expect edits: this is where the user reads the notes as
   a whole.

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

3. **Build and test:** `NODE_OPTIONS=--max-old-space-size=4096 npm run build` (lint, production
   build, ES2022 bundle-syntax check) and `npm test`. The heap setting is the one CI uses for
   the production build. Stop if either fails. The tag's CI run builds the same way, so a failure
   here would fail the deploy. Don't commit `dist/`.

4. **Check the diff** is only the version lines in the two files: `git diff --stat`.

5. **Commit:** subject `Update version to {version} [{release-key}]`. Show the message first if
   the user's instructions ask for that.

6. **Push and create the PR** (gated; show the branch, the title and the full body, and get one
   approval for both). Title: the commit subject. Body: the approved release notes. Write the body
   to a file and pass it with `--body-file`.

7. **Tell the user** the PR's URL and that Phase 4 follows the merge. The PR's CI run includes
   Cypress; if a job stalls with no steps run, check `https://www.githubstatus.com` before
   suspecting the change. Don't merge the PR yourself. GitHub may show the PR as needing a
   review; whether to get one or bypass the rule is the user's call.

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

   There is no need to wait for `master`'s own CI run on the merge commit. The tag push starts a
   separate run that builds the tag from scratch and deploys to a different folder, and no
   automation adds a commit after the merge.

3. **Create the tag locally and check it.** `<commit>` is the commit confirmed in step 2. Name it
   even when it is `HEAD`, so the tag can't land on anything else:
   ```bash
   git tag -a v{version} -m "Version v{version}" <commit>
   git log -1 --format='%h %s' v{version}    # must be <commit>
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
   production will serve. Use browser tools if they're available, and otherwise ask the user.
   For each unit: the page loads, the blocks and the map appear, a program runs, and the console
   shows no errors. Leave LavaCoder on its default Terrain map type; Terrain with Labels uses
   metered imagery. Report what was checked and what wasn't.

   The `unit` URL parameter hides Model options and loads no program, so to run one, open
   `https://models-resources.concord.org/geocode-app/version/v{version}/index.html` with no
   parameters. It opens in Tephra. Open Model options (top right of the page), then:

   | Unit | Set in Model options | A good run shows |
   |------|----------------------|------------------|
   | Tephra | Initial code: Nested loops | tephra colored on the map |
   | LavaCoder | Unit: LavaCoder, then Initial code: Molasses Multirun | five eruptions, a vent marker, "Run n" labels, and five rows in the Multirun tab |
   | Seismic | none: no starter program is a Seismic one | load `?unit=Seismic` and check that the blocks and map appear |

   LavaCoder's map can stay black for ten seconds or more before the island draws, longer in a
   background tab, so wait before judging it. Click Reset before changing the unit. The menu's
   selects are in the page only while the menu is open. Changing the unit keeps the blocks
   already in the workspace, so set Initial code after Unit.

2. **Checkpoint: release now, or pause for team testing?** Ask the user. Recommend pausing when
   the release is large or carries risky changes (a major dependency upgrade, changes to how
   activities load or save), and releasing now when it is a few already-tested stories.

   If a story on the version is still in review, say which, and use the deadline from Phase 1 to
   frame the choice: hold production until it's reviewed, or until the deadline, whichever comes
   first.

   **If pausing:** give the user the tagged build's URL and draft a message asking the team to
   test it (gated; follow [Slack Posts](#slack-posts), and ask which channel, since it goes to the
   project team and not to `#releases`). Then stop. Resume with `/geocode-release deploy
   {version}` once testing is done, and read the message's thread for replies first. The message:

   ```markdown
   GeoCode v{version} is ready for testing at {tagged build URL}?unit=LavaCoder

   {Two or three sentences: what the release is mostly about, and anything risky in it.}

   If you're working on {day and date}, please give it a smoke test and reply here with anything
   that looks wrong. It will be promoted to production on {day, part of day and date}.

   {The release notes, with every Jira key linked as in Phase 6, step 2.}

   The Tephra and Seismic units are at the same address with `?unit=Tephra` and `?unit=Seismic`.
   ```

   Write days and dates out. "Tomorrow" is wrong for anyone who reads it a day later.

   **If testing finds a problem:** production hasn't changed, so nothing needs undoing. A fix
   needs a Jira issue with this Fix Version, for tracking, and its key in the PR title. It gets a
   release note only if a released version had the bug. Once the fix is merged to `master`, ask
   the user which way to ship it:

   - **Re-tag `v{version}`.** The usual choice while nothing is published: production still
     serves the previous version and there is no GitHub release for `v{version}`. `package.json`
     already has the version, so there is no new version PR, and the rebuilt build replaces the
     old one at the same `version/v{version}/` URL that testers already have.

     Re-tag only when the fix leaves the build's unhashed files alone. Everything in a version
     folder except the index pages is cached for a year. The app's bundles get new names when
     they change, but the files webpack copies as they are keep theirs: `src/public`, Blockly's
     media, and Cesium's workers and assets. A tester who loaded the first build would go on
     using the old copies. So if the fix changes anything in `src/public`, or the Blockly or
     Cesium version (`git diff --stat v{version}..HEAD -- src/public package-lock.json`),
     release the next patch version.
     1. Update `master` and check that `v{version}..HEAD` holds only the fix.
     2. Delete the tag locally and on the remote, then create and push it again on the new
        `HEAD` (both pushes gated; show the commands and both commits):
        ```bash
        git tag -d v{version}
        git push origin --delete v{version}
        git tag -a v{version} -m "Version v{version}" <merge commit>
        git push origin v{version}
        ```
     3. Carry on from Phase 4, step 5: watch the tag's CI run, confirm the build is served, and
        repeat the smoke check, including what the fix changed. The earlier run and its build
        are still there under the same tag and URL, so watch the run whose `headSha` is the new
        tag's commit (`git rev-list -n1 v{version}`), and don't take a 200 as proof of the new
        build before that run's `S3 Deploy` job has succeeded. The app bundle's file name
        changes when the new build is live.

     Anyone who fetched the old tag keeps it until they run `git fetch --tags --force`.
   - **Release the next patch version.** Required once a GitHub release for `v{version}` exists
     or production has served it, or when the fix changes an unhashed file. Start again from
     Phase 1 and leave the `v{version}` tag in place. What happens to this version's notes and
     issues depends on whether it was published:
     - **Never published** (no GitHub release, and production never served it): fold its notes
       into the new version, move its Jira issues to the new version, and never publish a
       GitHub release for it.
     - **Published:** keep its GitHub release, notes and Jira issues as they are. The new
       version's notes cover only the fix.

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
   _LavaCoder_
   - **[GEOCODE-NNN](https://concord-consortium.atlassian.net/browse/GEOCODE-NNN):** Title here

   ### 🐞 Bug Fixes:
   _LavaCoder_
   - **[GEOCODE-NNN](https://concord-consortium.atlassian.net/browse/GEOCODE-NNN):** Title here

   Release notes: {GitHub release URL}

   cc: {people}
   ```
   - Same items, titles, groups and order as the GitHub release.
   - Every item starts with `- `, and every Jira key is a link. A bare key makes the Jira bot post
     a card for each item.
   - For the cc line, find the previous release's post in `#releases` (search "GeoCode was just
     released"), look up the people it cc'd with `mcp__slack__users_search`, and ask the user who
     to cc this time. Write each as `<@USERID>`.
   - Publish the GitHub release first, so the post's release link works.
   - Ask whether the same post should also go to the project's own channel.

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

## Jira searches

Jira search results carry far more than the fields asked for, so give each search to a subagent
with the JQL, the fields to request, an instruction not to edit anything, and the exact list to
report back (for example: the count, the keys in order, and key, type, status, assignee and
summary for each issue that isn't Done). Use the site `concord-consortium.atlassian.net` as the
`cloudId`.

For a quick look at a few fields, `acli` prints a compact table and can be run directly:
`acli jira workitem view GEOCODE-NNN --fields status`, or `acli jira workitem search --jql
'<JQL>' --fields key,status,assignee,summary`.

Single edits (a Fix Version, a status change) can be made directly. Read the changed field back
from the edit's own response or from the next search. Delegate edits to a subagent when there
are more than a handful.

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
gh release view v{version} --json url,isDraft              # is the GitHub release published?
```

To see whether production has been updated, run the loop under "Verify what is served" in
[Dispatch, Watch, Verify](#dispatch-watch-verify). The Release workflow copies the main page and
the report item in separate steps, so Phase 5 is done only when all three URLs show
`version/v{version}/`.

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
| Putting an item's details in text before the question, or in an option preview | Neither is shown. Put them in the question text and option descriptions. |
| A release note that doesn't say which unit it's about | Group the notes by unit under italic sub-headings. |
| Releasing a new patch version for a fix found before anything was published | Re-tag `v{version}` on the fix's merge commit, unless the fix changes an unhashed file. |
| Re-tagging after the GitHub release is published or production has served the version | Release the next patch version. |
| Re-tagging for a fix that changes `src/public` or the Blockly or Cesium version | Release the next patch version. Those files are cached for a year under the same names. |
| Running a Jira search directly | Give it to a subagent that reports only what's needed. |
| Smoke-testing with `?unit=…` and finding no program to run | Load the page with no parameters and pick the unit and starter program in Model options. |
| Waiting for `master`'s CI run before tagging | Not needed; the tag gets its own run. |
| Testing LavaCoder in Terrain with Labels | Stay in Terrain; the other map type is metered. |
