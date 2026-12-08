// The same declarative settings are used in native projects and the AI schema.
const elementAnimationAttr = 'data-studio-animation';
const elementAnimationEffects = {
  enter: ['fade', 'grow', 'slide-left', 'slide-right', 'slide-up', 'slide-down'],
  value: ['count', 'reveal'],
  exit: ['fade', 'shrink', 'slide-left', 'slide-right', 'slide-up', 'slide-down'],
};
const elementAnimationTriggers = ['click', 'with', 'after'];

function elementAnimationSchema(type) {
  const valueEffects = type === 'metric' ? ['count'] : type === 'chart' ? ['reveal'] : [];
  const properties = {};
  for (const [phase, effects] of Object.entries(elementAnimationEffects)) {
    if (phase === 'value' && type && !valueEffects.length) continue;
    const fields = {
      effect: { type: 'string', enum: phase === 'value' && type ? valueEffects : effects },
      trigger: { type: 'string', enum: elementAnimationTriggers },
      duration: { type: 'integer', minimum: 0, maximum: 5000 },
      delay: { type: 'integer', minimum: 0, maximum: 5000 },
    };
    if (phase === 'value' && (!type || type === 'metric'))
      fields.from = { type: 'number', minimum: -1e12, maximum: 1e12 };
    properties[phase] = { type: 'object', additionalProperties: false, required: ['effect'], properties: fields };
  }
  return { type: 'object', additionalProperties: false, properties };
}

function elementAnimationNormalize(value, type) {
  const fail = () => { throw Error('Invalid element animation settings.'); };
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
  const schema = elementAnimationSchema(type).properties, result = {};
  for (const phase of Object.keys(value)) {
    const cue = value[phase], rule = Object.hasOwn(schema, phase) && schema[phase].properties;
    if (!rule || !cue || typeof cue !== 'object' || Array.isArray(cue) ||
        !rule.effect.enum.includes(cue.effect) || Object.keys(cue).some(key => !Object.hasOwn(rule, key))) fail();
    for (const key of ['duration', 'delay']) {
      if (Object.hasOwn(cue, key) && (!Number.isInteger(cue[key]) || cue[key] < 0 || cue[key] > rule[key].maximum)) fail();
    }
    if (Object.hasOwn(cue, 'trigger') && !elementAnimationTriggers.includes(cue.trigger)) fail();
    if (Object.hasOwn(cue, 'from') &&
        (cue.effect !== 'count' || !Number.isFinite(cue.from) || Math.abs(cue.from) > 1e12)) fail();
    result[phase] = { effect: cue.effect, trigger: cue.trigger ?? (phase === 'exit' ? 'click' : 'after'),
      duration: cue.duration ?? (phase === 'value' ? 800 : 400), delay: cue.delay ?? 0 };
    if (cue.effect === 'count') result[phase].from = cue.from ?? 0;
  }
  return result;
}

function elementAnimationRead(value) {
  if (typeof value !== 'string' || value.length > 1000) throw Error('Invalid element animation settings.');
  return elementAnimationNormalize(JSON.parse(value));
}
