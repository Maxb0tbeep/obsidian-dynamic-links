import { MarkdownView, Plugin } from "obsidian";
import { linkExtension } from "./editor";
import { ReadingLabels } from "./reading";
import { LinkResolver } from "./resolver";
import { InterfaceLabels } from "./interface";
import { DEFAULT_SETTINGS, DynamicLinksSettings, loadSettings } from "./settings";
import { DynamicLinksSettingTab } from "./settings-tab";

export default class DynamicLinks extends Plugin {
  settings: DynamicLinksSettings = { ...DEFAULT_SETTINGS };
  private resolver!: LinkResolver;
  private reading = new Set<ReadingLabels>();
  private interfaceLabels!: InterfaceLabels;

  async onload(): Promise<void> {
    this.settings = loadSettings(await this.loadData());
    this.resolver = new LinkResolver(this.app, this.settings);
    this.addSettingTab(new DynamicLinksSettingTab(this.app, this));
    this.interfaceLabels = new InterfaceLabels(this.app, this.resolver);
    this.registerEditorExtension(linkExtension(this.app, this.resolver, this.settings));
    // Run after default-order post processors so Iconize's own link icon is already rendered.
    this.registerMarkdownPostProcessor((element, ctx) => {
      const child = new ReadingLabels(element, this.app, ctx, this.resolver, this.settings,
        () => this.reading.delete(child), anchor => this.interfaceLabels.claim(anchor));
      this.reading.add(child);
      ctx.addChild(child);
    }, 100);
    this.registerEvent(this.app.metadataCache.on("changed", (file, text, cache) => this.resolver.accept(file, text, cache)));
    this.registerEvent(this.app.metadataCache.on("resolved", () => this.resolver.notify()));
    this.registerEvent(this.app.vault.on("delete", () => this.resolver.invalidate()));
    this.registerEvent(this.app.vault.on("rename", () => this.resolver.invalidate()));
    this.registerHoverLinkSource("dynamic-links", { display: "Dynamic Links", defaultMod: true });
    this.addCommand({ id: "refresh", name: "Refresh link labels", callback: () => this.resolver.invalidate() });
    this.registerEvent(this.app.workspace.on("layout-change", () => this.interfaceLabels.scanWindows()));
    this.app.workspace.onLayoutReady(() => {
      for (const { view } of this.app.workspace.getLeavesOfType("markdown")) {
        if (view instanceof MarkdownView && view.getMode() === "preview") view.previewMode.rerender(true);
      }
      this.interfaceLabels.scanWindows();
      this.resolver.notify();
    });
  }

  async updateSetting(key: keyof DynamicLinksSettings, value: boolean): Promise<void> {
    this.settings[key] = value;
    this.resolver.notify();
    await this.saveData(this.settings);
  }

  onunload(): void {
    this.interfaceLabels.destroy();
    for (const child of this.reading) child.unload();
    this.reading.clear();
    this.resolver.destroy();
  }
}
