function snapshotNext(pack) {
  return Math.max(pack.meta.snapshotSequence || 0, ...pack.checkpoints.map((item) => {
    const number = Number(/^Snapshot (\d+)$/i.exec(item.name)?.[1]);
    return Number.isSafeInteger(number) && number < Number.MAX_SAFE_INTEGER ? number : 0;
  })) + 1;
}
function snapshotAdd(pack, name, state) {
  const number = snapshotNext(pack);
  projectAppendCheckpoint(pack.checkpoints, revisionCheckpoint(name.trim() || "Snapshot " + number, state), true);
  pack.meta.snapshotSequence = number;
}
function snapshotMount() {
  const dialog = revisionDialog("studio-snapshots", "Presentation snapshots", `
    <div class="studio-dialog-head"><h2>Snapshots</h2><button id="snapshot-close">Close</button></div>
    <p>Save a named copy of the current deck to restore later.</p>
    <form id="snapshot-form"><label>Snapshot name <input id="snapshot-name" maxlength="200"></label>
    <button id="snapshot-save">Save snapshot</button></form>
    <p id="snapshot-status" role="status"></p><div id="snapshot-list"></div>`);
  const list = $("snapshot-list");
  const status = $("snapshot-status");
  const previews = revisionPreviews();
  let busy = false, focusName = false;
  function paint() {
    previews.clear();
    list.replaceChildren();
    const pack = projectPack();
    $("snapshot-name").value = "Snapshot " + snapshotNext(pack);
    const items = pack.checkpoints.filter((item) => item.source !== "recovery")
      .reverse().sort((a, b) => (Date.parse(b.created) || 0) - (Date.parse(a.created) || 0));
    if (!items.length) list.textContent = "No saved snapshots.";
    const current = revisionSignature(pack.state);
    for (const item of items) {
      const row = document.createElement("details");
      const title = document.createElement("summary");
      const date = document.createElement("time");
      const when = new Date(item.created);
      if (Number.isFinite(when.getTime())) {
        date.dateTime = when.toISOString();
        date.textContent = when.toLocaleString(undefined, {dateStyle: "medium", timeStyle: "short"});
      } else date.textContent = "Date unavailable";
      title.append(item.name, date);
      const content = document.createElement("div");
      row.addEventListener("toggle", () => {
        if (!row.open || content.children.length) return;
        const outline = document.createElement("ul");
        const changes = revisionOutline(pack.state, item.state);
        for (const change of changes.length ? changes : ["No slide changes from the current deck."]) {
          const line = document.createElement("li");
          line.textContent = change;
          outline.append(line);
        }
        const byId = new Map(pack.state.slides.map((slide) => [slide.id, slide]));
        const slide = item.state.slides.find((slide) => {
          const prior = byId.get(slide.id);
          return !prior || revisionSignature(revisionSlideValue(pack.state, prior)) !==
            revisionSignature(revisionSlideValue(item.state, slide));
        }) || item.state.slides.find((slide) => !slide.hidden) || item.state.slides[0];
        const view = previews.render(item.state, slide, "Snapshot preview", mediaBlobs);
        view.classList.add("snapshot-preview");
        content.append(view, outline);
      });
      const restore = componentButton("Restore snapshot", () => {
        confirm.hidden = false;
        removeConfirm.hidden = true;
        restoreButton.focus();
      });
      restore.disabled = revisionSignature(item.state) === current;
      const confirm = document.createElement("div");
      confirm.hidden = true;
      const keep = document.createElement("input");
      keep.type = "checkbox";
      const keepLabel = document.createElement("label");
      keepLabel.append(keep, " Save current version first");
      const restoreButton = componentButton("Restore", () => run(async () => {
        const pack = projectPack();
        if (ceViolates(pack.state, item.state)) throw new Error("Unlock protected content before restoring this snapshot.");
        if (keep.checked) snapshotAdd(pack, "", pack.state);
        pack.history.past = [...pack.history.past, pack.state].slice(-80);
        pack.history.future = [];
        pack.state = projectCopy(item.state);
        await revisionStore(pack, mediaBlobs);
        projectPast = pack.history.past;
        projectFuture = [];
        projectState = pack.state;
        projectRender(true);
        finish("Snapshot restored. Undo returns to the previous deck.");
      }));
      confirm.append(keepLabel, restoreButton, componentButton("Cancel", () => { confirm.hidden = true; restore.focus(); }));
      const copy = componentButton("Restore as copy", () => run(async () => {
        const pack = projectPack();
        pack.state = projectCopy(item.state);
        pack.meta.id = projectID("project");
        pack.meta.name = (projectMeta.name + " · " + item.name).slice(0, 200);
        delete pack.meta.snapshotSequence;
        pack.state.projectName = pack.meta.name;
        pack.checkpoints = [];
        pack.history = { past: [], future: [] };
        pack.schemaVersion = Math.max(pack.schemaVersion, pmHas(pack) ? 6 : auHas(pack) ? 5 : cbHasSettings(pack) ? 4 : bgHasSettings(pack) ? 3 : 2);
        await hubPersist(pack, new Map(mediaBlobs));
        status.textContent = "Restored as a separate project in Recent presentations.";
      }));
      const remove = componentButton("Delete snapshot…", () => {
        confirm.hidden = true;
        removeConfirm.hidden = false;
        deleteButton.focus();
      });
      const removeConfirm = document.createElement("div");
      removeConfirm.hidden = true;
      const deleteButton = componentButton("Delete snapshot", () => run(async () => {
        const pack = projectPack();
        pack.meta.snapshotSequence = snapshotNext(pack) - 1;
        pack.checkpoints = pack.checkpoints.filter((entry) => entry.id !== item.id);
        await revisionStore(pack, mediaBlobs);
        finish("Snapshot deleted.");
      }));
      removeConfirm.append("Delete “" + item.name + "”? ", deleteButton,
        componentButton("Cancel", () => { removeConfirm.hidden = true; remove.focus(); }));
      row.append(title, content, restore, copy, remove, confirm, removeConfirm);
      list.append(row);
    }
  }
  function finish(message) {
    projectModified();
    projectRecoveryList();
    paint();
    status.textContent = message;
    focusName = true;
  }
  async function run(action) {
    if (busy || !weEditing()) return;
    busy = true;
    list.inert = $("snapshot-form").inert = $("snapshot-close").disabled = true;
    try { await action(); }
    catch (error) { status.textContent = error.message; }
    finally {
      busy = false;
      list.inert = $("snapshot-form").inert = $("snapshot-close").disabled = false;
      if (focusName) $("snapshot-name").focus();
      focusName = false;
    }
  }
  $("snapshot-form").onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
      const pack = projectPack();
      snapshotAdd(pack, $("snapshot-name").value, pack.state);
      await revisionStore(pack, mediaBlobs);
      finish("Snapshot saved.");
    });
  };
  $("snapshot-close").onclick = () => dialog.close();
  dialog.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", () => { if (!dialog.open) { list.replaceChildren(); previews.clear(); } });
  return () => {
    if (!weEditing() || dialog.open) return;
    paint();
    status.textContent = "";
    dialog.showModal();
    $("snapshot-name").select();
  };
}
