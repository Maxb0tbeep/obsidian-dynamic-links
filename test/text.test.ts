import { describe, expect, it } from "vitest";
import { blockLabel, parseBlockTarget, scanBlockLinks, sourceBlockLinks } from "../src/text";

describe("source labels", () => {
  it("renders a list item without its bullet or block ID", () => {
    expect(blockLabel("- Example item (primary) ^example-item", "example-item"))
      .toBe("Example item (primary)");
  });
  it("uses a list item's own text, excluding children", () => {
    expect(blockLabel("- **Formatted** [Item](https://example.com) ^formatted\n  - Child ^child", "formatted"))
      .toBe("Formatted Item");
  });
  it("cleans tasks, quotes, separate IDs, entities and multiline paragraphs", () => {
    expect(blockLabel("- [x] Visit **Item** ^task", "task")).toBe("Visit Item");
    expect(blockLabel("> **Quoted** item\n\n^quote", "quote")).toBe("Quoted item");
    expect(blockLabel("A paragraph\nwith `a_b` &amp; *text*.\n\n^p", "p")).toBe("A paragraph with a_b & text.");
  });
  it("extracts nested link text and never interprets HTML as executable markup", () => {
    expect(blockLabel("[[Item|Example]] <b>text</b> ^id", "id")).toBe("Example text");
    // Intentionally unsafe markup is parser input, not an HTML template.
    // language=TEXT
    const unsafeHtml = "<img src=x onerror=alert(1)>\n\n^id";
    expect(blockLabel(unsafeHtml, "id")).toBeNull();
  });
  it("does not show another block when metadata offsets are stale", () => {
    expect(blockLabel("A different item ^other", "wanted")).toBeNull();
    expect(blockLabel("^empty", "empty")).toBeNull();
  });
});

describe("normal block link syntax", () => {
  it("supports paths and same-note links", () => {
    expect(parseBlockTarget("Folder/Items.md#^example-item")).toEqual({ path: "Folder/Items.md", id: "example-item" });
    expect(parseBlockTarget("#^same")).toEqual({ path: "", id: "same" });
    expect(parseBlockTarget("Items#Heading")).toBeNull();
  });
  it("distinguishes aliases, escaped syntax and embeds", () => {
    const links = scanBlockLinks("[[Note#^id]] [[Note#^id|alias]] ![[Note#^id]] \\[[Note#^id]]");
    expect(links.map(link => link.alias)).toEqual([null, "alias"]);
  });
  it("ignores source examples in code, comments and frontmatter", () => {
    const text = '---\nexample: "[[Note#^id]]"\n---\n`[[Note#^id]]`\n\n```md\n[[Note#^id]]\n```\n\n%% [[Note#^id]] %%\n\n[[Note#^id]]';
    expect(sourceBlockLinks(text)).toHaveLength(1);
  });
});
