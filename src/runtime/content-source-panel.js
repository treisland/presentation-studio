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
    <details id="content-source-mapping"><summary>Add or link slide content</summary>
      <form id="content-source-form">
        <label>Slide <select id="content-source-slide"></select></label>
        <label>Block <select id="content-source-target" required></select></label>
        <fieldset id="content-source-reuse" hidden><legend>Use a saved source</legend>
          <label>Saved source <select id="content-source-saved"></select></label>
          <p id="content-source-saved-detail"></p>
          <div class="fe-inline">
            <button type="button" id="content-source-reuse-link">Link selected block</button>
            <button type="button" id="content-source-reuse-add">Add content to slide</button>
            <button type="button" id="content-source-preview-saved" hidden>Preview saved image</button>
          </div>
        </fieldset>
        <label>File path inside the folder <input name="file" required maxlength="240" placeholder="weekly-deals.xlsx" list="content-source-files"></label>
        <datalist id="content-source-files"></datalist>
        <button type="button" id="content-source-preview-file" hidden>Preview folder image</button>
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
      <div class="fe-inline"><label><input type="checkbox" id="content-source-all"> Select all changes</label>
      <button id="content-source-clear">Clear selection</button>
      <button id="content-source-preview-slide">Preview all changes by slide…</button></div>
      <ul id="content-source-changes"></ul>
      <button id="content-source-apply" disabled>Apply selected changes</button>
    </section>`);
  const viewer = revisionDialog("content-source-viewer", "Compare linked slide changes", `
    <div class="studio-dialog-head"><h2>Compare linked slide changes</h2><button id="content-source-viewer-close">Close preview</button></div>
    <div class="fe-inline">
      <label>Slide <select id="content-source-viewer-slide"></select></label>
      <label id="content-source-viewer-scope-row">Show <select id="content-source-viewer-scope">
        <option value="all">All proposed changes</option><option value="selected">Selected changes</option>
      </select></label>
    </div>
    <p id="content-source-viewer-summary" role="status"></p>
    <div id="content-source-viewer-pair" class="revision-pair"></div>`);
  const viewerSlide = $("content-source-viewer-slide"), viewerScope = $("content-source-viewer-scope");
  const viewerPair = $("content-source-viewer-pair"), viewerPreviews = revisionPreviews();
  let viewerGroup = null;
  const form = $("content-source-form"), status = $("content-source-status"), folder = $("content-source-folder");
  const slideSelect = $("content-source-slide"), targetSelect = $("content-source-target");
  const list = $("content-source-list"), all = $("content-source-all"), apply = $("content-source-apply");
  const review = $("content-source-review"), changes = $("content-source-changes");
  const mapping = $("content-source-mapping"), inlinePreviews = new Set();
  const saved = $("content-source-saved"), reuseLink = $("content-source-reuse-link"), reuseAdd = $("content-source-reuse-add");
  const filePath = form.elements.namedItem("file");
  const previewFile = $("content-source-preview-file"), previewSaved = $("content-source-preview-saved");
  const imagePreview = document.createElement("div");
  imagePreview.className = "content-source-image-preview";
  let imageRequest, imageURL;
  let sources = [];
  let connection, projectId, proposal, busy = false;
  const element = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const imagePath = (path) => contentSourcePath(path) && /\.(jpe?g|png|webp|gif|avif)$/i.test(path);
  function clearImagePreview() {
    imageRequest = null;
    if (imageURL) URL.revokeObjectURL(imageURL);
    imageURL = null;
    imagePreview.replaceChildren();
    imagePreview.remove();
  }
  async function showImagePreview(path, button) {
    clearImagePreview();
    if (!imagePath(path)) return;
    const request = { path, button };
    imageRequest = request;
    (button === previewSaved ? button.parentElement : button).after(imagePreview);
    const message = element("p");
    message.setAttribute("role", "status");
    imagePreview.append(message);
    if (!connection) {
      request.refreshOnSelect = true;
      message.textContent = "Connect a folder to preview this image.";
      return;
    }
    message.textContent = "Reading " + path + "…";
    try {
      const { file } = await contentSourceReadFiles(connection.read, !connection.reselect)({ file: path, kind: "image" });
      if (imageRequest !== request) return;
      const { kind, target } = selectedTarget();
      const current = kind === "image" && spEntries(projectModel(slideSelect.value))
        .find((entry) => entry.object === target)?.media;
      const figures = element("div");
      function thumbnail(label, url, description) {
        const figure = element("figure"), image = element("img");
        image.alt = description;
        image.src = url;
        figure.append(element("figcaption", label), image);
        figures.append(figure);
      }
      if (current && mediaURLs.has(current.src))
        thumbnail("On slide", mediaURLs.get(current.src), current.name || "Current slide image");
      imageURL = URL.createObjectURL(file);
      thumbnail("In folder", imageURL, path);
      message.textContent = path;
      imagePreview.append(figures);
    } catch (error) {
      if (imageRequest !== request) return;
      message.textContent = error.message;
      if (error.reconnect) imagePreview.append(componentButton("Select folder again…", () => {
        request.refreshOnSelect = true;
        folder.click();
      }));
    }
  }
  function syncControls() {
    $("content-source-connect").disabled = $("content-source-close").disabled = fallback.disabled = busy;
    $("content-source-scan").disabled = busy || !connection || !projectState.contentLinks?.length;
    form.inert = list.inert = changes.inert = busy;
    const eligible = proposal?.rows.filter((row) => !row.group.errors.length) || [];
    const checked = eligible.filter((row) => row.checkbox.checked);
    const accepted = checked.flatMap((row) => row.group.changes);
    const count = new Set(accepted.map((change) => change.link.slideId)).size;
    all.checked = eligible.length > 0 && checked.length === eligible.length;
    all.indeterminate = checked.length > 0 && !all.checked;
    all.disabled = $("content-source-preview-slide").disabled = busy || !eligible.length;
    apply.disabled = $("content-source-clear").disabled = busy || !accepted.length;
    apply.textContent = "Apply " + checked.length + (checked.length === 1 ? " change" : " changes") +
      " to " + count + (count === 1 ? " slide" : " slides");
  }
  function clearReview() {
    if (viewer.open) viewer.close();
    proposal = null;
    for (const renderer of inlinePreviews) renderer.clear();
    inlinePreviews.clear();
    changes.replaceChildren();
    review.hidden = true;
    syncControls();
  }
  function showConnection() {
    const previous = imageRequest;
    clearImagePreview();
    if (previous?.refreshOnSelect) showImagePreview(previous.path, previous.button);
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
    const path = filePath.value.trim();
    const spreadsheet = /\.(csv|tsv|xlsx)$/i.test(path);
    previewFile.hidden = !imagePath(path);
    $("content-source-columns").hidden = !spreadsheet;
    $("content-source-columns").disabled = !spreadsheet;
  }
  function fillMapping() {
    const { kind, target } = selectedTarget();
    const link = projectState.contentLinks?.find((item) => item.slideId === slideSelect.value && item.kind === kind && item.target === target);
    for (const name of ["file", "group", "sheet", "keyColumn", "key", "field"]) {
      form.elements.namedItem(name).value = link?.[name] || (name === "keyColumn" ? "SKU" : "");
    }
    clearImagePreview();
    mappingFields();
    paintSourceDetail();
  }
  function paintSourceDetail() {
    const source = sources[saved.selectedIndex];
    const detail = $("content-source-saved-detail");
    reuseLink.disabled = !source || selectedTarget().kind !== source.links[0].kind;
    reuseAdd.disabled = !source?.donor;
    previewSaved.hidden = source?.links[0].kind !== "image";
    if (!source) { detail.textContent = ""; return; }
    const link = source.links[0];
    const titles = [...new Set(source.links.map((item) => item.slideId))]
      .map((id) => projectModel(id)?.title || "Missing slide");
    const mappingDetail = [link.file, link.sheet, link.field && link.keyColumn + " = " + link.key, link.field, link.group]
      .filter(Boolean).join(" · ");
    detail.textContent = mappingDetail + ". Used on " + titles.join(", ") + ". " +
      (source.donor ? "New blocks start with the current content from “" + projectModel(source.donor.slideId).title + "”."
        : "Link an existing block and sync to make this source available for insertion.");
  }
  function paintLinks() {
    list.replaceChildren();
    const bindings = projectState.contentLinks || [];
    const selected = saved.value;
    sources = contentSourceReusable(projectState);
    $("content-source-reuse").hidden = !sources.length;
    saved.replaceChildren(...sources.map(({ links }) => new Option(contentSourceLabel(links[0]) +
      (links[0].group ? " · " + links[0].group : "") + " (" + links[0].kind + ")", links[0].id)));
    if (sources.some(({ links }) => links[0].id === selected)) saved.value = selected;
    paintSourceDetail();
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
  function renderComparison(pair, renderer, state, slideID, updates) {
    const after = { ...state, slides: state.slides.filter((slide) => slide.id === slideID) };
    const proposedState = projectCopy(after);
    const staged = stageAssets(updates, true);
    const assets = new Map([...mediaBlobs, ...staged.assets]);
    for (let i = 0; i < updates.length; i++) contentSourceReplace(proposedState, updates[i].link, staged.operations[i].value);
    const current = renderer.render(state, after.slides[0], "Current", mediaBlobs);
    const proposed = renderer.render(proposedState, proposedState.slides[0], "Proposed", assets);
    const fit = element("p");
    fit.setAttribute("role", "status");
    proposed.append(fit);
    pair.replaceChildren(current, proposed);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!proposed.isConnected) return;
      const slide = proposed.querySelector(".slide");
      if (!slide) return;
      const frame = slide.getBoundingClientRect();
      const clipped = updates.some(({ link }) => {
        if (link.kind !== "text") return false;
        const target = slide.querySelector("[" + contentSourceMarker + '="' + link.target + '"]');
        if (!target?.getClientRects().length) return false;
        const box = target.getBoundingClientRect();
        const bounds = target.closest(".db-block")?.getBoundingClientRect() || frame;
        return box.bottom > Math.min(frame.bottom, bounds.bottom) + 1 ||
          box.right > Math.min(frame.right, bounds.right) + 1 ||
          target.scrollWidth > target.clientWidth + 3 || target.scrollHeight > target.clientHeight + 3;
      });
      if (clipped) fit.textContent = "Possible clipping. Review the slide layout before applying.";
    }));
  }
  function addSlideOptions(select, affected, state) {
    const ids = new Set(affected.map((change) => change.link.slideId));
    const ordered = state.sections.flatMap((section) => state.slides.filter((slide) => slide.group === section.id));
    select.replaceChildren(...ordered.flatMap((slide, index) =>
      ids.has(slide.id) ? [new Option((index + 1) + ". " + slide.title, slide.id)] : []));
  }
  function paintViewer() {
    if (!proposal || !viewer.open) return;
    viewerPreviews.clear();
    const rows = proposal.rows.filter(({ group }) => !group.errors.length && (!viewerGroup || group === viewerGroup));
    const slideID = viewerSlide.value;
    const onSlide = rows.filter(({ group }) => group.changes.some(({ link }) => link.slideId === slideID));
    const selectedOnly = !viewerGroup && viewerScope.value === "selected";
    const shown = selectedOnly ? onSlide.filter(({ checkbox }) => checkbox.checked) : onSlide;
    const updates = shown.flatMap(({ group }) => group.changes.filter(({ link }) => link.slideId === slideID));
    const blocked = proposal.rows.some(({ group }) => group.errors.length && group.affected.has(slideID));
    $("content-source-viewer-summary").textContent = shown.length
      ? "Showing " + shown.length + (shown.length === 1 ? " change group" : " change groups") + " on this slide." +
        (blocked ? " Blocked changes are omitted." : "")
      : "No selected changes for this slide.";
    renderComparison(viewerPair, viewerPreviews, proposal.snapshot.state, slideID, updates);
  }
  function openViewer(group = null, slideID = "") {
    if (!proposal) return;
    viewerGroup = group;
    const rows = proposal.rows.filter((row) => !row.group.errors.length && (!group || row.group === group));
    addSlideOptions(viewerSlide, rows.flatMap((row) => row.group.changes), proposal.snapshot.state);
    if (!viewerSlide.options.length) return;
    if ([...viewerSlide.options].some((option) => option.value === slideID)) viewerSlide.value = slideID;
    $("content-source-viewer-scope-row").hidden = !!group;
    viewerScope.value = "all";
    viewer.showModal();
    paintViewer();
  }
  viewerSlide.onchange = viewerScope.onchange = paintViewer;
  $("content-source-viewer-close").onclick = () => viewer.close();
  viewer.addEventListener("close", () => {
    if (viewer.open) return;
    viewerPreviews.clear();
    viewerPair.replaceChildren();
    viewerGroup = null;
  });
  $("content-source-preview-slide").onclick = () => openViewer(null, projectSelected);
  function compare(group, state) {
    const details = element("details");
    details.append(element("summary", "Compare changes"));
    let renderer;
    details.ontoggle = () => {
      if (!details.open) {
        renderer?.clear();
        inlinePreviews.delete(renderer);
        renderer = null;
        while (details.children.length > 1) details.lastElementChild.remove();
        return;
      }
      if (details.children.length > 1 || !details.isConnected) return;
      renderer = revisionPreviews();
      inlinePreviews.add(renderer);
      for (const change of group.changes) {
        if (change.link.kind === "image") continue;
        const values = element("div");
        values.className = "revision-pair";
        values.append(element("p", "Current · " + (change.current || "Empty text")), element("p", "Proposed · " + (change.incoming || "Empty text")));
        details.append(element("strong", change.title + " · " + (change.link.field || change.link.file)), values);
      }
      const label = element("label", "Preview affected slide ");
      const select = element("select"), pair = element("div");
      pair.className = "revision-pair";
      addSlideOptions(select, group.changes, state);
      label.append(select);
      details.append(label, componentButton("Open larger preview…", () => openViewer(group, select.value)), pair);
      select.onchange = () => {
        renderer.clear();
        renderComparison(pair, renderer, state, select.value, group.changes.filter(({ link }) => link.slideId === select.value));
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
      if (group.reconnect) row.append(componentButton("Select folder again…", () => folder.click()));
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
    const groups = await contentSourcePlan(snapshot.state, connection.read, !connection.reselect);
    if (studioEditing.read().revision !== snapshot.revision) throw Error("The deck changed during scanning. Sync again.");
    paintProposal(groups, snapshot);
    if (groups.some((group) => group.reconnect)) {
      fallback.hidden = false;
      status.textContent = "Some files could not be read. Choose Select folder to refresh access.";
    } else status.textContent = groups.length ? "Choose which source changes to apply." : "All linked content is up to date.";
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
            throw error;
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
    for (const { checkbox } of proposal?.rows || []) if (!checkbox.disabled) checkbox.checked = all.checked;
    syncControls();
  };
  $("content-source-clear").onclick = () => {
    for (const { checkbox } of proposal?.rows || []) checkbox.checked = false;
    syncControls();
  };
  slideSelect.onchange = () => { populateTargets(); fillMapping(); };
  targetSelect.onchange = fillMapping;
  saved.onchange = () => { clearImagePreview(); paintSourceDetail(); };
  previewSaved.onclick = () => showImagePreview(sources[saved.selectedIndex]?.links[0].file, previewSaved);
  previewFile.onclick = () => showImagePreview(filePath.value.trim(), previewFile);
  function reuseSource(insert) {
    run(() => {
      const source = sources[saved.selectedIndex];
      const sourceId = insert ? source?.donor?.id : source?.links[0]?.id;
      if (!sourceId) return;
      edit([{ type: "content-source.reuse", sourceId, slideId: slideSelect.value, insert, ...selectedTarget() }]);
      clearReview();
      populateTargets(targetSelect.value);
      paintLinks();
      fillMapping();
      status.textContent = insert ? "Linked content added. Sync from Folder to check for updates."
        : "Saved source linked. Sync from Folder to review its source value.";
    });
  }
  reuseLink.onclick = () => reuseSource(false);
  reuseAdd.onclick = () => reuseSource(true);
  filePath.oninput = () => { clearImagePreview(); mappingFields(); };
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
    clearImagePreview();
    paintProposal(remaining, studioEditing.read());
    status.textContent = remaining.length ? "Changes applied. Unselected changes are still pending." : "Changes applied. Undo reverses this sync.";
  });
  $("content-source-close").onclick = () => dialog.close();
  dialog.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", () => { clearImagePreview(); clearReview(); });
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
  menu.id = "content-sources-open";
  menu.setAttribute("role", "menuitem");
  $("hub-project-menu").querySelector(":scope > .hub-menu-items").append(menu);
  const inspector = $("iw-actions");
  if (inspector) inspector.append(componentButton("Link to content source…", () => {
    const selection = icSelection();
    const media = selection.selected?.find((item) => item.media?.kind === "image");
    open(selection.path ? "text:" + selection.path : media ? "image:" + media.object : null);
  }));
  return result;
};
