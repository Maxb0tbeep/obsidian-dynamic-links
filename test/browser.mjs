import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { artifactsDirectory, debuggingUrl, testVault } from "./config.mjs";

const browser = await chromium.connectOverCDP(debuggingUrl);
const page = browser.contexts().flatMap(context => context.pages()).find(p => p.url().startsWith("app://obsidian.md/"));
assert(page, "Isolated Obsidian must be running on port 9333");
assert.equal(resolve(await page.evaluate(() => app.vault.adapter.basePath)), testVault, "Refusing to run outside the disposable test vault");
// Both Obsidian renderers virtualize long documents. Fit this small fixture into
// the test viewport so assertions inspect rendered elements, not offscreen text.
await page.setViewportSize({ width: 1800, height: 2600 });
const errors = [];
const trackErrors = target => {
  target.on("pageerror", error => errors.push(String(error)));
  target.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
};
trackErrors(page);
for (const context of browser.contexts()) context.on("page", trackErrors);
const checks = [];
const check = (name, assertion = () => {}) => { assertion(); checks.push(name); console.log("PASS", name); };
const newTabModifier = process.platform === "darwin" ? "Meta" : "Control";

try {
  await page.evaluate(async () => {
    for (const leaf of app.workspace.getLeavesOfType("markdown")) leaf.detach();
    for (const type of ["canvas", "file-properties"]) for (const leaf of app.workspace.getLeavesOfType(type)) leaf.detach();
    const put = async (path, data) => {
      const existing = app.vault.getAbstractFileByPath(path);
      if (!existing) return app.vault.create(path, data);
      await app.vault.modify(existing, data);
      return existing;
    };
    const sourceText = "## Overview\n\n### Details\n\n- Example item (primary) ^example-item\n- **Formatted** [Item](https://example.com) ^formatted\n  - Child item ^child\n- [ ] Task item ^task\n\nA paragraph with *emphasis* and `code` &amp; symbols. ^paragraph\n\nA standalone-ID paragraph\ncontinues here.\n\n^standalone\n\n> A quotation.\n\n^quote\n";
    const links = '---\nrelated:\n  - "[[Items#^example-item]]"\n  - "[[Items#Overview]]"\n  - "[[Items#^example-item|Property alias]]"\nitem: "[[Items#^formatted]]"\ntags:\n  - example\n---\nLive labels:\n\n[[Items#^example-item]] and [[Items#^formatted]].\n\n[[Items#^example-item|Custom alias]] and [[Items#^example-item]].\n\n[[Items#^task]] and [[Items#^paragraph]].\n\n[[Items#^standalone]] and [[Items#^quote]].\n\nHeading: [[Items#Overview]]\n\nBroken: [[Items#^missing]]\n\nInline code: `[[Items#^example-item]]`\n\n```markdown\n[[Items#^example-item]]\n```\n\n%% [[Items#^example-item]] %%\n\n![[Items#^example-item]]\n\nSame-note item ^same\n\n[[#^same]]\n';
    await put("Items.md", sourceText);
    await put("Links.md", links);
    await put("Demo.canvas", JSON.stringify({ nodes: [{ id: "text-node", type: "text", x: 0, y: 0, width: 600, height: 300,
      text: "[[Items#^example-item]] and [[Items#Overview]]" }], edges: [] }));
    await app.plugins.disablePlugin("dynamic-links");
    await app.plugins.enablePlugin("dynamic-links");
    const live = app.workspace.getLeaf(false);
    await live.setViewState({ type: "markdown", state: { file: "Links.md", mode: "source", source: false } });
    live.view.editor.setCursor({ line: 10, ch: 0 });
    live.view.containerEl.dataset.testRole = "live";
    const reading = app.workspace.getLeaf("split");
    await reading.setViewState({ type: "markdown", state: { file: "Links.md", mode: "preview" } });
    reading.view.containerEl.dataset.testRole = "reading";
    const source = app.workspace.getLeaf("split");
    await source.setViewState({ type: "markdown", state: { file: "Items.md", mode: "source", source: false } });
    window.dynamicLinksTest = { live, reading, source, sourceText, links };
  });
  await page.waitForFunction(() => {
    const { live, reading } = window.dynamicLinksTest;
    return live.view.containerEl.isConnected && reading.view.containerEl.isConnected &&
      live.view.contentEl.querySelector('.cm-content .dynamic-block-link')?.textContent === "Example item (primary)" &&
      reading.view.previewMode.containerEl.querySelector('.dynamic-block-link')?.textContent === "Example item (primary)" &&
      reading.view.previewMode.containerEl.querySelector('.dynamic-block-link[data-href="#^same"]')?.textContent === "Same-note item" &&
      reading.view.contentEl.querySelector('[data-property-key="related"] .dynamic-block-link')?.textContent === "Example item (primary)";
  }, null, { timeout: 10000 });

  const snapshot = await page.evaluate(() => {
    const { live, reading } = window.dynamicLinksTest;
    const root = reading.view.previewMode.containerEl;
    return {
      liveLabels: [...live.view.contentEl.querySelectorAll('.cm-content > .cm-line .dynamic-block-link')].map(e => e.textContent),
      readingLabels: [...root.querySelectorAll('a.dynamic-block-link')].map(e => e.textContent),
      propertyChips: [...reading.view.contentEl.querySelectorAll('[data-property-key="related"] .multi-select-pill-content')].map(e => e.textContent),
      textProperty: reading.view.contentEl.querySelector('[data-property-key="item"] .metadata-link-inner')?.textContent,
      heading: root.querySelector('a[data-href="Items#Overview"]')?.textContent,
      headingDynamic: !!root.querySelector('a.dynamic-block-link[data-href="Items#Overview"]'),
      aliases: [...root.querySelectorAll('a[data-href="Items#^example-item"]')].map(e => e.textContent),
      code: [...root.querySelectorAll('code:not(.language-yaml)')].map(e => e.textContent),
      embed: root.querySelector('.internal-embed[src="Items#^example-item"]')?.textContent,
      missing: root.querySelector('a[data-href="Items#^missing"]')?.textContent,
      tags: [...reading.view.contentEl.querySelectorAll('[data-property-key="tags"] .multi-select-pill-content')].map(e => e.textContent)
    };
  });
  const expected = ["Example item (primary)", "Formatted Item", "Example item (primary)", "Task item",
    "A paragraph with emphasis and code & symbols.", "A standalone-ID paragraph continues here.", "A quotation.", "Same-note item"];
  check("Live Preview visible labels", () => {
    assert(snapshot.liveLabels.length >= 2);
    assert(snapshot.liveLabels.every(text => expected.includes(text)));
    assert.equal(snapshot.liveLabels[0], "Example item (primary)");
  });
  check("Reading view labels", () => assert.deepEqual(snapshot.readingLabels, expected));
  check("List-property chips and explicit property aliases", () => assert.deepEqual(snapshot.propertyChips,
    ["Example item (primary)", "Items > Overview", "Property alias"]));
  check("Text-property link", () => assert.equal(snapshot.textProperty, "Formatted Item"));
  check("Heading links remain unchanged", () => { assert.equal(snapshot.heading, "Items > Overview"); assert.equal(snapshot.headingDynamic, false); });
  check("Explicit body aliases remain unchanged", () => assert.deepEqual(snapshot.aliases,
    ["Example item (primary)", "Custom alias", "Example item (primary)"]));
  check("Inline code and fenced code remain literal", () => assert(snapshot.code.filter(text => text.includes("[[Items#^example-item]]")).length === 2));
  check("Embeds retain native rendering", () => assert(snapshot.embed.includes("Example item (primary)")));
  check("Missing blocks retain normal links", () => assert.equal(snapshot.missing, "Items > ^missing"));
  check("Actual tags remain unchanged", () => assert.deepEqual(snapshot.tags, ["example"]));

  await page.evaluate(async () => {
    app.workspace.setActiveLeaf(window.dynamicLinksTest.reading, { focus: true });
    const sidebar = app.workspace.getRightLeaf(false);
    await sidebar.setViewState({ type: "file-properties", state: { file: "Links.md" }, active: true });
    await app.workspace.revealLeaf(sidebar);
    window.dynamicLinksTest.sidebar = sidebar;
  });
  await page.waitForFunction(() => window.dynamicLinksTest.sidebar.view.containerEl.querySelector('[data-property-key="related"] .dynamic-block-link')?.textContent === "Example item (primary)");
  check("Properties sidebar link chips");

  const start = Date.now();
  await page.evaluate(() => {
    const editor = window.dynamicLinksTest.source.view.editor;
    const line = editor.getLine(4);
    editor.replaceRange(line.replace("Example item (primary)", "Updated example item"), { line: 4, ch: 0 }, { line: 4, ch: line.length });
  });
  await page.waitForFunction(() => {
    const { live, reading } = window.dynamicLinksTest;
    return live.view.containerEl.isConnected && reading.view.containerEl.isConnected &&
      live.view.contentEl.querySelector('.cm-content .dynamic-block-link')?.textContent === "Updated example item" &&
      reading.view.previewMode.containerEl.querySelector('.dynamic-block-link')?.textContent === "Updated example item" &&
      reading.view.contentEl.querySelector('[data-property-key="related"] .dynamic-block-link')?.textContent === "Updated example item" &&
      window.dynamicLinksTest.sidebar.view.containerEl.querySelector('[data-property-key="related"] .dynamic-block-link')?.textContent === "Updated example item";
  }, null, { timeout: 10000 });
  check("Editor source edits update live, reading and property labels without reopening notes", () => assert(Date.now() - start < 10000));
  console.log("Source edit refresh:", Date.now() - start, "ms");
  const unchanged = await page.evaluate(async () => ({ actual: await app.vault.read(app.vault.getAbstractFileByPath("Links.md")), expected: window.dynamicLinksTest.links }));
  check("Displayed labels never write aliases into notes or properties", () => assert.equal(unchanged.actual, unchanged.expected));

  // Simulate a closed/external source changing through Obsidian's vault API.
  await page.evaluate(async () => {
    window.dynamicLinksTest.source.detach();
    const file = app.vault.getAbstractFileByPath("Items.md");
    await app.vault.modify(file, (await app.vault.read(file)).replace("Updated example item", "External example item"));
  });
  await page.waitForFunction(() => window.dynamicLinksTest.reading.view.previewMode.containerEl.querySelector('.dynamic-block-link')?.textContent === "External example item");
  check("Changes to a closed source refresh labels");

  await page.evaluate(async () => {
    const file = app.vault.getAbstractFileByPath("Items.md");
    await app.vault.modify(file, (await app.vault.read(file)).replace(" ^example-item", ""));
  });
  await page.waitForFunction(() => {
    const { live, reading } = window.dynamicLinksTest;
    return !live.view.contentEl.querySelector('.cm-content .dynamic-block-link[data-href="Items#^example-item"]') &&
      reading.view.previewMode.containerEl.querySelector('a[data-href="Items#^example-item"]')?.textContent === "Items > ^example-item" &&
      reading.view.contentEl.querySelector('[data-property-key="related"] .multi-select-pill-content')?.textContent === "Items > ^example-item";
  });
  check("Deleting a block ID restores native labels in every tested view");
  await page.evaluate(async () => app.vault.modify(app.vault.getAbstractFileByPath("Items.md"), window.dynamicLinksTest.sourceText));
  await page.waitForFunction(() => window.dynamicLinksTest.live.view.contentEl.querySelector('.cm-content .dynamic-block-link')?.textContent === "Example item (primary)");
  check("Restoring a block restores live labels");

  await page.evaluate(async () => {
    const canvas = app.workspace.getLeaf("split");
    await canvas.openFile(app.vault.getAbstractFileByPath("Demo.canvas"));
    window.dynamicLinksTest.canvas = canvas;
  });
  await page.waitForFunction(() => window.dynamicLinksTest.canvas.view.contentEl.querySelector('a.dynamic-block-link')?.textContent === "Example item (primary)");
  check("Canvas text cards render normal block links");

  await page.evaluate(async () => {
    const { live } = window.dynamicLinksTest;
    await live.setViewState({ type: "markdown", state: { file: "Links.md", mode: "source", source: true } });
  });
  await page.waitForFunction(() => !window.dynamicLinksTest.live.view.contentEl.querySelector('.cm-content .dynamic-block-link'));
  check("Source mode preserves raw Markdown");
  await page.evaluate(async () => window.dynamicLinksTest.live.setViewState({ type: "markdown", state: { file: "Links.md", mode: "source", source: false } }));
  await page.waitForFunction(() => window.dynamicLinksTest.live.view.contentEl.querySelector('.cm-content .dynamic-block-link'));

  await page.evaluate(async () => {
    const file = app.vault.getAbstractFileByPath("Links.md");
    await app.fileManager.processFrontMatter(file, fm => { fm.related[0] = "[[Items#Overview]]"; });
  });
  await page.waitForFunction(() => {
    const chip = window.dynamicLinksTest.reading.view.contentEl.querySelector('[data-property-key="related"] .multi-select-pill-content');
    return chip?.textContent === "Items > Overview" && !chip.classList.contains("dynamic-block-link");
  });
  check("Editing a property from a block link to a heading link restores native behavior");
  await page.evaluate(async () => {
    const file = app.vault.getAbstractFileByPath("Links.md");
    await app.fileManager.processFrontMatter(file, fm => { fm.related[0] = "[[Items#^example-item|Item alias]]"; });
  });
  await page.waitForFunction(() => {
    const chip = window.dynamicLinksTest.reading.view.contentEl.querySelector('[data-property-key="related"] .multi-select-pill-content');
    return chip?.textContent === "Item alias" && !chip.classList.contains("dynamic-block-link");
  });
  check("Editing a property to an explicit alias preserves that alias");
  await page.evaluate(async () => app.vault.modify(app.vault.getAbstractFileByPath("Links.md"), window.dynamicLinksTest.links));
  await page.waitForFunction(() => window.dynamicLinksTest.reading.view.contentEl.querySelector('[data-property-key="related"] .dynamic-block-link'));

  await page.evaluate(async () => app.plugins.disablePlugin("dynamic-links"));
  await page.waitForFunction(() => !document.querySelector('.dynamic-block-link'));
  const disabled = await page.evaluate(async () => ({
    count: document.querySelectorAll('.dynamic-block-link').length,
    property: window.dynamicLinksTest.reading.view.contentEl.querySelector('[data-property-key="related"] .multi-select-pill-content')?.textContent,
    note: await app.vault.read(app.vault.getAbstractFileByPath("Links.md")),
    original: window.dynamicLinksTest.links
  }));
  check("Disabling restores native displays and leaves source bytes intact", () => {
    assert.equal(disabled.count, 0); assert.equal(disabled.property, "Items > ^example-item"); assert.equal(disabled.note, disabled.original);
  });
  await page.evaluate(async () => app.plugins.enablePlugin("dynamic-links"));
  await page.waitForFunction(() => window.dynamicLinksTest.reading.view.contentEl.querySelector('[data-property-key="related"] .dynamic-block-link'));
  check("Re-enabling restores property labels");
  await page.waitForFunction(() => window.dynamicLinksTest.canvas.view.contentEl.querySelector('a.dynamic-block-link')?.textContent === "Example item (primary)");
  check("Re-enabling restores existing Canvas-card labels without reopening the Canvas");

  // Both our Live Preview link and a native property chip must retain navigation.
  await page.locator('[data-test-role="live"] .cm-content .dynamic-block-link[data-href="Items#^example-item"]').first().click({ modifiers: [newTabModifier] });
  await page.waitForFunction(() => app.workspace.getActiveFile()?.path === "Items.md");
  check("Live Preview link navigation");
  await page.locator('[data-test-role="reading"] [data-property-key="related"] .multi-select-pill-content').first().click({ modifiers: [newTabModifier] });
  await page.waitForFunction(() => app.workspace.getActiveFile()?.path === "Items.md");
  check("Native property-chip navigation");

  await page.evaluate(() => {
    window.dynamicLinksTest.popoutWindow = app.workspace.moveLeafToPopout(window.dynamicLinksTest.live,
      { size: { width: 1000, height: 1200 } });
  });
  await page.waitForFunction(() => {
    const root = window.dynamicLinksTest.live.view.containerEl;
    return root.ownerDocument !== document &&
      root.querySelector('.cm-content .dynamic-block-link')?.textContent === "Example item (primary)" &&
      root.querySelector('[data-property-key="related"] .dynamic-block-link')?.textContent === "Example item (primary)";
  });
  check("Live Preview and property labels survive moving to a popout window");
  await page.evaluate(async () => {
    const file = app.vault.getFileByPath("Items.md");
    await app.vault.modify(file, (await app.vault.read(file)).replace("Example item (primary)", "Popout updated item"));
  });
  await page.waitForFunction(() => {
    const root = window.dynamicLinksTest.live.view.containerEl;
    return root.querySelector('.cm-content .dynamic-block-link')?.textContent === "Popout updated item" &&
      root.querySelector('[data-property-key="related"] .dynamic-block-link')?.textContent === "Popout updated item";
  });
  check("Source changes refresh Live Preview and property labels in a popout window");
  await page.evaluate(async () => app.plugins.disablePlugin("dynamic-links"));
  await page.waitForFunction(() => !window.dynamicLinksTest.popoutWindow.doc.querySelector('.dynamic-block-link'));
  check("Disabling restores native labels in the popout window");
  await page.evaluate(async () => app.plugins.enablePlugin("dynamic-links"));
  await page.waitForFunction(() => window.dynamicLinksTest.live.view.containerEl.querySelector('.cm-content .dynamic-block-link')?.textContent === "Popout updated item");
  check("Re-enabling restores labels in the popout window");
  await page.evaluate(() => window.dynamicLinksTest.popoutWindow.win.close());
  check("No runtime exceptions", () => assert.deepEqual(errors, []));

  await mkdir(artifactsDirectory, { recursive: true });
  await writeFile(resolve(artifactsDirectory, "test-results.json"), JSON.stringify({ checks }, null, 2));
  await page.screenshot({ path: resolve(artifactsDirectory, "obsidian.png"), fullPage: true });
  console.log(checks.length, "integration checks passed");
} finally {
  await browser.close();
}
