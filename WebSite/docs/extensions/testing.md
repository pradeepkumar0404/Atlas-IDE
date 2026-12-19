# Testing extensions

Run `atlas-ext test` from a project with a `tests/` directory. Tests run with Node's built-in test runner and the extension folder as cwd. Keep unit logic separate from the injected host facade; Atlas integration tests cover local install, permission denial, activation/deactivation, crash handling, package validation, and SDK module resolution.

Test permission-denied paths, malformed manifests, bad ZIP integrity, lifecycle cleanup, and host failure. Avoid tests that make paid network calls. The OpenAI example should be tested with a stub HTTP adapter or a separate user-controlled test key.
