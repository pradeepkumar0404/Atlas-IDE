# Future catalogue integration

No marketplace website, catalogue service, remote install, download, authentication, update, signature, or publishing service is included. Local installation is implemented through `ExtensionManager.installDirectory` and `installPackage`.

Future provider contracts are declared in `extensions/platform/providers.mjs`: catalogue, remote package, publisher identity, update, signature verification, registry authentication, and publishing. These currently throw an explicit unconfigured error. A future provider should deliver the same `.atlas-ext` artifact and pass the same local package validator. SHA-256 is not a publisher signature.
