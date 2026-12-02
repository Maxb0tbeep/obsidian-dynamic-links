export interface DynamicLinksSettings {
  blockLinks: boolean;
  headingLinks: boolean;
  trimHeadingNumbers: boolean;
  sourceIcons: boolean;
}

export const DEFAULT_SETTINGS: DynamicLinksSettings = {
  blockLinks: true,
  headingLinks: true,
  trimHeadingNumbers: true,
  sourceIcons: true
};

export function loadSettings(data: unknown): DynamicLinksSettings {
  const settings = { ...DEFAULT_SETTINGS };
  if (data && typeof data === "object") {
    if ("blockLinks" in data && typeof data.blockLinks === "boolean") settings.blockLinks = data.blockLinks;
    if ("headingLinks" in data && typeof data.headingLinks === "boolean") settings.headingLinks = data.headingLinks;
    if ("trimHeadingNumbers" in data && typeof data.trimHeadingNumbers === "boolean") settings.trimHeadingNumbers = data.trimHeadingNumbers;
    if ("sourceIcons" in data && typeof data.sourceIcons === "boolean") settings.sourceIcons = data.sourceIcons;
  }
  return settings;
}
