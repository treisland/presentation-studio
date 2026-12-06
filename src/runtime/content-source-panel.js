const contentSourceSample = /* @CONTENT_SOURCES_SAMPLE */;
function contentSourceMount() {
  const dialog = revisionDialog("content-sources", "Content Sources", `
    <div class="studio-dialog-head"><h2>Content Sources</h2><button id="content-source-close">Close</button></div>
    <p>Link slide text or images to files in a folder. Studio keeps the last applied content for offline use.</p>
    <div class="fe-inline"><button id="content-source-connect">Connect folder…</button><button id="content-source-scan" disabled>Sync from Folder</button><button id="content-source-download-sample">Download sample deck and sources</button></div>
    <details id="content-source-file-types"><summary>Supported file types</summary>
      <dl>
        <dt>Spreadsheets and tables</dt>
        <dd><strong>.csv, .tsv, .xlsx</strong> — Use headers in the first nonempty row and a unique key such as SKU. For XLSX, choose a worksheet or use the first one. Studio reads saved values, including saved formula results. Save older Excel files as .xlsx or .csv.</dd>
        <dt>Text</dt>
        <dd><strong>.txt, .md</strong> — Both are inserted as plain text.</dd>
        <dt>Images</dt>
        <dd><strong>.jpg, .jpeg, .png, .webp, .gif, .avif</strong> — Replace an existing linked image. Review its framing before applying.</dd>
      </dl>
      <p>Up to 8 MiB per file and 64 MiB per scan, including expanded workbook XML.</p>
    </details>
    <p id="content-source-folder-label"></p>
    <input id="content-source-folder" type="file" webkitdirectory multiple hidden>
    <p id="content-source-status" role="status"></p>
    <details id="content-source-mapping"><summary>Link a slide block</summary>
      <form id="content-source-form">
        <label>Slide <select id="content-source-slide"></select></label>
        <label>Block <select id="content-source-target" required></select></label>
        <label>File path inside the folder <input name="file" required maxlength="240" placeholder="weekly-deals.xlsx" list="content-source-files"></label>
        <datalist id="content-source-files"></datalist>
        <fieldset id="content-source-columns"><legend>Spreadsheet record</legend>
          <label>Worksheet (optional) <input name="sheet" maxlength="200" placeholder="First worksheet"></label>
          <label>Key column <input name="keyColumn" maxlength="200" placeholder="SKU"></label>
          <label>Record key <input name="key" maxlength="200" placeholder="HP-102"></label>
          <label>Field column <input name="field" maxlength="200" placeholder="sale_price"></label>
        </fieldset>
        <label>Apply together as (optional) <input name="group" maxlength="200" placeholder="Headphones promotion"></label>
        <p>Use the same group name for changes that must apply together, such as sale price and offer dates. Markdown files are inserted as text.</p>
        <button id="content-source-save">Save link</button>
      </form>
    </details>
    <details id="content-source-links"><summary>Saved links</summary><ul id="content-source-list"></ul></details>
    <section id="content-source-review" hidden><h3>Review Sync Changes</h3>
      <div class="fe-inline"><label><input type="checkbox" id="content-source-all"> Select all ready changes</label>
      <button id="content-source-clear">Clear selection</button></div>
      <ul id="content-source-changes"></ul>
      <button id="content-source-apply" disabled>Apply selected changes</button>
    </section>`);
  const form = $("content-source-form"), status = $("content-source-status"), folder = $("content-source-folder");
  const slideSelect = $("content-source-slide"), targetSelect = $("content-source-target");
  const list = $("content-source-list"), all = $("content-source-all"), apply = $("content-source-apply");
  const review = $("content-source-review"), changes = $("content-source-changes");
  const mapping = $("content-source-mapping"), previews = revisionPreviews();
  let connection, projectId, proposal, busy = false;
  const element = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  function syncControls() {
    $("content-source-connect").disabled = $("content-source-close").disabled = busy;
    $("content-source-scan").disabled = busy || !connection || !projectState.contentLinks?.length;
    form.inert = list.inert = changes.inert = busy;
    const eligible = proposal?.rows.filter((row) => !row.group.errors.length) || [];
    const ready = eligible.filter((row) => !row.group.warning);
    const checked = eligible.filter((row) => row.checkbox.checked);
    const accepted = checked.flatMap((row) => row.group.changes);
    const count = new Set(accepted.map((change) => change.link.slideId)).size;
    all.checked = ready.length > 0 && ready.every((row) => row.checkbox.checked);
    all.indeterminate = ready.some((row) => row.checkbox.checked) && !all.checked;
    all.disabled = busy || !ready.length;
    apply.disabled = $("content-source-clear").disabled = busy || !accepted.length;
    apply.textContent = "Apply " + checked.length + (checked.length === 1 ? " change" : " changes") +
      " to " + count + (count === 1 ? " slide" : " slides");
  }
  function clearReview() {
    proposal = null;
    previews.clear();
    changes.replaceChildren();
    review.hidden = true;
    syncControls();
  }
  function showConnection() {
    $("content-source-folder-label").textContent = connection
      ? "Folder · " + connection.name
      : "Connect a folder to review changes.";
    const paths = (connection?.paths || []).filter((path) => /\.(csv|tsv|xlsx|txt|md|jpe?g|png|webp|gif|avif)$/i.test(path)).slice(0, 500);
    $("content-source-files").replaceChildren(...paths.sort().map((path) => new Option(path)));
    syncControls();
  }
  async function run(action) {
    if (busy || !dialog.open) return;
    busy = true;
    syncControls();
    try { await action(); }
    catch (error) { status.textContent = error.message; }
    finally { busy = false; syncControls(); }
  }
  function edit(operations, snapshot = studioEditing.read()) {
    const result = studioEditing.apply({ apiVersion: 1, projectId: snapshot.projectId, expectedRevision: snapshot.revision, operations });
    if (!result.ok) throw Error(result.message);
  }
  function populateTargets(preferred = "") {
    const slide = projectModel(slideSelect.value);
    targetSelect.replaceChildren();
    if (!slide) return;
    projectWalk(slide.tree, (node, path) => {
      if (!contentSourceEditableText(node)) return;
      targetSelect.add(new Option(node.tag.toUpperCase() + " · " + (projectText(node).trim().slice(0, 80) || "Empty text"), "text:" + path.join(".")));
    });
    for (const entry of spEntries(slide)) {
      if (entry.media?.kind === "image") targetSelect.add(new Option("Image · " + entry.name, "image:" + entry.object));
    }
    if (preferred && [...targetSelect.options].some((option) => option.value === preferred)) targetSelect.value = preferred;
  }
  function selectedTarget() {
    const [kind, target] = targetSelect.value.split(":");
    const node = kind === "text" && projectAt(projectModel(slideSelect.value), target);
    return { kind, target: node ? node.attrs?.[contentSourceMarker] : target, path: node ? target : undefined };
  }
  function mappingFields() {
    const spreadsheet = /\.(csv|tsv|xlsx)$/i.test(form.elements.namedItem("file").value.trim());
    $("content-source-columns").hidden = !spreadsheet;
    $("content-source-columns").disabled = !spreadsheet;
  }
  function fillMapping() {
    const { kind, target } = selectedTarget();
    const link = projectState.contentLinks?.find((item) => item.slideId === slideSelect.value && item.kind === kind && item.target === target);
    for (const name of ["file", "group", "sheet", "keyColumn", "key", "field"]) {
      form.elements.namedItem(name).value = link?.[name] || (name === "keyColumn" ? "SKU" : "");
    }
    mappingFields();
  }
  function paintLinks() {
    list.replaceChildren();
    const bindings = projectState.contentLinks || [];
    $("content-source-links").querySelector("summary").textContent = "Saved links (" + bindings.length + ")";
    if (!bindings.length) list.append(element("li", "No linked content yet."));
    for (const link of bindings) {
      const row = element("li");
      const slide = projectModel(link.slideId);
      row.append(element("span", (slide?.title || "Missing slide") + " · " + link.file + (link.field ? " · " + link.key + " / " + link.field : "") + (link.group ? " · " + link.group : "")));
      row.append(componentButton("Unlink", () => run(() => {
        edit([{ type: "content-source.unlink", id: link.id }]);
        clearReview();
        paintLinks();
        fillMapping();
        status.textContent = "Link removed. The slide keeps its current content.";
      })));
      list.append(row);
    }
  }
  function stageAssets(updates, preview = false) {
    const assets = new Map(), operations = [];
    for (const { link, incoming } of updates) {
      let value = incoming;
      if (link.kind === "image") {
        const extension = link.file.split(".").at(-1).toLowerCase();
        value = "assets/content-" + incoming.digest + "." + extension;
        if (preview || !mediaBlobs.has(value)) assets.set(value, incoming.file);
      }
      operations.push({ id: link.id, value });
    }
    return { assets, operations };
  }
  function compare(group, state) {
    const details = element("details");
    details.append(element("summary", "Compare changes"));
    details.ontoggle = () => {
      if (!details.open || details.children.length > 1) return;
      for (const change of group.changes) {
        if (change.link.kind === "image") continue;
        const pair = element("div");
        pair.className = "revision-pair";
        pair.append(element("p", "Current · " + (change.current || "Empty text")), element("p", "Proposed · " + (change.incoming || "Empty text")));
        details.append(element("strong", change.title + " · " + (change.link.field || change.link.file)), pair);
      }
      const after = projectCopy(state), staged = stageAssets(group.changes, true);
      const assets = new Map([...mediaBlobs, ...staged.assets]);
      const slides = new Map();
      for (let i = 0; i < group.changes.length; i++) {
        const { link, title } = group.changes[i];
        contentSourceReplace(after, link, staged.operations[i].value);
        slides.set(link.slideId, title);
      }
      const label = element("label", "Preview affected slide ");
      const select = element("select"), pair = element("div");
      pair.className = "revision-pair";
      for (const [id, title] of slides) select.add(new Option(title, id));
      label.append(select);
      details.append(label, pair);
      select.onchange = () => {
        const selected = select.value;
        const proposed = previews.render(after, after.slides.find((slide) => slide.id === selected), "Proposed", assets);
        const fit = element("p");
        fit.setAttribute("role", "status");
        pair.replaceChildren(
          previews.render(state, state.slides.find((slide) => slide.id === selected), "Current", mediaBlobs), proposed,
        );
        proposed.append(fit);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (!proposed.isConnected) return;
          const slide = proposed.querySelector(".slide");
          if (!slide) return;
          const frame = slide.getBoundingClientRect();
          const clipped = group.changes.some(({ link }) => {
            if (link.slideId !== selected || link.kind !== "text") return false;
            const target = slide.querySelector("[" + contentSourceMarker + '="' + link.target + '"]');
            if (!target?.getClientRects().length) return false;
            const box = target.getBoundingClientRect();
            const block = target.closest(".db-block");
            const bounds = block?.getBoundingClientRect() || frame;
            return box.bottom > Math.min(frame.bottom, bounds.bottom) + 1 ||
              box.right > Math.min(frame.right, bounds.right) + 1 ||
              target.scrollWidth > target.clientWidth + 3 || target.scrollHeight > target.clientHeight + 3;
          });
          if (clipped) fit.textContent = "Possible clipping. Review the slide layout before applying.";
        }));
      };
      select.onchange();
    };
    return details;
  }
  function paintProposal(groups, snapshot) {
    clearReview();
    proposal = { snapshot, rows: [] };
    for (const group of groups) {
      const row = element("li"), label = element("label"), checkbox = element("input");
      checkbox.type = "checkbox";
      checkbox.disabled = !!group.errors.length;
      checkbox.checked = !group.errors.length && !group.warning;
      checkbox.onchange = syncControls;
      label.append(checkbox, document.createTextNode(" " + group.label));
      row.append(label);
      if (group.changes.length) {
        const slides = [...new Set(group.changes.map((change) => change.link.slideId))].map((id) =>
          group.changes.find((change) => change.link.slideId === id).title);
        row.append(element("p", "Affects " + slides.join(", ")));
        if (group.warning) row.append(element("p", "Review the slide preview for text fit or image framing."));
        if (!group.errors.length) row.append(compare(group, snapshot.state));
      }
      for (const message of new Set(group.errors)) row.append(element("p", message));
      changes.append(row);
      proposal.rows.push({ group, checkbox });
    }
    review.hidden = !groups.length;
    syncControls();
  }
  async function scan() {
    clearReview();
    if (!connection || !projectState.contentLinks?.length) return;
    const snapshot = studioEditing.read();
    status.textContent = "Checking linked files…";
    const groups = await contentSourcePlan(snapshot.state, connection.read);
    if (studioEditing.read().revision !== snapshot.revision) throw Error("The deck changed during scanning. Sync again.");
    paintProposal(groups, snapshot);
    status.textContent = groups.length ? "Choose which source changes to apply." : "All linked content is up to date.";
  }
  $("content-source-download-sample").onclick = () => {
    const bytes = Uint8Array.from(atob(contentSourceSample), (character) => character.charCodeAt(0));
    mediaDownload(new Blob([bytes], { type: "application/zip" }), "content-sources-sample.zip");
    status.textContent = "Extract the sample, import weekly-audio-deals-editable.zip, and connect the sync-update folder.";
  };
  $("content-source-connect").onclick = () => {
    if (typeof window.showDirectoryPicker !== "function") { folder.click(); return; }
    run(async () => {
      try {
        const handle = await window.showDirectoryPicker({ mode: "read" });
        const paths = [];
        try {
          let inspected = 0;
          for await (const [name, entry] of handle.entries()) {
            if (entry.kind === "file" && contentSourcePath(name)) paths.push(name);
            if (++inspected >= 500) break;
          }
        } catch { /* Mapped paths can still be entered directly. */ }
        connection = { name: handle.name, paths, async read(path) {
          const parts = path.split("/");
          const filename = parts.pop();
          try {
            let directory = handle;
            for (const part of parts) directory = await directory.getDirectoryHandle(part);
            return await (await directory.getFileHandle(filename)).getFile();
          } catch (error) {
            if (error.name === "NotFoundError" || error.name === "TypeMismatchError") return null;
            throw Error("Folder access is unavailable. Reconnect the folder and try again.");
          }
        }};
        showConnection();
        await scan();
      } catch (error) {
        if (["AbortError", "SecurityError", "NotAllowedError", "TypeError"].includes(error.name)) {
          status.textContent = "Use Select folder to reconnect.";
          $("content-source-fallback").hidden = false;
          return;
        }
        throw error;
      }
    });
  };
  const fallback = componentButton("Select folder…", () => folder.click());
  fallback.id = "content-source-fallback";
  fallback.hidden = true;
  $("content-source-connect").after(fallback);
  folder.onchange = () => {
    const files = Array.from(folder.files || []);
    folder.value = "";
    if (!files.length) return;
    run(async () => {
      const entries = new Map(), name = files[0].webkitRelativePath.split("/")[0];
      for (const file of files) {
        const path = file.webkitRelativePath.split("/").slice(1).join("/");
        if (contentSourcePath(path)) entries.set(path, file);
      }
      connection = { name, paths: [...entries.keys()], read: (path) => entries.get(path), reselect: true };
      showConnection();
      await scan();
    });
  };
  $("content-source-scan").onclick = () => connection?.reselect ? folder.click() : run(scan);
  all.onchange = () => {
    for (const { checkbox, group } of proposal?.rows || []) {
      if (!checkbox.disabled && (!all.checked || !group.warning)) checkbox.checked = all.checked;
    }
    syncControls();
  };
  $("content-source-clear").onclick = () => {
    for (const { checkbox } of proposal?.rows || []) checkbox.checked = false;
    syncControls();
  };
  slideSelect.onchange = () => { populateTargets(); fillMapping(); };
  targetSelect.onchange = fillMapping;
  form.elements.namedItem("file").oninput = mappingFields;
  form.onsubmit = (event) => {
    event.preventDefault();
    run(() => {
      const { kind, target, path } = selectedTarget();
      const binding = Object.fromEntries(["file", "group", "sheet", "keyColumn", "key", "field"].map((name) =>
        [name, form.elements.namedItem(name).value.trim()]));
      edit([{ type: "content-source.link", slideId: slideSelect.value, path, binding: { ...binding, kind, target } }]);
      clearReview();
      paintLinks();
      status.textContent = "Link saved. Sync from Folder to review its source value.";
    });
  };
  apply.onclick = () => run(async () => {
    if (!proposal || studioEditing.read().revision !== proposal.snapshot.revision) throw Error("The deck changed. Sync again before applying.");
    const selected = proposal.rows.filter(({ checkbox }) => checkbox.checked && !checkbox.disabled);
    const updates = selected.flatMap(({ group }) => group.changes);
    if (!updates.length) return;
    const remaining = proposal.rows.filter((row) => !selected.includes(row)).map((row) => row.group);
    const staged = stageAssets(updates);
    const pack = projectPack(), before = projectCopy(pack.state);
    for (let i = 0; i < updates.length; i++) contentSourceReplace(pack.state, updates[i].link, staged.operations[i].value);
    pack.history.past = [...pack.history.past, before].slice(-80);
    pack.history.future = [];
    pack.checkpoints = [...pack.checkpoints];
    projectAppendCheckpoint(pack.checkpoints, { id: "content-sync-budget", name: "Before editing batch", created: new Date().toISOString(), source: "recovery", state: before });
    pmCheckBudget([...staged.assets.values()].reduce((size, blob) => size + blob.size, 0), pack);
    try {
      for (const [path, blob] of staged.assets) mediaRemember(path, blob);
      edit([{ type: "content-source.sync", changes: staged.operations }], proposal.snapshot);
    } catch (error) {
      for (const path of staged.assets.keys()) {
        URL.revokeObjectURL(mediaURLs.get(path));
        mediaURLs.delete(path);
        mediaBlobs.delete(path);
      }
      throw error;
    }
    paintProposal(remaining, studioEditing.read());
    status.textContent = remaining.length ? "Changes applied. Unselected changes are still pending." : "Changes applied. Undo reverses this sync.";
  });
  $("content-source-close").onclick = () => dialog.close();
  dialog.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", clearReview);
  return (preferred = null) => {
    if (!weEditing()) return;
    vbEnd(false);
    projectFlush();
    if (projectId !== projectMeta.id) connection = null;
    projectId = projectMeta.id;
    slideSelect.replaceChildren(...projectState.slides.map((slide) => new Option(slide.title, slide.id)));
    slideSelect.value = projectSelected;
    populateTargets(preferred || "");
    fillMapping();
    mapping.open = !!preferred || !projectState.contentLinks?.length;
    showConnection();
    paintLinks();
    status.textContent = "";
    dialog.showModal();
  };
}
const contentSourceInit = projectInit;
projectInit = function (...args) {
  const result = contentSourceInit(...args);
  if (projectPlayback) return result;
  const open = contentSourceMount();
  const menu = componentButton("Content Sources…", () => { hubMenusClose(); open(); });
  menu.setAttribute("role", "menuitem");
  $("hub-project-menu").querySelector(":scope > .hub-menu-items").append(menu);
  const inspector = $("iw-actions");
  if (inspector) inspector.append(componentButton("Link content…", () => {
    const selection = icSelection();
    const media = selection.selected?.find((item) => item.media?.kind === "image");
    open(selection.path ? "text:" + selection.path : media ? "image:" + media.object : null);
  }));
  return result;
};
