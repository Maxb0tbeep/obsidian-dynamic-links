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
    await app.plugins.enablePlugin("dynamic-links");
    await app.plugins.plugins["dynamic-links"].saveData({ blockLinks: true, headingLinks: true, trimHeadingNumbers: true, sourceIcons: true });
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
    "A paragraph with emphasis and code & symbols.", "A standalone-ID paragraph continues here.", "A quotation.", "Overview", "Same-note item"];
  check("Live Preview visible labels", () => {
    assert(snapshot.liveLabels.length >= 2);
    assert(snapshot.liveLabels.every(text => expected.includes(text)));
    assert.equal(snapshot.liveLabels[0], "Example item (primary)");
  });
  check("Reading view labels", () => assert.deepEqual(snapshot.readingLabels, expected));
  check("List-property chips and explicit property aliases", () => assert.deepEqual(snapshot.propertyChips,
    ["Example item (primary)", "Overview", "Property alias"]));
  check("Text-property link", () => assert.equal(snapshot.textProperty, "Formatted Item"));
  check("Heading links show only the heading title", () => { assert.equal(snapshot.heading, "Overview"); assert.equal(snapshot.headingDynamic, true); });
  check("Explicit body aliases remain unchanged", () => assert.deepEqual(snapshot.aliases,
    ["Example item (primary)", "Custom alias", "Example item (primary)"]));
  check("Inline code and fenced code remain literal", () => assert(snapshot.code.filter(text => text.includes("[[Items#^example-item]]")).length === 2));
  check("Embeds retain native rendering", () => assert(snapshot.embed.includes("Example item (primary)")));
  check("Missing blocks retain normal links", () => assert.equal(snapshot.missing, "Items > ^missing"));
  check("Actual tags remain unchanged", () => assert.deepEqual(snapshot.tags, ["example"]));

  // Exercise the optional Iconize integration with a lightweight stand-in.
  await page.evaluate(async () => {
    app.plugins.plugins["obsidian-icon-folder"] = {
      api: { getIconByName: () => ({ prefix: "Li", name: "FileText",
        svgElement: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"><path d="M2 2h12v12H2z"/></svg>' }) },
      getIconNameFromPath: path => path === "Items.md" ? "LiFileText" : undefined,
      getSettings: () => ({ iconsInLinksEnabled: true, iconColor: null }),
      getIconColor: () => undefined
    };
    await app.plugins.plugins["dynamic-links"].updateSetting("sourceIcons", true);
  });
  await page.waitForFunction(() => {
    const { live, reading } = window.dynamicLinksTest;
    const root = reading.view.previewMode.containerEl;
    const alias = [...root.querySelectorAll('a[data-href="Items#^example-item"]')]
      .find(link => link.textContent === "Custom alias");
    return live.view.contentEl.querySelector('.cm-content .dynamic-block-link .iconize-icon-in-link svg') &&
      root.querySelector('a.dynamic-block-link .iconize-icon-in-link svg') && alias &&
      alias.querySelector('.iconize-icon-in-link svg');
  });
  check("Source File Icons render on dynamic links and preserve explicit aliases");
  const defaultIconColors = await page.evaluate(() => {
    const { live, reading } = window.dynamicLinksTest;
    return [live.view.contentEl.querySelector(".cm-content"), reading.view.previewMode.containerEl].map(root => {
      const svg = root.querySelector(".dynamic-block-link .iconize-icon-in-link svg");
      return { icon: getComputedStyle(svg).stroke, link: getComputedStyle(svg.closest("a")).color };
    });
  });
  check("Default Iconize SVGs inherit the link color in Live Preview and Reading view", () => {
    for (const { icon, link } of defaultIconColors) assert.equal(icon, link);
  });
  await page.evaluate(async () => {
    window.dynamicLinksTest.iconize = app.plugins.plugins["obsidian-icon-folder"];
    delete app.plugins.plugins["obsidian-icon-folder"];
    await app.plugins.plugins["dynamic-links"].updateSetting("sourceIcons", true);
  });
  await page.waitForFunction(() => !document.querySelector('.dynamic-block-link .iconize-icon-in-link'));
  check("Existing dynamic links lose their generated icons when Iconize becomes unavailable");
  await page.evaluate(async () => {
    const iconize = window.dynamicLinksTest.iconize;
    iconize.getSettings = () => ({ iconsInLinksEnabled: true, iconColor: "#aa6622" });
    iconize.getIconColor = () => "#228844";
    app.plugins.plugins["obsidian-icon-folder"] = iconize;
    await app.plugins.plugins["dynamic-links"].updateSetting("sourceIcons", true);
  });
  await page.waitForFunction(() => {
    const { live, reading } = window.dynamicLinksTest;
    return [live.view.contentEl.querySelector(".cm-content"), reading.view.previewMode.containerEl].every(root => {
      const svg = root.querySelector(".dynamic-block-link .iconize-icon-in-link svg");
      return svg && getComputedStyle(svg).stroke === "rgb(34, 136, 68)";
    });
  });
  check("Per-file Iconize colors still override the global color");
  await page.evaluate(() => app.plugins.plugins["dynamic-links"].updateSetting("sourceIcons", false));
  await page.waitForFunction(() => !document.querySelector('.dynamic-block-link .iconize-icon-in-link'));
  check("Disabling Source File Icons removes icons from existing views");
  await page.evaluate(async () => {
    delete app.plugins.plugins["obsidian-icon-folder"];
    await app.plugins.plugins["dynamic-links"].updateSetting("sourceIcons", true);
  });
  await page.waitForFunction(() => !document.querySelector('.iconize-icon-in-link') &&
    window.dynamicLinksTest.live.view.contentEl.querySelector('.cm-content .dynamic-block-link') &&
    window.dynamicLinksTest.reading.view.previewMode.containerEl.querySelector('a.dynamic-block-link'));
  check("Dynamic links remain functional when Iconize is unavailable");

  await page.evaluate(async () => {
    app.workspace.setActiveLeaf(window.dynamicLinksTest.reading, { focus: true });
    const sidebar = app.workspace.getRightLeaf(false);
    await sidebar.setViewState({ type: "file-properties", state: { file: "Links.md" }, active: true });
    await app.workspace.revealLeaf(sidebar);
    window.dynamicLinksTest.sidebar = sidebar;
  });
  await page.waitForFunction(() => window.dynamicLinksTest.sidebar.view.containerEl.querySelector('[data-property-key="related"] .dynamic-block-link')?.textContent === "Example item (primary)");
  check("Properties sidebar link chips");

  await page.evaluate(async () => {
    const metadata = app.metadataCache;
    window.dynamicLinksTest.getFileCache = metadata.getFileCache;
    metadata.getFileCache = function (file) {
      if (file.path !== "Links.md") return window.dynamicLinksTest.getFileCache.call(this, file);
    };
    await app.plugins.plugins["dynamic-links"].updateSetting("sourceIcons", true);
  });
  try {
    await page.waitForFunction(() => {
      const chip = window.dynamicLinksTest.reading.view.contentEl.querySelector('[data-property-key="related"] .multi-select-pill-content');
      return chip?.textContent === "Items > ^example-item" && !chip.classList.contains("dynamic-block-link");
    });
    check("Property chips restore their native label while property metadata is unavailable");
  } finally {
    await page.evaluate(async () => {
      app.metadataCache.getFileCache = window.dynamicLinksTest.getFileCache;
      await app.plugins.plugins["dynamic-links"].updateSetting("sourceIcons", true);
    });
  }
  await page.waitForFunction(() => window.dynamicLinksTest.reading.view.contentEl.querySelector('[data-property-key="related"] .dynamic-block-link')?.textContent === "Example item (primary)");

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
    return chip?.textContent === "Overview" && chip.classList.contains("dynamic-block-link");
  });
  check("Editing a property from a block link to a heading link updates its label");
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

  await page.evaluate(async () => {
    for (const type of ["markdown", "canvas", "file-properties"]) {
      for (const leaf of app.workspace.getLeavesOfType(type)) leaf.detach();
    }
    const put = async (path, data) => {
      const file = app.vault.getFileByPath(path);
      if (file) await app.vault.modify(file, data);
      else await app.vault.create(path, data);
    };
    const locations = "# Places\n\n## 1.4 Oakland\n\nA city.\n\n## 1.5 **Formatted** Heading\n\nFormatted section.\n\n## Plain heading\n\nNo number.\n\n- District block ^district\n";
    const links = '---\nrelated:\n  - "[[Locations#1.4 Oakland]]"\n  - "[[Locations#1.4 Oakland|City alias]]"\ncity: "[[Locations#1.4 Oakland]]"\n---\n[[Locations#1.4 Oakland]]\n\n[[Locations#1.5 Formatted Heading]]\n\n[[Locations#Plain heading]]\n\n[[#1.6 Richmond]]\n\n[[Locations#1.4 Oakland|City alias]]\n\n[[Locations#1.4 Oakland|Locations#1.4 Oakland]]\n\n[[Locations#Missing heading]]\n\n[[Locations#^district]]\n\n[[Locations]]\n\n`[[Locations#1.4 Oakland]]`\n\n```md\n[[Locations#1.4 Oakland]]\n```\n\n![[Locations#1.4 Oakland]]\n\n## 1.6 Richmond\n\nA local heading.\n';
    await put("Locations.md", locations);
    await put("Heading Links.md", links);
    await put("Headings.canvas", JSON.stringify({ nodes: [{ id: "heading-card", type: "text", x: 0, y: 0, width: 600, height: 300,
      text: "[[Locations#1.4 Oakland]] and [[Locations#1.4 Oakland|Canvas alias]]" }], edges: [] }));
    const live = app.workspace.getLeaf(false);
    await live.setViewState({ type: "markdown", state: { file: "Heading Links.md", mode: "source", source: false } });
    live.view.editor.setCursor({ line: 6, ch: 0 });
    live.view.containerEl.dataset.testRole = "heading-live";
    const reading = app.workspace.getLeaf("split");
    await reading.setViewState({ type: "markdown", state: { file: "Heading Links.md", mode: "preview" } });
    reading.view.containerEl.dataset.testRole = "heading-reading";
    const canvas = app.workspace.getLeaf("split");
    await canvas.openFile(app.vault.getFileByPath("Headings.canvas"));
    app.workspace.setActiveLeaf(reading, { focus: true });
    const sidebar = app.workspace.getRightLeaf(false);
    await sidebar.setViewState({ type: "file-properties", state: { file: "Heading Links.md" }, active: true });
    await app.workspace.revealLeaf(sidebar);
    window.dynamicHeadingTest = { live, reading, canvas, sidebar, links, locations };
  });
  await page.waitForFunction(() => {
    const { live, reading, canvas, sidebar } = window.dynamicHeadingTest;
    return live.view.containerEl.querySelector('.cm-content .dynamic-block-link[data-href="Locations#1.4 Oakland"]')?.textContent === "Oakland" &&
      reading.view.previewMode.containerEl.querySelector('.dynamic-block-link[data-href="Locations#1.4 Oakland"]')?.textContent === "Oakland" &&
      reading.view.containerEl.querySelector('[data-property-key="city"] .dynamic-block-link')?.textContent === "Oakland" &&
      sidebar.view.containerEl.querySelector('[data-property-key="related"] .dynamic-block-link')?.textContent === "Oakland" &&
      canvas.view.containerEl.querySelector('.dynamic-block-link')?.textContent === "Oakland";
  });
  check("Numbered headings show trimmed titles in Live Preview, Reading view, properties, sidebar, and Canvas");
  const headings = await page.evaluate(() => {
    const root = window.dynamicHeadingTest.reading.view.previewMode.containerEl;
    return {
      labels: [...root.querySelectorAll('a.dynamic-block-link')].map(link => link.textContent),
      aliases: [...root.querySelectorAll('a[data-href="Locations#1.4 Oakland"]')].map(link => link.textContent),
      missing: root.querySelector('a[data-href="Locations#Missing heading"]')?.textContent,
      file: root.querySelector('a[data-href="Locations"]')?.textContent,
      examples: [...root.querySelectorAll('code:not(.language-yaml)')].filter(code => code.textContent.includes("[[Locations#1.4 Oakland]]")).length,
      embed: root.querySelector('.internal-embed[src="Locations#1.4 Oakland"]')?.textContent
    };
  });
  check("Heading labels support formatted and same-note headings", () => assert.deepEqual(headings.labels,
    ["Oakland", "Formatted Heading", "Plain heading", "Richmond", "District block"]));
  check("Heading aliases, including aliases identical to default text, remain unchanged", () => assert.deepEqual(headings.aliases,
    ["Oakland", "City alias", "Locations#1.4 Oakland"]));
  check("Missing headings, whole-file links, code, and heading embeds retain native behavior", () => {
    assert.equal(headings.missing, "Locations > Missing heading");
    assert.equal(headings.file, "Locations");
    assert.equal(headings.examples, 2);
    assert(headings.embed.includes("1.4 Oakland"));
  });

  const openSettings = async () => {
    await page.evaluate(() => {
      app.setting.open();
      app.setting.openTabById("dynamic-links");
    });
    await page.waitForFunction(() => app.setting.activeTab?.id === "dynamic-links" &&
      app.setting.activeTab.containerEl.querySelector('.setting-item input[type="checkbox"]'));
  };
  const toggleSetting = async name => {
    await page.evaluate(label => {
      // Obsidian can host Settings in a separate window from the workspace.
      const rows = app.setting.activeTab.containerEl.querySelectorAll('.setting-item');
      const row = [...rows].find(item => item.querySelector('.setting-item-name')?.textContent === label);
      const checkbox = row?.querySelector('input[type="checkbox"]');
      if (!checkbox) throw new Error(`Missing settings toggle: ${label}`);
      checkbox.click();
    }, name);
  };
  await openSettings();
  const names = await page.evaluate(() => [...app.setting.activeTab.containerEl.querySelectorAll('.setting-item-name')]
    .map(item => item.textContent));
  check("Settings expose the requested toggle labels", () => assert.deepEqual(names,
    ["Block Links", "Heading Links", "Trim Heading Numbers", "Source File Icons"]));
  await toggleSetting("Trim Heading Numbers");
  await page.waitForFunction(() => {
    const { live, reading, sidebar, canvas } = window.dynamicHeadingTest;
    return live.view.containerEl.querySelector('.cm-content .dynamic-block-link[data-href="Locations#1.4 Oakland"]')?.textContent === "1.4 Oakland" &&
      reading.view.previewMode.containerEl.querySelector('.dynamic-block-link[data-href="Locations#1.4 Oakland"]')?.textContent === "1.4 Oakland" &&
      sidebar.view.containerEl.querySelector('[data-property-key="related"] .dynamic-block-link')?.textContent === "1.4 Oakland" &&
      canvas.view.containerEl.querySelector('.dynamic-block-link')?.textContent === "1.4 Oakland";
  });
  check("Disabling number trimming immediately restores numbers across existing views");
  await toggleSetting("Heading Links");
  await page.waitForFunction(() => {
    const { live, reading, sidebar, canvas } = window.dynamicHeadingTest;
    const root = reading.view.previewMode.containerEl;
    return !root.querySelector('.dynamic-block-link[data-href="Locations#1.4 Oakland"]') &&
      root.querySelector('a[data-href="Locations#1.4 Oakland"]')?.textContent === "Locations > 1.4 Oakland" &&
      root.querySelector('.dynamic-block-link[data-href="Locations#^district"]')?.textContent === "District block" &&
      !live.view.containerEl.querySelector('.cm-content .dynamic-block-link[data-href="Locations#1.4 Oakland"]') &&
      reading.view.containerEl.querySelector('[data-property-key="city"] .metadata-link-inner')?.textContent === "Locations > 1.4 Oakland" &&
      sidebar.view.containerEl.querySelector('[data-property-key="related"] .multi-select-pill-content')?.textContent === "Locations > 1.4 Oakland" &&
      !canvas.view.containerEl.querySelector('.dynamic-block-link');
  });
  check("Disabling Heading Links restores native heading labels and keeps block labels");
  await toggleSetting("Block Links");
  await page.waitForFunction(() => !window.dynamicHeadingTest.reading.view.previewMode.containerEl.querySelector('.dynamic-block-link'));
  await page.waitForFunction(async () => {
    const settings = await app.plugins.plugins["dynamic-links"].loadData();
    return !settings.blockLinks && !settings.headingLinks && !settings.trimHeadingNumbers;
  });
  check("Disabling Block Links restores native block labels and all preferences are saved");
  await page.evaluate(async () => {
    app.setting.close();
    await app.plugins.disablePlugin("dynamic-links");
    await app.plugins.enablePlugin("dynamic-links");
  });
  const savedSettings = await page.evaluate(() => app.plugins.plugins["dynamic-links"].settings);
  check("Settings persist across plugin reloads", () => assert.deepEqual(savedSettings,
    { blockLinks: false, headingLinks: false, trimHeadingNumbers: false, sourceIcons: true }));
  await openSettings();
  await toggleSetting("Heading Links");
  await page.waitForFunction(() => {
    const root = window.dynamicHeadingTest.reading.view.previewMode.containerEl;
    return root.querySelector('.dynamic-block-link[data-href="Locations#1.4 Oakland"]')?.textContent === "1.4 Oakland" &&
      !root.querySelector('.dynamic-block-link[data-href="Locations#^district"]');
  });
  check("Heading Links can be enabled while Block Links stays disabled");
  await toggleSetting("Trim Heading Numbers");
  await toggleSetting("Block Links");
  await page.waitForFunction(() => {
    const root = window.dynamicHeadingTest.reading.view.previewMode.containerEl;
    return root.querySelector('.dynamic-block-link[data-href="Locations#1.4 Oakland"]')?.textContent === "Oakland" &&
      root.querySelector('.dynamic-block-link[data-href="Locations#^district"]')?.textContent === "District block";
  });
  await page.evaluate(() => app.setting.close());
  check("Re-enabling settings updates open views without reopening notes");

  await page.evaluate(async () => {
    const file = app.vault.getFileByPath("Locations.md");
    await app.vault.modify(file, window.dynamicHeadingTest.locations.replace("## 1.4 Oakland", "## Another city"));
  });
  await page.waitForFunction(() => !window.dynamicHeadingTest.reading.view.previewMode.containerEl.querySelector('.dynamic-block-link[data-href="Locations#1.4 Oakland"]'));
  check("Removing a referenced heading restores the native display");
  await page.evaluate(async () => {
    await app.vault.modify(app.vault.getFileByPath("Locations.md"), window.dynamicHeadingTest.locations.replace("1.4 Oakland", "2.7 Oakland"));
    await app.vault.modify(app.vault.getFileByPath("Heading Links.md"), window.dynamicHeadingTest.links.replaceAll("1.4 Oakland", "2.7 Oakland"));
  });
  await page.waitForFunction(() => {
    const { live, reading } = window.dynamicHeadingTest;
    return live.view.containerEl.querySelector('.cm-content .dynamic-block-link[data-href="Locations#2.7 Oakland"]')?.textContent === "Oakland" &&
      reading.view.previewMode.containerEl.querySelector('.dynamic-block-link[data-href="Locations#2.7 Oakland"]')?.textContent === "Oakland" &&
      reading.view.containerEl.querySelector('[data-property-key="city"] .dynamic-block-link')?.textContent === "Oakland";
  });
  check("Renumbering headings and their link targets keeps trimmed labels up to date");
  const headingSource = await page.evaluate(async () => ({
    actual: await app.vault.read(app.vault.getFileByPath("Heading Links.md")),
    expected: window.dynamicHeadingTest.links.replaceAll("1.4 Oakland", "2.7 Oakland")
  }));
  check("Heading labels and settings never rewrite note links", () => assert.equal(headingSource.actual, headingSource.expected));

  await page.evaluate(() => {
    window.dynamicHeadingTest.popout = app.workspace.moveLeafToPopout(window.dynamicHeadingTest.live,
      { size: { width: 1000, height: 1200 } });
  });
  await page.waitForFunction(() => {
    const root = window.dynamicHeadingTest.live.view.containerEl;
    return root.ownerDocument !== document &&
      root.querySelector('.cm-content .dynamic-block-link[data-href="Locations#2.7 Oakland"]')?.textContent === "Oakland";
  });
  await page.evaluate(async () => app.plugins.plugins["dynamic-links"].updateSetting("trimHeadingNumbers", false));
  await page.waitForFunction(() => window.dynamicHeadingTest.live.view.containerEl.querySelector('.cm-content .dynamic-block-link[data-href="Locations#2.7 Oakland"]')?.textContent === "2.7 Oakland");
  check("Heading settings refresh labels in popout windows");
  await page.evaluate(async () => {
    await app.plugins.plugins["dynamic-links"].updateSetting("trimHeadingNumbers", true);
    window.dynamicHeadingTest.popout.win.close();
  });

  await page.evaluate(async () => {
    for (const type of ["markdown", "canvas", "file-properties"]) {
      for (const leaf of app.workspace.getLeavesOfType(type)) leaf.detach();
    }
    const put = async (path, data) => {
      const file = app.vault.getFileByPath(path);
      if (file) await app.vault.modify(file, data);
      else await app.vault.create(path, data);
    };
    const pair = "Opt out: ;[[Locations#^district]] and [[Locations#^district]].";
    const note = [pair, "**;[[Locations#2.7 Oakland]]** and [[Locations#2.7 Oakland]].",
      ";[[Locations#2.7 Oakland|City alias]]",
      "Punctuation: \\;[[Locations#^district]] ;;[[Locations#^district]] ; [[Locations#^district]] &amp;[[Locations#^district]] &#59;[[Locations#^district]].",
      "`;[[Locations#^district]]`"].join("\n\n");
    await put("Opt Out.md", note);
    await put("Opt Out.canvas", JSON.stringify({ nodes: [{ id: "opt-out", type: "text", x: 0, y: 0, width: 600, height: 300,
      text: pair }], edges: [] }));
    const live = app.workspace.getLeaf(false);
    await live.setViewState({ type: "markdown", state: { file: "Opt Out.md", mode: "source", source: false } });
    const reading = app.workspace.getLeaf("split");
    await reading.setViewState({ type: "markdown", state: { file: "Opt Out.md", mode: "preview" } });
    reading.view.containerEl.dataset.testRole = "opt-out-reading";
    const canvas = app.workspace.getLeaf("split");
    await canvas.openFile(app.vault.getFileByPath("Opt Out.canvas"));
    app.workspace.setActiveLeaf(canvas, { focus: true });
    canvas.view.canvas.zoomToFit();
    window.dynamicOptOutTest = { live, reading, canvas, note,
      preview: () => reading.view.previewMode.containerEl,
      line: () => [...live.view.contentEl.querySelectorAll(".cm-line")].find(el => el.textContent.startsWith("Opt out:")) };
  });
  await page.waitForFunction(() => {
    const { preview, line, canvas } = window.dynamicOptOutTest;
    return preview().querySelector("p")?.textContent === "Opt out: Locations > ^district and District block." &&
      line()?.textContent === "Opt out: Locations#^district and District block." &&
      canvas.view.contentEl.querySelector(".canvas-node p")?.textContent === "Opt out: Locations > ^district and District block.";
  });
  check("A prefix skips just one block link in Reading view, Live Preview, and Canvas");
  await page.evaluate(async () => {
    app.plugins.plugins["obsidian-icon-folder"] = {
      ...window.dynamicLinksTest.iconize,
      getIconNameFromPath: path => path === "Locations.md" ? "LiFileText" : undefined,
      getSettings: () => ({ iconsInLinksEnabled: true, iconColor: null }),
      getIconColor: () => undefined
    };
    await app.plugins.plugins["dynamic-links"].updateSetting("sourceIcons", true);
  });
  await page.waitForFunction(() => {
    const { preview, canvas } = window.dynamicOptOutTest;
    return [preview(), canvas.view.contentEl].every(root => {
      const link = root.querySelector('p a.internal-link[data-href="Locations#^district"]:not(.dynamic-block-link)');
      const svg = link?.querySelector(".iconize-icon-in-link svg");
      return svg && getComputedStyle(svg).stroke === getComputedStyle(link).color;
    });
  });
  check("Prefixed links use link-colored fallback icons in Reading view and Canvas");
  await page.evaluate(async () => {
    delete app.plugins.plugins["obsidian-icon-folder"];
    await app.plugins.plugins["dynamic-links"].updateSetting("sourceIcons", true);
  });
  const optOut = await page.evaluate(() => {
    const root = window.dynamicOptOutTest.preview();
    return [...root.querySelectorAll("p")].slice(1).map(el => el.textContent);
  });
  check("Heading opt-outs preserve numbering and aliases, and punctuation and code stay literal", () => assert.deepEqual(optOut, [
    "Locations > 2.7 Oakland and Oakland.", "City alias",
    "Punctuation: ;District block ;;District block ; District block &District block ;District block.", ";[[Locations#^district]]"
  ]));
  await page.evaluate(() => {
    const { live } = window.dynamicOptOutTest;
    app.workspace.setActiveLeaf(live, { focus: true });
    live.view.editor.setCursor({ line: 0, ch: "Opt out: ".length });
    live.view.editor.focus();
  });
  await page.waitForFunction(() => window.dynamicOptOutTest.line()?.textContent.startsWith("Opt out: ;"));
  await page.evaluate(() => window.dynamicOptOutTest.live.view.editor.setCursor({ line: 0, ch: "Opt out: ;[[".length }));
  await page.waitForFunction(() => window.dynamicOptOutTest.line()?.textContent.includes(";[[Locations#^district]]"));
  await page.evaluate(() => window.dynamicOptOutTest.live.view.editor.setCursor({ line: 2, ch: 0 }));
  await page.waitForFunction(() => window.dynamicOptOutTest.line()?.textContent === "Opt out: Locations#^district and District block.");
  await page.evaluate(async () => window.dynamicOptOutTest.live.setViewState({
    type: "markdown", state: { file: "Opt Out.md", mode: "source", source: true }
  }));
  await page.waitForFunction(() => window.dynamicOptOutTest.line()?.textContent.includes(";[[Locations#^district]]"));
  check("The semicolon reappears while editing the link and in Source mode");

  await page.evaluate(async () => app.plugins.disablePlugin("dynamic-links"));
  await page.waitForFunction(() => {
    const { preview, canvas } = window.dynamicOptOutTest;
    return preview().querySelector("p")?.textContent.startsWith("Opt out: ;Locations > ^district") &&
      canvas.view.contentEl.querySelector(".canvas-node p")?.textContent.startsWith("Opt out: ;Locations > ^district");
  });
  await page.evaluate(async () => app.plugins.enablePlugin("dynamic-links"));
  await page.waitForFunction(() => window.dynamicOptOutTest.preview().querySelector("p")?.textContent ===
    "Opt out: Locations > ^district and District block.");
  const originalOptOut = await page.evaluate(async () => (await app.vault.read(app.vault.getFileByPath("Opt Out.md"))) === window.dynamicOptOutTest.note);
  check("Disable restores the prefix, and re-enable restores Reading view without editing the note", () => assert(originalOptOut));

  await page.evaluate(async () => {
    const { canvas } = window.dynamicOptOutTest;
    canvas.detach();
    const reopened = app.workspace.getLeaf("split");
    await reopened.openFile(app.vault.getFileByPath("Opt Out.canvas"));
    app.workspace.setActiveLeaf(reopened, { focus: true });
    reopened.view.canvas.zoomToFit();
    window.dynamicOptOutTest.canvas = reopened;
  });
  await page.waitForFunction(() => window.dynamicOptOutTest.canvas.view.contentEl.querySelector(".canvas-node p")?.textContent ===
    "Opt out: Locations > ^district and District block.");
  check("Canvas text cards apply the opt-out when rendered after re-enabling");

  await page.locator('[data-test-role="opt-out-reading"] .markdown-rendered a.internal-link[data-href="Locations#^district"]').first().click({ modifiers: [newTabModifier] });
  await page.waitForFunction(() => app.workspace.getActiveFile()?.path === "Locations.md");
  check("Opted-out links retain native navigation");
  check("No runtime exceptions", () => assert.deepEqual(errors, []));

  await mkdir(artifactsDirectory, { recursive: true });
  await writeFile(resolve(artifactsDirectory, "test-results.json"), JSON.stringify({ checks }, null, 2));
  await page.screenshot({ path: resolve(artifactsDirectory, "obsidian.png"), fullPage: true });
  console.log(checks.length, "integration checks passed");
} finally {
  await browser.close();
}
