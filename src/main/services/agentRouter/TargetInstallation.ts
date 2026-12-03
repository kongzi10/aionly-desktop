import { constants } from 'node:fs'
import { access, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { isMac, isWin } from '@main/constant'
import { executeCommand, findExecutableInEnv } from '@main/utils/process'

type ProfileTargetId = 'codex' | 'claude-code' | 'claude-desktop' | 'workbuddy'

const CODEX_BUNDLE_IDS = ['com.openai.codex', 'com.openai.codex.beta']

async function codexWindowsAppInstalled(): Promise<boolean> {
  const packages = await executeCommand(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Get-AppxPackage -Name OpenAI.Codex | Select-Object -ExpandProperty Name'
    ],
    { capture: true, timeout: 5000 }
  ).catch(() => '')
  return packages.split(/\r?\n/).some((name) => name.trim() === 'OpenAI.Codex')
}

async function codexAppInstalled(): Promise<boolean> {
  const folders = ['/Applications', join(homedir(), 'Applications')]
  const nestedFolders = await Promise.all(
    folders.map(async (folder) => {
      const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
      return entries
        .filter((entry) => entry.isDirectory() && !entry.name.endsWith('.app') && !entry.name.startsWith('.'))
        .map((entry) => join(folder, entry.name))
    })
  )
  const candidates = [...folders, ...nestedFolders.flat()].flatMap((folder) =>
    ['Codex.app', 'ChatGPT.app'].map((name) => join(folder, name))
  )
  const spotlight = await executeCommand(
    '/usr/bin/mdfind',
    [CODEX_BUNDLE_IDS.map((id) => `kMDItemCFBundleIdentifier == '${id}'`).join(' || ')],
    { capture: true, timeout: 5000 }
  ).catch(() => '')
  candidates.push(
    ...spotlight
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.endsWith('.app'))
  )

  for (const bundle of new Set(candidates)) {
    const plist = join(bundle, 'Contents', 'Info.plist')
    if (
      !(await stat(plist)
        .then((details) => details.isFile())
        .catch(() => false))
    )
      continue
    // plutil also reads binary plists; the filename alone is not installation evidence.
    const id = await executeCommand('/usr/bin/plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', plist], {
      capture: true,
      timeout: 5000
    }).catch(() => '')
    if (CODEX_BUNDLE_IDS.includes(id.trim())) return true
  }
  return false
}

export async function detectTargetInstallation(targetId: ProfileTargetId): Promise<boolean> {
  if (targetId === 'workbuddy') {
    if (isWin) {
      const paths = await executeCommand(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -match '^WorkBuddy(?:\\s|$)' -and $_.Publisher -match '^Tencent' } | ForEach-Object { if ($_.DisplayIcon) { ($_.DisplayIcon -replace ',\\s*\\d+$','').Trim('"') }; if ($_.InstallLocation) { Join-Path $_.InstallLocation 'WorkBuddy.exe' } }`
        ],
        { capture: true, timeout: 5000 }
      ).catch(() => '')
      for (const candidate of paths
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)) {
        if (
          await stat(candidate)
            .then((details) => details.isFile())
            .catch(() => false)
        )
          return true
      }
    }
    if (isMac) {
      for (const folder of ['/Applications', join(homedir(), 'Applications')]) {
        const name = await executeCommand(
          '/usr/bin/plutil',
          ['-extract', 'CFBundleName', 'raw', '-o', '-', join(folder, 'WorkBuddy.app', 'Contents', 'Info.plist')],
          { capture: true, timeout: 5000 }
        ).catch(() => '')
        if (name.trim() === 'WorkBuddy') return true
      }
    }
    return false
  }
  if (targetId === 'claude-desktop') {
    if (isWin) {
      const query = async (command: string) =>
        executeCommand('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
          capture: true,
          timeout: 5000
        }).catch(() => '')
      const packages = await query('Get-AppxPackage -Name Claude | Select-Object -ExpandProperty Name')
      if (packages.split(/\r?\n/).some((name) => name.trim() === 'Claude')) return true
      const apps = await query('Get-StartApps | Select-Object -ExpandProperty AppID')
      return apps.split(/\r?\n/).some((id) => id.trim() === 'Claude_pzs8sxrjxfjjc!Claude')
    }
    if (isMac) {
      for (const folder of ['/Applications', join(homedir(), 'Applications')]) {
        const id = await executeCommand(
          '/usr/bin/plutil',
          ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', join(folder, 'Claude.app', 'Contents', 'Info.plist')],
          { capture: true, timeout: 5000 }
        ).catch(() => '')
        if (id.trim() === 'com.anthropic.claudefordesktop') return true
      }
    }
    return false
  }
  const command = targetId === 'codex' ? 'codex' : 'claude'
  let executable = await findExecutableInEnv(command)
  if (!executable) {
    const localBin = join(homedir(), '.local', 'bin', command + (isWin ? '.exe' : ''))
    if (
      await access(localBin, constants.X_OK)
        .then(() => true)
        .catch(() => false)
    )
      executable = localBin
  }
  if (executable) {
    const version = await executeCommand(executable, ['--version'], { capture: true, timeout: 5000 }).catch(() => '')
    const expected =
      targetId === 'codex' ? /^codex-cli\s+\d+\.\d+\.\d+\b/m : /^\d+\.\d+\.\d+(?:[-+][^\s]+)?\s+\(Claude Code\)/m
    if (expected.test(version.trim())) return true
  }
  if (targetId !== 'codex') return false
  if (isWin) return codexWindowsAppInstalled()
  return isMac ? codexAppInstalled() : false
}
