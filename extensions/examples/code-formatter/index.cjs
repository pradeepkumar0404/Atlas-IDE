exports.activate = ({ atlas }) => {
  atlas.commands.register('jsonFormatter.format', 'Format JSON file', async file => {
    if (typeof file !== 'string' || !file.toLowerCase().endsWith('.json')) throw new Error('Choose a workspace .json file');
    const formatted = JSON.stringify(JSON.parse(await atlas.workspace.readFile(file)), null, 2) + '\n';
    await atlas.workspace.writeFile(file, formatted);
    return `Formatted ${file}`;
  });
  atlas.views.register({ id: 'json-formatter.panel', title: 'JSON Formatter' }, () => ({ type: 'group', title: 'Format a file', children: [
    { type: 'text', text: 'Enter a workspace-relative JSON file path.' },
    { type: 'input', id: 'jsonPath', label: 'package.json' },
    { type: 'button', label: 'Format JSON', command: 'jsonFormatter.format', args: ['$input(jsonPath)'] }
  ] }));
};
