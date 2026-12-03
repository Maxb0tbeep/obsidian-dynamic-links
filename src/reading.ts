import { App, MarkdownPostProcessorContext, MarkdownRenderChild } from "obsidian";
import { createSourceIcon, getLinkIcon, isSourceIcon } from "./icons";
import { LinkResolver } from "./resolver";
import type { DynamicLinksSettings } from "./settings";
import { parseLinkTarget, sourceLinks } from "./text";

type NativeLinkRecord = {
  anchor: HTMLAnchorElement;
  target: string;
  icon?: { key: string; element: HTMLElement };
};

type LinkRecord = NativeLinkRecord & {
  original: Node[];
  label?: Text;
};

export class ReadingLabels extends MarkdownRenderChild {
  private records: LinkRecord[] = [];
  private nativeLinks: NativeLinkRecord[] = [];
  private restorePrefixes: (() => void)[] = [];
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
        if (index >= 0) {
          const link = links[index];
          if (link.nativeLabel) {
            if (this.hidePrefix(anchor)) {
              links.splice(index, 1);
              this.nativeLinks.push({ anchor, target });
            }
            continue;
          }
          links.splice(index, 1);
          eligible = link.alias === null;
          if (!eligible) this.nativeLinks.push({ anchor, target });
        }
      } else {
        // Some generated previews have no source section. Only replace an unmistakable default label.
        const text = anchor.textContent ?? "";
        eligible = text === target || text === target.replace("#", " > ") || text === target.replace("#", " › ");
      }
      if (eligible) this.records.push({ anchor, target,
        original: Array.from(anchor.childNodes) });
    }
    this.unsubscribe = this.resolver.subscribe(() => this.refresh());
    this.refresh();
  }

  private hidePrefix(anchor: HTMLAnchorElement): boolean {
    const prefix = anchor.previousSibling;
    if (!prefix || prefix.nodeType !== Node.TEXT_NODE) return false;
    const text = prefix as Text;
    if (!text.data.endsWith(";")) return false;
    const remaining = text.data.slice(0, -1);
    text.data = remaining;
    this.restorePrefixes.push(() => {
      if (anchor.previousSibling === text && text.data === remaining) text.appendData(";");
    });
    return true;
  }

  private refresh(): void {
    for (const record of this.nativeLinks) this.refreshNativeIcon(record);
    for (const record of this.records) {
      const label = this.resolver.getLabel(record.target, this.ctx.sourcePath);
      if (label) this.show(record, label);
      else this.restore(record);
    }
  }

  private refreshNativeIcon(record: NativeLinkRecord): void {
    const { anchor } = record;
    const existing = Array.from(anchor.children).some(node => node !== record.icon?.element && isSourceIcon(node));
    // Iconize can skip links with subpaths in Reading view. Supply the icon without replacing the label.
    const icon = this.settings.sourceIcons && !existing ? getLinkIcon(this.app, record.target, this.ctx.sourcePath) : null;
    if (icon && record.icon?.key === icon.key && record.icon.element.parentElement === anchor) return;
    record.icon?.element.remove();
    record.icon = undefined;
    if (icon) {
      const element = createSourceIcon(anchor.ownerDocument, icon);
      anchor.prepend(element);
      record.icon = { key: icon.key, element };
    }
  }

  private show(record: LinkRecord, label: string): void {
    const { anchor } = record;
    const icon = this.settings.sourceIcons ? getLinkIcon(this.app, record.target, this.ctx.sourcePath) : null;
    if (!icon) record.icon = undefined;
    else if (record.icon?.key !== icon.key) {
      record.icon = { key: icon.key, element: createSourceIcon(anchor.ownerDocument, icon) };
    }
    // Older Iconize versions may already have inserted a native icon.
    const nodes = record.icon ? [record.icon.element] : icon === undefined ? record.original.filter(isSourceIcon) : [];
    const text = record.label ??= anchor.ownerDocument.createTextNode(label);
    if (text.data !== label) text.data = label;
    const content = [...nodes, text];
    if (anchor.childNodes.length !== content.length || content.some((node, i) => node !== anchor.childNodes[i])) {
      anchor.replaceChildren(...content);
    }
    anchor.classList.add("dynamic-block-link");
  }

  private restore(record: LinkRecord): void {
    if (!record.label) return;
    record.anchor.replaceChildren(...record.original);
    record.anchor.classList.remove("dynamic-block-link");
    record.label = undefined;
    record.icon = undefined;
  }

  onunload(): void {
    this.unsubscribe?.();
    for (const record of this.records) this.restore(record);
    for (const record of this.nativeLinks) record.icon?.element.remove();
    for (const restore of this.restorePrefixes) restore();
    for (const release of this.releaseOwnership) release();
    this.restorePrefixes = [];
    this.releaseOwnership = [];
    this.records = [];
    this.nativeLinks = [];
    this.release();
  }
}
