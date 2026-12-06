function exportVisibleSlides() {
  return projectState.sections.flatMap((section) =>
    projectState.slides.filter((slide) => slide.group === section.id && studioEffectiveVisible(slide)),
  );
}
function exportOmittedLinks(state, ids, remove = false) {
  let count = 0;
  for (const id of ids) {
    for (const item of Object.values(state.design?.slides?.[id]?.objects || {})) {
      if (item.action?.type !== "slide" || ids.has(item.action.slideId)) continue;
      count++;
      if (remove) delete item.action;
    }
  }
  return count;
}
function exportFilterSlides(pack, selection) {
  const state = pack.state;
  const requested = new Set(selection);
  state.slides = state.slides.filter((slide) => requested.has(slide.id));
  if (!state.slides.length) throw new Error("Choose at least one visible slide.");
  const ids = new Set(state.slides.map((slide) => slide.id));
  const sections = new Set(state.slides.map((slide) => slide.group));
  state.sections = state.sections.filter((section) => sections.has(section.id));
  for (const loop of Object.values(state.loops)) loop.slideIds = loop.slideIds.filter((id) => ids.has(id));
  for (const map of [state.media, state.mediaObjects, state.design?.slides, state.backgrounds?.slides, state.backgroundEffects?.slides]) {
    for (const id of Object.keys(map || {})) if (!ids.has(id)) delete map[id];
  }
  if (state.audio) {
    const scopedAudio = auPublicSettings(state.audio, ids);
    if (scopedAudio) state.audio = scopedAudio;
    else delete state.audio;
  }
  if (state.viewerDefaults?.holdingScreen?.kind === "slide" && !ids.has(state.viewerDefaults.holdingScreen.slideId))
    state.viewerDefaults.holdingScreen = { kind: "builtin" };
  exportOmittedLinks(state, ids, true);
}
function exportOpenSlides(selection = []) {
  if (!weEditing()) return;
  projectFlush();
  const dialog = $("export-slide-scope");
  const scope = $("export-slide-choice");
  const initialProject = projectMeta.id;
  const selected = new Set(selection);
  scope.querySelector('[value="selected"]').disabled = !exportVisibleSlides().some((slide) => selected.has(slide.id));
  scope.value = selection.length ? "selected" : "all";
  const chosen = () => exportVisibleSlides().filter((slide) =>
    scope.value === "all" || (scope.value === "current" ? slide.id === projectSelected : selected.has(slide.id)),
  ).map((slide) => slide.id);
  function paint() {
    const ids = chosen();
    const links = exportOmittedLinks(projectState, new Set(ids));
    $("export-slide-summary").textContent = ids.length + " slide(s) will be exported." +
      (links ? " " + links + " link(s) to omitted or hidden slides will be disabled." : "");
    $("export-slide-download").disabled = !ids.length;
  }
  scope.onchange = paint;
  $("export-slide-download").onclick = () => {
    const ids = chosen();
    if (!ids.length || !weEditing() || projectMeta.id !== initialProject) return;
    dialog.close();
    projectExport(true, ids);
  };
  paint();
  dialog.showModal();
}
function revisionDialog(id, label, html) {
  const dialog = document.createElement("dialog");
  dialog.id = id;
  dialog.className = "studio-dialog";
  dialog.setAttribute("aria-label", label);
  dialog.innerHTML = html;
  dialog.addEventListener("keydown", (event) => event.stopPropagation());
  dialog.addEventListener("cancel", (event) => event.stopPropagation());
  $("full-editor").append(dialog);
  return dialog;
}
async function revisionExport() {
  const pack = projectPack();
  const assets = new Map(mediaBlobs);
  pack.revisionBase = { projectId: pack.meta.id, digest: await revisionDigest(pack.state) };
  revisionRememberBase(pack.meta.id, pack.revisionBase.digest, await revisionManifest(pack.state));
  pack.checkpoints = [];
  pack.history = { past: [], future: [] };
  delete pack.state.startingState;
  const bundle = lwInstructionZip();
  bundle.file("editable-project.zip", await hubPackBlob(pack, assets));
  bundle.file("REVISION.txt", "Update the native presentation.json in editable-project.zip using the instruction pack as a capabilities reference. Preserve project and existing slide IDs, asset paths and the revisionBase field. Return the complete updated native JSON or editable ZIP. If adding media, return an editable ZIP containing the new files. In Studio, open the original project and choose AI → Review AI Changes.");
  mediaDownload(await bundle.generateAsync({ type: "blob" }), "studio-ai-revision.zip");
}
function revisionOutline(before, after) {
  const ordered = (state) => state.sections.flatMap((section) => state.slides.filter((slide) => slide.group === section.id));
  const positions = (state) => new Map(ordered(state).map((slide, index) => [slide.id, { slide, index }]));
  const previous = positions(before);
  const next = positions(after);
  const rows = [];
  for (const [id, entry] of next) {
    const old = previous.get(id);
    const comparable = (slide, state) => [slide, state.media[id], state.mediaObjects?.[id], state.design?.slides?.[id], state.audio?.slides?.[id], state.backgrounds?.slides?.[id], state.backgroundEffects?.slides?.[id]];
    const changed = old && JSON.stringify(comparable(old.slide, before)) !== JSON.stringify(comparable(entry.slide, after));
    const moved = old && old.index !== entry.index;
    if (!old || changed || moved)
      rows.push((!old ? "Added" : changed && moved ? "Changed and reordered" : changed ? "Changed" : "Reordered") + " · " + entry.slide.title);
  }
  for (const [id, entry] of previous) if (!next.has(id)) rows.push("Removed · " + entry.slide.title);
  if (JSON.stringify(before.sections) !== JSON.stringify(after.sections)) rows.push("Section settings changed");
  return rows;
}
function revisionCheckpoint(name, state) {
  return { id: projectID("checkpoint"), name: name.slice(0, 200), state: projectCopy(state), created: new Date().toISOString() };
}
async function revisionPersist(pack, assets) {
  clearTimeout(projectDraftTimer);
  if (hubSaving) await hubSaving;
  try { await hubPersist(pack, assets); }
  catch (error) {
    projectScheduleDraft();
    throw error;
  }
}
async function revisionStore(pack, incomingAssets) {
  pack.schemaVersion = Math.max(pack.schemaVersion, pmHas(pack) ? 6 : auHas(pack) ? 5 : cbHasSettings(pack) ? 4 : bgHasSettings(pack) ? 3 : 2);
  const refs = projectReferenced(pack);
  const assets = new Map([...incomingAssets].filter(([path]) => refs.has(path)));
  const size = new TextEncoder().encode(JSON.stringify(pack)).length +
    [...refs].reduce((total, path) => total + (assets.get(path)?.size || 0), 0);
  if (size > pmBudget) throw new Error("This change exceeds the 95 MiB portable project budget.");
  await revisionPersist(pack, assets);
  for (const [path, blob] of assets) if (!mediaBlobs.has(path)) mediaRemember(path, blob);
  projectCheckpoints = pack.checkpoints;
  if (pack.meta.snapshotSequence) projectMeta.snapshotSequence = pack.meta.snapshotSequence;
}
function revisionPreviews() {
  const urls = new Map();
  const resize = new ResizeObserver((entries) => {
    for (const { target } of entries) target.firstElementChild.style.transform = "scale(" + target.clientWidth / 1920 + ")";
  });
  function clear() {
    resize.disconnect();
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
  }
  function render(state, slide, label, assets) {
    const panel = document.createElement("div");
    const heading = document.createElement("strong");
    heading.textContent = label + (slide ? " · " + slide.title : " · No slide");
    panel.append(heading);
    if (!slide) return panel;
    const viewport = document.createElement("div");
    viewport.className = "revision-preview";
    const root = paPreviewStage(slide, state);
    const section = root.querySelector(".slide");
    section.dataset.mediaId = slide.id;
    section.studioPreviewModel = slide;
    studioCanvasVars(root, studioPalette(state.brand));
    const resolver = (path) => {
      const blob = assets.get(path);
      if (!blob) return "";
      if (!urls.has(blob)) urls.set(blob, URL.createObjectURL(blob));
      return urls.get(blob);
    };
    cbPaint(root, state, slide.id, resolver);
    const primary = state.media[slide.id];
    if (primary) {
      const original = document.createElement("div");
      original.className = "media-original";
      original.append(...section.childNodes);
      section.append(original);
      section.classList.add("media-on", "media-" + primary.layout, "corner-" + primary.corner.replace(" ", "-"));
      section.style.setProperty("--media-share", primary.ratio === "media" ? "62%" : primary.ratio === "text" ? "38%" : "50%");
    }
    for (const { id, media } of [...(primary ? [{ id: "primary", media: primary }] : []), ...(state.mediaObjects?.[slide.id] || [])]) {
      const figure = document.createElement("figure");
      figure.className = "media-box frame-" + media.frame + (media.captionPlace === "overlay" ? " caption-overlay" : "");
      figure.dataset.objectId = id;
      figure.style.setProperty("--media-fit", media.fit);
      figure.style.setProperty("--media-pos", media.position);
      figure.style.setProperty("--media-overlay", media.overlay / 100);
      const image = document.createElement("img");
      image.alt = media.alt || media.name || "";
      image.className = "media-asset";
      const src = resolver(media.kind === "video" ? media.poster : media.src);
      if (src) image.src = src;
      const view = document.createElement("div");
      view.className = "media-viewport";
      view.append(src ? image : document.createTextNode(image.alt || "Media preview unavailable"));
      figure.append(view);
      if (media.caption) {
        const caption = document.createElement("figcaption");
        caption.textContent = media.caption;
        figure.append(caption);
      }
      section.append(figure);
      ceStyle(figure, media, section);
    }
    for (const node of section.querySelectorAll(":scope > .media-original > :is(.db-block, .mg-grid)")) section.append(node);
    const grid = mgRoot(slide);
    if (grid) mgPaint(section, mgSettings(grid));
    viewport.append(root);
    resize.observe(viewport);
    panel.append(viewport);
    requestAnimationFrame(() => {
      if (!root.isConnected) return;
      spApply(section, studioPalette(state.brand), state);
      authoringGeometry(root);
    });
    if (slide.notes) {
      const notes = document.createElement("p");
      notes.textContent = "Speaker notes · " + slide.notes;
      panel.append(notes);
    }
    return panel;
  }
  return { clear, render };
}
function revisionMount(openSnapshots) {
  const dialog = revisionDialog("studio-revisions", "Review AI Changes", `
    <div class="studio-dialog-head"><h2>Review AI Changes</h2><button id="revision-close">Close</button></div>
    <p id="revision-project"></p>
    <p>Import the updated project from your AI assistant, then choose which changes to apply.</p>
    <label>Updated project file <input id="revision-file" type="file" accept=".json,.zip"></label>
    <p class="fe-hint">${lwZipHint}</p>
    <p id="revision-status" role="status"></p>
    <section id="revision-review" hidden><h3>Review AI changes</h3><p id="revision-base"></p>
    <p>Choose which slide changes to apply. Open a slide comparison to see both versions. This review applies slide content and optional slide order. The deck keeps its current theme and section settings.</p>
    <ul id="revision-outline"></ul>
    <label id="revision-order-row" hidden><input id="revision-order" type="checkbox"> <span id="revision-order-label"></span></label>
    <details id="revision-order-preview" hidden><summary>Compare slide order</summary><div class="revision-pair" id="revision-order-lists"></div></details>
    <label>Snapshot name for full proposal <input id="revision-name" maxlength="200"></label>
    <label id="revision-confirm-row" hidden><input id="revision-confirm" type="checkbox"> Apply the selected changes to the project shown above.</label>
    <div class="fe-inline"><button id="revision-save">Apply selected changes</button>
    <button id="revision-save-full">Save full proposal as snapshot</button></div></section>
    <button id="revision-snapshot" hidden>Save Snapshot…</button>`);
  const controls = ["revision-file", "revision-save", "revision-save-full", "revision-close", "revision-snapshot"].map($);
  const status = $("revision-status");
  const review = $("revision-review");
  let busy = false, candidate, epoch = 0;
  const previews = revisionPreviews();
  function clearPreview() {
    previews.clear();
    $("revision-order-lists").replaceChildren();
    $("revision-order-preview").open = false;
    $("revision-outline").replaceChildren();
  }
  function updateSave() {
    const unavailable = busy || !candidate || (!candidate.sameProject && !$("revision-confirm").checked);
    $("revision-save-full").disabled = unavailable;
    $("revision-save").disabled = unavailable || (!candidate.selected.size && !$("revision-order").checked);
  }
  async function run(action) {
    if (busy || !weEditing()) return;
    busy = true;
    controls.forEach((button) => { button.disabled = true; });
    try { await action(); }
    catch (error) { status.textContent = error.name === "AbortError" ? "Import cancelled." : error.message; }
    finally {
      busy = false;
      controls.forEach((button) => { button.disabled = false; });
      updateSave();
    }
  }
  $("revision-snapshot").onclick = () => { dialog.close(); openSnapshots(); };
  $("revision-close").onclick = () => dialog.close();
  dialog.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", () => { epoch++; candidate = null; review.hidden = true; clearPreview(); });
  $("revision-confirm").onchange = $("revision-order").onchange = updateSave;
  $("revision-file").onchange = (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    run(async () => {
      const session = ++epoch;
      const current = projectPack();
      const currentAssets = new Map(mediaBlobs);
      candidate = null;
      $("revision-snapshot").hidden = true;
      review.hidden = true;
      clearPreview();
      status.textContent = "Validating revision…";
      const loaded = await lwLoad(file, { revisionAssets: currentAssets, cancelled: () => session !== epoch });
      const base = loaded.revisionBase;
      const sameProject = base?.projectId === current.meta.id;
      const sameBase = sameProject && base.digest === await revisionDigest(current.state);
      for (const [path, blob] of loaded.assets) {
        const existing = currentAssets.get(path);
        if (existing && existing !== blob && (existing.size !== blob.size || await pmHash(existing) !== await pmHash(blob)))
          throw new Error("This import replaces existing media at " + path + ". Ask the agent to give changed media a new asset path.");
      }
      if (session !== epoch || current.meta.id !== projectMeta.id) return;
      const state = loaded.pack.state;
      state.projectName = current.state.projectName;
      if (!state.startingState && current.state.startingState) state.startingState = projectCopy(current.state.startingState);
      const [before, after, digest] = await Promise.all([
        revisionManifest(current.state), revisionManifest(state), revisionDigest(current.state),
      ]);
      if (session !== epoch || current.meta.id !== projectMeta.id) return;
      const baseline = sameBase ? before : sameProject
        ? revisionBases().find((item) => item.projectId === current.meta.id && item.digest === base.digest)?.manifest
        : null;
      const changes = revisionChanges(before, after, baseline);
      const selected = new Set();
      const assets = new Map([...currentAssets, ...loaded.assets]);
      candidate = { state, assets, selected, sameProject, projectId: current.meta.id, digest };
      $("revision-base").textContent = sameBase ? "Based on the current version." : baseline
        ? "Based on an earlier version. Slides edited in both versions are kept by default."
        : "The original export is unavailable. Compare with the current deck and select changes explicitly.";
      $("revision-confirm-row").hidden = sameProject;
      $("revision-confirm").checked = false;
      $("revision-order-row").hidden = $("revision-order-preview").hidden = !changes.reorder;
      if (changes.reorder) {
        for (const [label, source] of [["Current order", current.state], ["Proposed order", state]]) {
          const column = document.createElement("div");
          const heading = document.createElement("strong");
          heading.textContent = label;
          const list = document.createElement("ol");
          const titles = new Map(source.slides.map((slide) => [slide.id, slide.title]));
          const sections = new Map(source.sections.map((section) => [section.id, section.name]));
          for (const [id, group] of revisionOrder(source)) {
            const row = document.createElement("li");
            row.textContent = titles.get(id) + " · " + sections.get(group);
            list.append(row);
          }
          column.append(heading, list);
          $("revision-order-lists").append(column);
        }
      }
      $("revision-order").checked = false;
      $("revision-order-label").textContent = changes.orderConflict
        ? "Use proposed slide order and moves between sections (your slide order also changed)"
        : "Use proposed slide order and moves between sections";
      $("revision-name").value = "Snapshot " + snapshotNext(current);
      const outline = $("revision-outline");
      const currentSlides = new Map(current.state.slides.map((slide) => [slide.id, slide]));
      const proposedSlides = new Map(state.slides.map((slide) => [slide.id, slide]));
      for (const change of changes.rows) {
        const old = currentSlides.get(change.id), next = proposedSlides.get(change.id);
        const row = document.createElement("li");
        const label = document.createElement("label");
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = !!baseline && !change.conflict && change.kind !== "Removed";
        if (check.checked) selected.add(change.id);
        check.onchange = () => {
          if (check.checked) selected.add(change.id);
          else selected.delete(change.id);
          updateSave();
        };
        label.append(check, " " + change.kind + " · " + (next || old).title +
          (change.conflict ? " · Edited in both versions" : ""));
        const comparison = document.createElement("details");
        const summary = document.createElement("summary");
        summary.textContent = "Compare " + (next || old).title;
        const pair = document.createElement("div");
        pair.className = "revision-pair";
        comparison.append(summary, pair);
        comparison.ontoggle = () => {
          if (comparison.open && !pair.children.length)
            pair.append(previews.render(current.state, old, "Current", currentAssets), previews.render(state, next, "Proposed", assets));
        };
        row.append(label, comparison);
        outline.append(row);
      }
      if (!outline.children.length) {
        const empty = document.createElement("li");
        empty.textContent = "No slide content changes detected.";
        outline.append(empty);
      }
      review.hidden = false;
      status.textContent = "Validated. Review the proposed slide changes before applying.";

    });
  };
  async function reviewedPack() {
    if (!candidate || candidate.projectId !== projectMeta.id || !candidate.sameProject && !$("revision-confirm").checked) return null;
    const pack = projectPack();
    if (candidate.digest !== await revisionDigest(pack.state))
      throw new Error("The current version changed during review. Import the file again to refresh the comparison.");
    return pack;
  }
  function finishReview(message) {
    projectModified();
    projectRecoveryList();
    candidate = null;
    review.hidden = true;
    clearPreview();
    status.textContent = message;
  }
  $("revision-save-full").onclick = () => run(async () => {
    const pack = await reviewedPack();
    if (!pack) return;
    snapshotAdd(pack, $("revision-name").value, candidate.state);
    await revisionStore(pack, candidate.assets);
    finishReview("Full proposal saved. Open Snapshots to restore it later.");
  });
  $("revision-save").onclick = () => run(async () => {
    const pack = await reviewedPack();
    if (!pack) return;
    const merged = revisionMerge(pack.state, candidate.state, candidate.selected, $("revision-order").checked);
    if (ceViolates(projectValidateState(pack.state), merged)) throw new Error("Unlock protected content before applying this revision.");
    if (revisionSignature(projectValidateState(pack.state)) === revisionSignature(merged))
      throw new Error("Select at least one change that updates this presentation.");
    const previous = pack.state;
    pack.state = merged;
    pack.history.past = [...pack.history.past, previous].slice(-80);
    pack.history.future = [];
    await revisionStore(pack, candidate.assets);
    projectPast = pack.history.past;
    projectFuture = [];
    projectState = merged;
    projectRender(true);
    finishReview("AI changes applied. Undo reverses the whole batch.");
    $("revision-snapshot").hidden = false;
  });
  return () => {
    if (!weEditing()) return;
    projectFlush();
    $("revision-project").textContent = "Current project · " + projectMeta.name;
    $("revision-snapshot").hidden = true;
    status.textContent = "";
    dialog.showModal();
  };
}
const revisionInit = projectInit;
projectInit = function (...args) {
  const result = revisionInit(...args);
  if (projectPlayback) return result;
  const scope = revisionDialog("export-slide-scope", "Export Playback ZIP", `
    <h2>Export Playback ZIP</h2><label>Slides <select id="export-slide-choice">
    <option value="all">All visible slides</option><option value="current">Current slide</option>
    <option value="selected">Selected slides</option></select></label>
    <p id="export-slide-summary" role="status"></p>
    <button id="export-slide-download">Download Playback ZIP</button><button id="export-slide-close">Cancel</button>`);
  $("export-slide-close").onclick = () => scope.close();
  const menu = $("hub-export-menu").querySelector(".hub-menu-items");
  const scoped = componentButton("Playback ZIP options…", () => exportOpenSlides());
  scoped.setAttribute("role", "menuitem");
  menu.append(scoped);
  const openSnapshots = snapshotMount();
  $("fe-checkpoint-create").onclick = openSnapshots;
  const snapshots = componentButton("Snapshots…", openSnapshots);
  snapshots.id = "snapshots-open";
  $("hub-project-menu").querySelector(":scope > .hub-menu-items").append(snapshots);
  const openReview = revisionMount(openSnapshots);
  const exportAI = componentButton("Export for AI Editing…", async () => {
    if (!weEditing()) return;
    projectFlush();
    await revisionExport();
    projectMessage("AI revision package download started.");
  });
  const reviewAI = componentButton("Review AI Changes…", () => openReview());
  const ai = $("em-ai").querySelector(":scope > .hub-menu-items");
  const separator = document.createElement("hr");
  separator.setAttribute("role", "separator");
  for (const button of [exportAI, reviewAI]) button.setAttribute("role", "menuitem");
  ai.append(separator, exportAI, reviewAI);
  return result;
};
