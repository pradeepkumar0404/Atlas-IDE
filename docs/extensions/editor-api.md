# Editor API

`atlas.editor.registerAction` and `editorActions`, `editorViews`, syntax, diagnostic, formatting, folding, diff, and preview metadata are accepted by manifest validation. Only language completion and hover callbacks are currently wired into Atlas editor adapters. Monaco is not currently used by this editor; the current text editor is not exposed as an extension DOM surface. Editor actions and custom editors are not active APIs yet.
