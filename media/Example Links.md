---
related:
  - "[[Example Source#1.4 Oakland]]"
  - "[[Example Source#^list-item]]"
---

# Dynamic Links

Block links display the current source block text:

- [[Example Source#^list-item]]
- [[Example Source#^task]]
- [[Example Source#^paragraph]]
- [[Example Source#^quote]]

Heading links display the heading title, with optional number trimming:

- [[Example Source#1.4 Oakland]]
- [[Example Source#1.5 Formatted Heading]]
- [[Example Source#Plain heading]]

Explicit aliases and whole-file links keep their native display:

- [[Example Source#^list-item|My custom label]]
- [[Example Source]]

Same-note links work as well:

- [[#^local-block]]

Unresolved targets keep their original link text:

- [[Example Source#^missing]]

Code examples remain literal:

`[[Example Source#^list-item]]`

## Local block

A block in this note. ^local-block
