// Contextual shortcuts point to the existing controls. The selection and editing
// transactions remain owned by the Inspector, canvas and specialized editors.
let iwReady = false, iwIdentity = "";
const iwActions = {
  connector: ["Line appearance", "connector-style", "style"],
  text: ["Edit text", "ic-edit-inline"],
  media: ["Replace image", "ce-replace"],
  grid: ["Add media", "mi-add-cell"],
  chart: ["Edit data", "chart-edit"],
  widget: ["Edit content", "component-widget-fields"],
  code: ["Edit code", "code-text"],
  table: ["Table controls", "ci-table-editor"],
  multiple: ["Align selection", "canvas-align-to", "arrange"],
};
const iwHeadings = {h1:"Heading",h2:"Heading",h3:"Heading",h4:"Heading",p:"Paragraph",li:"List item",ul:"List",ol:"List"};

function iwReveal(id, tab = "content") {
  wpChooseTab(tab);
  const node = $(id);
  if (!node) return;
  idsReveal(node);
  if (node.tagName === "DETAILS") node.open = true;
  const target = node.matches("input,select,textarea,button") ? node :
    node.querySelector("input:not([disabled]),textarea:not([disabled]),select:not([disabled]),button:not([disabled]),summary");
  if (target) idsReveal(target, true);
}
function iwTableElement() {
  if (!projectPreviewNode || tblCell?.slide !== projectSelected) return null;
  const context = tblCurrent();
  if (!context || tblCell.path !== context.path) return null;
  const table = [...projectPreviewNode.querySelectorAll("table")].find((node) => node.dataset.tblPath === context.path);
  return table?.rows[context.row]?.cells[context.column] || null;
}
function iwOpenTable() {
  vbEnd(false);
  tblCell = null;
  vbSelected = null;
  icDestination = "table";
  icPaint();
  tblPaint();
  iwReveal("ci-table-editor");
}
function iwApplyAction(id, tab) {
  const target = $(id);
  if (!target) return;
  if (target.tagName === "BUTTON") target.click();
  else iwReveal(id, tab);
}
function iwCollapse() {
  vbEnd(false);
  projectFlush();
  $("we-toggle-inspector").click();
  $("we-toggle-inspector").focus({ preventScroll: true });
}
function iwPaint() {
  if (!iwReady || !projectReady || !projectModel()) return;
  const context = icSelection();
  const {kind, selected, locked} = context;
  const root = selected.length === 1 ? selected[0] : null;
  const node = context.path ? projectAt(projectModel(),context.path) : null;
  const cell = kind === "table" ? iwTableElement() : null;
  const media = kind === "media" || kind === "grid" ? miContext().cfg : null;
  const shape = kind === "text" && root?.node && ["db-rectangle","db-circle","an-line"].some((token) => mgHas(root.node,token));
  let action = iwActions[kind];
  let secondary = null;
  if (shape) action = ["Appearance","sp-style","style"];
  else if (kind==="text" && navInlineLinks(projectModel(),context).length) secondary=["Edit hyperlink","nav-inline-url"];
  else if (kind==="text" && root?.node && mgHas(root.node,"nav-button")) secondary=["Interaction","nav-type"];
  else if (kind === "text" && !context.path) action = null;
  else if (kind === "media") action = media ? [media.kind==="video"?"Replace video":"Replace image","ce-replace"] : ["Add media","ce-upload"];
  else if (kind === "grid") action = [media ? "Replace media" : "Add media","mi-add-cell"];
  if (media?.kind==="image") secondary = ["Crop","mask-shape"];
  if (media?.kind==="video") secondary = ["Playback settings","mi-autoplay"];
  if (cell) action = ["Edit cell","iw-table-cell"];

  const panel = $("we-inspector");
  panel.dataset.iwText = String(kind === "text" && !!context.path && !shape);
  $("iw-actions").hidden = !action;
  const names = kind==="slide" ? {content:"Slide",arrange:"Locks",style:"Appearance"} : wpNames;
  for (const [tab,label] of Object.entries(names)) {
    const control=$("wp-tab-"+tab);
    if (control.textContent!==label) control.textContent=label;
  }
  for (const [id,spec] of [["iw-primary",action],["iw-secondary",secondary]]) {
    const button = $(id);
    button.hidden = !spec;
    if (!spec) continue;
    if (button.textContent !== spec[0]) button.textContent = spec[0];
    button.disabled = locked || spec[1]==="canvas-align-to" && !canvasArrangeUnits().length || !!$(spec[1])?.disabled;
    button.onclick = () => {
      if (spec[1]==="iw-table-cell") vbStart({el:cell,path:cell.dataset.vbPath,kind:"text",slideID:projectSelected});
      else iwApplyAction(spec[1],spec[2]);
    };
  }
  $("iw-parent").hidden = !cell && kind!=="grid";
  $("iw-media-frame").hidden=!media || kind==="grid";
  if (kind==="grid") $("iw-parent").textContent="Grid layout";
  else if (cell) $("iw-parent").textContent="Table controls";
  $("iw-parent").onclick = cell ? iwOpenTable : () => iwReveal("mg-preset","arrange");

  if (kind==="text" && iwHeadings[node?.tag] && !shape) {
    $("wp-selection-title").textContent=iwHeadings[node.tag];
    $("wp-selection-detail").textContent=projectText(node).slice(0,90);
  }
  if (cell) $("wp-selection-title").textContent="Table cell";
  const status=$("wp-selection-status");
  status.hidden=!locked;
  const warning=$("iw-code-fit");
  let overflow=false;
  if (kind==="code") {
    const code=projectPreviewNode?.querySelector(".pa-code,.data-block.db-code,.terminal");
    if(code){const fit=paCodeOverflow(code);overflow=fit.wide||fit.tall;}
  }
  warning.hidden=!overflow;
  const selection=context.identity+":"+(cell?.dataset.vbPath||"");
  if (selection!==iwIdentity) {
    iwIdentity=selection;
    $("wp-fields").scrollTop=0;
  }
}

const iwPreviousPaint = icPaint;
icPaint = function (...args) {
  const result=iwPreviousPaint(...args);
  iwPaint();
  return result;
};

const iwPreviousInit = projectInit;
projectInit = function (...args) {
  const result=iwPreviousInit(...args);
  if (iwReady || projectPlayback) return result;
  const header=$("wp-selection-header"), fields=$("wp-fields");
  const toolbar=document.createElement("div");
  toolbar.className="iw-header";
  toolbar.innerHTML='<strong>Inspector</strong><button id="iw-collapse" type="button" aria-controls="we-inspector">Collapse</button>';
  header.prepend(toolbar);
  $("iw-collapse").onclick=iwCollapse;

  const actions=document.createElement("div");
  actions.id="iw-actions";
  actions.innerHTML='<button id="iw-primary" type="button"></button><button id="iw-secondary" type="button" hidden></button><button id="iw-parent" type="button" hidden></button>';
  $("wp-tabs").after(actions);
  const warning=document.createElement("p");
  warning.id="iw-code-fit";
  warning.setAttribute("role","status");
  warning.textContent="Code extends beyond its box. Shorten the snippet or enlarge the block.";
  actions.after(warning);

  const interaction=$("ids-nav-panel");
  if(interaction) {
    interaction.querySelector("summary").firstChild.textContent="Interaction";
    interaction.open=false;
    const state=idsSections.get(interaction.id);
    if(state) state.initial=false;
    fields.append($("nav-panel"));
  }
  $("mi-placement").dataset.wpPart="arrange";
  $("ce-grid").dataset.wpPart="arrange";
  const mediaContent=$("mi-content");
  const caption=$("ce-caption").closest("label"),alt=$("ce-alt").closest("label");
  mediaContent.querySelector("summary").after(caption,alt);
  const mediaOptions=ciDetails("iw-media-options","Media options");
  mediaOptions.append($("mi-thumb"),$("ce-upload"),$("ce-replace"),$("mi-add-cell"),$("mi-restore"));
  mediaContent.append(mediaOptions);
  const frame=document.createElement("section");
  frame.id="iw-media-frame";
  frame.dataset.wpPart="style";
  frame.append($("mi-frame").closest("label"));
  fields.prepend(frame);
  const typography=document.createElement("div");
  typography.id="iw-typography";
  typography.dataset.wpPart="content";
  typography.append(componentButton("Typography…",()=> $("component-text-trigger").click()));
  fields.prepend(typography);
  const heading=$("ci-field-target");
  heading.firstChild.textContent="Content in parent";
  const parent=ciDetails("iw-parent-content","Parent content");
  heading.before(parent);
  parent.append(heading);
  parent.dataset.wpPart="content";
  fields.before($("sg-guide"));

  iwReady=true;
  iwPaint();
  return result;
};
