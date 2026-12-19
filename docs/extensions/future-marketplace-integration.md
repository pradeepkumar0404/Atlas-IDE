# Future catalogue integration

The [Atlas Extensions Marketplace](https://atlas-ide-marketplace.pages.dev/) provides a website for listings and publishing. Browsing the catalogue and installing packages from that site are not yet connected to Atlas IDE's local extension manager. Local installation is implemented through `ExtensionManager.installDirectory` and `installPackage`.

Provider contracts for catalogue, remote package, publisher identity, update, signature verification, registry authentication, and publishing are reserved for future IDE integration. Marketplace site listings and package upload are separate from those IDE-side provider contracts. Any IDE install provider should deliver the same `.atlas-ext` artifact and pass the local package validator. SHA-256 is not a publisher signature.
