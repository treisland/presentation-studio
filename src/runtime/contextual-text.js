// Direct text commands use the same slide tree and Undo transactions as the editor.
const ftFonts = ["Arial", "Segoe UI", "Verdana", "Georgia"];
const ftEmphasis = {
  "font-weight": { on: "bold", off: "normal", tags: ["strong", "b"] },
  "font-style": { on: "italic", off: "normal", tags: ["em", "i"] },
  "text-decoration": { on: "underline", off: "none", tags: [] },
};
const ftStyles = {
  "font-family": /^font-family:(Arial|Segoe UI|Verdana|Georgia)$/i,
  "font-style": /^font-style:(normal|italic)$/i,
  "text-decoration": /^text-decoration:(none|underline)$/i,
  color: /^color:var\(--project-(ink|muted|accent|accent-ink|background|bg|surface|secondary|border)\)$/i,
};
const ftSafeStyle = projectSafeStyle;
projectSafeStyle = function(style) {
  return String(style || "").split(";").map((rule) => {
    const normalized = rule.trim().replace(/\s*:\s*/, ":").replace(/["']/g, "");
    return Object.values(ftStyles).some((pattern) => pattern.test(normalized)) ? normalized : ftSafeStyle(rule);
  }).filter(Boolean).join(";");
};
function ftStyle(node, property, value) {
  const attrs = node.attrs ??= {};
  const rules = (attrs.style || "").split(";").filter((rule) => rule.trim().split(":")[0].trim() !== property);
  if (value) rules.push(property + ":" + value);
  const style = projectSafeStyle(rules.join(";"));
  if (style) attrs.style = style;
  else delete attrs.style;
}
function ftClearRuns(nodes, property) {
  for (const node of nodes) {
    if (!node.tag) continue;
    ftStyle(node, property, "");
    if (ftEmphasis[property]?.tags.includes(node.tag)) node.tag = "span";
    ftClearRuns(node.children || [], property);
  }
}
function ftPartition(nodes, start, end) {
  const parts = [[], [], []];
  let offset = 0;
  function visit(node) {
    if (typeof node.text === "string") {
      const from = Math.max(0, Math.min(node.text.length, start - offset));
      const to = Math.max(from, Math.min(node.text.length, end - offset));
      offset += node.text.length;
      return [node.text.slice(0, from), node.text.slice(from, to), node.text.slice(to)]
        .map((value) => value ? { text: value } : null);
    }
    if (!node.children?.length) {
      const part = offset < start ? 0 : offset < end ? 1 : 2;
      return [0, 1, 2].map((index) => index === part ? projectCopy(node) : null);
    }
    const copies = [[], [], []];
    for (const child of node.children) visit(child).forEach((value, index) => { if (value) copies[index].push(value); });
    return copies.map((children) => children.length ? { ...projectCopy(node), children } : null);
  }
  for (const node of nodes) visit(node).forEach((value, index) => { if (value) parts[index].push(value); });
  return parts;
}
editingRegisterOperation("text.format", (state, operation) => {
  const { slideId, path, property, value, range } = operation;
  const slide = editingSlide(state, slideId);
  const node = typeof path === "string" && /^\d+(?:\.children\.\d+)*$/.test(path) && projectAt(slide, path);
  if (!node || !vbIsText(node)) editingFail("INVALID", "Select editable text.");
  const entry = spEntries(slide, state).find((item) => item.node === slide.tree[Number(path.split(".")[0])]);
  if (entry && spProtected(entry)) editingFail("LOCKED", "Unlock the selected text first.");
  const valid = {
    "font-family": () => ftFonts.includes(value),
    "font-size": () => /^\d{1,3}px$/.test(value) && parseInt(value, 10) >= 8 && parseInt(value, 10) <= 200,
    "font-weight": () => ["bold", "normal"].includes(value),
    "font-style": () => ["italic", "normal"].includes(value),
    "text-decoration": () => ["underline", "none"].includes(value),
    "text-align": () => ["left", "center", "right"].includes(value),
    color: () => /^#[0-9a-f]{6}$/i.test(value) || ftStyles.color.test("color:" + value),
  };
  if (!Object.hasOwn(valid, property) || typeof value !== "string" || (value && !valid[property]()))
    editingFail("INVALID", "Choose a supported text format.");
  if (range && property !== "text-align") {
    const { start, end } = range;
    const length = projectFind({ tree: node.children }, (item) => typeof item.text === "string")
      .reduce((sum, item) => sum + item.node.text.length, 0);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= end || end > length)
      editingFail("INVALID", "Select the text range again.");
    const [before, selected, after] = ftPartition(node.children, start, end);
    ftClearRuns(selected, property);
    const span = { tag: "span", attrs: {}, children: selected };
    ftStyle(span, property, value);
    node.children = [...before, ...(value && value !== "none" ? [span] : selected), ...after];
  } else if (property === "text-decoration") {
    ftClearRuns(node.children, property);
    ftStyle(node, property, "");
    if (value === "underline") node.children = [{ tag: "span", attrs: { style: "text-decoration:underline" }, children: node.children }];
  } else {
    if (property !== "text-align") ftClearRuns(node.children, property);
    ftStyle(node, property, value);
  }
});

let ftReady = false, ftPickerTarget = null, ftDraft = null;
const ftRoleVar = { background: "bg", accentInk: "accent-ink" };
function ftTarget() {
  if (!ftReady || !projectReady || !weEditing() || vbMode !== "edit") return null;
  const context = icSelection();
  if (context.kind !== "text" || !context.path || context.selected.length > 1) return null;
  const path = context.path;
  const el = projectPreviewNode?.querySelector('[data-vb-path="' + path + '"]');
  if (!el || !vbIsText(projectAt(projectModel(), path))) return null;
  const editing = vbSession?.el === el;
  const saved = editing && ttSelection(el);
  let range = null;
  if (saved && saved.anchor !== saved.focus) range = { start: Math.min(saved.anchor, saved.focus), end: Math.max(saved.anchor, saved.focus) };
  else if (editing && vbRange && !vbRange.collapsed && el.contains(vbRange.commonAncestorContainer)) {
    const prefix = document.createRange();
    prefix.selectNodeContents(el);
    prefix.setEnd(vbRange.startContainer, vbRange.startOffset);
    const start = prefix.toString().length;
    range = { start, end: start + vbRange.toString().length };
  }
  return { project: projectMeta.id, slide: projectSelected, path, el, editing, range, locked: context.locked };
}
function ftMatches(target) {
  const current = ftTarget();
  return current && !current.locked && target.project === current.project && target.slide === current.slide &&
    target.path === current.path && target.el === current.el;
}
function ftRuns(target) {
  const walker = document.createTreeWalker(target.el, NodeFilter.SHOW_TEXT);
  const elements = new Set();
  let offset = 0, run;
  while ((run = walker.nextNode())) {
    const start = offset;
    offset += run.length;
    if (run.length && (!target.range || offset > target.range.start && start < target.range.end))
      elements.add(run.parentElement);
  }
  return [...elements].map((element) => ({ element, style: getComputedStyle(element) }));
}
function ftValues(target, property, runs) {
  if (property === "text-align") return [getComputedStyle(target.el).textAlign];
  const values = new Set();
  for (const { element, style } of runs || ftRuns(target)) {
    let value = style.getPropertyValue(property);
    if (property === "text-decoration-line") {
      for (let ancestor = element; ancestor && target.el.contains(ancestor); ancestor = ancestor.parentElement) {
        if (getComputedStyle(ancestor).textDecorationLine.includes("underline")) { value = "underline"; break; }
      }
    }
    values.add(value);
  }
  return values.size ? [...values] : [getComputedStyle(target.el).getPropertyValue(property)];
}
function ftApply(target, property, value) {
  if (!target || !ftMatches(target)) return;
  ftClearDraft();
  vbEnd(false);
  projectFlush();
  const before = studioEditing.read();
  const result = studioEditing.apply({ apiVersion: 1, projectId: before.projectId, expectedRevision: before.revision,
    operations: [{ type: "text.format", slideId: target.slide, path: target.path, property, value, range: target.range }] });
  if (!result.ok) { projectMessage(result.message); return; }
  const el = projectPreviewNode?.querySelector('[data-vb-path="' + target.path + '"]');
  if (el) {
    const selected = { el, path: target.path, kind: "text", slideID: target.slide };
    if (target.editing) {
      vbStart(selected);
      if (target.range) ttRestore(el, { anchor: target.range.start, focus: target.range.end });
    } else vbSetSelection(selected);
  }
  ftPaint();
}
function ftToggle(property) {
  const target = ftTarget();
  if (!target) return;
  const values = ftValues(target, property === "text-decoration" ? "text-decoration-line" : property);
  const spec = ftEmphasis[property];
  const active = values.every((value) => property === "font-weight" ? parseInt(value, 10) >= 600 || value === "bold" : value.includes(spec.on));
  ftApply(target, property, active ? spec.off : spec.on);
}
function ftClearDraft() {
  if (!ftDraft) return;
  if (ftDraft.highlight) {
    CSS.highlights.delete("studio-text-color");
    ftDraft.el.style.removeProperty("--ft-preview-color");
    ftDraft = null;
    return;
  }
  if (ftDraft.previous) ftDraft.el.style.color = ftDraft.previous;
  else ftDraft.el.style.removeProperty("color");
  ftDraft = null;
}
function ftCloseColor() {
  ftClearDraft();
  ftPickerTarget = null;
  const picker = $("ft-color-picker");
  if (picker.matches(":popover-open")) picker.hidePopover();
  $("ft-color").setAttribute("aria-expanded", "false");
}
function ftPaint() {
  if (!ftReady) return;
  const target = ftTarget(), tools = $("ft-tools");
  const changed = tools.hidden !== !target;
  tools.hidden = !target;
  if ($("ft-overflow")) $("ft-overflow").hidden = !target || $("ft-overflow").childElementCount === 0;
  if (changed) wbToolbarLayout();
  if (ftPickerTarget && !ftMatches(ftPickerTarget)) ftCloseColor();
  if (!target) return;
  $("ft-scope").textContent = target.range ? "Selected text" : "Text box";
  $("ft-scope").title = target.locked ? "Unlock this text to format it." : "Formatting applies to " + $("ft-scope").textContent.toLowerCase();
  for (const control of document.querySelectorAll("#ft-tools button, #ft-tools input, #ft-tools select, #ft-overflow button, #ft-overflow input, #ft-overflow select"))
    control.disabled = target.locked;
  const runs = ftRuns(target);
  const fonts = ftValues(target, "font-family", runs);
  const font = fonts[0].split(",")[0].replace(/["']/g, "").trim();
  if (document.activeElement !== $("ft-font")) {
    $("ft-font").options[0].textContent = fonts.length > 1 ? "Mixed fonts" : font || "Font";
    $("ft-font").value = fonts.length === 1 && ftFonts.includes(font) ? font : "";
  }
  const sizes = ftValues(target, "font-size", runs);
  if (document.activeElement !== $("ft-size")) {
    $("ft-size").value = sizes.length === 1 ? Math.round(parseFloat(sizes[0])) : "";
    $("ft-size").placeholder = sizes.length > 1 ? "Mixed" : "Size";
  }
  for (const [id, property] of [["bold","font-weight"],["italic","font-style"],["underline","text-decoration"]]) {
    const values = ftValues(target, property === "text-decoration" ? "text-decoration-line" : property, runs);
    const active = values.map((value) => property === "font-weight" ? parseInt(value, 10) >= 600 || value === "bold" : value.includes(ftEmphasis[property].on));
    $("ft-" + id).setAttribute("aria-pressed", new Set(active).size > 1 ? "mixed" : String(active[0]));
  }
  const align = ftValues(target, "text-align")[0];
  for (const direction of ["left", "center", "right"]) $("ft-"+direction).setAttribute("aria-pressed", String(align === direction || direction === "left" && align === "start"));
  const colors = ftValues(target, "color", runs);
  $("ft-color").style.setProperty("--ft-color", colors.length === 1 ? colors[0] : "transparent");
  $("ft-color").dataset.mixed = String(colors.length > 1);
}
function ftColorSource(target) {
  const model = projectModel(target.slide);
  const root = spEntries(model).find((entry) => entry.node === model.tree[Number(target.path.split(".")[0])]);
  const inherited = root?.meta.style?.text;
  const fallback = inherited?.role ? "var(--project-" + (ftRoleVar[inherited.role] || inherited.role) + ")" : inherited?.hex || "";
  const runs = ftRuns(target);
  const sources = new Set((runs.length ? runs : [{ element: target.el }]).map(({ element }) => {
    while (element && target.el.contains(element)) {
      const color = element.style.color;
      if (color) {
        const rgb = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(color);
        return rgb ? "#" + rgb.slice(1).map((part) => Number(part).toString(16).padStart(2, "0")).join("") : color;
      }
      element = element.parentElement;
    }
    return fallback;
  }));
  return sources.size === 1 ? [...sources][0] : null;
}
let ftCustom = { hue: 0, saturation: 0, value: 0 };
function ftNormalizeHex(value) {
  const hex = value.trim().toLowerCase().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/.test(hex)) return "#" + [...hex].map((digit) => digit + digit).join("");
  return /^[0-9a-f]{6}$/.test(hex) ? "#" + hex : null;
}
function ftColorChannels(color) {
  const hex = ftNormalizeHex(color);
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(color);
  const values = hex ? [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16)) : rgb?.slice(1, 4).map(Number);
  const [r, g, b] = (values || [0, 0, 0]).map((value) => value / 255);
  const max = Math.max(r, g, b), delta = max - Math.min(r, g, b);
  const hue = delta === 0 ? ftCustom.hue
    : 60 * (max === r ? (g - b) / delta : max === g ? 2 + (b - r) / delta : 4 + (r - g) / delta);
  return { hue: (hue + 360) % 360, saturation: max ? delta / max : 0, value: max };
}
function ftCustomHex() {
  const { hue, saturation, value } = ftCustom;
  const channel = (offset) => {
    const part = (offset + hue / 60) % 6;
    return Math.round(255 * value * (1 - saturation * Math.max(0, Math.min(part, 4 - part, 1))))
      .toString(16).padStart(2, "0");
  };
  return "#" + [5, 3, 1].map(channel).join("");
}
function ftPreviewCustom(hex) {
  ftClearDraft();
  const target = ftPickerTarget;
  if (!target || !ftMatches(target)) return;
  if (target.range) {
    const range = vbRange?.cloneRange();
    if (window.Highlight && CSS.highlights && range && !range.collapsed && target.el.contains(range.commonAncestorContainer)) {
      ftDraft = { el: target.el, highlight: true };
      target.el.style.setProperty("--ft-preview-color", hex);
      CSS.highlights.set("studio-text-color", new Highlight(range));
    }
  } else {
    ftDraft = { el: target.el, previous: target.el.style.color };
    target.el.style.color = hex;
  }
}
function ftPaintCustom({ preview = false, updateHex = true } = {}) {
  const hex = ftCustomHex(), field = $("ft-color-field");
  const saturation = Math.round(ftCustom.saturation * 100), brightness = Math.round(ftCustom.value * 100);
  field.style.setProperty("--ft-hue", ftCustom.hue);
  field.style.setProperty("--ft-saturation", ftCustom.saturation * 100 + "%");
  field.style.setProperty("--ft-darkness", (1 - ftCustom.value) * 100 + "%");
  $("ft-color-point").style.setProperty("--ft-color", hex);
  $("ft-custom-swatch").style.setProperty("--ft-color", hex);
  $("ft-hue").value = Math.round(ftCustom.hue);
  $("ft-color-values").textContent = "Saturation " + saturation + "% · Brightness " + brightness + "%";
  if (updateHex) {
    $("ft-hex").value = hex;
    $("ft-hex").setCustomValidity("");
  }
  if (preview) ftPreviewCustom(hex);
}
function ftPositionPicker() {
  const picker = $("ft-color-picker");
  if (!picker.matches(":popover-open")) return;
  const anchor = $("ft-color").getBoundingClientRect();
  picker.style.left = Math.max(8, Math.min(anchor.left, innerWidth - picker.offsetWidth - 8)) + "px";
  picker.style.top = Math.max(8, Math.min(anchor.bottom + 6, innerHeight - picker.offsetHeight - 8)) + "px";
}
function ftColorOpen() {
  const target = ftTarget();
  if (!target || target.locked) return;
  const picker = $("ft-color-picker");
  if (picker.matches(":popover-open")) { ftCloseColor(); return; }
  ftPickerTarget = target;
  const palette = studioPalette(projectState.brand);
  const source = ftColorSource(target);
  const linked = source?.match(/var\(--project-([\w-]+)\)/)?.[1];
  const role = linked && Object.keys(isRoleNames).find((key) => (ftRoleVar[key] || key) === linked);
  $("ft-color-current").textContent = source === null ? "Mixed colors"
    : role ? isRoleNames[role] + " · linked to theme"
    : source ? "Custom · " + source : "Theme default";
  function row(id, swatches) {
    const host = $(id); host.replaceChildren();
    for (const [label, display, value] of swatches) {
      const button = componentButton("", () => ftCommitColor(value));
      button.className = "ft-swatch";
      button.setAttribute("aria-label", label);
      button.setAttribute("aria-pressed", String(value === source));
      button.title = label;
      button.style.setProperty("--ft-color", display);
      host.append(button);
    }
    host.hidden = !swatches.length;
    host.previousElementSibling.hidden = !swatches.length;
  }
  row("ft-theme-colors", Object.entries(isRoleNames).map(([key, label]) =>
    [label + " · linked to theme", palette[key], "var(--project-" + (ftRoleVar[key] || key) + ")"]));
  row("ft-project-colors", (projectState.design?.palette || []).map(({ name, hex }) => [name + " " + hex, hex, hex]));
  row("ft-recent-colors", ftRecent.map((hex) => [hex, hex, hex]));
  $("ft-custom").open = false;
  $("ft-color-precision").open = false;
  ftCustom = ftColorChannels(ftValues(target, "color")[0]);
  ftPaintCustom();
  picker.showPopover();
  ftPositionPicker();
  $("ft-color").setAttribute("aria-expanded", "true");
  $("ft-theme-colors").firstElementChild.focus();
}
const ftRecent = [];
function ftCommitColor(value) {
  const target = ftPickerTarget;
  if (!target || !ftMatches(target)) { ftCloseColor(); return; }
  if (/^#/.test(value)) {
    const old = ftRecent.indexOf(value);
    if (old >= 0) ftRecent.splice(old, 1);
    ftRecent.unshift(value);
    ftRecent.splice(8);
  }
  ftCloseColor();
  ftApply(target, "color", value);
}
function ftLayoutControls(width) {
  const tools = $("ft-tools"), overflow = $("ft-overflow");
  if (!tools || !overflow) return;
  const compact = width < 980;
  const pieces = [$("ft-font-tools"), $("ft-secondary"), $("ft-align")];
  if (compact && pieces[0].parentElement !== overflow) overflow.append(...pieces);
  else if (!compact && pieces[0].parentElement !== tools) {
    $("ft-bold").before(pieces[0]);
    $("ft-color").before(pieces[1]);
    $("ft-color-picker").before(pieces[2]);
  }
  overflow.hidden = tools.hidden || !compact;
}
const ftToolbar = vbToolbar;
vbToolbar = function (...args) { const result = ftToolbar(...args); ftPaint(); return result; };
const ftContext = icPaint;
icPaint = function (...args) { const result = ftContext(...args); ftPaint(); return result; };
const ftInit = projectInit;
projectInit = function (...args) {
  const result = ftInit(...args);
  if (projectPlayback || ftReady) return result;
  const tools = document.createElement("div");
  tools.id = "ft-tools";
  tools.hidden = true;
  tools.setAttribute("role", "group");
  tools.setAttribute("aria-label", "Selected text formatting");
  tools.innerHTML = `<span id="ft-scope"></span><div id="ft-font-tools"><select id="ft-font" aria-label="Font family"><option value="" disabled>Font</option></select>
    <input id="ft-size" aria-label="Text size (px)" type="number" min="8" max="200" placeholder="Size"></div>
    <button id="ft-bold" type="button" aria-label="Bold" title="Bold"><strong>B</strong></button>
    <div id="ft-secondary"><button id="ft-italic" type="button" aria-label="Italic" title="Italic"><em>I</em></button>
    <button id="ft-underline" type="button" aria-label="Underline" title="Underline"><u>U</u></button></div>
    <button id="ft-color" type="button" aria-label="Text color" aria-haspopup="dialog" aria-controls="ft-color-picker" aria-expanded="false" title="Text color"><span aria-hidden="true">A</span></button>
    <div id="ft-align" class="ft-align" role="group" aria-label="Text alignment"></div>`;
  $("we-view-tools").before(tools);
  const overflow = document.createElement("div");
  overflow.id = "ft-overflow";
  overflow.hidden = true;
  overflow.setAttribute("role", "group");
  overflow.setAttribute("aria-label", "More text formatting");
  $("component-more-popover").append(overflow);
  for (const font of ftFonts) $("ft-font").add(new Option(font));
  $("ft-font").onchange = () => ftApply(ftTarget(), "font-family", $("ft-font").value);
  $("ft-size").onchange = () => {
    if ($("ft-size").checkValidity() && $("ft-size").value) ftApply(ftTarget(), "font-size", $("ft-size").value + "px");
    ftPaint();
  };
  $("ft-size").onkeydown = (event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } };
  for (const [id, property] of [["bold","font-weight"],["italic","font-style"],["underline","text-decoration"]])
    $("ft-" + id).onclick = () => ftToggle(property);
  for (const direction of ["left", "center", "right"]) {
    const button = componentButton("", () => ftApply(ftTarget(), "text-align", direction));
    button.id = "ft-" + direction;
    button.setAttribute("aria-label", "Align text " + direction);
    button.title = "Align text " + direction;
    button.innerHTML = "<i></i><i></i><i></i>";
    $("ft-align").append(button);
  }
  const picker = document.createElement("div");
  picker.id = "ft-color-picker";
  picker.className = "component-popover";
  picker.setAttribute("popover", "auto");
  picker.setAttribute("role", "dialog");
  picker.setAttribute("aria-labelledby", "ft-color-title");
  picker.innerHTML = `<strong id="ft-color-title">Text color</strong><p id="ft-color-current"></p>
    <strong>Theme colors</strong><div class="ft-swatches" id="ft-theme-colors"></div>
    <strong>Project colors</strong><div class="ft-swatches" id="ft-project-colors"></div>
    <strong>Recent colors</strong><div class="ft-swatches" id="ft-recent-colors"></div>
    <details id="ft-custom"><summary>Custom color…</summary>
      <div id="ft-color-field" tabindex="0" role="group" aria-label="Saturation and brightness" aria-describedby="ft-color-keys ft-color-values">
        <span id="ft-color-point" aria-hidden="true"></span>
      </div>
      <span id="ft-color-keys" class="we-sr-only">Use Left and Right to change saturation. Use Up and Down to change brightness. Hold Shift for larger steps.</span>
      <label class="ft-hue-label">Hue <input id="ft-hue" type="range" min="0" max="359" step="1"></label>
      <small id="ft-color-values"></small>
      <div class="ft-custom-actions"><span id="ft-custom-swatch" aria-hidden="true"></span><button type="button" id="ft-apply-hex">Apply color</button></div>
      <details id="ft-color-precision"><summary>Exact color</summary><label>Hex <input id="ft-hex" maxlength="7" placeholder="#123456"></label></details>
    </details>
    <button type="button" id="ft-reset-color">Reset to default</button>`;
  tools.append(picker);
  $("ft-color").onclick = ftColorOpen;
  $("ft-reset-color").onclick = () => ftCommitColor("");
  const field = $("ft-color-field");
  const clamp = (value) => Math.max(0, Math.min(1, value));
  function pickAt(event) {
    const rect = field.getBoundingClientRect();
    ftCustom.saturation = clamp((event.clientX - rect.left) / rect.width);
    ftCustom.value = clamp(1 - (event.clientY - rect.top) / rect.height);
    ftPaintCustom({ preview: true });
  }
  field.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    field.focus({ preventScroll: true });
    field.setPointerCapture(event.pointerId);
    pickAt(event);
  });
  field.addEventListener("pointermove", (event) => {
    if (field.hasPointerCapture(event.pointerId)) pickAt(event);
  });
  field.addEventListener("keydown", (event) => {
    const step = event.shiftKey ? .1 : .01;
    if (event.key === "ArrowLeft") ftCustom.saturation = clamp(ftCustom.saturation - step);
    else if (event.key === "ArrowRight") ftCustom.saturation = clamp(ftCustom.saturation + step);
    else if (event.key === "ArrowDown") ftCustom.value = clamp(ftCustom.value - step);
    else if (event.key === "ArrowUp") ftCustom.value = clamp(ftCustom.value + step);
    else return;
    event.preventDefault();
    event.stopPropagation();
    ftPaintCustom({ preview: true });
  });
  $("ft-hue").oninput = () => {
    ftCustom.hue = Number($("ft-hue").value);
    ftPaintCustom({ preview: true });
  };
  $("ft-hex").oninput = () => {
    const input = $("ft-hex"), hex = ftNormalizeHex(input.value);
    input.setCustomValidity("");
    if (!hex) { ftClearDraft(); return; }
    ftCustom = ftColorChannels(hex);
    ftPaintCustom({ preview: true, updateHex: false });
  };
  $("ft-apply-hex").onclick = () => {
    const input = $("ft-hex");
    const hex = ftNormalizeHex(input.value);
    if (!hex) {
      $("ft-color-precision").open = true;
      input.setCustomValidity("Enter a three- or six-digit hex color such as #123456.");
      input.reportValidity();
      return;
    }
    ftCommitColor(hex);
  };
  $("ft-hex").onkeydown = (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    $("ft-apply-hex").click();
  };
  $("ft-custom").addEventListener("toggle", ftPositionPicker);
  $("ft-color-precision").addEventListener("toggle", ftPositionPicker);
  window.addEventListener("resize", ftPositionPicker);
  picker.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault(); event.stopPropagation();
    ftCloseColor();
    $("ft-color").focus();
  });
  picker.addEventListener("toggle", () => {
    if (!picker.matches(":popover-open")) ftCloseColor();
  });
  ftReady = true;
  ftPaint();
  wbToolbarLayout();
  return result;
};
