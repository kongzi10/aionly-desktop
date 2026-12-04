import fs from 'node:fs'
import { arch, homedir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import type { TokenUsageData } from '@cherrystudio/analytics-client'
import { loggerService } from '@logger'
import { isLinux, isMac, isPortable, isWin } from '@main/constant'
import { generateSignature } from '@main/integration/marketapi'
import { ConfigFileWatcher } from '@main/services/agentRouter/ConfigFileWatcher'
import anthropicService from '@main/services/AnthropicService'
import { getIpCountry } from '@main/utils/ipService'
import {
  autoDiscoverGitBash,
  getBinaryPath,
  getGitBashPathInfo,
  isBinaryExists,
  runInstallScript,
  validateGitBashPath
} from '@main/utils/process'
import { handleZoomFactor } from '@main/utils/zoom'
import type { SpanEntity, TokenUsage } from '@mcp-trace/trace-core'
import type {
  AgentRouteModel,
  AgentRouteRef,
  AgentRouterTargetId,
  ApplyClaudeDesktopProfileRequest,
  CreateAgentRouteRequest,
  CreateAgentRouteTemplateRequest,
  DeleteClaudeCodeProfileRequest,
  DeleteCodexProfileRequest,
  NamedAgentRouterCredential,
  PreviewClaudeCodeRouteRequest,
  PreviewCodexRouteRequest,
  SaveClaudeCodeProfileRequest,
  SaveClaudeDesktopProfileRequest,
  SaveCodexProfileRequest,
  UpdateAgentRouteRequest,
  WorkBuddyEdition
} from '@shared/agentRouter'
import type { UpgradeChannel } from '@shared/config/constant'
import { APP_API_HOST, HOME_APP_DIR, MIN_WINDOW_HEIGHT, MIN_WINDOW_WIDTH } from '@shared/config/constant'
import type { LocalTransferConnectPayload } from '@shared/config/types'
import { IpcChannel } from '@shared/IpcChannel'
import { extractPdfText } from '@shared/utils/pdf'
import type {
  AgentPersistedMessage,
  FileMetadata,
  Notification,
  OcrProvider,
  Provider,
  Shortcut,
  SupportedOcrFile,
  ThemeMode
} from '@types'
import checkDiskSpace from 'check-disk-space'
import type { ProxyConfig } from 'electron'
import { BrowserWindow, dialog, ipcMain, nativeTheme, session, shell, systemPreferences, webContents } from 'electron'

import { AgentRouterService } from './services/agentRouter'
import { ClaudeDesktopProfiles } from './services/agentRouter/ClaudeDesktopProfiles'
import { claudeDesktopConfigRoot, ClaudeDesktopService } from './services/agentRouter/ClaudeDesktopService'
import { ProfileConfigPaths } from './services/agentRouter/ProfileConfigPaths'
import { detectTargetInstallation } from './services/agentRouter/TargetInstallation'
import { getTargetDetector } from './services/agentRouter/TargetRegistry'
import { agentMessageRepository } from './services/agents/database'
import { skillService } from './services/agents/skills/SkillService'
import { analyticsService } from './services/AnalyticsService'
import { apiServerService } from './services/ApiServerService'
import appService from './services/AppService'
import AppUpdater from './services/AppUpdater'
import BackupManager from './services/BackupManager'
import { codeToolsService } from './services/CodeToolsService'
import { ConfigKeys, configManager } from './services/ConfigManager'
import CopilotService from './services/CopilotService'
import DxtService from './services/DxtService'
import { ExportService } from './services/ExportService'
import { externalAppsService } from './services/ExternalAppsService'
import { fileStorage as fileManager } from './services/FileStorage'
import FileService from './services/FileSystemService'
import KnowledgeService from './services/KnowledgeService'
import { lanTransferClientService } from './services/lanTransfer'
import { localTransferService } from './services/LocalTransferService'
import MarketOAuthService from './services/MarketOAuthService'
import mcpService from './services/MCPService'
import MemoryService from './services/memory/MemoryService'
import { openTraceWindow, setTraceWindowTitle } from './services/NodeTraceService'
import NotificationService from './services/NotificationService'
import * as NutstoreService from './services/NutstoreService'
import ObsidianVaultService from './services/ObsidianVaultService'
import { ocrService } from './services/ocr/OcrService'
import { openClawService } from './services/OpenClawService'
import { isOvmsSupported } from './services/OvmsManager'
import powerMonitorService from './services/PowerMonitorService'
import { proxyManager } from './services/ProxyManager'
import { pythonService } from './services/PythonService'
import { FileServiceManager } from './services/remotefile/FileServiceManager'
import { searchService } from './services/SearchService'
import { isSafeExternalUrl } from './services/security'
import { SelectionService } from './services/SelectionService'
import { registerShortcuts, unregisterAllShortcuts } from './services/ShortcutService'
import {
  addEndMessage,
  addStreamMessage,
  bindTopic,
  cleanHistoryTrace,
  cleanLocalData,
  cleanTopic,
  getEntity,
  getSpans,
  saveEntity,
  saveSpans,
  tokenUsage
} from './services/SpanCacheService'
import storeSyncService from './services/StoreSyncService'
import { themeService } from './services/ThemeService'
import { getProfilePartition, getUserProfileService } from './services/UserProfileService'
import VertexAIService from './services/VertexAIService'
import { downloadVeryClaw } from './services/VeryClawDownloadService'
import { openVeryClaw } from './services/VeryClawService'
import { setOpenLinkExternal } from './services/WebviewService'
import { windowService } from './services/WindowService'
import { calculateDirectorySize, getDataPath, getResourcePath } from './utils'
import { decrypt, encrypt } from './utils/aes'
import {
  getCacheDir,
  getConfigDir,
  getFilesDir,
  getNotesDir,
  hasWritePermission,
  isPathInside,
  untildify
} from './utils/file'
import { updateAppDataConfig } from './utils/init'
import { getCpuName, getDeviceType, getHostname } from './utils/system'
import { compress, decompress } from './utils/zip'

const logger = loggerService.withContext('IPC')

const backupManager = new BackupManager()
const exportService = new ExportService()
const obsidianVaultService = new ObsidianVaultService()
const vertexAIService = VertexAIService.getInstance()
const memoryService = MemoryService.getInstance()
const dxtService = new DxtService()

export async function registerIpc(mainWindow: BrowserWindow, app: Electron.App) {
  // Client files are device-wide; draft libraries and credentials belong to an account.
  const claudeDesktop = new ClaudeDesktopService({
    configRoot: claudeDesktopConfigRoot(),
    backupRoot: path.join(app.getPath('userData'), 'agent-router', 'claude-desktop-backups')
  })
  let desktopProfileId: string | undefined
  let desktopProfiles: ClaudeDesktopProfiles
  const getDesktopProfiles = () => {
    const profile = getUserProfileService().getActiveProfile()
    if (!profile) throw new Error('Profile is not active')
    if (!desktopProfiles || desktopProfileId !== profile.id) {
      desktopProfiles = new ClaudeDesktopProfiles(getDataPath('agent-router'))
      desktopProfileId = profile.id
    }
    return desktopProfiles
  }
  ipcMain.handle(IpcChannel.AgentRouter_ListClaudeDesktopProfiles, (_, accountId: string) =>
    getDesktopProfiles().list(accountId)
  )
  ipcMain.handle(
    IpcChannel.AgentRouter_SaveClaudeDesktopProfile,
    (_, accountId: string, request: SaveClaudeDesktopProfileRequest) => getDesktopProfiles().save(accountId, request)
  )
  ipcMain.handle(IpcChannel.AgentRouter_DeleteClaudeDesktopProfile, (_, accountId: string, profileId: string) =>
    getDesktopProfiles().remove(accountId, profileId)
  )
  ipcMain.handle(IpcChannel.AgentRouter_InspectClaudeDesktop, () => claudeDesktop.inspect())
  ipcMain.handle(IpcChannel.AgentRouter_ApplyClaudeDesktop, (_, request: ApplyClaudeDesktopProfileRequest) =>
    getDesktopProfiles().apply(
      request.accountId,
      request.profileId,
      request.expectedRevision,
      claudeDesktop,
      APP_API_HOST
    )
  )
  ipcMain.handle(IpcChannel.AgentRouter_RestoreClaudeDesktopOfficial, (_, revision: string) =>
    claudeDesktop.restoreOfficial(revision)
  )
  ipcMain.handle(IpcChannel.AgentRouter_RestoreClaudeDesktopBackup, (_, id: string, revision: string) =>
    claudeDesktop.restoreBackup(id, revision)
  )
  let agentRouterProfileId: string | null = null
  let agentRouter: AgentRouterService | null = null
  const getAgentRouter = (): AgentRouterService => {
    const profile = getUserProfileService().getActiveProfile()
    if (!profile) throw new Error('Profile is not active')
    if (!agentRouter || agentRouterProfileId !== profile.id) {
      agentRouter = new AgentRouterService({ dataRoot: getDataPath('agent-router') })
      agentRouterProfileId = profile.id
    }
    return agentRouter
  }

  const workBuddyConfigPaths = getTargetDetector('workbuddy').defaultConfigPaths()
  let workBuddyConfigPath =
    workBuddyConfigPaths.find((configPath) => fs.existsSync(configPath)) ?? workBuddyConfigPaths[0]
  let workBuddyEdition: WorkBuddyEdition = workBuddyConfigPath === workBuddyConfigPaths[1] ? 'overseas' : 'domestic'
  const workBuddyConfigPathByEdition: Record<WorkBuddyEdition, string> = {
    domestic: workBuddyConfigPaths[0],
    overseas: workBuddyConfigPaths[1]
  }
  const profileConfigPaths = new ProfileConfigPaths()
  const backupConfigPathFor = (targetId: AgentRouterTargetId): string =>
    targetId === 'claude-code'
      ? profileConfigPaths.claudeCode
      : targetId === 'codex'
        ? profileConfigPaths.codex
        : workBuddyConfigPath
  const workBuddyConfigWatcher = new ConfigFileWatcher(() => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IpcChannel.AgentRouter_TargetChanged, 'workbuddy')
    }
  })
  const claudeCodeConfigWatcher = new ConfigFileWatcher(() => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IpcChannel.AgentRouter_TargetChanged, 'claude-code')
    }
  })
  const codexConfigWatcher = new ConfigFileWatcher(() => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IpcChannel.AgentRouter_TargetChanged, 'codex')
    }
  })
  const watchWorkBuddyConfig = () => {
    if (!workBuddyConfigWatcher.watch(workBuddyConfigPath)) {
      logger.warn(`Unable to watch WorkBuddy config directory: ${path.dirname(workBuddyConfigPath)}`)
    }
  }
  const watchClaudeCodeConfig = () => {
    if (!claudeCodeConfigWatcher.watch(profileConfigPaths.claudeCode)) {
      logger.warn(`Unable to watch Claude Code config directory: ${path.dirname(profileConfigPaths.claudeCode)}`)
    }
  }
  const watchCodexConfig = () => {
    if (!codexConfigWatcher.watch(profileConfigPaths.codex)) {
      logger.warn(`Unable to watch Codex config directory: ${path.dirname(profileConfigPaths.codex)}`)
    }
  }
  watchWorkBuddyConfig()
  watchClaudeCodeConfig()
  watchCodexConfig()
  mainWindow.once('closed', () => {
    workBuddyConfigWatcher.close()
    claudeCodeConfigWatcher.close()
    codexConfigWatcher.close()
  })

  ipcMain.handle(IpcChannel.AgentRouter_SelectConfig, async (_, targetId: AgentRouterTargetId) => {
    if (targetId !== 'workbuddy' && targetId !== 'claude-code' && targetId !== 'codex') return null
    const isClaudeCode = targetId === 'claude-code'
    const isCodex = targetId === 'codex'
    if (isCodex || isClaudeCode) await profileConfigPaths.resolve()
    const currentPath = isCodex
      ? profileConfigPaths.codex
      : isClaudeCode
        ? profileConfigPaths.claudeCode
        : workBuddyConfigPath
    const result = await dialog.showOpenDialog(mainWindow, {
      title: isCodex
        ? 'Select Codex config.toml'
        : isClaudeCode
          ? 'Select Claude Code settings.json'
          : 'Select WorkBuddy models.json',
      properties: ['openFile'],
      defaultPath: currentPath,
      filters: isCodex ? [{ name: 'TOML', extensions: ['toml'] }] : [{ name: 'JSON', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePaths[0]) return null
    const configPath = path.resolve(result.filePaths[0])
    if (isCodex) {
      profileConfigPaths.select('codex', configPath)
      watchCodexConfig()
    } else if (isClaudeCode) {
      profileConfigPaths.select('claude-code', configPath)
      watchClaudeCodeConfig()
    } else {
      workBuddyConfigPath = configPath
      workBuddyEdition = configPath.toLowerCase().includes('.workbuddy-ai') ? 'overseas' : 'domestic'
      watchWorkBuddyConfig()
    }
    return configPath
  })
  ipcMain.handle(IpcChannel.AgentRouter_SetWorkBuddyEdition, (_, edition: WorkBuddyEdition) => {
    if (edition !== 'domestic' && edition !== 'overseas') {
      throw new Error('Invalid WorkBuddy edition')
    }
    workBuddyEdition = edition
    workBuddyConfigPath = workBuddyConfigPathByEdition[edition]
    watchWorkBuddyConfig()
    return workBuddyConfigPath
  })
  ipcMain.handle(
    IpcChannel.AgentRouter_InspectTarget,
    async (_, targetId: AgentRouterTargetId, accountId?: string, refreshEnvironment = false) => {
      if (targetId === 'workbuddy') {
        workBuddyConfigWatcher.ensureWatching(workBuddyConfigPath)
        const [snapshot, installed] = await Promise.all([
          getAgentRouter().inspectTarget('workbuddy', workBuddyConfigPath, accountId, workBuddyEdition),
          detectTargetInstallation('workbuddy')
        ])
        return { ...snapshot, installed }
      }
      if (targetId === 'claude-code' || targetId === 'codex') {
        const previousClaudeCodePath = profileConfigPaths.claudeCode
        const previousCodexPath = profileConfigPaths.codex
        await profileConfigPaths.resolve(refreshEnvironment === true)
        if (
          previousClaudeCodePath !== profileConfigPaths.claudeCode ||
          (refreshEnvironment === true && targetId === 'claude-code')
        )
          watchClaudeCodeConfig()
        if (previousCodexPath !== profileConfigPaths.codex || (refreshEnvironment === true && targetId === 'codex'))
          watchCodexConfig()
        const [snapshot, installed] = await Promise.all([
          targetId === 'codex'
            ? getAgentRouter().inspectCodexTarget(profileConfigPaths.codex, profileConfigPaths.codexAuth, accountId)
            : getAgentRouter().inspectClaudeCodeTarget(profileConfigPaths.claudeCode, accountId),
          detectTargetInstallation(targetId)
        ])
        return { ...snapshot, installed }
      }
      return null
    }
  )
  ipcMain.handle(IpcChannel.AgentRouter_IdentifyConfig, (_, filePath: string) =>
    getAgentRouter().identifyConfig(filePath)
  )
  ipcMain.handle(IpcChannel.AgentRouter_GetRouteConfig, (_, accountId: string) =>
    getAgentRouter().getRouteConfig(accountId, 'workbuddy', workBuddyConfigPath, workBuddyEdition)
  )
  ipcMain.handle(
    IpcChannel.AgentRouter_ListAgentCredentialSummaries,
    (_, accountId: string, knownCredentials?: NamedAgentRouterCredential[]) =>
      getAgentRouter().listAgentCredentialSummaries(accountId, 'workbuddy', knownCredentials, workBuddyEdition)
  )
  ipcMain.handle(IpcChannel.AgentRouter_ResolveAgentRouteCredential, (_, accountId: string, route: AgentRouteRef) =>
    getAgentRouter().resolveAgentRouteCredential(accountId, 'workbuddy', route, workBuddyEdition)
  )
  ipcMain.handle(IpcChannel.AgentRouter_SaveRouteModels, (_, accountId: string, models: AgentRouteModel[]) =>
    getAgentRouter().saveRouteModels(accountId, 'workbuddy', models, workBuddyEdition)
  )
  ipcMain.handle(IpcChannel.AgentRouter_CreateAgentRoute, (_, accountId: string, request: CreateAgentRouteRequest) =>
    getAgentRouter().createAgentRoute(accountId, 'workbuddy', request, workBuddyEdition)
  )
  ipcMain.handle(
    IpcChannel.AgentRouter_UpdateAgentRoute,
    (_, accountId: string, route: AgentRouteRef, request: UpdateAgentRouteRequest) =>
      getAgentRouter().updateAgentRoute(accountId, 'workbuddy', route, request, workBuddyEdition)
  )
  ipcMain.handle(IpcChannel.AgentRouter_RemoveRouteModels, (_, accountId: string, routes: AgentRouteRef[]) =>
    getAgentRouter().removeRouteModels(accountId, 'workbuddy', routes, workBuddyEdition)
  )
  ipcMain.handle(
    IpcChannel.AgentRouter_ListGlobalTemplates,
    (_, accountId: string, knownCredentials?: NamedAgentRouterCredential[]) =>
      getAgentRouter().listGlobalTemplates(accountId, 'workbuddy', knownCredentials, workBuddyEdition)
  )
  ipcMain.handle(
    IpcChannel.AgentRouter_CreateGlobalTemplate,
    (_, accountId: string, request: CreateAgentRouteTemplateRequest) =>
      getAgentRouter().createGlobalTemplate(accountId, request, workBuddyEdition)
  )
  ipcMain.handle(IpcChannel.AgentRouter_DeleteGlobalTemplate, (_, accountId: string, templateId: string) =>
    getAgentRouter().deleteGlobalTemplate(accountId, templateId, workBuddyEdition)
  )
  ipcMain.handle(
    IpcChannel.AgentRouter_CopyTemplatesToAgent,
    (_, accountId: string, targetId: AgentRouterTargetId, templateIds: string[]) =>
      getAgentRouter().copyTemplatesToAgent(accountId, targetId, templateIds, workBuddyEdition)
  )
  ipcMain.handle(IpcChannel.AgentRouter_ListAppliedWorkBuddyRoutes, () =>
    getAgentRouter().listAppliedWorkBuddyRoutes(workBuddyConfigPath)
  )
  ipcMain.handle(IpcChannel.AgentRouter_PreviewWorkBuddyRoutes, (_, request) =>
    getAgentRouter().previewWorkBuddyRoutes(workBuddyConfigPath, request, workBuddyEdition)
  )
  ipcMain.handle(IpcChannel.AgentRouter_ListClaudeCodeProfiles, (_, accountId: string) =>
    getAgentRouter().listClaudeCodeProfiles(accountId)
  )
  ipcMain.handle(
    IpcChannel.AgentRouter_SaveClaudeCodeProfile,
    (_, accountId: string, request: SaveClaudeCodeProfileRequest) =>
      getAgentRouter().saveClaudeCodeProfile(accountId, request)
  )
  ipcMain.handle(IpcChannel.AgentRouter_DeleteClaudeCodeProfile, (_, request: DeleteClaudeCodeProfileRequest) =>
    getAgentRouter().deleteClaudeCodeProfile(profileConfigPaths.claudeCode, request.accountId, request.profileId)
  )
  ipcMain.handle(IpcChannel.AgentRouter_PreviewClaudeCodeRoute, async (_, request: PreviewClaudeCodeRouteRequest) => {
    await profileConfigPaths.resolve()
    return getAgentRouter().previewClaudeCodeRoute(profileConfigPaths.claudeCode, request)
  })
  ipcMain.handle(IpcChannel.AgentRouter_ListCodexProfiles, (_, accountId: string) =>
    getAgentRouter().listCodexProfiles(accountId)
  )
  ipcMain.handle(IpcChannel.AgentRouter_SaveCodexProfile, (_, accountId: string, request: SaveCodexProfileRequest) =>
    getAgentRouter().saveCodexProfile(accountId, request)
  )
  ipcMain.handle(IpcChannel.AgentRouter_DeleteCodexProfile, (_, request: DeleteCodexProfileRequest) =>
    getAgentRouter().deleteCodexProfile(
      profileConfigPaths.codex,
      profileConfigPaths.codexAuth,
      request.accountId,
      request.profileId
    )
  )
  ipcMain.handle(IpcChannel.AgentRouter_PreviewCodexRoute, async (_, request: PreviewCodexRouteRequest) => {
    await profileConfigPaths.resolve()
    return getAgentRouter().previewCodexRoute(profileConfigPaths.codex, profileConfigPaths.codexAuth, request)
  })
  ipcMain.handle(IpcChannel.AgentRouter_Apply, async (_, request) => {
    const result = await getAgentRouter().apply(request)
    if (result.targetId === 'claude-code') watchClaudeCodeConfig()
    else if (result.targetId === 'codex') watchCodexConfig()
    else watchWorkBuddyConfig()
    return result
  })
  ipcMain.handle(IpcChannel.AgentRouter_ListBackups, async (_, targetId: AgentRouterTargetId) => {
    if (targetId === 'codex' || targetId === 'claude-code') await profileConfigPaths.resolve()
    return getAgentRouter().listBackups(backupConfigPathFor(targetId))
  })
  ipcMain.handle(
    IpcChannel.AgentRouter_Rollback,
    async (_, targetId: AgentRouterTargetId, backupId: string, expectedRevision: string) => {
      if (targetId === 'codex' || targetId === 'claude-code') await profileConfigPaths.resolve()
      return getAgentRouter().rollback(targetId, backupConfigPathFor(targetId), backupId, expectedRevision)
    }
  )
  const appUpdater = new AppUpdater()
  const notificationService = new NotificationService()

  // Register shutdown handlers
  powerMonitorService.registerShutdownHandler(() => {
    appUpdater.setAutoUpdate(false)
  })

  powerMonitorService.registerShutdownHandler(() => {
    const mw = windowService.getMainWindow()
    if (mw && !mw.isDestroyed()) {
      mw.webContents.send(IpcChannel.App_SaveData)
    }
  })

  const checkMainWindow = () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      throw new Error('Main window does not exist or has been destroyed')
    }
  }

  ipcMain.handle(IpcChannel.App_Info, () => ({
    version: app.getVersion(),
    isPackaged: app.isPackaged,
    appPath: app.getAppPath(),
    filesPath: getFilesDir(),
    notesPath: getNotesDir(),
    configPath: getConfigDir(),
    appDataPath: app.getPath('userData'),
    resourcesPath: getResourcePath(),
    logsPath: logger.getLogsDir(),
    arch: arch(),
    platform: process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'MacOS' : 'Linux',
    isPortable: isWin && 'PORTABLE_EXECUTABLE_DIR' in process.env,
    installPath: path.dirname(app.getPath('exe'))
  }))

  ipcMain.handle(IpcChannel.App_GetWebviewPreloadPath, () => {
    // Return preload path for webview as a file URL
    let preloadPath: string
    if (app.isPackaged) {
      // Production: use unpacked preload path (required for webview to access)
      preloadPath = path.join(process.resourcesPath, 'app.asar.unpacked/out/preload/index.js')

      // 添加诊断日志
      const fileExists = fs.existsSync(preloadPath)
      loggerService.withContext('WebviewPreload').info('Checking webview preload path', {
        path: preloadPath,
        exists: fileExists,
        resourcesPath: process.resourcesPath,
        appPath: app.getAppPath()
      })

      if (!fileExists) {
        loggerService.withContext('WebviewPreload').error('Webview preload file not found!', {
          expectedPath: preloadPath
        })
      }
    } else {
      // Development: use out directory
      preloadPath = path.join(app.getAppPath(), 'out/preload/index.js')
    }
    // Convert to file URL (handles Windows paths correctly)
    const fileUrl = pathToFileURL(preloadPath).href
    loggerService.withContext('WebviewPreload').info('Webview preload URL', { fileUrl })
    return fileUrl
  })

  ipcMain.handle(IpcChannel.App_Proxy, async (_, proxy: string, bypassRules?: string) => {
    let proxyConfig: ProxyConfig

    if (proxy === 'system') {
      // system proxy will use the system filter by themselves
      proxyConfig = { mode: 'system' }
    } else if (proxy) {
      proxyConfig = { mode: 'fixed_servers', proxyRules: proxy, proxyBypassRules: bypassRules }
    } else {
      proxyConfig = { mode: 'direct' }
    }

    await proxyManager.configureProxy(proxyConfig)
  })

  ipcMain.handle(IpcChannel.App_Reload, () => mainWindow.reload())
  ipcMain.handle(IpcChannel.App_Quit, () => app.quit())
  ipcMain.handle(IpcChannel.Open_Website, (_, url: string) => {
    if (!isSafeExternalUrl(url)) {
      logger.warn(`Blocked shell.openExternal for untrusted URL scheme: ${url}`)
      return
    }
    return shell.openExternal(url)
  })

  // Update
  ipcMain.handle(IpcChannel.App_QuitAndInstall, () => appUpdater.quitAndInstall())

  // language
  ipcMain.handle(IpcChannel.App_SetLanguage, (_, language) => {
    configManager.setLanguage(language)
  })

  // spell check
  ipcMain.handle(IpcChannel.App_SetEnableSpellCheck, (_, isEnable: boolean) => {
    // disable spell check for all webviews
    const webviews = webContents.getAllWebContents()
    webviews.forEach((webview) => {
      webview.session.setSpellCheckerEnabled(isEnable)
    })
  })

  // spell check languages
  ipcMain.handle(IpcChannel.App_SetSpellCheckLanguages, (_, languages: string[]) => {
    if (languages.length === 0) {
      return
    }
    const windows = BrowserWindow.getAllWindows()
    windows.forEach((window) => {
      window.webContents.session.setSpellCheckerLanguages(languages)
    })
    configManager.set('spellCheckLanguages', languages)
  })

  // launch on boot
  ipcMain.handle(IpcChannel.App_SetLaunchOnBoot, async (_, isLaunchOnBoot: boolean) => {
    await appService.setAppLaunchOnBoot(isLaunchOnBoot)
  })

  // launch to tray
  ipcMain.handle(IpcChannel.App_SetLaunchToTray, (_, isActive: boolean) => {
    configManager.setLaunchToTray(isActive)
  })

  // tray
  ipcMain.handle(IpcChannel.App_SetTray, (_, isActive: boolean) => {
    configManager.setTray(isActive)
  })

  // to tray on close
  ipcMain.handle(IpcChannel.App_SetTrayOnClose, (_, isActive: boolean) => {
    configManager.setTrayOnClose(isActive)
  })

  // auto update
  ipcMain.handle(IpcChannel.App_SetAutoUpdate, (_, isActive: boolean) => {
    appUpdater.setAutoUpdate(isActive)
    configManager.setAutoUpdate(isActive)
  })

  ipcMain.handle(IpcChannel.App_SetTestPlan, async (_, isActive: boolean) => {
    logger.info(`set test plan: ${isActive}`)
    if (isActive !== configManager.getTestPlan()) {
      appUpdater.cancelDownload()
      configManager.setTestPlan(isActive)
    }
  })

  ipcMain.handle(IpcChannel.App_SetTestChannel, async (_, channel: UpgradeChannel) => {
    logger.info(`set test channel: ${channel}`)
    if (channel !== configManager.getTestChannel()) {
      appUpdater.cancelDownload()
      configManager.setTestChannel(channel)
    }
  })

  ipcMain.handle(IpcChannel.AgentMessage_PersistExchange, async (_event, payload) => {
    try {
      return await agentMessageRepository.persistExchange(payload)
    } catch (error) {
      logger.error('Failed to persist agent session messages', error as Error)
      throw error
    }
  })

  ipcMain.handle(
    IpcChannel.AgentMessage_GetHistory,
    async (_event, { sessionId }: { sessionId: string }): Promise<AgentPersistedMessage[]> => {
      try {
        return await agentMessageRepository.getSessionHistory(sessionId)
      } catch (error) {
        logger.error('Failed to get agent session history', error as Error)
        throw error
      }
    }
  )

  //only for mac
  if (isMac) {
    ipcMain.handle(IpcChannel.App_MacIsProcessTrusted, (): boolean => {
      return systemPreferences.isTrustedAccessibilityClient(false)
    })

    //return is only the current state, not the new state
    ipcMain.handle(IpcChannel.App_MacRequestProcessTrust, (): boolean => {
      return systemPreferences.isTrustedAccessibilityClient(true)
    })
  }

  ipcMain.handle(IpcChannel.App_SetFullScreen, (_, value: boolean): void => {
    mainWindow.setFullScreen(value)
  })

  ipcMain.handle(IpcChannel.App_IsFullScreen, (): boolean => {
    return mainWindow.isFullScreen()
  })

  // Get IP Country
  ipcMain.handle(IpcChannel.App_GetIpCountry, async () => {
    return getIpCountry()
  })

  ipcMain.handle(IpcChannel.Config_Set, (_, key: string, value: any, isNotify: boolean = false) => {
    configManager.set(key, value, isNotify)
  })

  ipcMain.handle(IpcChannel.Config_Get, (_, key: string) => {
    return configManager.get(key)
  })

  // theme
  ipcMain.handle(IpcChannel.App_SetTheme, (_, theme: ThemeMode) => {
    themeService.setTheme(theme)
  })

  ipcMain.handle(IpcChannel.App_GetTheme, () => {
    return nativeTheme.shouldUseDarkColors ? ('dark' as ThemeMode) : ('light' as ThemeMode)
  })

  ipcMain.handle(IpcChannel.App_HandleZoomFactor, (_, delta: number, reset: boolean = false) => {
    const windows = BrowserWindow.getAllWindows()
    handleZoomFactor(windows, delta, reset)
    return configManager.getZoomFactor()
  })

  // clear cache
  ipcMain.handle(IpcChannel.App_ClearCache, async () => {
    const sessions = [session.defaultSession, session.fromPartition(getProfilePartition('webview'))]

    try {
      await Promise.all(
        sessions.map(async (session) => {
          await session.clearCache()
          await session.clearStorageData({
            storages: ['cookies', 'filesystem', 'shadercache', 'websql', 'serviceworkers', 'cachestorage']
          })
        })
      )
      await fileManager.clearTemp()
      // do not clear logs for now
      // TODO clear logs
      // await fs.writeFileSync(log.transports.file.getFile().path, '')
      return { success: true }
    } catch (error: any) {
      logger.error('Failed to clear cache:', error)
      return { success: false, error: error.message }
    }
  })

  // get cache size
  ipcMain.handle(IpcChannel.App_GetCacheSize, async () => {
    const cachePath = getCacheDir()
    logger.info(`Calculating cache size for path: ${cachePath}`)

    try {
      const sizeInBytes = await calculateDirectorySize(cachePath)
      const sizeInMB = (sizeInBytes / (1024 * 1024)).toFixed(2)
      return `${sizeInMB}`
    } catch (error: any) {
      logger.error(`Failed to calculate cache size for ${cachePath}: ${error.message}`)
      return '0'
    }
  })

  let preventQuitListener: ((event: Electron.Event) => void) | null = null
  ipcMain.handle(IpcChannel.App_SetStopQuitApp, (_, stop: boolean = false, reason: string = '') => {
    if (stop) {
      // Only add listener if not already added
      if (!preventQuitListener) {
        preventQuitListener = (event: Electron.Event) => {
          event.preventDefault()
          void notificationService.sendNotification({
            title: reason,
            message: reason
          } as Notification)
        }
        app.on('before-quit', preventQuitListener)
      }
    } else {
      // Remove listener if it exists
      if (preventQuitListener) {
        app.removeListener('before-quit', preventQuitListener)
        preventQuitListener = null
      }
    }
  })

  // Select app data path
  ipcMain.handle(IpcChannel.App_Select, async (_, options: Electron.OpenDialogOptions) => {
    try {
      const { canceled, filePaths } = await dialog.showOpenDialog(options)
      if (canceled || filePaths.length === 0) {
        return null
      }
      return filePaths[0]
    } catch (error: any) {
      logger.error('Failed to select app data path:', error)
      return null
    }
  })

  ipcMain.handle(IpcChannel.App_HasWritePermission, async (_, filePath: string) => {
    const hasPermission = await hasWritePermission(filePath)
    return hasPermission
  })

  ipcMain.handle(IpcChannel.App_ResolvePath, async (_, filePath: string) => {
    return path.resolve(untildify(filePath))
  })

  // Check if a path is inside another path (proper parent-child relationship)
  ipcMain.handle(IpcChannel.App_IsPathInside, async (_, childPath: string, parentPath: string) => {
    return isPathInside(childPath, parentPath)
  })

  // Set app data path
  ipcMain.handle(IpcChannel.App_SetAppDataPath, async (_, filePath: string) => {
    updateAppDataConfig(filePath)
    app.setPath('userData', filePath)
  })

  ipcMain.handle(IpcChannel.App_GetDataPathFromArgs, () => {
    return process.argv
      .slice(1)
      .find((arg) => arg.startsWith('--new-data-path='))
      ?.split('--new-data-path=')[1]
  })

  ipcMain.handle(IpcChannel.App_FlushAppData, async () => {
    for (const w of BrowserWindow.getAllWindows()) {
      w.webContents.session.flushStorageData()
      await w.webContents.session.cookies.flushStore()
      await w.webContents.session.closeAllConnections()
    }

    session.defaultSession.flushStorageData()
    await session.defaultSession.cookies.flushStore()
    await session.defaultSession.closeAllConnections()
  })

  ipcMain.handle(IpcChannel.App_IsNotEmptyDir, async (_, path: string) => {
    return fs.readdirSync(path).length > 0
  })

  // Copy user data to new location
  ipcMain.handle(IpcChannel.App_Copy, async (_, oldPath: string, newPath: string, occupiedDirs: string[] = []) => {
    try {
      await fs.promises.cp(oldPath, newPath, {
        recursive: true,
        filter: (src) => {
          if (occupiedDirs.some((dir) => src.startsWith(path.resolve(dir)))) {
            return false
          }
          return true
        }
      })
      return { success: true }
    } catch (error: any) {
      logger.error('Failed to copy user data:', error)
      return { success: false, error: error.message }
    }
  })

  // Relaunch app
  ipcMain.handle(IpcChannel.App_RelaunchApp, (_, options?: Electron.RelaunchOptions) => {
    // Fix for .AppImage
    if (isLinux && process.env.APPIMAGE) {
      logger.info(`Relaunching app with options: ${process.env.APPIMAGE}`, options)
      // On Linux, we need to use the APPIMAGE environment variable to relaunch
      // https://github.com/electron-userland/electron-builder/issues/1727#issuecomment-769896927
      options = options || {}
      options.execPath = process.env.APPIMAGE
      options.args = options.args || []
      options.args.unshift('--appimage-extract-and-run')
    }

    if (isWin && isPortable) {
      options = options || {}
      options.execPath = process.env.PORTABLE_EXECUTABLE_FILE
      options.args = options.args || []
    }

    app.relaunch(options)
    app.exit(0)
  })

  // Reset all data (factory reset)
  ipcMain.handle(IpcChannel.App_ResetData, () => backupManager.resetData())

  // check for update
  ipcMain.handle(IpcChannel.App_CheckForUpdate, async () => {
    return await appUpdater.checkForUpdates()
  })

  // notification
  ipcMain.handle(IpcChannel.Notification_Send, async (_, notification: Notification) => {
    await notificationService.sendNotification(notification)
  })
  ipcMain.handle(IpcChannel.Notification_OnClick, (_, notification: Notification) => {
    mainWindow.webContents.send('notification-click', notification)
  })

  // zip
  ipcMain.handle(IpcChannel.Zip_Compress, (_, text: string) => compress(text))
  ipcMain.handle(IpcChannel.Zip_Decompress, (_, text: Buffer) => decompress(text))

  // system
  ipcMain.handle(IpcChannel.System_GetDeviceType, getDeviceType)
  ipcMain.handle(IpcChannel.System_GetHostname, getHostname)
  ipcMain.handle(IpcChannel.System_GetCpuName, getCpuName)
  ipcMain.handle(IpcChannel.System_CheckGitBash, () => {
    if (!isWin) {
      return true // Non-Windows systems don't need Git Bash
    }

    try {
      // Use autoDiscoverGitBash to handle auto-discovery and persistence
      const bashPath = autoDiscoverGitBash()
      if (bashPath) {
        logger.info('Git Bash is available', { path: bashPath })
        return true
      }

      logger.warn('Git Bash not found. Please install Git for Windows from https://git-scm.com/downloads/win')
      return false
    } catch (error) {
      logger.error('Unexpected error checking Git Bash', error as Error)
      return false
    }
  })

  ipcMain.handle(IpcChannel.System_GetGitBashPath, () => {
    if (!isWin) {
      return null
    }

    const customPath = configManager.get(ConfigKeys.GitBashPath) as string | undefined
    return customPath ?? null
  })

  // Returns { path, source } where source is 'manual' | 'auto' | null
  ipcMain.handle(IpcChannel.System_GetGitBashPathInfo, () => {
    return getGitBashPathInfo()
  })

  ipcMain.handle(IpcChannel.System_SetGitBashPath, (_, newPath: string | null) => {
    if (!isWin) {
      return false
    }

    if (!newPath) {
      // Clear manual setting and re-run auto-discovery
      configManager.set(ConfigKeys.GitBashPath, null)
      configManager.set(ConfigKeys.GitBashPathSource, null)
      // Re-run auto-discovery to restore auto-discovered path if available
      autoDiscoverGitBash()
      return true
    }

    const validated = validateGitBashPath(newPath)
    if (!validated) {
      return false
    }

    // Set path with 'manual' source
    configManager.set(ConfigKeys.GitBashPath, validated)
    configManager.set(ConfigKeys.GitBashPathSource, 'manual')
    return true
  })

  ipcMain.handle(IpcChannel.System_ToggleDevTools, (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    win && win.webContents.toggleDevTools()
  })

  // backup
  ipcMain.handle(IpcChannel.Backup_Backup, backupManager.backup.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_Restore, backupManager.restore.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_CancelRestore, backupManager.cancelRestore.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_BackupToWebdav, backupManager.backupToWebdav.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_RestoreFromWebdav, backupManager.restoreFromWebdav.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_ListWebdavFiles, backupManager.listWebdavFiles.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_CheckConnection, backupManager.checkConnection.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_CreateDirectory, backupManager.createDirectory.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_DeleteWebdavFile, backupManager.deleteWebdavFile.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_BackupToLocalDir, backupManager.backupToLocalDir.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_RestoreFromLocalBackup, backupManager.restoreFromLocalBackup.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_ListLocalBackupFiles, backupManager.listLocalBackupFiles.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_DeleteLocalBackupFile, backupManager.deleteLocalBackupFile.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_BackupToS3, backupManager.backupToS3.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_RestoreFromS3, backupManager.restoreFromS3.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_ListS3Files, backupManager.listS3Files.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_DeleteS3File, backupManager.deleteS3File.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_CheckS3Connection, backupManager.checkS3Connection.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_CreateLanTransferBackup, backupManager.createLanTransferBackup.bind(backupManager))
  ipcMain.handle(IpcChannel.Backup_DeleteLanTransferBackup, backupManager.deleteLanTransferBackup.bind(backupManager))

  // file
  ipcMain.handle(IpcChannel.File_Open, fileManager.open.bind(fileManager))
  ipcMain.handle(IpcChannel.File_OpenPath, fileManager.openPath.bind(fileManager))
  ipcMain.handle(IpcChannel.File_Save, fileManager.save.bind(fileManager))
  ipcMain.handle(IpcChannel.File_Select, fileManager.selectFile.bind(fileManager))
  ipcMain.handle(IpcChannel.File_Upload, fileManager.uploadFile.bind(fileManager))
  ipcMain.handle(IpcChannel.File_Clear, fileManager.clear.bind(fileManager))
  ipcMain.handle(IpcChannel.File_Read, fileManager.readFile.bind(fileManager))
  ipcMain.handle(IpcChannel.File_ReadExternal, fileManager.readExternalFile.bind(fileManager))
  ipcMain.handle(IpcChannel.File_Delete, fileManager.deleteFile.bind(fileManager))
  ipcMain.handle(IpcChannel.File_DeleteDir, fileManager.deleteDir.bind(fileManager))
  ipcMain.handle(IpcChannel.File_DeleteExternalFile, fileManager.deleteExternalFile.bind(fileManager))
  ipcMain.handle(IpcChannel.File_DeleteExternalDir, fileManager.deleteExternalDir.bind(fileManager))
  ipcMain.handle(IpcChannel.File_Move, fileManager.moveFile.bind(fileManager))
  ipcMain.handle(IpcChannel.File_MoveDir, fileManager.moveDir.bind(fileManager))
  ipcMain.handle(IpcChannel.File_Rename, fileManager.renameFile.bind(fileManager))
  ipcMain.handle(IpcChannel.File_RenameDir, fileManager.renameDir.bind(fileManager))
  ipcMain.handle(IpcChannel.File_Get, fileManager.getFile.bind(fileManager))
  ipcMain.handle(IpcChannel.File_SelectFolder, fileManager.selectFolder.bind(fileManager))
  ipcMain.handle(IpcChannel.File_CreateTempFile, fileManager.createTempFile.bind(fileManager))
  ipcMain.handle(IpcChannel.File_Mkdir, fileManager.mkdir.bind(fileManager))
  ipcMain.handle(IpcChannel.File_Write, fileManager.writeFile.bind(fileManager))
  ipcMain.handle(IpcChannel.File_WriteWithId, fileManager.writeFileWithId.bind(fileManager))
  ipcMain.handle(IpcChannel.File_SaveImage, fileManager.saveImage.bind(fileManager))
  ipcMain.handle(IpcChannel.File_Base64Image, fileManager.base64Image.bind(fileManager))
  ipcMain.handle(IpcChannel.File_SaveBase64Image, fileManager.saveBase64Image.bind(fileManager))
  ipcMain.handle(IpcChannel.File_SavePastedImage, fileManager.savePastedImage.bind(fileManager))
  ipcMain.handle(IpcChannel.File_Base64File, fileManager.base64File.bind(fileManager))
  ipcMain.handle(IpcChannel.File_GetPdfInfo, fileManager.pdfPageCount.bind(fileManager))
  ipcMain.handle(IpcChannel.File_Download, fileManager.downloadFile.bind(fileManager))
  ipcMain.handle(IpcChannel.File_Copy, fileManager.copyFile.bind(fileManager))
  ipcMain.handle(IpcChannel.File_BinaryImage, fileManager.binaryImage.bind(fileManager))
  ipcMain.handle(IpcChannel.File_OpenWithRelativePath, fileManager.openFileWithRelativePath.bind(fileManager))
  ipcMain.handle(IpcChannel.File_IsTextFile, fileManager.isTextFile.bind(fileManager))
  ipcMain.handle(IpcChannel.File_IsDirectory, fileManager.isDirectory.bind(fileManager))
  ipcMain.handle(IpcChannel.File_ListDirectory, fileManager.listDirectory.bind(fileManager))
  ipcMain.handle(IpcChannel.File_GetDirectoryStructure, fileManager.getDirectoryStructure.bind(fileManager))
  ipcMain.handle(IpcChannel.File_CheckFileName, fileManager.fileNameGuard.bind(fileManager))
  ipcMain.handle(IpcChannel.File_ValidateNotesDirectory, fileManager.validateNotesDirectory.bind(fileManager))
  ipcMain.handle(IpcChannel.File_StartWatcher, fileManager.startFileWatcher.bind(fileManager))
  ipcMain.handle(IpcChannel.File_StopWatcher, fileManager.stopFileWatcher.bind(fileManager))
  ipcMain.handle(IpcChannel.File_PauseWatcher, fileManager.pauseFileWatcher.bind(fileManager))
  ipcMain.handle(IpcChannel.File_ResumeWatcher, fileManager.resumeFileWatcher.bind(fileManager))
  ipcMain.handle(IpcChannel.File_BatchUploadMarkdown, fileManager.batchUploadMarkdownFiles.bind(fileManager))
  ipcMain.handle(IpcChannel.File_ShowInFolder, fileManager.showInFolder.bind(fileManager))

  // pdf
  ipcMain.handle(IpcChannel.Pdf_ExtractText, (_, data: Uint8Array | ArrayBuffer | string) => extractPdfText(data))

  // file service
  ipcMain.handle(IpcChannel.FileService_Upload, async (_, provider: Provider, file: FileMetadata) => {
    const service = FileServiceManager.getInstance().getService(provider)
    return await service.uploadFile(file)
  })

  ipcMain.handle(IpcChannel.FileService_List, async (_, provider: Provider) => {
    const service = FileServiceManager.getInstance().getService(provider)
    return await service.listFiles()
  })

  ipcMain.handle(IpcChannel.FileService_Delete, async (_, provider: Provider, fileId: string) => {
    const service = FileServiceManager.getInstance().getService(provider)
    return await service.deleteFile(fileId)
  })

  ipcMain.handle(IpcChannel.FileService_Retrieve, async (_, provider: Provider, fileId: string) => {
    const service = FileServiceManager.getInstance().getService(provider)
    return await service.retrieveFile(fileId)
  })

  // fs
  ipcMain.handle(IpcChannel.Fs_Read, FileService.readFile.bind(FileService))
  ipcMain.handle(IpcChannel.Fs_ReadText, FileService.readTextFileWithAutoEncoding.bind(FileService))

  // export
  ipcMain.handle(IpcChannel.Export_Word, exportService.exportToWord.bind(exportService))

  // open path
  ipcMain.handle(IpcChannel.Open_Path, async (_, path: string) => {
    await shell.openPath(path)
  })

  // shortcuts
  ipcMain.handle(IpcChannel.Shortcuts_Update, (_, shortcuts: Shortcut[]) => {
    configManager.setShortcuts(shortcuts)
    // Refresh shortcuts registration
    if (mainWindow) {
      unregisterAllShortcuts()
      registerShortcuts(mainWindow)
    }
  })

  ipcMain.handle(IpcChannel.KnowledgeBase_Create, KnowledgeService.create.bind(KnowledgeService))
  ipcMain.handle(IpcChannel.KnowledgeBase_Reset, KnowledgeService.reset.bind(KnowledgeService))
  ipcMain.handle(IpcChannel.KnowledgeBase_Delete, KnowledgeService.delete.bind(KnowledgeService))
  ipcMain.handle(IpcChannel.KnowledgeBase_Add, KnowledgeService.add.bind(KnowledgeService))
  ipcMain.handle(IpcChannel.KnowledgeBase_Remove, KnowledgeService.remove.bind(KnowledgeService))
  ipcMain.handle(IpcChannel.KnowledgeBase_Search, KnowledgeService.search.bind(KnowledgeService))
  ipcMain.handle(IpcChannel.KnowledgeBase_Rerank, KnowledgeService.rerank.bind(KnowledgeService))

  // memory
  ipcMain.handle(IpcChannel.Memory_Add, (_, messages, config) => memoryService.add(messages, config))
  ipcMain.handle(IpcChannel.Memory_Search, (_, query, config) => memoryService.search(query, config))
  ipcMain.handle(IpcChannel.Memory_List, (_, config) => memoryService.list(config))
  ipcMain.handle(IpcChannel.Memory_Delete, (_, id) => memoryService.delete(id))
  ipcMain.handle(IpcChannel.Memory_Update, (_, id, memory, metadata) => memoryService.update(id, memory, metadata))
  ipcMain.handle(IpcChannel.Memory_Get, (_, memoryId) => memoryService.get(memoryId))
  ipcMain.handle(IpcChannel.Memory_SetConfig, (_, config) => memoryService.setConfig(config))
  ipcMain.handle(IpcChannel.Memory_DeleteUser, (_, userId) => memoryService.deleteUser(userId))
  ipcMain.handle(IpcChannel.Memory_DeleteAllMemoriesForUser, (_, userId) =>
    memoryService.deleteAllMemoriesForUser(userId)
  )
  ipcMain.handle(IpcChannel.Memory_GetUsersList, () => memoryService.getUsersList())
  ipcMain.handle(IpcChannel.Memory_MigrateMemoryDb, () => memoryService.migrateMemoryDb())

  // window
  ipcMain.handle(IpcChannel.Windows_SetMinimumSize, (_, width: number, height: number) => {
    checkMainWindow()
    mainWindow.setMinimumSize(width, height)
  })

  ipcMain.handle(IpcChannel.Windows_ResetMinimumSize, () => {
    checkMainWindow()

    mainWindow.setMinimumSize(MIN_WINDOW_WIDTH, MIN_WINDOW_HEIGHT)
    const [width, height] = mainWindow.getSize() ?? [MIN_WINDOW_WIDTH, MIN_WINDOW_HEIGHT]
    if (width < MIN_WINDOW_WIDTH) {
      mainWindow.setSize(MIN_WINDOW_WIDTH, height)
    }
  })

  ipcMain.handle(IpcChannel.Windows_GetSize, () => {
    checkMainWindow()
    const [width, height] = mainWindow.getSize() ?? [MIN_WINDOW_WIDTH, MIN_WINDOW_HEIGHT]
    return [width, height]
  })

  // Window Controls
  ipcMain.handle(IpcChannel.Windows_Minimize, () => {
    checkMainWindow()
    mainWindow.minimize()
  })

  ipcMain.handle(IpcChannel.Windows_Maximize, () => {
    checkMainWindow()
    mainWindow.maximize()
  })

  ipcMain.handle(IpcChannel.Windows_Unmaximize, () => {
    checkMainWindow()
    mainWindow.unmaximize()
  })

  ipcMain.handle(IpcChannel.Windows_Close, () => {
    checkMainWindow()
    mainWindow.close()
  })

  ipcMain.handle(IpcChannel.Windows_IsMaximized, () => {
    checkMainWindow()
    return mainWindow.isMaximized()
  })

  // Send maximized state changes to renderer
  mainWindow.on('maximize', () => {
    mainWindow.webContents.send(IpcChannel.Windows_MaximizedChanged, true)
  })

  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send(IpcChannel.Windows_MaximizedChanged, false)
  })

  // VertexAI
  ipcMain.handle(IpcChannel.VertexAI_GetAuthHeaders, async (_, params) => {
    return vertexAIService.getAuthHeaders(params)
  })

  ipcMain.handle(IpcChannel.VertexAI_GetAccessToken, async (_, params) => {
    return vertexAIService.getAccessToken(params)
  })

  ipcMain.handle(IpcChannel.VertexAI_ClearAuthCache, async (_, projectId: string, clientEmail?: string) => {
    vertexAIService.clearAuthCache(projectId, clientEmail)
  })

  // mini window
  ipcMain.handle(IpcChannel.MiniWindow_Show, () => windowService.showMiniWindow())
  ipcMain.handle(IpcChannel.MiniWindow_Hide, () => windowService.hideMiniWindow())
  ipcMain.handle(IpcChannel.MiniWindow_Close, () => windowService.closeMiniWindow())
  ipcMain.handle(IpcChannel.MiniWindow_Toggle, () => windowService.toggleMiniWindow())
  ipcMain.handle(IpcChannel.MiniWindow_SetPin, (_, isPinned) => windowService.setPinMiniWindow(isPinned))

  // aes
  ipcMain.handle(IpcChannel.Aes_Encrypt, (_, text: string, secretKey: string, iv: string) =>
    encrypt(text, secretKey, iv)
  )
  ipcMain.handle(IpcChannel.Aes_Decrypt, (_, encryptedData: string, iv: string, secretKey: string) =>
    decrypt(encryptedData, iv, secretKey)
  )

  // Register MCP handlers
  ipcMain.handle(IpcChannel.Mcp_RemoveServer, mcpService.removeServer)
  ipcMain.handle(IpcChannel.Mcp_RestartServer, mcpService.restartServer)
  ipcMain.handle(IpcChannel.Mcp_StopServer, mcpService.stopServer)
  ipcMain.handle(IpcChannel.Mcp_ListTools, mcpService.listTools)
  ipcMain.handle(IpcChannel.Mcp_CallTool, mcpService.callTool)
  ipcMain.handle(IpcChannel.Mcp_ListPrompts, mcpService.listPrompts)
  ipcMain.handle(IpcChannel.Mcp_GetPrompt, mcpService.getPrompt)
  ipcMain.handle(IpcChannel.Mcp_ListResources, mcpService.listResources)
  ipcMain.handle(IpcChannel.Mcp_GetResource, mcpService.getResource)
  ipcMain.handle(IpcChannel.Mcp_GetInstallInfo, mcpService.getInstallInfo)
  ipcMain.handle(IpcChannel.Mcp_CheckConnectivity, mcpService.checkMcpConnectivity)
  ipcMain.handle(IpcChannel.Mcp_AbortTool, mcpService.abortTool)
  ipcMain.handle(IpcChannel.Mcp_ResolveHubTool, async (_event, nameOrId: string) => {
    const { resolveHubToolName } = await import('@main/mcpServers/hub/mcp-bridge')
    return resolveHubToolName(nameOrId)
  })
  ipcMain.handle(IpcChannel.Mcp_GetServerVersion, mcpService.getServerVersion)
  ipcMain.handle(IpcChannel.Mcp_GetServerLogs, mcpService.getServerLogs)

  // Channel logs & status
  ipcMain.handle(IpcChannel.Channel_GetLogs, async (_event, channelId: string) => {
    const { channelManager } = await import('@main/services/agents/services/channels/ChannelManager')
    return channelManager.getChannelLogs(channelId)
  })

  ipcMain.handle(IpcChannel.Channel_GetStatuses, async () => {
    const { channelManager } = await import('@main/services/agents/services/channels/ChannelManager')
    return channelManager.getAllStatuses()
  })

  // DXT upload handler
  ipcMain.handle(IpcChannel.Mcp_UploadDxt, async (event, fileBuffer: ArrayBuffer, fileName: string) => {
    try {
      // Create a temporary file with the uploaded content
      const tempPath = await fileManager.createTempFile(event, fileName)
      await fileManager.writeFile(event, tempPath, Buffer.from(fileBuffer))

      // Process DXT file using the temporary path
      return await dxtService.uploadDxt(event, tempPath)
    } catch (error) {
      logger.error('DXT upload error:', error as Error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to upload DXT file'
      }
    }
  })

  // Register Python execution handler
  ipcMain.handle(
    IpcChannel.Python_Execute,
    async (_, script: string, context?: Record<string, any>, timeout?: number) => {
      return await pythonService.executeScript(script, context, timeout)
    }
  )

  ipcMain.handle(IpcChannel.App_IsBinaryExist, (_, name: string) => isBinaryExists(name))
  ipcMain.handle(IpcChannel.App_GetBinaryPath, (_, name: string) => getBinaryPath(name))
  ipcMain.handle(IpcChannel.App_InstallUvBinary, () => runInstallScript('install-uv.js'))
  ipcMain.handle(IpcChannel.App_InstallBunBinary, () =>
    runInstallScript('install-bun.js', {
      // Install bun into this app's managed bin dir (HOME_APP_DIR), which may differ
      // from the script's built-in default directory
      BIN_INSTALL_DIR: path.join(homedir(), HOME_APP_DIR, 'bin')
    })
  )
  ipcMain.handle(IpcChannel.App_InstallOvmsBinary, () => runInstallScript('install-ovms.js'))

  //copilot
  ipcMain.handle(IpcChannel.Copilot_GetAuthMessage, CopilotService.getAuthMessage.bind(CopilotService))
  ipcMain.handle(IpcChannel.Copilot_GetCopilotToken, CopilotService.getCopilotToken.bind(CopilotService))
  ipcMain.handle(IpcChannel.Copilot_SaveCopilotToken, CopilotService.saveCopilotToken.bind(CopilotService))
  ipcMain.handle(IpcChannel.Copilot_GetToken, CopilotService.getToken.bind(CopilotService))
  ipcMain.handle(IpcChannel.Copilot_Logout, CopilotService.logout.bind(CopilotService))
  ipcMain.handle(IpcChannel.Copilot_GetUser, CopilotService.getUser.bind(CopilotService))

  // Market OAuth
  ipcMain.handle(IpcChannel.Market_SaveToken, MarketOAuthService.saveToken.bind(MarketOAuthService))
  ipcMain.handle(IpcChannel.Market_HasToken, MarketOAuthService.hasToken.bind(MarketOAuthService))
  ipcMain.handle(IpcChannel.Market_GetBalance, MarketOAuthService.getBalance.bind(MarketOAuthService))
  ipcMain.handle(IpcChannel.Market_Logout, MarketOAuthService.logout.bind(MarketOAuthService))
  ipcMain.handle(IpcChannel.Market_StartOAuthFlow, MarketOAuthService.startOAuthFlow.bind(MarketOAuthService))
  ipcMain.handle(IpcChannel.Market_ExchangeToken, MarketOAuthService.exchangeToken.bind(MarketOAuthService))

  // Obsidian service
  ipcMain.handle(IpcChannel.Obsidian_GetVaults, () => {
    return obsidianVaultService.getVaults()
  })

  ipcMain.handle(IpcChannel.Obsidian_GetFiles, (_event, vaultName) => {
    return obsidianVaultService.getFilesByVaultName(vaultName)
  })

  // nutstore
  ipcMain.handle(IpcChannel.Nutstore_GetSsoUrl, NutstoreService.getNutstoreSSOUrl.bind(NutstoreService))
  ipcMain.handle(IpcChannel.Nutstore_DecryptToken, (_, token: string) => NutstoreService.decryptToken(token))
  ipcMain.handle(IpcChannel.Nutstore_GetDirectoryContents, (_, token: string, path: string) =>
    NutstoreService.getDirectoryContents(token, path)
  )

  // search window
  ipcMain.handle(IpcChannel.SearchWindow_Open, async (_, uid: string, show?: boolean) => {
    await searchService.openSearchWindow(uid, show)
  })
  ipcMain.handle(IpcChannel.SearchWindow_Close, async (_, uid: string) => {
    await searchService.closeSearchWindow(uid)
  })
  ipcMain.handle(IpcChannel.SearchWindow_OpenUrl, async (_, uid: string, url: string) => {
    return await searchService.openUrlInSearchWindow(uid, url)
  })

  // webview
  ipcMain.handle(IpcChannel.Webview_SetOpenLinkExternal, (_, webviewId: number, isExternal: boolean) =>
    setOpenLinkExternal(webviewId, isExternal)
  )
  ipcMain.handle(IpcChannel.Webview_SetSpellCheckEnabled, (_, webviewId: number, isEnable: boolean) => {
    const webview = webContents.fromId(webviewId)
    if (!webview) return
    webview.session.setSpellCheckerEnabled(isEnable)
  })

  // Webview print and save handlers
  ipcMain.handle(IpcChannel.Webview_PrintToPDF, async (_, webviewId: number) => {
    const { printWebviewToPDF } = await import('./services/WebviewService')
    return await printWebviewToPDF(webviewId)
  })

  ipcMain.handle(IpcChannel.Webview_SaveAsHTML, async (_, webviewId: number) => {
    const { saveWebviewAsHTML } = await import('./services/WebviewService')
    return await saveWebviewAsHTML(webviewId)
  })

  // Forward the app-config (auth token) built by the main renderer to a payment popup
  // that was opened by a webview on an allowed host. Popups share the webview session but
  // have no renderer bridge of their own, so the token must be pushed via IPC.
  ipcMain.handle(
    IpcChannel.Webview_SendAppConfigToPopup,
    (event, payload: { popupId: number; config: Record<string, unknown> }) => {
      // Only the main window renderer (sender type 'window') may target popups.
      // Webview guests (type 'webview') and payment popups get no bridge and are rejected here.
      if (event.sender.getType() !== 'window') return
      const { popupId, config } = payload ?? {}
      if (!Number.isInteger(popupId) || !config || typeof config !== 'object') return
      const popup = webContents.fromId(popupId)
      if (!popup || popup.isDestroyed()) return
      popup.send('app-config', config)
    }
  )

  // store sync
  storeSyncService.registerIpcHandler()

  // selection assistant
  SelectionService.registerIpcHandler()

  ipcMain.handle(IpcChannel.App_QuoteToMain, (_, text: string) => windowService.quoteToMainWindow(text))

  ipcMain.handle(IpcChannel.App_SetDisableHardwareAcceleration, (_, isDisable: boolean) => {
    configManager.setDisableHardwareAcceleration(isDisable)
  })
  ipcMain.handle(IpcChannel.App_SetUseSystemTitleBar, (_, isActive: boolean) => {
    configManager.setUseSystemTitleBar(isActive)
  })
  ipcMain.handle(IpcChannel.TRACE_SAVE_DATA, (_, topicId: string) => saveSpans(topicId))
  ipcMain.handle(IpcChannel.TRACE_GET_DATA, (_, topicId: string, traceId: string, modelName?: string) =>
    getSpans(topicId, traceId, modelName)
  )
  ipcMain.handle(IpcChannel.TRACE_SAVE_ENTITY, (_, entity: SpanEntity) => saveEntity(entity))
  ipcMain.handle(IpcChannel.TRACE_GET_ENTITY, (_, spanId: string) => getEntity(spanId))
  ipcMain.handle(IpcChannel.TRACE_BIND_TOPIC, (_, topicId: string, traceId: string) => bindTopic(traceId, topicId))
  ipcMain.handle(IpcChannel.TRACE_CLEAN_TOPIC, (_, topicId: string, traceId?: string) => cleanTopic(topicId, traceId))
  ipcMain.handle(IpcChannel.TRACE_TOKEN_USAGE, (_, spanId: string, usage: TokenUsage) => tokenUsage(spanId, usage))
  ipcMain.handle(IpcChannel.TRACE_CLEAN_HISTORY, (_, topicId: string, traceId: string, modelName?: string) =>
    cleanHistoryTrace(topicId, traceId, modelName)
  )
  ipcMain.handle(
    IpcChannel.TRACE_OPEN_WINDOW,
    (_, topicId: string, traceId: string, autoOpen?: boolean, modelName?: string) =>
      openTraceWindow(topicId, traceId, autoOpen, modelName)
  )
  ipcMain.handle(IpcChannel.TRACE_SET_TITLE, (_, title: string) => setTraceWindowTitle(title))
  ipcMain.handle(IpcChannel.TRACE_ADD_END_MESSAGE, (_, spanId: string, modelName: string, message: string) =>
    addEndMessage(spanId, modelName, message)
  )
  ipcMain.handle(IpcChannel.TRACE_CLEAN_LOCAL_DATA, () => cleanLocalData())
  ipcMain.handle(
    IpcChannel.TRACE_ADD_STREAM_MESSAGE,
    (_, spanId: string, modelName: string, context: string, msg: any) =>
      addStreamMessage(spanId, modelName, context, msg)
  )

  ipcMain.handle(IpcChannel.App_GetDiskInfo, async (_, directoryPath: string) => {
    try {
      const diskSpace = await checkDiskSpace(directoryPath) // { free, size } in bytes
      logger.debug('disk space', diskSpace)
      const { free, size } = diskSpace
      return {
        free,
        size
      }
    } catch (error) {
      logger.error('check disk space error', error as Error)
      return null
    }
  })
  // API Server
  apiServerService.registerIpcHandlers()

  // Anthropic OAuth
  ipcMain.handle(IpcChannel.Anthropic_StartOAuthFlow, () => anthropicService.startOAuthFlow())
  ipcMain.handle(IpcChannel.Anthropic_CompleteOAuthWithCode, (_, code: string) =>
    anthropicService.completeOAuthWithCode(code)
  )
  ipcMain.handle(IpcChannel.Anthropic_CancelOAuthFlow, () => anthropicService.cancelOAuthFlow())
  ipcMain.handle(IpcChannel.Anthropic_GetAccessToken, () => anthropicService.getValidAccessToken())
  ipcMain.handle(IpcChannel.Anthropic_HasCredentials, () => anthropicService.hasCredentials())
  ipcMain.handle(IpcChannel.Anthropic_ClearCredentials, () => anthropicService.clearCredentials())

  // ExternalApps
  ipcMain.handle(IpcChannel.ExternalApps_DetectInstalled, () => externalAppsService.detectInstalledApps())
  ipcMain.handle(IpcChannel.VeryClaw_Open, () => openVeryClaw())
  ipcMain.handle(IpcChannel.VeryClaw_Download, () => downloadVeryClaw())

  // CodeTools
  ipcMain.handle(IpcChannel.CodeTools_Run, codeToolsService.run)
  ipcMain.handle(IpcChannel.CodeTools_IsInstalled, (_, cliTool: string) => codeToolsService.isPackageInstalled(cliTool))
  ipcMain.handle(IpcChannel.CodeTools_Install, (_, cliTool: string) => codeToolsService.installPackage(cliTool))
  ipcMain.handle(IpcChannel.CodeTools_StartDeepSeekHarness, () => codeToolsService.startDeepSeekHarnessWeb())
  ipcMain.handle(IpcChannel.CodeTools_GetAvailableTerminals, () => codeToolsService.getAvailableTerminalsForPlatform())
  ipcMain.handle(IpcChannel.CodeTools_SetCustomTerminalPath, (_, terminalId: string, path: string) =>
    codeToolsService.setCustomTerminalPath(terminalId, path)
  )
  ipcMain.handle(IpcChannel.CodeTools_GetCustomTerminalPath, (_, terminalId: string) =>
    codeToolsService.getCustomTerminalPath(terminalId)
  )
  ipcMain.handle(IpcChannel.CodeTools_RemoveCustomTerminalPath, (_, terminalId: string) =>
    codeToolsService.removeCustomTerminalPath(terminalId)
  )

  // OCR
  ipcMain.handle(IpcChannel.OCR_ocr, (_, file: SupportedOcrFile, provider: OcrProvider) =>
    ocrService.ocr(file, provider)
  )
  ipcMain.handle(IpcChannel.OCR_ListProviders, () => ocrService.listProviderIds())

  // OVMS
  ipcMain.handle(IpcChannel.Ovms_IsSupported, () => isOvmsSupported)
  if (isOvmsSupported) {
    const { ovmsManager } = await import('./services/OvmsManager')
    if (ovmsManager) {
      ipcMain.handle(
        IpcChannel.Ovms_AddModel,
        (_, modelName: string, modelId: string, modelSource: string, task: string) =>
          ovmsManager.addModel(modelName, modelId, modelSource, task)
      )
      ipcMain.handle(IpcChannel.Ovms_StopAddModel, () => ovmsManager.stopAddModel())
      ipcMain.handle(IpcChannel.Ovms_GetModels, () => ovmsManager.getModels())
      ipcMain.handle(IpcChannel.Ovms_IsRunning, () => ovmsManager.initializeOvms())
      ipcMain.handle(IpcChannel.Ovms_GetStatus, () => ovmsManager.getOvmsStatus())
      ipcMain.handle(IpcChannel.Ovms_RunOVMS, () => ovmsManager.runOvms())
      ipcMain.handle(IpcChannel.Ovms_StopOVMS, () => ovmsManager.stopOvms())
    } else {
      logger.error('Unexpected behavior: undefined ovmsManager, but OVMS should be supported.')
    }
  } else {
    const fallback = () => {
      throw new Error('OVMS is only supported on Windows with intel CPU.')
    }
    ipcMain.handle(IpcChannel.Ovms_AddModel, fallback)
    ipcMain.handle(IpcChannel.Ovms_StopAddModel, fallback)
    ipcMain.handle(IpcChannel.Ovms_GetModels, fallback)
    ipcMain.handle(IpcChannel.Ovms_IsRunning, fallback)
    ipcMain.handle(IpcChannel.Ovms_GetStatus, fallback)
    ipcMain.handle(IpcChannel.Ovms_RunOVMS, fallback)
    ipcMain.handle(IpcChannel.Ovms_StopOVMS, fallback)
  }

  // MarketAPI
  ipcMain.handle(IpcChannel.Market_GetSignature, (_, params) => generateSignature(params))

  // Global Skills
  ipcMain.handle(IpcChannel.Skill_List, async (_, agentId?: string) => {
    try {
      const data = await skillService.list(agentId)
      return { success: true, data }
    } catch (error) {
      logger.error('Failed to list skills', { error })
      return { success: false, error }
    }
  })

  ipcMain.handle(IpcChannel.Skill_Install, async (_, options) => {
    try {
      const data = await skillService.install(options)
      return { success: true, data }
    } catch (error) {
      logger.error('Failed to install skill', { options, error })
      return { success: false, error }
    }
  })

  ipcMain.handle(IpcChannel.Skill_Uninstall, async (_, skillId: string) => {
    try {
      await skillService.uninstall(skillId)
      return { success: true, data: undefined }
    } catch (error) {
      logger.error('Failed to uninstall skill', { skillId, error })
      return { success: false, error }
    }
  })

  ipcMain.handle(IpcChannel.Skill_Toggle, async (_, options) => {
    try {
      if (
        !options ||
        typeof options.skillId !== 'string' ||
        !options.skillId ||
        typeof options.agentId !== 'string' ||
        !options.agentId ||
        typeof options.isEnabled !== 'boolean'
      ) {
        return { success: false, error: 'Invalid toggle options' }
      }
      const data = await skillService.toggle(options)
      return { success: true, data }
    } catch (error) {
      logger.error('Failed to toggle skill', { options, error })
      return { success: false, error }
    }
  })

  ipcMain.handle(IpcChannel.Skill_InstallFromZip, async (_, options) => {
    try {
      const data = await skillService.installFromZip(options)
      return { success: true, data }
    } catch (error) {
      logger.error('Failed to install skill from ZIP', { options, error })
      return { success: false, error }
    }
  })

  ipcMain.handle(IpcChannel.Skill_InstallFromDirectory, async (_, options) => {
    try {
      const data = await skillService.installFromDirectory(options)
      return { success: true, data }
    } catch (error) {
      logger.error('Failed to install skill from directory', { options, error })
      return { success: false, error }
    }
  })

  ipcMain.handle(IpcChannel.Skill_ReadFile, async (_, skillId: string, filename: string) => {
    try {
      const data = await skillService.readFile(skillId, filename)
      return { success: true, data }
    } catch (error) {
      logger.error('Failed to read skill file', { skillId, filename, error })
      return { success: false, error }
    }
  })

  ipcMain.handle(IpcChannel.Skill_ListFiles, async (_, skillId: string) => {
    try {
      const data = await skillService.listFiles(skillId)
      return { success: true, data }
    } catch (error) {
      logger.error('Failed to list skill files', { skillId, error })
      return { success: false, error }
    }
  })

  ipcMain.handle(IpcChannel.Skill_ListLocal, async (_, workdir: string) => {
    try {
      if (!workdir || typeof workdir !== 'string') {
        return { success: false, error: 'Invalid workdir' }
      }
      const data = await skillService.listLocal(workdir)
      return { success: true, data }
    } catch (error) {
      logger.error('Failed to list local plugins', { workdir, error })
      return { success: false, error }
    }
  })

  ipcMain.handle(IpcChannel.LocalTransfer_ListServices, () => localTransferService.getState())
  ipcMain.handle(IpcChannel.LocalTransfer_StartScan, () => localTransferService.startDiscovery({ resetList: true }))
  ipcMain.handle(IpcChannel.LocalTransfer_StopScan, () => localTransferService.stopDiscovery())
  ipcMain.handle(IpcChannel.LocalTransfer_Connect, (_, payload: LocalTransferConnectPayload) =>
    lanTransferClientService.connectAndHandshake(payload)
  )
  ipcMain.handle(IpcChannel.LocalTransfer_Disconnect, () => lanTransferClientService.disconnect())
  ipcMain.handle(IpcChannel.LocalTransfer_SendFile, (_, payload: { filePath: string }) =>
    lanTransferClientService.sendFile(payload.filePath)
  )
  ipcMain.handle(IpcChannel.LocalTransfer_CancelTransfer, () => lanTransferClientService.cancelTransfer())

  ipcMain.handle(IpcChannel.APP_CrashRenderProcess, () => {
    mainWindow.webContents.forcefullyCrashRenderer()
  })

  // OpenClaw
  ipcMain.handle(IpcChannel.OpenClaw_CheckInstalled, openClawService.checkInstalled)
  ipcMain.handle(IpcChannel.OpenClaw_Install, openClawService.install)
  ipcMain.handle(IpcChannel.OpenClaw_Uninstall, openClawService.uninstall)
  ipcMain.handle(IpcChannel.OpenClaw_StartGateway, openClawService.startGateway)
  ipcMain.handle(IpcChannel.OpenClaw_StopGateway, openClawService.stopGateway)
  ipcMain.handle(IpcChannel.OpenClaw_GetStatus, openClawService.getStatus)
  ipcMain.handle(IpcChannel.OpenClaw_CheckHealth, openClawService.checkHealth)
  ipcMain.handle(IpcChannel.OpenClaw_GetDashboardUrl, openClawService.getDashboardUrl)
  ipcMain.handle(IpcChannel.OpenClaw_SyncConfig, openClawService.syncProviderConfig)
  ipcMain.handle(IpcChannel.OpenClaw_GetChannels, openClawService.getChannelStatus)
  ipcMain.handle(IpcChannel.OpenClaw_CheckUpdate, openClawService.checkUpdate)
  ipcMain.handle(IpcChannel.OpenClaw_PerformUpdate, openClawService.performUpdate)

  // WeChat
  ipcMain.handle(IpcChannel.WeChat_HasCredentials, async (_, channelId: string) => {
    const tokenPath = path.join(getDataPath('Channels'), `weixin_bot_${channelId}.json`)
    try {
      const raw = await fs.promises.readFile(tokenPath, 'utf8')
      const parsed = JSON.parse(raw)
      return { exists: true, userId: parsed.userId as string | undefined }
    } catch {
      return { exists: false }
    }
  })

  // Analytics
  ipcMain.handle(IpcChannel.Analytics_TrackTokenUsage, (_, data: TokenUsageData) =>
    analyticsService.trackTokenUsage(data)
  )
}
