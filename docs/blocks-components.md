# 0.6.0 — Blocks, Widgets and Reusable Components beta

Development feature: see [Charts & Graphs](charts-and-graphs.md) for the chart
gallery, spreadsheet paste, data/style editing and offline round trips (#271).
Manual acceptance and release preparation remain separate.

Release status: the maintainer approved the merged beta and confirmed manual release gates on 2026-11-09. The [versioned release validation](releases/0.6.0-beta.1-validation.md) supersedes the historical pending-review status in the implementation checklists below. Publication still requires the protected release-plan and immutable artifact gates.

Library design acceptance: compact scoped dialog typography; Blocks, Widgets and My components tabs; searchable consistent visual previews including Media; aligned Insert actions; per-component rename/duplicate/delete menus; import/export/recovery under Manage library; separate Save selection naming flow. Header/search stay visible while results scroll, with responsive cards and visible keyboard focus. This follow-up belongs to 0.6.0 beta and does not authorize publication.

## Tables and Code / Commands — issue #104

Positioning and Library polish follow-up #105: newly inserted Tables and Code are free blocks with Move/Resize handles, snapping, precise Arrange dimensions, Layers, lock and removal. Delete restores through Undo; code removal also clears its per-slide command settings, restored together by Undo. Existing layout content stays in place; Inspector Arrange provides Make existing table/code movable actions. Code remains limited to one block per slide; copy it via Library to another slide rather than duplicating it on the same slide. Data containers scroll overflow and keep text readable instead of shrinking it. Library cards have live miniature previews and styled two-column setup controls.

Use the Data & Code Library tab to insert a table (1–30 body rows, 1–12 columns, optional header) or paste a shared code snippet. Inspector Content edits code and optional variants; table cells and existing table controls remain editable. Insertion entry points are removed from the old Inspector panels. One code block per slide is supported; inserting another asks before replacement, with Undo recovery.

Language and environment are optional descriptive labels. Blank language means plain text; no syntax-highlighting engine or execution is added. Use Python/C++/JSON or custom language labels, and Windows/Linux/macOS/npm/pip/Docker or arbitrary environment labels independently. A shared snippet needs no variant name. Add up to twelve distinctly named variants only when content differs. Empty variants are omitted from playback. Choose the initial variant explicitly or enable optional OS preference based on environment labels; switching remains available. Hide the whole code block separately without deleting its content. Existing PowerShell/Bash fields are preserved, with identical values displayed once; conversion to the flexible model retains differing platform texts as named variants. Older editors retain compatibility fallback strings but cannot author the extended variant metadata; keep editable backups.

Manual follow-up: insert a table and edit headers/cells/rows/columns; paste a single shared snippet with no labels; add Python and package-manager variants; change the initial variant, empty one, hide/unhide the block, test optional OS preference and Copy. Test locked slides, Undo, legacy pairs and editable/playback/booth reopening offline. Commands are displayed/copied only. Publication remains disabled pending this new manual review.

Approved scope: consistent block selection/handles/actions, contextual formatting above the canvas, searchable Add panel, Callout/Quote/Metric widgets, one-level grouping and independent reusable presets. Inspector, Layers and canvas share selection and validated transactions. Theme roles follow the destination theme; explicit custom colors remain fixed. Text alignment and object alignment are distinct. Presets include required media, use fresh identities on insertion and survive offline library export/import. Browser-profile storage is local and requires exported backups. Deleting a preset leaves inserted copies intact; recovery must support accidental deletion.

Groups have one level; nested groups are rejected. Locked children prevent group mutations. Group operations use one Undo step. Existing project formats remain readable by encoding ordinary safe AST content and class tokens, without a schema migration. Older editors can render the content but do not provide group/library authoring controls. Widget content remains editable and groups can be ungrouped. Selection and widget-session state are never serialized.

Toolbar overflow must work at laptop widths and browser zoom, preserve text selection/focus, expose mixed values and retain precise Inspector controls. Report text overflow without silently shrinking it. Include original starter components and an optional keyboard-accessible walkthrough.

Acceptance: create a themed card, group it with an image, save/export its preset, import into a clean profile, insert into a differently themed presentation, verify independent editing, fresh IDs/media, Undo, clean-profile editable restore and offline playback. Cover locks, missing/colliding assets, cancelled/invalid imports, library recovery and existing projects. Run npm run check and npm run package plus protected Windows/Linux checks. Manual browser/keyboard/screen-reader/OBS review remains pending until the maintainer tests the beta review build.

Excluded: linked instance updates, timers, interactive widgets, cloud/shared libraries, external services and a full runtime rewrite. Implement only the registry/hooks needed by this scope. Beta publication requires the separate release-process manual gates; do not claim them from CI.

## Beta manual review checklist

For lines that follow objects, see [Connectors](connectors.md).

### Names, template customization and annotations — issue #111

See [the full behavior and manual checklist](authoring-customization.md) for type-numbered Layer names, custom overrides/search, Customize position / Reset position to template, Step number sequences and free Arrow / Pointer editing. This follow-up remains held for fresh manual review and does not authorize publication.

### Selection-aware Inspector — issue #108

Template-heading correction (#110): demo/template headings support Duplicate block and Delete block. Copies retain their text/formatting but become ordinary content, without the title/layout-slot role. Removing the original visible title preserves the slide name and IDs; later changes to the slide name do not rename another heading or the copy. Undo restores the removed heading and its title role. Inspector summaries and the optional text editor follow the selected heading, including when it shares a container with an eyebrow. Editing the original title text still synchronizes the slide name.

Manual follow-up: on the Studio demo closing slide select “Make it yours.”, confirm the Inspector does not show “YOUR NEXT STEP”, duplicate and independently edit the copy, delete the original, rename the slide, and exercise Undo/Redo. Repeat on collection headings and locked slides; reopen editable/playback ZIPs. The removed-title state uses a safe slide class retained in current editable exports; older editors can display the content but may apply their older title-synchronization rules. Publication remains disabled.

Content follows the selected text, widget, code block, table/cell, image/video or media-grid cell. Unrelated editors are hidden. Style and Arrange remain in the same tabs; a selection change reveals the top of the relevant panel without moving keyboard focus. Slide settings stays available in the Inspector header, while Notes and Project settings remain explicit destinations. Shared selections show a summary, shared/mixed Style values and a member chooser for individual content editing. Group membership is preserved when inspecting a member.

Edit ordinary text and table cells on the canvas. Text also offers Edit on canvas and a collapsed Edit in panel alternative; replacing plain text removes inline formatting as the editor warns. Widget named fields and code variants remain Inspector controls. Content follows selection instead of the old category button row; a scoped nested-field picker retains legacy section editing and a persistent Slide notes drawer keeps notes separate from object selection. See [Content inspector](content-inspector.md). The alternative editor and member/view state stay outside saved projects. Lock/read-only status disables editing. Finish text editing returns to object inspection.

Manual review pending: put Code and free text on one slide, select each from canvas and Layers and verify only relevant controls appear; edit text in both surfaces and switch objects before the debounce saves. Check two text blocks, widget subfields, group members, table cells, hidden/locked objects, deletion/Undo, preserved focus and scrolling, keyboard and screen-reader names, legacy projects, Inspector collapse/reopen and laptop zoom. Export/reopen editable and offline playback ZIPs. Approval of earlier follow-ups does not approve this new change or authorize publication.

### Visibility — issue #106

Use the left navigator's Layers tab and its eye buttons to hide/show elements without deleting them. Batch Hide/Show actions are under Layer options. Hidden elements remain in editable backups and Undo/Redo. Enable Show hidden elements in editor to inspect dimmed objects; this view is not included in playback. Group visibility preserves each child's own hidden setting, and locked members prevent group visibility changes.

Choose Presentation defaults in Inspector Content → Visibility for shared header, footer, logo, slide number and decoration visibility. This slide creates overrides; Reset slide visibility to defaults removes those overrides. Hiding preserves layout space. Playback and booth output omit hidden content while editable projects retain it.

Manual review pending: hide/show blocks, images, tables, code and groups; reveal and select hidden objects in Layers; verify locks and Undo/Redo; set defaults, override a slide and reset; reopen an editable backup in a clean profile and confirm offline playback/booth exclude hidden content. Check keyboard navigation and screen-reader labels. This follow-up does not authorize publication.

1. Extract the beta ZIP and open presentation-studio.html. Open the editor and Add / Library; search/filter and insert Text, Circle, Callout, Quote and Metric. Inspect the original previews and Quick walkthrough. Repeat from presentation-studio-blank.html.
2. Edit widget fields in Inspector Content and directly on the canvas. Enter on a focused block edits its text; Escape/Done ends editing. Verify Move/Resize handles, duplicate/delete, theme styling, custom colors/opacity, font size, bold/italic and text alignment. Open Text format, Appearance, Arrange and More popovers for relevant controls. The toolbar requires no horizontal scrolling; detailed controls remain in the Inspector. Escape closes a popover and returns focus to its trigger.
3. Select several free blocks and floating media using Layers. Group, move a member, resize, align the group, duplicate and ungroup. Internal spacing must survive group alignment. Locked members must prevent mutations; Undo/Redo restores each operation as one step. Nested groups are intentionally rejected.
4. Name and save the selection to Library. Rename/duplicate/delete the preset and restore the last deletion. Insert independent copies and change one; other copies and the saved preset must stay unchanged. Theme-linked styles follow the destination theme; custom hex values stay fixed.
5. Export the library JSON. In a clean browser profile import it, insert the grouped image component and confirm all media loads offline. Export/reopen an editable project ZIP and playback ZIP; preserve IDs for existing slides and fresh identities for inserted copies. Missing or invalid library assets must report an error without replacing the active project.
6. Try cancellation, malformed JSON, unsupported library versions, locked slides/projects, storage unavailable/full and oversized libraries. Storage is local to this browser profile; keep exported library and editable project backups. Libraries allow 40 presets; recent deletion recovery retains ten presets. Grouping/saving supports free blocks and floating media, not structured Media Grids or arbitrary layout roots.
7. Review laptop/desktop sizes, browser zoom, dark/light appearance, keyboard focus, native dialog Escape/Close and screen-reader names/status. Toolbar overflow must not cover the canvas; preview-only/editor controls must stay out of exported content.
8. Open representative legacy projects and check recovery, actual delivery video/OBS if supported, editable restoration in a clean profile and offline playback. Record OS/browser/screen-reader/OBS versions and the tested beta artifact before authorizing publication. These manual checks are pending.


## Tables and direct canvas selection (0.11.0)

See [Tables and Library manipulation](tables-and-grouping.md) for the new cell/structure/style controls, Shift+click and marquee selection, direct Group/Ungroup actions, member editing and compatibility/review checklist. Existing Layers selection remains available.

## Saved composition previews

My components shows a decorative thumbnail fitted to the combined object bounds,
including rotation and padding for frames/shadows. Text, shapes, tables and code
reuse the existing tree renderer; explicit appearance and media masks use the
shared design renderer on a cloned candidate. Theme-inherited colors use a neutral
light preview theme. Inserted copies may adapt to the destination slide theme.

Embedded images use temporary static WebP derivatives, without replacing original
library/project bytes. Videos use a saved poster or a video/filename placeholder;
no video or audio element is created. Missing, oversized or undecodable media has
an informative fallback. Previews have no scripts, navigation, animation or remote
network permissions. Existing library JSON and project formats stay unchanged.

The 40-component library is generated lazily, one composition at a time, with at
most eight mounted preview documents, 16 cached documents and 16 million cached
HTML characters. Individual documents are limited to two million characters;
image inputs over four million data-URL characters use placeholders. Derivatives
fit within 640×360 and decoded images over 32 million pixels use placeholders.
Closing, changing tabs or filtering disposes the view/cache. No temporary Blob URLs
are allocated. Original assets, insertion independence, locks and Undo are retained.

Manual acceptance: compare representative text, grouped shapes, tables, code,
masked images and poster/no-poster videos against inserted copies; review laptop
sizes, theme adaptation and assistive-technology names outside decorative content.
Large-library automated work bounds do not establish device-specific frame rates.

## Canvas reliability refinement

See [canvas reliability](canvas-reliability.md) for the per-element interaction
contract and measured limitations. Inspector → Arrange → **Align & space** and
the Arrange menu share **Align to: Slide / Selection bounds**. Selection alignment
requires two independent objects or groups; Space evenly requires three. Groups
count once and keep internal spacing. These are explicit actions; changing the
alignment target alone does not move content. Existing direct text/table editing,
media crop modes, template conversion/reset and step numbering are retained.
