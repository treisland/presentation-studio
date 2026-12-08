# 0.7.0 — Portable AI authoring, import/export and recovery

Use **AI Instruction Pack** in the editor header for a direct ZIP download. **AI → Create with AI…** includes the setup steps, a copyable starter prompt, an optional prompt builder, and the import and review tools.

Approved revised scope: #119, milestone 0.7.0, merged PR #118. Initial #115/#116 is merged; this revision defers live filesystem access. Feature review passed; separate 0.7.0-rc.1 release preparation is tracked in #120. Direct providers, MCP, containers and collaboration remain outside scope.

## Supported workflow

The generic app now starts at a project screen. **Open project** uses the existing
ZIP/JSON import path; **Recent projects** lists browser-local recovery copies,
not file links. **On startup** is a browser preference and is excluded from
portable exports. See [start screen and recovery precedence](start-screen.md).

1. Open **AI → Create with AI…**. Download the generic instruction pack: instructions, generated schema, capability catalog and examples. No user presentation is included.
2. Use **Build a Prompt** to describe your deck and optionally specify a type, audience, slide count, desired outcome, must-cover topics, source material, and speaker notes. Edit and copy the generated prompt, or use the starter prompt or your own instructions. Send your prompt with the pack files to an assistant that can return structured JSON. **Using your AI assistant** explains what to do if attachments or downloadable JSON are unavailable.
3. Select an individual JSON/editable ZIP file or paste JSON. Validate it, review the inert slide previews, native elements, layouts, placeholders and fit warnings. Use copyable repair instructions for invalid output. Validation does not establish factual accuracy, licensing or readability.
4. Open the reviewed version or an independent copy. AI imports create a new identity; native imports retain IDs unless opened as a copy. A differing same-ID browser version is preserved by the existing previous-local-version mechanism.
5. Edit native elements, add media, and rehearse. Browser recovery retains content and media in this browser profile.
6. Choose **Export / recovery → Download editable ZIP** to keep content, media and recovery history together. Existing playback export creates an offline viewing copy. Reopen editable ZIPs through Create / import or Presentations → Open file.

## Recovery and compatibility

Browser recovery and downloaded backups serve different purposes. Browser data can be cleared or unavailable in another profile, origin, device or browser. Export an editable ZIP before moving environments or clearing data. Downloads use the ordinary browser download flow and do not establish a file link or overwrite the imported original through Studio. To load external edits, import the updated file and review it first.

Existing project/slide/section IDs, formats, media/history, legacy imports and offline exports remain supported. Authoring v1 is an input format; editable schema-v2 ZIP is the lossless storage format. Studio does not rewrite AI source JSON. JSON alone cannot carry media bytes: use the complete editable ZIP for media projects. The legacy editor import still allows incomplete media for readiness diagnostics and repair.

No saved projects, user files, old workspace preferences or stored handles are deleted. The runtime no longer reads or writes the old workspace-handle database. Remove old browser copies through Presentations → Remove local copy after switching away.

## Import boundaries

Files are validated before changing the active project. Limits remain 100 MB input, 20 MB native JSON, 2 MB authoring JSON, 1,000 ZIP entries and 200 MB streamed expansion. Reject traversal, unsafe asset paths, unexpected archive entries, prototype keys, excessive nesting, unsupported versions and unsupported authoring fields. Import resolves only bundled ZIP assets or existing browser assets where explicitly allowed. It never follows arbitrary filesystem paths, fetches external assets, executes imported HTML or runs displayed commands. Error messages remain untrusted text.

## Deferred live filesystem work — #117

Folder connection/reconnect, directory browsing, linked-file save/reload, native save pickers and folder snapshots are deferred outside 0.7.0. They are absent from the shipped UI, rather than release dependencies. No browser security settings need to be weakened.

Chrome 157 on Windows rejected showDirectoryPicker with AbortError: The user aborted a request after a reported real folder selection. This reproduced on localhost in a secure, focused, top-level page with an active user gesture, including a minimal standalone page without Studio code. No root cause was established; this revision does not claim to fix that API failure. Firefox reported live folder access unavailable.

Unbundled developer source tools/folder-picker-probe.html remains for future research and is excluded from product distributions. It reports context/errors without reading content, enumerating directories or storing handles. Reintroduction requires separate approval, real browser evidence and explicit permission, conflict, interrupted-write and recovery acceptance criteria.

## Final manual checklist

- Test the new build in Chrome and Firefox; record OS/browser versions. There should be no folder picker, linked-save/reload or snapshot controls.
- Download the instruction pack; generate a deck using several LLMs, including one without browsing/download support. Validate, repair and review layouts, citations, notes and reading order.
- Check native text/widgets/tables/code editing, movement, resizing, removal, layout overrides, locks and Undo. Inspect long titles, crowded slides and small screens.
- Import existing JSON and a complete editable ZIP. Invalid/truncated/future-format input must leave current work intact. Export a media/history project and restore the ZIP in a clean profile; verify offline playback and legacy import.
- Reload and exercise browser recovery separately from ZIP restoration. Confirm keyboard and screen-reader behavior; record exact versions/results.

Automated tests do not establish manual accessibility or LLM output quality. Feature acceptance passed. Release gates and publication are tracked separately in the 0.7.0-rc.1 validation record.

## Revise a deck with an AI agent

Open **AI → Export for AI Editing**. The download includes the
AI Instruction Pack, a portable editable project, and revision guidance.
Preserve existing slide IDs and the `revisionBase` field when editing native
project JSON. Return the complete JSON or an editable ZIP that includes any
new media. Give changed media a new asset path so older revisions retain
their originals.

In the original project, open **AI → Review AI Changes**.
Open a slide comparison to see the current and proposed versions side by
side. Select the edits, additions, or removals you want. Slide order and moves
between sections are a separate choice. The deck keeps its current theme and
section settings.

Studio remembers recent export fingerprints in this browser. If the AI and
you both edited a slide, Studio flags it and keeps your version by default.
Proposed removals also start unselected. When the original export cannot be
matched, review and select every change you want to apply.

Choose **Apply selected changes** to update the working deck. Use **Undo**
to reverse the entire batch. Choose **Save Snapshot…** after applying to
keep that result as a named milestone, or choose **Save full proposal as
snapshot** to keep the complete imported deck for later.

## Save and restore snapshots

Open **File → Snapshots** to save a named copy of your working deck. Studio
suggests the next number for this project, such as **Snapshot 4**, and records
the save time separately. Change the suggested name to identify a milestone.
Deleting or restoring a snapshot leaves other names intact and never reuses
a previous number.

Open a saved snapshot to preview it, then choose **Restore snapshot**. Select
**Save current version first** to keep a new snapshot of the working deck.
Restoring is a single Undo step. **Restore as copy** puts an independent deck
in Recent presentations. Autosave continues to maintain the working deck.

ZIP imports allow a 100 MiB input file and 200 MiB of unpacked project contents.
Project Media shows the separate 95 MiB portable project budget, which includes
revisions, retained originals and recovery history.

## Code that fits a slide

Prefer short, readable excerpts and split lengthy snippets at line boundaries.
Avoid long unbroken lines where possible. In Studio's AI import review, inspect
code overflow and use **Fit code on dedicated slides** when needed. Visual line
wrapping preserves the original copyable code.

## Refresh linked content from a folder

Choose **Download sample deck and sources** in **Content Sources** for a
three-slide weekly-deals example with working links and a folder of replacement
files. The **Supported file types** panel lists the formats and size limits.


Open **File → Content Sources** to map existing text blocks, table cells, or
images to local files. You can also start from **Link to content source…** in the Inspector.
Connect a folder, pick the slide and block, and enter the filename relative to the
folder. Subfolder paths work as well. A browser that only offers a folder upload
will prompt you to select the folder again each time you sync.

For a weekly deals deck, link a price block and an offer date to
`weekly-deals.xlsx`. Enter the worksheet name or leave it blank to use the first
worksheet. The first nonempty row holds the column names. Enter `SKU` as the key
column, the product SKU as the record key, and `sale_price` or `expiration` as the
field. Reordering rows does not change the selected product. Give the price and expiration links the same approval
group name so they apply together. Link the existing product image to
`headphones.png` as its own change.

To reuse a mapping, open **Add or link slide content** and choose the destination
slide and a **Saved source**. Choose **Link selected block** to connect an existing
text or image block. Its content stays in place until you approve a sync, and it
keeps its formatting and placement. Choose **Add content to slide** to create a
new block using the current text or image from the slide named in the picker.
The new block keeps its own formatting and placement. Both actions reuse the
file path, spreadsheet fields, and approval group. Sync reviews the shared
source across its linked slides. To stop syncing one block, use its **Unlink**
button under **Saved links**.

For image sources, choose **Preview folder image** beside the file path or
**Preview saved image** in the saved source picker. **In folder** shows the
latest readable file. **On slide** shows the current image when an image block
is selected. Previewing leaves the slide untouched. Use **Select folder again**
in the preview if you overwrote the file and the browser needs fresh access.

**Sync from Folder** scans only mapped files. If the browser loses access after
a file is replaced, use **Select folder** to scan fresh copies. If a file changes
after the review opens, apply uses the version you reviewed. Sync again to see
the newer file. Preview the current and proposed
content and use the affected-slide picker to check how it fits. Choose
**Open larger preview** in a change group, or **Preview all changes by slide**
to compare the combined result for a slide. The larger viewer can switch
between all proposed changes and the current selection.
**Select all changes** checks every available change, including warnings.
Unresolved groups stay disabled. Missing files, duplicate keys,
missing columns, and locked destinations block their approval groups.
Unselected changes remain pending after a partial sync. Use **Undo** to reverse
the whole approved batch. The source files keep their edits.

CSV and TSV values are read as text. XLSX uses saved values, including cached
formula results, with display support for common currency, percentage and date
formats. TXT and Markdown sources are inserted as text. Linked images support
JPEG, PNG, WebP, GIF and AVIF. Each source file can be up to 8 MiB and a scan can
read up to 64 MiB including expanded workbook XML. The portable project media
budget also applies to approved replacements.

Editable ZIPs and snapshots retain the mappings and last applied slide content.
Playback ZIPs retain the slide content and replacement images for offline use.
Connect the original folder or another folder with matching paths and keys after
opening the project on another device. Studio reads files only when you choose
to sync.
