import { selectTab } from './ui.mjs';
import { archivePath } from './archive-path.mjs';
import { click, reveal } from './ui.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readFile, writeFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { resolve, dirname } from "node:path";
import vm from "node:vm";
const { chromium } = createRequire(import.meta.url)("playwright");
const root = fileURLToPath(new URL("../", import.meta.url));
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_EXECUTABLE_PATH
    ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }
    : {}),
  args: ["--no-sandbox"],
});
test.after(() => browser.close());
const sandbox = {
  setImmediate,
  clearImmediate,
  setTimeout,
  clearTimeout,
  Uint8Array,
  ArrayBuffer,
  TextEncoder,
  TextDecoder,
};
vm.runInNewContext(
  await readFile(resolve(root, "vendor/jszip-3.10.1.min.js"), "utf8"),
  sandbox,
);
test('distributions have no external runtime scripts or stylesheets', async () => {
  const page = await browser.newPage();
  try {
    for (const file of ['presentation-studio.html', 'presentation-studio-blank.html']) {
      await page.goto(('file://' + resolve(root, 'dist', file)) + '?start=present');
      assert.equal(await page.locator('script[src], link[rel~="stylesheet"]').count(), 0, file);
    }
    await page.setContent('<SCRIPT SRC = "data:text/javascript,"></SCRIPT><LINK REL="alternate StyleSheet" href="data:text/css,">');
    assert.equal(await page.locator('script[src], link[rel~="stylesheet"]').count(), 2);
  } finally {
    await page.close();
  }
});

test('path-like text saves and script delimiters survive editable and playback exports', async () => {
  const page = await browser.newPage({ acceptDownloads: true });
  const payload = '</script><script>globalThis.exportInjection=true</script>';
  const pack = JSON.parse(await readFile(resolve(root, 'templates/blank/presentation.json'), 'utf8'));
  pack.meta.name = 'assets/project.txt';
  pack.state.slides[0].title = payload;
  pack.state.slides[0].notes = 'assets/notes.txt';
  pack.state.slides[0].tree = [{ tag: 'p', children: [{ text: 'assets/example.png' }, { text: payload }] }];
  try {
    await page.goto(('file://' + resolve(root, 'dist/presentation-studio-blank.html')) + '?start=present');
    await click(page,'#hub-presentations');
    await page.locator('#hub-file').setInputFiles({ name: 'text-only.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)) });
    await page.waitForFunction(() => document.getElementById('fe-status').dataset.saveState === 'saved');
    await page.locator('#open-full-editor').click();
    for (const [selector, name] of [['#fe-export', 'escaping-editable'], ['#fe-playback', 'escaping-playback']]) {
      const event = page.waitForEvent('download');
      await click(page, selector);
      const archive = resolve(root, 'test-results', name + '.zip');
      await mkdir(dirname(archive), { recursive: true });
      await (await event).saveAs(archive);
      const destination = resolve(root, 'test-results', name);
      const exported = await unpack(archive, destination);
      const reopened = await browser.newPage();
      try {
        await reopened.goto('file://' + resolve(destination, 'index.html'));
        assert.equal(await reopened.evaluate(() => globalThis.exportInjection), undefined);
        const embedded = await reopened.locator('#project-config').textContent();
        assert.equal(JSON.parse(embedded).state.slides[0].title, payload);
        assert.equal(exported.state.slides[0].title, payload);
        assert((await reopened.locator('#stage .slide').first().textContent()).includes(payload));
      } finally {
        await reopened.close();
      }
    }
  } finally {
    await page.close();
  }
});

async function unpack(file, destination) {
  const zip = await sandbox.JSZip.loadAsync(
    new Uint8Array(await readFile(file)),
  );
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    const path = archivePath(destination, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, await entry.async("uint8array"));
  }
  return JSON.parse(await zip.file("presentation.json").async("string"));
}
test("theme logos, brand presets, and transition overrides survive editable and playback packages", async () => {
  const page = await browser.newPage({
    acceptDownloads: true,
    viewport: { width: 1366, height: 768 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const tab = (name) => selectTab(page, name);
  const download = async (selector, name) => {
    const event = page.waitForEvent("download");
    await click(page, selector);
    const path = resolve(root, "test-results", name);
    await mkdir(dirname(path), { recursive: true });
    await (await event).saveAs(path);
    return path;
  };
  try {
    await page.goto(("file://" + resolve(root, "dist/presentation-studio.html")) + '?start=present');
    await page.locator("#open-full-editor").click();
    await page
      .locator("#fe-import-file")
      .setInputFiles(resolve(root, "examples/layout-sampler.json"));
    await page.waitForTimeout(250);
    await tab("Branding");
    await reveal(page, "#nx-logo-variant");
    await page.locator("#nx-logo-variant").selectOption("logoDark");
    await page
      .locator("#fe-logo-file")
      .setInputFiles(resolve(root, "examples/sample-diagram.svg"));
    await page.waitForTimeout(200);
    await reveal(page, "#nx-preset-name");
    await page.locator("#nx-preset-name").fill("Portable sample");
    await reveal(page, "#nx-preset-save");
    await page.locator("#nx-preset-save").click();
    await page.waitForTimeout(200);
    await reveal(page, "#nx-preset-apply");
    await page.locator("#nx-preset-apply").click();
    await reveal(page, "#nx-title-logo");
    await page.locator("#nx-title-logo").check();
    await reveal(page, "#nx-logo-placement");
    await page.locator("#nx-logo-placement").selectOption("right");
    await page.locator("#studio-presentation-theme").selectOption("dark");
    await page.locator("#studio-theme-apply").click();
    await page.waitForFunction(
      () =>
        document.querySelector("#fe-preview .project-logo")?.naturalWidth > 0,
    );
    await tab("Presentation settings");
    await page.locator("#nx-transition").selectOption("fade");
    await page.locator("#nx-speed").selectOption("slow");
    await page.locator("#nx-section-transition").selectOption("zoom");
    await page.locator("#nx-slide-transition").selectOption("slide");
    await page.locator("#nx-disable-motion").check();
    const editable = await download("#fe-export", "experience-editable.zip");
    const playback = await download("#fe-playback", "experience-playback.zip");
    for (const [file, kind] of [
      [editable, "editable"],
      [playback, "playback"],
    ]) {
      const folder = resolve(root, "test-results/experience-" + kind),
        pack = await unpack(file, folder);
      assert.equal(pack.state.presentation.transition, "fade");
      assert.equal(pack.state.presentation.sectionTransition, "zoom");
      assert.equal(pack.state.presentation.disableMotion, true);
      assert.equal(pack.state.slides[0].transition, "slide");
      assert.equal(pack.state.brand.logoPlacement, "right");
      assert.equal(pack.state.brand.titleLogo, true);
      assert(pack.state.brand.logoDark.endsWith(".svg"));
      const reopened = await browser.newPage();
      reopened.on("pageerror", (e) => errors.push(e.message));
      await reopened.goto("file://" + resolve(folder, "index.html"));
      await reopened.waitForFunction(
        () => document.querySelector("#stage .project-logo")?.naturalWidth > 0,
      );
      assert.equal(await reopened.locator("#stage").evaluate(e => getComputedStyle(e).backgroundColor), "rgb(7, 17, 31)");
      assert(
        await reopened
          .locator("body")
          .evaluate((e) => e.classList.contains("nx-no-motion")),
      );
      if (kind === "editable") {
        await reopened.locator("#open-full-editor").click();
        await selectTab(reopened, "Presentation settings");
        assert.equal(
          await reopened.locator("#nx-slide-transition").inputValue(),
          "slide",
        );
      } else {
        assert.equal(pack.checkpoints.length, 0);
        assert(
          await reopened
            .locator("body")
            .evaluate((e) => e.classList.contains("playback-only")),
        );
      }
      await reopened.close();
    }
    // Check real playback without project motion suppression.
    await page.locator("#nx-disable-motion").uncheck();
    await page.locator("#fe-close").click();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    // Hold the real slide animations rather than racing a wall-clock sleep
    // against a busy browser worker. Playback must stay paused until they end.
    const transition = await page.evaluate(() => {
      document.getElementById('play').click();
      document.getElementById('next').click();
      const animations=document.getAnimations().filter(animation=>animation.effect?.target.matches('#stage .slide')&&Number.isFinite(animation.effect.getComputedTiming().endTime));
      animations.forEach(animation=>animation.pause());
      return {active:document.body.classList.contains('nx-transitioning'),count:animations.length};
    });
    assert.equal(transition.active,true);assert(transition.count>0);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(
      await page.locator("#fill").evaluate((e) => e.style.width),
      "0%",
    );
    await page.evaluate(()=>document.getAnimations().filter(animation=>animation.effect?.target.matches('#stage .slide')&&Number.isFinite(animation.effect.getComputedTiming().endTime)).forEach(animation=>animation.finish()));
    await page.waitForFunction(()=>!document.body.classList.contains('nx-transitioning')&&parseFloat(document.getElementById('fill').style.width)>0);
    assert(
      parseFloat(await page.locator("#fill").evaluate((e) => e.style.width)) >
        0,
    );
    await page.locator("#menu").click();
    const qa = page
      .locator(".section-options button")
      .filter({ hasText: "Questions" });
    await qa.click();
    assert.equal(await page.locator("#stage .nx-transition-ghost").count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test("a playback ZIP reaches all 50 slides across sections despite a legacy five-slide loop", async () => {
  const page = await browser.newPage({ acceptDownloads: true });
  const pack = JSON.parse(await readFile(resolve(root, "templates/blank/presentation.json"), "utf8"));
  const base = pack.state.slides[0];
  const groups = ["first", "second", "third"];
  pack.state.sections = groups.map((id) => ({ ...pack.state.sections[0], id, name: id }));
  pack.state.slides = Array.from({ length: 50 }, (_, i) => ({
    ...base,
    id: "slide-" + (i + 1),
    title: "Slide " + (i + 1),
    group: groups[i < 10 ? 0 : i < 30 ? 1 : 2],
    duration: 3,
  }));
  pack.state.loops = { "custom-loop": { name: "Five slides", slideIds: pack.state.slides.slice(0, 5).map((slide) => slide.id) } };
  try {
    await page.goto("file://" + resolve(root, "dist/presentation-studio-blank.html") + "?start=present");
    await click(page, "#hub-presentations");
    await page.locator("#hub-file").setInputFiles({ name: "long.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(pack)) });
    await page.waitForFunction(() => document.querySelector("#vf-title").textContent === "Slide 1");
    await page.locator("#vf-next-section").click();
    assert.equal(await page.locator("#vf-title").textContent(), "Slide 11");
    await page.locator("#open-full-editor").click();
    const download = page.waitForEvent("download");
    await click(page, "#fe-playback");
    const destination = resolve(root, "test-results", "long-section-playback");
    const exported = await unpack(await (await download).path(), destination);
    assert.equal(exported.state.slides.length, 50);
    assert.deepEqual(exported.state.sections.map((section) => section.endBehavior), ["advance", "advance", "advance"]);
    const reopened = await browser.newPage();
    try {
      await reopened.clock.install();
      await reopened.goto("file://" + resolve(destination, "index.html"));
      for (let i = 1; i <= 50; i++) {
        assert.equal(await reopened.locator("#vf-title").textContent(), "Slide " + i);
        await reopened.clock.fastForward(3010);
      }
      assert.equal(await reopened.locator("#vf-title").textContent(), "Slide 50");
      assert.equal(await reopened.locator("#play").textContent(), "Play");
    } finally {
      await reopened.close();
    }
  } finally {
    await page.close();
  }
});

test("Slide Sorter exports only the selected visible slides in section order", async () => {
  const page = await browser.newPage({ acceptDownloads: true });
  try {
    await page.goto("file://" + resolve(root, "dist/presentation-studio.html") + "?start=present");
    await page.locator("#open-full-editor").click();
    await page.locator("#we-sorter-open").click();
    const cards = page.locator(".we-sorter-card");
    const first = await cards.first().getAttribute("data-slide-id");
    const last = await cards.last().getAttribute("data-slide-id");
    await cards.last().locator("input").check();
    await cards.first().locator("input").check();
    await page.locator("#we-sorter-export").click();
    assert.match(await page.locator("#export-slide-summary").textContent(), /^2 slide/);
    const downloaded = page.waitForEvent("download");
    await page.locator("#export-slide-download").click();
    const destination = resolve(root, "test-results", "scoped-playback");
    const pack = await unpack(await (await downloaded).path(), destination);
    assert.deepEqual(pack.state.slides.map((slide) => slide.id), [first, last]);
    const reopened = await browser.newPage();
    try {
      await reopened.goto("file://" + resolve(destination, "index.html"));
      assert.equal(await reopened.locator("#stage .slide.active").getAttribute("data-media-id"), first);
      await reopened.locator("#vf-next-section").click();
      assert.equal(await reopened.locator("#stage .slide.active").getAttribute("data-media-id"), last);
    } finally {
      await reopened.close();
    }
  } finally {
    await page.close();
  }
});

test("AI review remains one Undo step and snapshots are created explicitly", async () => {
  const page = await browser.newPage({ acceptDownloads: true });
  const downloadZip = async (download) => sandbox.JSZip.loadAsync(new Uint8Array(await readFile(await (await download).path())));
  const directory = await mkdtemp(resolve(tmpdir(), "studio-legacy-loop-"));
  try {
    const fixture = JSON.parse(await readFile(resolve(root, "templates/studio/presentation.json"), "utf8"));
    const section = fixture.state.slides[0].group;
    fixture.state.loops[section] = { name: "Legacy section loop",
      slideIds: fixture.state.slides.filter((slide) => slide.group === section).map((slide) => slide.id) };
    const html = await readFile(resolve(root, "dist/presentation-studio.html"), "utf8");
    const filename = resolve(directory, "index.html");
    await writeFile(filename, html.replace(/(<script id="project-config" type="application\/json">)[\s\S]*?(<\/script>)/,
      (_, open, close) => open + JSON.stringify(fixture).replaceAll("<", "\\u003c") + close));
    await page.goto("file://" + filename + "?start=present");
    await page.locator("#open-full-editor").click();
    await page.locator("#em-ai > summary").click();
    const exported = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: "Export for AI Editing…" }).click();
    const bundle = await downloadZip(exported);
    const archive = await sandbox.JSZip.loadAsync(await bundle.file("editable-project.zip").async("uint8array"));
    const pack = JSON.parse(await archive.file("presentation.json").async("string"));
    const [opener, conflicted, retained] = pack.state.slides;
    const title = opener.title;
    assert.equal(pack.revisionBase.projectId, pack.meta.id);
    pack.state.slides[0].title = "Updated by an agent";
    const animation = { effect: "fade", trigger: "click", duration: 0, delay: 0 };
    const nodeIndex = opener.tree.findIndex(node => node.attrs);
    opener.tree[nodeIndex].attrs["data-studio-animation"] = JSON.stringify({ enter: animation });
    pack.state.slides[1].title = "Agent conflicting title";
    pack.state.slides = pack.state.slides.filter((slide) => slide.id !== retained.id);
    const sameSection = pack.state.slides.findIndex((slide, index) => index > 1 && slide.group === opener.group);
    assert(sameSection > 1);
    [pack.state.slides[0], pack.state.slides[sameSection]] = [pack.state.slides[sameSection], pack.state.slides[0]];
    const changed = await page.evaluate((id) => {
      const editor = window.presentationStudioEditing;
      const current = editor.read();
      return editor.apply({ apiVersion: 1, projectId: current.projectId, expectedRevision: current.revision,
        operations: [{ type: "slide.update", slideId: id, changes: { title: "Local title" } }],
      });
    }, conflicted.id);
    assert.equal(changed.ok, true, changed.message);
    await page.locator("#em-ai > summary").click();
    await page.getByRole("menuitem", { name: "Review AI Changes…" }).click();
    await page.locator("#revision-file").setInputFiles({
      name: "Agent proposal.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(pack)),
    });
    await page.locator("#revision-review").waitFor({ state: "visible" });
    assert.match(await page.locator("#revision-base").textContent(), /earlier version/);
    assert.equal(await page.getByRole("checkbox", { name: "Changed · Updated by an agent" }).isChecked(), true);
    assert.equal(await page.getByRole("checkbox", { name: /Agent conflicting title.*Edited in both versions/ }).isChecked(), false);
    assert.equal(await page.getByRole("checkbox", { name: "Removed · " + retained.title }).isChecked(), false);
    assert.equal(await page.locator("#revision-order").isChecked(), false);
    await page.getByText("Compare Updated by an agent", { exact: true }).click();
    await page.locator(".revision-preview").first().waitFor();
    assert.equal(await page.locator(".revision-preview").count(), 2);
    const read = () => page.evaluate(() => window.presentationStudioEditing.read());
    assert.equal((await read()).state.slides[0].title, title);
    await page.locator("#revision-save").click();
    await page.waitForFunction(() => document.querySelector("#revision-status").textContent.startsWith("AI changes applied"));
    const applied = await read();
    assert.equal(applied.projectId, pack.meta.id);
    assert.equal(applied.state.slides[0].title, "Updated by an agent");
    assert.deepEqual(JSON.parse(applied.state.slides[0].tree[nodeIndex].attrs["data-studio-animation"]), { enter: animation });
    assert.equal(applied.state.slides.find((slide) => slide.id === conflicted.id).title, "Local title");
    assert(applied.state.slides.some((slide) => slide.id === retained.id));
    await page.locator("#revision-snapshot").click();
    assert.equal(await page.locator("#snapshot-list").textContent(), "No saved snapshots.");
    assert.equal(await page.locator("#snapshot-name").inputValue(), "Snapshot 1");
    await page.locator("#snapshot-name").fill("After AI review");
    await page.locator("#snapshot-save").click();
    await page.locator("#snapshot-list time[datetime]").waitFor();
    assert.equal(await page.locator("#snapshot-name").inputValue(), "Snapshot 2");
    await page.locator("#snapshot-close").click();
    await page.locator("#fe-undo").click();
    assert.equal((await read()).state.slides[0].title, title);
    await page.locator("#hub-project-menu > summary").click();
    await page.getByRole("menuitem", { name: "Snapshots…" }).click();
    const saved = page.locator("#snapshot-list details").filter({ hasText: "After AI review" });
    await saved.locator("summary").click();
    await saved.locator(".snapshot-preview .revision-preview").waitFor();
    await saved.getByRole("button", { name: "Restore snapshot", exact: true }).click();
    await saved.getByRole("checkbox", { name: "Save current version first" }).check();
    await saved.getByRole("button", { name: "Restore", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("#snapshot-status").textContent.startsWith("Snapshot restored"));
    assert.equal((await read()).state.slides[0].title, "Updated by an agent");
    const second = page.locator("#snapshot-list details").filter({ hasText: "Snapshot 2" });
    await second.locator("summary").click();
    await second.getByRole("button", { name: "Delete snapshot…" }).click();
    await second.getByRole("button", { name: "Delete snapshot", exact: true }).click();
    await second.waitFor({ state: "detached" });
    assert.equal(await page.locator("#snapshot-name").inputValue(), "Snapshot 3");
    await page.locator("#snapshot-close").click();
    await page.locator("#fe-undo").click();
    assert.equal((await read()).state.slides[0].title, title);
    await page.locator("#em-ai > summary").click();
    await page.getByRole("menuitem", { name: "Review AI Changes…" }).click();
    const added = { ...pack.state.slides[0], id: "agent-added-slide", title: "Suggested summary" };
    pack.state.slides.unshift(added);
    await page.locator("#revision-file").setInputFiles({
      name: "Ordered AI proposal.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(pack)),
    });
    await page.getByRole("checkbox", { name: "Added · Suggested summary" }).waitFor();
    await page.getByRole("checkbox", { name: "Removed · " + retained.title }).check();
    await page.locator("#revision-order").check();
    await page.locator("#revision-save").click();
    await page.waitForFunction(() => document.querySelector("#revision-status").textContent.startsWith("AI changes applied"));
    const finalState = (await read()).state;
    const ordered = finalState.slides;
    assert.deepEqual(finalState.loops[section].slideIds, ordered.filter((slide) => slide.group === section).map((slide) => slide.id));
    assert.deepEqual(finalState.loops["studio-main"].slideIds, fixture.state.loops["studio-main"].slideIds.filter((id) => id !== retained.id));
    assert.equal(ordered[0].id, added.id);
    assert(!ordered.some((slide) => slide.id === retained.id));
  } finally {
    await page.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("folder sync groups SKU changes, keeps skipped media pending, and exports linked content", async () => {
  const page = await browser.newPage({ acceptDownloads: true });
  const folder = await mkdtemp(resolve(tmpdir(), "studio-deals-"));
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.goto("file://" + resolve(root, "dist/presentation-studio.html") + "?start=present");
    await page.locator("#open-full-editor").click();
    const read = () => page.evaluate(() => window.presentationStudioEditing.read());
    const first = await page.locator("#fe-preview .slide").getAttribute("data-media-id");
    const second = (await read()).state.slides.find((slide) => slide.id !== first).id;
    const pixel = async (color) => Buffer.from(await page.evaluate((fill) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 20;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, 20, 20);
      return canvas.toDataURL().split(",")[1];
    }, color), "base64");
    await page.locator("#ce-file").setInputFiles({ name: "original.png", mimeType: "image/png", buffer: await pixel("red") });
    await page.waitForFunction((id) => {
      const state = window.presentationStudioEditing.read().state;
      return state.media[id]?.kind === "image" || state.mediaObjects?.[id]?.some((entry) => entry.media.kind === "image");
    }, first);
    await writeFile(resolve(folder, "headphones.png"), await pixel("blue"));
    async function workbook(duplicate = false) {
      const zip = new sandbox.JSZip();
      zip.file("xl/workbook.xml", '<workbook xmlns:r="urn:rel"><sheets><sheet name="Deals" r:id="rId1"/></sheets></workbook>');
      zip.file("xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="rId1" Type="urn:doc/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
      zip.file("xl/styles.xml", '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>');
      const text = (cell, value) => '<c r="' + cell + '" t="inlineStr"><is><t>' + value + '</t></is></c>';
      zip.file("xl/worksheets/sheet1.xml", '<worksheet><sheetData><row>' +
        text("A1", "SKU") + text("B1", "sale_price") + text("C1", "expiration") + '</row><row>' +
        text("A2", duplicate ? "HP-102" : "OTHER") + '<c r="B2" s="1"><v>10</v></c>' +
        text("C2", "Monday") + '</row><row>' + text("A3", "HP-102") + '<c r="B3" s="1"><v>149.99</v></c>' +
        text("C3", "Sunday") + '</row></sheetData></worksheet>');
      await writeFile(resolve(folder, "weekly-deals.xlsx"), await zip.generateAsync({ type: "uint8array" }));
    }
    await workbook();
    async function openSources() {
      await page.locator("#hub-project-menu > summary").click();
      await page.getByRole("menuitem", { name: "Content Sources…" }).click();
    }
    await openSources();
    const panel = page.locator("#content-sources");
    const form = panel.locator("form");
    async function link(slide, target, name, field, group) {
      await panel.locator("#content-source-slide").selectOption(slide);
      const choice = await panel.locator("#content-source-target option").evaluateAll((options, kind) =>
        options.filter((opt) => opt.value.startsWith(kind === -1 ? "image:" : "text:"))[Math.max(0, kind)].value, target);
      await panel.locator("#content-source-target").selectOption(choice);
      await form.locator('[name="file"]').fill(name);
      await form.locator('[name="group"]').fill(group);
      if (field) {
        await form.locator('[name="sheet"]').fill("Deals");
        await form.locator('[name="keyColumn"]').fill("SKU");
        await form.locator('[name="key"]').fill("HP-102");
        await form.locator('[name="field"]').fill(field);
      }
      await form.getByRole("button", { name: "Save link" }).click();
      await page.waitForFunction(() => document.querySelector("#content-source-status").textContent.startsWith("Link saved"));
    }
    await link(first, 0, "weekly-deals.xlsx", "sale_price", "Headphones offer");
    await link(first, 1, "weekly-deals.xlsx", "expiration", "Headphones offer");
    await link(second, 0, "weekly-deals.xlsx", "sale_price", "Headphones offer");
    await link(first, -1, "headphones.png", null, "");
    const before = (await read()).state;
    assert.equal(before.contentLinks.length, 4);
    const chooseFolder = () => panel.locator("#content-source-folder").setInputFiles(folder);
    await page.evaluate(() => {
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = function () {
        if (this.name === "original.png") {
          window.stalePreviousReads = (window.stalePreviousReads || 0) + 1;
          return Promise.reject(new DOMException("Stale file", "NotReadableError"));
        }
        return read.call(this);
      };
      window.restorePreviousImage = () => { File.prototype.arrayBuffer = read; };
    });
    await chooseFolder();
    const offer = panel.getByRole("checkbox", { name: "Headphones offer" });
    const image = panel.getByRole("checkbox", { name: "headphones.png" });
    await offer.waitFor();
    assert.equal(await image.isDisabled(), false);
    assert.equal(await image.isChecked(), false);
    assert.equal(await page.evaluate(() => window.stalePreviousReads), 1);
    await page.evaluate(() => window.restorePreviousImage());
    await panel.getByRole("button", { name: "Clear selection" }).click();
    assert.equal(await offer.isChecked(), false);
    const selectAll = panel.getByRole("checkbox", { name: "Select all changes" });
    await selectAll.check();
    assert.equal(await offer.isChecked(), true);
    assert.equal(await image.isChecked(), true);
    await selectAll.uncheck();
    assert.equal(await offer.isChecked(), false);
    assert.equal(await image.isChecked(), false);
    await selectAll.check();
    await image.uncheck();
    assert.equal(await selectAll.evaluate((input) => input.indeterminate), true);
    await panel.getByText("Compare changes", { exact: true }).first().click();
    const inline = panel.locator(".revision-preview").first();
    await inline.waitFor();
    const inlineWidth = (await inline.boundingBox()).width;
    await panel.getByRole("button", { name: "Open larger preview…" }).click();
    const viewer = page.getByRole("dialog", { name: "Compare linked slide changes" });
    const larger = viewer.locator(".revision-preview").first();
    await larger.waitFor();
    assert((await larger.boundingBox()).width > inlineWidth);
    assert.equal(await viewer.locator("#content-source-viewer-scope").isVisible(), false);
    await viewer.getByRole("button", { name: "Close preview" }).click();
    assert.equal(await image.isChecked(), false);
    await panel.locator("#content-source-apply").click();
    await page.waitForFunction(() => document.querySelector("#content-source-status").textContent.includes("still pending"));
    const after = (await read()).state;
    function textAt(link, state) {
      const pending = [...state.slides.find((item) => item.id === link.slideId).tree];
      while (pending.length) {
        const node = pending.pop();
        if (node.attrs?.["data-content-source-target"] === link.target) return node.children[0].text;
        pending.push(...(node.children || []));
      }
      return null;
    }
    for (const link of after.contentLinks.filter((item) => item.kind === "text"))
      assert.equal(textAt(link, after), link.field === "expiration" ? "Sunday" : "$149.99");
    assert.deepEqual(after.mediaObjects, before.mediaObjects);
    await panel.getByRole("button", { name: "Close", exact: true }).click();
    await page.locator("#fe-undo").click();
    assert.deepEqual((await read()).state, before);
    await page.locator("#fe-redo").click();
    assert.deepEqual((await read()).state, after);
    await openSources();
    await workbook(true);
    await chooseFolder();
    await panel.getByText(/Duplicate key/).waitFor();
    assert.equal(await offer.isDisabled(), true);
    assert.equal(await image.isChecked(), false);
    await selectAll.check();
    assert.equal(await offer.isChecked(), false);
    assert.equal(await image.isChecked(), true);
    await workbook();
    await chooseFolder();
    await panel.getByText("Choose which source changes to apply.").waitFor();
    assert.equal(await offer.count(), 0);
    await image.check();
    await panel.locator("#content-source-apply").click();
    await page.waitForFunction(() => document.querySelector("#content-source-status").textContent.includes("Undo reverses"));
    const synced = (await read()).state;
    const linkedImage = synced.contentLinks.find((item) => item.kind === "image");
    const cfg = linkedImage.target === "primary" ? synced.media[first] : synced.mediaObjects[first].find((item) => item.id === linkedImage.target).media;
    assert.match(cfg.src, /^assets\/content-/);
    await panel.getByRole("button", { name: "Close", exact: true }).click();
    await page.locator("#fe-undo").click();
    assert.deepEqual((await read()).state, after);
    await page.locator("#fe-redo").click();
    const event = page.waitForEvent("download");
    await click(page, "#fe-export");
    const archive = await sandbox.JSZip.loadAsync(new Uint8Array(await readFile(await (await event).path())));
    const exported = JSON.parse(await archive.file("presentation.json").async("string"));
    assert.deepEqual(exported.state.contentLinks, synced.contentLinks);
    assert(archive.file(cfg.src));
    const playbackEvent = page.waitForEvent("download");
    await click(page, "#fe-playback");
    const playback = await sandbox.JSZip.loadAsync(new Uint8Array(await readFile(await (await playbackEvent).path())));
    const playbackPack = JSON.parse(await playback.file("presentation.json").async("string"));
    assert.equal(playbackPack.state.contentLinks, undefined);
    assert(playback.file(cfg.src));
    assert.equal(textAt(synced.contentLinks.find((link) => link.field === "sale_price" && link.slideId === first), playbackPack.state), "$149.99");
    await page.locator("#hub-file").setInputFiles({
      name: "linked-deck.zip", mimeType: "application/zip", buffer: Buffer.from(await archive.generateAsync({ type: "uint8array" })),
    });
    await page.waitForFunction(() => document.getElementById("fe-status").dataset.saveState === "saved");
    assert.deepEqual((await read()).state.contentLinks, synced.contentLinks);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test("the downloadable linked-content sample opens and refreshes the offer and photo", async () => {
  const page = await browser.newPage({ acceptDownloads: true });
  const folder = await mkdtemp(resolve(tmpdir(), "studio-content-sample-"));
  const update = resolve(folder, "sync-update");
  try {
    await page.goto("file://" + resolve(root, "dist/presentation-studio.html") + "?start=present");
    await page.locator("#open-full-editor").click();
    const openSources = async () => {
      await page.locator("#hub-project-menu > summary").click();
      await page.getByRole("menuitem", { name: "Content Sources…" }).click();
    };
    const read = () => page.evaluate(() => window.presentationStudioEditing.read());
    const panel = page.locator("#content-sources");
    await openSources();
    await panel.getByText("Supported file types", { exact: true }).click();
    for (const value of [".csv, .tsv, .xlsx", ".txt, .md", ".jpg, .jpeg, .png, .webp, .gif, .avif"])
      assert(await panel.getByText(value, { exact: true }).isVisible());
    const download = page.waitForEvent("download");
    await panel.getByRole("button", { name: "Download sample deck and sources" }).click();
    const sample = await sandbox.JSZip.loadAsync(new Uint8Array(await readFile(await (await download).path())));
    await mkdir(update);
    for (const name of ["weekly-deals.csv", "description.md", "headphones.jpg"])
      await writeFile(resolve(update, name), await sample.file("sync-update/" + name).async("uint8array"));
    await panel.getByRole("button", { name: "Close", exact: true }).click();
    await page.locator("#hub-file").setInputFiles({
      name: "weekly-audio-deals-editable.zip", mimeType: "application/zip",
      buffer: Buffer.from(await sample.file("weekly-audio-deals-editable.zip").async("uint8array")),
    });
    await page.waitForFunction(() => document.getElementById("fe-status").dataset.saveState === "saved");
    if (!await page.locator("#full-editor").evaluate((dialog) => dialog.open))
      await page.locator("#open-full-editor").click();
    const price = page.locator('#fe-preview [data-content-source-target="content-cover-price"]');
    await price.click();
    await reveal(page, "#ft-font");
    await page.locator("#ft-font").selectOption("Verdana");
    await reveal(page, "#ft-center");
    await page.locator("#ft-center").click();
    await reveal(page, "#ft-color");
    await page.locator("#ft-color").click();
    await page.getByRole("button", { name: "Accent · linked to theme", exact: true }).click();
    const original = (await read()).state;
    assert.equal(original.slides.length, 3);
    assert.equal(original.contentLinks.length, 8);
    assert(original.slides.every((slide) => JSON.stringify(slide.tree).includes("$199.99")));
    await openSources();
    const filenames = ["weekly-deals.csv", "description.md", "headphones.jpg"];
    const files = Object.fromEntries(await Promise.all(filenames.map(async (name) => [
      name, Array.from(await readFile(resolve(update, name))),
    ])));
    await page.evaluate((entries) => {
      window.imageReads = 0;
      Object.defineProperty(window, "showDirectoryPicker", { configurable: true, value: async () => ({
        name: "sync-update",
        *entries() { for (const name of Object.keys(entries)) yield [name, { kind: "file" }]; },
        async getFileHandle(name) {
          return { getFile() {
            const file = new File([new Uint8Array(entries[name])], name);
            if (name === "headphones.jpg" && ++window.imageReads === 1) {
              file.arrayBuffer = async () => { throw new Error("The requested file could not be read."); };
            }
            return file;
          } };
        },
      }) });
    }, files);
    await panel.getByRole("button", { name: "Connect folder…" }).click();
    const photo = panel.getByRole("checkbox", { name: "headphones.jpg" });
    await photo.waitFor();
    assert.equal(await photo.isDisabled(), false);
    assert.equal(await page.evaluate(() => window.imageReads), 2);
    await panel.getByText("Add or link slide content", { exact: true }).click();
    await panel.locator("#content-source-target").selectOption("image:primary");
    const imagePreview = panel.locator(".content-source-image-preview");
    const previewFolder = panel.getByRole("button", { name: "Preview folder image" });
    await previewFolder.click();
    await imagePreview.getByText("In folder", { exact: true }).waitFor();
    await imagePreview.getByText("On slide", { exact: true }).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll(".content-source-image-preview img")]
      .every((image) => image.complete && image.naturalWidth > 0));
    assert.deepEqual((await read()).state, original);
    await panel.locator("#content-source-saved").selectOption({ label: "headphones.jpg (image)" });
    await panel.getByRole("button", { name: "Preview saved image" }).click();
    await panel.locator("#content-source-reuse").getByText("In folder", { exact: true }).waitFor();
    await panel.locator('input[name="file"]').fill("../headphones.jpg");
    assert.equal(await previewFolder.isVisible(), false);
    assert.equal(await imagePreview.count(), 0);
    await panel.locator('input[name="file"]').fill("headphones.jpg");
    await page.evaluate(() => {
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = function () {
        if (this.name === "headphones.jpg") return Promise.reject(new DOMException("Stale file", "NotReadableError"));
        return read.call(this);
      };
      window.restoreFileReader = () => { File.prototype.arrayBuffer = read; };
    });
    await panel.locator("#content-source-folder").setInputFiles(update);
    await panel.getByText("Some files could not be read. Choose Select folder to refresh access.").waitFor();
    assert.equal(await photo.isDisabled(), true);
    assert.equal(await panel.getByRole("button", { name: "Select folder…", exact: true }).isVisible(), true);
    assert.equal(await panel.getByRole("button", { name: "Select folder again…" }).isVisible(), true);
    await previewFolder.click();
    const reconnect = imagePreview.getByRole("button", { name: "Select folder again…" });
    await reconnect.waitFor();
    await page.evaluate(() => window.restoreFileReader());
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), reconnect.click()]);
    await chooser.setFiles(update);
    await imagePreview.getByText("In folder", { exact: true }).waitFor();
    await panel.getByText("Choose which source changes to apply.", { exact: true }).waitFor();
    const offer = panel.getByRole("checkbox", { name: "Transit 30 offer" });
    await offer.waitFor();
    assert.equal(await photo.isChecked(), false);
    assert.equal(await offer.isChecked(), true);
    await panel.getByRole("button", { name: "Preview all changes by slide…" }).click();
    const viewer = page.getByRole("dialog", { name: "Compare linked slide changes" });
    await viewer.getByRole("combobox", { name: "Slide" }).selectOption("deal-spotlight");
    const current = viewer.locator(".revision-preview").first();
    const proposed = viewer.locator(".revision-preview").last();
    assert(await current.getByText("$199.99", { exact: true }).isVisible());
    assert(await proposed.getByText("$149.99", { exact: true }).isVisible());
    assert(await proposed.getByText(/30 hours/).isVisible());
    const oldImage = await current.locator("img").getAttribute("src");
    assert.notEqual(await proposed.locator("img").getAttribute("src"), oldImage);
    await viewer.getByRole("combobox", { name: "Show" }).selectOption("selected");
    assert.equal(await proposed.locator("img").getAttribute("src"), await current.locator("img").getAttribute("src"));
    await viewer.getByRole("combobox", { name: "Slide" }).selectOption("deal-summary");
    assert(await proposed.getByText("Through Sunday, December 13", { exact: true }).isVisible());
    await page.keyboard.press("Escape");
    await viewer.waitFor({ state: "hidden" });
    assert.equal(await panel.isVisible(), true);
    assert.equal(await photo.isChecked(), false);
    assert.deepEqual((await read()).state, original);
    await panel.locator("#content-source-apply").click();
    await page.waitForFunction(() => document.querySelector("#content-source-status").textContent.includes("still pending"));
    const textApplied = (await read()).state;
    assert(textApplied.slides.every((slide) => JSON.stringify(slide.tree).includes("$149.99")));
    const cover = textApplied.slides.find((slide) => slide.id === "deal-cover");
    const formatted = cover.tree[0].children.find((node) => node.attrs?.["data-content-source-target"] === "content-cover-price");
    assert.match(formatted.attrs.style, /font-family:Verdana/);
    assert.match(formatted.attrs.style, /text-align:center/);
    assert.match(formatted.attrs.style, /color:var\(--project-accent\)/);
    assert(JSON.stringify(textApplied.slides.find((slide) => slide.id === "deal-cover").tree).includes("December 13"));
    assert(JSON.stringify(textApplied.slides.find((slide) => slide.id === "deal-spotlight").tree).includes("30 hours"));
    assert.deepEqual(textApplied.media, original.media);
    const reviewedHash = createHash("sha256").update(await readFile(resolve(update, "headphones.jpg"))).digest("hex");
    const editable = await sandbox.JSZip.loadAsync(await sample.file("weekly-audio-deals-editable.zip").async("uint8array"));
    await writeFile(resolve(update, "headphones.jpg"), await editable.file("assets/headphones-original.jpg").async("uint8array"));
    await photo.check();
    await panel.locator("#content-source-apply").click();
    await page.waitForFunction(() => document.querySelector("#content-source-status").textContent.includes("Undo reverses"));
    const synced = (await read()).state;
    assert(Object.values(synced.media).every((entry) => entry.src === "assets/content-" + reviewedHash + ".jpg"));
    await panel.locator("#content-source-folder").setInputFiles(update);
    await panel.getByText("Choose which source changes to apply.", { exact: true }).waitFor();
    assert.equal(await photo.isDisabled(), false);
    const slideSelect = panel.locator("#content-source-slide");
    const targetSelect = panel.locator("#content-source-target");
    const sources = panel.locator("#content-source-saved");
    const add = panel.getByRole("button", { name: "Add content to slide" });
    const reuse = panel.getByRole("button", { name: "Link selected block" });
    const imageSource = await sources.locator("option").filter({ hasText: "headphones.jpg" }).getAttribute("value");
    const priceSource = await sources.locator("option").filter({ hasText: "sale price" }).getAttribute("value");
    await slideSelect.selectOption("deal-summary");
    await sources.selectOption(imageSource);
    assert.equal(await reuse.isDisabled(), true);
    await add.click();
    await panel.getByText("Linked content added. Sync from Folder to check for updates.").waitFor();
    const withImage = (await read()).state;
    const insertedPhoto = withImage.mediaObjects["deal-summary"].at(-1);
    assert.equal(insertedPhoto.media.src, "assets/content-" + reviewedHash + ".jpg");
    assert(withImage.contentLinks.some((link) => link.slideId === "deal-summary" && link.target === insertedPhoto.id && link.file === "headphones.jpg"));
    assert.equal(await sources.locator("option").filter({ hasText: "headphones.jpg" }).count(), 1);

    await sources.selectOption(priceSource);
    await add.click();
    await panel.getByText("Linked content added. Sync from Folder to check for updates.").waitFor();
    const withText = (await read()).state;
    const textBlock = withText.slides.find((slide) => slide.id === "deal-summary").tree.at(-1);
    assert.match(JSON.stringify(textBlock), /\$149\.99/);
    assert(withText.contentLinks.some((link) => link.target === textBlock.children[0].attrs["data-content-source-target"] &&
      link.file === "weekly-deals.csv" && link.key === "HP-102" && link.field === "sale_price"));

    await slideSelect.selectOption("deal-cover");
    await targetSelect.selectOption({ label: "H1 · Better sound for the road" });
    await reuse.click();
    await panel.getByText("Saved source linked. Sync from Folder to review its source value.").waitFor();
    const rebound = (await read()).state;
    const heading = rebound.slides.find((slide) => slide.id === "deal-cover").tree[0].children.find((node) => node.tag === "h1");
    assert.equal(heading.children[0].text, "Better sound for the road");
    assert.equal(rebound.contentLinks.filter((link) => link.field === "sale_price").length,
      original.contentLinks.filter((link) => link.field === "sale_price").length + 2);
    await panel.locator("#content-source-folder").setInputFiles(update);
    await photo.waitFor();
    assert.equal(await photo.count(), 1);
    await photo.locator("..").locator("..").getByText(/Affects .*Offer at a glance/).waitFor();
    await photo.check();
    await panel.locator("#content-source-apply").click();
    await panel.getByText(/Changes applied/).waitFor();
    const reusedSync = (await read()).state;
    assert.equal(reusedSync.mediaObjects["deal-summary"].at(-1).media.src, reusedSync.media["deal-cover"].src);
    assert.notEqual(reusedSync.media["deal-cover"].src, insertedPhoto.media.src);

  } finally {
    await page.close();
    await rm(folder, { recursive: true, force: true });
  }
});
