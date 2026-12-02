# Obsidian Dynamic Links

render Obsidian markdown links to only say the item name instead of the full path.


⚠️ this project is basically entirely vibecoded. it works fine, but keep that in mind.

- this repository is being mirrored from [GitLab](https://gitlab.com/Maxb0tbeep/obsidian-dynamic-links) to [GitHub](https://github.com/Maxb0tbeep/obsidian-dynamic-links).

![example.png](media/example.png)
These example markdown files can be found [here](media/Example%20Source.md) and [here](media/Example%20Links.md)

## features

Compatible with [Iconize](https://community.obsidian.md/plugins/obsidian-icon-folder) and [Header Enhancer](https://community.obsidian.md/plugins/header-enhancer)

There are also these configuration options:

|  option    |     type | description |   
|----------------------|----------|------------------------------------------------------------------------------------------------|
| Block Links| boolean  | Apply behavior to links to block IDs |
| Heading Links | boolean | Apply behavior to links to headings | 
| Trim Heading Numbers | boolean | Remove the index number from heading links if it's present. Example: `1.4 Oakland` -> `Oakland`|
| Source File Icons | boolean | Render the Iconize icon of the source markdown file if it has one |

Add a semicolon (`;`) before a block or heading link to show Obsidian's normal label and hide the semicolon. Icons follow the link color by default and still use custom Iconize colors when set.

Aliases still work like normal too.

## installation

### 1. One-click add to Obsidian (recommended)

[click me](obsidian://show-plugin?id=dynamic-links).

If that doesn't do anything, follow the instructions for option 2 right below:

### 2. Obsidian Community plugins (recommended)

1. `Settings` → `Community plugins` → `Turn on community plugins` (if necessary)
2. click `Browse` → search `"Dynamic Links"` → `Install`
3. click `Enable` and reload Obsidian if necessary

### 3. manual build

you need Node.js v22+ installed.

1. `git clone https://gitlab.com/Maxb0tbeep/obsidian-dynamic-links.git`
2. `cd obsidian-dynamic-links`
3. `npm install`
4. `npm run build`
5.  create a new directory at `<obsidian vault>/.obsidian/plugins/dynamic-links/`
6. copy `main.js`, `styles.css`, and `manifest.json` to that new directory
7. `Settings` -> `Community plugins` -> `Turn on community plugins` (if necessary)
8. click the "reload plugins" button and enable the toggle switch next to `Dynamic Links`. Reload Obsidian if necessary

## contributing

again, this project is a push mirror from [GitLab](https://gitlab.com/Maxb0tbeep/obsidian-dynamic-links) to [GitHub](https://github.com/Maxb0tbeep/obsidian-dynamic-links), meaning changes must be made to the GitLab repository only. 

Issues may be opened on either platform, but unfortunately it is not possible to create Pull Requests on GitHub. Please create Merge Requests on GitLab. I apologize if that is inconvenient.

however, I will happily accept any feedback or contributions if you wish to make any :)
