exports.activate = ({ atlas }) => {
  atlas.views.register({ id: 'project-explorer.panel', title: 'Project Explorer' }, async () => {
    const entries = await atlas.workspace.readDirectory('.');
    return { type: 'group', title: 'Workspace root', children: [
      { type: 'text', text: `${entries.length} entries (showing first 100)` },
      { type: 'list', items: entries.slice(0, 100).map(item => `${item.type === 'directory' ? '▰' : '·'} ${item.name}`) }
    ] };
  });
};
