import { App, TFile, View } from "obsidian";
import { LinkResolver } from "./resolver";
import { parseLinkTarget } from "./text";

type LinkRecord = { target: string; original: Node[]; text: Text; label: string };
const selector = ".internal-link[data-href]";

/** Core properties, Bases cells and other rendered link chips do not run Markdown post-processors. */
export class InterfaceLabels {
  private records = new Map<HTMLElement, LinkRecord>();
  private observers = new Map<Document, MutationObserver>();
  private markdownLinks = new WeakSet<HTMLElement>();
  private pending = new Set<HTMLElement>();
  private timer: number | undefined;
  private unsubscribe: () => void;
  private stopped = false;

  constructor(private app: App, private resolver: LinkResolver) {
    this.unsubscribe = resolver.subscribe(() => {
      this.scanWindows();
      // Metadata may arrive after a new property's DOM was first drawn.
      for (const doc of this.observers.keys()) this.collect(doc.body);
      for (const element of this.records.keys()) this.pending.add(element);
      this.schedule();
    });
  }

  /** Source-aware Markdown processing owns aliases; the generic fallback must not override it. */
  claim(element: HTMLElement): () => void {
    this.markdownLinks.add(element);
    const record = this.records.get(element);
    if (record) this.restore(element, record);
    return () => this.markdownLinks.delete(element);
  }

  scanWindows(): void {
    if (this.stopped) return;
    for (const [doc, observer] of this.observers) {
      if (doc.defaultView?.closed) {
        observer.disconnect();
        this.observers.delete(doc);
        this.schedule(true);
      }
    }
    this.observe(document);
    this.app.workspace.iterateAllLeaves(leaf => this.observe(leaf.view.containerEl.ownerDocument));
  }

  observe(doc: Document): void {
    if (this.stopped || this.observers.has(doc) || !doc.body) return;
    const win = doc.defaultView;
    if (!win) return;
    const observer = new win.MutationObserver(mutations => {
      let removed = false;
      for (const mutation of mutations) {
        const parent = mutation.target.nodeType === 1 ? mutation.target as HTMLElement : mutation.target.parentElement;
        const link = parent?.closest<HTMLElement>(selector);
        if (link) this.pending.add(link);
        for (const node of Array.from(mutation.addedNodes)) {
          if (node.nodeType === 1) this.collect(node as HTMLElement);
        }
        if (mutation.removedNodes.length) removed = true;
        if (mutation.type === "attributes" && parent && this.records.has(parent)) this.pending.add(parent);
      }
      this.schedule(removed);
    });
    observer.observe(doc.body, { subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ["data-href"] });
    this.observers.set(doc, observer);
    this.collect(doc.body);
    this.schedule();
  }

  private collect(root: HTMLElement): void {
    if (root.matches(selector)) this.pending.add(root);
    for (const element of root.querySelectorAll<HTMLElement>(selector)) this.pending.add(element);
  }

  private schedule(removed = false): void {
    if (this.stopped || this.timer || (!this.pending.size && !(removed && this.records.size))) return;
    this.timer = window.setTimeout(() => {
      this.timer = undefined;
      const pending = [...this.pending];
      this.pending.clear();
      for (const [element, record] of this.records) {
        if (!element.isConnected || element.ownerDocument.defaultView?.closed) {
          // Cached property panels can later be reattached; give core back its native label.
          this.restore(element, record);
        }
      }
      for (const element of pending) this.update(element);
    }, 50);
  }

  private sourcePath(element: HTMLElement): string {
    let path = "";
    this.app.workspace.iterateAllLeaves(leaf => {
      if (leaf.view.containerEl.contains(element)) {
        const fileView = leaf.view as View & { file?: TFile | null };
        const state = leaf.view.getState();
        path = fileView.file?.path ?? (typeof state.file === "string" ? state.file : "");
      }
    });
    // Embedded note properties resolve relative paths against the embedded file.
    const embed = element.closest<HTMLElement>(".markdown-embed[src]");
    const embeddedTarget = embed?.getAttribute("src")?.split("#")[0];
    if (embeddedTarget) path = this.app.metadataCache.getFirstLinkpathDest(embeddedTarget, path)?.path ?? path;
    return path;
  }

  private unaliasedProperty(element: HTMLElement, target: string, sourcePath: string): boolean | null {
    const property = element.closest<HTMLElement>(".metadata-property[data-property-key]");
    if (!property) return null;
    const key = property.getAttribute("data-property-key");
    const file = this.app.vault.getAbstractFileByPath(sourcePath);
    if (!key || !(file instanceof TFile)) return false;
    const value: unknown = this.app.metadataCache.getFileCache(file)?.frontmatter?.[key];
    const pill = element.closest(".multi-select-pill");
    const index = pill ? Array.from(property.querySelectorAll(".multi-select-pill")).indexOf(pill) : -1;
    const raw: unknown = index >= 0 && Array.isArray(value) ? value[index] : value;
    return typeof raw === "string" && raw === "[[" + target + "]]";
  }

  private update(element: HTMLElement): void {
    if (!element.isConnected || element.ownerDocument.defaultView?.closed) return;
    let record = this.records.get(element);
    // CodeMirror owns its DOM. Markdown sections have their own source-aware renderer.
    if (this.markdownLinks.has(element) || element.closest(".cm-content, [contenteditable=true], code, pre")) {
      if (record) this.restore(element, record);
      return;
    }
    if (record && !this.isRendered(element, record)) {
      this.restore(element, record);
      record = undefined;
    }
    const target = element.getAttribute("data-href") ?? "";
    if (!parseLinkTarget(target)) return;
    const sourcePath = this.sourcePath(element);
    const property = this.unaliasedProperty(element, target, sourcePath);
    if (property === false) {
      if (record) this.restore(element, record);
      return;
    }
    if (!record && property === null) {
      const text = element.textContent ?? "";
      const isDefault = text === target || text === target.replace("#", " > ") || text === target.replace("#", " › ");
      if (!isDefault) return;
    }
    const label = this.resolver.getLabel(target, sourcePath);
    if (!label) {
      if (record) this.restore(element, record);
      return;
    }
    if (record) {
      if (record.label !== label) {
        record.label = label;
        record.text.data = label;
      }
      return;
    }
    const text = element.ownerDocument.createTextNode(label);
    this.records.set(element, { target, original: Array.from(element.childNodes), text, label });
    element.replaceChildren(text);
    element.classList.add("dynamic-block-link");
  }

  private isRendered(element: HTMLElement, record: LinkRecord): boolean {
    return element.getAttribute("data-href") === record.target && element.childNodes.length === 1 &&
      element.firstChild === record.text && record.text.data === record.label;
  }

  private restore(element: HTMLElement, record: LinkRecord): void {
    if (this.isRendered(element, record)) element.replaceChildren(...record.original);
    element.classList.remove("dynamic-block-link");
    this.records.delete(element);
  }

  destroy(): void {
    this.stopped = true;
    this.unsubscribe();
    if (this.timer) window.clearTimeout(this.timer);
    for (const observer of this.observers.values()) observer.disconnect();
    for (const [element, record] of this.records) this.restore(element, record);
    this.observers.clear();
    this.pending.clear();
  }
}
