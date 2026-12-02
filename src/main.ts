import { Plugin } from "obsidian";
import { blockLinkExtension } from "./editor";
import { ReadingLabels } from "./reading";
import { BlockResolver } from "./resolver";
import { InterfaceLabels } from "./interface";

export default class DynamicLinks extends Plugin {
  private resolver!: BlockResolver;
  private reading = new Set<ReadingLabels>();
  private interfaceLabels!: InterfaceLabels;

  onload(): void {
    this.resolver = new BlockResolver(this.app);
    this.interfaceLabels = new InterfaceLabels(this.app, this.resolver);
    this.registerEditorExtension(blockLinkExtension(this.app, this.resolver));
    this.registerMarkdownPostProcessor((element, ctx) => {
      const child = new ReadingLabels(element, ctx, this.resolver, () => this.reading.delete(child),
        anchor => this.interfaceLabels.claim(anchor));
      this.reading.add(child);
      ctx.addChild(child);
    });
    this.registerEvent(this.app.metadataCache.on("changed", (file, text, cache) => this.resolver.accept(file, text, cache)));
    this.registerEvent(this.app.metadataCache.on("resolved", () => this.resolver.notify()));
    this.registerEvent(this.app.vault.on("delete", () => this.resolver.invalidate()));
    this.registerEvent(this.app.vault.on("rename", () => this.resolver.invalidate()));
    this.registerHoverLinkSource("dynamic-links", { display: "Dynamic Links", defaultMod: true });
    this.addCommand({ id: "refresh", name: "Refresh block link labels", callback: () => this.resolver.invalidate() });
    this.registerEvent(this.app.workspace.on("layout-change", () => this.interfaceLabels.scanWindows()));
    this.app.workspace.onLayoutReady(() => {
      this.interfaceLabels.scanWindows();
      this.resolver.notify();
    });
  }

  onunload(): void {
    this.interfaceLabels.destroy();
    for (const child of this.reading) child.unload();
    this.reading.clear();
    this.resolver.destroy();
  }
}
