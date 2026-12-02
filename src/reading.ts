import { App, MarkdownPostProcessorContext, MarkdownRenderChild } from "obsidian";
import { createSourceIcon, getLinkIcon, isSourceIcon } from "./icons";
import { LinkResolver } from "./resolver";
import type { DynamicLinksSettings } from "./settings";
import { parseLinkTarget, sourceLinks } from "./text";

type LinkRecord = { anchor: HTMLAnchorElement; target: string; original: Node[] };

export class ReadingLabels extends MarkdownRenderChild {
  private records: LinkRecord[] = [];
  private unsubscribe: (() => void) | undefined;
  private releaseOwnership: (() => void)[] = [];

  constructor(element: HTMLElement, private app: App, private ctx: MarkdownPostProcessorContext,
    private resolver: LinkResolver, private settings: DynamicLinksSettings,
    private release: () => void, private claim: (element: HTMLElement) => () => void) {
    super(element);
  }

  onload(): void {
    const queues = new Map<string, ReturnType<typeof sourceLinks>>();
    const anchors = Array.from(this.containerEl.querySelectorAll<HTMLAnchorElement>("a.internal-link"));
    for (const anchor of anchors) {
      if (anchor.closest(".internal-embed, code, pre")) continue;
      const target = anchor.getAttribute("data-href") ?? anchor.getAttribute("href") ?? "";
      if (!parseLinkTarget(target)) continue;
      this.releaseOwnership.push(this.claim(anchor));
      const info = this.ctx.getSectionInfo(anchor);
      let eligible = false;
      if (info) {
        const key = info.lineStart + ":" + info.lineEnd;
        let links = queues.get(key);
        if (!links) {
          const text = info.text.split("\n").slice(info.lineStart, info.lineEnd + 1).join("\n");
          links = sourceLinks(text);
          queues.set(key, links);
        }
        const index = links.findIndex(link => link.target === target);
        if (index >= 0) eligible = links.splice(index, 1)[0].alias === null;
      } else {
        // Some generated previews have no source section. Only replace an unmistakable default label.
        const text = anchor.textContent ?? "";
        eligible = text === target || text === target.replace("#", " > ") || text === target.replace("#", " › ");
      }
      if (eligible) this.records.push({ anchor, target,
        original: Array.from(anchor.childNodes).map(child => child.cloneNode(true)) });
    }
    this.unsubscribe = this.resolver.subscribe(() => this.refresh());
    this.refresh();
  }

  private refresh(): void {
    for (const record of this.records) {
      const label = this.resolver.getLabel(record.target, this.ctx.sourcePath);
      if (label) this.show(record, label);
      else this.restore(record);
    }
  }

  private show(record: LinkRecord, label: string): void {
    const icons = this.iconNodes(record);
    record.anchor.replaceChildren(...icons, record.anchor.ownerDocument.createTextNode(label));
    record.anchor.classList.add("dynamic-block-link");
  }

  private iconNodes(record: LinkRecord): Node[] {
    if (!this.settings.sourceIcons) return [];
    const icon = getLinkIcon(this.app, record.target, this.ctx.sourcePath);
    if (icon) return [createSourceIcon(record.anchor.ownerDocument, icon)];
    // Fall back to an icon Iconize already rendered if its API is unavailable.
    const current = Array.from(record.anchor.childNodes).filter(isSourceIcon);
    if (current.length) return current;
    return record.original.filter(isSourceIcon).map(node => node.cloneNode(true));
  }

  private restore(record: LinkRecord): void {
    if (!record.anchor.classList.contains("dynamic-block-link")) return;
    record.anchor.replaceChildren(...record.original.map(node => node.cloneNode(true)));
    record.anchor.classList.remove("dynamic-block-link");
  }

  onunload(): void {
    this.unsubscribe?.();
    for (const record of this.records) this.restore(record);
    for (const release of this.releaseOwnership) release();
    this.releaseOwnership = [];
    this.records = [];
    this.release();
  }
}
