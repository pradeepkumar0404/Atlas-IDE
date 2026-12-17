# Manifest specification: `atlas-extension.json`

Version 1 requires `manifestVersion: 1`, a publisher-qualified `id`, semantic `version`, and a safe relative `entryPoint` when executable code is present. `apiVersion` defaults to `1.0.0`; the host accepts API major version 1. `minimumAtlasVersion` defaults to `2.0.0` and is checked against the host. `name`, `publisher`, `description`, `icon`, `categories`, `tags`, `license`, `repositoryUrl`, and `documentationUrl` describe the extension.

`activationEvents` accepts exact tokens such as `onStartupFinished`, `onFile:<workspace-relative-path>`, `onLanguage:<language-id>`, `onCommand:<command-id>`, and `onView:<view-id>`. `dependencies` lists installed extension IDs; dependency enable ordering is checked. `permissions` is the requested capability list; grant state is stored separately. `networkHosts` is an exact HTTPS DNS allowlist.

`configuration` is an array of setting definitions (`key`, optional title, `type` of string/number/boolean, and `default`). `contributes` is an object of typed arrays. The host validates objects and selected fields; contribution metadata outside the implemented adapters is not activated.

Example: [`extensions/templates/hello/atlas-extension.json`](../../extensions/templates/hello/atlas-extension.json). A package containing only `package.json` is rejected.
