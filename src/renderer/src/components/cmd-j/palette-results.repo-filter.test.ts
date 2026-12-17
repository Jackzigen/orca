import { describe, expect, it } from 'vitest'
import { buildSettingsNavigationMetadata } from '@/components/settings/navigation/useSettingsNavigationMetadata'
import { buildCmdJSettingsResults, rankCmdJMiddleResults } from '@/components/cmd-j/palette-results'
import {
  buildPaletteFilterPredicate,
  type PaletteFilterPredicate
} from '@/components/cmd-j/palette-filter'
import type { PaletteFilterModel } from '@/components/cmd-j/palette-filter-options'
import type { Repo } from '../../../../shared/repository/repo-types'

const remoteRepo: Repo = {
  id: 'remote-1',
  path: '/srv/monorepo',
  displayName: 'monorepo',
  badgeColor: '#000000',
  addedAt: 0,
  kind: 'folder'
}

const sections = buildSettingsNavigationMetadata({
  isMac: true,
  isWindows: false,
  isWebClient: false,
  repos: [remoteRepo]
})

const model: PaletteFilterModel = {
  hosts: [],
  repositories: [],
  repoIdsByProjectKey: new Map(),
  // The project's checkout lives on another paired machine, so a host chip for ssh:remote hides it.
  hostIdsByRepoId: new Map([['remote-1', new Set(['ssh:other'])]]),
  repoById: new Map(),
  defaultHostId: 'local'
}

function hostFilterPredicate(): PaletteFilterPredicate {
  const predicate = buildPaletteFilterPredicate({ hostIds: ['ssh:remote'], repoIds: [] }, model)
  expect(predicate, 'host filter must be active').not.toBeNull()
  return predicate!
}

describe('Cmd+J per-project Settings results under the palette filter', () => {
  it('drops the filtered-out project from Settings results when a host filter is active', () => {
    const settingsResults = buildCmdJSettingsResults(sections)
    const results = rankCmdJMiddleResults({
      query: 'monorepo',
      settingsResults,
      actionResults: [],
      filterPredicate: hostFilterPredicate()
    })
    expect(results.map((result) => result.id)).not.toContain('settings:repo-remote-1')
  })

  it('keeps the project when the repo filter selects its repo', () => {
    const settingsResults = buildCmdJSettingsResults(sections)
    const predicate = buildPaletteFilterPredicate({ hostIds: [], repoIds: ['remote-1'] }, model)!
    const results = rankCmdJMiddleResults({
      query: 'monorepo',
      settingsResults,
      actionResults: [],
      filterPredicate: predicate
    })
    expect(results.find((result) => result.id === 'settings:repo-remote-1')?.qualityClass).toBe(
      'exact-intent'
    )
  })

  it('keeps per-project Settings pages ranked when no filter is active', () => {
    const settingsResults = buildCmdJSettingsResults(sections)
    const results = rankCmdJMiddleResults({
      query: 'monorepo',
      settingsResults,
      actionResults: [],
      filterPredicate: null
    })
    expect(results[0]).toMatchObject({ id: 'settings:repo-remote-1', qualityClass: 'exact-intent' })
  })

  it('never applies the repo filter to global Settings pages', () => {
    const settingsResults = buildCmdJSettingsResults(sections)
    const results = rankCmdJMiddleResults({
      query: 'terminal settings',
      settingsResults,
      actionResults: [],
      filterPredicate: hostFilterPredicate()
    })
    expect(results.map((result) => result.id)).toContain('settings:terminal')
  })
})
