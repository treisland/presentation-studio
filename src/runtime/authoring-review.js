function paPreviewStage(model, state=projectState) {
  const stage = document.createElement("div"); stage.className = "me-preview-stage pa-review-stage";
  const slide = document.createElement("section"); slide.className = "slide active " + model.classes;
  slide.setAttribute("aria-hidden", "false");
  model.tree.forEach(node => slide.append(projectDOM(node)));
  stage.append(slide); commandPaint(slide, model.commands);
  stage.inert = true;
  const background=state&&bgEngine.resolve(state,model.id);
  if(background)bgEngine.mount(stage).update(background,studioPalette(state.brand||projectState.brand),{motion:false});
  return stage;
}
function paCodeOverflow(block) {
  const boxes = [block, ...block.querySelectorAll(".data-content,.terminal,pre")];
  return {
    wide: boxes.some((node) => node.clientWidth && node.scrollWidth > node.clientWidth + 3),
    tall: boxes.some((node) => node.clientHeight && node.scrollHeight > node.clientHeight + 3),
  };
}
function paSplitCode(doc, slideIndex, blockIndex) {
  const original = doc.slides[slideIndex];
  const block = original.blocks[blockIndex];
  const remaining = original.blocks.filter((_, index) => index !== blockIndex);
  const codeSlide = { ...original, layout:"code", blocks:[block] };
  if (remaining.length) {
    delete codeSlide.notes;
    delete codeSlide.sources;
  }
  const sample = paBuild({ ...doc, slides:[codeSlide] });
  const model = sample.pack.state.slides[0];
  const host = document.createElement("div");
  host.className = "pa-fit-host";
  host.setAttribute("aria-hidden","true");
  document.body.append(host);
  const parts = [];
  try {
    const stage = paPreviewStage(model,sample.pack.state);
    host.append(stage);
    authoringGeometry(stage);
    const code = stage.querySelector(".pa-code"), pre = code.querySelector("pre");
    const lines = block.text.split("\n");
    let start = 0;
    while (start < lines.length) {
      let low = start + 1, high = lines.length, best = start;
      while (low <= high) {
        const end = Math.floor((low+high)/2);
        pre.textContent = lines.slice(start,end).join("\n");
        const overflow = paCodeOverflow(code);
        if (overflow.tall || overflow.wide) high=end-1;
        else {best=end;low=end+1;}
      }
      if (best===start) throw Error("A single line still overflows at the readable size. Shorten that line before importing.");
      parts.push(lines.slice(start,best).join("\n"));
      if (doc.slides.length + parts.length - Number(!remaining.length) > paLimits.slides)
        throw Error("Splitting would exceed the 100-slide authoring limit.");
      start=best;
    }
  } finally {host.remove();}
  const replacements = parts.map((text,index)=>{
    const suffix = parts.length > 1 ? " (" + (index+1) + "/" + parts.length + ")" : "";
    const next = {...codeSlide,title:original.title.slice(0,200-suffix.length)+suffix,blocks:[{...block,text}]};
    if (index) delete next.notes;
    return next;
  });
  if (remaining.length) replacements.unshift({...original,layout:"auto",blocks:remaining});
  doc.slides.splice(slideIndex,1,...replacements);
}
function paMeasureFit(pack) {
  // Detached candidate DOM only: do not call the editor renderer or bind live selections/media.
  const host = document.createElement("div"); host.className = "pa-fit-host"; host.setAttribute("aria-hidden", "true");
  document.body.append(host);
  try {
    return pack.state.slides.map(model => {
      const stage = paPreviewStage(model,pack.state); host.replaceChildren(stage);
      authoringGeometry(stage);
      const overflowing = [];
      for (const block of stage.querySelectorAll(".db-block")) {
        const bounds = block.getBoundingClientRect();
        // Closed disclosures are accessible on demand, not visible slide content.
        const children = [...block.querySelectorAll("h1,h2,h3,p,ul,pre,table,.data-content")].filter(child=>!child.closest('details:not([open])'));
        const overflow = block.scrollHeight > block.clientHeight + 3 || block.scrollWidth > block.clientWidth + 3 || children.some(child => {
          const rect = child.getBoundingClientRect();
          return rect.bottom > bounds.bottom + 3 || rect.right > bounds.right + 3 || child.scrollWidth > child.clientWidth + 3 || child.scrollHeight > child.clientHeight + 3;
        });
        if (block.classList.contains("pa-code")) {
          const code = paCodeOverflow(block);
          if (code.wide) overflowing.push("Code runs past the right edge");
          if (code.tall) overflowing.push("Code runs below the bottom edge");
        }
        if (overflow && !block.classList.contains("pa-code")) overflowing.push(block.classList.contains("pa-title") ? "Title" : (projectText(model.tree.find(node => dbID(node) && block.classList.contains(dbID(node)))) || "Element").slice(0, 70));
      }
      return overflowing.length ? ["Content does not fit: " + overflowing.join("; ") + ". Resize, choose another layout, split the slide or shorten the text. No content was removed."] : [];
    });
  } finally { host.remove(); }
}
function paRenderReview(candidate, summary) {
  const report = candidate.report || [], fit = paMeasureFit(candidate.pack);
  const label = document.createElement("label"); label.textContent = "Preview slide";
  const select = document.createElement("select"); select.id = "pa-preview-select";
  candidate.pack.state.slides.forEach((slide, i) => select.add(new Option((i + 1) + ". " + slide.title, String(i))));
  label.append(select); summary.append(label);
  const viewport = document.createElement("div"); viewport.className = "pa-review-viewport"; viewport.setAttribute("aria-label", "Non-interactive slide preview");
  const description = document.createElement("p"); description.id = "pa-preview-description";
  const layoutLabel = document.createElement("label"); layoutLabel.textContent = "Layout for this slide";
  const override = document.createElement("select"); override.id = "pa-layout-override";
  Object.entries(paLayoutCatalog).forEach(([key, item]) => override.add(new Option(item.name, key)));
  layoutLabel.append(override);
  const codeActions = document.createElement("div");
  codeActions.id = "pa-code-fit-actions";
  summary.append(viewport, description, layoutLabel, codeActions);
  function updateReview(documentCopy, index) {
    const built = paBuild(documentCopy, candidate.pack.meta.id);
    lwReview({ ...candidate, ...built, authoringDoc: documentCopy, reviewChanged: true, previewIndex: index });
  }
  let observer;
  const scale = () => {
    const stage = viewport.firstElementChild;
    if (stage) { stage.style.transform = "scale(" + viewport.clientWidth / 1920 + ")"; authoringGeometry(stage); }
  };
  const show = () => {
    const i = Number(select.value), model = candidate.pack.state.slides[i], details = report[i];
    viewport.replaceChildren(paPreviewStage(model,candidate.pack.state));
    override.value = candidate.authoringDoc.slides[i].layout || "auto";
    description.textContent = "Slide " + (i + 1) + " · " + paLayoutCatalog[details.selected].name + " · " +
      (details.elements.length ? details.elements.join(", ") : "Title only") + ". Preview is inert; sources open only after import and user action.";
    scale();
    codeActions.replaceChildren();
    if (!fit[i].some((message)=>message.includes("Code runs"))) return;
    const note = document.createElement("p");
    note.textContent = "Code wraps visually without changing the text that gets copied. Split the snippet if it still exceeds the slide.";
    codeActions.append(note);
    const codeNodes = [...viewport.querySelectorAll(".pa-code")];
    let order=0;
    candidate.authoringDoc.slides[i].blocks.forEach((block,index)=>{
      if (block.type!=="code") return;
      const node=codeNodes[order++];
      if (!node) return;
      const overflow=paCodeOverflow(node);
      if (!overflow.tall && !overflow.wide) return;
      const button = document.createElement("button");
      button.textContent = "Fit code on dedicated slides";
      button.onclick = () => lwRun(async()=>{
        const documentCopy=projectCopy(candidate.authoringDoc);
        paSplitCode(documentCopy,i,index);
        updateReview(documentCopy,i);
      });
      codeActions.append(button);
    });
  };
  select.onchange = show;
  override.onchange = () => lwRun(async () => {
    const index = Number(select.value), documentCopy = projectCopy(candidate.authoringDoc);
    documentCopy.slides[index].layout = override.value;
    updateReview(documentCopy,index);
  });
  const warnings = document.createElement("ul"); warnings.id = "pa-review-warnings";
  report.forEach((details, i) => {
    for (const message of [...details.notices, ...fit[i]]) {
      const item = document.createElement("li"); item.textContent = "Slide " + (i + 1) + ": " + message; warnings.append(item);
    }
  });
  if (!warnings.children.length) {
    const item = document.createElement("li"); item.textContent = "No measured text overflow detected. Review every slide, sources and reading order before presenting."; warnings.append(item);
  }
  summary.append(warnings);
  select.value = String(candidate.previewIndex || 0); show();
  // Only one visible preview observer at a time; disconnect when review is replaced or closed.
  lwPreviewCleanup();
  observer = new ResizeObserver(scale); observer.observe(viewport);
  lwPreviewCleanup = () => { observer.disconnect(); };
}
let lwPreviewCleanup = () => {};
