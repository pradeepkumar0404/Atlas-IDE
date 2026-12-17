/** Future catalogue/package providers plug into the local extension manager here. */
export class ExtensionCatalogueProvider { async search() { throw new Error('Catalogue provider is not configured'); } }
export class RemotePackageProvider { async download() { throw new Error('Remote package provider is not configured'); } }
export class PublisherIdentityProvider { async resolve() { throw new Error('Publisher identity provider is not configured'); } }
export class ExtensionUpdateProvider { async check() { throw new Error('Update provider is not configured'); } }
export class ExtensionSignatureVerifier { async verify() { throw new Error('Signature verifier is not configured'); } }
export class RegistryAuthenticationProvider { async authenticate() { throw new Error('Registry authentication provider is not configured'); } }
export class ExtensionPublishingProvider { async publish() { throw new Error('Publishing provider is not configured'); } }
