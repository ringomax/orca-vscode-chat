# Orca Chat CLI companion

This standalone prototype uses the built-in named environment resolver and authenticated E2EE subscription transport from the official Orca v1.4.284 source at `d02f63665294434d86853308bdff93e484b43ca2`. The bundle does not install a daemon or listen on a port. It uses the same named desktop environment catalog as the stock Orca CLI. The companion neither copies the pairing record nor exports its credential. Orca still controls the authenticated caller and method permissions.

Pair the local Orca Desktop app first. Add this object to your VS Code **user settings** to enable a named environment. Supply deliberately selected absolute paths. The Node executable and unpacked companion must come from a trusted local installation.

```json
{
  "orcaChat.namedEnvironment": {
    "enabled": true,
    "node": "/absolute/path/to/node24",
    "entry": "/absolute/path/to/unpacked/native-chat.mjs",
    "profile": "/absolute/path/to/the/intended/Orca/profile",
    "environment": "review-host"
  }
}
```

The configured environment must already exist under this exact Orca profile. The extension uses a fixed argument array and sends typed JSON parameters over stdin. The companion keeps its CLI caller declaration. A native Send enters the chat's user prompt lane, and the stored journal attributes it to the CLI agent. An owner- or desktop-attributed message would need a supported host-side caller distinction. Do not remove the caller declaration to obtain that attribution.

The executable supports exactly the sidebar's discovery, snapshot, journal and status watches, Send, Stop, current requests, approval and question answers, queue operations session options, agent-reported commands, confirmed clear and compact requests, explicit Bot chat lookup, and a file list scoped to the selected chat’s host-reported workspace. The native host validates fences and method-specific request schemas. Changing a named environment's pairing revision changes the binding. Deleting the environment ends a watch on the next binding check, ordinarily within two seconds. A remote grant revocation is enforced by the host transport. A stock host that refuses an operation is never retried under another identity.

Build from a separate exact-release checkout with its dependencies installed. Run `npm ci` in the extension checkout, then `cli-companion/build-local.sh /absolute/orca-source /absolute/output-directory`. The local tested bundle used Node 24.22.3 on macOS arm64. Disable the user setting and reload the sidebar to return to stock local pairing.

The 0.10.0 companion adds the session-scoped `reveal` and `rewind` operations.
Rewind keeps the stock mutation envelope and journal epoch. The companion
passes stock refusals back to the extension and does not retry the operation.
`reveal` selects the chat in the Desktop instance on the named host when that
instance can publish the tab.

In 0.11.0, the companion adds agent capability discovery, native Fork, and
bounded image preview. Fork starts with the source session's stock status
and checks its provider and worktree before submitting a stock create whose
fork input names the exact source item. The image route accepts the session,
item revision and block index, and resolves the committed attachment path
from that journal item inside the companion.

The 0.12.0 companion advertises scoped child Stop and named file open. It
resolves the selected session's worktree before opening a verified relative
file on its owning Desktop host. It leaves the journal patch in the chat.

Version 0.13.0 advertises the existing atomic fork-with-question contract
explicitly. An older companion can still create an ordinary fork. The
extension may then subscribe to that new session for a confirmed fence
before delivering the question once.

In 0.16.0, `uploadStart`, `uploadAppend`, `uploadCommit` and `uploadAbort`
form a narrow attachment lifecycle. Start checks the selected host's live
status for the named chat, then uses the stock session-bound upload
schema. The VS Code extension holds the returned lease and checks the
owning pane, draft and host before forwarding a bounded sequential chunk.
Orca checks its original authenticated caller on append, commit and abort.
Each operation uses the same named binding and stock client role. Nothing
changes for chats using the older companion.
