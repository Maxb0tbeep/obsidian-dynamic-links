# obsidian-dynamic-links

render obsidian markdown links to only say the item name instead of the full path.


⚠️ this project is basically entirely vibecoded. it works fine, but keep that in mind.

- this repository is being mirrored from [GitLab](https://gitlab.com/Maxb0tbeep/obsidian-dynamic-links) to [GitHub](https://github.com/Maxb0tbeep/obsidian-dynamic-links).

![example.png](media/example.png)
These example markdown files can be found [here](media/Example%20Source.md) and [here](media/Example%20Links.md)

Compatible with [Iconize](https://community.obsidian.md/plugins/obsidian-icon-folder) and [Header Enhancer](https://community.obsidian.md/plugins/header-enhancer)

There are also these configuration options:

|  option    |     type | description |   
|----------------------|----------|------------------------------------------------------------------------------------------------|
| Block Links| boolean  | Apply behavior to links to block IDs |
| Heading Links | boolean | Apply behavior to links to headings | 
| Trim Heading Numbers | boolean | Remove the index number from heading links if it's present. Example: `1.4 Oakland` -> `Oakland`|
| Source File Icons | boolean | Render the Iconize icon of the source markdown file if it has one |