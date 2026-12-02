# Dynamic Links

## Project overview

Dynamic Links is an Obsidian plugin written in strict TypeScript. It displays the
current source block text for unaliased block-ID links such as
`[[Items#^example-item]]`, and heading titles for links such as
`[[Locations#1.4 Oakland]]`. Both support same-note targets. Optional number
trimming displays the latter as `Oakland`. It updates labels through Obsidian's
metadata cache without changing stored Markdown, properties, or source headings.

## Development

Requires Node.js 22 or newer and npm. From the project root:

```sh
npm ci
npm run build
npm test
```

- `npm run build` runs `tsc --noEmit`, then bundles `src/main.ts` into `main.js`
  with esbuild. The output is CommonJS targeting ES2020 in a browser environment.
- `npm test` runs the Vitest tests in `test/text.test.ts` and
  `test/settings.test.ts` for syntax, labels, heading number trimming, and settings
  defaults and loading.
- Obsidian supplies its runtime modules. Keep `obsidian`, `electron`,
  `@codemirror/*`, and `@lezer/*` external in `esbuild.config.mjs`; do not bundle
  additional copies.
- `main.js`, source maps, dependencies, and `.test-artifacts/` are ignored build
  or local test artifacts. Do not commit them.

## Source layout

| File | Responsibility |
| --- | --- |
| `src/text.ts` | Block and heading link syntax, source exclusions, plain-text labels, and heading number trimming. |
| `src/resolver.ts` | Lazy source reads, native heading resolution, label caching, settings-aware labels, and refresh subscriptions. |
| `src/editor.ts` | CodeMirror decorations and link widgets for Live Preview. |
| `src/reading.ts` | Source-aware Markdown post-processing, alias detection, and native label restoration. |
| `src/interface.ts` | Native interface links and property chips, DOM observation across windows, and source-path resolution. |
| `src/icons.ts` | Optional Iconize integration for source-file icons in dynamic labels. |
| `src/main.ts` | Plugin lifecycle, event registration, renderer coordination, and the refresh command. |
| `src/settings.ts` | Typed settings, defaults, and validation of saved preferences. |
| `src/settings-tab.ts` | The four persistent settings toggles, compatible with the minimum app version. |
| `styles.css` | Native-looking Live Preview link styling and wrapping. |
| `test/config.mjs` | Disposable test paths and the local debugging endpoint. |
| `test/launch.mjs` | Isolated Obsidian launcher and plugin installation into the test vault. |
| `test/browser.mjs` | Playwright integration checks against the disposable Obsidian instance. |

## Behavior to preserve

- Only unaliased block and heading links receive dynamic labels. Preserve explicit
  aliases, whole-file links, embeds, and escaped link syntax.
- Preserve the exact settings labels `Block Links`, `Heading Links`,
  `Trim Heading Numbers`, and `Source File Icons`. All default to on, persist
  immediately, and refresh existing views without reopening notes. Each link type
  can be disabled independently; number trimming applies only to heading labels.
- `Source File Icons` is optional. Use Iconize's public API when the plugin is
  present and its icons-in-links preference is enabled, but keep dynamic labels
  working with Iconize absent, disabled, or older. Never require another plugin.
- Resolve headings with Obsidian's `resolveSubpath()` so matching follows native
  behavior. Preserve source numbering and link destinations. Trim leading outline
  prefixes such as `1.4`, `1.4.2`, and `1.`; retain bare years and number-only titles.
- Support same-note links and block IDs on a separate line. Empty, missing,
  unreadable, or unresolved blocks retain their native display. Validate block
  markers before trusting metadata offsets so stale metadata cannot label a
  different block.
- Labels are plain text. Remove bullets, task boxes, block IDs, and ordinary
  inline Markdown formatting; exclude a list item's nested child items. Assign
  labels as text, never executable HTML. Let long labels wrap.
- Preserve raw syntax in Source mode and code examples. In Live Preview, reveal
  the original syntax when the cursor enters the link. Preserve ordinary click,
  Command/Ctrl-click, middle-click, and hover behavior.
- Cover Live Preview, Reading view, Text and List properties, the File properties
  sidebar, Canvas text cards, and standard Obsidian internal-link elements.
  The dedicated `tags` property contains tags, not note links.
- Keep property editing, removal, and navigation native. The original link must
  remain the stored property value.
- Make no network requests and never write vault Markdown files or properties
  from production plugin code. Resolve referenced Markdown files lazily and let
  newer metadata events or invalidation win over older asynchronous reads.
- Keep source-aware Markdown processing in control of its anchors so the generic
  interface fallback cannot overwrite aliases. Let CodeMirror own its DOM.
- Unsubscribe listeners, disconnect observers, clear timers, and restore native
  labels on unload. Disabling and re-enabling must work for existing views.
- Prefer Obsidian's DOM helpers in the element's owning window. Construct DOM
  observers in the observed document's window. Use `window.setTimeout()` and
  `window.clearTimeout()` with numeric timer handles.
- Keep production code compatible with Obsidian's browser/mobile runtime
  (`isDesktopOnly` is false). Production logic uses public Obsidian APIs and
  CodeMirror extensions; the integration harness also uses app internals.
- Interface rendering relies on Obsidian DOM classes. Changes to chips or other
  native link rendering need validation in the app. Third-party custom link
  renderers may need separate support; Obsidian Publish does not run this plugin.

## Integration testing

Build first, then launch an isolated Obsidian instance:

```sh
npm run test:launch -- <Obsidian-executable>
```

Pass the application executable, or omit the argument if `obsidian` is on PATH.
The launcher creates `.test-artifacts/vault` and `.test-artifacts/profile`, copies
the built plugin into that vault, enables only this community plugin, and exposes
the local debugging port. On first launch, choose **Trust author and enable
plugins** if Obsidian prompts for trust in the disposable vault. Keep it running,
then use a second terminal:

```sh
npm run test:browser
```

The Playwright harness connects to `http://127.0.0.1:9333` and refuses to run unless
the active vault matches the configured disposable vault. Preserve that guard;
the tests edit fixture notes, properties, panes, and plugin state. Paths and port
are defined in `test/config.mjs`. Quit the isolated instance afterward.

Integration coverage includes source edits, closed-source changes, block deletion
and restoration, aliases, heading numbering and renumbering, settings UI and
persistence, code examples, properties, navigation, Canvas, popout windows, Source
mode, and disabling/re-enabling. Reports and screenshots stay under
`.test-artifacts/`. When changing rendering or lifecycle behavior, run these checks
when an Obsidian executable is available; report any checks not run.

## Installation and distribution

The plugin folder must contain these files directly, without another nested
`dynamic-links` folder:

```text
<vault>/.obsidian/plugins/dynamic-links/
  main.js
  manifest.json
  styles.css
```

Users of a built distribution do not need a build step, account, subscription, or
configuration. Reload Obsidian, allow community plugins for that vault, and enable
Dynamic Links. Block labels, heading labels, and heading number trimming are on
by default and can be changed in the plugin settings. The command palette action
`Dynamic Links: Refresh link labels` manually invalidates cached labels.
Disabling restores native labels; deleting the plugin folder uninstalls it while
leaving original links intact.

## Releases

`.github/workflows/release.yml` runs only when a new version tag is pushed to
GitHub; ordinary branch pushes do not trigger it. Tags must use `x.y.z` without a
`v` prefix and match the versions in `manifest.json`, `package.json`, and
`package-lock.json` (including its root package entry).

Before tagging, update and commit the version files on the default branch.
`npm version <version> --no-git-tag-version` updates the package files without
creating a commit or tag; update `manifest.json` separately. Leave commits and
tag pushes to the maintainer. When changing `minAppVersion`, maintain
`versions.json` compatibility mappings as described in Obsidian's documentation.

The workflow installs locked dependencies with Node.js 22, runs unit tests and the
production build, creates build provenance attestations, and publishes a GitHub
release with `main.js`, `manifest.json`, `styles.css`, `LICENSE`, and
`THIRD-PARTY-NOTICES.txt`. It uses GitHub's automatic token; no personal access
token is needed. It does not run the desktop Obsidian integration harness.

The source is MIT licensed. Keep `LICENSE` and `THIRD-PARTY-NOTICES.txt` with
distributions; the latter contains licenses for the bundled CommonMark parser and
its dependencies.
