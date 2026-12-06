import { selectTab } from './ui.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { click } from "./ui.mjs";
import {openExample,snapshot,operations,exportZip,importZip} from './collection-ui.mjs';
const { chromium } = createRequire(import.meta.url)("playwright");
const root = fileURLToPath(new URL("../", import.meta.url));
const options = {
  headless: true,
  ...(process.env.CHROMIUM_EXECUTABLE_PATH
    ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }
    : {}),
  args: ["--no-sandbox"],
};
const browser = await chromium.launch(options);
test.after(() => browser.close());
for (const surface of ['canvas','Inspector']) test(`rapid Library typing in ${surface} avoids packing and stays one Undo edit`, async () => {
  const {page,errors}=await openExample(browser,'portfolio-demo');
  try {
    const id=(await snapshot(page)).state.slides[0].id;
    const result=await operations(page,[{type:'block.create',slideId:id,kind:'button'}]),key=result.created[0];
    const original=(await snapshot(page)).state.slides[0].tree.find(node=>node.attrs?.class?.includes(key));
    await exportZip(page);
    await page.waitForFunction(()=>document.getElementById('fe-status').dataset.saveState==='saved');
    assert.match(await page.locator('#fe-status').textContent(),/Editable ZIP created/);
    if(surface==='canvas'){
      const textBlock=page.locator('#fe-preview .'+key+' p');
      await textBlock.click();
      await textBlock.press('e');
      await page.locator('#fe-preview .'+key+' p[contenteditable="true"]').waitFor();
    }
    else {await page.locator('#fe-preview .'+key).click();await page.locator('#fe-block-text').focus();await page.locator('#fe-block-text').focus();}
    await page.keyboard.press('Control+a');
    await page.evaluate(()=>{
      window.typingCosts={packs:0,stateCopies:0};
      const stringify=JSON.stringify;
      JSON.stringify=function(value,...args){
        if(value?.state&&value?.checkpoints&&value?.history)window.typingCosts.packs++;
        if(Array.isArray(value?.slides)&&Array.isArray(value?.sections))window.typingCosts.stateCopies++;
        return stringify.call(this,value,...args);
      };
    });
    const text='Fast Library typing';await page.keyboard.type(text);
    const costs=await page.evaluate(()=>window.typingCosts);
    assert.equal(costs.packs,0,'typing must not construct or serialize an export/recovery pack');
    assert.ok(costs.stateCopies<=1,'copy the starting state once per typing burst, not per key: '+JSON.stringify(costs));
    assert.match(await page.locator('#fe-status').textContent(),/Changes need an editable ZIP backup/);
    await page.locator('#fe-undo').click();
    assert.deepEqual((await snapshot(page)).state.slides[0].tree.find(node=>node.attrs?.class?.includes(key)),original);
    await page.locator('#fe-redo').click();
    const edited=(await snapshot(page)).state.slides[0].tree.find(node=>node.attrs?.class?.includes(key));
    assert.match(JSON.stringify(edited),new RegExp(text));
    const bytes=await exportZip(page),restored=await importZip(browser,bytes,(await snapshot(page)).projectId);
    try {assert.deepEqual((await snapshot(restored)).state.slides[0].tree.find(node=>node.attrs?.class?.includes(key)),edited);}finally{await restored.close();}
    assert.match(await page.locator('#fe-status').textContent(),/Editable ZIP created/);
    assert.deepEqual(errors,[]);
  }finally{await page.close();}
});
const tab = (page, name) =>
  selectTab(page, name);
async function saved(page) {
  await page.waitForFunction(
    () => document.getElementById("fe-status").dataset.saveState === "saved",
  );
}
async function picker(page) {
  if (!(await page.locator("#hub-picker").isVisible())) {
    if (await page.locator("#full-editor").isVisible())
      await click(page, "#hub-editor-projects");
    else await click(page,'#hub-presentations');
  }
  await page.waitForFunction(
    () =>
      !document.getElementById("hub-message").textContent.startsWith("Loading"),
  );
}
const card = (page, name) =>
  page
    .locator(".hub-project-card")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
async function nextProject(page, name) {
  await picker(page);
  await page.locator("#hub-new").click();
  if (await page.locator("#hub-switch").isVisible())
    await page.locator("#hub-save-switch").click();
  await page.locator("#nx-wizard").waitFor({ state: "visible" });
  await page.locator("#nx-wizard-next").click();
  await page.locator("#nx-wizard-name").fill(name);
  await page.locator("#nx-wizard-defaults").click();
  if (await page.locator("#fe-confirm").isVisible())
    await page.locator("#fe-confirm-accept").click();
  await page.locator("#nx-wizard").waitFor({ state: "hidden" });
  await saved(page);
}
test("compact controls and recent drafts support safe switching, duplication, backup, and deletion", async () => {
  const page = await browser.newPage({
      acceptDownloads: true,
      viewport: { width: 1366, height: 768 },
    }),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(("file://" + resolve(root, "dist/presentation-studio.html")) + '?start=present');
    await page.locator("#vf-next-section").waitFor({state:"visible"});
    assert.equal(await page.locator("#controls .vf-center > button:visible").count(), 4);
    await page.locator("#open-full-editor").click();
    for(const id of ['we-settings-open','wb-ai-pack','wb-export','fe-show','fe-close'])
      assert.equal(await page.locator('.fe-top-actions > #'+id).isVisible(),true,id);
    const instructions = page.waitForEvent('download');
    await page.locator('#wb-ai-pack').click();
    assert.equal((await instructions).suggestedFilename(), 'studio-ai-authoring-v1.zip');
    for(const id of ['fe-undo','fe-redo']) {
      const action=page.locator('#component-toolbar > #'+id);
      assert.equal(await action.isVisible(),true,id);
      assert.equal(await action.getAttribute('aria-label'),id==='fe-undo'?'Undo':'Redo');
    }
    assert.equal(await page.getByRole('menubar',{name:'Editor commands'}).isVisible(),true);
    assert.equal(await page.getByRole("button", { name: "Check readiness", exact: true }).isVisible(), true);
    await tab(page, "Branding");
    await page.locator("#fe-project-name").fill("Customer A");
    await page
      .locator("#fe-logo-file")
      .setInputFiles(resolve(root, "examples/sample-diagram.svg"));
    await saved(page);
    assert.equal(await page.locator("#open-full-editor").textContent(), "Edit");
    await picker(page);
    assert.equal(await page.locator(".hub-project-card").count(), 1);
    await card(page, "Customer A · Current")
      .getByRole("button", { name: "Duplicate", exact: true })
      .click();
    await page.waitForFunction(
      () => document.querySelectorAll(".hub-project-card").length === 2,
    );
    await card(page, "Customer A copy")
      .getByRole("button", { name: "Open", exact: true })
      .click();
    await page.locator("#hub-switch").waitFor({ state: "visible" });
    await page.locator("#hub-cancel-switch").click();
    assert.equal(await page.locator("#fe-title").textContent(), "Customer A");
    await card(page, "Customer A copy")
      .getByRole("button", { name: "Open", exact: true })
      .click();
    const download = page.waitForEvent("download");
    await page.locator("#hub-export-switch").click();
    const path = resolve(root, "test-results/customer-a-backup.zip");
    await mkdir(resolve(root, "test-results"), { recursive: true });
    await (await download).saveAs(path);
    assert((await readFile(path)).byteLength > 10000);
    await page.locator("#hub-picker").waitFor({ state: "hidden" });
    assert.equal(
      await page.locator("#fe-title").textContent(),
      "Customer A copy",
    );
    await page.waitForFunction(
      () =>
        document.querySelector("#fe-preview .project-logo")?.naturalWidth > 0,
    );
    await tab(page, "Content");
    await page.locator("#fe-slide-title").fill("Customer B content");
    await saved(page);
    await picker(page);
    await card(page, "Customer A")
      .getByRole("button", { name: "Open", exact: true })
      .click();
    await page.locator("#hub-save-switch").click();
    await page.locator("#hub-picker").waitFor({ state: "hidden" });
    assert.equal(await page.locator("#fe-title").textContent(), "Customer A");
    // Reopening an older same-ID file retains the newer local state independently.
    await tab(page, "Content");
    await page.locator("#fe-slide-title").fill("Newer local heading");
    await saved(page);
    await picker(page);
    await page.locator("#hub-file").setInputFiles(path);
    await page.locator("#hub-switch").waitFor({ state: "visible" });
    await page.locator("#hub-save-switch").click();
    await page.locator("#hub-picker").waitFor({ state: "hidden" });
    await picker(page);
    const prior = page
      .locator(".hub-project-card")
      .filter({ hasText: "Customer A (previous local version)" });
    assert.equal(await prior.count(), 1);
    await prior.getByRole("button", { name: "Open", exact: true }).click();
    await page.locator("#hub-picker").waitFor({ state: "hidden" });
    assert.equal(
      await page.locator("#fe-slide-title").inputValue(),
      "Newer local heading",
    );
    await picker(page);
    await page.locator("#hub-search").fill("copy");
    assert.equal(await page.locator(".hub-project-card").count(), 1);
    await page.locator("#hub-search").fill("");
    await card(page, "Customer A copy")
      .getByRole("button", { name: "Remove local copy", exact: true })
      .click();
    await page.locator("#fe-confirm-accept").click();
    await page.waitForFunction(
      () =>
        !document
          .getElementById("hub-project-list")
          .textContent.includes("Customer A copy"),
    );
    assert.equal(await page.locator(".hub-project-card").count(), 2);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});
test("failed local writes and incomplete draft media do not replace the active project", async () => {
  const page = await browser.newPage({
      viewport: { width: 1366, height: 768 },
    }),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(("file://" + resolve(root, "dist/presentation-studio.html")) + '?start=present');
    await page.locator("#open-full-editor").click();
    await tab(page, "Branding");
    await page.locator("#fe-project-name").fill("Safe original");
    await saved(page);
    await nextProject(page, "Target");
    await tab(page, "Branding");
    await page
      .locator("#fe-logo-file")
      .setInputFiles(resolve(root, "examples/sample-diagram.svg"));
    await saved(page);
    await picker(page);
    await card(page, "Safe original")
      .getByRole("button", { name: "Open", exact: true })
      .click();
    await page.locator("#hub-save-switch").click();
    await page.locator("#hub-picker").waitFor({ state: "hidden" });
    await tab(page, "Content");
    await page.locator("#fe-slide-title").fill("Must remain open");
    await saved(page);
    await page.evaluate(() => {
      window.hubTestTransaction = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (stores, mode, ...args) {
        if (mode === "readwrite")
          throw new DOMException(
            "Simulated quota exhaustion",
            "QuotaExceededError",
          );
        return window.hubTestTransaction.call(this, stores, mode, ...args);
      };
    });
    await picker(page);
    await card(page, "Target")
      .getByRole("button", { name: "Open", exact: true })
      .click();
    await page.locator("#hub-save-switch").click();
    await page.waitForFunction(() =>
      document
        .getElementById("hub-switch-message")
        .textContent.includes("could not be saved"),
    );
    assert.equal(
      await page.locator("#fe-title").textContent(),
      "Safe original",
    );
    assert.equal(
      await page.locator("#fe-slide-title").inputValue(),
      "Must remain open",
    );
    await page.locator("#hub-cancel-switch").click();
    await page.evaluate(() => {
      IDBDatabase.prototype.transaction = window.hubTestTransaction;
    });
    const id = await card(page, "Target").getAttribute("data-project-id");
    await page.evaluate(async (id) => {
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open("presentation-studio-editor-v1", 1);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction("assets", "readwrite"),
          r = tx.objectStore("assets").openCursor();
        r.onsuccess = () => {
          const c = r.result;
          if (c) {
            if (String(c.key).startsWith(id + "|")) c.delete();
            c.continue();
          }
        };
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    }, id);
    await card(page, "Target")
      .getByRole("button", { name: "Open", exact: true })
      .click();
    await page.waitForFunction(() =>
      document
        .getElementById("hub-message")
        .textContent.includes("missing media"),
    );
    assert.equal(
      await page.locator("#fe-title").textContent(),
      "Safe original",
    );
    assert.equal(await page.locator("#hub-switch").isVisible(), false);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});
test("recent drafts and media survive closing and reopening the browser profile", async () => {
  const profile = await mkdtemp(resolve(tmpdir(), "studio-profile-"));
  let context = await chromium.launchPersistentContext(profile, options);
  let page = await context.newPage();
  try {
    await page.goto(("file://" + resolve(root, "dist/presentation-studio.html")) + '?start=present');
    await page.locator("#open-full-editor").click();
    await tab(page, "Branding");
    await page.locator("#fe-project-name").fill("Persistent workshop");
    await page
      .locator("#fe-logo-file")
      .setInputFiles(resolve(root, "examples/sample-diagram.svg"));
    await saved(page);
    await context.close();
    context = await chromium.launchPersistentContext(profile, options);
    page = await context.newPage();
    await page.goto(("file://" + resolve(root, "dist/presentation-studio.html")) + '?start=present');
    await page.locator("#open-full-editor").click();
    await page.locator("#fe-recovery").waitFor({ state: "visible" });
    await page.locator("#fe-recover").click();
    await page.waitForFunction(
      () =>
        document.querySelector("#fe-preview .project-logo")?.naturalWidth > 0,
    );
    await picker(page);
    assert.equal(await card(page, "Persistent workshop · Current").count(), 1);
  } finally {
    await context.close();
  }
});
