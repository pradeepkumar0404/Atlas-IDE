exports.activate = ({ atlas }) => {
  atlas.commands.register('helloAtlas.greet', 'Hello Atlas: Greet', () => 'Hello from an isolated Atlas extension.');
  atlas.commands.register('helloAtlas.proxy', 'Hello Atlas: Proxy command', () => atlas.commands.execute('helloAtlas.greet'));
  atlas.views.register({ id: 'helloAtlas.panel', title: 'Hello Atlas' }, () => ({ type: 'group', title: 'Hello Atlas', children: [
    { type: 'text', text: 'This view is rendered from a declarative Atlas extension component.' },
    { type: 'button', label: 'Run greeting command', command: 'helloAtlas.greet' },
  ] }));
  atlas.ai.registerProvider({ id: 'hello', name: 'Hello AI', chat: async ({ prompt }) => `Echo: ${prompt}` });
  atlas.statusBar.register({ id: 'helloAtlas.status', text: 'Hello Atlas' });
};
