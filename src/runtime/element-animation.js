// This factory is also serialized into standalone booth exports.
function elementAnimationPlayer(reducedMotion) {
  const attribute = 'data-studio-animation';
  let slide, groups = [], groupIndex = 0, frame = 0, pending = null, restore = [], clipSerial = 0;
  const duration = cue => reducedMotion() ? 0 : cue.duration;
  const delay = cue => reducedMotion() ? 0 : cue.delay;
  const ease = t => 1 - (1 - t) ** 3;

  function metric(element, from) {
    const field = element.matches('.component-metric') && element.firstElementChild;
    if (!field) return null;
    const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
    if (!walker.nextNode()) return null;
    const text = walker.currentNode, original = text.data;
    if (walker.nextNode()) return null;
    const match = original.match(/^([^0-9+−-]*)([+−-]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?([^0-9]*)$/);
    if (!match) return null;
    const [, prefix, sign, integer, decimal = '', suffix] = match;
    const target = Number((sign === '−' ? '-' : sign) + integer.replaceAll(',', '') + decimal);
    if (!Number.isFinite(target) || Math.abs(target) > 1e12 || decimal.length > 13) return null;
    const formatter = new Intl.NumberFormat('en-US', {
      useGrouping: integer.includes(','), minimumFractionDigits: Math.max(0, decimal.length - 1),
      maximumFractionDigits: Math.max(0, decimal.length - 1),
    });
    const variants = field.style.fontVariantNumeric;
    field.style.fontVariantNumeric = 'tabular-nums';
    restore.push([text, node => { node.data = original; }],
      [field, node => { node.style.fontVariantNumeric = variants; }]);
    return t => {
      const value = (1 - t) * from + t * target;
      let formatted = formatter.format(value === 0 ? 0 : value);
      if (sign === '−') formatted = formatted.replace('-', '−');
      if (sign === '+' && value >= 0) formatted = '+' + formatted;
      text.data = t === 1 ? original : prefix + formatted + suffix;
    };
  }

  function chart(element) {
    const bars = [...element.querySelectorAll('[data-animation-baseline]')].map(mark => {
      const horizontal = mark.dataset.animationAxis === 'x';
      const position = horizontal ? 'x' : 'y', size = horizontal ? 'width' : 'height';
      const start = Number(mark.getAttribute(position)), extent = Number(mark.getAttribute(size));
      const baseline = Number(mark.dataset.animationBaseline);
      const paint = (node, t) => {
        node.setAttribute(position, t === 1 ? start : baseline + (start - baseline) * t);
        node.setAttribute(size, extent * t);
      };
      restore.push([mark, node => paint(node, 1)]);
      return t => paint(mark, t);
    });
    if (bars.length) return t => bars.forEach(draw => draw(t));
    const line = element.querySelector('[data-animation-line]');
    if (!line) return null;
    const svg = line.ownerSVGElement, namespace = svg.namespaceURI;
    const clip = document.createElementNS(namespace, 'clipPath');
    do { clip.id = 'studio-animation-clip-' + ++clipSerial; } while (document.getElementById(clip.id));
    const rect = document.createElementNS(namespace, 'rect');
    rect.setAttribute('height', '320');
    clip.append(rect);
    svg.prepend(clip);
    line.setAttribute('clip-path', 'url(#' + clip.id + ')');
    restore.push([line, node => node.removeAttribute('clip-path')], [clip, node => node.remove()]);
    return t => rect.setAttribute('width', 640 * t);
  }

  function appearance(element, cue, phase) {
    const style = element.style, original = {
      opacity: style.opacity, scale: style.scale, translate: style.translate, visibility: style.visibility,
    }, inert = element.inert;
    const opacity = Number(getComputedStyle(element).opacity);
    const direction = cue.effect.slice(6);
    const vector = { left: [-48, 0], right: [48, 0], up: [0, -48], down: [0, 48] }[direction];
    restore.push([element, node => { Object.assign(node.style, original); node.inert = inert; }]);
    return t => {
      const shown = phase === 'enter' ? t : 1 - t;
      style.opacity = shown === 1 ? original.opacity : String(opacity * shown);
      style.visibility = shown === 0 ? 'hidden' : original.visibility;
      element.inert = inert || shown === 0;
      if (cue.effect === 'grow' || cue.effect === 'shrink')
        style.scale = shown === 1 ? original.scale : String(.78 + .22 * shown);
      if (vector) {
        const sign = phase === 'enter' ? -1 : 1;
        style.translate = shown === 1 ? original.translate : vector.map(v => v * sign * (1 - shown) + 'px').join(' ');
      }
    };
  }

  function paintGroup(group, time, instant = false) {
    let busy = false;
    for (const item of group) {
      if (item.done) continue;
      if (!instant && time < item.start) { busy = true; continue; }
      const t = instant || !item.duration ? 1 : Math.min(1, (time - item.start) / item.duration);
      item.paint(ease(t));
      item.done = t === 1;
      busy ||= !item.done;
    }
    return busy;
  }

  function finish() {
    cancelAnimationFrame(frame);
    if (pending) paintGroup(pending, 0, true);
    pending = null;
  }

  function play(group) {
    if (!group?.length) return;
    pending = group;
    const start = performance.now();
    const tick = now => {
      if (paintGroup(group, Math.max(0, now - start), reducedMotion())) frame = requestAnimationFrame(tick);
      else pending = null;
    };
    tick(start);
  }

  function mount(next, restart = false) {
    if (slide === next && !restart) return;
    cancelAnimationFrame(frame);
    pending = null;
    for (const [node, reset] of restore.reverse()) reset(node);
    restore = [];
    slide = next;
    groups = [[]];
    groupIndex = 0;
    const elements = [...(slide?.querySelectorAll('[' + attribute + ']') ?? [])]
      .filter(element => !element.closest('.sp-hidden,.ce-hidden,[hidden]'))
      .map(element => ({ element, settings: JSON.parse(element.getAttribute(attribute)) }));
    // Within each phase, follow the slide's element order.
    const initialize = [];
    for (const phase of ['enter', 'value', 'exit']) {
      for (const { element, settings } of elements) {
        const cue = settings[phase];
        if (!cue) continue;
        const paint = phase !== 'value' ? appearance(element, cue, phase) :
          cue.effect === 'count' ? metric(element, cue.from) : chart(element);
        if (!paint) continue;
        if (phase !== 'exit') initialize.push(paint);
        if (cue.trigger === 'click') groups.push([]);
        const group = groups.at(-1), previous = group.at(-1);
        const anchor = previous ? previous.start + (cue.trigger === 'after' ? previous.duration : 0) : 0;
        const ownPrevious = group.findLast(item => item.element === element);
        const start = Math.max(anchor + delay(cue), ownPrevious ? ownPrevious.start + ownPrevious.duration : 0);
        group.push({ element, start, duration: duration(cue), paint });
      }
    }
    initialize.forEach(paint => paint(0));
    play(groups[0]);
  }

  function next(automatic = false) {
    if (groupIndex + 1 < groups.length) {
      finish();
      play(groups[++groupIndex]);
      return true;
    }
    if (!pending) return false;
    finish();
    return !automatic;
  }

  function staticClone(root) {
    const clone = root.cloneNode(true);
    const copies = [];
    for (const [node, reset] of restore) {
      if (!root.contains(node)) continue;
      const path = [];
      for (let current = node; current !== root; current = current.parentNode)
        path.push(Array.prototype.indexOf.call(current.parentNode.childNodes, current));
      copies.push([path.reverse().reduce((parent, index) => parent.childNodes[index], clone), reset]);
    }
    for (const [node, reset] of copies.reverse()) reset(node);
    return clone;
  }

  return { mount, next, staticClone, hasNext: () => groupIndex + 1 < groups.length };
}

const liveElementAnimations = elementAnimationPlayer(nxMotionDisabled);
