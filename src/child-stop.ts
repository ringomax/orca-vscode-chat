import { structuredSessionBackgroundTasksView } from '../vendor/native-chat/src/shared/agent-session/view/structured-session-background-tasks-view'
import {
  backgroundTaskRowStopId, buildBackgroundTaskGroups, buildBackgroundTaskGroupsFromViews
} from '../vendor/native-chat/src/shared/agent-status/presentation/background-tasks/background-task-roster'
import type { AgentChildRowModel } from '../vendor/native-chat/src/shared/agent-status/presentation/agent-child-row-model'

export function childStopIds(
  state: Parameters<typeof structuredSessionBackgroundTasksView>[0],
  turnId: string | null
): string[] {
  const view = structuredSessionBackgroundTasksView(state, turnId)
  if (!view.supportsStop) return []
  const groups = view.children !== undefined ? buildBackgroundTaskGroupsFromViews(view.children, undefined)
    : buildBackgroundTaskGroups(view.tasks, view.settledTasks, key => key)
  const ids = new Set<string>()
  const visit = (row: AgentChildRowModel) => {
    const id = backgroundTaskRowStopId(row, view.supportsStop)
    if (id) ids.add(id)
    for (const child of row.owned) visit(child)
  }
  for (const group of groups) for (const { row } of group.tasks) visit(row)
  return [...ids]
}
