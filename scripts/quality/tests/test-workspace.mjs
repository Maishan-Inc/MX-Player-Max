import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertWorkspaceDataPath } from '../windows-chrome-paths.mjs'

const repository = fileURLToPath(new URL('../../..', import.meta.url))

export async function createTestWorkspace(t) {
  const parent = assertWorkspaceDataPath(repository, '.release-tmp/quality-tests')
  await mkdir(parent, { recursive: true })
  const workspace = await mkdtemp(join(parent, 'workspace-'))
  t.after(() => rm(assertWorkspaceDataPath(repository, workspace), { recursive: true, force: true }))
  return workspace
}
