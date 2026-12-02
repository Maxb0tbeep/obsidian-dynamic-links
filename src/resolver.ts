import { App, CachedMetadata, TFile } from "obsidian";
import { blockLabel, parseBlockTarget } from "./text";

type Entry = { labels: Map<string, string> };

/** Lazily reads only the Markdown files whose blocks are displayed. Never writes vault files. */
export class BlockResolver {
  private entries = new Map<string, Entry>();
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;

  constructor(private app: App) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify(): void {
    if (this.stopped || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      for (const listener of this.listeners) listener();
    }, 80);
  }

  accept(file: TFile, text: string, cache: CachedMetadata): void {
    if (!this.entries.has(file.path)) return;
    this.entries.set(file.path, { labels: this.labels(text, cache) });
    this.notify();
  }

  invalidate(): void {
    this.entries.clear();
    this.notify();
  }

  getLabel(target: string, sourcePath: string): string | null {
    const parsed = parseBlockTarget(target);
    if (!parsed) return null;
    const file = parsed.path
      ? this.app.metadataCache.getFirstLinkpathDest(parsed.path, sourcePath)
      : this.app.vault.getAbstractFileByPath(sourcePath);
    if (!(file instanceof TFile) || file.extension !== "md") return null;
    let entry = this.entries.get(file.path);
    if (!entry) {
      entry = { labels: new Map() };
      this.entries.set(file.path, entry);
      const requestedEntry = entry;
      void this.app.vault.cachedRead(file).then(text => {
        // A newer metadata event or invalidation wins over an older asynchronous read.
        if (this.stopped || this.entries.get(file.path) !== requestedEntry) return;
        const cache = this.app.metadataCache.getFileCache(file);
        if (cache) requestedEntry.labels = this.labels(text, cache);
        this.notify();
      }).catch(() => {
        // Deleted, unreadable or unresolved sources retain their original link display.
      });
    }
    return entry.labels.get(parsed.id) ?? null;
  }

  private labels(text: string, cache: CachedMetadata): Map<string, string> {
    const labels = new Map<string, string>();
    for (const [id, block] of Object.entries(cache.blocks ?? {})) {
      let raw = text.slice(block.position.start.offset, block.position.end.offset);
      // For a separate-line ID, Obsidian's block range ends before the ID itself.
      const followingMarker = new RegExp("^\\s*\\^" + id + "(?=\\s|$)").exec(text.slice(block.position.end.offset));
      if (followingMarker) raw += "\n" + followingMarker[0].trim();
      const label = blockLabel(raw, id);
      if (label) labels.set(id, label);
    }
    return labels;
  }

  destroy(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.listeners.clear();
    this.entries.clear();
  }
}
