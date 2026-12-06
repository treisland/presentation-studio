const contentSourceMaxLinks = 500;
const contentSourceMarker = "data-content-source-target";
const contentSourceID = (value) => typeof value === "string" && /^[\w-]{1,180}$/.test(value);
function contentSourceBinding(raw) {
  if (!raw || ![raw.id, raw.slideId, raw.target].every(contentSourceID) ||
      !["text", "image"].includes(raw.kind) || !contentSourcePath(raw.file)) throw Error("Invalid content link.");
  const binding = { id: raw.id, slideId: raw.slideId, target: raw.target, kind: raw.kind, file: raw.file };
  for (const key of ["group", "sheet", "keyColumn", "key", "field"]) {
    if (typeof (raw[key] ?? "") !== "string" || (raw[key]?.length || 0) > 200) throw Error("Invalid content link field.");
    binding[key] = raw[key]?.trim() || "";
  }
  if (binding.kind === "image") {
    if (!/\.(jpe?g|png|webp|gif|avif)$/i.test(binding.file)) throw Error("Choose a JPEG, PNG, WebP, GIF or AVIF image.");
  } else if (/\.(csv|tsv|xlsx)$/i.test(binding.file)) {
    if (!binding.keyColumn || !binding.key || !binding.field) throw Error("Enter the key column, record key, and field column.");
  } else if (!/\.(txt|md)$/i.test(binding.file)) throw Error("Choose a CSV, TSV, XLSX, TXT or Markdown source.");
  return binding;
}
const contentSourceValidateState = projectValidateState;
projectValidateState = function (raw, ...args) {
  const state = contentSourceValidateState(raw, ...args);
  if (raw.contentLinks === undefined) return state;
  if (!Array.isArray(raw.contentLinks) || raw.contentLinks.length > contentSourceMaxLinks) throw Error("Invalid content links.");
  const links = raw.contentLinks.map(contentSourceBinding);
  if (new Set(links.map((link) => link.id)).size !== links.length ||
      new Set(links.map((link) => JSON.stringify([link.slideId, link.kind, link.target]))).size !== links.length)
    throw Error("Duplicate content link.");
  if (links.length) state.contentLinks = links;
  return state;
};
const contentSourceProjectPack = projectPack;
projectPack = function (playback = false) {
  const pack = contentSourceProjectPack(playback);
  if (playback) delete pack.state.contentLinks;
  return pack;
};
function contentSourceEditableText(node) {
  return vbIsText(node) && !projectFind({ tree: node.children || [] }, (child) => vbIsText(child)).length;
}
function contentSourceTarget(state, link, forWrite = true) {
  const slide = state.slides.find((item) => item.id === link.slideId);
  if (!slide) throw Error("The linked slide is unavailable.");
  if (forWrite && (state.editLocked || slide.editLocked)) throw Error("Unlock the linked slide before syncing.");
  const entries = spEntries(slide, state);
  if (link.kind === "image") {
    const entry = entries.find((item) => item.object === link.target && item.media?.kind === "image");
    if (!entry) throw Error("The linked image has been removed or replaced.");
    if (forWrite && spProtected(entry)) throw Error("The linked image is locked.");
    return { slide, media: entry.media };
  }
  const found = [];
  projectWalk(slide.tree, (node, path) => {
    if (node.attrs?.[contentSourceMarker] === link.target && contentSourceEditableText(node)) found.push({ node, path });
  });
  if (found.length !== 1) throw Error(found.length ? "The linked text target is duplicated. Assign the link again." : "The linked text was removed. Assign the link again.");
  const { node, path } = found[0];
  const root = entries.find((item) => item.node === slide.tree[path[0]]);
  if (forWrite && root && spProtected(root)) throw Error("The linked block is locked.");
  return { slide, node };
}
function contentSourceLink(state, operation) {
  const slide = editingSlide(state, operation.slideId);
  const links = state.contentLinks || [];
  const input = operation.binding;
  const node = input?.kind === "text" && projectAt(slide, operation.path);
  if (input?.kind === "text" && (!node || !contentSourceEditableText(node))) throw Error("Select a text block first.");
  const marker = node && node.attrs?.[contentSourceMarker];
  const unique = marker && projectFind(slide, (item) => item.attrs?.[contentSourceMarker] === marker).length === 1;
  const target = node ? unique ? marker : projectID("content") : input?.target;
  const previous = links.find((link) => link.slideId === slide.id && link.kind === input?.kind && link.target === target);
  if (node && marker !== target) (node.attrs ??= {})[contentSourceMarker] = target;
  const binding = contentSourceBinding({ ...input, id: previous?.id || projectID("link"), slideId: slide.id, target });
  contentSourceTarget(state, binding);
  state.contentLinks = links.filter((link) => link !== previous).concat(binding);
  return binding;
}
editingRegisterOperation("content-source.link", contentSourceLink);
function contentSourceKey(link) {
  return JSON.stringify([link.kind, link.file, link.sheet, link.keyColumn, link.key, link.field]);
}
function contentSourceApprovalKey(link) {
  return link.group ? "group:" + link.group : contentSourceKey(link);
}
function contentSourceLabel(link) {
  return link.field ? link.field.replaceAll("_", " ") + " · " + link.key : link.file;
}
function contentSourceReusable(state) {
  const sources = new Map();
  for (const link of state.contentLinks || []) {
    const key = JSON.stringify([contentSourceKey(link), link.group]);
    const source = sources.get(key) || { links: [], donor: null };
    sources.set(key, source);
    source.links.push(link);
    if (source.donor) continue;
    try {
      const { media } = contentSourceTarget(state, link, false);
      if (!media || (mediaSafePath(media.src) && mediaBlobs.has(media.src))) source.donor = link;
    } catch {
      // A removed destination can still supply a mapping for another block.
    }
  }
  return [...sources.values()];
}
editingRegisterOperation("content-source.reuse", (state, operation, created) => {
  const source = state.contentLinks?.find((link) => link.id === operation.sourceId);
  if (!source) throw Error("The saved source is no longer available.");
  const slide = editingSlide(state, operation.slideId);
  let { target, path } = operation;
  let text;
  if (operation.insert) {
    const { node, media } = contentSourceTarget(state, source, false);
    if (media) {
      if (!mediaSafePath(media.src) || !mediaBlobs.has(media.src))
        throw Error("Sync the source image before adding it to a slide.");
      if ((state.mediaObjects?.[slide.id]?.length || 0) >= 30)
        throw Error("This slide already has 30 media objects.");
      target = projectID("object");
      state.mediaObjects ??= {};
      (state.mediaObjects[slide.id] ??= []).push({
        id: target,
        media: { ...mediaDefaults, src: media.src, name: media.name, kind: "image", layout: "inset",
          canvas: ceObject({ placement: { x: .25, y: .25, w: .5, h: .5 } }) },
      });
    } else {
      editingOperations.get("block.create")(state, { type: "block.create", slideId: slide.id, kind: "text" }, created);
      path = (slide.tree.length - 1) + ".children.0";
      text = contentSourceText(node);
    }
  } else if (operation.kind !== source.kind) {
    throw Error("Select a block that matches the saved source.");
  }
  const binding = contentSourceLink(state, { slideId: slide.id, path, binding: { ...source, target } });
  if (text !== undefined) contentSourceReplace(state, binding, text);
});
editingRegisterOperation("content-source.unlink", (state, operation) => {
  if (state.editLocked) throw Error("Unlock the presentation before removing links.");
  const links = (state.contentLinks || []).filter((link) => link.id !== operation.id);
  if (links.length) state.contentLinks = links;
  else delete state.contentLinks;
});
function contentSourceReplace(state, link, value) {
  const { slide, node, media } = contentSourceTarget(state, link);
  if (media) { media.src = value; return; }
  // Preserve the text container and its first run's inline styling.
  let run = node;
  while (run.children?.length === 1 && ["span", "strong", "em", "b", "i", "a", "u"].includes(run.children[0].tag)) run = run.children[0];
  run.children = value.split(/\r?\n/).flatMap((text, index) => index ? [{ tag: "br", attrs: {}, children: [] }, { text }] : [{ text }]);
  if (projectHeading(slide)?.node === node && value.trim()) slide.title = value.trim().slice(0, 500);
}
editingRegisterOperation("content-source.sync", (state, operation) => {
  if (!Array.isArray(operation.changes) || !operation.changes.length || operation.changes.length > contentSourceMaxLinks)
    throw Error("Invalid content sync selection.");
  const links = new Map((state.contentLinks || []).map((link) => [link.id, link]));
  for (const { id, value } of operation.changes) {
    const link = links.get(id);
    if (!link || typeof value !== "string" || value.length > 10000 ||
        (link.kind === "image" && (!mediaSafePath(value) || !mediaBlobs.has(value)))) throw Error("A linked update is no longer available.");
    contentSourceReplace(state, link, value);
  }
});
function contentSourceText(node) {
  if (node.tag === "br") return "\n";
  if (typeof node.text === "string") return node.text;
  return (node.children || []).map(contentSourceText).join("");
}
function contentSourceUnreadable(error) {
  return error?.name === "NotReadableError" ||
    /the requested file could not be read/i.test(error?.message || "");
}
function contentSourceReadFiles(getFile, freshHandles) {
  const files = new Map();
  let bytes = 0;
  const reserve = (size) => {
    bytes += size;
    if (bytes > 64 * 1024 * 1024) throw Error("This sync exceeds the 64 MiB source scan budget.");
  };
  async function snapshot(path) {
    for (let attempt = 0; ; attempt++) {
      try {
        const source = await getFile(path);
        if (!source) throw Error("Missing file “" + path + "”.");
        if (source.size > contentSourceFileLimit) throw Error("Use source files of 8 MiB or less.");
        const data = await source.arrayBuffer();
        reserve(data.byteLength);
        // Keep reviewed bytes independent of later writes to the source file.
        return new Blob([data], { type: source.type });
      } catch (error) {
        if (freshHandles && attempt === 0 && contentSourceUnreadable(error)) continue;
        if (contentSourceUnreadable(error) || ["NotAllowedError", "SecurityError"].includes(error.name))
          throw Object.assign(Error("The file changed or folder access was lost. Choose Select folder to read it again."), { reconnect: true });
        throw error;
      }
    }
  }
  const read = (path) => {
    if (!files.has(path)) files.set(path, (async () => {
      const file = await snapshot(path);
      if (/\.xlsx$/i.test(path)) return contentSourceWorkbook(file, reserve);
      if (/\.(csv|tsv)$/i.test(path)) return contentSourceDelimited(await file.text(), /\.tsv$/i.test(path) ? "\t" : ",");
      if (/\.(txt|md)$/i.test(path)) return (await file.text()).replace(/\r\n?/g, "\n").trim();
      if (!/\.(jpe?g|png|webp|gif|avif)$/i.test(path) || file.type === "image/svg+xml") throw Error("Unsupported image format.");
      const signature = new Uint8Array(await file.slice(0, 12).arrayBuffer());
      const byteText = new TextDecoder().decode(signature);
      const extension = path.split(".").at(-1).toLowerCase();
      const valid = /^jpe?g$/.test(extension) ? signature[0] === 255 && signature[1] === 216 && signature[2] === 255
        : extension === "png" ? signature[0] === 137 && byteText.slice(1, 4) === "PNG"
        : extension === "gif" ? /^GIF8[79]a/.test(byteText)
        : extension === "webp" ? byteText.startsWith("RIFF") && byteText.slice(8) === "WEBP"
        : /ftypavi[fs]/.test(byteText);
      if (!valid) throw Error("The image bytes do not match the filename.");
      await cbValidateImage(file);
      const digest = await pmHash(file);
      if (!digest) throw Error("This browser cannot verify image changes.");
      return { file, digest };
    })());
    return files.get(path);
  };
  return async (link) => {
    const source = await read(link.file);
    if (link.kind === "image" || typeof source === "string") return source;
    const rows = typeof source === "function" ? await source(link.sheet) : source;
    return contentSourceField(rows, link);
  };
}
async function contentSourcePlan(state, getFile, freshHandles = false) {
  const read = contentSourceReadFiles(getFile, freshHandles), groups = new Map(), hashes = new Map();
  const values = new Map();
  for (const link of state.contentLinks || []) {
    const key = contentSourceApprovalKey(link);
    if (!groups.has(key)) groups.set(key, {
      label: link.group || contentSourceLabel(link),
      changes: [], errors: [], affected: new Set(), warning: false,
    });
    const group = groups.get(key);
    try {
      const { slide, node, media } = contentSourceTarget(state, link);
      const source = contentSourceKey(link);
      if (!values.has(source)) values.set(source, read(link));
      const incoming = await values.get(source);
      const current = media?.src ?? contentSourceText(node);
      if (media) {
        const previous = mediaBlobs.get(current);
        if (previous && !hashes.has(current)) hashes.set(current, pmHash(previous).catch((error) => {
          // A browser-backed copy of the old image may expire when its file is replaced.
          if (!contentSourceUnreadable(error)) throw error;
          return undefined;
        }));
        if (previous && await hashes.get(current) === incoming.digest) continue;
      } else {
        if (incoming.length > 10000) throw Error("Linked text must be at most 10,000 characters.");
        if (incoming === current) continue;
        if ((!incoming && current) || incoming.length > Math.max(current.length * 1.4, current.length + 18) ||
            incoming.split("\n").length > current.split("\n").length) group.warning = true;
      }
      if (media) group.warning = true;
      group.affected.add(link.slideId);
      group.changes.push({ link, title: slide.title, current, incoming });
    } catch (error) {
      group.affected.add(link.slideId);
      if (error.reconnect) group.reconnect = true;
      group.errors.push(link.file + " · " + error.message);
    }
  }
  return [...groups.values()].filter((group) => group.changes.length || group.errors.length);
}
