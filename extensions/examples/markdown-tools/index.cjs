exports.activate = ({ atlas }) => {
  atlas.commands.register('markdownTools.createNote', 'Create Markdown Note', async () => {
    const path = 'Atlas-Note.md';
    await atlas.workspace.writeFile(path, '# New Atlas Note\n\nCreated by the Atlas Markdown Tools extension.\n');
    return `Created ${path}`;
  });
  atlas.views.register({ id: 'markdown-tools.panel', title: 'Markdown Tools' }, () => ({ type: 'group', title: 'Markdown tools', children: [
    { type: 'text', text: 'Create a note in the workspace root.' },
    { type: 'button', label: 'Create Atlas-Note.md', command: 'markdownTools.createNote' }
  ] }));
};
