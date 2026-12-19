# Storage API

`atlas.storage.get/set/delete` stores JSON under the extension's private `extension-data/<id>/state.json` directory. It is isolated by extension ID, written with owner-only permissions where supported, and values are JSON serializable and limited to 100 KB each. Uninstall preserves this data; users may remove it manually from Atlas's application data directory.
