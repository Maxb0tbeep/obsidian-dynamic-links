import { sanitizeHTMLToDom, type App } from "obsidian";
import { parseLinkTarget } from "./text";

/** The parts of Iconize's public API this plugin uses. Everything is optional. */
type IconValue = { prefix?: string; name?: string; svgElement?: string } | string | null;

interface IconizeApi {
  getIconByPath?(path: string): IconValue;
  getIconByName?(iconNameWithPrefix: string): IconValue;
}

interface IconizeSettings {
  iconsInLinksEnabled?: boolean;
  iconColor?: string | null;
}

interface IconizePlugin {
  api?: IconizeApi;
  getSettings?(): IconizeSettings;
  getIconColor?(path: string): string | null | undefined;
  getIconNameFromPath?(path: string): string | undefined;
}

export interface SourceIcon {
  key: string;
  name: string;
  svg: string | null;
  emoji: string | null;
  color: string | null;
}

const ICONIZE_PLUGIN_ID = "obsidian-icon-folder";

function getIconize(app: App): IconizePlugin | null {
  const plugins = (app as App & { plugins?: { plugins?: Record<string, unknown> } }).plugins?.plugins;
  const plugin = plugins?.[ICONIZE_PLUGIN_ID];
  return plugin && typeof plugin === "object" ? plugin : null;
}

/** Return undefined if an enabled Iconize may have rendered an icon we cannot look up. */
function getSourceIcon(app: App, path: string): SourceIcon | null | undefined {
  const plugin = getIconize(app);
  if (!plugin) return null;

  let settings: IconizeSettings | undefined;
  try {
    settings = plugin.getSettings?.();
  } catch {
    return undefined;
  }
  // Match Iconize's own link rendering, including its "icons in links" preference.
  if (settings?.iconsInLinksEnabled === false) return null;

  const api = plugin.api;
  if (!api) return undefined;
  let value: IconValue = null;
  try {
    if (typeof api.getIconByPath === "function") {
      value = api.getIconByPath(path);
    } else if (typeof api.getIconByName === "function" && typeof plugin.getIconNameFromPath === "function") {
      // Iconize 2.14.x exposes the icon name and lookup separately.
      const name = plugin.getIconNameFromPath(path);
      if (name) value = api.getIconByName(name);
    } else {
      return undefined;
    }
  } catch {
    return undefined;
  }
  if (!value) return null;

  let color: string | null | undefined;
  try {
    color = plugin.getIconColor?.(path) ?? settings?.iconColor;
  } catch {
    color = undefined;
  }

  if (typeof value === "string") {
    return { key: value + "|" + (color ?? ""), name: value, svg: null, emoji: value, color: color ?? null };
  }
  if (typeof value.svgElement !== "string" || !value.svgElement) return undefined;
  const name = (value.prefix ?? "") + (value.name ?? "");
  return { key: name + "|" + (color ?? "") + "|" + value.svgElement,
    name, svg: value.svgElement, emoji: null, color: color ?? null };
}

/** Resolve a dynamic link target to the icon of the note it points at. */
export function getLinkIcon(app: App, target: string, sourcePath: string): SourceIcon | null | undefined {
  const parsed = parseLinkTarget(target);
  const path = parsed?.path ?? (target.includes("#") ? "" : target);
  if (!path) return null;
  const file = app.metadataCache.getFirstLinkpathDest(path, sourcePath);
  return file ? getSourceIcon(app, file.path) : null;
}

export function isSourceIcon(node: Node): node is HTMLElement {
  return node.nodeType === 1 && (node as HTMLElement).classList.contains("iconize-icon-in-link");
}

/** Build the same inline icon element Iconize uses in Reading view. */
export function createSourceIcon(doc: Document, icon: SourceIcon): HTMLElement {
  const span = (doc.defaultView ?? window).createSpan({
    cls: "iconize-icon-in-link dynamic-links-source-icon",
    attr: { "aria-hidden": "true" }
  });
  if (icon.name) {
    span.setAttribute("title", icon.name);
    span.setAttribute("aria-label", icon.name);
    span.setAttribute("data-icon", icon.name);
  }
  if (icon.color) span.setCssStyles({ color: icon.color });
  if (icon.emoji !== null) {
    span.textContent = icon.emoji;
    span.setCssStyles({ transform: "translateY(0)" });
  } else if (icon.svg !== null) {
    span.appendChild(sanitizeHTMLToDom(icon.svg));
    span.setCssStyles({ transform: "translateY(20%)" });
  }
  return span;
}
