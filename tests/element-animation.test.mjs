import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { archivePath } from './archive-path.mjs';
import { click, selectTab } from './ui.mjs';
import { exportZip, importZip, operations, snapshot } from './collection-ui.mjs';

const browser = await chromium.launch({
  headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox'],
});
test.after(() => browser.close());

const attribute = 'data-studio-animation';
const deck = {
  format: 'presentation-studio-authoring', version: 1, title: 'Animation test',
  slides: [{
    title: 'Quarterly metrics',
    blocks: [
      { type: 'metric', value: '6.4%', label: 'Churn', animation: {
        enter: { effect: 'grow', trigger: 'click', duration: 1000 },
        value: { effect: 'count', from: 8.2, duration: 800 },
        exit: { effect: 'shrink', trigger: 'click', duration: 0 },
      } },
      { type: 'chart', kind: 'column', title: 'Net change', labels: ['Before', 'After'],
        series: [{ name: 'Change', values: [-3, 6] }],
        animation: { value: { effect: 'reveal', trigger: 'with', duration: 800 } } },
      { type: 'chart', kind: 'line', title: 'Trend', labels: ['Q1', 'Q2'],
        series: [{ name: 'Change', values: [5, 2] }],
        animation: { value: { effect: 'reveal', trigger: 'with', duration: 800 } } },
    ],
  }, { title: 'Next slide', blocks: [{ type: 'paragraph', text: 'Next content' }] }],
};

async function openDeck() {
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1366, height: 850 } });
  page.setDefaultTimeout(12000);
  await page.context().setOffline(true);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(pathToFileURL(resolve('dist/presentation-studio.html')).href + '?start=present');
  await page.locator('#open-full-editor').click();
  await click(page, '#lw-open');
  await page.locator('#lw-tab-create').click();
  await page.locator('#lw-json').fill(JSON.stringify(deck));
  await page.locator('#lw-validate').click();
  await page.locator('#pa-preview-select').waitFor();
  await page.locator('#lw-review-open').click();
  if (await page.locator('#hub-switch').evaluate(dialog => dialog.open)) await page.locator('#hub-save-switch').click();
  await page.locator('#lw-panel').waitFor({ state: 'hidden' });
  return { page, errors };
}

test('animation Inspector supports edit, preview, undo and lossless editable export', async () => {
  const { page, errors } = await openDeck();
  try {
    const metric = page.locator('#fe-preview .component-metric');
    assert.equal(await metric.locator('h3').textContent(), '6.4%');
    assert.equal(await metric.isVisible(), true);
    const before = await snapshot(page);
    await metric.click();
    const tabs = page.getByRole('tablist', { name: 'Inspector sections' });
    await tabs.getByRole('tab', { name: 'Style', exact: true }).click();
    assert.equal(await page.locator('#element-animation-form').isVisible(), false);
    await page.keyboard.press('ArrowRight');
    assert.equal(await tabs.getByRole('tab', { name: 'Animations' }).getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#vb-toolbar').isVisible(), false);
    assert.equal(await page.locator('#iw-actions').isVisible(), false);
    const form = page.locator('#element-animation-form');
    const entrance = form.locator('[data-phase=enter]');
    const exit = form.locator('[data-phase=exit]');
    await entrance.locator('summary').click();
    await exit.locator('summary').click();
    assert.equal(await entrance.getByLabel('Effect').inputValue(), 'grow');
    await entrance.getByLabel('Effect').selectOption('slide-right');
    await exit.getByLabel('Effect').selectOption('fade');
    await page.locator('#element-animation-preview').click();
    const draft = page.locator('#element-animation-dialog');
    const draftMetric = draft.locator('.component-metric');
    assert.match(await draftMetric.evaluate(el => el.style.translate), /48px/);
    await draft.getByRole('button', { name: 'Next cue' }).click();
    await draft.getByRole('button', { name: 'Next cue' }).click();
    assert.equal(await draftMetric.isVisible(), false);
    await draft.getByRole('button', { name: 'Close' }).click();
    assert.deepEqual((await snapshot(page)).state, before.state);
    await form.getByRole('button', { name: 'Apply animations' }).click();
    const edited = await snapshot(page);
    const metricNode = edited.state.slides[0].tree.find(node => node.attrs?.class?.includes('component-metric'));
    assert.equal(JSON.parse(metricNode.attrs[attribute]).enter.effect, 'slide-right');
    assert.equal(JSON.parse(metricNode.attrs[attribute]).exit.effect, 'fade');
    await page.locator('#fe-undo').click();
    assert.deepEqual((await snapshot(page)).state, before.state);
    await metric.click();
    await tabs.getByRole('tab', { name: 'Animations' }).click();
    await page.locator('#element-animation-preview').click();
    const dialog = page.locator('#element-animation-dialog');
    const previewMetric = dialog.locator('.component-metric');
    assert.equal(await previewMetric.isVisible(), false);
    assert.equal(await previewMetric.locator('h3').textContent(), '8.2%');
    assert.equal(await dialog.locator('.ps-chart [data-animation-baseline]').first().getAttribute('height'), '0');
    await dialog.getByRole('button', { name: 'Next cue' }).click();
    await previewMetric.waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelector('#element-animation-dialog .component-metric h3').textContent === '6.4%');
    await dialog.getByRole('button', { name: 'Next cue' }).click();
    assert.equal(await previewMetric.isVisible(), false);
    await dialog.getByRole('button', { name: 'Replay' }).click();
    assert.equal(await previewMetric.locator('h3').textContent(), '8.2%');
    await dialog.getByRole('button', { name: 'Close' }).click();
    assert.equal(await metric.locator('h3').textContent(), '6.4%');

    const restored = await importZip(browser, await exportZip(page), before.projectId);
    try {
      assert.deepEqual((await snapshot(restored)).state, before.state);
    } finally { await restored.close(); }

    const nodeKey = metricNode.attrs.class.match(/\bblock-[\w-]+/)[0];
    const rejected = await operations(page, [{ type: 'animation.update', slideId: before.state.slides[0].id,
      keys: [nodeKey], phase: 'enter', cue: { effect: 'fade', duration: -1 } }]);
    assert.equal(rejected.ok, false);
    assert.deepEqual((await snapshot(page)).state, before.state);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('offline playback and booth advance reduced-motion cues before leaving the slide', async () => {
  const { page, errors } = await openDeck();
  try {
    for (const mode of ['playback', 'booth']) {
      if (mode === 'booth') {
        await selectTab(page, 'Presentation settings');
        await click(page, '#booth-open');
        await page.locator('#booth-password').fill('animation-test-passphrase');
        await page.locator('#booth-confirm').fill('animation-test-passphrase');
      }
      const bytes = await exportZip(page, mode === 'booth' ? '#booth-export' : '#fe-playback');
      const files = await page.evaluate(async data => {
        const zip = await JSZip.loadAsync(new Uint8Array(data));
        return Promise.all(Object.values(zip.files).filter(file => !file.dir)
          .map(async file => [file.name, Array.from(await file.async('uint8array'))]));
      }, [...bytes]);
      const folder = resolve('test-results', 'element-animation-' + mode);
      for (const [name, data] of files) {
        const path = archivePath(folder, name);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, Uint8Array.from(data));
      }
      const reopened = await browser.newPage({ reducedMotion: 'reduce' });
      reopened.on('pageerror', error => errors.push(error.message));
      try {
        await reopened.context().setOffline(true);
        await reopened.goto(pathToFileURL(resolve(folder, 'index.html')).href + '?start=present');
        const active = reopened.locator('#stage .slide.active');
        const metric = active.locator('.component-metric');
        await metric.waitFor({ state: 'attached' });
        const bar = active.locator('[data-animation-baseline]').first();
        const line = active.locator('[data-animation-line]');
        assert.equal(await metric.isVisible(), false);
        assert.equal(await bar.getAttribute('height'), '0');
        assert.ok(await line.getAttribute('clip-path'));
        const next = reopened.locator(mode === 'booth' ? '#booth-next' : '#next');
        await next.click();
        assert.equal(await metric.isVisible(), true);
        assert.equal(await metric.locator('h3').textContent(), '6.4%');
        assert.ok(Number(await bar.getAttribute('height')) > 0);
        await next.click();
        assert.equal(await metric.isVisible(), false);
        await next.click();
        await active.getByText('Next content', { exact: true }).waitFor();
      } finally { await reopened.close(); }
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
