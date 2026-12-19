# Language API

`atlas.languages.register({id,extensions,aliases})` records language metadata. Completion and hover providers register callbacks and run in the extension host, with bounded inputs/results and API timeouts. They are invoked by Atlas's current language request endpoints. Diagnostics, definitions, references, rename, code actions, formatting, snippets, and folding currently have manifest metadata only.
