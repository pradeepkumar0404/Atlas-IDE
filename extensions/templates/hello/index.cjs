exports.activate = ({ forge }) => {
  forge.commands.register('helloForge.greet', 'Hello Forge: Greet', () => 'Hello from an isolated Forge extension.');
  forge.views.register({ id: 'helloForge.panel', title: 'Hello Forge' }, () => ({ text: 'This view was provided by an extension.' }));
  forge.ai.registerProvider({ id: 'hello', name: 'Hello AI', chat: async ({ prompt }) => `Echo: ${prompt}` });
  forge.statusBar.register({ id: 'helloForge.status', text: 'Hello Forge' });
};
