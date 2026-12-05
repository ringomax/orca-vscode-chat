// The extension transfers selected text through its own attachment pipeline.
// No native upload or file lease is created for a portable editor draft.
export function reconcileNativeChatStagedDraft(
  _scope: string,
  draft?: { images: readonly unknown[]; pastedTextFiles?: Record<string, unknown> }
): void {
  if (draft?.images.length || Object.keys(draft?.pastedTextFiles ?? {}).length) {
    throw new Error('Native media staging is unavailable in this editor.')
  }
}

// Every portable draft has an empty set of staged native files.
export function moveNativeChatStagedFiles(_from: string, _to: string): void {}
export function releaseNativeChatStagedFiles(_scope: string): void {}
