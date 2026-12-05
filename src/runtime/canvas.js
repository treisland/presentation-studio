// Optional canvas data augments the original one-media layout without rewriting it.
let ceRelocate = null;
let ceSelected = "primary",
  ceDrag = null,
  ceLockAction = false;
const ceClamp = (value, min, max, fallback) =>
  Math.max(
    min,
    Math.min(max, Number.isFinite(Number(value)) ? Number(value) : fallback),
  );
function cePlacement(raw) {
  if (!raw) return null;
  const w = ceClamp(raw.w, 0.05, 1, 0.35),
    h = ceClamp(raw.h, 0.05, 1, 0.4);
  return {
    x: ceClamp(raw.x, 0, 1 - w, 0.6),
    y: ceClamp(raw.y, 0, 1 - h, 0.5),
    w,
    h,
  };
}
function ceObject(raw = {}) {
  return {
    placement: cePlacement(raw.placement),
    locked: !!raw.locked,
    hidden: !!raw.hidden,
    z: Math.round(ceClamp(raw.z, 0, 1000, 3)),
    crop: {
      x: ceClamp(raw.crop?.x, 0, 100, 50),
      y: ceClamp(raw.crop?.y, 0, 100, 50),
    },
  };
}
const ceMediaValidate = mediaValidate;
mediaValidate = function (raw) {
  const result = ceMediaValidate(raw);
  for (const [id, cfg] of Object.entries(result.slides))
    if (raw.slides[id].canvas) cfg.canvas = ceObject(raw.slides[id].canvas);
  return result;
};
const ceValidate = projectValidateState;
projectValidateState = function (raw, nested = false) {
  const state = ceValidate(raw, nested);
  state.editLocked = !!raw.editLocked;
  state.mediaObjects = {};
  const originals = [
    ...(raw.slides || []),
    ...(raw.trash || []),
    ...(raw.sectionTrash || []).flatMap((s) => s.slides || []),
  ];
  for (const model of [
    ...state.slides,
    ...state.trash,
    ...(state.sectionTrash || []).flatMap((s) => s.slides),
  ])
    model.editLocked = !!originals.find((s) => s.id === model.id)?.editLocked;
  for (const [id, objects] of Object.entries(raw.mediaObjects || {})) {
    if (!/^[\w-]+$/.test(id) || !Array.isArray(objects) || objects.length > 30)
      throw new Error("Invalid media object list.");
    const seen = new Set();
    state.mediaObjects[id] = objects.map((item) => {
      if (!item || !/^object-[\w-]+$/.test(item.id) || seen.has(item.id))
        throw new Error("Invalid media object identity.");
      seen.add(item.id);
      const cfg = mediaValidate({
        schemaVersion: 1,
        slides: { object: item.media },
      }).slides.object;
      cfg.canvas = ceObject({
        ...cfg.canvas,
        placement: cfg.canvas?.placement || { x: 0.6, y: 0.5, w: 0.35, h: 0.4 },
      });
      cfg.advance = "fixed";
      return { id: item.id, media: cfg };
    });
  }
  return state;
};
function ceObjects(id = projectSelected) {
  return projectState.mediaObjects?.[id] || [];
}
function ceConfig(object = ceSelected, id = projectSelected) {
  return object === "primary"
    ? projectState.media[id]
    : ceObjects(id).find((o) => o.id === object)?.media;
}
function ceFigureConfig(figure) {
  return ceConfig(
    figure.dataset.objectId || "primary",
    figure.closest(".slide")?.dataset.mediaId ||
      mfState?.slide?.dataset.mediaId,
  );
}
function ceLocked(id = projectSelected, object = null) {
  return (
    projectPlayback ||
    projectState.editLocked ||
    projectModel(id)?.editLocked ||
    (object && ceConfig(object, id)?.canvas?.locked)
  );
}
function cePrimaryProtected(id = projectSelected) {
  return !!ceConfig('primary',id) && (ceLocked(id,'primary') || !!spMeta('media-primary',projectState,id).locked);
}
function ceViolates(before, after) {
  if (ceLockAction) return false;
  if (before.editLocked)
    return JSON.stringify(before) !== JSON.stringify(after);
  const find = (state, id) =>
    [
      ...state.slides,
      ...state.trash,
      ...(state.sectionTrash || []).flatMap((s) => s.slides),
    ].find((s) => s.id === id);
  for (const model of [
    ...before.slides,
    ...before.trash,
    ...(before.sectionTrash || []).flatMap((s) => s.slides),
  ]) {
    if (
      model.editLocked &&
      (JSON.stringify(model) !== JSON.stringify(find(after, model.id)) ||
        JSON.stringify(before.media[model.id]) !==
          JSON.stringify(after.media[model.id]) ||
        JSON.stringify(before.mediaObjects?.[model.id]) !==
          JSON.stringify(after.mediaObjects?.[model.id]) ||
        JSON.stringify(before.sections.find((s) => s.id === model.group)) !==
          JSON.stringify(after.sections.find((s) => s.id === model.group)))
    )
      return true;
    const items = [
      { id: "primary", media: before.media[model.id] },
      ...(before.mediaObjects?.[model.id] || []),
    ];
    for (const item of items)
      if (item.media?.canvas?.locked) {
        const next =
          item.id === "primary"
            ? after.media[model.id]
            : after.mediaObjects?.[model.id]?.find((o) => o.id === item.id)
                ?.media;
        if (
          !find(after, model.id) ||
          JSON.stringify(next) !== JSON.stringify(item.media)
        )
          return true;
      }
  }
  return false;
}
const cePush = projectPush;
projectPush = function (before) {
  if (ceViolates(before, projectState)) {
    projectState = projectCopy(before);
    projectMessage("Unlock the protected slide or object before changing it.");
    return;
  }
  cePush(before);
};
for (const direction of ["undo", "redo"]) {
  const operation = direction === "undo" ? projectUndo : projectRedo;
  const guarded = function () {
    const target = (direction === "undo" ? projectPast : projectFuture).at(-1);
    if (target && ceViolates(projectState, target)) {
      projectMessage("Unlock protected content before undo or redo.");
      return;
    }
    operation();
  };
  if (direction === "undo") projectUndo = guarded;
  else projectRedo = guarded;
}
const ceApply = mediaApply;
function ceStyle(figure, cfg, slide) {
  const c = cfg.canvas;
  if (!c) return;
  figure.dataset.objectId = figure.dataset.objectId || "primary";
  figure.hidden = c.hidden;
  figure.classList.toggle("ce-hidden", c.hidden);
  figure.style.zIndex =
    cfg.layout === "background" &&
    !c.placement &&
    figure.dataset.objectId === "primary"
      ? 0
      : c.z;
  figure.style.setProperty("--media-pos", c.crop.x + "% " + c.crop.y + "%");
  if (c.placement) {
    const p = c.placement;
    figure.classList.add("ce-floating");
    Object.assign(figure.style, {
      left: p.x * 100 + "%",
      top: p.y * 100 + "%",
      width: p.w * 100 + "%",
      height: p.h * 100 + "%",
      right: "auto",
      bottom: "auto",
    });
    if (figure.dataset.objectId === "primary") {
      slide.classList.add("ce-free");
    }
  }
}
mediaApply = function (slide) {
  slide
    .querySelectorAll(
      ':scope > [data-object-id]:not([data-object-id="primary"])',
    )
    .forEach((el) => el.remove());
  slide.classList.remove("ce-free");
  ceApply(slide);
  const id = slide.dataset.mediaId,
    primary = slide.querySelector(":scope > .media-box");
  if (primary) {
    primary.dataset.objectId = "primary";
    ceStyle(primary, mediaGetAssignment(id), slide);
  }
  if (!projectReady) return;
  const original = mediaConfig.slides[id];
  try {
    for (const item of ceObjects(id)) {
      mediaConfig.slides[id] = item.media;
      const holder = document.createElement("section");
      holder.dataset.mediaId = id;
      ceApply(holder);
      const figure = holder.querySelector(".media-box");
      if (!figure) continue;
      figure.dataset.objectId = item.id;
      slide.append(figure);
      ceStyle(figure, item.media, slide);
      if (mfSettings().enabled && !figure.querySelector(".mf-expand")) {
        const b = mfAction(figure);
        figure.append(b);
      }
    }
  } finally {
    if (original) mediaConfig.slides[id] = original;
    else delete mediaConfig.slides[id];
  }
};
const cePlay = mediaPlayCurrent;
mediaPlayCurrent = function () {
  cePlay();
  if (mfState) return;
  const slide = slides[index];
  for (const v of slide?.querySelectorAll(
    '[data-object-id]:not([data-object-id="primary"]) video',
  ) || []) {
    const cfg = ceFigureConfig(v.closest("figure"));
    if (playing && cfg?.autoplay && !cfg.canvas?.hidden)
      v.play().catch(() => {});
    else if (!playing) v.pause();
  }
};
const cePack = projectPack;
projectPack = function (playback = false) {
  const p = cePack(playback);
  if (playback) {
    const ids = new Set(p.state.slides.map((s) => s.id));
    p.state.mediaObjects = Object.fromEntries(
      Object.entries(p.state.mediaObjects || {}).filter(([id]) => ids.has(id)),
    );
  }
  return p;
};
function ceChange(fn) {
  if (ceLocked(projectSelected, ceSelected)) {
    projectMessage("This presentation, slide, or object is locked.");
    return;
  }
  projectChange(fn);
}
function ceSetConfig(cfg, object = ceSelected, id = projectSelected) {
  if (object === "primary") projectState.media[id] = cfg;
  else {
    const item = ceObjects(id).find((o) => o.id === object);
    if (item) item.media = cfg;
  }
}
function ceFigure(root = projectPreviewNode) {
  return root?.querySelector('.media-box[data-object-id="' + ceSelected + '"]');
}
function ceDefaultRect(figure) {
  // Rotation is retained separately in design metadata. Do not save its expanded
  // screen bounds as placement and then apply the same rotation a second time.
  const style = figure.style, properties = ['rotate','transform'];
  const previous = properties.map(name => [name,style.getPropertyValue(name),style.getPropertyPriority(name)]);
  try {
    for (const name of properties) style.setProperty(name,'none','important');
    const slide = figure.closest(".slide"),
      r = figure.getBoundingClientRect(),
      s = slide.getBoundingClientRect();
    return cePlacement({
      x: (r.left - s.left) / s.width,
      y: (r.top - s.top) / s.height,
      w: r.width / s.width,
      h: r.height / s.height,
    });
  } finally {
    for (const [name,value,priority] of previous) {
      if (value) style.setProperty(name,value,priority);
      else style.removeProperty(name);
    }
  }
}
function ceSelect(id) {
  ceSelected = id;
  cePanel();
  ceDecorate(projectPreviewNode);
}
function cePanel() {
  if (!$("ce-objects") || !projectReady) return;
  const list = $("ce-objects");
  list.replaceChildren();
  for (const item of [
    { id: "primary", media: projectState.media[projectSelected] },
    ...ceObjects(),
  ]) {
    if (!item.media) continue;
    const b = document.createElement("button");
    b.type = "button";
    b.textContent =
      (item.media.canvas?.locked ? "🔒 " : "") +
      (item.media.canvas?.hidden ? "Hidden · " : "") +
      (item.media.name || item.id);
    b.setAttribute("aria-pressed", String(item.id === ceSelected));
    b.onclick = () => ceSelect(item.id);
    list.append(b);
  }
  const cfg = ceConfig(),
    c = ceObject(cfg?.canvas);
  $("ce-grid").disabled =
    !cfg || vbMode !== "edit" || ceLocked(projectSelected, ceSelected);
  $("ce-selected").textContent = cfg ? cfg.name : "No media selected";
  $("ce-replace").textContent = cfg ? "Replace " + (cfg.name || "selected media") + "…" : "Replace selected media…";
  $("ce-replace").disabled = !cfg || ceLocked(projectSelected, ceSelected);
  $("ce-upload").disabled = ceLocked();
  for (const key of ["x", "y", "w", "h"])
    $("ce-" + key).value =
      Math.round(
        (c.placement || { x: 0.6, y: 0.5, w: 0.35, h: 0.4 })[key] * 1000,
      ) / 10;
  $("ce-object-lock").textContent = c.locked ? "Unlock object" : "Lock object";
  $("ce-slide-lock").textContent = projectModel()?.editLocked
    ? "Unlock slide"
    : "Lock slide";
  $("ce-project-lock").textContent = projectState.editLocked
    ? "Unlock presentation"
    : "Make presentation read-only";
  $("ce-hidden").checked = c.hidden;
  $("ce-fit").value = cfg?.fit || "contain";
  $("ce-caption").value = cfg?.caption || "";
  $("ce-alt").value = cfg?.alt || "";
  $("ce-readonly").textContent = ceLocked()
    ? "🔒 Read-only selection: unlock to edit."
    : "Drop files on the preview or select a media object. Shift + arrows nudges faster. Escape cancels a gesture.";
}
function ceDecorate(root) {
  if (!root) return;
  root.querySelector(".ce-guides")?.remove();
  root
    .querySelectorAll(".ce-handle,.ce-placement-handle")
    .forEach((el) => el.remove());
  for (const figure of root.querySelectorAll(".media-box")) {
    figure.classList.toggle(
      "ce-selected",
      vbMode === "edit" && figure.dataset.objectId === ceSelected,
    );
    figure.tabIndex = 0;
    if (
      vbMode === "edit" &&
      figure.dataset.objectId === ceSelected &&
      !ceLocked(projectSelected, ceSelected)
    ) {
      const handle = document.createElement("button");
      handle.type = "button";
      handle.className = "ce-placement-handle";
      handle.append(workbenchIcon('card'),document.createTextNode('Placement'),workbenchIcon('chevron'));
      handle.title = "Drag to a placement zone, or click to choose";
      handle.setAttribute("aria-label", "Change media placement");
      handle.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!ceRelocate) ceBeginPlacement();
      };
      figure.append(handle);
    }

    if (
      vbMode === "edit" &&
      figure.dataset.objectId === ceSelected &&
      !ceLocked(projectSelected, ceSelected) &&
      ceConfig()?.canvas?.placement
    ) {
      for (const corner of ["move", "nw", "ne", "sw", "se"]) {
        const h = document.createElement("button");
        h.type = "button";
        h.className = "ce-handle ce-" + corner;
        if(corner!=="move")h.dataset.corner = corner;
        h.setAttribute("aria-label", corner==="move"?"Move media":"Resize media " + corner);
        h.title=corner==="move"?"Move media. Arrow keys move; Shift moves faster.":"Resize media "+corner;
        if(corner==="move")h.textContent="⠿";
        figure.append(h);
      }
    }
  }
  root.querySelector(".slide").inert = vbMode === "edit" && ceLocked();
  if (vbMode === "edit" && ceLocked()) {
    root
      .querySelectorAll("[contenteditable]")
      .forEach((el) => el.removeAttribute("contenteditable"));
    root.querySelector(".slide").inert = true;
  }
}
const cePreview = projectPreview;
projectPreview = function (...args) {
  if (ceRelocate) ceCancelPlacement();
  cePreview(...args);
  ceDecorate(projectPreviewNode);
  cePanel();
};
function ceGesture(e) {
  const root = projectPreviewNode,
    figure = e.target.closest(".media-box");
  if (!root?.contains(figure) || vbMode !== "edit" || e.button !== 0 || weSpace) return;
  if (e.target.closest(".ce-placement-handle")) {
    e.preventDefault();
    e.stopImmediatePropagation();
    vbEnd(false);
    ceBeginPlacement(e);
    return;
  }
  e.preventDefault();
  e.stopImmediatePropagation();
  vbEnd(false);
  ceSelect(figure.dataset.objectId || "primary");
  figure.focus({ preventScroll: true });
  if (ceLocked(projectSelected, ceSelected)) return;
  const cfg = ceConfig(),
    corner = e.target.dataset.corner,
    crop = !e.target.closest('.ce-move') && $("ce-crop").checked && cfg.kind === "image";
  const pending = !cfg.canvas?.placement && !corner && !crop;
  if (pending && cePrimaryProtected()) return;
  projectFlush();
  const slide = figure.closest(".slide"),
    bounds = slide.getBoundingClientRect(),
    p = cfg.canvas?.placement || ceDefaultRect(figure);
  ceDrag = {
    figure,
    id: projectSelected,
    object: ceSelected,
    root,
    bounds,
    p,
    startX: e.clientX,
    startY: e.clientY,
    corner,
    crop,
    oldCrop: ceObject(cfg.canvas).crop,
    next: projectCopy(p),
    nextCrop: ceObject(cfg.canvas).crop,
    snapshot:{projectId:projectMeta.id,revision:editingRevision()},
    pointer: e.pointerId,
    pending,
  };
  if (!pending) ceCaptureDrag(ceDrag);
}
function ceCaptureDrag({ root, figure, pointer }) {
  try {
    root.setPointerCapture(pointer);
  } catch {}
  figure.classList.add("ce-dragging");
  const guides = document.createElement("div");
  guides.className = "ce-guides";
  figure.closest(".slide").append(guides);
}
function ceMove(e) {
  if (ceRelocate?.pointer === e.pointerId) {
    e.preventDefault();
    ceRelocate.moved ||=
      Math.hypot(e.clientX - ceRelocate.x, e.clientY - ceRelocate.y) > 6;
    ceHighlightPlacement(e.clientX, e.clientY);
    return;
  }
  const d = ceDrag;
  if (!d || d.pointer !== e.pointerId) return;
  if(projectSelected!==d.id||projectMeta.id!==d.snapshot.projectId){ceEnd(true);return;}
  if (d.pending) {
    if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) <= 5) return;
    d.pending = false;
    ceCaptureDrag(d);
  }
  e.preventDefault();
  d.lastX=e.clientX;d.lastY=e.clientY;
  const dx = (e.clientX - d.startX) / d.bounds.width,
    dy = (e.clientY - d.startY) / d.bounds.height;
  if (d.crop) {
    d.nextCrop = {
      x: ceClamp(d.oldCrop.x - dx * 100, 0, 100, 50),
      y: ceClamp(d.oldCrop.y - dy * 100, 0, 100, 50),
    };
    d.figure.style.setProperty(
      "--media-pos",
      d.nextCrop.x + "% " + d.nextCrop.y + "%",
    );
    return;
  }
  const p = { ...d.p };
  if (d.corner) {
    const sx = d.corner.includes("w") ? -1 : 1,
      sy = d.corner.includes("n") ? -1 : 1;
    let w = ceClamp(p.w + sx * dx, 0.05, 1, p.w),
      h = ceClamp(p.h + sy * dy, 0.05, 1, p.h);
    if (!e.shiftKey) {
      const ratio = p.w / p.h;
      h = w / ratio;
      if (h > 1) {
        h = 1;
        w = ratio;
      }
    }
    if (sx < 0) p.x += p.w - w;
    if (sy < 0) p.y += p.h - h;
    p.w = w;
    p.h = h;
  } else {
    const next=spMove(d,p,dx,dy,e,d.figure.closest('.slide'),'media-'+d.object);if(!next)return;
    Object.assign(p,next);
  }
  d.next = d.corner?cePlacement(spSnap(p,d.figure.closest('.slide'),'media-'+d.object,true,e.altKey)):p;
  ceStyle(
    d.figure,
    {
      ...ceConfig(d.object, d.id),
      canvas: {
        ...ceObject(ceConfig(d.object, d.id).canvas),
        placement: d.next,
      },
    },
    d.figure.closest(".slide"),
  );
}
function ceEnd(cancel = false) {
  spMoveEnd();
  spClearGuides();
  if (ceRelocate) {
    if (cancel) ceCancelPlacement();
    else if (ceRelocate.pointer !== null) {
      const active =
        ceRelocate.layer.querySelector(".ce-drop-active")?.dataset.dropZone;
      if (ceRelocate.moved) ceFinishPlacement(active);
      else {
        try {
          ceRelocate.root.releasePointerCapture(ceRelocate.pointer);
        } catch {}
        ceRelocate.pointer = null;
        ceRelocate.ignoreClick = true;
        ceRelocate.layer.querySelector("button")?.focus();
      }
    }
    return;
  }
  const d = ceDrag;
  if (!d) return;
  ceDrag = null;
  if (d.pending) return;
  try {
    d.root.releasePointerCapture(d.pointer);
  } catch {}
  d.root.querySelector(".ce-guides")?.remove();
  d.figure.classList.remove("ce-dragging");
  if (cancel) {
    projectPreview();
    return;
  }
  if (
    !d.figure.isConnected ||
    projectSelected !== d.id ||
    ceLocked(d.id, d.object)||projectMeta.id!==d.snapshot.projectId||editingRevision()!==d.snapshot.revision
  )
    {projectPreview();return;}
  if(d.crop?!['x','y'].some(k=>Math.abs(d.nextCrop[k]-d.oldCrop[k])>1e-8):!['x','y','w','h'].some(k=>Math.abs(d.next[k]-d.p[k])>1e-8))return;
  const cfg = ceConfig(d.object, d.id),
    next = {
      ...cfg,
      canvas: {
        ...ceObject(cfg.canvas),
        placement: d.crop ? cfg.canvas?.placement : d.next,
        crop: d.nextCrop,
      },
    };
  projectChange(() => ceSetConfig(next, d.object, d.id));
}
async function ceDrop(files, zone) {
  if (!projectReady || projectDraftPending || mediaExporting || ceLocked() || vbMode !== "edit" || !$("full-editor").open || boothActive)
    return;
  const file = files[0];
  if (files.length !== 1) {
    projectMessage(
      "Drop one image or video at a time. Use Add media for additional objects.",
    );
    return;
  }
  if (
    !file ||
    !["image/", "video/"].some((type) => file.type.startsWith(type)) ||
    file.size > 250 * 1024 * 1024
  ) {
    projectMessage("Choose an image or video up to 250 MB.");
    return;
  }
  if (zone === "replace" && ceLocked(projectSelected, ceSelected)) {
    projectMessage("Unlock the selected object before replacing it.");
    return;
  }
  if (zone !== 'replace' && zone !== 'floating' && cePrimaryProtected()) {
    projectMessage('Unlock the primary media before changing which object uses the structured layout.');
    return;
  }
  if (zone !== "replace" && projectState.media[projectSelected] && ceObjects().length >= 30) {
    projectMessage("A slide supports up to 30 additional media objects.");
    return;
  }
  if ($("fe-confirm").open) return;
  vbEnd(false);
  projectFlush();
  const id = projectSelected, objectID = ceSelected,
    revision = studioEditing.read().revision,
    path = "assets/" + projectID("media") + "-" + mediaFilename(file.name),
    existing = zone === "replace" ? ceConfig(objectID, id) : null;
  if (zone === "replace" && !existing) {
    projectMessage("Select an existing media object to replace.");
    return;
  }
  const cfg = {
    ...mediaDefaults,
    ...existing,
    src: path,
    name: file.name,
    alt: existing?.alt || file.name,
    kind: file.type.startsWith("video/") ? "video" : "image",
  };
  if (zone !== "replace") {
    cfg.layout = "inset";
    cfg.canvas = ceObject({
      placement: zone === "background" ? { x: 0, y: 0, w: 1, h: 1 } :
        { x: zone === "left" ? 0.05 : 0.6, y: 0.5, w: 0.35, h: 0.4 },
      z: zone === "background" ? 0 : 3,
    });
  }
  if (cfg.kind === "image") {
    delete cfg.poster;
    delete cfg.posterName;
  }
  const commit = () => {
    if (!$("full-editor").open || vbMode !== "edit" || boothActive || projectDraftPending || ceLocked(id) ||
        (zone === "replace" && ceLocked(id, objectID)) ||
        (zone !== 'replace' && zone !== 'floating' && cePrimaryProtected(id)) || studioEditing.read().revision !== revision) {
      projectMessage("The project changed or became locked. Choose the media action again.");
      return;
    }
    const oldFrame = projectPreviewNode.querySelector('[data-object-id="primary"]');
    const oldRect = ceConfig('primary',id)?.canvas?.placement || (oldFrame ? ceDefaultRect(oldFrame) : {x:.6,y:.5,w:.35,h:.4});
    mediaRemember(path, file);
    projectChange(() => {
      if (zone === "replace" && existing) {
        ceSetConfig(cfg, objectID, id);
        ceSelected = objectID;
      } else if (projectState.media[id]) {
        const object = {
          id: projectID("object"),
          media: {
            ...cfg,
            canvas: ceObject({
              ...cfg.canvas,
              placement: cfg.canvas?.placement || {
                x: 0.6,
                y: 0.5,
                w: 0.35,
                h: 0.4,
              },
            }),
          },
        };
        projectState.mediaObjects ??= {};
        (projectState.mediaObjects[id] ??= []).push(object);
        ceSelected = object.id;
      } else {
        projectState.media[id] = cfg;
        ceSelected = "primary";
      }
      if (zone !== 'replace' && zone !== 'floating')
        ceApplyPlacement({slideID:id,objectID:ceSelected,rect:cfg.canvas.placement},zone,cfg,oldRect);
    });
    const retained = projectState.media[id]?.src === path || ceObjects(id).some(o => o.media.src === path);
    if (!retained) {
      URL.revokeObjectURL(mediaURLs.get(path));
      mediaURLs.delete(path);
      mediaBlobs.delete(path);
    }
  };
  if (zone === "replace") {
    const figure = ceFigure();
    figure?.classList.add("ce-replace-target");
    projectConfirm("Replace " + (existing.name || "selected media") + "?",
      "Replace only this object's file with " + file.name + ". Its placement and other slide content stay unchanged. Undo restores the previous media.", commit);
    const preview = document.createElement(cfg.kind === "video" ? "video" : "img"), previewURL = URL.createObjectURL(file);
    preview.id = "ce-replacement-preview";
    preview.src = previewURL;
    if (cfg.kind === "video") { preview.controls = true; preview.muted = true; preview.preload = "metadata"; }
    else preview.alt = "Replacement preview: " + file.name;
    $("fe-confirm-message").after(preview);
    $("fe-confirm").addEventListener("close", () => {
      preview.remove();
      URL.revokeObjectURL(previewURL);
      figure?.classList.remove("ce-replace-target");
      if (projectConfirmAction === commit) projectConfirmAction = null;
    }, { once: true });
  } else commit();
}
function ceDropZones(existing = false) {
  const host = $("fe-preview");
  const previous = host.querySelector(".ce-drop-zones");
  if (previous && previous.classList.contains("ce-existing-grid") === existing)
    return previous;
  previous?.remove();
  const layer = document.createElement("div");
  layer.className = "ce-drop-zones" + (existing ? " ce-existing-grid" : "");
  layer.setAttribute("role", "group");
  layer.setAttribute(
    "aria-label",
    existing ? "Change existing media placement" : "Drop media placement",
  );
  const zones = existing
    ? ["left", "right", "background", "floating"]
    : ["replace", "left", "right", "background", "floating"];
  for (const zone of zones) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.dropZone = zone;
    button.textContent = zone === 'replace'?'Replace selected media':(existing ? '' : 'Add · ') + zone[0].toUpperCase() + zone.slice(1);
    if(zone==='replace'){const name=document.createElement('span');name.className='ce-drop-name';name.textContent=ceConfig()?.name||'Selected media';button.title=name.textContent;button.append(name);}
    if (existing) button.onclick = () => ceFinishPlacement(zone);
    layer.append(button);
  }
  if (existing) {
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "ce-placement-cancel";
    cancel.textContent = "Cancel placement (Esc)";
    cancel.onclick = ceCancelPlacement;
    layer.append(cancel);
  }
  host.append(layer);
  return layer;
}
function ceBeginPlacement(event = null) {
  if (
    ceRelocate ||
    ceDrag ||
    boothActive ||
    vbMode !== "edit" ||
    !$("full-editor").open ||
    ceLocked(projectSelected, ceSelected) ||
    !ceConfig()
  )
    return;
  const root = projectPreviewNode,
    figure = ceFigure(root);
  if (!figure) return;
  ceRelocate = {
    root,
    slideID: projectSelected,
    objectID: ceSelected,
    rect: ceDefaultRect(figure),
    pointer: event?.pointerId ?? null,
    x: event?.clientX ?? 0,
    y: event?.clientY ?? 0,
    moved: false,
    layer: ceDropZones(true),
  };
  if (event) {
    try {
      root.setPointerCapture(event.pointerId);
    } catch {}
    ceHighlightPlacement(event.clientX, event.clientY);
  } else ceRelocate.layer.querySelector("button")?.focus();
}
function ceHighlightPlacement(x, y) {
  if (!ceRelocate) return;
  const zone = document.elementFromPoint(x, y)?.closest("[data-drop-zone]");
  ceRelocate.layer
    .querySelectorAll("[data-drop-zone]")
    .forEach((button) =>
      button.classList.toggle("ce-drop-active", button === zone),
    );
}
function ceCancelPlacement() {
  const state = ceRelocate;
  if (!state) return;
  ceRelocate = null;
  state.layer.remove();
  try {
    if (state.pointer !== null) state.root.releasePointerCapture(state.pointer);
  } catch {}
  if (state.root.isConnected)
    ceFigure(state.root)
      ?.querySelector(".ce-placement-handle")
      ?.focus({ preventScroll: true });
}
function ceFinishPlacement(zone) {
  const state = ceRelocate;
  if (!state) return;
  ceCancelPlacement();
  if (
    !["left", "right", "background", "floating"].includes(zone) ||
    !state.root.isConnected ||
    !$("full-editor").open ||
    vbMode !== "edit" ||
    boothActive ||
    projectSelected !== state.slideID ||
    ceLocked(state.slideID, state.objectID)
  )
    return;
  const cfg = ceConfig(state.objectID, state.slideID);
  if (!cfg) return;
  if (
    zone !== "floating" &&
    state.objectID !== "primary" &&
    cePrimaryProtected(state.slideID)
  ) {
    projectMessage(
      "Unlock the primary media before changing which object uses the structured layout.",
    );
    return;
  }
  const oldFrame = state.root.querySelector('[data-object-id="primary"]');
  const oldRect = ceConfig('primary',state.slideID)?.canvas?.placement || (oldFrame
    ? ceDefaultRect(oldFrame)
    : { x: 0.6, y: 0.5, w: 0.35, h: 0.4 });
  projectChange(() => ceApplyPlacement(state,zone,cfg,oldRect));
}
// Both initial file insertion and later placement changes share one atomic model update.
function ceApplyPlacement(state,zone,cfg,oldRect) {
  const primary = projectState.media[state.slideID];
  const next = {
    ...projectCopy(cfg),
    layout: zone === "floating" ? "inset" : zone,
    canvas: {
      ...ceObject(cfg.canvas),
      placement: zone === "floating" ? state.rect : null,
    },
  };
  if (zone === "background") next.canvas.z = 0;
  if (zone !== "floating" && state.objectID !== "primary") {
    const metadata=spData(projectState,state.slideID,true).objects,sourceKey='media-'+state.objectID,sourceMeta=metadata[sourceKey],primaryMeta=metadata['media-primary'];
    projectState.mediaObjects[state.slideID] = ceObjects(
      state.slideID,
    ).filter((o) => o.id !== state.objectID);
    if (primary) {
      const demotedID=projectID('object');
      projectState.mediaObjects[state.slideID].push({
        id: demotedID,
        media: {
          ...projectCopy(primary),
          canvas: { ...ceObject(primary.canvas), placement: oldRect },
        },
      });
      if(primaryMeta)metadata['media-'+demotedID]=primaryMeta;
    }
    delete metadata[sourceKey];delete metadata['media-primary'];
    if(sourceMeta)metadata['media-primary']=sourceMeta;
    projectState.media[state.slideID] = next;
    ceSelected = "primary";
  } else ceSetConfig(next, state.objectID, state.slideID);
}
function ceBind() {
  const panel = document.createElement("details");
  panel.id = "ce-panel";
  panel.className = "hub-brand-group";
  panel.open = true;
  panel.innerHTML =
    '<summary>On-slide media and locks</summary><p id="ce-readonly" role="status"></p><div class="ce-row"><button id="ce-slide-lock">Lock slide</button><button id="ce-project-lock">Make presentation read-only</button></div><div id="ce-objects" aria-label="Media objects"></div><b id="ce-selected"></b><div class="ce-row"><button id="ce-upload">Add media to slide</button><button id="ce-replace">Replace selected media…</button></div><input id="ce-file" type="file" accept="image/*,video/*" hidden><input id="ce-replace-file" type="file" accept="image/*,video/*" hidden><label>Add placement<select id="ce-zone"><option value="floating">Floating</option><option value="left">Left</option><option value="right">Right</option><option value="background">Background</option></select></label><div class="ce-row">' +
    ["x", "y", "w", "h"]
      .map(
        (key) =>
          "<label>" +
          { x: "Left", y: "Top", w: "Width", h: "Height" }[key] +
          ' %<input id="ce-' +
          key +
          '" type="number" min="0" max="100" step="0.5"></label>',
      )
      .join("") +
    '</div><div class="ce-row"><button id="ce-float">Free placement</button><button id="ce-grid">Change placement…</button><button id="ce-reset">Reset to right layout</button></div><label>Image fit<select id="ce-fit"><option value="contain">Fit</option><option value="cover">Fill / crop</option></select></label><label class="fe-check"><input id="ce-crop" type="checkbox"> Drag image to crop (Fill)</label><label>Caption<input id="ce-caption"></label><label>Alternative text<input id="ce-alt"></label><div class="ce-row"><button id="ce-back">Send backward</button><button id="ce-front">Bring forward</button><button id="ce-delete">Delete media</button><button id="ce-object-lock">Lock object</button></div><label class="fe-check"><input id="ce-hidden" type="checkbox"> Hide object</label><p class="fe-hint">Select objects in this list when they overlap. Drag a floating frame to move; use corner handles to resize. Hold Shift for free proportions or Alt to bypass snapping. One gesture is one undo step.</p>';
  const workspace = document.createElement("div");
  workspace.className = "ce-workspace";
  $("fe-preview").before(workspace);
  workspace.append($("fe-preview"), panel);
  const bind = (id, fn) => ($(id).onclick = fn);
  bind("ce-upload", () => {
    if (!ceLocked()) $("ce-file").click();
  });
  bind("ce-replace", () => {
    if (ceConfig() && !ceLocked(projectSelected, ceSelected)) $("ce-replace-file").click();
  });
  $("ce-replace-file").onchange = e => {
    if (e.target.files.length) ceDrop(e.target.files, "replace");
    e.target.value = "";
  };
  $("ce-file").onchange = (e) => {
    if (e.target.files.length) ceDrop(e.target.files, $("ce-zone").value);
    e.target.value = "";
  };
  for (const type of ["slide", "project", "object"])
    bind("ce-" + type + "-lock", () => {
      if (boothActive || projectPlayback) return;
      vbEnd(false);
      ceLockAction = true;
      try {
        projectChange(() => {
          if (type === "project")
            projectState.editLocked = !projectState.editLocked;
          else if (type === "slide") {
            if (projectState.editLocked) return;
            projectModel().editLocked = !projectModel().editLocked;
          } else {
            if (ceLocked()) return;
            const cfg = ceConfig();
            if (cfg)
              cfg.canvas = {
                ...ceObject(cfg.canvas),
                locked: !cfg.canvas?.locked,
              };
          }
        });
      } finally {
        ceLockAction = false;
      }
    });
  const update = (fn) =>
    ceChange(() => {
      const cfg = ceConfig();
      if (cfg) fn(cfg);
    });
  bind("ce-grid", () => {
    vbEnd(false);
    ceBeginPlacement();
  });
  bind("ce-float", () => {
    const figure = ceFigure(),
      rect = figure
        ? ceDefaultRect(figure)
        : { x: 0.6, y: 0.5, w: 0.35, h: 0.4 };
    update(
      (cfg) => (cfg.canvas = { ...ceObject(cfg.canvas), placement: rect }),
    );
  });
  bind("ce-reset", () =>
    update((cfg) => {
      cfg.layout = "right";
      cfg.canvas = {
        ...ceObject(cfg.canvas),
        placement:
          ceSelected === "primary" ? null : { x: 0.6, y: 0.5, w: 0.35, h: 0.4 },
        crop: { x: 50, y: 50 },
      };
    }),
  );
  for (const key of ["x", "y", "w", "h"])
    $("ce-" + key).onchange = () =>
      update(
        (cfg) =>
          (cfg.canvas = {
            ...ceObject(cfg.canvas),
            placement: cePlacement(
              Object.fromEntries(
                ["x", "y", "w", "h"].map((k) => [
                  k,
                  Number($("ce-" + k).value) / 100,
                ]),
              ),
            ),
          }),
      );
  for (const [id, key] of [
    ["ce-fit", "fit"],
    ["ce-caption", "caption"],
    ["ce-alt", "alt"],
  ])
    $(id).onchange = (e) => update((cfg) => (cfg[key] = e.target.value));
  $("ce-crop").onchange = (e) => {
    if (e.target.checked) update((cfg) => (cfg.fit = "cover"));
  };
  $("ce-hidden").onchange = (e) =>
    update(
      (cfg) =>
        (cfg.canvas = { ...ceObject(cfg.canvas), hidden: e.target.checked }),
    );
  for (const [id, delta] of [
    ["ce-back", -1],
    ["ce-front", 1],
  ])
    bind(id, () =>
      update(
        (cfg) =>
          (cfg.canvas = {
            ...ceObject(cfg.canvas),
            z: ceClamp((cfg.canvas?.z ?? 3) + delta, 0, 1000, 3),
          }),
      ),
    );
  bind("ce-delete", () =>
    ceChange(() => {
      if (ceSelected === "primary") delete projectState.media[projectSelected];
      else
        projectState.mediaObjects[projectSelected] = ceObjects().filter(
          (o) => o.id !== ceSelected,
        );
      ceSelected = "primary";
    }),
  );
  $("fe-preview").addEventListener("pointerdown", ceGesture, true);
  window.addEventListener("pointermove", ceMove);
  window.addEventListener("pointerup", (event) => {
    if(ceDrag&&ceDrag.pointer!==event.pointerId||ceRelocate?.pointer!=null&&ceRelocate.pointer!==event.pointerId)return;
    if (ceRelocate?.pointer === event.pointerId)
      ceHighlightPlacement(event.clientX, event.clientY);
    if(ceDrag?.pointer===event.pointerId&&(event.clientX!==(ceDrag.lastX??ceDrag.startX)||event.clientY!==(ceDrag.lastY??ceDrag.startY)))ceMove(event);
    ceEnd();
  });
  window.addEventListener("pointercancel", () => ceEnd(true));
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.target.closest?.('.mg-divider,[data-mg-cell]')) return;
      if (
        !ceRelocate &&
        ["Enter", " "].includes(e.key) &&
        e.target.closest?.(".ce-placement-handle")
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        vbEnd(false);
        ceBeginPlacement();
        return;
      }
      if (ceRelocate && e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        ceCancelPlacement();
        return;
      }
      if (ceDrag && e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        ceEnd(true);
        return;
      }
      if (
        !e.target.closest?.("#fe-preview") ||
        vbMode !== "edit" ||
        !e.target.closest(".media-box")
      )
        return;
      if (e.key.startsWith("Arrow")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const before=ceConfig()?.canvas?.placement;
        update((cfg) => {
          const p = cfg.canvas?.placement;
          if (!p) return;
          const step = e.shiftKey ? 0.01 : 0.001;
          cfg.canvas = {
            ...ceObject(cfg.canvas),
            placement: cePlacement({
              ...p,
              x:
                p.x +
                (e.key === "ArrowRight"
                  ? step
                  : e.key === "ArrowLeft"
                    ? -step
                    : 0),
              y:
                p.y +
                (e.key === "ArrowDown"
                  ? step
                  : e.key === "ArrowUp"
                    ? -step
                    : 0),
            }),
          };
        });
        const after=ceConfig()?.canvas?.placement;if(before&&after&&(before.x!==after.x||before.y!==after.y))sgAnnounceMove();
      }
    },
    true,
  );
  for (const event of ["dragenter", "dragover", "drop"])
    window.addEventListener(
      event,
      (e) => {
        if (ceRelocate) {
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
        if (!e.dataTransfer?.types.includes("Files")) return;
        e.preventDefault();
        if (
          boothActive ||
          !$("full-editor").open ||
          vbMode !== "edit" ||
          ceLocked()
        ) {
          e.stopImmediatePropagation();
          return;
        }
        if (!e.target.closest?.("#fe-preview")) return;
        if (typeof mgHandleDrop === 'function' && mgHandleDrop(e, event)) return;
        e.stopImmediatePropagation();
        if (event !== "drop") {
          ceDropZones();
          const zone = e.target.closest("[data-drop-zone]");
          document
            .querySelectorAll("[data-drop-zone]")
            .forEach((z) => z.classList.toggle("ce-drop-active", z === zone));
        } else {
          const zone =
            e.target.closest("[data-drop-zone]")?.dataset.dropZone || "floating";
          $("fe-preview").querySelector(".ce-drop-zones")?.remove();
          ceDrop(e.dataTransfer.files, zone);
        }
      },
      true,
    );
  window.addEventListener("dragleave", (e) => {
    if (!ceRelocate && !e.relatedTarget)
      $("fe-preview").querySelector(".ce-drop-zones")?.remove();
  });
  window.addEventListener("drop", () => {
    if (!ceRelocate) document.querySelector(".ce-drop-zones")?.remove();
  });
  window.addEventListener(
    "click",
    (event) => {
      if (ceRelocate?.ignoreClick) {
        ceRelocate.ignoreClick = false;
        return;
      }
      if (
        ceRelocate?.pointer === null &&
        !ceRelocate.layer.contains(event.target) &&
        !event.target.closest(".ce-placement-handle")
      )
        ceCancelPlacement();
    },
    true,
  );
  cePanel();
}
const ceInit = projectInit;
projectInit = function () {
  ceInit();
  ceBind();
};
