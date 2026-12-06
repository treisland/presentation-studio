# Canvas movement and manipulation

## New media placement

Dropping an image/video on Left, Right or Background—or choosing that placement in Add media—immediately uses the slide's structured media slot. Floating keeps free positioning. If primary media already exists, it is retained as a floating object with its settings and design metadata; the new file takes the chosen structured slot. Unlock the primary media before changing which object owns that slot. The entire addition/placement is one Undo action. Replace selected media keeps that object's existing placement and confirmation flow.

Existing image rotation and rendered frame geometry are retained when another file takes the structured slot, including when the original image was positioned by Left, Right or Background.

## Selection context and keyboard guidance

The Inspector identifies the current item by type/name, shared selection count, group/member editing state, active text editing, or slide background/settings. **Back to group/shared selection** exits member editing without ungrouping or changing content. **Find in Layers** reveals the existing selection for inspection and unlock actions.

Important movement blockers explain the next action: switch out of Preview, unlock the presentation/slide/items, or deliberately enable eligible template positioning/use structured layout controls. The compact guidance area scrolls on short layouts and is keyboard-focusable; Content retains its own scroll viewport.

Expand **Keyboard and positioning help** for exact units. Move-grip Arrows use 0.2% of slide width/height for blocks and batch/group selections, 0.1% for floating media; Shift uses 1%. Arrange's individual free-item fields also use slide-relative percentages. These are not one-screen-pixel nudges. Existing resize semantics remain unchanged.

A polite status announces changed selection/lock context and completed keyboard moves/resizes, with percentages. The new status does not update on every pointer movement or unchanged refresh. Existing editing transactions and stale-target guards still own content. Automated checks cover these flows and existing Inspector/visibility behavior; no real screen-reader session is claimed. Manual assistive review and issue #9 remain separate.

## Template positioning

Selecting template content leaves its layout intact. Drag eligible template text or a section directly to move it. To detach it at its current location, choose **Move independently** from Arrange or the Inspector’s Arrange tab. The measured starting geometry is retained so the item does not jump; its text stays editable. **Reset to template position** is nearby in Arrange and restores layout positioning without reverting edited content or the original element identity. Undo/Redo and portable editable restore retain the existing conversion/reset behavior.

Structured tables, code and grids keep their specialized controls. The positioning panel explains that free positioning is unavailable and directs users to Content settings or media's Arrange → Change placement action. Multiple template selections must be narrowed to one before enabling. Locked items explain that the item or presentation must first be unlocked. No selection automatically detaches content, and no new saved fields or layout defaults are introduced.
## Precision movement

Single blocks, floating media and temporary/group selections use the same alignment/equal-spacing guides. A batch snaps its overall bounds as one unit, excludes its own members and retains relative spacing. Alt bypasses snapping. The existing Snap switch still applies.

Hold Shift while moving to lock the dominant screen-space axis. Entering Shift mid-drag anchors at the current position; releasing it continues from there without replaying movement discarded on the locked axis. Snapping only affects the moving axis. Shift retains its existing resize and faster-keyboard-nudge meanings.

Movement begins after more than four CSS pixels of pointer travel. Smaller motion creates no move or Undo entry. Escape, pointer cancellation, capture loss and slide changes cancel the preview; mouse-up uses the final pointer position and commits one Undo transaction. Mixed locked selections cannot partially move. A compact, non-live hint replaces the existing editing hint during a move and restores it afterwards; no per-frame assistive announcement is added.

Automated workflows cover all four movement contexts, Shift entry/release, Alt, two-zoom batch snapping, relative spacing, threshold/no-history behavior, Escape from Layers-checkbox focus, capture loss, slide switching, atomic locks and Undo. The existing single-object/media/resize, marquee and pan coverage remains required.

In Edit blocks, selected free blocks, floating media and temporary/group selections have an explicit Move grip and resize handles. Drag the grip to move; keep clicking text, table cells and existing controls for their normal editing behavior. Selecting an item does not detach template content or change saved positioning.

Resize targets remain 24 CSS pixels and Move grips 30 × 26 CSS pixels as canvas zoom changes. Thin selections spread their handles into a usable grid; edge targets stay inside the visible canvas and viewport. A selected object entirely outside the viewport still needs pan/Fit or keyboard positioning. Handle view coordinates are session-only and never change the project's placement, IDs, recovery or exports. Rotated selections retain their content rotation while grips remain upright.

Grips use the existing native popover platform to sit above overlapping content while remaining owned by their original object in the DOM. Only the grips are elevated; saved and displayed content layer order stays unchanged. Preview and editor closure remove the grips.

Keyboard-focusable grips have visible focus rings. Existing Arrow movement/resizing, Shift faster nudges, Escape cancellation, locks and Undo remain available. Locked block/group grips are disabled and explain that the item or presentation must be unlocked. Inspector and Layers provide the existing route to unlock. Floating media now has a distinct Move grip in addition to its existing frame behavior.

Automated coverage checks small blocks at both slide corners, normal and narrow editor viewports, light/dark and forced colors, screen-space target sizes, actual hit testing, media/group scaling, keyboard Undo and lock explanations. Existing eight-handle geometry, media, group, editing and offline suites remain required. A 683-CSS-pixel viewport exercises responsive layout; it does not claim a real 200% installed-browser or screen-reader session. Those manual milestone checks remain pending, independently of issue #9.

### Inspector stability audit

Same-target text refresh retains focus, selection range and Inspector scroll. Explicit panel open/closed choices survive responsive resizing. Color popup resize now repositions the existing popup, retaining unapplied hex/opacity drafts and caret; changing the selected target or model revision still invalidates the draft. Escape returns focus to its color row, or the visible Inspector toggle if responsive layout has hidden that row. Narrow secondary toolbar overlays already return focus to a visible trigger; regression coverage verifies that existing behavior. Automated Chromium checks do not substitute for the release's installed-browser and screen-reader review.

## Selection ownership and overlapping objects

In Edit blocks, blank padding selects its enclosing free block; text fields retain
their existing direct editing. Original template text remains reachable above
floating media. A hover outline indicates the eligible object under the pointer.
Right-click overlapping objects and choose **Select underneath** to inspect named
candidates; focusing a candidate outlines it. Selecting a candidate changes only
selection. Layers remains the keyboard alternative, including locked items.

Gesture completion batches dependent Inspector/selection refreshes and overflow
measurements. Arrow endpoints consume the matching pointer's final release
coordinates; capture loss, cancellation and Escape discard the preview. Validation,
recovery and one-step Undo remain synchronous. See the measured limitations in
[canvas reliability](canvas-reliability.md).

## Canvas reliability refinement

See [canvas reliability](canvas-reliability.md) for the per-element interaction
contract and measured limitations. Inspector → Arrange → **Align & space** and
the Arrange menu share **Align to: Slide / Selection bounds**. Selection alignment
requires two independent objects or groups; Space evenly requires three. Groups
count once and keep internal spacing. These are explicit actions; changing the
alignment target alone does not move content. Existing direct text/table editing,
media crop modes, template conversion/reset and step numbering are retained.
