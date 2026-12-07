async function revisionDigest(state) {
  const result = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(state)));
  return Array.from(new Uint8Array(result), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
const revisionSlideMaps = [
  ["media"], ["mediaObjects"], ["design", "slides"], ["audio", "slides"],
  ["audio", "advancement", "overrides"], ["backgrounds", "slides"], ["backgroundEffects", "slides"],
  ["visibility", "slides"], ["visibility", "groups"],
];
function revisionMap(state, path) {
  return path.reduce((value, key) => value?.[key], state);
}
function revisionSignature(value) {
  return JSON.stringify(value, (_, item) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item);
}
function revisionSlideValue(state, slide) {
  const { group, ...content } = slide;
  return [content, ...revisionSlideMaps.map((path) => revisionMap(state, path)?.[slide.id])];
}
function revisionOrder(state) {
  return state.sections.flatMap((section) =>
    state.slides.filter((slide) => slide.group === section.id).map((slide) => [slide.id, section.id]));
}
async function revisionManifest(state) {
  state = projectValidateState(state);
  const hashes = await Promise.all(state.slides.map(async (slide) =>
    [slide.id, await revisionDigest(revisionSignature(revisionSlideValue(state, slide)))]));
  return { hashes: Object.fromEntries(hashes), order: revisionOrder(state) };
}
function revisionBases() {
  try { return JSON.parse(localStorage.getItem("studio-ai-revision-bases-v1")) || []; }
  catch { return []; }
}
function revisionRememberBase(projectId, digest, manifest) {
  try {
    const prior = revisionBases().filter((item) => item.projectId !== projectId || item.digest !== digest);
    localStorage.setItem("studio-ai-revision-bases-v1", JSON.stringify([...prior.slice(-11), { projectId, digest, manifest }]));
  } catch { /* Select changes explicitly when local storage is unavailable. */ }
}
function revisionOrderChanged(before, after) {
  const available = new Set(after.map(([id]) => id));
  const common = new Set(before.map(([id]) => id).filter((id) => available.has(id)));
  return revisionSignature(before.filter(([id]) => common.has(id))) !==
    revisionSignature(after.filter(([id]) => common.has(id)));
}
function revisionChanges(current, incoming, base) {
  const rows = [];
  const currentOrder = new Map(current.order), incomingOrder = new Map(incoming.order);
  const ids = new Set([...incomingOrder.keys(), ...currentOrder.keys()]);
  for (const id of ids) {
    const old = Object.hasOwn(current.hashes, id) ? current.hashes[id] : undefined;
    const next = Object.hasOwn(incoming.hashes, id) ? incoming.hashes[id] : undefined;
    const original = base && Object.hasOwn(base.hashes, id) ? base.hashes[id] : undefined;
    if (old === next || base && next === original) continue;
    const conflict = !!base && old !== original;
    rows.push({ id, kind: !old ? "Added" : !next ? "Removed" : "Changed", conflict });
  }
  return {
    rows,
    reorder: (revisionOrderChanged(current.order, incoming.order) &&
      revisionOrderChanged(base?.order || current.order, incoming.order)) ||
      incoming.order.some(([id]) => !currentOrder.has(id) && !(base && Object.hasOwn(base.hashes, id))),
    orderConflict: !!base && revisionOrderChanged(base.order, current.order),
  };
}
function revisionMerge(current, incoming, selected, reorder) {
  const state = projectCopy(current);
  const proposed = new Map(incoming.slides.map((slide) => [slide.id, slide]));
  const slides = new Map(state.slides.map((slide) => [slide.id, slide]));
  const archived = new Set(state.sectionTrash.flatMap((item) => item.slides.map((slide) => slide.id)));
  for (const id of selected) {
    const slide = proposed.get(id);
    if (slide) {
      if (archived.has(id)) throw new Error("Restore the selected slide’s archived section before applying this proposal.");
      slides.set(id, { ...projectCopy(slide), group: slides.get(id)?.group || slide.group });
    } else slides.delete(id);
    for (const path of revisionSlideMaps) {
      const value = revisionMap(incoming, path);
      if (slide && value && Object.hasOwn(value, id)) {
        // Create the same container shape as the source when this is its first slide override.
        let target = state, source = incoming;
        for (const key of path) {
          source = source[key];
          if (!target[key]) target[key] = Object.fromEntries(Object.entries(source).filter(([, entry]) =>
            entry === null || typeof entry !== "object").map(([name, entry]) => [name, entry]));
          target = target[key];
        }
        Object.defineProperty(target, id, { value: projectCopy(value[id]), enumerable: true, writable: true, configurable: true });
      } else {
        const target = revisionMap(state, path);
        if (target) delete target[id];
      }
    }
  }
  state.trash = state.trash.filter((slide) => !selected.has(slide.id) || !slides.has(slide.id));
  if (reorder) {
    const order = revisionOrder(incoming).filter(([id]) => slides.has(id));
    const reordered = new Set(order.map(([id]) => id));
    for (const [id, group] of order) slides.get(id).group = group;
    const orderedSlides = order.map(([id]) => slides.get(id));
    let index = 0;
    state.slides = [...slides.values()].map((slide) => reordered.has(slide.id) ? orderedSlides[index++] : slide);
  } else state.slides = [...slides.values()];
  const sectionIds = new Set([...state.sections, ...state.sectionTrash.map((item) => item.section)].map((section) => section.id));
  const needed = new Set(state.slides.map((slide) => slide.group).filter((id) => !sectionIds.has(id)));
  state.sections.push(...incoming.sections.filter((section) => needed.has(section.id)).map(projectCopy));
  const sectionsById = new Map(state.sections.map((section) => [section.id, section]));
  if (state.slides.some((slide) => !sectionsById.has(slide.group)))
    throw new Error("Restore the destination section before applying changes to its slides.");
  if (!state.slides.some((slide) => !slide.hidden && !sectionsById.get(slide.group).hidden))
    throw new Error("Keep at least one visible slide in a visible section.");
  if (reorder) {
    const sections = new Map(state.sections.map((section) => [section.id, section]));
    const order = incoming.sections.filter((section) => sections.has(section.id)).map((section) => sections.get(section.id));
    const ordered = new Set(order.map((section) => section.id));
    let index = 0;
    state.sections = state.sections.map((section) => ordered.has(section.id) ? order[index++] : section);
  }
  const active = new Set(slides.keys());
  const omitted = new Set([...current.slides, ...incoming.slides].map((slide) => slide.id).filter((id) => !active.has(id)));
  for (const loop of Object.values(state.loops)) loop.slideIds = loop.slideIds.filter((id) => !omitted.has(id));
  for (const section of state.sections) {
    const loop = Object.hasOwn(state.loops, section.id) && state.loops[section.id];
    if (!loop || section.endBehavior) continue;
    const before = current.slides.filter((slide) => slide.group === section.id).map((slide) => slide.id);
    const after = state.slides.filter((slide) => slide.group === section.id).map((slide) => slide.id);
    if (before.length === after.length && before.every((id, index) => id === after[index])) continue;

    // Preserve excluded slides and cross-section playlist entries while updating the local order.
    const previous = new Set(before), local = new Set(after), included = new Set(loop.slideIds);
    const ordered = after.filter((id) => included.has(id) || !previous.has(id));
    let index = 0;
    loop.slideIds = loop.slideIds
      .filter((id) => !previous.has(id) || local.has(id))
      .map((id) => local.has(id) ? ordered[index++] : id)
      .concat(ordered.slice(index));
  }
  for (const slide of state.slides) {
    for (const item of Object.values(state.design?.slides?.[slide.id]?.objects || {})) {
      if (item.action?.type === "slide" && omitted.has(item.action.slideId)) delete item.action;
    }
  }
  if (state.viewerDefaults?.holdingScreen?.kind === "slide" && !active.has(state.viewerDefaults.holdingScreen.slideId))
    state.viewerDefaults.holdingScreen = { kind: "builtin" };
  return projectValidateState(state);
}
