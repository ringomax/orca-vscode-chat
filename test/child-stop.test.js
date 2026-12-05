import { expect, test } from 'vitest'
import { childStopIds } from '../src/child-stop'

test('unlabeled older rosters still offer Stop for the eligible running child only', () => {
  expect(childStopIds({
    state: 'monitoring',
    supportsTaskStop: true,
    tasks: [{ id: 'eligible', kind: 'agent' }, { id: 'locked', kind: 'command', stoppable: false }],
    settledTasks: [{ id: 'finished', kind: 'agent' }],
  }, null)).toEqual(['eligible'])
})
