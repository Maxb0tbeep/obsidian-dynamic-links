import { fromMarkdown } from "mdast-util-from-markdown";
import type { Nodes } from "mdast";

export interface BlockLink {
  from: number;
  to: number;
  target: string;
  alias: string | null;
}

export function parseBlockTarget(target: string): { path: string; id: string } | null {
  const match = /^(.*?)#\^([A-Za-z0-9-]+)$/.exec(target);
  return match ? { path: match[1], id: match[2] } : null;
}

function escapedAt(text: string, position: number): boolean {
  let count = 0;
  while (position > 0 && text[--position] === "\\") count++;
  return count % 2 === 1;
}

/** Scan the original bytes so explicit aliases, embeds and escaped links stay distinct. */
export function scanBlockLinks(text: string): BlockLink[] {
  const links: BlockLink[] = [];
  const pattern = /\[\[([^\]\r\n]+)]]/g;
  for (const match of text.matchAll(pattern)) {
    const from = match.index!;
    if (escapedAt(text, from)) continue;
    if (text[from - 1] === "!" && !escapedAt(text, from - 1)) continue;
    const pipe = match[1].indexOf("|");
    const target = pipe < 0 ? match[1] : match[1].slice(0, pipe);
    if (!parseBlockTarget(target)) continue;
    links.push({ from, to: from + match[0].length, target,
      alias: pipe < 0 ? null : match[1].slice(pipe + 1) });
  }
  return links;
}

/** Used for Reading view, where the source section may contain code examples. */
export function sourceBlockLinks(text: string): BlockLink[] {
  const excluded: [number, number][] = [];
  function visit(node: Nodes): void {
    if (["code", "inlineCode", "html"].includes(node.type)) {
      if (node.position) excluded.push([node.position.start.offset!, node.position.end.offset!]);
      return;
    }
    if ("children" in node) for (const child of node.children) visit(child as Nodes);
  }
  visit(fromMarkdown(text));
  const frontmatter = /^\uFEFF?---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$)/.exec(text);
  if (frontmatter) excluded.push([0, frontmatter[0].length]);
  for (const match of text.matchAll(/%%[\s\S]*?(?:%%|$)/g)) {
    // A literal %% inside a code span does not start an Obsidian comment.
    if (!excluded.some(([a, b]) => a <= match.index! && match.index! < b))
      excluded.push([match.index!, match.index! + match[0].length]);
  }
  return scanBlockLinks(text).filter(link => !excluded.some(([a, b]) => a < link.to && b > link.from));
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
    return node.children.map(child => textOf(child as Nodes)).join(separator);
  }
  return "";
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
  const label = children.map(child => textOf(child as Nodes)).join(" ").replace(/\s+/g, " ").trim();
  return label || null;
}
