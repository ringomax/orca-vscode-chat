const assert = require('node:assert/strict')
const vscode = require('vscode')

exports.run = async () => {
  const installed = vscode.extensions.getExtension('orca-local.orca-chat')
  assert.ok(installed, 'Orca Chat is discoverable to the extension host')
  await installed.activate()
  const commands = await vscode.commands.getCommands()
  for (const id of ['orca.attachSelection', 'orca.pair', 'orca.forget', 'orca.chat.focus']) {
    assert.ok(commands.includes(id), `Expected command ${id}`)
  }
  assert.equal(installed.packageJSON.contributes.views.orca[0].id, 'orca.chat')
  const doc = await vscode.workspace.openTextDocument({ language: 'typescript', content: 'const synthetic = 42\n' })
  const editor = await vscode.window.showTextDocument(doc)
  editor.selection = new vscode.Selection(0, 6, 0, 15)
  await vscode.commands.executeCommand('orca.attachSelection')
  await vscode.commands.executeCommand('orca.chat.focus')
  console.log('Orca Chat activated, test selection action ran, and the contributed sidebar focused.')
}
