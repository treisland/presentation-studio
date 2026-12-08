function elementAnimationType(node) {
  if (mgHas(node, 'component-metric')) return 'metric';
  const chart = chartData(node);
  if (chart && chart.kind !== 'donut') return 'chart';
  return 'content';
}

editingRegisterOperation('animation.update', (state, operation) => {
  const model = editingSlide(state, operation.slideId);
  const entries = componentTargets(state, model, operation.keys, false)
    .sort((a, b) => model.tree.indexOf(a.node) - model.tree.indexOf(b.node));
  const { phase, cue, stagger = 0 } = operation;
  if (!Object.hasOwn(elementAnimationEffects, phase) || !Number.isInteger(stagger) || stagger < 0 || stagger > 5000)
    editingFail('INVALID', 'Choose an animation phase and a stagger between 0 and 5000 ms.');
  for (const [index, { node }] of entries.entries()) {
    if (!node) editingFail('INVALID', 'Select slide content to animate.');
    const saved = node.attrs[elementAnimationAttr] ? elementAnimationRead(node.attrs[elementAnimationAttr]) : {};
    if (cue) {
      const timing = index && stagger ? { trigger: 'with', delay: stagger } : {};
      Object.assign(saved, elementAnimationNormalize({ [phase]: { ...cue, ...timing } }, elementAnimationType(node)));
    } else delete saved[phase];
    if (Object.keys(saved).length) node.attrs[elementAnimationAttr] = JSON.stringify(saved);
    else delete node.attrs[elementAnimationAttr];
  }
});

const elementAnimationLabels = {
  fade: 'Fade', grow: 'Grow', shrink: 'Shrink', 'slide-left': 'Slide left',
  'slide-right': 'Slide right', 'slide-up': 'Slide up', 'slide-down': 'Slide down',
  count: 'Count up or down', reveal: 'Reveal plot',
};

function elementAnimationInspector() {
  const selection = () => icSelection();
  const panel = document.createElement('section');
  panel.id = 'element-animation-panel';
  panel.dataset.wpPart = 'animations';
  panel.innerHTML = `
    <p id="element-animation-hint" class="wp-hint">Select a slide content element to add an animation.</p>
    <form id="element-animation-form">
      <label>Phase<select name="phase">
        <option value="enter">Entrance</option><option value="exit">Exit</option><option value="value">Value</option>
      </select></label>
      <label>Effect<select name="effect"></select></label>
      <fieldset>
        <label>Start<select name="trigger">
          <option value="click">On click / Next</option><option value="with">With previous</option><option value="after">After previous</option>
        </select></label>
        <label>Duration (ms)<input name="duration" type="number" min="0" max="5000" required></label>
        <label>Delay (ms)<input name="delay" type="number" min="0" max="5000" required></label>
        <label>Count from<input name="from" type="number" min="-1000000000000" max="1000000000000" step="any" required></label>
        <label>Stagger selected elements (ms)<input name="stagger" type="number" min="0" max="5000" value="0" required></label>
      </fieldset>
      <button type="submit">Apply animation</button>
    </form>
    <button type="button" id="element-animation-preview">Preview slide animations</button>`;
  $('wp-fields').append(panel);
  const form = $('element-animation-form');
  const { phase, effect, trigger, duration, delay, from, stagger } = form.elements;
  const setVisible = (input, visible) => {
    input.disabled = !visible;
    input.closest('label').hidden = !visible;
  };
  const timing = () => {
    form.querySelector('fieldset').disabled = !effect.value;
    setVisible(from, effect.value === 'count');
    setVisible(stagger, selection().selected.length > 1);
  };
  let painted = "";
  const paint = () => {
    const { selected, locked } = selection();
    const supported = selected.length > 0 && selected.every(({ node }) => node);
    form.hidden = !supported;
    $('element-animation-hint').hidden = supported;
    if (!supported) { painted = ""; return; }
    const types = new Set(selected.map(({ node }) => elementAnimationType(node)));
    const type = types.size === 1 ? [...types][0] : 'content';
    const phases = elementAnimationSchema(type).properties;
    phase.querySelector('[value=value]').disabled = !phases.value;
    if (!phases[phase.value]) phase.value = 'enter';
    const signature = JSON.stringify([projectMeta.id, projectSelected, locked, phase.value, type,
      selected.map(({ key, node }) => [key, node.attrs[elementAnimationAttr]])]);
    if (painted === signature) return;
    painted = signature;
    const choices = phases[phase.value].properties.effect.enum;
    effect.replaceChildren(new Option('None', ''), ...choices.map(key => new Option(elementAnimationLabels[key], key)));
    const saved = selected[0].node.attrs[elementAnimationAttr];
    const cue = saved && elementAnimationRead(saved)[phase.value];
    effect.value = choices.includes(cue?.effect) ? cue.effect : '';
    trigger.value = cue?.trigger ?? (phase.value === 'exit' ? 'click' : 'after');
    duration.value = cue?.duration ?? (phase.value === 'value' ? 800 : 400);
    delay.value = cue?.delay ?? 0;
    from.value = cue?.from ?? 0;
    stagger.value = 0;
    phase.disabled = effect.disabled = form.querySelector('[type=submit]').disabled = locked;
    timing();
    form.querySelector('fieldset').disabled ||= locked;
  };
  form.onsubmit = event => {
    event.preventDefault();
    const { selected, locked } = selection();
    if (locked) return;
    const cue = effect.value ? { effect: effect.value, trigger: trigger.value,
      duration: duration.valueAsNumber, delay: delay.valueAsNumber } : null;
    if (cue?.effect === 'count') cue.from = from.valueAsNumber;
    componentRun({ type: 'animation.update', phase: phase.value, keys: selected.map(({ key }) => key),
      cue, stagger: stagger.disabled ? 0 : stagger.valueAsNumber });
    paint();
  };
  phase.onchange = paint;
  effect.onchange = timing;

  const dialog = document.createElement('dialog');
  dialog.id = 'element-animation-dialog';
  dialog.setAttribute('aria-labelledby', 'element-animation-title');
  dialog.innerHTML = `
    <h2 id="element-animation-title">Animation preview</h2>
    <div class="element-animation-stage"></div>
    <button type="button" id="element-animation-replay">Replay</button>
    <button type="button" id="element-animation-next">Next cue</button>
    <button type="button" id="element-animation-close">Close</button>`;
  document.body.append(dialog);
  const stage = dialog.querySelector('.element-animation-stage');
  const player = elementAnimationPlayer(nxMotionDisabled);
  const resize = new ResizeObserver(() => {
    if (stage.firstElementChild) stage.firstElementChild.style.transform = 'scale(' + stage.clientWidth / 1920 + ')';
  });
  const replay = () => {
    player.mount(stage.querySelector('.slide'), true);
    $('element-animation-next').disabled = !player.hasNext();
  };
  $('element-animation-preview').onclick = () => {
    if (!projectPreviewNode) return;
    const clone = projectPreviewNode.cloneNode(true);
    clone.inert = true;
    clone.dataset.blockMode = 'preview';
    Object.assign(clone.style, { transformOrigin: 'top left', left: '0', top: '0' });
    stage.replaceChildren(clone);
    dialog.showModal();
    resize.observe(stage);
    replay();
  };
  dialog.addEventListener('close', () => {
    resize.disconnect();
    player.mount(null);
    stage.replaceChildren();
  });
  $('element-animation-replay').onclick = replay;
  $('element-animation-next').onclick = () => {
    player.next();
    $('element-animation-next').disabled = !player.hasNext();
  };
  $('element-animation-close').onclick = () => dialog.close();
  dialog.addEventListener('keydown', event => event.stopPropagation());
  return paint;
}

let paintElementAnimationInspector;
const elementAnimationInit = projectInit;
projectInit = function (...args) {
  const result = elementAnimationInit(...args);
  if (!projectPlayback && !paintElementAnimationInspector) paintElementAnimationInspector = elementAnimationInspector();
  paintElementAnimationInspector?.();
  return result;
};
const elementAnimationPaint = icPaint;
icPaint = function (...args) {
  const result = elementAnimationPaint(...args);
  paintElementAnimationInspector?.();
  return result;
};
