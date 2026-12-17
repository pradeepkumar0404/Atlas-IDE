const fs = require('node:fs/promises');
const path = require('node:path');

module.exports = async function selectWindowsNodePtyPrebuild(context) {
  if (context.electronPlatformName !== 'win32') return;

  const arch = context.arch === 3 ? 'arm64' : context.arch === 1 ? 'x64' : null;
  if (!arch) {
    throw new Error(`Unsupported Windows node-pty architecture: ${context.arch}`);
  }

  const nodePtyDir = path.join(context.appOutDir, 'resources', 'app', 'node_modules', 'node-pty');
  const prebuildDir = path.join(nodePtyDir, 'prebuilds', `win32-${arch}`);
  for (const filename of ['pty.node', 'conpty.node', 'conpty_console_list.node']) {
    await fs.access(path.join(prebuildDir, filename));
  }

  // The host's Linux binary is found before node-pty's platform prebuilds.
  // Remove build output from the packaged Windows app so node-pty loads the
  // matching win32-x64 or win32-arm64 N-API binaries instead.
  await fs.rm(path.join(nodePtyDir, 'build'), { recursive: true, force: true });
};
