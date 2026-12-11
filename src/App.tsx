import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import JSZip from 'jszip';
import { Viewport3D, Viewport3DHandle } from './components/Viewport3D';
import { CodeEditor } from './components/CodeEditor';
import { Customizer, DESIGN_DEFAULTS_ID } from './components/Customizer';
import { Header } from './components/Header';
import { ConsoleDrawer } from './components/ConsoleDrawer';
import { AnimationBar } from './components/AnimationBar';
import { LibrariesModal } from './components/LibrariesModal';
import { ProjectSidebar } from './components/ProjectSidebar';
import { ProjectsHubModal } from './components/ProjectsHubModal';
import { MoveProjectModal } from './components/MoveProjectModal';
import { DriveSettingsModal } from './components/DriveSettingsModal';
import { SyncConflictModal } from './components/SyncConflictModal';
import { GitHubSettingsModal } from './components/GitHubSettingsModal';
import { GitHubRepoModal } from './components/GitHubRepoModal';
import { GitHubSyncModal } from './components/GitHubSyncModal';
import { ShareLinkModal } from './components/ShareLinkModal';
import { GitHubIcon } from './components/GitHubIcon';
import { TEMPLATES, Template } from './data/templates';
import { openscadService, OpenScadParamSchema, RenderMode } from './services/openscad';
import { useAnimationPlayer } from './hooks/useAnimationPlayer';
import {
  CachedAnimationFrame,
  computeAnimationCacheKey,
  detectAnimationUsage
} from './services/animationUtils';
import {
  libraryStorage,
  fontStorage,
  projectStorage,
  savedProjectsStorage,
  githubProjectStateStorage,
  GitHubProjectStateRecord,
  ProjectMeta,
  ProjectStorageType,
  SavedProjectKind,
  normalizeProjectMeta,
  syncGitHubMetaFromWorkingTree
} from './services/libraryStorage';
import {
  GITHUB_CONFIG_STORAGE_KEY,
  GITHUB_TOKEN_STORAGE_KEY,
  GitHubAuthError,
  GitHubAuthState,
  githubClient
} from './services/githubClient';
import {
  GitHubConflictItem,
  GitHubPendingRemoteHead,
  githubSyncService
} from './services/githubSync';
import {
  ShaCache,
  computeWorkingTreeChanges,
  isGitHubProjectDirty
} from './services/gitUtils';
import { isFontFile, parseFontMetadata } from './services/fontUtils';
import {
  libraryResolver,
  extractMissingIncludesFromLog
} from './services/libraryResolver';
import {
  ProjectFileContent,
  isSupportedProjectFile,
  isBinaryProjectFile,
  fileContentToString,
  pickDefaultScadPath,
  tryParsePresetJson,
  findCompanionPresetJson,
  stripCommonRootFolder,
  makeProjectId,
  countScadFiles
} from './services/projectUtils';
import { buildOpenScadImportSnippet, validateRelativePath } from './services/fileTreeUtils';
import {
  exportSingleFile,
  exportProjectAsZip,
  downloadBlob,
  resolveModelExportBaseName
} from './services/projectExport';
import {
  ShareTarget,
  parseShareLinkFromSearch,
  shareViewToAppView,
  stripShareParamsFromUrl
} from './services/shareLinks';
import {
  LoadedSharedProject,
  SharedLoadAuthRequiredError,
  loadSharedProject
} from './services/sharedProjectLoader';
import {
  DriveAuthError,
  DriveAuthState,
  GoogleDriveConfig,
  checkOAuthOriginCompatibility,
  googleDriveClient
} from './services/googleDrive';
import {
  ConflictResolution,
  MoveProgress,
  ProjectListItem,
  SyncConflictItem,
  projectRepository
} from './services/projectRepository';
import { useMobileViewport } from './hooks/useMobileViewport';
import {
  Code2,
  Box,
  SplitSquareVertical,
  SplitSquareHorizontal,
  Sliders,
  UploadCloud,
  AlertCircle,
  Download,
  X,
  Loader2,
  BookmarkCheck,
  FileCode,
  Cloud,
  HardDrive,
  GitFork,
  AlertTriangle,
  Share2,
  Link2,
  RefreshCw,
  Save,
  LogIn
} from 'lucide-react';

type ViewMode = 'split' | 'code' | '3d' | 'customizer';
type SplitOrientation = 'stacked' | 'side-by-side';

interface QueuedRender {
  code: string;
  files: Record<string, ProjectFileContent>;
  libs: Record<string, string>;
  mainPath: string;
  paramValues: Record<string, string>;
  mode: RenderMode;
  animationTime?: number;
}

const DEFAULT_BLANK_SCAD =
  '// Neues OpenSCAD Modell\n$fn = 40;\n\ncube([20, 20, 20], center = true);\n';

export function App() {
  const { isKeyboardOpen } = useMobileViewport();
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [splitOrientation, setSplitOrientation] = useState<SplitOrientation>('stacked');
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);

  const [projectsList, setProjectsList] = useState<ProjectListItem[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [activeProjectMeta, setActiveProjectMeta] = useState<ProjectMeta | null>(null);
  const [activeFilePath, setActiveFilePath] = useState<string>('main.scad');
  const [projectFiles, setProjectFiles] = useState<Record<string, ProjectFileContent>>({});
  const [code, setCode] = useState(TEMPLATES[0].code);
  const [installedLibraries, setInstalledLibraries] = useState<Record<string, string>>({});
  const [installedFonts, setInstalledFonts] = useState<Record<string, Uint8Array>>({});
  const [stlBuffer, setStlBuffer] = useState<ArrayBuffer | null>(null);
  const [offText, setOffText] = useState<string | null>(null);
  const [highlightStl, setHighlightStl] = useState<ArrayBuffer | null>(null);
  const [backgroundStl, setBackgroundStl] = useState<ArrayBuffer | null>(null);
  const [lastRenderMode, setLastRenderMode] = useState<RenderMode>('preview');
  const [stlModelKey, setStlModelKey] = useState<string>('');

  // Customizer Schema, Profiles & Active Overrides
  const [paramDefs, setParamDefs] = useState<OpenScadParamSchema[]>([]);
  const [isLoadingParams, setIsLoadingParams] = useState(false);
  const [parameterSets, setParameterSets] = useState<Record<string, Record<string, string>>>({});
  const [activeProfile, setActiveProfile] = useState<string>(DESIGN_DEFAULTS_ID);
  const [activeParamValues, setActiveParamValues] = useState<Record<string, string>>({});
  const [companionJsonPath, setCompanionJsonPath] = useState<string>('');

  // Engine & Storage Readiness
  const [isWasmReady, setIsWasmReady] = useState(openscadService.ready);
  const [isStorageReady, setIsStorageReady] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [stdout, setStdout] = useState('');
  const [stderr, setStderr] = useState('');
  const [durationMs, setDurationMs] = useState<number | undefined>(undefined);

  // Modals & Drawers
  const [isConsoleOpen, setIsConsoleOpen] = useState(false);
  const [isProjectsHubOpen, setIsProjectsHubOpen] = useState(false);
  const [isLibrariesOpen, setIsLibrariesOpen] = useState(false);
  const [isDriveSettingsOpen, setIsDriveSettingsOpen] = useState(false);
  const [moveTargetProject, setMoveTargetProject] = useState<{
    project: ProjectListItem;
    initialTarget?: 'browser' | 'gdrive';
  } | null>(null);
  const [dismissedReadOnlyBannerId, setDismissedReadOnlyBannerId] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Google Drive & Sync state
  const [driveConfig, setDriveConfig] = useState<GoogleDriveConfig>(() =>
    googleDriveClient.getConfig()
  );
  const [driveAuth, setDriveAuth] = useState<DriveAuthState>(() =>
    googleDriveClient.getAuthState()
  );
  const [isDiscoveringDrive, setIsDiscoveringDrive] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [loadingProjectId, setLoadingProjectId] = useState<string | null>(null);
  const [hubTransferMessage, setHubTransferMessage] = useState<string | null>(null);
  const [driveAuthExpiredNotice, setDriveAuthExpiredNotice] = useState(false);
  const [isQuickReconnecting, setIsQuickReconnecting] = useState(false);
  const [syncConflicts, setSyncConflicts] = useState<{
    projectId: string;
    projectName: string;
    items: SyncConflictItem[];
  } | null>(null);

  // GitHub Sync state
  const [githubAuth, setGithubAuth] = useState<GitHubAuthState>(() =>
    githubClient.getAuthState()
  );
  const [activeGitHubState, setActiveGitHubState] = useState<GitHubProjectStateRecord | null>(null);
  const [isGitHubBusy, setIsGitHubBusy] = useState(false);
  const [isGitHubSettingsOpen, setIsGitHubSettingsOpen] = useState(false);
  const [githubRepoModal, setGithubRepoModal] = useState<{
    mode: 'import' | 'link';
    project?: ProjectListItem | null;
  } | null>(null);
  const [isGitHubSyncOpen, setIsGitHubSyncOpen] = useState(false);
  const [githubConflicts, setGithubConflicts] = useState<{
    projectId: string;
    projectName: string;
    items: GitHubConflictItem[];
    pendingRemoteHead: GitHubPendingRemoteHead;
  } | null>(null);

  // Shared Link Preview Session & Share Dialog state
  const [sharedSession, setSharedSession] = useState<LoadedSharedProject | null>(null);
  const [sharedLoadState, setSharedLoadState] = useState<{
    status: 'loading' | 'auth-required' | 'error';
    target: ShareTarget;
    progressText: string;
    errorMessage?: string;
    authError?: SharedLoadAuthRequiredError;
  } | null>(null);
  const [shareModalContext, setShareModalContext] = useState<{
    project: ProjectListItem | ProjectMeta | null;
    files?: Record<string, ProjectFileContent>;
    initialFilePath?: string;
    sharedTargetFallback?: ShareTarget | null;
  } | null>(null);
  const [isSavingSharedProject, setIsSavingSharedProject] = useState(false);

  // Missing Include / Library state
  const [missingIncludes, setMissingIncludes] = useState<string[]>([]);
  const [isResolvingInclude, setIsResolvingInclude] = useState(false);
  const [resolveProgressText, setResolveProgressText] = useState<string | null>(null);
  const [hasRemoteUrls, setHasRemoteUrls] = useState(false);

  // Hidden inputs & refs
  const addFilesInputRef = useRef<HTMLInputElement>(null);
  const newProjectFileInputRef = useRef<HTMLInputElement>(null);
  const newProjectFolderInputRef = useRef<HTMLInputElement>(null);
  const importTargetStorageRef = useRef<ProjectStorageType>('browser');

  const toastTimerRef = useRef<number | null>(null);
  const paramSeqRef = useRef(0);
  const extractDebounceRef = useRef<number | null>(null);
  const fileSaveDebounceRef = useRef<number | null>(null);
  const autoSyncDebounceRef = useRef<number | null>(null);
  const isRenderingRef = useRef(false);
  const pendingRenderRef = useRef<QueuedRender | null>(null);
  const gitShaCacheRef = useRef<ShaCache>(new Map());
  const lastGitRemoteCheckRef = useRef<Record<string, number>>({});

  const activeProjectIdRef = useRef(activeProjectId);
  activeProjectIdRef.current = activeProjectId;
  const activeProjectMetaRef = useRef(activeProjectMeta);
  activeProjectMetaRef.current = activeProjectMeta;
  const activeFilePathRef = useRef(activeFilePath);
  activeFilePathRef.current = activeFilePath;
  const installedFontsRef = useRef<Record<string, Uint8Array>>(installedFonts);
  installedFontsRef.current = installedFonts;
  const sharedSessionRef = useRef<LoadedSharedProject | null>(null);
  sharedSessionRef.current = sharedSession;
  const isWasmReadyRef = useRef(isWasmReady);
  isWasmReadyRef.current = isWasmReady;
  const renderedStlCacheKeyRef = useRef<string>('');
  const handleExportStlRef = useRef<() => void>(() => {});
  const viewportRef = useRef<Viewport3DHandle | null>(null);

  const projectDisplayName = activeProjectMeta?.name || 'MeineBox';
  const activeFileBaseName =
    (activeFilePath ? activeFilePath.split('/').pop()?.replace(/\.scad$/i, '') : '') ||
    projectDisplayName;
  const modelExportBaseName = resolveModelExportBaseName(
    activeFileBaseName,
    activeProfile,
    DESIGN_DEFAULTS_ID,
    parameterSets
  );
  const hasAnimationHint = useMemo(() => detectAnimationUsage(code), [code]);

  // Live 0ms working-tree diff for active GitHub project (before IndexedDB debounce completes)
  const activeGitWorkingDiff = useMemo(() => {
    if (
      activeProjectMeta?.storageType !== 'github' ||
      !activeGitHubState ||
      activeGitHubState.id !== activeProjectId
    ) {
      return null;
    }
    return computeWorkingTreeChanges(
      projectFiles,
      activeGitHubState.headShas,
      gitShaCacheRef.current
    );
  }, [activeProjectMeta?.storageType, activeGitHubState, activeProjectId, projectFiles]);

  const activeGitUncommittedCount =
    activeProjectMeta?.storageType === 'github'
      ? activeGitWorkingDiff
        ? activeGitWorkingDiff.changes.length
        : activeProjectMeta.github?.uncommittedCount || 0
      : 0;

  const activeGitUnpushedCount =
    activeProjectMeta?.storageType === 'github'
      ? activeGitHubState && activeGitHubState.id === activeProjectId
        ? activeGitHubState.unpushedCommits.length
        : activeProjectMeta.github?.unpushedCount || 0
      : 0;

  const otherUnsyncedGitHubCount = useMemo(() => {
    return projectsList.filter(
      (p) => p.id !== activeProjectId && isGitHubProjectDirty(p)
    ).length;
  }, [projectsList, activeProjectId]);

  const hasAnyUnsyncedGitHub =
    activeGitUncommittedCount > 0 || activeGitUnpushedCount > 0 || otherUnsyncedGitHubCount > 0;
  const hasAnyUnsyncedGitHubRef = useRef(hasAnyUnsyncedGitHub);
  hasAnyUnsyncedGitHubRef.current = hasAnyUnsyncedGitHub;

  const activeGitHasWriteAccess =
    activeProjectMeta?.storageType === 'github'
      ? githubAuth.isSignedIn && activeProjectMeta.github?.canPush !== false
      : true;
  const activeGitIsOwnRepo = Boolean(
    activeProjectMeta?.storageType === 'github' &&
      githubAuth.user &&
      activeProjectMeta.github?.owner.toLowerCase() === githubAuth.user.login.toLowerCase()
  );
  const showGitHubReadOnlyBanner = Boolean(
    activeProjectMeta?.storageType === 'github' &&
      (activeGitUncommittedCount > 0 || activeGitUnpushedCount > 0) &&
      !activeGitHasWriteAccess &&
      dismissedReadOnlyBannerId !== activeProjectId
  );

  useEffect(() => {
    if (
      dismissedReadOnlyBannerId &&
      (activeProjectId !== dismissedReadOnlyBannerId ||
        activeGitHasWriteAccess ||
        (activeGitUncommittedCount === 0 && activeGitUnpushedCount === 0))
    ) {
      setDismissedReadOnlyBannerId(null);
    }
  }, [
    dismissedReadOnlyBannerId,
    activeProjectId,
    activeGitHasWriteAccess,
    activeGitUncommittedCount,
    activeGitUnpushedCount
  ]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3500);
  }, []);

  const refreshLibraries = useCallback(async () => {
    try {
      const libs = await libraryStorage.getAllFiles();
      setInstalledLibraries(libs);
      return libs;
    } catch (e) {
      console.error('Failed to load libraries from IndexedDB:', e);
      return {};
    }
  }, []);

  const refreshFonts = useCallback(async () => {
    try {
      const fonts = await fontStorage.getAllFonts();
      setInstalledFonts(fonts);
      openscadService.setFonts(fonts);
      return fonts;
    } catch (e) {
      console.error('Failed to load fonts from IndexedDB:', e);
      return {};
    }
  }, []);

  const refreshProjectsList = useCallback(async (discoverDrive = false) => {
    if (discoverDrive) setIsDiscoveringDrive(true);
    try {
      const list = await projectRepository.listAllProjects({ discoverDrive });
      setProjectsList(list);
      const curId = activeProjectIdRef.current;
      if (curId) {
        const updatedCur = list.find((p) => p.id === curId && !p.isRemoteOnly);
        if (updatedCur) setActiveProjectMeta(updatedCur);
      }
      return list;
    } catch (e) {
      if (e instanceof DriveAuthError) {
        setDriveAuth(googleDriveClient.getAuthState());
        setDriveAuthExpiredNotice(true);
      } else {
        console.error('Failed to list projects:', e);
      }
      return await projectRepository.listAllProjects({ discoverDrive: false });
    } finally {
      if (discoverDrive) setIsDiscoveringDrive(false);
    }
  }, []);

  // Helper to extract missing include/use libraries from stderr
  const checkMissingInclude = useCallback((log: string) => {
    setMissingIncludes(extractMissingIncludesFromLog(log));
  }, []);

  const handleApplyAnimationFrame = useCallback(
    (frame: CachedAnimationFrame, frameStdout: string, frameStderr: string) => {
      setOffText(frame.offText);
      setStlBuffer(frame.stlBuffer);
      setHighlightStl(frame.highlightStl);
      setBackgroundStl(frame.backgroundStl);
      setLastRenderMode('preview');
      setStlModelKey(`${activeProjectIdRef.current}:${activeFilePathRef.current}`);
      setStdout(frameStdout);
      setStderr(frameStderr);
      setDurationMs(frame.durationMs);
      if (frameStderr) checkMissingInclude(frameStderr);
    },
    [checkMissingInclude]
  );

  const handleAnimationError = useCallback(
    (errMsg: string, errStderr: string, errStdout: string) => {
      setStderr(errStderr || errMsg);
      if (errStdout) setStdout(errStdout);
      setIsConsoleOpen(true);
      checkMissingInclude([errStderr, errMsg].filter(Boolean).join('\n'));
    },
    [checkMissingInclude]
  );

  const animation = useAnimationPlayer({
    code,
    activeFilePath,
    projectFiles,
    installedLibraries,
    installedFonts,
    activeParamValues,
    isWasmReady,
    viewportRef,
    onApplyFrame: handleApplyAnimationFrame,
    onError: handleAnimationError,
    onToast: showToast,
    activeFileBaseName
  });

  const animationTimeRef = useRef<number | undefined>(undefined);
  animationTimeRef.current = animation.isOpen ? animation.currentT : undefined;
  const animationPauseRef = useRef(animation.pause);
  animationPauseRef.current = animation.pause;

  // Native AST Parameter Schema extraction via OpenSCAD `-o .param`
  const extractParamsForFile = useCallback(
    async (
      codeStr: string = code,
      filesMap: Record<string, ProjectFileContent> = projectFiles,
      libsMap: Record<string, string> = installedLibraries,
      mainPath: string = activeFilePath
    ) => {
      const seq = ++paramSeqRef.current;
      setIsLoadingParams(true);
      try {
        const res = await openscadService.extractParamsWithLog(
          codeStr,
          Object.keys(filesMap).length > 0 ? filesMap : undefined,
          Object.keys(libsMap).length > 0 ? libsMap : undefined,
          mainPath || undefined
        );
        if (seq === paramSeqRef.current) {
          setParamDefs(res.parameters);
          checkMissingInclude(res.stderr);
        }
      } catch (err: unknown) {
        console.warn('Parameter extraction skipped/failed:', err);
        const errStderr =
          err && typeof err === 'object' && 'stderr' in err && typeof err.stderr === 'string'
            ? err.stderr
            : '';
        if (seq === paramSeqRef.current && errStderr) {
          checkMissingInclude(errStderr);
        }
      } finally {
        if (seq === paramSeqRef.current) {
          setIsLoadingParams(false);
        }
      }
    },
    [code, projectFiles, installedLibraries, activeFilePath, checkMissingInclude]
  );

  // Main Render Routine (defaults to fast F5 Preview with #/% modifiers & $preview=true)
  const handleRender = useCallback(
    async (
      codeToRender: string = code,
      filesToPass: Record<string, ProjectFileContent> = projectFiles,
      libsToPass: Record<string, string> = installedLibraries,
      mainPath: string = activeFilePath,
      paramValuesToPass: Record<string, string> = activeParamValues,
      mode: RenderMode = 'preview',
      animationTimeOverride?: number | null
    ) => {
      const resolvedAnimTime =
        animationTimeOverride === null
          ? undefined
          : animationTimeOverride !== undefined
          ? animationTimeOverride
          : animationTimeRef.current;

      if (isRenderingRef.current) {
        pendingRenderRef.current = {
          code: codeToRender,
          files: filesToPass,
          libs: libsToPass,
          mainPath,
          paramValues: paramValuesToPass,
          mode,
          animationTime: resolvedAnimTime
        };
        return;
      }

      isRenderingRef.current = true;
      setIsRendering(true);
      setStderr('');

      try {
        const result = await openscadService.compile(
          codeToRender,
          'stl',
          'manifold',
          Object.keys(filesToPass).length > 0 ? filesToPass : undefined,
          Object.keys(libsToPass).length > 0 ? libsToPass : undefined,
          mainPath || undefined,
          Object.keys(paramValuesToPass).length > 0 ? paramValuesToPass : undefined,
          mode,
          resolvedAnimTime
        );
        setOffText(result.offText);
        setStlBuffer(result.stlBuffer);
        setHighlightStl(result.highlightStl);
        setBackgroundStl(result.backgroundStl);
        setLastRenderMode(result.mode);
        setStlModelKey(`${activeProjectIdRef.current}:${mainPath}`);
        setStdout(result.stdout);
        setStderr(result.stderr);
        setDurationMs(result.durationMs);
        setHasRemoteUrls(Boolean(result.remoteUrls && result.remoteUrls.length > 0));
        checkMissingInclude(result.stderr);
        if (
          result.mode === 'render' &&
          result.stlBuffer &&
          result.stlBuffer.byteLength > 0 &&
          resolvedAnimTime === undefined
        ) {
          renderedStlCacheKeyRef.current = computeAnimationCacheKey({
            code: codeToRender,
            activeFilePath: mainPath,
            files: filesToPass,
            libraries: libsToPass,
            fonts: installedFontsRef.current,
            parameterValues: paramValuesToPass,
            steps: 2,
            loopMode: 'once'
          });
        } else {
          renderedStlCacheKeyRef.current = '';
        }
      } catch (err: unknown) {
        console.error('Render error:', err);
        const errMsg = err instanceof Error ? err.message : String(err);
        const errStderr =
          err && typeof err === 'object' && 'stderr' in err && typeof err.stderr === 'string'
            ? err.stderr
            : '';
        setStderr(errStderr || errMsg);
        if (err && typeof err === 'object' && 'stdout' in err && typeof err.stdout === 'string') {
          setStdout(err.stdout);
        }
        setIsConsoleOpen(true);
        checkMissingInclude([errStderr, errMsg].filter(Boolean).join('\n'));
      } finally {
        isRenderingRef.current = false;
        setIsRendering(false);

        const queued = pendingRenderRef.current;
        if (queued) {
          pendingRenderRef.current = null;
          handleRender(
            queued.code,
            queued.files,
            queued.libs,
            queued.mainPath,
            queued.paramValues,
            queued.mode,
            queued.animationTime === undefined ? null : queued.animationTime
          );
        }
      }
    },
    [code, projectFiles, installedLibraries, activeFilePath, activeParamValues, checkMissingInclude]
  );

  // Activate a loaded ProjectMeta + files cleanly in workspace state & trigger render
  const applyActivatedProject = useCallback(
    (
      meta: ProjectMeta,
      filesMap: Record<string, ProjectFileContent>,
      preferredFilePath?: string,
      preferredProfile?: string,
      preferredParamValues?: Record<string, string> | null
    ) => {
      const targetPath =
        preferredFilePath && filesMap[preferredFilePath] !== undefined
          ? preferredFilePath
          : meta.activeFilePath && filesMap[meta.activeFilePath] !== undefined
          ? meta.activeFilePath
          : pickDefaultScadPath(filesMap);

      const mainContent = targetPath && filesMap[targetPath] !== undefined
        ? fileContentToString(filesMap[targetPath])
        : DEFAULT_BLANK_SCAD;

      const companion = targetPath ? findCompanionPresetJson(targetPath, filesMap) : null;

      let nextProfile = DESIGN_DEFAULTS_ID;
      let nextParamValues: Record<string, string> = {};

      if (companion) {
        const matchedProfileKey = preferredProfile
          ? companion.parameterSets[preferredProfile] !== undefined
            ? preferredProfile
            : Object.keys(companion.parameterSets).find(
                (k) => k.toLowerCase() === preferredProfile.toLowerCase()
              )
          : undefined;
        if (
          matchedProfileKey &&
          matchedProfileKey !== DESIGN_DEFAULTS_ID &&
          companion.parameterSets[matchedProfileKey]
        ) {
          nextProfile = matchedProfileKey;
          nextParamValues = preferredParamValues
            ? { ...preferredParamValues }
            : { ...companion.parameterSets[matchedProfileKey] };
        } else if (preferredParamValues) {
          nextParamValues = { ...preferredParamValues };
        }
      } else if (preferredParamValues) {
        nextParamValues = { ...preferredParamValues };
      }

      setParamDefs([]);
      setActiveProjectId(meta.id);
      setActiveProjectMeta(meta);
      setProjectFiles(filesMap);
      setActiveFilePath(targetPath);
      setCode(mainContent);
      setParameterSets(companion ? companion.parameterSets : {});
      setCompanionJsonPath(companion ? companion.jsonPath : '');
      setActiveProfile(nextProfile);
      setActiveParamValues(nextParamValues);

      return {
        targetPath,
        mainContent,
        companionCount: companion ? Object.keys(companion.parameterSets).length : 0,
        nextParamValues
      };
    },
    []
  );

  // Flush any debounced code edit to IndexedDB before switching files, syncing, or moving
  const flushPendingFileSave = useCallback(async () => {
    if (fileSaveDebounceRef.current !== null) {
      window.clearTimeout(fileSaveDebounceRef.current);
      fileSaveDebounceRef.current = null;
      if (activeProjectId && activeFilePath && !sharedSessionRef.current) {
        const updated = await projectRepository.saveFile(activeProjectId, activeFilePath, code);
        if (updated) {
          setActiveProjectMeta(updated);
          setProjectsList((prev) =>
            prev.map((p) => (p.id === updated.id ? { ...updated, isRemoteOnly: false } : p))
          );
        }
      }
    }
  }, [activeProjectId, activeFilePath, code]);
  const flushPendingFileSaveRef = useRef(flushPendingFileSave);
  flushPendingFileSaveRef.current = flushPendingFileSave;

  // Execute Google Drive 2-way sync or fast pushOnly sync
  const handleSyncProject = useCallback(
    async (
      targetId: string = activeProjectIdRef.current,
      options?: { pushOnly?: boolean; silent?: boolean }
    ) => {
      if (!targetId) return;
      const meta = activeProjectMetaRef.current;
      if (meta && meta.id === targetId && meta.storageType !== 'gdrive') return;

      if (autoSyncDebounceRef.current !== null) {
        window.clearTimeout(autoSyncDebounceRef.current);
        autoSyncDebounceRef.current = null;
      }

      if (targetId === activeProjectIdRef.current) {
        await flushPendingFileSave();
      }

      setIsSyncing(true);
      try {
        const res = await projectRepository.syncDriveProject(targetId, {
          pushOnly: options?.pushOnly
        });

        setDriveAuthExpiredNotice(false);
        if (targetId === activeProjectIdRef.current) {
          setActiveProjectMeta(res.meta);
          if (res.pulledCount > 0 || res.deletedLocalCount > 0) {
            setProjectFiles(res.files);
            const targetPath =
              res.files[activeFilePath] !== undefined ? activeFilePath : res.meta.activeFilePath;
            if (targetPath && res.files[targetPath] !== undefined) {
              const updatedCode = fileContentToString(res.files[targetPath]);
              setActiveFilePath(targetPath);
              setCode(updatedCode);
              handleRender(
                updatedCode,
                res.files,
                installedLibraries,
                targetPath,
                activeParamValues
              );
              extractParamsForFile(updatedCode, res.files, installedLibraries, targetPath);
            }
          }
        }

        await refreshProjectsList(false);

        if (res.conflicts.length > 0) {
          setSyncConflicts({
            projectId: res.meta.id,
            projectName: res.meta.name,
            items: res.conflicts
          });
          showToast(
            `Sync-Konflikt in ${res.conflicts.length} ${
              res.conflicts.length === 1 ? 'Datei' : 'Dateien'
            } erkannt`
          );
        } else if (!options?.silent) {
          if (res.pulledCount > 0 || res.pushedCount > 0 || res.deletedRemoteCount > 0 || res.deletedLocalCount > 0) {
            showToast(
              `Drive synchronisiert (↓${res.pulledCount} / ↑${res.pushedCount})`
            );
          } else {
            showToast('Google Drive ist auf dem neuesten Stand');
          }
        }
      } catch (err: unknown) {
        if (err instanceof DriveAuthError) {
          setDriveAuth(googleDriveClient.getAuthState());
          setDriveAuthExpiredNotice(true);
          if (!options?.silent) {
            showToast('Google-Drive-Sitzung abgelaufen — lokale Änderungen sind sicher.');
          }
        } else if (!options?.silent) {
          showToast(
            `Sync-Fehler: ${err instanceof Error ? err.message : 'Unbekannter Fehler'}`
          );
        }
        await refreshProjectsList(false);
      } finally {
        setIsSyncing(false);
      }
    },
    [
      flushPendingFileSave,
      activeFilePath,
      installedLibraries,
      activeParamValues,
      handleRender,
      extractParamsForFile,
      refreshProjectsList,
      showToast
    ]
  );

  // Silently preload GIS when Drive was previously connected so 1-click reconnect stays synchronous
  useEffect(() => {
    const shouldPreload =
      !driveAuth.isSignedIn &&
      Boolean(driveConfig.rootFolderId || driveConfig.lastUserEmail || driveAuthExpiredNotice) &&
      checkOAuthOriginCompatibility().compatible &&
      (typeof navigator === 'undefined' || navigator.onLine);
    if (shouldPreload && !googleDriveClient.isGisLoaded()) {
      googleDriveClient.preloadGis().catch(() => {});
    }
  }, [driveAuth.isSignedIn, driveConfig.rootFolderId, driveConfig.lastUserEmail, driveAuthExpiredNotice]);

  // Keep Google Drive auth & config synchronized across tabs and window focus
  useEffect(() => {
    const syncAuthFromBrowser = () => {
      const nextAuth = googleDriveClient.getAuthState();
      setDriveAuth((prev) => {
        if (
          prev.isSignedIn === nextAuth.isSignedIn &&
          prev.expiresAt === nextAuth.expiresAt &&
          prev.user?.email === nextAuth.user?.email
        ) {
          return prev;
        }
        return nextAuth;
      });
      if (nextAuth.isSignedIn) {
        setDriveAuthExpiredNotice(false);
      } else if (
        activeProjectMeta?.storageType === 'gdrive' &&
        (driveConfig.lastUserEmail || driveConfig.rootFolderId)
      ) {
        setDriveAuthExpiredNotice(true);
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === 'webscad_gdrive_config' || e.key === null) {
        setDriveConfig(googleDriveClient.getConfig());
      }
      if (e.key === 'webscad_gdrive_token' || e.key === 'webscad_gdrive_config' || e.key === null) {
        syncAuthFromBrowser();
      }
      if (
        e.key === GITHUB_CONFIG_STORAGE_KEY ||
        e.key === GITHUB_TOKEN_STORAGE_KEY ||
        e.key === null
      ) {
        setGithubAuth(githubClient.getAuthState());
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncAuthFromBrowser();
        setGithubAuth(githubClient.getAuthState());
      } else if (document.visibilityState === 'hidden') {
        void flushPendingFileSaveRef.current();
      }
    };

    const onFocusSync = () => {
      syncAuthFromBrowser();
      setGithubAuth(githubClient.getAuthState());
    };

    window.addEventListener('focus', onFocusSync);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocusSync);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [activeProjectMeta?.storageType, driveConfig.lastUserEmail, driveConfig.rootFolderId]);

  // Warn user & allow blocking window close whenever ANY GitHub project has uncommitted/unpushed work
  // (Skipped during ephemeral shared-link preview sessions so guest tabs close cleanly)
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (sharedSessionRef.current || !hasAnyUnsyncedGitHubRef.current) return;
      void flushPendingFileSaveRef.current();
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  // Update document title to highlight shared previews or unsynced GitHub projects
  useEffect(() => {
    if (sharedSession) {
      document.title = `${sharedSession.displayName} (Geteilt) — WebSCAD`;
    } else if (hasAnyUnsyncedGitHub) {
      document.title = `● ${projectDisplayName} (nicht gepusht) — WebSCAD`;
    } else {
      document.title = `${projectDisplayName} — WebSCAD`;
    }
  }, [sharedSession, hasAnyUnsyncedGitHub, projectDisplayName]);

  // Preload GIS whenever the shared-link auth screen requires Google Drive sign-in
  useEffect(() => {
    const needsDriveGis =
      sharedLoadState?.status === 'auth-required' &&
      sharedLoadState.target.source === 'gdrive' &&
      checkOAuthOriginCompatibility().compatible &&
      (typeof navigator === 'undefined' || navigator.onLine);
    if (needsDriveGis && !googleDriveClient.isGisLoaded()) {
      googleDriveClient.preloadGis().catch(() => {});
    }
  }, [sharedLoadState]);

  // Keep activeGitHubState synchronized with active GitHub project & perform rate-limited read-only status check
  useEffect(() => {
    let cancelled = false;
    const meta = activeProjectMeta;
    if (!meta || meta.storageType !== 'github') {
      setActiveGitHubState(null);
      return;
    }

    gitShaCacheRef.current.clear();
    githubProjectStateStorage
      .get(meta.id)
      .then((rec) => {
        if (!cancelled) setActiveGitHubState(rec);
      })
      .catch(() => {});

    const maybeCheckRemote = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const now = Date.now();
      const last = lastGitRemoteCheckRef.current[meta.id] || 0;
      if (now - last < 60_000) return;
      lastGitRemoteCheckRef.current[meta.id] = now;
      githubSyncService
        .checkRemoteStatus(meta.id)
        .then((updatedMeta) => {
          if (!cancelled && updatedMeta.id === activeProjectIdRef.current) {
            setActiveProjectMeta(updatedMeta);
            setProjectsList((prev) =>
              prev.map((p) => (p.id === updatedMeta.id ? { ...updatedMeta, isRemoteOnly: false } : p))
            );
          }
        })
        .catch(() => {});
    };

    maybeCheckRemote();
    const onFocusCheck = () => maybeCheckRemote();
    window.addEventListener('focus', onFocusCheck);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocusCheck);
    };
  }, [activeProjectMeta?.id, activeProjectMeta?.storageType]);

  const handleQuickReconnectDrive = () => {
    const cfg = googleDriveClient.getConfig();
    if (
      !googleDriveClient.getEffectiveClientId(cfg) ||
      !checkOAuthOriginCompatibility().compatible ||
      !googleDriveClient.isGisLoaded()
    ) {
      setIsDriveSettingsOpen(true);
      return;
    }

    setIsQuickReconnecting(true);
    // Start synchronously inside tap gesture so mobile browsers allow the OAuth popup
    googleDriveClient
      .signIn({ interactive: true, forceAccountPicker: false })
      .then(async () => {
        setDriveConfig(googleDriveClient.getConfig());
        setDriveAuth(googleDriveClient.getAuthState());
        setDriveAuthExpiredNotice(false);
        await refreshProjectsList(true);
        if (activeProjectMeta?.storageType === 'gdrive' && activeProjectIdRef.current) {
          await handleSyncProject(activeProjectIdRef.current, { silent: true });
        }
        showToast('Google Drive wieder verbunden');
      })
      .catch((err: unknown) => {
        showToast(err instanceof Error ? err.message : 'Wiederverbinden fehlgeschlagen.');
        setIsDriveSettingsOpen(true);
      })
      .finally(() => {
        setIsQuickReconnecting(false);
      });
  };

  // Schedule debounced auto-sync for Google Drive projects
  const scheduleAutoSync = useCallback(
    (projectId: string) => {
      if (!projectId) return;
      const cfg = googleDriveClient.getConfig();
      if (!cfg.autoSync || !googleDriveClient.isSignedIn()) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      if (autoSyncDebounceRef.current !== null) {
        window.clearTimeout(autoSyncDebounceRef.current);
      }
      autoSyncDebounceRef.current = window.setTimeout(() => {
        autoSyncDebounceRef.current = null;
        handleSyncProject(projectId, { pushOnly: true, silent: true }).catch(() => {});
      }, 1500);
    },
    [handleSyncProject]
  );

  const clearShareParamsAndSession = useCallback(() => {
    setSharedSession(null);
    setSharedLoadState(null);
    if (typeof window !== 'undefined') {
      const cleaned = stripShareParamsFromUrl();
      if (cleaned !== window.location.href) {
        window.history.replaceState(null, '', cleaned);
      }
    }
  }, []);

  const activateLoadedSharedProject = useCallback(
    (loaded: LoadedSharedProject, libsOverride?: Record<string, string>) => {
      const now = Date.now();
      const ephemeralMeta: ProjectMeta = {
        id: '',
        name: loaded.displayName,
        kind: loaded.target.source === 'github' ? 'github' : 'folder',
        storageType: 'browser',
        fileCount: Object.keys(loaded.files).length,
        scadCount: countScadFiles(loaded.files),
        activeFilePath: loaded.activeFilePath,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'local'
      };

      const targetView = shareViewToAppView(loaded.target.view);
      setViewMode(targetView);
      if (loaded.target.view === 'customizer') {
        setIsSidebarOpen(false);
      }

      setActiveGitHubState(null);
      setSharedSession(loaded);
      setSharedLoadState(null);

      const applied = applyActivatedProject(
        ephemeralMeta,
        loaded.files,
        loaded.activeFilePath,
        loaded.target.preset
      );

      if (loaded.requestedFileMissing && loaded.target.file) {
        showToast(
          `Hinweis: „${loaded.target.file}“ nicht gefunden — „${loaded.activeFilePath}“ geöffnet`
        );
      }

      if (initialRenderDone.current && isWasmReadyRef.current) {
        const libsToUse = libsOverride || installedLibraries;
        handleRender(
          applied.mainContent,
          loaded.files,
          libsToUse,
          applied.targetPath,
          applied.nextParamValues
        );
        extractParamsForFile(
          applied.mainContent,
          loaded.files,
          libsToUse,
          applied.targetPath
        );
      }
    },
    [applyActivatedProject, extractParamsForFile, handleRender, installedLibraries, showToast]
  );

  const startLoadingShareTarget = useCallback(
    async (target: ShareTarget, libsOverride?: Record<string, string>) => {
      animationPauseRef.current();
      const targetView = shareViewToAppView(target.view);
      setViewMode(targetView);
      if (target.view === 'customizer') {
        setIsSidebarOpen(false);
      }

      setSharedLoadState({
        status: 'loading',
        target,
        progressText:
          target.source === 'github'
            ? `Lade GitHub-Projekt ${target.owner}/${target.repo}…`
            : 'Lade Projekt von Google Drive…'
      });

      try {
        const loaded = await loadSharedProject(target, {
          onProgress: (stage, done, total) => {
            const countText =
              total !== undefined && total > 0 && done !== undefined
                ? ` (${done}/${total})`
                : '';
            setSharedLoadState((prev) =>
              prev && prev.status === 'loading'
                ? { ...prev, progressText: `${stage}${countText}` }
                : prev
            );
          }
        });
        activateLoadedSharedProject(loaded, libsOverride);
        showToast(
          `Geteiltes Projekt „${loaded.displayName}“ geladen (${Object.keys(loaded.files).length} Dateien)`
        );
      } catch (err: unknown) {
        if (err instanceof SharedLoadAuthRequiredError) {
          setSharedLoadState({
            status: 'auth-required',
            target,
            progressText: '',
            authError: err
          });
          return;
        }
        setSharedLoadState({
          status: 'error',
          target,
          progressText: '',
          errorMessage:
            err instanceof Error ? err.message : 'Geteiltes Projekt konnte nicht geladen werden.'
        });
      }
    },
    [activateLoadedSharedProject, showToast]
  );

  // Coordinated initialization from IndexedDB + LocalStorage (+ optional URL Share Link)
  useEffect(() => {
    async function initStorage() {
      try {
        const [libs, fonts, initialProjects, legacyFiles] = await Promise.all([
          libraryStorage.getAllFiles(),
          fontStorage.getAllFonts(),
          projectRepository.listAllProjects({ discoverDrive: false }),
          projectStorage.getAllFiles()
        ]);
        setInstalledLibraries(libs);
        setInstalledFonts(fonts);
        openscadService.setFonts(fonts);

        const initialShareTarget =
          typeof window !== 'undefined'
            ? parseShareLinkFromSearch(window.location.search)
            : null;

        const savedCode =
          localStorage.getItem('webscad_current_code') ||
          localStorage.getItem('scadpocket_current_code');
        const savedName =
          localStorage.getItem('webscad_current_name') ||
          localStorage.getItem('scadpocket_current_name');
        const savedProfile = localStorage.getItem('webscad_current_profile');
        const savedFilePath = localStorage.getItem('webscad_current_filepath');
        const savedActiveProjectId = localStorage.getItem('webscad_active_project_id') || '';
        const savedParamValuesRaw = localStorage.getItem('webscad_current_param_values');
        const savedSplitOrientation = localStorage.getItem('webscad_split_orientation');
        const savedSidebarOpen = localStorage.getItem('webscad_sidebar_open');

        if (savedSplitOrientation === 'stacked' || savedSplitOrientation === 'side-by-side') {
          setSplitOrientation(savedSplitOrientation);
        }

        if (
          typeof window !== 'undefined' &&
          window.innerWidth >= 1024 &&
          initialShareTarget?.view !== 'customizer'
        ) {
          setIsSidebarOpen(savedSidebarOpen !== 'false');
        } else {
          setIsSidebarOpen(false);
        }

        let savedParamValues: Record<string, string> | null = null;
        if (savedParamValuesRaw) {
          try {
            const parsed = JSON.parse(savedParamValuesRaw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              savedParamValues = parsed;
            }
          } catch {
            // Ignore malformed saved params
          }
        }

        let list = initialProjects;
        let resolvedProjectId = savedActiveProjectId;

        // Legacy v2 -> v4 migration
        if (list.length === 0 && legacyFiles && Object.keys(legacyFiles).length > 0) {
          const legacyKeys = Object.keys(legacyFiles);
          const legacyPath =
            savedFilePath && legacyFiles[savedFilePath] !== undefined
              ? savedFilePath
              : pickDefaultScadPath(legacyFiles);
          const migratedName =
            legacyKeys.length > 1
              ? savedName || 'Gespeicherter Ordner'
              : legacyPath.split('/').pop()?.replace(/\.scad$/i, '') ||
                savedName ||
                'Gespeichertes Projekt';
          const migratedKind: SavedProjectKind = legacyKeys.length > 1 ? 'folder' : 'file';
          const now = Date.now();
          const migratedMeta: ProjectMeta = {
            id: makeProjectId(migratedName),
            name: migratedName,
            kind: migratedKind,
            storageType: 'browser',
            fileCount: legacyKeys.length,
            scadCount: countScadFiles(legacyFiles),
            activeFilePath: legacyPath,
            createdAt: now,
            updatedAt: now,
            syncStatus: 'local'
          };
          await savedProjectsStorage.saveProject(migratedMeta, legacyFiles);
          await projectStorage.clearAll();
          list = [{ ...migratedMeta, isRemoteOnly: false }];
          resolvedProjectId = migratedMeta.id;
        }

        // Always-project boot unless booting straight into a shared link preview
        if (list.length === 0 && !initialShareTarget) {
          const bootName = savedName || 'MeineBox';
          const bootCode = savedCode || TEMPLATES[0].code;
          const bootPath = savedFilePath || 'main.scad';
          const created = await projectRepository.createProject({
            name: bootName,
            storageType: 'browser',
            kind: savedCode ? 'blank' : 'template',
            files: { [bootPath]: bootCode },
            activeFilePath: bootPath
          });
          list = [{ ...created.meta, isRemoteOnly: false }];
          resolvedProjectId = created.meta.id;
        }

        setProjectsList(list);

        if (initialShareTarget) {
          await startLoadingShareTarget(initialShareTarget, libs);
          return;
        }

        const targetMeta =
          (resolvedProjectId ? list.find((p) => p.id === resolvedProjectId) : undefined) || list[0];

        const loaded = await projectRepository.openProject(targetMeta);
        if (loaded) {
          const isSameProject = savedActiveProjectId === loaded.meta.id;
          applyActivatedProject(
            loaded.meta,
            loaded.files,
            isSameProject ? savedFilePath || undefined : undefined,
            isSameProject ? savedProfile || undefined : undefined,
            isSameProject ? savedParamValues : null
          );

          // Non-blocking background Drive discovery & sync if signed in
          const cfg = googleDriveClient.getConfig();
          if (googleDriveClient.isSignedIn() && cfg.rootFolderId && navigator.onLine) {
            projectRepository
              .listAllProjects({ discoverDrive: true })
              .then((discovered) => setProjectsList(discovered))
              .catch(() => {});
            if (loaded.meta.storageType === 'gdrive') {
              projectRepository
                .syncDriveProject(loaded.meta.id)
                .then((res) => {
                  if (res.meta.id === activeProjectIdRef.current) {
                    setActiveProjectMeta(res.meta);
                    if (res.conflicts.length > 0) {
                      setSyncConflicts({
                        projectId: res.meta.id,
                        projectName: res.meta.name,
                        items: res.conflicts
                      });
                    } else if (res.pulledCount > 0 || res.deletedLocalCount > 0) {
                      setProjectFiles(res.files);
                      const nextPath =
                        res.files[res.meta.activeFilePath] !== undefined
                          ? res.meta.activeFilePath
                          : pickDefaultScadPath(res.files);
                      if (nextPath && res.files[nextPath] !== undefined) {
                        setActiveFilePath(nextPath);
                        setCode(fileContentToString(res.files[nextPath]));
                      }
                    }
                  }
                })
                .catch(() => {});
            }
          } else if (loaded.meta.storageType === 'gdrive' && !googleDriveClient.isSignedIn()) {
            setDriveAuthExpiredNotice(true);
          }
        }
      } catch (e) {
        console.error('Failed to initialize storage from IndexedDB:', e);
      } finally {
        setIsStorageReady(true);
      }
    }
    initStorage();
  }, [applyActivatedProject]);

  // Persist workspace metadata to LocalStorage once initialization completed
  // (Skipped while previewing a shared link so user's saved session stays untouched)
  useEffect(() => {
    if (!isStorageReady || sharedSession) return;
    try {
      localStorage.setItem('webscad_current_code', code);
      localStorage.setItem('webscad_current_name', projectDisplayName);
      localStorage.setItem('webscad_current_presets', JSON.stringify(parameterSets));
      localStorage.setItem('webscad_current_profile', activeProfile);
      localStorage.setItem('webscad_current_param_values', JSON.stringify(activeParamValues));
      localStorage.setItem('webscad_split_orientation', splitOrientation);
      if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
        localStorage.setItem('webscad_sidebar_open', String(isSidebarOpen));
      }
      if (activeFilePath) {
        localStorage.setItem('webscad_current_filepath', activeFilePath);
      } else {
        localStorage.removeItem('webscad_current_filepath');
      }
      if (activeProjectId) {
        localStorage.setItem('webscad_active_project_id', activeProjectId);
      } else {
        localStorage.removeItem('webscad_active_project_id');
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [
    isStorageReady,
    code,
    projectDisplayName,
    parameterSets,
    activeProfile,
    activeParamValues,
    activeFilePath,
    activeProjectId,
    splitOrientation,
    isSidebarOpen,
    sharedSession
  ]);

  // WASM ready listener
  useEffect(() => {
    const unsub = openscadService.onReady((ready) => {
      setIsWasmReady(ready);
    });
    return unsub;
  }, []);

  // Reconnect auto-sync listener
  useEffect(() => {
    const handleOnline = () => {
      const meta = activeProjectMetaRef.current;
      if (
        meta &&
        meta.storageType === 'gdrive' &&
        (meta.syncStatus === 'dirty' || meta.syncStatus === 'error') &&
        googleDriveClient.isSignedIn()
      ) {
        handleSyncProject(meta.id, { silent: true }).catch(() => {});
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [handleSyncProject]);

  // Update code from CodeEditor, persist to project store, re-extract parameters & schedule Drive sync
  const handleCodeChange = useCallback(
    (newCode: string) => {
      animationPauseRef.current();
      setCode(newCode);

      let nextFiles = projectFiles;
      if (activeFilePath && (activeProjectId || sharedSessionRef.current)) {
        nextFiles = { ...projectFiles, [activeFilePath]: newCode };
        setProjectFiles(nextFiles);

        if (activeProjectId && !sharedSessionRef.current) {
          if (fileSaveDebounceRef.current !== null) {
            window.clearTimeout(fileSaveDebounceRef.current);
          }
          const targetProjectId = activeProjectId;
          const targetPath = activeFilePath;
          const isDriveProject = activeProjectMetaRef.current?.storageType === 'gdrive';

          fileSaveDebounceRef.current = window.setTimeout(async () => {
            fileSaveDebounceRef.current = null;
            try {
              const updatedMeta = await projectRepository.saveFile(
                targetProjectId,
                targetPath,
                newCode
              );
              if (updatedMeta) {
                if (targetProjectId === activeProjectIdRef.current) {
                  setActiveProjectMeta(updatedMeta);
                }
                setProjectsList((prev) =>
                  prev.map((p) =>
                    p.id === updatedMeta.id ? { ...updatedMeta, isRemoteOnly: false } : p
                  )
                );
              }
              if (isDriveProject) {
                scheduleAutoSync(targetProjectId);
              }
            } catch (e) {
              console.error('Failed to save file:', e);
            }
          }, 450);
        }
      }

      if (extractDebounceRef.current !== null) {
        window.clearTimeout(extractDebounceRef.current);
      }
      extractDebounceRef.current = window.setTimeout(() => {
        extractParamsForFile(newCode, nextFiles, installedLibraries, activeFilePath);
      }, 600);
    },
    [
      activeProjectId,
      activeFilePath,
      projectFiles,
      installedLibraries,
      extractParamsForFile,
      scheduleAutoSync
    ]
  );

  // Persist parameterSets into companion JSON file inside active project & trigger sync if Drive
  const handleParameterSetsChange = useCallback(
    (newSets: Record<string, Record<string, string>>) => {
      setParameterSets(newSets);

      if (activeFilePath && (activeProjectId || sharedSessionRef.current)) {
        const targetJsonPath = companionJsonPath || activeFilePath.replace(/\.scad$/i, '.json');
        const jsonStr = JSON.stringify(
          {
            fileFormatVersion: '1',
            parameterSets: newSets
          },
          null,
          2
        );
        setCompanionJsonPath(targetJsonPath);
        setProjectFiles((prev) => ({ ...prev, [targetJsonPath]: jsonStr }));
        if (activeProjectId && !sharedSessionRef.current) {
          projectRepository
            .saveFile(activeProjectId, targetJsonPath, jsonStr)
            .then((updatedMeta) => {
              if (updatedMeta) {
                if (updatedMeta.id === activeProjectIdRef.current) {
                  setActiveProjectMeta(updatedMeta);
                }
                setProjectsList((prev) =>
                  prev.map((p) =>
                    p.id === updatedMeta.id ? { ...updatedMeta, isRemoteOnly: false } : p
                  )
                );
                if (updatedMeta.storageType === 'gdrive') {
                  scheduleAutoSync(updatedMeta.id);
                }
              }
            })
            .catch(console.error);
        }
      }
    },
    [activeProjectId, activeFilePath, companionJsonPath, scheduleAutoSync]
  );

  // Update active Customizer parameter overrides
  const handleActiveParamValuesChange = useCallback(
    (values: Record<string, string>, triggerRender = false) => {
      setActiveParamValues(values);
      if (triggerRender) {
        handleRender(code, projectFiles, installedLibraries, activeFilePath, values);
      }
    },
    [code, projectFiles, installedLibraries, activeFilePath, handleRender]
  );

  const hasErrors = Boolean(
    stderr &&
      (/^(ERROR|syntax error|parse error)/im.test(stderr) || stderr.includes('exited with code'))
  );
  const hasWarnings = Boolean(stderr && /^WARNING:/im.test(stderr));

  // Auto-render & extract Customizer parameters once WASM and storage are ready
  const initialRenderDone = useRef(false);
  useEffect(() => {
    if (isWasmReady && isStorageReady && !sharedLoadState && !initialRenderDone.current) {
      initialRenderDone.current = true;
      handleRender(code, projectFiles, installedLibraries, activeFilePath, activeParamValues);
      extractParamsForFile(code, projectFiles, installedLibraries, activeFilePath);
    }
  }, [
    isWasmReady,
    isStorageReady,
    sharedLoadState,
    handleRender,
    extractParamsForFile,
    code,
    projectFiles,
    installedLibraries,
    activeFilePath,
    activeParamValues
  ]);

  // Handle Missing Include / Library Dynamic Download (including transitive dependencies)
  const handleDownloadMissingInclude = async () => {
    const resolvable = missingIncludes.filter((p) => libraryResolver.getDownloadUrl(p) !== null);
    if (resolvable.length === 0) return;

    setIsResolvingInclude(true);
    setResolveProgressText('Lade...');
    try {
      const existingPaths = new Set(Object.keys(installedLibraries));
      const allFetchedBySource = new Map<string, Record<string, string>>();
      let totalDownloaded = 0;

      for (const libPath of resolvable) {
        if (existingPaths.has(libPath)) continue;
        const files = await libraryResolver.fetchIncludeTree(libPath, {
          existingPaths,
          onProgress: (_done, currentPath) => {
            setResolveProgressText(
              `Lade (${totalDownloaded + _done}): ${currentPath.split('/').pop() || currentPath}`
            );
          }
        });

        for (const f of files) {
          existingPaths.add(f.localPath);
          totalDownloaded++;
          let bucket = allFetchedBySource.get(f.source);
          if (!bucket) {
            bucket = {};
            allFetchedBySource.set(f.source, bucket);
          }
          bucket[f.localPath] = f.content;
        }
      }

      if (totalDownloaded === 0) {
        throw new Error(
          `Kein automatischer Download-Pfad für "${missingIncludes[0]}" gefunden. Bitte manuell im Bibliotheks-Manager hinzufügen.`
        );
      }

      for (const [source, filesMap] of allFetchedBySource.entries()) {
        await libraryStorage.saveFiles(filesMap, source);
      }

      const updatedLibs = await refreshLibraries();
      setMissingIncludes([]);
      showToast(
        totalDownloaded === 1
          ? `Bibliothek "${resolvable[0]}" geladen`
          : `${totalDownloaded} Bibliotheksdateien geladen`
      );

      handleRender(code, projectFiles, updatedLibs, activeFilePath, activeParamValues);
      extractParamsForFile(code, projectFiles, updatedLibs, activeFilePath);
    } catch (err: unknown) {
      alert(
        `Fehler beim Laden der Bibliothek: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setIsResolvingInclude(false);
      setResolveProgressText(null);
    }
  };

  // Switch active file within the current project
  const handleSelectProjectFile = async (selectedPath: string) => {
    animationPauseRef.current();
    await flushPendingFileSave();

    const updatedFiles =
      activeFilePath && projectFiles[activeFilePath] !== undefined
        ? { ...projectFiles, [activeFilePath]: code }
        : projectFiles;

    const rawContent = updatedFiles[selectedPath];
    if (rawContent === undefined) return;
    const fileContent = fileContentToString(rawContent);

    if (activeProjectId && !sharedSessionRef.current) {
      const updatedMeta = await projectRepository.updateMeta(activeProjectId, {
        activeFilePath: selectedPath,
        updatedAt: Date.now()
      });
      if (updatedMeta) {
        setActiveProjectMeta(updatedMeta);
      }
    }

    const companion = findCompanionPresetJson(selectedPath, updatedFiles);
    setParamDefs([]);
    setProjectFiles(updatedFiles);
    setActiveFilePath(selectedPath);
    setCode(fileContent);
    setActiveProfile(DESIGN_DEFAULTS_ID);
    setActiveParamValues({});
    setParameterSets(companion ? companion.parameterSets : {});
    setCompanionJsonPath(companion ? companion.jsonPath : '');

    if (companion) {
      showToast(
        `Datei "${selectedPath}" geöffnet (${Object.keys(companion.parameterSets).length} Profile)`
      );
    } else {
      showToast(`Datei "${selectedPath}" geöffnet`);
    }

    handleRender(fileContent, updatedFiles, installedLibraries, selectedPath, {});
    extractParamsForFile(fileContent, updatedFiles, installedLibraries, selectedPath);
  };

  // Create a new file inside the active project (from Sidebar)
  const handleCreateFileInProject = async (relPath: string) => {
    animationPauseRef.current();
    const check = validateRelativePath(relPath);
    if (!check.valid) throw new Error(check.error || 'Ungültiger Pfad.');
    const targetPath = check.normalized;

    await flushPendingFileSave();
    const isJson = /\.json$/i.test(targetPath);
    const defaultContent = isJson
      ? JSON.stringify({ fileFormatVersion: '1', parameterSets: {} }, null, 2)
      : `// ${targetPath}\n\n`;

    const nextFiles: Record<string, ProjectFileContent> = {
      ...projectFiles,
      [targetPath]: defaultContent
    };
    setProjectFiles(nextFiles);

    if (activeProjectId && !sharedSessionRef.current) {
      const updatedMeta = await projectRepository.saveFile(activeProjectId, targetPath, defaultContent);
      if (updatedMeta) {
        setActiveProjectMeta(updatedMeta);
        setProjectsList((prev) =>
          prev.map((p) => (p.id === updatedMeta.id ? { ...updatedMeta, isRemoteOnly: false } : p))
        );
        if (updatedMeta.storageType === 'gdrive') {
          scheduleAutoSync(updatedMeta.id);
        }
      }
    }

    if (/\.scad$/i.test(targetPath)) {
      if (activeProjectId && !sharedSessionRef.current) {
        await projectRepository.updateMeta(activeProjectId, { activeFilePath: targetPath });
      }
      setParamDefs([]);
      setActiveFilePath(targetPath);
      setCode(defaultContent);
      setParameterSets({});
      setCompanionJsonPath('');
      setActiveProfile(DESIGN_DEFAULTS_ID);
      setActiveParamValues({});
      handleRender(defaultContent, nextFiles, installedLibraries, targetPath, {});
      extractParamsForFile(defaultContent, nextFiles, installedLibraries, targetPath);
    }
    showToast(`Datei "${targetPath}" erstellt`);
  };

  // Rename a file inside the active project
  const handleRenameFileInProject = async (oldPath: string, newPath: string) => {
    await flushPendingFileSave();
    if (sharedSessionRef.current) {
      if (projectFiles[oldPath] === undefined) return;
      const nextFiles = { ...projectFiles };
      nextFiles[newPath] = nextFiles[oldPath];
      delete nextFiles[oldPath];
      setProjectFiles(nextFiles);
      if (activeFilePath === oldPath) {
        const updatedCode = fileContentToString(nextFiles[newPath]);
        setActiveFilePath(newPath);
        setCode(updatedCode);
        const companion = findCompanionPresetJson(newPath, nextFiles);
        setParameterSets(companion ? companion.parameterSets : {});
        setCompanionJsonPath(companion ? companion.jsonPath : '');
        handleRender(updatedCode, nextFiles, installedLibraries, newPath, activeParamValues);
        extractParamsForFile(updatedCode, nextFiles, installedLibraries, newPath);
      }
      showToast(`Umbenannt zu "${newPath}"`);
      return;
    }
    if (!activeProjectId) return;

    const res = await projectRepository.renameFile(activeProjectId, oldPath, newPath);
    if (!res) return;

    setProjectFiles(res.files);
    setActiveProjectMeta(res.meta);
    await refreshProjectsList(false);

    if (activeFilePath === oldPath && res.files[newPath] !== undefined) {
      const updatedCode = fileContentToString(res.files[newPath]);
      setActiveFilePath(newPath);
      setCode(updatedCode);
      const companion = findCompanionPresetJson(newPath, res.files);
      setParameterSets(companion ? companion.parameterSets : {});
      setCompanionJsonPath(companion ? companion.jsonPath : '');
      handleRender(updatedCode, res.files, installedLibraries, newPath, activeParamValues);
      extractParamsForFile(updatedCode, res.files, installedLibraries, newPath);
    }

    if (res.meta.storageType === 'gdrive') {
      scheduleAutoSync(res.meta.id);
    }
    showToast(`Umbenannt zu "${newPath}"`);
  };

  // Delete a file inside the active project
  const handleDeleteFileInProject = async (relPath: string) => {
    animationPauseRef.current();
    if (Object.keys(projectFiles).length <= 1) {
      showToast('Die letzte Datei im Projekt kann nicht gelöscht werden.');
      return;
    }
    await flushPendingFileSave();
    if (sharedSessionRef.current) {
      const nextFiles = { ...projectFiles };
      delete nextFiles[relPath];
      setProjectFiles(nextFiles);
      if (activeFilePath === relPath) {
        const fallbackPath = pickDefaultScadPath(nextFiles);
        if (fallbackPath && nextFiles[fallbackPath] !== undefined) {
          const nextCode = fileContentToString(nextFiles[fallbackPath]);
          setActiveFilePath(fallbackPath);
          setCode(nextCode);
          const companion = findCompanionPresetJson(fallbackPath, nextFiles);
          setParameterSets(companion ? companion.parameterSets : {});
          setCompanionJsonPath(companion ? companion.jsonPath : '');
          setActiveProfile(DESIGN_DEFAULTS_ID);
          setActiveParamValues({});
          handleRender(nextCode, nextFiles, installedLibraries, fallbackPath, {});
          extractParamsForFile(nextCode, nextFiles, installedLibraries, fallbackPath);
        }
      }
      showToast(`"${relPath}" gelöscht`);
      return;
    }
    if (!activeProjectId) return;

    const res = await projectRepository.deleteFile(activeProjectId, relPath);
    if (!res) return;

    setProjectFiles(res.files);
    setActiveProjectMeta(res.meta);
    await refreshProjectsList(false);

    if (activeFilePath === relPath) {
      const fallbackPath = res.meta.activeFilePath || pickDefaultScadPath(res.files);
      if (fallbackPath && res.files[fallbackPath] !== undefined) {
        const nextCode = fileContentToString(res.files[fallbackPath]);
        setActiveFilePath(fallbackPath);
        setCode(nextCode);
        const companion = findCompanionPresetJson(fallbackPath, res.files);
        setParameterSets(companion ? companion.parameterSets : {});
        setCompanionJsonPath(companion ? companion.jsonPath : '');
        setActiveProfile(DESIGN_DEFAULTS_ID);
        setActiveParamValues({});
        handleRender(nextCode, res.files, installedLibraries, fallbackPath, {});
        extractParamsForFile(nextCode, res.files, installedLibraries, fallbackPath);
      } else {
        setActiveFilePath('');
        setCode(DEFAULT_BLANK_SCAD);
      }
    }

    if (res.meta.storageType === 'gdrive') {
      scheduleAutoSync(res.meta.id);
    }
    showToast(`"${relPath}" gelöscht`);
  };

  // Insert import("relPath"); / include <relPath> into current OpenSCAD editor
  const handleInsertImportSnippet = (relPath: string) => {
    const snippet = buildOpenScadImportSnippet(relPath);
    const prefix = code.endsWith('\n') || code.length === 0 ? '' : '\n';
    const nextCode = `${code}${prefix}${snippet}\n`;
    handleCodeChange(nextCode);
    showToast(`${snippet} in Editor eingefügt`);
  };

  // Add selected local files (.scad, .stl, .json, assets) into the currently active project
  const handleAddFilesToActiveProject = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0 || (!activeProjectId && !sharedSessionRef.current)) return;

    await flushPendingFileSave();
    const addedMap: Record<string, ProjectFileContent> = {};
    let firstAddedScad = '';
    let firstAddedJson = '';

    for (const f of files) {
      const relPath = (f.name || '').replace(/\\/g, '/').replace(/^\/+/, '');
      if (!relPath) continue;
      if (isBinaryProjectFile(relPath)) {
        addedMap[relPath] = new Uint8Array(await f.arrayBuffer());
      } else {
        addedMap[relPath] = await f.text();
        if (!firstAddedScad && /\.scad$/i.test(relPath)) firstAddedScad = relPath;
        if (!firstAddedJson && /\.json$/i.test(relPath)) firstAddedJson = relPath;
      }
    }

    const addedKeys = Object.keys(addedMap);
    if (addedKeys.length === 0) return;

    const mergedFiles: Record<string, ProjectFileContent> = {
      ...projectFiles,
      ...addedMap
    };
    setProjectFiles(mergedFiles);

    if (activeProjectId && !sharedSessionRef.current) {
      const updatedMeta = await projectRepository.saveFiles(activeProjectId, addedMap);
      if (updatedMeta) {
        setActiveProjectMeta(updatedMeta);
        setProjectsList((prev) =>
          prev.map((p) => (p.id === updatedMeta.id ? { ...updatedMeta, isRemoteOnly: false } : p))
        );
        if (updatedMeta.storageType === 'gdrive') {
          scheduleAutoSync(updatedMeta.id);
        }
      }
    }

    if (addedKeys.length === 1 && firstAddedJson && typeof addedMap[firstAddedJson] === 'string') {
      const loadedPresets = tryParsePresetJson(addedMap[firstAddedJson] as string);
      if (loadedPresets) {
        const mergedSets = { ...parameterSets, ...loadedPresets };
        setParameterSets(mergedSets);
        setCompanionJsonPath(firstAddedJson);
        const firstKey = Object.keys(loadedPresets)[0];
        if (firstKey) {
          const vals = { ...loadedPresets[firstKey] };
          setActiveProfile(firstKey);
          setActiveParamValues(vals);
          handleRender(code, mergedFiles, installedLibraries, activeFilePath, vals);
        }
        showToast(`Preset "${firstAddedJson}" geladen & gespeichert`);
        return;
      }
    }

    if (firstAddedScad) {
      const nextCode = fileContentToString(mergedFiles[firstAddedScad]);
      if (activeProjectId && !sharedSessionRef.current) {
        await projectRepository.updateMeta(activeProjectId, { activeFilePath: firstAddedScad });
      }
      setActiveFilePath(firstAddedScad);
      setCode(nextCode);
      handleRender(nextCode, mergedFiles, installedLibraries, firstAddedScad, {});
      extractParamsForFile(nextCode, mergedFiles, installedLibraries, firstAddedScad);
      showToast(`"${firstAddedScad}" zum Projekt hinzugefügt`);
      return;
    }

    if (addedKeys.length === 1 && isFontFile(addedKeys[0])) {
      const addedFontBytes = addedMap[addedKeys[0]];
      if (addedFontBytes instanceof Uint8Array) {
        const meta = parseFontMetadata(addedFontBytes, addedKeys[0]);
        showToast(`"${addedKeys[0]}" als Schrift ("${meta.family}") hinzugefügt`);
      } else {
        showToast(`"${addedKeys[0]}" zum Projekt hinzugefügt`);
      }
      handleRender(code, mergedFiles, installedLibraries, activeFilePath, activeParamValues);
      return;
    }

    showToast(
      addedKeys.length === 1
        ? `"${addedKeys[0]}" zum Projekt hinzugefügt`
        : `${addedKeys.length} Dateien zum Projekt hinzugefügt`
    );
    handleRender(code, mergedFiles, installedLibraries, activeFilePath, activeParamValues);
  };

  // Import ZIP, folder, or standalone SCAD as a new project in the chosen storage backend
  const importFilesAsNewProject = async (
    fileList: FileList | File[],
    targetStorage: ProjectStorageType = 'browser'
  ) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    await flushPendingFileSave();

    // Check for ZIP archive first
    const zipFile = files.find((f) => /\.zip$/i.test(f.name));
    if (zipFile) {
      setHubTransferMessage(`Entpacke "${zipFile.name}"...`);
      try {
        const zip = await JSZip.loadAsync(zipFile);
        const rawFilesMap: Record<string, ProjectFileContent> = {};

        for (const [rawPath, zipEntry] of Object.entries(zip.files)) {
          if (!zipEntry.dir && isSupportedProjectFile(rawPath)) {
            const normalizedPath = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
            rawFilesMap[normalizedPath] = isBinaryProjectFile(normalizedPath)
              ? await zipEntry.async('uint8array')
              : await zipEntry.async('string');
          }
        }

        const newFilesMap = stripCommonRootFolder(rawFilesMap);
        const mainChosenPath = pickDefaultScadPath(newFilesMap);
        if (!mainChosenPath) {
          alert('Keine .scad-Datei in diesem ZIP-Archiv gefunden.');
          return;
        }

        const zipName =
          zipFile.name.replace(/\.zip$/i, '') ||
          mainChosenPath.split('/').pop()?.replace(/\.scad$/i, '') ||
          'ZIP-Projekt';

        const created = await projectRepository.createProject({
          name: zipName,
          storageType: targetStorage,
          kind: 'zip',
          files: newFilesMap,
          activeFilePath: mainChosenPath,
          onProgress: (done, total, cur) => {
            if (targetStorage === 'gdrive') {
              setHubTransferMessage(`Lade hoch (${done}/${total}): ${cur || ''}`);
            }
          }
        });

        await refreshProjectsList(false);
        clearShareParamsAndSession();
        const applied = applyActivatedProject(created.meta, created.files);
        showToast(
          `Projekt "${created.meta.name}" in ${
            targetStorage === 'gdrive' ? 'Google Drive' : 'Browser'
          } erstellt (${Object.keys(created.files).length} Dateien)`
        );
        handleRender(
          applied.mainContent,
          created.files,
          installedLibraries,
          applied.targetPath,
          applied.nextParamValues
        );
        extractParamsForFile(applied.mainContent, created.files, installedLibraries, applied.targetPath);
        return;
      } catch (err: unknown) {
        alert(
          `ZIP-Import fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`
        );
        return;
      } finally {
        setHubTransferMessage(null);
      }
    }

    // Read multi-file / folder selection
    const newFilesMap: Record<string, ProjectFileContent> = {};
    for (const f of files) {
      try {
        let relPath = f.webkitRelativePath || f.name;
        if (f.webkitRelativePath && f.webkitRelativePath.includes('/')) {
          relPath = f.webkitRelativePath.substring(f.webkitRelativePath.indexOf('/') + 1);
        }
        relPath = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
        const shouldInclude =
          isSupportedProjectFile(relPath) ||
          (!f.webkitRelativePath && isBinaryProjectFile(relPath)) ||
          files.length === 1;

        if (shouldInclude) {
          newFilesMap[relPath] = isBinaryProjectFile(relPath)
            ? new Uint8Array(await f.arrayBuffer())
            : await f.text();
        }
      } catch (e) {
        console.error('Error reading dropped/selected file:', f.name, e);
      }
    }

    const mainRelPath = pickDefaultScadPath(newFilesMap);
    if (!mainRelPath) {
      // No .scad in drop: treat as asset / preset addition to active project
      if (Object.keys(newFilesMap).length > 0 && (activeProjectId || sharedSessionRef.current)) {
        const mergedFiles = { ...projectFiles, ...newFilesMap };
        setProjectFiles(mergedFiles);
        if (activeProjectId && !sharedSessionRef.current) {
          const updated = await projectRepository.saveFiles(activeProjectId, newFilesMap);
          if (updated) {
            setActiveProjectMeta(updated);
            if (updated.storageType === 'gdrive') scheduleAutoSync(updated.id);
          }
        }
        const addedCount = Object.keys(newFilesMap).length;
        showToast(
          addedCount === 1
            ? `"${Object.keys(newFilesMap)[0]}" zum Projekt hinzugefügt`
            : `${addedCount} Dateien zum Projekt hinzugefügt`
        );
        handleRender(code, mergedFiles, installedLibraries, activeFilePath, activeParamValues);
        return;
      }
      alert('Keine gültige .scad-Datei gefunden.');
      return;
    }

    const baseName = mainRelPath.split('/').pop()?.replace(/\.scad$/i, '') || mainRelPath;
    const firstRel = files.find(
      (f) => f.webkitRelativePath && f.webkitRelativePath.includes('/')
    )?.webkitRelativePath;
    const savedName = firstRel ? firstRel.split('/')[0] : baseName;
    const kind: SavedProjectKind = firstRel ? 'folder' : files.length > 1 ? 'folder' : 'file';

    try {
      const created = await projectRepository.createProject({
        name: savedName,
        storageType: targetStorage,
        kind,
        files: newFilesMap,
        activeFilePath: mainRelPath,
        onProgress: (done, total, cur) => {
          if (targetStorage === 'gdrive') {
            setHubTransferMessage(`Lade hoch (${done}/${total}): ${cur || ''}`);
          }
        }
      });

      await refreshProjectsList(false);
      const applied = applyActivatedProject(created.meta, created.files);
      showToast(
        `Projekt "${created.meta.name}" (${Object.keys(created.files).length} Dateien) erstellt`
      );
      handleRender(
        applied.mainContent,
        created.files,
        installedLibraries,
        applied.targetPath,
        applied.nextParamValues
      );
      extractParamsForFile(applied.mainContent, created.files, installedLibraries, applied.targetPath);
    } catch (err: unknown) {
      alert(`Projekt-Import fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setHubTransferMessage(null);
    }
  };

  // Drag & Drop handler (single JSON/STL merges into active project; ZIP/folder/.scad creates new project)
  const handleDropFiles = async (fileList: FileList) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    if (files.length === 1 && /\.json$/i.test(files[0].name)) {
      await handleAddFilesToActiveProject(files);
      return;
    }

    const hasScadOrZip = files.some((f) => /\.(scad|zip)$/i.test(f.name) || Boolean(f.webkitRelativePath));
    if (!hasScadOrZip) {
      await handleAddFilesToActiveProject(files);
      return;
    }

    await importFilesAsNewProject(files, 'browser');
  };

  // Open an existing project (Browser or Google Drive)
  const handleOpenProjectFromHub = async (item: ProjectListItem) => {
    animationPauseRef.current();
    await flushPendingFileSave();
    setLoadingProjectId(item.id);
    if (item.isRemoteOnly) {
      setHubTransferMessage(`Lade "${item.name}" aus Google Drive...`);
    }

    try {
      const loaded = await projectRepository.openProject(item, (done, total, cur) => {
        setHubTransferMessage(`Lade aus Drive (${done}/${total}): ${cur || ''}`);
      });
      if (!loaded) {
        showToast('Projekt konnte nicht geladen werden.');
        return;
      }

      await projectRepository.updateMeta(loaded.meta.id, { updatedAt: Date.now() });
      await refreshProjectsList(false);

      clearShareParamsAndSession();
      const applied = applyActivatedProject(loaded.meta, loaded.files);
      setIsProjectsHubOpen(false);
      showToast(
        `Projekt "${loaded.meta.name}" geöffnet (${Object.keys(loaded.files).length} Dateien${
          applied.companionCount > 0 ? `, ${applied.companionCount} Profile` : ''
        })`
      );
      handleRender(
        applied.mainContent,
        loaded.files,
        installedLibraries,
        applied.targetPath,
        applied.nextParamValues
      );
      extractParamsForFile(
        applied.mainContent,
        loaded.files,
        installedLibraries,
        applied.targetPath
      );

      // Background check for updates when opening an already-cached Drive project
      if (!item.isRemoteOnly && loaded.meta.storageType === 'gdrive' && googleDriveClient.isSignedIn() && navigator.onLine) {
        handleSyncProject(loaded.meta.id, { silent: true }).catch(() => {});
      }
    } catch (err: unknown) {
      if (err instanceof DriveAuthError) {
        setDriveAuth(googleDriveClient.getAuthState());
        setDriveAuthExpiredNotice(true);
      }
      alert(`Fehler beim Öffnen: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingProjectId(null);
      setHubTransferMessage(null);
    }
  };

  const handleCreateBlankProject = async (name: string, storageType: ProjectStorageType) => {
    animationPauseRef.current();
    await flushPendingFileSave();
    const created = await projectRepository.createProject({
      name,
      storageType,
      kind: 'blank',
      files: { 'main.scad': DEFAULT_BLANK_SCAD },
      activeFilePath: 'main.scad'
    });
    await refreshProjectsList(false);
    clearShareParamsAndSession();
    const applied = applyActivatedProject(created.meta, created.files);
    showToast(`Projekt "${created.meta.name}" angelegt`);
    handleRender(applied.mainContent, created.files, installedLibraries, applied.targetPath, {});
    extractParamsForFile(applied.mainContent, created.files, installedLibraries, applied.targetPath);
  };

  const handleCreateTemplateProject = async (
    template: Template,
    name: string,
    storageType: ProjectStorageType
  ) => {
    animationPauseRef.current();
    await flushPendingFileSave();
    const created = await projectRepository.createProject({
      name,
      storageType,
      kind: 'template',
      files: { 'main.scad': template.code },
      activeFilePath: 'main.scad'
    });
    await refreshProjectsList(false);
    clearShareParamsAndSession();
    const applied = applyActivatedProject(created.meta, created.files);
    showToast(`Vorlage "${created.meta.name}" erstellt`);
    handleRender(applied.mainContent, created.files, installedLibraries, applied.targetPath, {});
    extractParamsForFile(applied.mainContent, created.files, installedLibraries, applied.targetPath);
  };

  const handleExportProjectZip = async (itemOrActive?: ProjectListItem | null) => {
    await flushPendingFileSave();
    if (!itemOrActive && sharedSessionRef.current) {
      try {
        const res = await exportProjectAsZip(projectDisplayName, projectFiles);
        showToast(`Exportiert: ${res.filename} (${res.fileCount} Dateien)`);
      } catch (err: unknown) {
        alert(`ZIP-Export fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }
    const target: ProjectListItem | ProjectMeta | null = itemOrActive || activeProjectMeta;
    if (!target) return;

    try {
      setLoadingProjectId(target.id);
      const res = await projectRepository.exportProjectZip(target, (done, total, cur) => {
        setHubTransferMessage(`Lade für ZIP-Export (${done}/${total}): ${cur || ''}`);
      });
      showToast(`Exportiert: ${res.filename} (${res.fileCount} Dateien)`);
    } catch (err: unknown) {
      alert(`ZIP-Export fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingProjectId(null);
      setHubTransferMessage(null);
    }
  };

  const handleRenameProject = async (item: ProjectListItem, newName: string) => {
    try {
      const updated = await projectRepository.renameProject(item.id, newName);
      await refreshProjectsList(false);
      if (updated && updated.id === activeProjectId) {
        setActiveProjectMeta(updated);
      }
      showToast(`Projekt umbenannt in "${newName}"`);
    } catch (err: unknown) {
      alert(`Umbenennen fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDuplicateProject = async (item: ProjectListItem) => {
    await flushPendingFileSave();
    setLoadingProjectId(item.id);
    setHubTransferMessage(`Dupliziere "${item.name}"...`);
    try {
      const dup = await projectRepository.duplicateProject(
        item,
        `${item.name} Kopie`,
        item.storageType,
        (done, total, cur) => setHubTransferMessage(`Übertrage (${done}/${total}): ${cur || ''}`)
      );
      await refreshProjectsList(false);
      showToast(`Kopie "${dup.meta.name}" erstellt`);
    } catch (err: unknown) {
      alert(`Duplizieren fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingProjectId(null);
      setHubTransferMessage(null);
    }
  };

  const handleDeleteProject = async (item: ProjectListItem) => {
    if (item.id === activeProjectId) {
      animationPauseRef.current();
    }
    if (fileSaveDebounceRef.current !== null && item.id === activeProjectId) {
      window.clearTimeout(fileSaveDebounceRef.current);
      fileSaveDebounceRef.current = null;
    }
    try {
      await projectRepository.deleteProject(item);
      const nextList = await refreshProjectsList(false);

      if (item.id === activeProjectId) {
        if (nextList.length > 0) {
          const loaded = await projectRepository.openProject(nextList[0]);
          if (loaded) {
            const applied = applyActivatedProject(loaded.meta, loaded.files);
            handleRender(
              applied.mainContent,
              loaded.files,
              installedLibraries,
              applied.targetPath,
              applied.nextParamValues
            );
            extractParamsForFile(
              applied.mainContent,
              loaded.files,
              installedLibraries,
              applied.targetPath
            );
          }
        } else {
          // Ensure IDE always stays inside a valid project
          const fallback = await projectRepository.createProject({
            name: 'MeineBox',
            storageType: 'browser',
            kind: 'template',
            files: { 'main.scad': TEMPLATES[0].code },
            activeFilePath: 'main.scad'
          });
          await refreshProjectsList(false);
          const applied = applyActivatedProject(fallback.meta, fallback.files);
          handleRender(applied.mainContent, fallback.files, installedLibraries, applied.targetPath, {});
          extractParamsForFile(
            applied.mainContent,
            fallback.files,
            installedLibraries,
            applied.targetPath
          );
        }
      }
      showToast(`Projekt "${item.name}" gelöscht`);
    } catch (err: unknown) {
      alert(`Löschen fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleConfirmMoveProject = async (
    proj: ProjectListItem,
    targetStorage: ProjectStorageType,
    options: { keepCopy: boolean; targetName: string; onProgress: (p: MoveProgress) => void }
  ) => {
    await flushPendingFileSave();
    const res = await projectRepository.moveProjectStorage(proj, targetStorage, options);
    await refreshProjectsList(googleDriveClient.isSignedIn());

    if (!options.keepCopy && proj.id === activeProjectId) {
      const applied = applyActivatedProject(res.meta, res.files, activeFilePath);
      handleRender(
        applied.mainContent,
        res.files,
        installedLibraries,
        applied.targetPath,
        applied.nextParamValues
      );
    }

    showToast(
      options.keepCopy
        ? `Kopie "${res.meta.name}" in ${
            targetStorage === 'gdrive' ? 'Google Drive' : 'Browser'
          } erstellt`
        : `"${res.meta.name}" nach ${
            targetStorage === 'gdrive' ? 'Google Drive' : 'Browser'
          } verschoben`
    );
  };

  const handleResolveConflicts = async (resolutions: Record<string, ConflictResolution>) => {
    if (!syncConflicts) return;
    const res = await projectRepository.resolveSyncConflicts(
      syncConflicts.projectId,
      resolutions,
      syncConflicts.items
    );
    await refreshProjectsList(false);
    if (res.meta.id === activeProjectId) {
      setActiveProjectMeta(res.meta);
      setProjectFiles(res.files);
      const nextPath =
        res.files[activeFilePath] !== undefined ? activeFilePath : res.meta.activeFilePath;
      if (nextPath && res.files[nextPath] !== undefined) {
        const nextCode = fileContentToString(res.files[nextPath]);
        setActiveFilePath(nextPath);
        setCode(nextCode);
        handleRender(nextCode, res.files, installedLibraries, nextPath, activeParamValues);
        extractParamsForFile(nextCode, res.files, installedLibraries, nextPath);
      }
    }
    setSyncConflicts(null);
    showToast('Sync-Konflikte erfolgreich gelöst');
  };

  // --- GitHub Sync Handlers (strictly manual commit & push) ---
  const syncGitHubAuthOnError = (err: unknown) => {
    if (err instanceof GitHubAuthError) {
      setGithubAuth(githubClient.getAuthState());
    }
  };

  const handleImportGitHubRepo = async (options: {
    owner: string;
    repo: string;
    branch: string;
    subPath?: string;
    projectName?: string;
    onProgress: (done: number, total: number, currentFile?: string) => void;
  }) => {
    animationPauseRef.current();
    await flushPendingFileSave();
    setIsGitHubBusy(true);
    try {
      const res = await githubSyncService.importRepoAsProject(options);
      await refreshProjectsList(false);
      clearShareParamsAndSession();
      setActiveGitHubState(res.gitState);
      const applied = applyActivatedProject(res.meta, res.files);
      showToast(
        `GitHub-Repo „${res.meta.github?.owner}/${res.meta.github?.repo}“ importiert (${
          Object.keys(res.files).length
        } Dateien)`
      );
      handleRender(
        applied.mainContent,
        res.files,
        installedLibraries,
        applied.targetPath,
        applied.nextParamValues
      );
      extractParamsForFile(
        applied.mainContent,
        res.files,
        installedLibraries,
        applied.targetPath
      );
    } catch (err) {
      syncGitHubAuthOnError(err);
      throw err;
    } finally {
      setIsGitHubBusy(false);
    }
  };

  // --- Shared Link Preview Actions (Exit / Save to IndexedDB / Open Share Builder) ---
  const matchingLocalProjectForShared = useMemo(() => {
    if (!sharedSession) return null;
    if (sharedSession.target.source === 'github') {
      const gh = sharedSession.resolvedGitHub;
      const targetOwner = (gh?.owner || sharedSession.target.owner).toLowerCase();
      const targetRepo = (gh?.repo || sharedSession.target.repo).toLowerCase();
      const targetBranch = (gh?.branch || sharedSession.target.ref || '').toLowerCase();
      return (
        projectsList.find(
          (p) =>
            p.storageType === 'github' &&
            p.github &&
            p.github.owner.toLowerCase() === targetOwner &&
            p.github.repo.toLowerCase() === targetRepo &&
            (!targetBranch || p.github.branch.toLowerCase() === targetBranch)
        ) || null
      );
    }
    const targetDriveId = sharedSession.target.driveId;
    return (
      projectsList.find(
        (p) => p.storageType === 'gdrive' && p.driveFolderId === targetDriveId
      ) || null
    );
  }, [sharedSession, projectsList]);

  const exitSharedSession = useCallback(
    async (restoreLocalProject = true) => {
      animationPauseRef.current();
      clearShareParamsAndSession();
      if (!restoreLocalProject) return;

      const list = await refreshProjectsList(false);
      const savedActiveProjectId =
        typeof localStorage !== 'undefined'
          ? localStorage.getItem('webscad_active_project_id') || ''
          : '';
      const targetMeta =
        (savedActiveProjectId ? list.find((p) => p.id === savedActiveProjectId) : undefined) ||
        list[0];

      if (targetMeta) {
        const loaded = await projectRepository.openProject(targetMeta);
        if (loaded) {
          const applied = applyActivatedProject(loaded.meta, loaded.files);
          if (isWasmReadyRef.current) {
            initialRenderDone.current = true;
            handleRender(
              applied.mainContent,
              loaded.files,
              installedLibraries,
              applied.targetPath,
              applied.nextParamValues
            );
            extractParamsForFile(
              applied.mainContent,
              loaded.files,
              installedLibraries,
              applied.targetPath
            );
          }
          return;
        }
      }

      const fallback = await projectRepository.createProject({
        name: 'MeineBox',
        storageType: 'browser',
        kind: 'template',
        files: { 'main.scad': TEMPLATES[0].code },
        activeFilePath: 'main.scad'
      });
      await refreshProjectsList(false);
      const applied = applyActivatedProject(fallback.meta, fallback.files);
      if (isWasmReadyRef.current) {
        initialRenderDone.current = true;
        handleRender(applied.mainContent, fallback.files, installedLibraries, applied.targetPath, {});
        extractParamsForFile(
          applied.mainContent,
          fallback.files,
          installedLibraries,
          applied.targetPath
        );
      }
    },
    [
      applyActivatedProject,
      clearShareParamsAndSession,
      extractParamsForFile,
      handleRender,
      installedLibraries,
      refreshProjectsList
    ]
  );

  const handleSaveSharedProject = async (saveMode: 'browser' | 'github') => {
    const currentShared = sharedSessionRef.current;
    if (!currentShared) return;

    animationPauseRef.current();
    setIsSavingSharedProject(true);
    try {
      const filesSnapshot = { ...projectFiles };
      if (saveMode === 'github' && currentShared.resolvedGitHub) {
        const gh = currentShared.resolvedGitHub;
        const now = Date.now();
        const projectId = makeProjectId(currentShared.displayName);
        const headFiles = { ...currentShared.remoteFilesSnapshot };
        const headShas = { ...gh.blobShas };
        const gitState: GitHubProjectStateRecord = {
          id: projectId,
          headFiles,
          headShas,
          remoteBaseFiles: { ...headFiles },
          remoteBaseShas: { ...headShas },
          unpushedCommits: []
        };
        const baseMeta = normalizeProjectMeta({
          id: projectId,
          name: currentShared.displayName,
          kind: 'github',
          storageType: 'github',
          fileCount: Object.keys(filesSnapshot).length,
          scadCount: countScadFiles(filesSnapshot),
          activeFilePath: activeFilePath || currentShared.activeFilePath,
          createdAt: now,
          updatedAt: now,
          lastSyncedAt: now,
          github: {
            owner: gh.owner,
            repo: gh.repo,
            branch: gh.branch,
            ...(gh.subPath ? { subPath: gh.subPath } : {}),
            isPrivate: gh.isPrivate,
            htmlUrl: gh.htmlUrl,
            baseCommitSha: gh.commitSha,
            baseTreeSha: gh.treeSha,
            remoteHeadSha: gh.commitSha,
            remoteBehindBy: 0,
            remoteState: 'up-to-date',
            uncommittedCount: 0,
            unpushedCount: 0,
            lastCheckedAt: now,
            canPush: gh.canPush
          }
        });
        const syncedMeta = syncGitHubMetaFromWorkingTree(baseMeta, filesSnapshot, gitState);
        await savedProjectsStorage.saveProject(syncedMeta, filesSnapshot);
        await githubProjectStateStorage.save(gitState);
        clearShareParamsAndSession();
        setActiveGitHubState(gitState);
        await refreshProjectsList(false);
        applyActivatedProject(
          syncedMeta,
          filesSnapshot,
          activeFilePath,
          activeProfile,
          activeParamValues
        );
        showToast(`GitHub-Projekt „${syncedMeta.name}“ gespeichert`);
        return;
      }

      const created = await projectRepository.createProject({
        name: currentShared.displayName,
        storageType: 'browser',
        kind: currentShared.target.source === 'github' ? 'github' : 'folder',
        files: filesSnapshot,
        activeFilePath: activeFilePath || currentShared.activeFilePath
      });
      clearShareParamsAndSession();
      await refreshProjectsList(false);
      applyActivatedProject(
        created.meta,
        created.files,
        activeFilePath,
        activeProfile,
        activeParamValues
      );
      showToast(`„${created.meta.name}“ im Browser gespeichert`);
    } catch (err: unknown) {
      alert(
        `Projekt konnte nicht gespeichert werden: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setIsSavingSharedProject(false);
    }
  };

  const handleOpenShareActiveProject = async (explicitFilePath?: string) => {
    if (sharedSessionRef.current) {
      setShareModalContext({
        project: activeProjectMetaRef.current,
        files: projectFiles,
        initialFilePath: explicitFilePath || activeFilePath,
        sharedTargetFallback: sharedSessionRef.current.target
      });
      return;
    }
    await flushPendingFileSave();
    setShareModalContext({
      project: activeProjectMetaRef.current
        ? { ...activeProjectMetaRef.current, isRemoteOnly: false }
        : null,
      files: projectFiles,
      initialFilePath: explicitFilePath || activeFilePath
    });
  };

  const handleOpenShareForProject = async (item: ProjectListItem, explicitFilePath?: string) => {
    setIsProjectsHubOpen(false);
    if (sharedSessionRef.current && !item.id) {
      setShareModalContext({
        project: activeProjectMeta,
        files: projectFiles,
        initialFilePath: explicitFilePath || activeFilePath,
        sharedTargetFallback: sharedSessionRef.current.target
      });
      return;
    }
    if (item.id === activeProjectId && !sharedSessionRef.current) {
      await flushPendingFileSave();
      setShareModalContext({
        project: { ...item },
        files: projectFiles,
        initialFilePath: explicitFilePath || activeFilePath
      });
      return;
    }
    let loadedFiles: Record<string, ProjectFileContent> | undefined;
    if (!item.isRemoteOnly) {
      const rec = await savedProjectsStorage.getProject(item.id).catch(() => null);
      if (rec) loadedFiles = rec.files;
    }
    setShareModalContext({
      project: item,
      files: loadedFiles,
      initialFilePath: explicitFilePath || item.activeFilePath
    });
  };

  const handleLinkGitHubProject = async (
    sourceProj: ProjectListItem,
    options: {
      owner: string;
      repo: string;
      branch: string;
      subPath?: string;
      includeRemoteOnlyFiles: boolean;
      keepCopy: boolean;
      targetName?: string;
      onProgress: (done: number, total: number, currentFile?: string) => void;
    }
  ) => {
    animationPauseRef.current();
    await flushPendingFileSave();
    setIsGitHubBusy(true);
    try {
      const res = await githubSyncService.linkExistingProject(sourceProj.id, options);
      await refreshProjectsList(false);
      if (sourceProj.id === activeProjectId || options.keepCopy) {
        setActiveGitHubState(res.gitState);
        const applied = applyActivatedProject(
          res.meta,
          res.files,
          sourceProj.id === activeProjectId ? activeFilePath : undefined
        );
        handleRender(
          applied.mainContent,
          res.files,
          installedLibraries,
          applied.targetPath,
          applied.nextParamValues
        );
        extractParamsForFile(
          applied.mainContent,
          res.files,
          installedLibraries,
          applied.targetPath
        );
      }
      showToast(
        `Mit GitHub verknüpft: ${res.meta.github?.owner}/${res.meta.github?.repo} (noch nicht gepusht)`
      );
    } catch (err) {
      syncGitHubAuthOnError(err);
      throw err;
    } finally {
      setIsGitHubBusy(false);
    }
  };

  const handleCheckGitHubStatus = async (projectId: string) => {
    await flushPendingFileSave();
    setIsGitHubBusy(true);
    try {
      const updated = await githubSyncService.checkRemoteStatus(projectId);
      if (updated.id === activeProjectIdRef.current) {
        setActiveProjectMeta(updated);
      }
      await refreshProjectsList(false);
      const state = updated.github?.remoteState;
      if (state === 'behind') {
        showToast(
          `Auf GitHub liegen ${updated.github?.remoteBehindBy || 1} neue Commit(s) vor`
        );
      } else if (state === 'diverged') {
        showToast('GitHub-Branch weicht ab — Pull erforderlich');
      } else {
        showToast('GitHub-Status aktualisiert');
      }
    } catch (err) {
      syncGitHubAuthOnError(err);
      throw err;
    } finally {
      setIsGitHubBusy(false);
    }
  };

  const handleCommitLocalGitHub = async (
    projectId: string,
    message: string,
    paths: string[]
  ) => {
    await flushPendingFileSave();
    setIsGitHubBusy(true);
    try {
      const res = await githubSyncService.commitLocalChanges(projectId, { message, paths });
      if (projectId === activeProjectIdRef.current) {
        setActiveGitHubState(res.gitState);
        setActiveProjectMeta(res.meta);
      }
      await refreshProjectsList(false);
      showToast('Lokal im Browser committed (noch nicht gepusht)');
    } finally {
      setIsGitHubBusy(false);
    }
  };

  const handleCommitAndPushGitHub = async (
    projectId: string,
    message: string,
    paths: string[],
    onProgress?: (done: number, total: number, cur?: string) => void
  ) => {
    await flushPendingFileSave();
    setIsGitHubBusy(true);
    try {
      const res = await githubSyncService.commitAndPush(projectId, {
        message,
        paths,
        onProgress
      });
      if (projectId === activeProjectIdRef.current) {
        setActiveGitHubState(res.gitState);
        setActiveProjectMeta(res.meta);
      }
      await refreshProjectsList(false);
      showToast('Committed & zu GitHub gepusht');
    } catch (err) {
      syncGitHubAuthOnError(err);
      const latestState = await githubProjectStateStorage.get(projectId).catch(() => null);
      if (projectId === activeProjectIdRef.current && latestState) {
        setActiveGitHubState(latestState);
      }
      await refreshProjectsList(false);
      throw err;
    } finally {
      setIsGitHubBusy(false);
    }
  };

  const handlePushGitHub = async (
    projectId: string,
    onProgress?: (done: number, total: number, cur?: string) => void
  ) => {
    await flushPendingFileSave();
    setIsGitHubBusy(true);
    try {
      const res = await githubSyncService.pushCommits(projectId, { onProgress });
      if (projectId === activeProjectIdRef.current) {
        setActiveGitHubState(res.gitState);
        setActiveProjectMeta(res.meta);
      }
      await refreshProjectsList(false);
      showToast(
        res.pushedCommitCount === 1
          ? '1 Commit zu GitHub gepusht'
          : `${res.pushedCommitCount} Commits zu GitHub gepusht`
      );
    } catch (err) {
      syncGitHubAuthOnError(err);
      await refreshProjectsList(false);
      throw err;
    } finally {
      setIsGitHubBusy(false);
    }
  };

  const handleUndoLastGitHubCommit = async (projectId: string) => {
    await flushPendingFileSave();
    setIsGitHubBusy(true);
    try {
      const res = await githubSyncService.undoLastLocalCommit(projectId);
      if (projectId === activeProjectIdRef.current) {
        setActiveGitHubState(res.gitState);
        setActiveProjectMeta(res.meta);
      }
      await refreshProjectsList(false);
      showToast('Letzten lokalen Commit zurückgenommen');
    } finally {
      setIsGitHubBusy(false);
    }
  };

  const syncPresetsAfterExternalFilesUpdate = (
    targetPath: string,
    nextFiles: Record<string, ProjectFileContent>
  ): Record<string, string> => {
    const companion = findCompanionPresetJson(targetPath, nextFiles);
    setParameterSets(companion ? companion.parameterSets : {});
    setCompanionJsonPath(companion ? companion.jsonPath : '');
    let nextParamValues = activeParamValues;
    if (activeProfile !== DESIGN_DEFAULTS_ID) {
      if (companion?.parameterSets[activeProfile]) {
        nextParamValues = { ...companion.parameterSets[activeProfile] };
      } else {
        setActiveProfile(DESIGN_DEFAULTS_ID);
        nextParamValues = {};
      }
      setActiveParamValues(nextParamValues);
    }
    return nextParamValues;
  };

  const applyExternalGitHubFiles = (
    nextMeta: ProjectMeta,
    nextFiles: Record<string, ProjectFileContent>
  ) => {
    const targetPath =
      nextFiles[activeFilePath] !== undefined ? activeFilePath : nextMeta.activeFilePath;
    if (targetPath && nextFiles[targetPath] !== undefined) {
      const nextCode = fileContentToString(nextFiles[targetPath]);
      setActiveFilePath(targetPath);
      setCode(nextCode);
      const nextParamValues = syncPresetsAfterExternalFilesUpdate(targetPath, nextFiles);
      handleRender(nextCode, nextFiles, installedLibraries, targetPath, nextParamValues);
      extractParamsForFile(nextCode, nextFiles, installedLibraries, targetPath);
    }
  };

  const handleDiscardGitHubPaths = async (projectId: string, paths: string[]) => {
    animationPauseRef.current();
    await flushPendingFileSave();
    setIsGitHubBusy(true);
    try {
      const res = await githubSyncService.discardLocalChanges(projectId, paths);
      await refreshProjectsList(false);
      if (projectId === activeProjectIdRef.current) {
        setActiveProjectMeta(res.meta);
        setProjectFiles(res.files);
        applyExternalGitHubFiles(res.meta, res.files);
      }
      showToast(
        paths.length === 1 ? `„${paths[0]}“ zurückgesetzt` : `${paths.length} Dateien zurückgesetzt`
      );
    } finally {
      setIsGitHubBusy(false);
    }
  };

  const handlePullGitHub = async (
    projectId: string,
    onProgress?: (done: number, total: number, cur?: string) => void
  ) => {
    animationPauseRef.current();
    await flushPendingFileSave();
    setIsGitHubBusy(true);
    try {
      const res = await githubSyncService.pullFromRemote(projectId, { onProgress });
      if (projectId === activeProjectIdRef.current) {
        setActiveGitHubState(res.gitState);
        setActiveProjectMeta(res.meta);
      }
      await refreshProjectsList(false);

      if (res.conflicts.length > 0 && res.pendingRemoteHead) {
        setIsGitHubSyncOpen(false);
        setGithubConflicts({
          projectId,
          projectName: res.meta.name,
          items: res.conflicts,
          pendingRemoteHead: res.pendingRemoteHead
        });
        showToast(
          `Pull-Konflikt in ${res.conflicts.length} ${
            res.conflicts.length === 1 ? 'Datei' : 'Dateien'
          } erkannt`
        );
        return;
      }

      if (res.pulledCount > 0 || res.deletedLocalCount > 0) {
        if (projectId === activeProjectIdRef.current) {
          setProjectFiles(res.files);
          applyExternalGitHubFiles(res.meta, res.files);
        }
        showToast(
          `GitHub Pull abgeschlossen (${res.pulledCount} geladen, ${res.deletedLocalCount} entfernt)`
        );
      } else {
        showToast('Repository ist auf dem neuesten Stand');
      }
    } catch (err) {
      syncGitHubAuthOnError(err);
      await refreshProjectsList(false);
      throw err;
    } finally {
      setIsGitHubBusy(false);
    }
  };

  const handleResolveGitHubConflicts = async (
    resolutions: Record<string, ConflictResolution>
  ) => {
    if (!githubConflicts) return;
    setIsGitHubBusy(true);
    try {
      const res = await githubSyncService.resolveGitHubConflicts(
        githubConflicts.projectId,
        resolutions,
        githubConflicts.items,
        githubConflicts.pendingRemoteHead
      );
      await refreshProjectsList(false);
      if (res.meta.id === activeProjectIdRef.current) {
        setActiveGitHubState(res.gitState);
        setActiveProjectMeta(res.meta);
        setProjectFiles(res.files);
        applyExternalGitHubFiles(res.meta, res.files);
      }
      setGithubConflicts(null);
      showToast('GitHub-Konflikte gelöst (noch nicht gepusht)');
    } catch (err) {
      syncGitHubAuthOnError(err);
      throw err;
    } finally {
      setIsGitHubBusy(false);
    }
  };

  const handleUnlinkGitHub = async (projectId: string) => {
    await flushPendingFileSave();
    setIsGitHubBusy(true);
    try {
      const res = await githubSyncService.unlinkGitHubProject(projectId);
      if (projectId === activeProjectIdRef.current) {
        setActiveGitHubState(null);
        setActiveProjectMeta(res.meta);
        setProjectFiles(res.files);
      }
      await refreshProjectsList(false);
      showToast('GitHub-Verknüpfung getrennt (lokale Dateien erhalten)');
    } finally {
      setIsGitHubBusy(false);
    }
  };

  const handleForkActiveGitHubRepo = async (
    projectId: string,
    onProgress?: (stageText: string) => void
  ) => {
    await flushPendingFileSave();
    setIsGitHubBusy(true);
    try {
      const res = await githubSyncService.forkProjectToOwnAccount(projectId, { onProgress });
      if (projectId === activeProjectIdRef.current) {
        setActiveGitHubState(res.gitState);
        setActiveProjectMeta(res.meta);
      }
      await refreshProjectsList(false);
      showToast(
        res.divergedFromUpstream
          ? `Fork „${res.forkRepo.fullName}“ angelegt (Abgleich per Pull empfohlen)`
          : `Fork „${res.forkRepo.fullName}“ angelegt — du kannst deine Änderungen jetzt pushen!`
      );
    } catch (err) {
      syncGitHubAuthOnError(err);
      throw err;
    } finally {
      setIsGitHubBusy(false);
    }
  };

  const handleOpenGitHubLinkForProject = async (item: ProjectListItem) => {
    if (!item.isRemoteOnly) {
      setGithubRepoModal({ mode: 'link', project: item });
      return;
    }
    setLoadingProjectId(item.id);
    setHubTransferMessage(`Lade "${item.name}" aus Google Drive…`);
    try {
      const loaded = await projectRepository.openProject(item, (done, total, cur) => {
        setHubTransferMessage(`Lade aus Drive (${done}/${total}): ${cur || ''}`);
      });
      if (!loaded) {
        showToast('Projekt konnte nicht geladen werden.');
        return;
      }
      await refreshProjectsList(false);
      setGithubRepoModal({
        mode: 'link',
        project: { ...loaded.meta, isRemoteOnly: false }
      });
    } catch (err: unknown) {
      if (err instanceof DriveAuthError) {
        setDriveAuth(googleDriveClient.getAuthState());
        setDriveAuthExpiredNotice(true);
      }
      alert(`Fehler beim Laden: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingProjectId(null);
      setHubTransferMessage(null);
    }
  };

  const handleOpenGitHubSyncForProject = async (item: ProjectListItem) => {
    if (item.id !== activeProjectId) {
      await handleOpenProjectFromHub(item);
    }
    setIsGitHubSyncOpen(true);
  };

  // Global keyboard shortcuts (Ctrl/Cmd+S save, Ctrl/Cmd+O Hub, F5 Preview, F6 Full Render, F7 STL Export)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        flushPendingFileSave().then(() => {
          const meta = activeProjectMetaRef.current;
          if (meta?.storageType === 'gdrive' && googleDriveClient.isSignedIn() && navigator.onLine) {
            handleSyncProject(meta.id, { pushOnly: true }).catch(() => {});
          } else if (meta?.storageType === 'github') {
            showToast('Lokal im Browser gespeichert (noch nicht committed)');
          } else {
            showToast('Projekt lokal gespeichert');
          }
        });
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        setIsProjectsHubOpen(true);
      } else if (e.key === 'F5' && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        if (isWasmReady && !e.repeat) {
          handleRender(
            code,
            projectFiles,
            installedLibraries,
            activeFilePath,
            activeParamValues,
            'preview'
          );
        }
      } else if (e.key === 'F6') {
        e.preventDefault();
        e.stopPropagation();
        if (isWasmReady && !e.repeat) {
          handleRender(
            code,
            projectFiles,
            installedLibraries,
            activeFilePath,
            activeParamValues,
            'render'
          );
        }
      } else if (e.key === 'F7' && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        if (isWasmReady && !e.repeat) {
          handleExportStlRef.current();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [
    handleRender,
    isWasmReady,
    flushPendingFileSave,
    handleSyncProject,
    showToast,
    code,
    projectFiles,
    installedLibraries,
    activeFilePath,
    activeParamValues
  ]);

  const handleToggleAnimation = useCallback(() => {
    if (animation.isOpen) {
      const shouldResetRender = animation.closeAnimation();
      if (shouldResetRender) {
        handleRender(
          code,
          projectFiles,
          installedLibraries,
          activeFilePath,
          activeParamValues,
          'preview',
          null
        );
      }
    } else {
      animation.openAnimation();
    }
  }, [animation, handleRender, code, projectFiles, installedLibraries, activeFilePath, activeParamValues]);

  const ensureExportStlBuffer = async (): Promise<ArrayBuffer | null> => {
    const currentRenderKey = computeAnimationCacheKey({
      code,
      activeFilePath,
      files: projectFiles,
      libraries: installedLibraries,
      fonts: installedFonts,
      parameterValues: activeParamValues,
      steps: 2,
      loopMode: 'once'
    });
    if (
      !animation.isOpen &&
      lastRenderMode === 'render' &&
      stlBuffer &&
      stlBuffer.byteLength > 0 &&
      renderedStlCacheKeyRef.current === currentRenderKey
    ) {
      return stlBuffer;
    }
    if (isRenderingRef.current) {
      showToast('Berechnung läuft noch…');
      return null;
    }
    isRenderingRef.current = true;
    try {
      setIsRendering(true);
      const res = await openscadService.compile(
        code,
        'stl',
        'manifold',
        Object.keys(projectFiles).length > 0 ? projectFiles : undefined,
        Object.keys(installedLibraries).length > 0 ? installedLibraries : undefined,
        activeFilePath || undefined,
        Object.keys(activeParamValues).length > 0 ? activeParamValues : undefined,
        'render',
        animation.isOpen ? animation.currentT : undefined
      );
      const finalStl = res.stlBuffer ?? res.buffer;
      setOffText(res.offText);
      setStlBuffer(finalStl);
      setHighlightStl(null);
      setBackgroundStl(null);
      setLastRenderMode('render');
      setStlModelKey(`${activeProjectIdRef.current}:${activeFilePath}`);
      setStdout(res.stdout);
      setStderr(res.stderr);
      setDurationMs(res.durationMs);
      setHasRemoteUrls(Boolean(res.remoteUrls && res.remoteUrls.length > 0));
      checkMissingInclude(res.stderr);
      renderedStlCacheKeyRef.current = animation.isOpen ? '' : currentRenderKey;
      return finalStl;
    } catch (err: unknown) {
      alert('STL Export fehlgeschlagen: ' + (err instanceof Error ? err.message : String(err)));
      return null;
    } finally {
      isRenderingRef.current = false;
      setIsRendering(false);
    }
  };

  const handleExportSTL = async () => {
    const buffer = await ensureExportStlBuffer();
    if (!buffer || buffer.byteLength === 0) return;
    const fileName = `${modelExportBaseName}.stl`;
    const blob = new Blob([buffer], { type: 'model/stl' });
    downloadBlob(blob, fileName);
    showToast(`STL exportiert: ${fileName}`);
  };
  handleExportStlRef.current = handleExportSTL;

  const handleExport3MF = async () => {
    if (isRenderingRef.current) {
      showToast('Berechnung läuft noch…');
      return;
    }
    isRenderingRef.current = true;
    try {
      setIsRendering(true);
      const res = await openscadService.compile(
        code,
        '3mf',
        'manifold',
        Object.keys(projectFiles).length > 0 ? projectFiles : undefined,
        Object.keys(installedLibraries).length > 0 ? installedLibraries : undefined,
        activeFilePath || undefined,
        Object.keys(activeParamValues).length > 0 ? activeParamValues : undefined,
        'render',
        animation.isOpen ? animation.currentT : undefined
      );
      const fileName = `${modelExportBaseName}.3mf`;
      const blob = new Blob([res.buffer], { type: 'model/3mf' });
      downloadBlob(blob, fileName);
      showToast(`3MF exportiert: ${fileName}`);
    } catch (err: unknown) {
      alert('3MF Export fehlgeschlagen: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      isRenderingRef.current = false;
      setIsRendering(false);
    }
  };

  const handleExportSCAD = () => {
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    downloadBlob(blob, `${activeFileBaseName}.scad`);
  };

  const handleShare = async () => {
    const buffer = await ensureExportStlBuffer();
    if (!buffer || buffer.byteLength === 0) return;
    const fileName = `${modelExportBaseName}.stl`;
    try {
      const file = new File([buffer], fileName, { type: 'model/stl' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: fileName,
          text: 'OpenSCAD 3D Modell exportiert mit WebSCAD'
        });
      } else {
        const blob = new Blob([buffer], { type: 'model/stl' });
        downloadBlob(blob, fileName);
      }
    } catch {
      const blob = new Blob([buffer], { type: 'model/stl' });
      downloadBlob(blob, fileName);
    }
  };

  const handleImportPresetFile = (path: string, content: string) => {
    const loaded = tryParsePresetJson(content);
    if (loaded) {
      const merged = { ...parameterSets, ...loaded };
      setParameterSets(merged);
      setCompanionJsonPath(path);
      const firstKey = Object.keys(loaded)[0];
      if (firstKey) {
        const firstVals = { ...loaded[firstKey] };
        setActiveProfile(firstKey);
        setActiveParamValues(firstVals);
        handleRender(code, projectFiles, installedLibraries, activeFilePath, firstVals);
      }
      setViewMode('customizer');
      showToast(`Profile aus ${path} geladen (${Object.keys(loaded).length} Profile)!`);
    } else {
      alert(`Konnte keine gültigen OpenSCAD-Profile in ${path} finden.`);
    }
  };

  const renderActiveFileBar = () => (
    <button
      type="button"
      onClick={() => setIsSidebarOpen((prev) => !prev)}
      title="Projekt-Explorer ein-/ausblenden"
      className="w-full h-7 bg-slate-900 hover:bg-slate-800/80 border-b border-slate-800 px-3 flex items-center justify-between gap-2 text-xs text-slate-300 shrink-0 select-none text-left transition-colors"
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <FileCode className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        <span className="truncate font-mono text-[11px] text-slate-200 font-medium">
          {activeFilePath || 'main.scad'}
        </span>
      </div>
      <span className="text-[10px] font-mono text-slate-500 shrink-0">
        {activeProjectMeta?.name}
      </span>
    </button>
  );

  return (
    <div
      className="flex flex-col h-full w-full bg-slate-950 text-slate-100 select-none overflow-hidden relative"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDraggingOver(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          handleDropFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Hidden Input: add files into the currently active project */}
      <input
        ref={addFilesInputRef}
        type="file"
        accept=".scad,.json,.stl,.3mf,.svg,.dxf,.off,.amf,.obj,.png,.txt,.ttf,.otf,.ttc,text/plain"
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleAddFilesToActiveProject(e.target.files);
          }
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Hidden Input: import .scad / .zip / assets as a new project */}
      <input
        ref={newProjectFileInputRef}
        type="file"
        accept=".scad,.json,.zip,.stl,.3mf,.svg,.dxf,.off,.amf,.obj,.png,.ttf,.otf,.ttc,application/zip,text/plain"
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            importFilesAsNewProject(e.target.files, importTargetStorageRef.current);
          }
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Hidden Input: import folder as a new project */}
      <input
        ref={newProjectFolderInputRef}
        type="file"
        {...({ webkitdirectory: '', directory: '', multiple: true } as React.InputHTMLAttributes<HTMLInputElement>)}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            importFilesAsNewProject(e.target.files, importTargetStorageRef.current);
          }
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Toast Notification */}
      {toastMessage && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-50 bg-slate-900/95 border border-amber-500/50 text-amber-300 px-4 py-2 rounded-2xl shadow-2xl flex items-center gap-2 text-xs backdrop-blur-md animate-fade-in max-w-[90vw]">
          <BookmarkCheck className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="truncate">{toastMessage}</span>
        </div>
      )}

      {/* Transfer Progress Indicator (when Projects Hub is closed) */}
      {hubTransferMessage && !isProjectsHubOpen && (
        <div className="absolute top-14 right-3 z-50 bg-slate-900/95 border border-cyan-500/50 text-cyan-200 px-3.5 py-2 rounded-2xl shadow-2xl flex items-center gap-2 text-xs backdrop-blur-md max-w-[85vw]">
          <Loader2 className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />
          <span className="truncate">{hubTransferMessage}</span>
        </div>
      )}

      {/* Drag & Drop Overlay */}
      {isDraggingOver && (
        <div className="absolute inset-0 z-50 bg-slate-950/85 backdrop-blur-sm border-2 border-dashed border-amber-400 flex flex-col items-center justify-center gap-3 p-6 pointer-events-none">
          <UploadCloud className="w-16 h-16 text-amber-400 animate-bounce" />
          <div className="text-lg font-bold text-slate-100">
            .scad, .stl, .ttf/.otf, .zip oder Ordner hier ablegen
          </div>
          <div className="text-xs text-slate-400">
            Assets werden zum aktiven Projekt hinzugefügt; Archive/Ordner legen ein Projekt an
          </div>
        </div>
      )}

      {/* Top IDE Header */}
      <Header
        activeProjectMeta={activeProjectMeta}
        projectFilesCount={Object.keys(projectFiles).length}
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
        isSyncing={isSyncing || isGitHubBusy}
        onSyncNow={() => handleSyncProject(activeProjectId)}
        gitUncommittedCount={activeGitUncommittedCount}
        gitUnpushedCount={activeGitUnpushedCount}
        gitHasWriteAccess={activeGitHasWriteAccess}
        otherUnsyncedGitHubCount={otherUnsyncedGitHubCount}
        onOpenGitHubSync={() => setIsGitHubSyncOpen(true)}
        isRendering={isRendering}
        isWasmReady={isWasmReady}
        lastRenderMode={lastRenderMode}
        onPreview={() =>
          handleRender(
            code,
            projectFiles,
            installedLibraries,
            activeFilePath,
            activeParamValues,
            'preview'
          )
        }
        onRender={() =>
          handleRender(
            code,
            projectFiles,
            installedLibraries,
            activeFilePath,
            activeParamValues,
            'render'
          )
        }
        onOpenProjectsHub={() => {
          setIsProjectsHubOpen(true);
          if (googleDriveClient.isSignedIn() && driveConfig.rootFolderId && navigator.onLine) {
            refreshProjectsList(true);
          }
        }}
        onOpenLibraries={() => setIsLibrariesOpen(true)}
        onExportProjectZip={() => handleExportProjectZip(null)}
        onExportSTL={handleExportSTL}
        onExport3MF={handleExport3MF}
        onExportSCAD={handleExportSCAD}
        onShare={handleShare}
        onOpenShareLink={() => void handleOpenShareActiveProject()}
        isSharedSession={Boolean(sharedSession)}
        toggleConsole={() => setIsConsoleOpen(!isConsoleOpen)}
        hasErrors={hasErrors}
        hasWarnings={hasWarnings}
        durationMs={durationMs}
      />

      {/* Shared Link Preview Banner */}
      {sharedSession && (
        <div className="bg-cyan-500/15 border-b border-cyan-500/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2 z-20 text-xs shrink-0 backdrop-blur-md">
          <div className="flex items-center gap-2 min-w-0">
            {sharedSession.target.source === 'github' ? (
              <GitHubIcon className="w-4 h-4 text-emerald-300 shrink-0" />
            ) : (
              <Cloud className="w-4 h-4 text-cyan-300 shrink-0" />
            )}
            <div className="text-slate-200 truncate">
              <span className="font-semibold text-cyan-200">Geteiltes Projekt:</span>{' '}
              <strong className="font-mono text-slate-100">
                {sharedSession.target.source === 'github'
                  ? `${sharedSession.resolvedGitHub?.owner || sharedSession.target.owner}/${
                      sharedSession.resolvedGitHub?.repo || sharedSession.target.repo
                    } @ ${sharedSession.resolvedGitHub?.branch || sharedSession.target.ref || 'main'}`
                  : sharedSession.resolvedDrive?.name || sharedSession.displayName}
              </strong>
              <span className="hidden sm:inline text-slate-400"> (temporäre Vorschau)</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            {matchingLocalProjectForShared && (
              <button
                type="button"
                onClick={() => void handleOpenProjectFromHub(matchingLocalProjectForShared)}
                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/35 font-semibold rounded-lg text-[11px]"
              >
                Lokale Kopie öffnen
              </button>
            )}
            <button
              type="button"
              disabled={isSavingSharedProject}
              onClick={() => void handleSaveSharedProject('browser')}
              className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg text-[11px] flex items-center gap-1 disabled:opacity-50"
            >
              {isSavingSharedProject ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Save className="w-3 h-3" />
              )}
              <span>
                {sharedSession.target.source === 'github'
                  ? 'Im Browser speichern'
                  : 'Als eigenes Projekt speichern'}
              </span>
            </button>
            {sharedSession.target.source === 'github' && sharedSession.resolvedGitHub && (
              <button
                type="button"
                disabled={isSavingSharedProject}
                onClick={() => void handleSaveSharedProject('github')}
                className="px-2.5 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40 font-semibold rounded-lg text-[11px] flex items-center gap-1 disabled:opacity-50"
              >
                <GitHubIcon className="w-3 h-3" />
                <span>Als GitHub-Projekt</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void startLoadingShareTarget(sharedSession.target)}
              title="Neu vom Link laden"
              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span className="hidden sm:inline">Neu laden</span>
            </button>
            <button
              type="button"
              onClick={() => void exitSharedSession(true)}
              title="Geteilte Ansicht beenden"
              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[11px] flex items-center gap-1"
            >
              <X className="w-3 h-3" />
              <span>Beenden</span>
            </button>
          </div>
        </div>
      )}

      {/* Google Drive Session Expired Banner */}
      {driveAuthExpiredNotice && (
        <div className="bg-cyan-500/15 border-b border-cyan-500/30 px-3 py-2 flex items-center justify-between gap-2 z-20 text-xs shrink-0 backdrop-blur-md">
          <div className="flex items-center gap-2 min-w-0">
            <Cloud className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="text-slate-200 truncate">
              Google-Drive-Sitzung abgelaufen — lokale Änderungen sind sicher zwischengespeichert.
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleQuickReconnectDrive}
              disabled={isQuickReconnecting}
              className="px-2.5 py-1 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded-lg text-[11px] flex items-center gap-1 disabled:opacity-50"
            >
              {isQuickReconnecting && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>{isQuickReconnecting ? 'Verbinde…' : 'Neu verbinden'}</span>
            </button>
            <button
              type="button"
              onClick={() => setDriveAuthExpiredNotice(false)}
              className="p-1 hover:bg-slate-800 text-slate-400 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Read-Only GitHub Repository Recovery Banner */}
      {showGitHubReadOnlyBanner && activeProjectMeta?.github && (
        <div className="bg-amber-500/15 border-b border-amber-500/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2 z-20 text-xs shrink-0 backdrop-blur-md">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-slate-200 truncate">
              Kein Schreibzugriff auf{' '}
              <strong className="font-mono text-amber-200">
                {activeProjectMeta.github.owner}/{activeProjectMeta.github.repo}
              </strong>{' '}
              — Änderungen sichern:
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() =>
                setMoveTargetProject({
                  project: { ...activeProjectMeta, isRemoteOnly: false },
                  initialTarget: 'browser'
                })
              }
              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-amber-200 border border-amber-500/35 font-semibold rounded-lg text-[11px] flex items-center gap-1"
            >
              <HardDrive className="w-3 h-3" />
              <span>→ Browser</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setMoveTargetProject({
                  project: { ...activeProjectMeta, isRemoteOnly: false },
                  initialTarget: 'gdrive'
                })
              }
              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-cyan-200 border border-cyan-500/35 font-semibold rounded-lg text-[11px] flex items-center gap-1"
            >
              <Cloud className="w-3 h-3" />
              <span>→ Drive</span>
            </button>
            {!activeGitIsOwnRepo && (
              <button
                type="button"
                disabled={isGitHubBusy}
                onClick={() => {
                  if (!githubAuth.isSignedIn) {
                    setIsGitHubSyncOpen(true);
                    return;
                  }
                  setHubTransferMessage('Erstelle Fork im eigenen GitHub-Account…');
                  void handleForkActiveGitHubRepo(activeProjectId, (txt) =>
                    setHubTransferMessage(txt)
                  )
                    .then(() => setIsGitHubSyncOpen(true))
                    .catch((err: unknown) => {
                      alert(
                        err instanceof Error ? err.message : 'Fork konnte nicht erstellt werden.'
                      );
                    })
                    .finally(() => setHubTransferMessage(null));
                }}
                className="px-2.5 py-1 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-lg text-[11px] flex items-center gap-1 disabled:opacity-50"
              >
                <GitFork className="w-3 h-3" />
                <span>Fork anlegen</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setDismissedReadOnlyBannerId(activeProjectId)}
              title="Hinweis ausblenden"
              className="p-1 hover:bg-slate-800 text-slate-400 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Missing Include / Library Banner */}
      {missingIncludes.length > 0 && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-3 py-2 flex items-center justify-between gap-2 z-20 text-xs shrink-0 backdrop-blur-md">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="text-slate-200 truncate flex items-center gap-1.5">
              <span className="shrink-0">Fehlende Bibliothek:</span>
              <code className="text-amber-300 font-mono font-bold bg-amber-500/20 px-1.5 py-0.5 rounded truncate">
                {missingIncludes[0]}
              </code>
              {missingIncludes.length > 1 && (
                <span className="text-[10px] font-mono bg-amber-500/25 text-amber-200 px-1.5 py-0.5 rounded shrink-0">
                  +{missingIncludes.length - 1} weitere
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {missingIncludes.some((p) => libraryResolver.getDownloadUrl(p) !== null) && (
              <button
                type="button"
                onClick={handleDownloadMissingInclude}
                disabled={isResolvingInclude}
                className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg flex items-center gap-1 shadow-sm active:scale-95 transition-all text-[11px] max-w-[190px]"
              >
                {isResolvingInclude ? (
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                ) : (
                  <Download className="w-3 h-3 shrink-0" />
                )}
                <span className="truncate">
                  {isResolvingInclude && resolveProgressText
                    ? resolveProgressText
                    : 'Aus Web laden'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsLibrariesOpen(true)}
              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[11px]"
            >
              Verwalten
            </button>
            <button
              type="button"
              onClick={() => setMissingIncludes([])}
              className="p-1 hover:bg-slate-800 text-slate-400 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* IDE Workspace Container: Stable Sidebar + Main order prevents Viewport3D/CodeEditor remounts */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        <ProjectSidebar
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
          projectMeta={activeProjectMeta}
          projectFiles={projectFiles}
          activeFilePath={activeFilePath}
          isSyncing={isSyncing || isGitHubBusy}
          gitWorkingDiff={activeGitWorkingDiff}
          gitUnpushedCount={activeGitUnpushedCount}
          onSelectFile={handleSelectProjectFile}
          onImportPresetFile={handleImportPresetFile}
          onInsertImportSnippet={handleInsertImportSnippet}
          onCreateFile={handleCreateFileInProject}
          onRenameFile={handleRenameFileInProject}
          onDeleteFile={handleDeleteFileInProject}
          onDownloadFile={(relPath) => {
            const content = projectFiles[relPath];
            if (content !== undefined) exportSingleFile(relPath, content);
          }}
          onAddFilesClick={() => addFilesInputRef.current?.click()}
          onSyncNow={() => handleSyncProject(activeProjectId)}
          onMoveProject={() => {
            if (activeProjectMeta) {
              setMoveTargetProject({
                project: { ...activeProjectMeta, isRemoteOnly: false }
              });
            }
          }}
          onOpenGitHubSync={() => setIsGitHubSyncOpen(true)}
          onLinkGitHub={() => {
            if (activeProjectMeta) {
              setGithubRepoModal({
                mode: 'link',
                project: { ...activeProjectMeta, isRemoteOnly: false }
              });
            }
          }}
          onRestoreGitFile={(relPath) => {
            if (activeProjectId) {
              void handleDiscardGitHubPaths(activeProjectId, [relPath]);
            }
          }}
          isSharedSession={Boolean(sharedSession)}
          onShareProject={() => void handleOpenShareActiveProject()}
          onShareFile={(relPath) => void handleOpenShareActiveProject(relPath)}
        />

        {/* Main Editor & Viewport Area */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 relative overflow-hidden">
          {(viewMode === 'split' || viewMode === 'customizer') && (
            <div
              className={`flex h-full w-full ${
                splitOrientation === 'side-by-side' ? 'flex-row-reverse' : 'flex-col'
              }`}
            >
              <div
                className={`relative min-h-0 min-w-0 border-slate-800 ${
                  splitOrientation === 'side-by-side'
                    ? 'w-1/2 h-full border-l'
                    : isKeyboardOpen
                    ? 'h-[28%] w-full border-b'
                    : 'h-[45%] w-full border-b'
                }`}
              >
                <Viewport3D
                  ref={viewportRef}
                  stlBuffer={stlBuffer}
                  offText={offText}
                  highlightStl={highlightStl}
                  backgroundStl={backgroundStl}
                  isRendering={isRendering}
                  isAnimating={animation.isPlaying}
                  isAnimationOpen={animation.isOpen}
                  hasAnimationHint={hasAnimationHint}
                  onToggleAnimation={handleToggleAnimation}
                  splitOrientation={splitOrientation}
                  onToggleSplitOrientation={() =>
                    setSplitOrientation((prev) => (prev === 'stacked' ? 'side-by-side' : 'stacked'))
                  }
                  modelKey={stlModelKey}
                  renderMode={lastRenderMode}
                />
              </div>
              <div
                className={`relative flex flex-col min-h-0 min-w-0 ${
                  splitOrientation === 'side-by-side'
                    ? 'w-1/2 h-full'
                    : isKeyboardOpen
                    ? 'h-[72%] w-full'
                    : 'h-[55%] w-full'
                }`}
              >
                {renderActiveFileBar()}
                <div className="flex-1 min-h-0 relative">
                  {viewMode === 'split' ? (
                    <CodeEditor
                      code={code}
                      onChange={handleCodeChange}
                      activeFilePath={activeFilePath}
                      projectFiles={projectFiles}
                      installedLibraries={installedLibraries}
                    />
                  ) : (
                    <Customizer
                      paramDefs={paramDefs}
                      isLoadingParams={isLoadingParams}
                      isRendering={isRendering}
                      isWasmReady={isWasmReady}
                      projectName={activeFileBaseName}
                      companionJsonPath={companionJsonPath}
                      onRender={(overrideVals) =>
                        handleRender(
                          code,
                          projectFiles,
                          installedLibraries,
                          activeFilePath,
                          overrideVals ?? activeParamValues
                        )
                      }
                      onExportSTL={handleExportSTL}
                      parameterSets={parameterSets}
                      onParameterSetsChange={handleParameterSetsChange}
                      activeProfile={activeProfile}
                      onActiveProfileChange={setActiveProfile}
                      activeParamValues={activeParamValues}
                      onActiveParamValuesChange={handleActiveParamValuesChange}
                    />
                  )}
                </div>
              </div>
            </div>
          )}

          {viewMode === 'code' && (
            <div className="h-full w-full flex flex-col min-h-0">
              {renderActiveFileBar()}
              <div className="flex-1 min-h-0 relative">
                <CodeEditor
                  code={code}
                  onChange={handleCodeChange}
                  activeFilePath={activeFilePath}
                  projectFiles={projectFiles}
                  installedLibraries={installedLibraries}
                />
              </div>
            </div>
          )}

          {viewMode === '3d' && (
            <div className="h-full w-full">
              <Viewport3D
                ref={viewportRef}
                stlBuffer={stlBuffer}
                offText={offText}
                highlightStl={highlightStl}
                backgroundStl={backgroundStl}
                isRendering={isRendering}
                isAnimating={animation.isPlaying}
                isAnimationOpen={animation.isOpen}
                hasAnimationHint={hasAnimationHint}
                onToggleAnimation={handleToggleAnimation}
                modelKey={stlModelKey}
                renderMode={lastRenderMode}
              />
            </div>
          )}
        </main>
      </div>

      {/* OpenSCAD Animation ($t) Timeline Bar */}
      {animation.isOpen && !isKeyboardOpen && (
        <AnimationBar
          isPlaying={animation.isPlaying}
          isFrameRendering={animation.isFrameRendering}
          isWasmReady={isWasmReady}
          hasAnimationHint={hasAnimationHint}
          fps={animation.fps}
          steps={animation.steps}
          loopMode={animation.loopMode}
          currentStep={animation.currentStep}
          currentT={animation.currentT}
          cachedStepsCount={animation.cachedStepsCount}
          exportProgress={animation.exportProgress}
          onTogglePlay={animation.togglePlay}
          onReset={animation.resetToStart}
          onStepBy={animation.stepBy}
          onScrubToStep={animation.scrubToStep}
          onChangeT={animation.setCustomT}
          onChangeFps={animation.setFps}
          onChangeSteps={animation.setSteps}
          onCycleLoopMode={animation.cycleLoopMode}
          onExportPngSequence={animation.exportPngSequence}
          onCancelExport={animation.cancelExport}
          onClose={handleToggleAnimation}
        />
      )}

      {/* Bottom Console Drawer */}
      <ConsoleDrawer
        isOpen={isConsoleOpen}
        onClose={() => setIsConsoleOpen(false)}
        stdout={stdout}
        stderr={stderr}
        onClear={() => {
          setStdout('');
          setStderr('');
        }}
        durationMs={durationMs}
        hasRemoteUrls={hasRemoteUrls}
        onReloadRemoteUrls={() => {
          openscadService.clearRemoteUrlCache();
          renderedStlCacheKeyRef.current = '';
          showToast('Externe URLs werden neu geladen…');
          handleRender(code, projectFiles, installedLibraries, activeFilePath, activeParamValues);
        }}
      />

      {/* Shared Link Loading / Auth / Error Overlay (z-40 stays strictly below z-50 settings modals) */}
      {sharedLoadState && (
        <div className="fixed inset-x-0 top-[var(--app-offset-top,0px)] h-[var(--app-height,100dvh)] z-40 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-md">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-5 space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  sharedLoadState.target.source === 'github'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-cyan-500/20 text-cyan-300'
                }`}
              >
                {sharedLoadState.target.source === 'github' ? (
                  <GitHubIcon className="w-5 h-5" />
                ) : (
                  <Cloud className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-slate-100">
                  {sharedLoadState.status === 'loading'
                    ? 'Öffne geteiltes Projekt…'
                    : sharedLoadState.status === 'auth-required'
                    ? 'Zugriff / Anmeldung erforderlich'
                    : 'Geteilter Link konnte nicht geladen werden'}
                </div>
                <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                  {sharedLoadState.target.source === 'github'
                    ? `${sharedLoadState.target.owner}/${sharedLoadState.target.repo}${
                        sharedLoadState.target.ref ? ` @ ${sharedLoadState.target.ref}` : ''
                      }`
                    : `Google Drive: ${sharedLoadState.target.driveId}`}
                </div>
              </div>
            </div>

            {sharedLoadState.status === 'loading' && (
              <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center gap-2.5 text-slate-300">
                <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
                <span className="truncate">{sharedLoadState.progressText || 'Lade…'}</span>
              </div>
            )}

            {sharedLoadState.status === 'auth-required' && sharedLoadState.authError && (
              <div className="space-y-3">
                <p className="text-slate-300 leading-relaxed bg-slate-950/70 border border-slate-800 rounded-xl p-3">
                  {sharedLoadState.authError.message}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  {sharedLoadState.target.source === 'gdrive' ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          !googleDriveClient.getEffectiveClientId() ||
                          !checkOAuthOriginCompatibility().compatible ||
                          !googleDriveClient.isGisLoaded()
                        ) {
                          setIsDriveSettingsOpen(true);
                          return;
                        }
                        // Invoke GIS synchronously within tap gesture to preserve mobile user activation
                        googleDriveClient
                          .signIn({ interactive: true, forceAccountPicker: false })
                          .then(async () => {
                            setDriveConfig(googleDriveClient.getConfig());
                            setDriveAuth(googleDriveClient.getAuthState());
                            await startLoadingShareTarget(sharedLoadState.target);
                          })
                          .catch((err: unknown) => {
                            showToast(
                              err instanceof Error
                                ? err.message
                                : 'Google-Anmeldung fehlgeschlagen.'
                            );
                            setIsDriveSettingsOpen(true);
                          });
                      }}
                      className="h-9 px-3.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold flex items-center gap-1.5 transition-colors"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>Mit Google anmelden &amp; öffnen</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsGitHubSettingsOpen(true)}
                      className="h-9 px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold flex items-center gap-1.5 transition-colors"
                    >
                      <GitHubIcon className="w-3.5 h-3.5" />
                      <span>GitHub-Token hinterlegen</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void startLoadingShareTarget(sharedLoadState.target)}
                    className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium flex items-center gap-1.5 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Erneut versuchen</span>
                  </button>

                  {sharedLoadState.target.source === 'gdrive' && (
                    <button
                      type="button"
                      onClick={() => setIsDriveSettingsOpen(true)}
                      className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium transition-colors"
                    >
                      Drive-Einstellungen
                    </button>
                  )}
                </div>
              </div>
            )}

            {sharedLoadState.status === 'error' && (
              <div className="space-y-3">
                <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/35 text-red-200 leading-relaxed">
                  {sharedLoadState.errorMessage}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void startLoadingShareTarget(sharedLoadState.target)}
                    className="h-9 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold flex items-center gap-1.5 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Erneut versuchen</span>
                  </button>
                  {sharedLoadState.target.source === 'github' ? (
                    <button
                      type="button"
                      onClick={() => setIsGitHubSettingsOpen(true)}
                      className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
                    >
                      GitHub-Einstellungen
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsDriveSettingsOpen(true)}
                      className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
                    >
                      Drive-Einstellungen
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => void exitSharedSession(true)}
                className="h-8 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium transition-colors"
              >
                Ohne Link fortfahren
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar */}
      {!isKeyboardOpen && (
        <nav className="flex items-center justify-around bg-slate-900 border-t border-slate-800 py-1.5 px-2 shrink-0 pb-[max(0.5rem,var(--sab))]">
          <button
            type="button"
            onClick={() => setViewMode('code')}
            className={`flex flex-col items-center gap-1 py-1 px-3 rounded-xl transition-all ${
              viewMode === 'code'
                ? 'text-amber-400 font-semibold bg-amber-500/10'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Code2 className="w-4 h-4" />
            <span className="text-[10px]">Code</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (viewMode === 'split') {
                setSplitOrientation((prev) => (prev === 'stacked' ? 'side-by-side' : 'stacked'));
              } else {
                setViewMode('split');
              }
            }}
            title={
              viewMode === 'split'
                ? `Anordnung wechseln (aktuell: ${
                    splitOrientation === 'stacked' ? 'Übereinander' : 'Nebeneinander'
                  })`
                : 'Geteilte Ansicht öffnen (nochmal tippen zum Drehen)'
            }
            className={`flex flex-col items-center gap-1 py-1 px-3 rounded-xl transition-all ${
              viewMode === 'split'
                ? 'text-amber-400 font-semibold bg-amber-500/10'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {splitOrientation === 'side-by-side' ? (
              <SplitSquareHorizontal className="w-4 h-4" />
            ) : (
              <SplitSquareVertical className="w-4 h-4" />
            )}
            <span className="text-[10px]">Geteilt</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode('3d')}
            className={`flex flex-col items-center gap-1 py-1 px-3 rounded-xl transition-all ${
              viewMode === '3d'
                ? 'text-amber-400 font-semibold bg-amber-500/10'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Box className="w-4 h-4" />
            <span className="text-[10px]">3D Vorschau</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (viewMode === 'customizer') {
                setSplitOrientation((prev) => (prev === 'stacked' ? 'side-by-side' : 'stacked'));
              } else {
                setViewMode('customizer');
              }
            }}
            title={
              viewMode === 'customizer'
                ? `Anordnung wechseln (aktuell: ${
                    splitOrientation === 'stacked' ? 'Übereinander' : 'Nebeneinander'
                  })`
                : 'Customizer mit 3D-Vorschau öffnen (nochmal tippen zum Drehen)'
            }
            className={`flex flex-col items-center gap-1 py-1 px-3 rounded-xl transition-all ${
              viewMode === 'customizer'
                ? 'text-amber-400 font-semibold bg-amber-500/10'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sliders className="w-4 h-4" />
            <span className="text-[10px]">Customizer</span>
          </button>
        </nav>
      )}

      {/* Projects Hub Modal */}
      <ProjectsHubModal
        isOpen={isProjectsHubOpen}
        onClose={() => setIsProjectsHubOpen(false)}
        projects={projectsList}
        activeProjectId={activeProjectId}
        driveConfig={driveConfig}
        driveAuth={driveAuth}
        githubAuth={githubAuth}
        isDiscoveringDrive={isDiscoveringDrive}
        loadingProjectId={loadingProjectId}
        transferMessage={hubTransferMessage}
        onRefreshProjects={async () => {
          await refreshProjectsList(true);
        }}
        onOpenProject={handleOpenProjectFromHub}
        onCreateBlankProject={handleCreateBlankProject}
        onCreateTemplateProject={handleCreateTemplateProject}
        onImportFilesForNewProject={(targetStorage) => {
          importTargetStorageRef.current = targetStorage;
          newProjectFileInputRef.current?.click();
        }}
        onImportFolderForNewProject={(targetStorage) => {
          importTargetStorageRef.current = targetStorage;
          newProjectFolderInputRef.current?.click();
        }}
        onExportProjectZip={(item) => handleExportProjectZip(item)}
        onOpenMoveModal={(item) => {
          setIsProjectsHubOpen(false);
          setMoveTargetProject({ project: item });
        }}
        onRenameProject={handleRenameProject}
        onDuplicateProject={handleDuplicateProject}
        onDeleteProject={handleDeleteProject}
        onOpenDriveSettings={() => setIsDriveSettingsOpen(true)}
        onOpenGitHubSettings={() => setIsGitHubSettingsOpen(true)}
        onOpenGitHubImport={() => setGithubRepoModal({ mode: 'import', project: null })}
        onOpenGitHubLink={(item) => {
          void handleOpenGitHubLinkForProject(item);
        }}
        onOpenGitHubSync={(item) => {
          void handleOpenGitHubSyncForProject(item);
        }}
        onShareProject={(item) => {
          void handleOpenShareForProject(item);
        }}
        onOpenLibraries={() => setIsLibrariesOpen(true)}
      />

      {/* GitHub Settings (PAT) Modal */}
      <GitHubSettingsModal
        isOpen={isGitHubSettingsOpen}
        onClose={() => setIsGitHubSettingsOpen(false)}
        githubAuth={githubAuth}
        onAuthChanged={(nextAuth) => {
          setGithubAuth(nextAuth);
          if (
            nextAuth.isSignedIn &&
            sharedLoadState?.status === 'auth-required' &&
            sharedLoadState.target.source === 'github'
          ) {
            setIsGitHubSettingsOpen(false);
            void startLoadingShareTarget(sharedLoadState.target);
            return;
          }
          const curMeta = activeProjectMetaRef.current;
          const curId = activeProjectIdRef.current;
          if (curMeta?.storageType === 'github' && curId) {
            if (!nextAuth.isSignedIn) {
              const patched = {
                ...curMeta,
                github: curMeta.github ? { ...curMeta.github, canPush: false } : undefined
              };
              setActiveProjectMeta(patched);
              void projectRepository.updateMeta(curId, { github: patched.github });
            } else if (typeof navigator === 'undefined' || navigator.onLine) {
              githubSyncService
                .checkRemoteStatus(curId)
                .then((updatedMeta) => {
                  if (updatedMeta.id === activeProjectIdRef.current) {
                    setActiveProjectMeta(updatedMeta);
                  }
                  return refreshProjectsList(false);
                })
                .catch(() => {});
            }
          }
        }}
      />

      {/* GitHub Import / Link Repository Modal */}
      <GitHubRepoModal
        isOpen={Boolean(githubRepoModal)}
        mode={githubRepoModal?.mode || 'import'}
        sourceProject={githubRepoModal?.project || null}
        githubAuth={githubAuth}
        onClose={() => setGithubRepoModal(null)}
        onOpenGitHubSettings={() => setIsGitHubSettingsOpen(true)}
        onImportRepo={handleImportGitHubRepo}
        onLinkProject={handleLinkGitHubProject}
      />

      {/* GitHub Sync / Commit / Push / Pull Modal */}
      <GitHubSyncModal
        isOpen={isGitHubSyncOpen}
        projectMeta={activeProjectMeta}
        projectFiles={projectFiles}
        gitState={activeGitHubState}
        workingDiff={activeGitWorkingDiff}
        githubAuth={githubAuth}
        isBusy={isGitHubBusy}
        onClose={() => setIsGitHubSyncOpen(false)}
        onOpenGitHubSettings={() => setIsGitHubSettingsOpen(true)}
        onCheckStatus={() => handleCheckGitHubStatus(activeProjectId)}
        onCommitLocal={(msg, paths) => handleCommitLocalGitHub(activeProjectId, msg, paths)}
        onCommitAndPush={(msg, paths, onProgress) =>
          handleCommitAndPushGitHub(activeProjectId, msg, paths, onProgress)
        }
        onPushOnly={(onProgress) => handlePushGitHub(activeProjectId, onProgress)}
        onUndoLastCommit={() => handleUndoLastGitHubCommit(activeProjectId)}
        onDiscardPaths={(paths) => handleDiscardGitHubPaths(activeProjectId, paths)}
        onPull={(onProgress) => handlePullGitHub(activeProjectId, onProgress)}
        onUnlink={() => handleUnlinkGitHub(activeProjectId)}
        onMoveToBrowser={() => {
          if (activeProjectMeta) {
            setMoveTargetProject({
              project: { ...activeProjectMeta, isRemoteOnly: false },
              initialTarget: 'browser'
            });
          }
        }}
        onMoveToDrive={() => {
          if (activeProjectMeta) {
            setMoveTargetProject({
              project: { ...activeProjectMeta, isRemoteOnly: false },
              initialTarget: 'gdrive'
            });
          }
        }}
        onForkRepo={(onProgress) => handleForkActiveGitHubRepo(activeProjectId, onProgress)}
      />

      {/* Move Storage Modal */}
      <MoveProjectModal
        isOpen={Boolean(moveTargetProject)}
        project={moveTargetProject?.project || null}
        initialTarget={moveTargetProject?.initialTarget}
        driveConfig={driveConfig}
        driveAuth={driveAuth}
        onClose={() => setMoveTargetProject(null)}
        onOpenDriveSettings={() => setIsDriveSettingsOpen(true)}
        onConfirmMove={handleConfirmMoveProject}
      />

      {/* Google Drive Settings Modal */}
      <DriveSettingsModal
        isOpen={isDriveSettingsOpen}
        onClose={() => setIsDriveSettingsOpen(false)}
        driveConfig={driveConfig}
        driveAuth={driveAuth}
        onConfigUpdated={(nextCfg) => {
          setDriveConfig(nextCfg);
          if (
            googleDriveClient.getEffectiveApiKey(nextCfg) &&
            sharedLoadState?.status === 'auth-required' &&
            sharedLoadState.target.source === 'gdrive' &&
            sharedLoadState.authError?.reason === 'no_api_key'
          ) {
            setIsDriveSettingsOpen(false);
            void startLoadingShareTarget(sharedLoadState.target);
          }
          if (googleDriveClient.isSignedIn() && nextCfg.rootFolderId) {
            refreshProjectsList(true);
          }
        }}
        onAuthChanged={async (nextAuth) => {
          setDriveAuth(nextAuth);
          setDriveAuthExpiredNotice(false);
          if (nextAuth.isSignedIn) {
            if (
              sharedLoadState?.status === 'auth-required' &&
              sharedLoadState.target.source === 'gdrive'
            ) {
              setIsDriveSettingsOpen(false);
              void startLoadingShareTarget(sharedLoadState.target);
            }
            await refreshProjectsList(true);
          } else {
            await refreshProjectsList(false);
          }
        }}
      />

      {/* Share Project / Script Link Builder Modal */}
      <ShareLinkModal
        isOpen={Boolean(shareModalContext)}
        onClose={() => setShareModalContext(null)}
        project={shareModalContext?.project || null}
        projectFiles={shareModalContext?.files}
        initialFilePath={shareModalContext?.initialFilePath}
        sharedTargetFallback={shareModalContext?.sharedTargetFallback}
        driveAuth={driveAuth}
        hasDriveApiKey={Boolean(googleDriveClient.getEffectiveApiKey(driveConfig))}
        gitUncommittedCount={
          shareModalContext?.project?.id === activeProjectId
            ? activeGitUncommittedCount
            : shareModalContext?.project?.github?.uncommittedCount || 0
        }
        gitUnpushedCount={
          shareModalContext?.project?.id === activeProjectId
            ? activeGitUnpushedCount
            : shareModalContext?.project?.github?.unpushedCount || 0
        }
        onOpenGitHubSync={() => {
          const proj = shareModalContext?.project;
          if (proj?.id && proj.id !== activeProjectId) {
            void handleOpenGitHubSyncForProject({
              ...proj,
              isRemoteOnly: Boolean((proj as ProjectListItem).isRemoteOnly)
            });
          } else {
            setIsGitHubSyncOpen(true);
          }
        }}
        onSyncDriveNow={
          shareModalContext?.project?.id
            ? () => handleSyncProject(shareModalContext.project!.id)
            : undefined
        }
        onLinkGitHub={
          shareModalContext?.project && !shareModalContext.sharedTargetFallback
            ? () => {
                void handleOpenGitHubLinkForProject({
                  ...shareModalContext.project!,
                  isRemoteOnly: Boolean(
                    (shareModalContext.project as ProjectListItem).isRemoteOnly
                  )
                });
              }
            : undefined
        }
        onMoveToDrive={
          shareModalContext?.project && !shareModalContext.sharedTargetFallback
            ? () => {
                setMoveTargetProject({
                  project: {
                    ...shareModalContext.project!,
                    isRemoteOnly: Boolean(
                      (shareModalContext.project as ProjectListItem).isRemoteOnly
                    )
                  },
                  initialTarget: 'gdrive'
                });
              }
            : undefined
        }
        onOpenDriveSettings={() => setIsDriveSettingsOpen(true)}
      />

      {/* Sync Conflict Resolution Modal (Drive & GitHub) */}
      <SyncConflictModal
        isOpen={Boolean(syncConflicts || githubConflicts)}
        projectName={githubConflicts ? githubConflicts.projectName : syncConflicts?.projectName || ''}
        conflicts={githubConflicts ? githubConflicts.items : syncConflicts?.items || []}
        remoteLabel={githubConflicts ? 'GitHub' : 'Google Drive'}
        onClose={() => {
          if (githubConflicts) setGithubConflicts(null);
          else setSyncConflicts(null);
        }}
        onResolve={githubConflicts ? handleResolveGitHubConflicts : handleResolveConflicts}
      />

      {/* Dynamic Libraries & Fonts Manager Dialog */}
      <LibrariesModal
        isOpen={isLibrariesOpen}
        projectFiles={projectFiles}
        onClose={() => setIsLibrariesOpen(false)}
        onLibrariesChanged={async () => {
          const libs = await refreshLibraries();
          handleRender(code, projectFiles, libs, activeFilePath, activeParamValues);
          extractParamsForFile(code, projectFiles, libs, activeFilePath);
        }}
        onFontsChanged={async () => {
          await refreshFonts();
          handleRender(code, projectFiles, installedLibraries, activeFilePath, activeParamValues);
          extractParamsForFile(code, projectFiles, installedLibraries, activeFilePath);
        }}
      />
    </div>
  );
}

export default App;
