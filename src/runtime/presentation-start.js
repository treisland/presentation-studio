// Presentation entry points keep the editor selection and authored playback rules.
function presentationTarget(mode) {
  const selected = projectModel();
  if (mode === "current") return studioEffectiveVisible(selected) ? selected : null;
  const section = mode === "section"
    ? projectState.sections.find((item) => item.id === selected?.group && !item.hidden)
    : projectState.sections.find((item) => !item.hidden && projectState.slides.some((slide) => slide.group === item.id && !slide.hidden));
  if (!section) return null;
  const first = decks[section.id]?.[0];
  if (first) return projectModel(first.dataset.mediaId);
  return projectState.slides.find((slide) => slide.group === section.id && !slide.hidden);
}
function presentationStart(mode) {
  if (!weEditing()) return;
  vbEnd(false);
  projectFlush();
  const model = presentationTarget(mode);
  if (!model) {
    projectMessage("Choose a visible slide or section to present.");
    return;
  }
  let target = model.group;
  let position = decks[target]?.findIndex((node) => node.dataset.mediaId === model.id) ?? -1;
  if (position < 0) {
    const node = allSlides.find((item) => item.dataset.mediaId === model.id);
    if (!node) return;
    target = "editor-preview";
    decks[target] = [node];
    memory[target] = { index:0, playing:false };
    position = 0;
  }
  projectClose();
  switchDeck(target,false,false,position);
}

function presentationUpcoming(session) {
  const {sections,slides:models,loops} = session.pack.state;
  const live = models.find((model) => model.id === session.live);
  const section = sections.find((item) => item.id === live?.group);
  const later = sections.slice(sections.indexOf(section)+1);
  const nextSection = later.find((item) => models.some((model) => model.group===item.id));
  const active = sections.find((item) => item.id === session.loop);
  const loop = !active?.endBehavior && Object.hasOwn(loops,session.loop) ? loops[session.loop] : null;
  const byId = new Map(models.map((model) => [model.id,model]));
  const sequence = loop ? loop.slideIds.map((id) => byId.get(id)).filter(Boolean) :
    models.filter((model) => model.group === (active?.id || live?.group));
  const at = sequence.findIndex((item) => item.id===session.live);
  const loopsAtEnd = active?.endBehavior==="loop" || !!loop;
  const next = at < 0 ? null : sequence[at+1] ||
    (active?.endBehavior==="advance" && nextSection ? models.find((item) => item.group===nextSection.id) :
      active?.endBehavior!=="advance" ? sequence[0] : null);
  return { next, nextSection, loopsAtEnd };
}
const presentationPaintControls = pcPaint;
pcPaint = function (...args) {
  const result = presentationPaintControls(...args);
  const session = pvSession, button = $("pc-next-section");
  if (!session || !button) return result;
  const upcoming = presentationUpcoming(session);
  button.disabled = $("pc-next").disabled || !upcoming.nextSection;
  $("pc-up-next").textContent = upcoming.next ? "Next slide: "+upcoming.next.title : "No next slide";
  $("pc-up-section").textContent = [upcoming.loopsAtEnd ? "Looping" : "", upcoming.nextSection ? "Next section: "+upcoming.nextSection.name : ""].filter(Boolean).join(" · ");
  return result;
};
const presentationMountControls = pvMount;
pvMount = function (...args) {
  const result = presentationMountControls(...args);
  if (pvOutput || !$("pc-controls")) return result;
  const info = document.createElement("div");
  info.className = "pc-upcoming";
  info.innerHTML = '<p id="pc-up-next"></p><p id="pc-up-section"></p>';
  $("pc-next").parentElement.after(info);
  const button = componentButton("Next section",()=>pcCommand("next-section"));
  button.id = "pc-next-section";
  $("pc-next").after(button);
  return result;
};
const presentationInit = projectInit;
projectInit = function (...args) {
  const result = presentationInit(...args);
  if (projectPlayback || pvOutput) return result;
  const chooser = document.createElement("dialog");
  chooser.id = "present-start";
  chooser.setAttribute("aria-labelledby","present-start-title");
  chooser.innerHTML = '<h2 id="present-start-title">Present from</h2><div class="present-start-actions"></div><button id="present-start-cancel" type="button">Cancel</button>';
  $("full-editor").append(chooser);
  const options = [["beginning","From beginning"],["current","From current slide"],["section","From this section"]];
  for (const [mode,label] of options) {
    const button=componentButton(label,()=>{chooser.close();presentationStart(mode);});
    button.id="present-start-"+mode;
    chooser.querySelector(".present-start-actions").append(button);
  }
  $("present-start-cancel").onclick=()=>chooser.close();
  chooser.addEventListener("cancel",event=>event.stopPropagation());
  chooser.addEventListener("keydown",event=>event.stopPropagation());
  const trigger=componentButton("▾",()=>{
    if (!weEditing()) return;
    for (const [mode] of options) $("present-start-"+mode).disabled=!presentationTarget(mode);
    chooser.showModal();
  });
  trigger.id="present-start-open";
  trigger.setAttribute("aria-label","Choose presentation starting point");
  trigger.setAttribute("aria-haspopup","dialog");
  $("fe-show").after(trigger);
  $("fe-show").title="Present from current slide";
  chooser.addEventListener("close",()=>{if($("full-editor").open)trigger.focus();});
  return result;
};
