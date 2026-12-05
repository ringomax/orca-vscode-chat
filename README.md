# Orca Chat for VS Code

Orca Chat is an unofficial extension that opens an existing Orca Desktop conversation in the VS Code sidebar. Both apps use the same conversation, including streamed replies, approvals and questions.

## Install and connect

The verified setup is VS Code 1.149.0 and Orca Desktop 1.4.284 on macOS arm64.

1. Build the VSIX using the instructions below, then run **Extensions: Install from VSIX…** in VS Code.
2. In Orca Desktop, open **Settings → Remote Orca Servers → Share this computer → Share**. Select **This computer**, create an access link, and copy it.
3. Open **Orca** in the VS Code Activity Bar, choose **Pair Host**, paste the access link, and choose an existing conversation. Keep the access link private.
4. Select text in an editor and run **Orca: Attach Selection to Chat** from the editor context menu or Command Palette. The selection is staged in the draft and the Message field receives focus. Review the draft before sending.

Selected text includes source information when VS Code and its Git integration can supply it. The attachment preview shows the path, lines, source host, workspace, repository, branch, checkout commit, and diff side or working-tree state when available. This information is included with the selection when you send the draft.

Orca Desktop can revoke the access link under **Active links**. **Orca: Forget Paired Host** removes the saved credential from VS Code.

## Remote conversations

The optional CLI companion (see `cli-companion/README.md` in the checkout) opens a named environment already configured in Orca. It reuses that pairing and streams the remote conversation into the sidebar. Pair your local Orca Desktop app first. Local VS Code pairing uses a **This computer** link, and compatible direct Mobile pairing codes are also supported. Relay pairing and legacy terminal sessions are outside the verified setup.

## Build

Use Node.js 24 and npm.

```sh
npm ci
npm run check
npm run package
```

Install the resulting VSIX from VS Code to try a local build. `npm run check` runs strict TypeScript checks for the extension's data and transport modules and executes the Vitest suite. `npm run test:coverage` reports coverage for those modules and the draft raster preview. Packaging runs the checks before bundling.

## Attribution

This extension uses code from [Orca v1.4.284](https://github.com/stablyai/orca/tree/v1.4.284). The upstream MIT license and copyright notice ship with the VSIX in `vendor/LICENSE`. See `THIRD-PARTY-NOTICES.md` and the notices under `vendor/`.
