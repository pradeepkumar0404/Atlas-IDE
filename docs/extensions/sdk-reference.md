# SDK reference

Install the local SDK package from `packages/@atlas-ide/extension-api` as a development dependency (for example, `npm install --save-dev 'file:../Atlas IDE/packages/@atlas-ide/extension-api'`). It exports TypeScript declarations and runtime facades for `commands`, `window`, `workspace`, `languages`, `toolbar`, `editor`, `menus`, `statusBar`, `themes`, `network`, `configuration`, `storage`, `secrets`, `terminal`, `process`, `ai`, `log`, and `views`.

The active runtime context is also passed to `activate(context)` as `context.atlas`; this is the most direct and testable form. The extension host injects the module facades only inside an active extension process. Importing SDK runtime values in an ordinary Node process throws a clear context error.

Types: [`packages/@atlas-ide/extension-api/index.d.ts`](../../packages/@atlas-ide/extension-api/index.d.ts). Implemented APIs are detailed in [API reference](api-reference.md). APIs not listed there are not available just because a contribution metadata key exists.
