import { App, TFile, View } from "obsidian";
import { BlockResolver } from "./resolver";
import { parseBlockTarget } from "./text";

type Record = { target: string; sourcePath: string; original: Node[]; shown: string | null };
const selector = ".internal-link[data-href]";

/** Core properties, Bases cells and other rendered link chips do not run Markdown post-processors. */
export class InterfaceLabels {
  private records = new Map<HTMLElement, Record>();
  private observers = new Map<Document, MutationObserver>();
  private markdownLinks = new WeakSet<HTMLElement>();
  private pending = new Set<HTMLElement>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private unsubscribe: () => void;
  private stopped = false;

  constructor(private app: App, private resolver: BlockResolver) {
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
    if (record) {
      if (record.shown !== null && element.textContent === record.shown && element.getAttribute("data-href") === record.target) {
        element.replaceChildren(...record.original.map(node => node.cloneNode(true)));
        element.classList.remove("dynamic-block-link");
      }
      this.records.delete(element);
    }
    return () => this.markdownLinks.delete(element);
  }

  scanWindows(): void {
    for (const [doc, observer] of this.observers) {
      if (doc.defaultView?.closed) {
        observer.disconnect();
        this.observers.delete(doc);
      }
    }
    this.observe(document);
    this.app.workspace.iterateAllLeaves(leaf => this.observe(leaf.view.containerEl.ownerDocument));
  }

  observe(doc: Document): void {
    if (this.stopped || this.observers.has(doc) || !doc.body) return;
    const win = doc.defaultView;
    if (!win) return;
    const observer = new (win as Window & typeof globalThis).MutationObserver(mutations => {
      for (const mutation of mutations) {
        const parent = mutation.target.nodeType === 1 ? mutation.target as HTMLElement : mutation.target.parentElement;
        const link = parent?.closest<HTMLElement>(selector);
        if (link) this.pending.add(link);
        for (const node of Array.from(mutation.addedNodes)) {
          if (node.nodeType === 1) this.collect(node as HTMLElement);
        }
        if (mutation.type === "attributes" && parent) this.collect(parent);
      }
      this.schedule();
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

  private schedule(): void {
    if (this.stopped || this.timer || !this.pending.size) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const pending = [...this.pending];
      this.pending.clear();
      for (const [element, record] of this.records) {
        if (!element.isConnected) {
          // Cached property panels can later be reattached; give core back its native label.
          if (record.shown !== null && element.textContent === record.shown && element.getAttribute("data-href") === record.target) {
            element.replaceChildren(...record.original.map(node => node.cloneNode(true)));
            element.classList.remove("dynamic-block-link");
          }
          this.records.delete(element);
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
    if (!element.isConnected) return;
    // CodeMirror owns its DOM. Markdown sections have their own source-aware renderer.
    if (element.closest(".cm-content, [contenteditable=true], code, pre")) return;
    if (this.markdownLinks.has(element)) return;
    const target = element.getAttribute("data-href") ?? "";
    let record = this.records.get(element);
    if (!parseBlockTarget(target)) {
      // A property chip may be reused when a block link is changed into a heading link.
      if (record) {
        element.classList.remove("dynamic-block-link");
        this.records.delete(element);
      }
      return;
    }
    if (record && (record.target !== target || (record.shown !== null && element.textContent !== record.shown))) {
      // Core Obsidian reused the chip or supplied a new alias; capture its new native display.
      element.classList.remove("dynamic-block-link");
      this.records.delete(element);
      record = undefined;
    }
    const sourcePath = this.sourcePath(element);
    const property = this.unaliasedProperty(element, target, sourcePath);
    if (property === false) {
      element.classList.remove("dynamic-block-link");
      this.records.delete(element);
      return;
    }
    if (!record) {
      const text = element.textContent ?? "";
      const isDefault = text === target || text === target.replace("#", " > ") || text === target.replace("#", " › ");
      if (property === null && !isDefault) return;
      record = { target, sourcePath, original: Array.from(element.childNodes).map(node => node.cloneNode(true)), shown: null };
      this.records.set(element, record);
    }
    record.sourcePath = sourcePath;
    const label = this.resolver.getLabel(target, record.sourcePath);
    if (label) {
      if (element.textContent !== label) element.textContent = label;
      element.classList.add("dynamic-block-link");
      record.shown = label;
    } else if (record.shown !== null) {
      element.replaceChildren(...record.original.map(node => node.cloneNode(true)));
      element.classList.remove("dynamic-block-link");
      record.shown = null;
    }
  }

  destroy(): void {
    this.stopped = true;
    this.unsubscribe();
    if (this.timer) clearTimeout(this.timer);
    for (const observer of this.observers.values()) observer.disconnect();
    for (const [element, record] of this.records) {
      if (record.shown === null || element.textContent !== record.shown || element.getAttribute("data-href") !== record.target) continue;
      element.replaceChildren(...record.original.map(node => node.cloneNode(true)));
      element.classList.remove("dynamic-block-link");
    }
    this.records.clear();
    this.observers.clear();
    this.pending.clear();
  }
}
