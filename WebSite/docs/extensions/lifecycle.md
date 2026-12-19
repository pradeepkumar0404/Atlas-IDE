# Lifecycle

The local registry discovers installed extension directories and validates their manifests. Newly installed extensions remain disabled. Enable validates grants and dependencies, then activates immediately for startup activation or waits for a requested activation event. Runtime activation is guarded against duplicate starts. Disable asks the host to deactivate, disposes subscriptions, terminates managed child processes, then stops the host. Reload restarts an enabled extension. Uninstall removes code and preserves private extension data.

Supported event dispatch currently covers startup, file open, workspace switch, language completion/hover, command execution, and view request. Activation failures and host crashes are recorded per extension and do not terminate Atlas. Dependency cycle detection and automatic dependent shutdown are not implemented yet.
