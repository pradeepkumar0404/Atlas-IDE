exports.activate = ({ atlas }) => {
  let findings = [];
  atlas.commands.register('securityScanner.scan', 'Scan workspace for secrets', async () => {
    findings = []; let visited = 0;
    const walk = async (directory, relative = '') => {
      if (visited >= 300) return;
      for (const entry of await atlas.workspace.readDirectory(directory)) {
        if (visited >= 300 || ['node_modules', '.git', 'dist', 'build'].includes(entry.name)) continue;
        const file = relative ? `${relative}/${entry.name}` : entry.name;
        if (entry.type === 'directory') await walk(file, file);
        else if (entry.type === 'file' && /\.(?:env|json|ya?ml|toml|ini|conf|txt|md|js|ts|py|sh)$/i.test(entry.name)) {
          visited++; let text; try { text = await atlas.workspace.readFile(file); } catch { continue; }
          if (text.length > 500000) continue;
          text.split('\n').forEach((line, i) => {
            if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|(?:api[_-]?key|secret|password|token)\s*[:=]\s*["'][^"']{8,}["']/i.test(line)) findings.push(`${file}:${i + 1} possible credential`);
          });
        }
      }
    };
    await walk('.'); return `Scanned ${visited} files; found ${findings.length} possible issue(s).`;
  });
  atlas.views.register({ id: 'security-scanner.panel', title: 'Security Scanner' }, () => ({ type: 'group', title: 'Workspace scan', children: [
    { type: 'text', text: 'Scans at most 300 small text files for common private-key and credential patterns. Findings are heuristic.' },
    { type: 'button', label: 'Scan workspace', command: 'securityScanner.scan' },
    { type: 'list', items: findings.slice(0, 100) }
  ] }));
};
