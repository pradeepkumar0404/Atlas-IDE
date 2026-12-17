# Tutorial: create a sidebar tool

Run `atlas-ext create notes-tool --template sidebar`, open `atlas-extension.json`, then edit `index.cjs`:

```js
exports.activate = ({ atlas }) => {
  atlas.commands.register('notesTool.create', 'Create a note', async () => {
    await atlas.workspace.writeFile('New-Note.md', '# New note\\n');
    return 'Created New-Note.md';
  });
  atlas.views.register({ id: 'notes-tool.panel', title: 'Notes' }, () => ({
    type: 'group', title: 'Notes', children: [
      { type: 'text', text: 'Create a workspace note.' },
      { type: 'button', label: 'Create note', command: 'notesTool.create' }
    ]
  }));
};
```

Add `workspace.write` to the manifest permission request, validate, install the folder, grant that permission, enable the extension, then open Extensions → Extension views → Notes. The command is only called by the button in this current UI.
