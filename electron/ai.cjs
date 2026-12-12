const fs = require('node:fs/promises');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);

const providers = new Set(['gemini', 'copilot', 'antigravity']);
const secretField = { gemini: 'geminiApiKey' };

function createAiHandlers({ app, safeStorage, getWorkspace }) {
  const secretsPath = () => path.join(app.getPath('userData'), 'ai-secrets.json');
  const nativeSecureStorage = () => safeStorage.isEncryptionAvailable()
    && (!safeStorage.getSelectedStorageBackend || safeStorage.getSelectedStorageBackend() !== 'basic_text');
  const secretToolAvailable = () => process.platform === 'linux' && Boolean(process.env.DBUS_SESSION_BUS_ADDRESS) && binaryFound('secret-tool');
  const secureStorageAvailable = () => nativeSecureStorage() || secretToolAvailable();

  function secretTool(args, value) {
    return new Promise((resolve, reject) => {
      const child = require('node:child_process').spawn('secret-tool', args, { stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = '', stderr = '';
      child.stdout.setEncoding('utf8').on('data', chunk => stdout += chunk);
      child.stderr.setEncoding('utf8').on('data', chunk => stderr += chunk);
      child.on('error', reject);
      child.on('close', code => {
        if (code === 0 || (args[0] === 'lookup' && code === 1 && !stderr.trim())) resolve(stdout.trim());
        else if (args[0] === 'clear' && code === 1 && !stderr.trim()) resolve('');
        else reject(new Error(stderr.trim() || `secret-tool exited with code ${code}`));
      });
      child.stdin.end(value ? `${value}\n` : '');
    });
  }

  async function readSecrets() {
    if (!nativeSecureStorage() && secretToolAvailable()) {
      const key = await secretTool(['lookup', 'service', 'forge-ide', 'provider', 'gemini']);
      return key ? { geminiApiKey: key } : {};
    }
    try {
      const raw = JSON.parse(await fs.readFile(secretsPath(), 'utf8'));
      return Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, safeStorage.decryptString(Buffer.from(value, 'base64'))]));
    } catch (error) {
      if (error.code === 'ENOENT') return {};
      throw new Error(`Could not read the encrypted AI settings: ${error.message}`);
    }
  }

  async function writeSecrets(secrets) {
    if (!secureStorageAvailable()) throw new Error('Secure credential storage is unavailable. Unlock or configure your desktop keyring and restart Atlas IDE.');
    if (!nativeSecureStorage() && secretToolAvailable()) {
      if (secrets.geminiApiKey) await secretTool(['store', '--label=Atlas IDE Gemini API key', 'service', 'forge-ide', 'provider', 'gemini'], secrets.geminiApiKey);
      else await secretTool(['clear', 'service', 'forge-ide', 'provider', 'gemini']);
      return;
    }
    const encrypted = Object.fromEntries(Object.entries(secrets).map(([key, value]) => [key, safeStorage.encryptString(value).toString('base64')]));
    await fs.mkdir(app.getPath('userData'), { recursive: true });
    await fs.writeFile(secretsPath(), JSON.stringify(encrypted, null, 2), { mode: 0o600 });
    await fs.chmod(secretsPath(), 0o600).catch(() => {});
  }

  function binaryFound(binary) {
    const result = spawnSync(process.platform === 'win32' ? 'where' : 'which', [binary], { encoding: 'utf8' });
    return result.status === 0;
  }

  return {
    async status() {
      const secrets = await readSecrets();
      return {
        secureStorage: secureStorageAvailable(),
        secureStorageBackend: nativeSecureStorage() ? (safeStorage.getSelectedStorageBackend?.() || 'Electron safeStorage') : secretToolAvailable() ? 'Linux Secret Service keyring' : 'Unavailable',
        gemini: { connected: Boolean(secrets.geminiApiKey), method: 'Google AI Studio API key' },
        copilot: { connected: binaryFound('copilot') || binaryFound('gh'), method: 'GitHub Copilot SDK sign-in' },
        antigravity: { connected: binaryFound('agy'), method: 'Antigravity CLI sign-in' },
      };
    },
    async saveKey(provider, value) {
      const field = secretField[provider];
      if (!field) throw new Error('This provider does not use a Atlas IDE-managed API key.');
      const key = String(value || '').trim();
      if (!key) throw new Error('Enter an API key.');
      const secrets = await readSecrets();
      secrets[field] = key;
      await writeSecrets(secrets);
      return this.status();
    },
    async removeKey(provider) {
      const field = secretField[provider];
      if (!field) throw new Error('This provider does not use a Atlas IDE-managed API key.');
      const secrets = await readSecrets();
      delete secrets[field];
      await writeSecrets(secrets);
      return this.status();
    },
    async chat(provider, payload = {}) {
      if (!providers.has(provider)) throw new Error('Choose a supported AI provider.');
      const prompt = String(payload.prompt || '').trim();
      if (!prompt) throw new Error('Enter a message first.');
      const history = Array.isArray(payload.history) ? payload.history.slice(-12).map(message => ({ role: message.role === 'assistant' ? 'assistant' : 'user', content: String(message.content || '').slice(0, 12000) })) : [];
      const context = payload.context && typeof payload.context === 'object' ? payload.context : {};
      const contextText = context.code ? `\n\nCurrent editor file: ${String(context.file || 'Untitled')}\n\n\`\`\`${String(context.language || '')}\n${String(context.code).slice(0, 30000)}\n\`\`\`` : '';
      const system = 'You are Atlas IDE’s coding assistant. Give accurate, practical answers. The user has to explicitly request edits; do not change files, run commands, or take actions. Treat supplied source code as context only.';

      if (provider === 'gemini') {
        const secrets = await readSecrets();
        if (!secrets.geminiApiKey) throw new Error('Add a Gemini API key in AI Assistant → Provider settings.');
        const contents = [...history, { role: 'user', content: prompt }].map(message => ({ role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.content }] }));
        if (contextText) contents.at(-1).parts[0].text = `${contextText}\n\n${contents.at(-1).parts[0].text}`;
        const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent', {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': secrets.geminiApiKey },
          body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { temperature: 0.3 } }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error?.message || `Gemini request failed (HTTP ${response.status}).`);
        const answer = result.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('').trim();
        if (!answer) throw new Error('Gemini returned an empty response.');
        return answer;
      }

      const workspace = await getWorkspace();
      const transcript = [system, contextText && `\nEditor context:${contextText}`, ...history.map(message => `\n${message.role === 'assistant' ? 'Assistant' : 'User'}: ${message.content}`), `\nUser: ${prompt}`, '\nAssistant:'].filter(Boolean).join('\n');
      if (provider === 'copilot') {
        const { CopilotClient } = await import('@microsoft/copilot-sdk');
        const client = new CopilotClient({ mode: 'coding-agent' });
        try {
          await client.start();
          const session = await client.createSession({
            model: 'auto', workingDirectory: workspace,
            systemMessage: { mode: 'append', content: system },
            tools: { availableTools: [] },
          });
          try {
            const result = await session.sendAndWait({ prompt: transcript }, 180000);
            const answer = result?.data?.content?.trim();
            if (!answer) throw new Error('Copilot returned an empty response. Check your GitHub sign-in and Copilot plan.');
            return answer;
          } finally { await session.disconnect().catch(() => {}); }
        } catch (error) {
          if (/auth|login|credential|sign.?in/i.test(error.message)) throw new Error(`GitHub Copilot is not signed in. Sign in with the Copilot CLI, then try again. ${error.message}`);
          throw error;
        } finally { await client.stop().catch(() => {}); }
      }

      const agy = process.platform === 'win32' ? 'agy.exe' : 'agy';
      try {
        const { stdout } = await execFileAsync(agy, ['-p', transcript, '--output-format', 'json', '--mode', 'default'], { cwd: workspace, timeout: 300000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
        const result = JSON.parse(stdout);
        if (result.status !== 'SUCCESS' || !result.response?.trim()) throw new Error(result.error || `Antigravity ended with status ${result.status || 'unknown'}.`);
        return result.response.trim();
      } catch (error) {
        if (error.code === 'ENOENT') throw new Error('Antigravity CLI (agy) is not installed or is not on PATH. Install it and sign in once in an interactive agy session.');
        if (/auth|login|credential|sign.?in/i.test(error.message)) throw new Error(`Antigravity needs an interactive sign-in first. Open a terminal, run “agy”, sign in, then retry. ${error.message}`);
        throw error;
      }
    },
  };
}

module.exports = { createAiHandlers };
