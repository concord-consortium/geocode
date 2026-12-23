# LavaCoder camera principles

Why the LavaCoder camera behaves the way it does. Each principle is a choice that a later change could
easily break, and that you can't learn from the code or by trying the app. Read this before changing the
camera, and update it when a principle changes.

## What goes in

- **Only choices.** A principle is something we decided, that a later change could plausibly break, and
  that the code and the app don't explain on their own.
- **No values.** Write "a minimum height above the ground", not the number. Leave animation lengths, step
  sizes and limits to the code's constants. Test each sentence: if a tuning change or a bug fix that keeps
  what we intended would force an edit, the sentence doesn't belong.
- **Behavior only where needed.** Describe what the camera does only when the principle can't be
  understood without it.
- **Each entry:** a heading that states the rule, a sentence or two of behavior if needed, why we chose
  it, and what we gave up where there was a real choice.
- **Revisions stay visible.** When a principle changes, add a line `Changed (date): was X, because Y`
  instead of rewriting it, so a reversal isn't silently overwritten.

Panning is left out until its behavior is decided.

## The map starts looking straight down at the whole island

The map opens with north up, looking straight down, from the height that fits the whole island in the map.
The island sits a little north-east of the middle of the map, clear of the buttons along
the map's left and bottom edges. The Home button returns to that view. An author can choose a tilted view from
the south instead, in Model options, and then Home returns to that. Activities saved before the choice existed
keep the tilted view.

**Why:** classroom feedback asked for a bird's-eye view. Straight down matches the maps students already
know, and nothing is hidden behind a mountain.

**Gave up:** the terrain's relief is hard to see until the user tilts the camera. The shift is a share of the
map, not a measure of the buttons, so in a small map the coast can still pass under a button. The fit is made
when the map opens and when Home is pressed, not when the map changes shape, so after a resize the island can
be cut off until the user presses Home.

Changed (2026-12-22): was the tilted view with no choice of another, because classroom feedback asked for a
bird's-eye view.

## The user can always zoom back out to the Home view

When fitting the island takes the camera beyond the usual zoom-out limit, the limit moves out to that height.

**Why:** a view the Home button gives but the zoom controls can't reach looks like a bug.

## The zoom buttons and the mouse wheel are one zoom

The `+` and `−` buttons stop at the same limits as the wheel, measure their steps the same way, and move
with a similar eased motion. Each step is a share of the distance to the ground, so steps shrink as the
camera nears the ground and grow as it pulls away.

**Why:** people switch between the buttons and the wheel, and a different limit or step on each looks like
a bug.

**Gave up:** the buttons have their own animation code, which has to be kept in step with Cesium's wheel
handling. Sending synthetic wheel events would match it exactly, but would depend on Cesium's private
input handling and couldn't be unit tested.

## Zoom limits use only terrain that is already loaded

The limits read the heights of the terrain Cesium has already drawn. They never ask a terrain service for
a height. Where no terrain is loaded, the zoom buttons count the height as unknown and don't move into it.

**Why:** a request delays the zoom until it returns, and it spends the terrain service's quota.

**Gave up:** the drawn terrain can be less detailed than the service's best data, so the limit can be off
by the difference.

## The app never leaves Cesium in look-at mode

Every time the app aims the camera at a point, it clears the look-at transform right after. The camera
never rolls, and its heading and pitch change only when the app sets them, never as a side effect of
Cesium's zoom or lift.

**Why:** while a look-at transform is set, Cesium's camera controller ignores the globe. It measures zoom
against the look-at point instead of the ground, and when it lifts the camera off the ground it re-aims the
camera at that point, which turns later camera moves around the wrong point and can flip the view upside
down.

## Tilt and turn move the world around a remembered point

A tilt or turn drag turns the camera around a point on the ground, so that point stays at the center of
the screen. The first drag picks the ground at screen center. Later tilt and turn drags keep using the same
point, even when a ridge now hides it. Anything else that changes the view (a pan, a zoom, the Home
button, the Ruler or a change of vertical exaggeration) forgets the point, and the next drag picks again.

**Why:** the user chose that point by centering it. Picking again in the middle of a sequence of drags
would switch the pivot to the ridge that now hides the point.

**Gave up:** a turn can carry the point out of sight, and the camera keeps turning around it anyway.
Keeping the point in sight would need a line-of-sight check. Cesium also raises the camera on its own when
more detailed terrain loads beneath it, which doesn't forget the point, so the next drag re-aims at it with
a small jump. Forgetting it then would mean telling Cesium's camera moves apart from the app's.

## When turning brings the camera too close to the ground, it rises and keeps looking at the point

If a tilt or turn would put the camera below the minimum height above the ground, the app raises it
straight up to that height and aims it at the point again. Each move still starts from where the drag
began, so when the turn swings back over lower ground, the camera comes back down to its normal path.

**Why:** keeping the point in view is what the user asked for. Cesium's own lift raises the camera without
re-aiming it, so the point slides off center.

**Gave up:** while raised, the camera is farther from the point and looks down more steeply than the drag
alone would put it.
