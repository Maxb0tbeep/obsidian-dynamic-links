import { fromMarkdown } from "mdast-util-from-markdown";
import type { Nodes } from "mdast";

export interface InternalLink {
  from: number;
  to: number;
  target: string;
  alias: string | null;
  nativeLabel: boolean;
}

export type LinkTarget = { path: string } & (
  { type: "block"; id: string } | { type: "heading"; subpath: string }
);

export function parseLinkTarget(target: string): LinkTarget | null {
  const hash = target.indexOf("#");
  if (hash < 0) return null;
  const path = target.slice(0, hash);
  const fragment = target.slice(hash + 1);
  if (fragment.startsWith("^")) {
    const id = fragment.slice(1);
    return /^[A-Za-z0-9-]+$/.test(id) ? { path, type: "block", id } : null;
  }
  return fragment.trim() ? { path, type: "heading", subpath: "#" + fragment } : null;
}

function escapedAt(text: string, position: number): boolean {
  let count = 0;
  while (position > 0 && text[--position] === "\\") count++;
  return count % 2 === 1;
}

function hasNativeLabelPrefix(text: string, from: number): boolean {
  if (text[from - 1] !== ";" || text[from - 2] === ";" || escapedAt(text, from - 1)) return false;
  // A character reference can end immediately before a link.
  const before = text.slice(Math.max(0, from - 34), from);
  return !/&(?:[a-z][a-z0-9]{1,31}|#\d{1,7}|#x[\da-f]{1,6});$/i.test(before);
}

/** Scan the original source so aliases, prefixes, embeds and escaped links stay distinct. */
export function scanLinks(text: string, includeFiles = false): InternalLink[] {
  const links: InternalLink[] = [];
  const pattern = /\[\[([^\]\r\n]+)]]/g;
  for (const match of text.matchAll(pattern)) {
    const from = match.index;
    if (escapedAt(text, from)) continue;
    if (text[from - 1] === "!" && !escapedAt(text, from - 1)) continue;
    const pipe = match[1].indexOf("|");
    const target = pipe < 0 ? match[1] : match[1].slice(0, pipe);
    if (!parseLinkTarget(target) && !(includeFiles && target.trim() && !target.includes("#"))) continue;
    links.push({ from, to: from + match[0].length, target,
      alias: pipe < 0 ? null : match[1].slice(pipe + 1), nativeLabel: hasNativeLabelPrefix(text, from) });
  }
  return links;
}

/** Used for Reading view, where the source section may contain code examples. */
export function sourceLinks(text: string): InternalLink[] {
  const excluded: [number, number][] = [];
  function visit(node: Nodes): void {
    if (["code", "inlineCode", "html"].includes(node.type)) {
      if (node.position) excluded.push([node.position.start.offset!, node.position.end.offset!]);
      return;
    }
    if ("children" in node) for (const child of node.children) visit(child);
  }
  visit(fromMarkdown(text));
  const frontmatter = /^\uFEFF?---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$)/.exec(text);
  if (frontmatter) excluded.push([0, frontmatter[0].length]);
  let commentStart: number | undefined;
  for (const { index } of text.matchAll(/%%/g)) {
    if (commentStart !== undefined) {
      excluded.push([commentStart, index + 2]);
      commentStart = undefined;
    } else if (!excluded.some(([start, end]) => start <= index && index < end)) {
      commentStart = index;
    }
  }
  if (commentStart !== undefined) excluded.push([commentStart, text.length]);
  return scanLinks(text).filter(link => !excluded.some(([a, b]) => a < link.to && b > link.from));
}

function textOf(node: Nodes): string {
  if (node.type === "text") {
    return node.value
      .replace(/%%[\s\S]*?%%/g, "")
      .replace(/!?\[\[([^\]|]+)(?:\|([^\]]*))?]]/g, (_all, target: string, alias?: string) => alias ?? target);
  }
  if (node.type === "inlineCode" || node.type === "code") return node.value;
  if (node.type === "image" || node.type === "imageReference") return node.alt ?? "";
  if (node.type === "break") return " ";
  if ("children" in node) {
    const separator = ["root", "list", "listItem", "blockquote"].includes(node.type) ? " " : "";
    return node.children.map(child => textOf(child)).join(separator);
  }
  return "";
}

export function headingLabel(heading: string): string | null {
  return textOf(fromMarkdown("# " + heading)).replace(/\s+/g, " ").trim() || null;
}

/** Trim outline prefixes, retaining bare years and headings consisting only of numbers. */
export function trimHeadingNumbers(label: string): string {
  return label.replace(/^(?:\d+(?:[.\-/,]\d+)+[.)]?|\d+[.)])\s+(?=\S)/, "");
}

/** A link label is plain text; never render source HTML or nested embeds here. */
export function blockLabel(raw: string, id: string): string | null {
  const marker = new RegExp("(?:^|[\\t ])\\^" + id + "[\\t ]*$", "m");
  if (!marker.test(raw)) return null; // Ignore stale cache offsets instead of showing another block.
  const source = raw.replace(marker, "")
    .replace(/^(\s*(?:[-+*]|\d+[.)])\s+)\[[ xX]]\s+/gm, "$1");
  const tree = fromMarkdown(source);
  const first = tree.children[0];
  // Obsidian includes children in a list item's block range. Label only the item itself.
  const node = first?.type === "list" ? first.children[0] : tree;
  const children = node && "children" in node
    ? node.children.filter(child => child.type !== "list") : [];
  const label = children.map(child => textOf(child)).join(" ").replace(/\s+/g, " ").trim();
  return label || null;
}
