# UI API

`atlas.views.register({id,title,description}, render)` returns a disposable. The view is available in Atlas Extensions → Extension views. `render()` returns a JSON-safe tree: text/markdown (`text`), `list` (`items`), `group` (`children`), `button` (`command`, optional `args`), or `input` (`id`, label, optional password type). Atlas limits nesting and item counts and uses `textContent`; arbitrary HTML, CSS, scripts, webviews, and custom components are not supported. Buttons invoke commands in the owning extension process.

The frontend displays extension output in the sidebar manager and catches render/command errors. It does not inject extension code into the main renderer.
