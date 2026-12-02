import { App, PluginSettingTab, Setting } from "obsidian";
import type { SettingDefinitionItem } from "obsidian";
import type DynamicLinks from "./main";
import type { DynamicLinksSettings } from "./settings";

const toggles = [
  { key: "blockLinks", name: "Block Links", desc: "Show the source block text for links to block IDs." },
  { key: "headingLinks", name: "Heading Links", desc: "Show only the heading title for links to headings." },
  { key: "trimHeadingNumbers", name: "Trim Heading Numbers", desc: "Remove leading outline numbers, such as 1.4, from heading link labels. Applies when Heading Links is on." },
  { key: "sourceIcons", name: "Source File Icons", desc: "Keep the source note's Iconize icon to the left of dynamic links. Requires the Iconize plugin with icons in links enabled." }
] as const;

export class DynamicLinksSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: DynamicLinks) {
    super(app, plugin);
  }

  getSettingDefinitions(): SettingDefinitionItem<keyof DynamicLinksSettings>[] {
    return toggles.map(({ key, name, desc }) => ({ name, desc, control: { type: "toggle", key } }));
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    const setting = toggles.find(toggle => toggle.key === key);
    if (setting && typeof value === "boolean") await this.plugin.updateSetting(setting.key, value);
  }

  // Keep the settings tab compatible with the declared minimum Obsidian version.
  display(): void {
    this.containerEl.empty();
    for (const { key, name, desc } of toggles) {
      new Setting(this.containerEl).setName(name).setDesc(desc).addToggle(control => {
        control.setValue(this.plugin.settings[key]).onChange(async value => {
          await this.plugin.updateSetting(key, value);
        });
      });
    }
  }
}
