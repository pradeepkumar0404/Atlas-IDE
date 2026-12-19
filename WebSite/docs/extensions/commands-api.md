# Commands API

`atlas.commands.register(id,title,handler)` registers an extension-owned command and returns a `Disposable`. Commands execute through the Atlas extension host with JSON arguments. Commands can be called from buttons in extension declarative views or by identifier with `atlas.commands.execute(id, args)`. The host resolves registered command identifiers across enabled extensions; ambiguous identifiers are rejected. Global command palette UI integration is not implemented. Command exceptions are returned as errors and logged by the host.
