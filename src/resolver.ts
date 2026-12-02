import { App, CachedMetadata, resolveSubpath, TFile } from "obsidian";
import { blockLabel, headingLabel, parseLinkTarget, trimHeadingNumbers } from "./text";
import type { DynamicLinksSettings } from "./settings";

type Entry = { blocks: Map<string, string>; headings: Map<string, string>; cache?: CachedMetadata };

/** Lazily reads Markdown files referenced by links with dynamic labels. */
export class LinkResolver {
  private entries = new Map<string, Entry>();
  private listeners = new Set<() => void>();
  private timer: number | undefined;
  private stopped = false;

  constructor(private app: App, private settings: DynamicLinksSettings) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify(): void {
    if (this.stopped || this.timer) return;
    this.timer = window.setTimeout(() => {
      this.timer = undefined;
      for (const listener of this.listeners) listener();
    }, 80);
  }

  accept(file: TFile, text: string, cache: CachedMetadata): void {
    if (!this.entries.has(file.path)) return;
    this.entries.set(file.path, this.labels(text, cache));
    this.notify();
  }

  invalidate(): void {
    this.entries.clear();
    this.notify();
  }

  getLabel(target: string, sourcePath: string): string | null {
    const parsed = parseLinkTarget(target);
    if (!parsed) return null;
    if (parsed.type === "block" ? !this.settings.blockLinks : !this.settings.headingLinks) return null;
    const file = parsed.path
      ? this.app.metadataCache.getFirstLinkpathDest(parsed.path, sourcePath)
      : this.app.vault.getAbstractFileByPath(sourcePath);
    if (!(file instanceof TFile) || file.extension !== "md") return null;
    let entry = this.entries.get(file.path);
    if (!entry) {
      entry = { blocks: new Map(), headings: new Map() };
      this.entries.set(file.path, entry);
      const requestedEntry = entry;
      void this.app.vault.cachedRead(file).then(text => {
        // A newer metadata event or invalidation wins over an older asynchronous read.
        if (this.stopped || this.entries.get(file.path) !== requestedEntry) return;
        const cache = this.app.metadataCache.getFileCache(file);
        if (cache) this.entries.set(file.path, this.labels(text, cache));
        this.notify();
      }).catch(() => {
        // Deleted, unreadable or unresolved sources retain their original link display.
      });
    }
    if (parsed.type === "block") return entry.blocks.get(parsed.id) ?? null;
    if (!entry.cache) return null;
    const result = resolveSubpath(entry.cache, parsed.subpath);
    if (result?.type !== "heading") return null;
    const label = entry.headings.get(result.current.heading);
    return label ? (this.settings.trimHeadingNumbers ? trimHeadingNumbers(label) : label) : null;
  }

  private labels(text: string, cache: CachedMetadata): Entry {
    const blocks = new Map<string, string>();
    for (const [id, block] of Object.entries(cache.blocks ?? {})) {
      let raw = text.slice(block.position.start.offset, block.position.end.offset);
      // For a separate-line ID, Obsidian's block range ends before the ID itself.
      const followingMarker = new RegExp("^\\s*\\^" + id + "(?=\\s|$)").exec(text.slice(block.position.end.offset));
      if (followingMarker) raw += "\n" + followingMarker[0].trim();
      const label = blockLabel(raw, id);
      if (label) blocks.set(id, label);
    }
    const headings = new Map<string, string>();
    for (const heading of cache.headings ?? []) {
      const label = headingLabel(heading.heading);
      if (label) headings.set(heading.heading, label);
    }
    return { blocks, headings, cache };
  }

  destroy(): void {
    this.stopped = true;
    if (this.timer) window.clearTimeout(this.timer);
    this.listeners.clear();
    this.entries.clear();
  }
}
