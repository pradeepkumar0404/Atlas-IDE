# AI API

`atlas.ai.registerProvider({id,name,description?,chat})` and `registerAgent` register extension contributions; providers can be called through Atlas's current AI provider bridge when the extension has the `ai` grant. Provider payloads are JSON. Extensions needing external services must also request `network`, declare exact HTTPS hosts, and use `secrets` for credentials. The AI assistant example uses OpenAI's HTTPS API and requires a user-provided key; API usage can incur charges.
