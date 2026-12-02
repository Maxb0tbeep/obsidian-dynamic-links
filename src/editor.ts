import { syntaxTree } from "@codemirror/language";
import { Prec, StateEffect } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate, WidgetType, type PluginValue } from "@codemirror/view";
import { App, editorInfoField, editorLivePreviewField } from "obsidian";
import { createSourceIcon, getLinkIcon, type SourceIcon } from "./icons";
import { LinkResolver } from "./resolver";
import type { DynamicLinksSettings } from "./settings";
import { scanLinks } from "./text";

const refreshLabels = StateEffect.define<null>();

type LinkWidgetData = {
  workspace: App["workspace"];
  target: string;
  sourcePath: string;
  label: string;
  icon: SourceIcon | null;
};

class LinkWidget extends WidgetType {
  constructor(private readonly link: LinkWidgetData) { super(); }

  override eq(other: LinkWidget): boolean {
    const { target, sourcePath, label, icon } = this.link;
    return target === other.link.target && sourcePath === other.link.sourcePath && label === other.link.label &&
      (icon?.key ?? "") === (other.link.icon?.key ?? "");
  }

  override toDOM(view: EditorView): HTMLElement {
    const { workspace, target, sourcePath, label, icon } = this.link;
    const win = view.dom.ownerDocument.defaultView ?? window;
    const anchor = win.createEl("a", {
      cls: "internal-link dynamic-block-link",
      attr: { "data-href": target, href: target, "aria-label": target },
      text: label
    });
    if (icon) anchor.prepend(createSourceIcon(win.document, icon));
    anchor.draggable = true;
    const follow = (event: MouseEvent): void => {
      if (event.button !== 0 && event.button !== 1) return;
      event.preventDefault();
      event.stopPropagation();
      void workspace.openLinkText(target, sourcePath,
        event.ctrlKey || event.metaKey || event.button === 1 ? "tab" : false);
    };
    anchor.addEventListener("click", follow);
    anchor.addEventListener("auxclick", follow);
    const hoverParent = { hoverPopover: null };
    anchor.addEventListener("mouseover", event => {
      workspace.trigger("hover-link", { event, source: "dynamic-links",
        hoverParent, targetEl: anchor, linktext: target, sourcePath });
    });
    return anchor;
  }

  override ignoreEvent(): boolean { return true; }
}

export function linkExtension(app: App, resolver: LinkResolver, settings: DynamicLinksSettings) {
  return Prec.highest(ViewPlugin.define(view => {
    function buildDecorations(view: EditorView): DecorationSet {
      if (!view.state.field(editorLivePreviewField, false)) return Decoration.none;
      const sourcePath = view.state.field(editorInfoField, false)?.file?.path;
      if (!sourcePath) return Decoration.none;
      const decorations = [];
      const seen = new Set<number>();
      for (const range of view.visibleRanges) {
        const start = view.state.doc.lineAt(range.from).from;
        const end = view.state.doc.lineAt(range.to).to;
        const text = view.state.doc.sliceString(start, end);
        for (const link of scanLinks(text)) {
          const from = start + link.from, to = start + link.to;
          if (link.alias !== null || seen.has(from)) continue;
          seen.add(from);
          // Let the native editor show and edit the actual Markdown when the cursor enters it.
          if (view.hasFocus && view.state.selection.ranges.some(r => r.from <= to && r.to >= from)) continue;
          const node = syntaxTree(view.state).resolveInner(from + 2, 1);
          let isLink = false, excluded = false;
          for (let current: typeof node | null = node; current; current = current.parent) {
            if (/hmd-internal-link|wikilink/i.test(current.name)) isLink = true;
            if (/code|comment|frontmatter|math|html/i.test(current.name)) excluded = true;
          }
          if (!isLink || excluded) continue;
          const label = resolver.getLabel(link.target, sourcePath);
          if (label) decorations.push(Decoration.replace({
            widget: new LinkWidget({ workspace: app.workspace, target: link.target, sourcePath, label,
              icon: settings.sourceIcons ? getLinkIcon(app, link.target, sourcePath) ?? null : null })
          }).range(from, to));
        }
      }
      return Decoration.set(decorations, true);
    }

    const plugin: PluginValue & { decorations: DecorationSet } = {
      decorations: buildDecorations(view),
      update(update: ViewUpdate): void {
        if (update.docChanged || update.viewportChanged || update.selectionSet || update.focusChanged ||
          update.startState.field(editorLivePreviewField, false) !== update.state.field(editorLivePreviewField, false) ||
          update.startState.field(editorInfoField, false)?.file?.path !== update.state.field(editorInfoField, false)?.file?.path ||
          update.transactions.some(tr => tr.effects.some(effect => effect.is(refreshLabels)))) {
          plugin.decorations = buildDecorations(update.view);
        }
      },
      destroy: resolver.subscribe(() => view.dispatch({ effects: refreshLabels.of(null) }))
    };
    return plugin;
  }, { decorations: plugin => plugin.decorations }));
}
