import { describe, expect, it } from "vitest";
import { blockLabel, headingLabel, parseLinkTarget, scanLinks, sourceLinks, trimHeadingNumbers } from "../src/text";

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

describe("normal internal link syntax", () => {
  it("supports paths and same-note links", () => {
    expect(parseLinkTarget("Folder/Items.md#^example-item")).toEqual({ path: "Folder/Items.md", type: "block", id: "example-item" });
    expect(parseLinkTarget("#^same")).toEqual({ path: "", type: "block", id: "same" });
    expect(parseLinkTarget("Locations#1.4 Oakland")).toEqual({ path: "Locations", type: "heading", subpath: "#1.4 Oakland" });
    expect(parseLinkTarget("#Overview")).toEqual({ path: "", type: "heading", subpath: "#Overview" });
    for (const target of ["Items", "Items#", "Items#^", "Items#^bad id"]) expect(parseLinkTarget(target)).toBeNull();
  });
  it("distinguishes aliases, escaped syntax and embeds", () => {
    const links = scanLinks("[[Note#^id]] [[Note#^id|alias]] ![[Note#^id]] \\[[Note#^id]] [[Note#Heading]] [[Note#Heading|Title]] ![[Note#Heading]] \\[[Note#Heading]] [[Note]]");
    expect(links.map(link => link.alias)).toEqual([null, "alias", null, "Title"]);
  });
  it("can scan whole-file links for editor icon styling", () => {
    const text = "[[Note]] [[Folder/Note.md|Alias]] ![[Note]] \\[[Note]] [[Note#]]";
    expect(scanLinks(text)).toHaveLength(0);
    expect(scanLinks(text, true).map(link => [link.target, link.alias])).toEqual([
      ["Note", null], ["Folder/Note.md", "Alias"]
    ]);
  });
  it("marks individual block and heading links for native display", () => {
    const links = sourceLinks(";[[Note#^id]] [[Note#^id]] ;[[#Heading|Title]] ;[[#^same]]");
    expect(links.map(({ target, alias, nativeLabel }) => [target, alias, nativeLabel])).toEqual([
      ["Note#^id", null, true], ["Note#^id", null, false], ["#Heading", "Title", true], ["#^same", null, true]
    ]);
  });
  it("preserves escaped and ordinary semicolons and character references", () => {
    const links = sourceLinks("\\;[[Note#Heading]] ;;[[Note#Heading]] ; [[Note#Heading]] &amp;[[Note#Heading]] &#59;[[Note#Heading]] &#x3B;[[Note#Heading]]");
    expect(links.map(link => link.nativeLabel)).toEqual([false, false, false, false, false, false]);
  });
  it("excludes prefixed links inside examples and semicolons outside eligible links", () => {
    const links = sourceLinks('---\nexample: ";[[Note#^id]]"\n---\n`;[[Note#^id]]`\n\n```md\n;[[Note#^id]]\n```\n\n%% ;[[Note#^id]] %%\n\n;![[Note#^id]] ;[[Note]] ;[[Note#^id]]');
    expect(links.map(link => link.nativeLabel)).toEqual([true]);
  });
  it("ignores source examples in code, comments and frontmatter", () => {
    const text = '---\nexample: "[[Note#^id]]"\n---\n`[[Note#^id]]`\n\n```md\n[[Note#^id]]\n```\n\n%% [[Note#^id]] %%\n\n[[Note#^id]]';
    expect(sourceLinks(text)).toHaveLength(1);
  });
  it("ignores literal comment markers before real comments", () => {
    const text = '`%%` %% [[Note#^id|Hidden]] %% [[Note#^id]] %% [[Note#^id|Unclosed]]';
    expect(sourceLinks(text).map(link => link.alias)).toEqual([null]);
  });
  it("excludes heading links in source examples too", () => {
    const text = '---\nrelated: "[[Note#Heading]]"\n---\n`[[Note#Heading]]`\n\n```md\n[[Note#Heading]]\n```\n\n%% [[Note#Heading]] %%\n\n[[Note#Heading]]';
    expect(sourceLinks(text).map(link => link.target)).toEqual(["Note#Heading"]);
  });
});

describe("heading labels", () => {
  it("keeps numbering until trimming is requested and removes inline formatting", () => {
    expect(headingLabel("1.4 **Oakland**")).toBe("1.4 Oakland");
    expect(headingLabel("1. Oakland")).toBe("1. Oakland");
    expect(headingLabel("A [formatted](https://example.com) `heading`")).toBe("A formatted heading");
    expect(headingLabel("%% hidden %%")).toBeNull();
  });
  it.each(["1.4 Oakland", "1.4. Oakland", "1.4.2 Oakland", "1. Oakland", "1) Oakland", "1-4 Oakland", "1/4 Oakland", "1,4 Oakland"])("trims the outline prefix in %s", value => {
    expect(trimHeadingNumbers(value)).toBe("Oakland");
  });
  it.each(["Oakland", "2026 Plans", "1.4", "1.4Oakland", "Route 1.4"])("preserves %s", value => {
    expect(trimHeadingNumbers(value)).toBe(value);
  });
});
