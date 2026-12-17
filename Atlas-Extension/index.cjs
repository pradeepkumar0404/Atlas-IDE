'use strict';

const HOST = '127.0.0.1';
const WORKSPACE_ROOT = '/opt/atlas-workspace';

exports.activate = ({ atlas }) => {
  let processHandle = null;
  let processKind = null;
  let activeFile = '';
  let previewUrl = '';
  let starting = null;

  const setStatus = (text) => atlas.log.info(`Live Server: ${text}`);
  const cleanRelativePath = (value) => {
    const path = String(value || '').replaceAll('\\', '/').replace(/^\/+/, '');
    const parts = path.split('/').filter(Boolean);
    if (parts.some((part) => part === '..' || part === '.')) return '';
    return parts.map(encodeURIComponent).join('/');
  };
  const getPort = async () => {
    const config = await atlas.configuration.get('port');
    const port = Number(config ?? 5500);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      throw new Error('Live Server port must be an integer between 1024 and 65535.');
    }
    return port;
  };
  const getMode = async () => {
    const config = String((await atlas.configuration.get('serverMode')) || 'auto').toLowerCase();
    if (!['auto', 'static', 'php'].includes(config)) {
      throw new Error('Server mode must be auto, static, or php.');
    }
    if (config === 'auto') return /\.php$/i.test(activeFile) ? 'php' : 'static';
    return config;
  };
  const previewPath = () => {
    const relative = cleanRelativePath(activeFile);
    if (relative) return `/${relative}`;
    return '/';
  };

  async function start() {
    if (starting) return starting;
    starting = (async () => {
      const mode = await getMode();
      const port = await getPort();
      const file = previewPath();
      if (processHandle && processKind === mode) {
        previewUrl = `http://${HOST}:${port}${file}`;
        return `Preview URL: ${previewUrl}`;
      }
      if (processHandle) {
        await atlas.process.stop(processHandle.id);
        processHandle = null;
      }
      const args = mode === 'php'
        ? ['-S', `${HOST}:${port}`, '-t', WORKSPACE_ROOT]
        : ['-m', 'http.server', String(port), '--bind', HOST, '--directory', WORKSPACE_ROOT];
      const executable = mode === 'php' ? 'php' : 'python3';
      try {
        processHandle = await atlas.process.start(executable, args);
      } catch (error) {
        if (mode === 'php' && /not found|no such file|spawn/i.test(error.message)) {
          throw new Error('PHP preview requires the php executable installed and available on PATH.');
        }
        throw error;
      }
      processKind = mode;
      previewUrl = `http://${HOST}:${port}${file}`;
      setStatus(`serving ${mode} project at ${previewUrl}`);
      return `Live Server started (${mode}). Preview URL: ${previewUrl}`;
    })();
    try { return await starting; }
    finally { starting = null; }
  }

  async function stop() {
    if (!processHandle) return 'Live Server is already stopped.';
    const id = processHandle.id;
    processHandle = null;
    processKind = null;
    previewUrl = '';
    const result = await atlas.process.stop(id);
    setStatus('stopped');
    return result.stopped ? 'Live Server stopped.' : 'The Live Server process had already exited.';
  }

  atlas.events.on('fileOpened', ({ value }) => {
    activeFile = String(value || '').slice(0, 2000);
  });

  atlas.commands.register('liveServer.start', 'Live Server: Start or open preview', start);
  atlas.commands.register('liveServer.stop', 'Live Server: Stop', stop);
  atlas.views.register({
    id: 'live-server.panel',
    title: 'Live Server',
    description: 'Serve the current workspace and open its local preview URL.',
    location: 'sidebar'
  }, async () => {
    const mode = await getMode().catch((error) => `Configuration error: ${error.message}`);
    return {
      type: 'group',
      title: 'Local website preview',
      children: [
        { type: 'text', text: `Mode: ${mode}. Auto mode uses PHP for .php files and a static HTTP server for HTML, CSS, and JavaScript projects.` },
        { type: 'text', text: previewUrl ? `Preview is running at ${previewUrl}` : 'Preview is stopped.' },
        { type: 'button', label: previewUrl ? 'Refresh preview URL' : 'Start Live Server', command: 'liveServer.start' },
        { type: 'button', label: 'Stop Live Server', command: 'liveServer.stop' }
      ]
    };
  });

  atlas.statusBar.register({ id: 'live-server.status', text: 'Live Server', command: 'liveServer.start' });

  return async () => {
    if (processHandle) await stop().catch((error) => atlas.log.error(`Could not stop server during deactivation: ${error.message}`));
  };
};
