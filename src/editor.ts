import { syntaxTree } from "@codemirror/language";
import { Prec, StateEffect } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate, WidgetType } from "@codemirror/view";
import { App, editorInfoField, editorLivePreviewField } from "obsidian";
import { createSourceIcon, getLinkIcon, type SourceIcon } from "./icons";
import { LinkResolver } from "./resolver";
import type { DynamicLinksSettings } from "./settings";
import { scanLinks } from "./text";

const refreshLabels = StateEffect.define<null>();

class LinkWidget extends WidgetType {
  constructor(private app: App, private target: string, private sourcePath: string, private label: string,
    private icon: SourceIcon | null) { super(); }

  eq(other: LinkWidget): boolean {
    return this.target === other.target && this.sourcePath === other.sourcePath && this.label === other.label &&
      (this.icon?.key ?? "") === (other.icon?.key ?? "");
  }

  toDOM(view: EditorView): HTMLElement {
    const win = view.dom.ownerDocument.defaultView ?? window;
    const anchor = win.createEl("a", {
      cls: "internal-link dynamic-block-link",
      attr: { "data-href": this.target, href: this.target, "aria-label": this.target },
      text: this.label
    });
    if (this.icon) anchor.prepend(createSourceIcon(win.document, this.icon));
    anchor.draggable = true;
    const follow = (event: MouseEvent): void => {
      if (event.button !== 0 && event.button !== 1) return;
      event.preventDefault();
      event.stopPropagation();
      void this.app.workspace.openLinkText(this.target, this.sourcePath,
        event.ctrlKey || event.metaKey || event.button === 1 ? "tab" : false);
    };
    anchor.addEventListener("click", follow);
    anchor.addEventListener("auxclick", follow);
    const hoverParent = { hoverPopover: null };
    anchor.addEventListener("mouseover", event => {
      this.app.workspace.trigger("hover-link", { event, source: "dynamic-links",
        hoverParent, targetEl: anchor, linktext: this.target, sourcePath: this.sourcePath });
    });
    return anchor;
  }

  ignoreEvent(): boolean { return true; }
}

export function linkExtension(app: App, resolver: LinkResolver, settings: DynamicLinksSettings) {
  return Prec.highest(ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    private unsubscribe: () => void;

    constructor(view: EditorView) {
      this.decorations = this.build(view);
      this.unsubscribe = resolver.subscribe(() => view.dispatch({ effects: refreshLabels.of(null) }));
    }

    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged || update.selectionSet || update.focusChanged ||
        update.startState.field(editorLivePreviewField, false) !== update.state.field(editorLivePreviewField, false) ||
        update.startState.field(editorInfoField, false)?.file?.path !== update.state.field(editorInfoField, false)?.file?.path ||
        update.transactions.some(tr => tr.effects.some(effect => effect.is(refreshLabels)))) {
        this.decorations = this.build(update.view);
      }
    }

    private build(view: EditorView): DecorationSet {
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
            widget: new LinkWidget(app, link.target, sourcePath, label,
              settings.sourceIcons ? getLinkIcon(app, link.target, sourcePath) ?? null : null)
          }).range(from, to));
        }
      }
      return Decoration.set(decorations, true);
    }

    destroy(): void { this.unsubscribe(); }
  }, { decorations: plugin => plugin.decorations }));
}
