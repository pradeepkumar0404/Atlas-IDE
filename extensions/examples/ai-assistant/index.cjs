exports.activate = ({ atlas }) => {
  atlas.commands.register('openaiAssistant.saveKey', 'Save OpenAI API Key', async key => {
    if (!/^sk-[A-Za-z0-9_-]{12,}$/.test(String(key || ''))) throw new Error('Enter a valid-looking API key');
    await atlas.secrets.set('openaiApiKey', String(key)); return 'API key stored in the system keyring';
  });
  atlas.ai.registerProvider({ id: 'openai-example', name: 'OpenAI API example', description: 'Requires a user supplied API key.', chat: async ({ prompt }) => {
    const key = await atlas.secrets.get('openaiApiKey'); if (!key) throw new Error('Save an API key in AI Assistant Setup first');
    const response = await atlas.network.request({ url: 'https://api.openai.com/v1/chat/completions', method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: String(prompt || '').slice(0, 12000) }] }) });
    if (response.status < 200 || response.status >= 300) throw new Error(`OpenAI API returned ${response.status}`);
    return JSON.parse(response.body).choices?.[0]?.message?.content || 'No response text';
  } });
  atlas.views.register({ id: 'openai-assistant.panel', title: 'AI Assistant Setup' }, () => ({ type: 'group', title: 'Configure AI provider', children: [
    { type: 'text', text: 'Your API key is stored in the operating system keyring and sent only to api.openai.com.' },
    { type: 'input', id: 'apiKey', inputType: 'password', label: 'OpenAI API key' },
    { type: 'button', label: 'Save API key', command: 'openaiAssistant.saveKey', args: ['$input(apiKey)'] }
  ] }));
};
