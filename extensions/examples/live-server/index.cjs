exports.activate = ({ atlas }) => {
  let server = null;
  atlas.commands.register('liveServer.start', 'Start Live Server', async () => {
    if (server) return 'Server already running at http://127.0.0.1:5500';
    server = await atlas.process.start('python3', ['-m', 'http.server', '5500', '--bind', '127.0.0.1']);
    return 'Live Server started at http://127.0.0.1:5500';
  });
  atlas.commands.register('liveServer.stop', 'Stop Live Server', async () => {
    if (!server) return 'Server is not running';
    await atlas.process.stop(server.id); server = null; return 'Live Server stopped';
  });
  atlas.views.register({ id: 'live-server.panel', title: 'Live Server' }, () => ({ type: 'group', title: 'Workspace preview', children: [
    { type: 'text', text: 'Serves the workspace read-only on localhost:5500.' },
    { type: 'button', label: 'Start server', command: 'liveServer.start' },
    { type: 'button', label: 'Stop server', command: 'liveServer.stop' }
  ] }));
};
