# Settings API

Declare `configuration` entries with `key`, `type` (`string`, `number`, `boolean`), optional `title`, and `default`. `atlas.configuration.get/set` only accepts declared keys and checks primitive types. Values are stored separately in the extension's private storage. The Atlas Extensions detail card exposes declared settings; richer settings pages and enum validation are not implemented.
