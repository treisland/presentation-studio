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
  const changes = Array.isArray(operation.changes) ? operation.changes : [operation];
  if (!changes.length || changes.length > 3) editingFail('INVALID', 'Choose up to three animation phases.');
  for (const { phase, stagger = 0 } of changes) {
    if (!Object.hasOwn(elementAnimationEffects, phase) || !Number.isInteger(stagger) || stagger < 0 || stagger > 5000)
      editingFail('INVALID', 'Choose an animation phase and a stagger between 0 and 5000 ms.');
  }
  for (const [index, { node }] of entries.entries()) {
    if (!node) editingFail('INVALID', 'Select slide content to animate.');
    let value = node.attrs[elementAnimationAttr];
    for (const change of changes) value = elementAnimationDraft(node, value, change, index);
    if (value) node.attrs[elementAnimationAttr] = value;
    else delete node.attrs[elementAnimationAttr];
  }
});

function elementAnimationDraft(node, value, { phase, cue, stagger }, index) {
  const saved = value ? elementAnimationRead(value) : {};
  if (cue) {
    const timing = index && stagger ? { trigger: 'with', delay: stagger } : {};
    Object.assign(saved, elementAnimationNormalize({ [phase]: { ...cue, ...timing } }, elementAnimationType(node)));
  } else delete saved[phase];
  return Object.keys(saved).length ? JSON.stringify(saved) : '';
}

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
  const names = { enter: 'Entrance', value: 'Value', exit: 'Exit' };
  panel.innerHTML = `
    <p id="element-animation-hint" class="wp-hint">Select a slide content element to add an animation.</p>
    <form id="element-animation-form">
      ${Object.entries(names).map(([phase, name]) => `
        <details data-phase="${phase}">
          <summary><strong>${name}</strong><span></span></summary>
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
        </details>`).join('')}
      <button type="submit" disabled>Apply animations</button>
    </form>
    <button type="button" id="element-animation-preview">Preview slide animations</button>`;
  $('wp-fields').append(panel);
  const form = $('element-animation-form'), apply = form.querySelector('[type=submit]');
  const sections = [...form.querySelectorAll('details')].map(section => ({
    section, phase: section.dataset.phase, fields: Object.fromEntries([...section.querySelectorAll('input,select')].map(input => [input.name, input])),
  }));
  const dirty = new Set();
  const setVisible = (input, visible) => {
    input.disabled = !visible;
    input.closest('label').hidden = !visible;
  };
  function refresh({ section, fields }, { selected, locked }) {
    const { effect, trigger, duration, delay, from, stagger } = fields;
    const timing = section.querySelector('fieldset');
    const active = effect.value && effect.value !== 'mixed';
    timing.hidden = !active;
    timing.disabled = !active || locked;
    setVisible(from, effect.value === 'count');
    setVisible(stagger, selected.length > 1);
    section.querySelector('summary span').textContent = active
      ? [elementAnimationLabels[effect.value], trigger.selectedOptions[0].textContent,
        duration.value && duration.value + ' ms', Number(delay.value) && delay.value + ' ms delay'].filter(Boolean).join(' · ')
      : effect.value === 'mixed' ? 'Mixed effects' : 'None';
    apply.disabled = locked || !dirty.size;
  }
  let painted = '';
  const paint = () => {
    const context = selection(), { selected, locked } = context;
    const supported = selected.length > 0 && selected.every(({ node }) => node);
    form.hidden = !supported;
    $('element-animation-hint').hidden = supported;
    if (!supported) { painted = ''; dirty.clear(); return; }
    const types = new Set(selected.map(({ node }) => elementAnimationType(node)));
    const phases = elementAnimationSchema(types.size === 1 ? [...types][0] : 'content').properties;
    const signature = JSON.stringify([projectMeta.id, projectSelected, locked, Object.keys(phases),
      selected.map(({ key, node }) => [key, node.attrs[elementAnimationAttr]])]);
    if (painted === signature) return;
    painted = signature;
    dirty.clear();
    const settings = selected.map(({ node }) => node.attrs[elementAnimationAttr]
      ? elementAnimationRead(node.attrs[elementAnimationAttr]) : {});
    for (const row of sections) {
      const { section, phase, fields: { effect, trigger, duration, delay, from, stagger } } = row;
      section.hidden = !phases[phase];
      if (section.hidden) {
        section.querySelector('fieldset').disabled = true;
        continue;
      }
      const choices = phases[phase].properties.effect.enum;
      effect.replaceChildren(new Option('None', ''), ...choices.map(key => new Option(elementAnimationLabels[key], key)));
      const first = settings[0][phase];
      const mixed = settings.some(value => JSON.stringify(value[phase]) !== JSON.stringify(first));
      if (mixed) effect.prepend(new Option('Mixed effects', 'mixed'));
      if (mixed) effect.options[0].disabled = true;
      effect.value = mixed ? 'mixed' : choices.includes(first?.effect) ? first.effect : '';
      trigger.value = first?.trigger ?? (phase === 'exit' ? 'click' : 'after');
      duration.value = first?.duration ?? (phase === 'value' ? 800 : 400);
      delay.value = first?.delay ?? 0;
      from.value = first?.from ?? 0;
      stagger.value = 0;
      effect.disabled = locked;
      refresh(row, context);
    }
  };
  for (const row of sections) row.section.addEventListener('input', () => {
    dirty.add(row.phase);
    refresh(row, selection());
  });

  function draftChanges() {
    return sections.filter(({ phase }) => dirty.has(phase)).map(({ phase, fields }) => {
      const { effect, trigger, duration, delay, from, stagger } = fields;
      const cue = effect.value ? { effect: effect.value, trigger: trigger.value,
        duration: duration.valueAsNumber, delay: delay.valueAsNumber } : null;
      if (cue?.effect === 'count') cue.from = from.valueAsNumber;
      return { phase, cue, stagger: stagger.disabled ? 0 : stagger.valueAsNumber };
    });
  }

  function validateDraft() {
    const invalid = form.querySelector(':invalid:not(form)');
    if (invalid) invalid.closest('details').open = true;
    return form.reportValidity();
  }

  form.onsubmit = event => {
    event.preventDefault();
    const { selected, locked } = selection();
    if (locked || !dirty.size || !validateDraft()) return;
    const keys = selected.map(({ key }) => key);
    if (componentRun({ type: 'animation.update', keys, changes: draftChanges() }).ok) {
      painted = '';
      paint();
    }
  };
  form.noValidate = true;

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
    if (!projectPreviewNode || (dirty.size && !validateDraft())) return;
    const clone = projectPreviewNode.cloneNode(true);
    if (dirty.size) {
      const tree = projectModel().tree, changes = draftChanges();
      const entries = selection().selected.sort((a, b) => tree.indexOf(a.node) - tree.indexOf(b.node));
      entries.forEach((entry, index) => {
        const element = spElement(clone, entry);
        if (!element) return;
        let value = element.getAttribute(elementAnimationAttr);
        for (const change of changes) value = elementAnimationDraft(entry.node, value, change, index);
        if (value) element.setAttribute(elementAnimationAttr, value);
        else element.removeAttribute(elementAnimationAttr);
      });
    }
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
