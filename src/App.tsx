import React, { useState, useEffect, useCallback, useRef } from 'react';
import JSZip from 'jszip';
import { Viewport3D } from './components/Viewport3D';
import { CodeEditor } from './components/CodeEditor';
import { Customizer, DESIGN_DEFAULTS_ID } from './components/Customizer';
import { Header } from './components/Header';
import { ConsoleDrawer } from './components/ConsoleDrawer';
import { TemplatesModal } from './components/TemplatesModal';
import { LibrariesModal } from './components/LibrariesModal';
import { ProjectFilesModal } from './components/ProjectFilesModal';
import { TEMPLATES, Template } from './data/templates';
import { openscadService, OpenScadParamSchema } from './services/openscad';
import {
  libraryStorage,
  projectStorage,
  savedProjectsStorage,
  SavedProjectMeta,
  SavedProjectKind
} from './services/libraryStorage';
import { libraryResolver } from './services/libraryResolver';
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
  findExistingProjectId,
  countScadFiles
} from './services/projectUtils';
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
  FileCode
} from 'lucide-react';

type ViewMode = 'split' | 'code' | '3d' | 'customizer';
type SplitOrientation = 'stacked' | 'side-by-side';

interface QueuedRender {
  code: string;
  files: Record<string, ProjectFileContent>;
  libs: Record<string, string>;
  mainPath: string;
  paramValues: Record<string, string>;
}

export function App() {
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [splitOrientation, setSplitOrientation] = useState<SplitOrientation>('stacked');
  const [projectName, setProjectName] = useState('MeineBox');
  const [code, setCode] = useState(TEMPLATES[0].code);
  const [activeFilePath, setActiveFilePath] = useState<string>('');
  const [projectFiles, setProjectFiles] = useState<Record<string, ProjectFileContent>>({});
  const [savedProjects, setSavedProjects] = useState<SavedProjectMeta[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [installedLibraries, setInstalledLibraries] = useState<Record<string, string>>({});
  const [stlBuffer, setStlBuffer] = useState<ArrayBuffer | null>(null);

  // Native OpenSCAD Customizer Schema, Profiles & Active Overrides
  const [paramDefs, setParamDefs] = useState<OpenScadParamSchema[]>([]);
  const [isLoadingParams, setIsLoadingParams] = useState(false);
  const [parameterSets, setParameterSets] = useState<Record<string, Record<string, string>>>({});
  const [activeProfile, setActiveProfile] = useState<string>(DESIGN_DEFAULTS_ID);
  const [activeParamValues, setActiveParamValues] = useState<Record<string, string>>({});
  const [companionJsonPath, setCompanionJsonPath] = useState<string>('');

  const [isWasmReady, setIsWasmReady] = useState(openscadService.ready);
  const [isStorageReady, setIsStorageReady] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [stdout, setStdout] = useState('');
  const [stderr, setStderr] = useState('');
  const [durationMs, setDurationMs] = useState<number | undefined>(undefined);
  const [isConsoleOpen, setIsConsoleOpen] = useState(false);
  const [isTemplatesOpen, setIsTemplatesOpen] = useState(false);
  const [isLibrariesOpen, setIsLibrariesOpen] = useState(false);
  const [isProjectFilesOpen, setIsProjectFilesOpen] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Missing Include notification state
  const [missingInclude, setMissingInclude] = useState<string | null>(null);
  const [isResolvingInclude, setIsResolvingInclude] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const paramSeqRef = useRef(0);
  const extractDebounceRef = useRef<number | null>(null);
  const fileSaveDebounceRef = useRef<number | null>(null);
  const isRenderingRef = useRef(false);
  const pendingRenderRef = useRef<QueuedRender | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3500);
  };

  // Load persistent libraries from IndexedDB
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

  // Refresh saved project metadata list from IndexedDB
  const refreshSavedProjects = useCallback(async () => {
    try {
      const list = await savedProjectsStorage.list();
      setSavedProjects(list);
      return list;
    } catch (e) {
      console.error('Failed to list saved projects:', e);
      return [];
    }
  }, []);

  // Coordinated initialization from IndexedDB + LocalStorage (no race conditions)
  useEffect(() => {
    async function initStorage() {
      try {
        const [libs, initialProjects, legacyFiles] = await Promise.all([
          libraryStorage.getAllFiles(),
          savedProjectsStorage.list(),
          projectStorage.getAllFiles()
        ]);
        setInstalledLibraries(libs);

        const savedCode =
          localStorage.getItem('webscad_current_code') ||
          localStorage.getItem('scadpocket_current_code');
        const savedName =
          localStorage.getItem('webscad_current_name') ||
          localStorage.getItem('scadpocket_current_name');
        const savedPresetsRaw = localStorage.getItem('webscad_current_presets');
        const savedProfile = localStorage.getItem('webscad_current_profile');
        const savedFilePath = localStorage.getItem('webscad_current_filepath');
        const savedActiveProjectId = localStorage.getItem('webscad_active_project_id') || '';
        const savedParamValuesRaw = localStorage.getItem('webscad_current_param_values');
        const savedSplitOrientation = localStorage.getItem('webscad_split_orientation');

        if (savedSplitOrientation === 'stacked' || savedSplitOrientation === 'side-by-side') {
          setSplitOrientation(savedSplitOrientation);
        }

        let savedParamValues: Record<string, string> | null = null;
        if (savedParamValuesRaw) {
          try {
            const parsed = JSON.parse(savedParamValuesRaw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              savedParamValues = parsed;
            }
          } catch {}
        }

        let projectsList = initialProjects;
        let resolvedProjectId = savedActiveProjectId;

        // One-time v2 -> v3 migration from flat project_files store
        if (projectsList.length === 0 && legacyFiles && Object.keys(legacyFiles).length > 0) {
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
          const migratedMeta: SavedProjectMeta = {
            id: makeProjectId(migratedName),
            name: migratedName,
            kind: migratedKind,
            fileCount: legacyKeys.length,
            scadCount: countScadFiles(legacyFiles),
            activeFilePath: legacyPath,
            updatedAt: Date.now()
          };
          await savedProjectsStorage.saveProject(migratedMeta, legacyFiles);
          await projectStorage.clearAll();
          projectsList = [migratedMeta];
          resolvedProjectId = migratedMeta.id;
        }

        setSavedProjects(projectsList);

        const targetMeta = resolvedProjectId
          ? projectsList.find((p) => p.id === resolvedProjectId)
          : undefined;
        const loadedProject = targetMeta
          ? await savedProjectsStorage.getProject(targetMeta.id)
          : null;

        if (loadedProject && Object.keys(loadedProject.files).length > 0) {
          const files = loadedProject.files;
          setActiveProjectId(loadedProject.meta.id);
          setProjectFiles(files);

          let resolvedPath = '';
          if (savedFilePath && files[savedFilePath] !== undefined) {
            resolvedPath = savedFilePath;
          } else if (
            loadedProject.meta.activeFilePath &&
            files[loadedProject.meta.activeFilePath] !== undefined
          ) {
            resolvedPath = loadedProject.meta.activeFilePath;
          } else {
            resolvedPath = pickDefaultScadPath(files);
          }

          if (resolvedPath && files[resolvedPath] !== undefined) {
            const resolvedCode = fileContentToString(files[resolvedPath]);
            const isSameFile = savedFilePath === resolvedPath;
            setActiveFilePath(resolvedPath);
            setCode(resolvedCode);
            setProjectName(
              savedName || resolvedPath.split('/').pop()?.replace(/\.scad$/i, '') || 'Projekt'
            );

            const companion = findCompanionPresetJson(resolvedPath, files);
            if (companion) {
              setParameterSets(companion.parameterSets);
              setCompanionJsonPath(companion.jsonPath);
              if (
                savedProfile &&
                savedProfile !== DESIGN_DEFAULTS_ID &&
                companion.parameterSets[savedProfile]
              ) {
                setActiveProfile(savedProfile);
                setActiveParamValues(
                  isSameFile && savedParamValues
                    ? savedParamValues
                    : { ...companion.parameterSets[savedProfile] }
                );
              } else {
                setActiveProfile(DESIGN_DEFAULTS_ID);
                setActiveParamValues(isSameFile && savedParamValues ? savedParamValues : {});
              }
            } else {
              setCompanionJsonPath('');
              setParameterSets({});
              setActiveProfile(DESIGN_DEFAULTS_ID);
              setActiveParamValues(isSameFile && savedParamValues ? savedParamValues : {});
            }
          }
        } else {
          // Standalone mode (no active multi-file project; savedProjects stay available)
          setActiveProjectId('');
          setProjectFiles({});
          setActiveFilePath('');
          if (savedCode) setCode(savedCode);
          if (savedName) setProjectName(savedName);
          if (savedPresetsRaw) {
            try {
              setParameterSets(JSON.parse(savedPresetsRaw));
            } catch {}
          }
          if (savedProfile) setActiveProfile(savedProfile);
          if (savedParamValues) setActiveParamValues(savedParamValues);
        }
      } catch (e) {
        console.error('Failed to initialize storage from IndexedDB:', e);
      } finally {
        setIsStorageReady(true);
      }
    }
    initStorage();
  }, []);

  // Save state to LocalStorage once initial restoration has completed
  useEffect(() => {
    if (!isStorageReady) return;
    try {
      localStorage.setItem('webscad_current_code', code);
      localStorage.setItem('webscad_current_name', projectName);
      localStorage.setItem('webscad_current_presets', JSON.stringify(parameterSets));
      localStorage.setItem('webscad_current_profile', activeProfile);
      localStorage.setItem('webscad_current_param_values', JSON.stringify(activeParamValues));
      localStorage.setItem('webscad_split_orientation', splitOrientation);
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
    } catch {}
  }, [
    isStorageReady,
    code,
    projectName,
    parameterSets,
    activeProfile,
    activeParamValues,
    activeFilePath,
    activeProjectId,
    splitOrientation
  ]);

  // WASM ready listener
  useEffect(() => {
    const unsub = openscadService.onReady((ready) => {
      setIsWasmReady(ready);
    });
    return unsub;
  }, []);

  // Helper to extract missing include from stderr
  const checkMissingInclude = (log: string) => {
    const match = log.match(/Can't find include file '([^']+)'/i);
    if (match && match[1]) {
      setMissingInclude(match[1]);
    } else {
      setMissingInclude(null);
    }
  };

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
        const params = await openscadService.extractParams(
          codeStr,
          Object.keys(filesMap).length > 0 ? filesMap : undefined,
          Object.keys(libsMap).length > 0 ? libsMap : undefined,
          mainPath || undefined
        );
        if (seq === paramSeqRef.current) {
          setParamDefs(params);
        }
      } catch (err) {
        console.warn('Parameter extraction skipped/failed:', err);
      } finally {
        if (seq === paramSeqRef.current) {
          setIsLoadingParams(false);
        }
      }
    },
    [code, projectFiles, installedLibraries, activeFilePath]
  );

  // Main Render Routine with queue so rapid profile/file switches are never dropped
  const handleRender = useCallback(
    async (
      codeToRender: string = code,
      filesToPass: Record<string, ProjectFileContent> = projectFiles,
      libsToPass: Record<string, string> = installedLibraries,
      mainPath: string = activeFilePath,
      paramValuesToPass: Record<string, string> = activeParamValues
    ) => {
      if (isRenderingRef.current) {
        pendingRenderRef.current = {
          code: codeToRender,
          files: filesToPass,
          libs: libsToPass,
          mainPath,
          paramValues: paramValuesToPass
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
          Object.keys(paramValuesToPass).length > 0 ? paramValuesToPass : undefined
        );
        setStlBuffer(result.buffer);
        setStdout(result.stdout);
        setStderr(result.stderr);
        setDurationMs(result.durationMs);

        // Check if there was any missing include warning
        checkMissingInclude(result.stderr);
      } catch (err: any) {
        console.error('Render error:', err);
        const errMsg = err.message || String(err);
        setStderr(errMsg);
        if (err.stdout) setStdout(err.stdout);
        setIsConsoleOpen(true);
        checkMissingInclude(errMsg);
      } finally {
        isRenderingRef.current = false;
        setIsRendering(false);

        const queued = pendingRenderRef.current;
        if (queued) {
          pendingRenderRef.current = null;
          handleRender(queued.code, queued.files, queued.libs, queued.mainPath, queued.paramValues);
        }
      }
    },
    [code, projectFiles, installedLibraries, activeFilePath, activeParamValues]
  );

  // Flush any debounced code edit to IndexedDB before switching files or projects
  const flushPendingFileSave = useCallback(async () => {
    if (fileSaveDebounceRef.current !== null) {
      window.clearTimeout(fileSaveDebounceRef.current);
      fileSaveDebounceRef.current = null;
      if (activeProjectId && activeFilePath) {
        await savedProjectsStorage.saveFile(activeProjectId, activeFilePath, code);
      }
    }
  }, [activeProjectId, activeFilePath, code]);

  // Update code from CodeEditor, keep active project file in sync, and debounce schema re-extraction
  const handleCodeChange = useCallback(
    (newCode: string) => {
      setCode(newCode);

      let nextFiles = projectFiles;
      if (activeFilePath) {
        nextFiles = { ...projectFiles, [activeFilePath]: newCode };
        setProjectFiles(nextFiles);

        if (fileSaveDebounceRef.current !== null) {
          window.clearTimeout(fileSaveDebounceRef.current);
        }
        const targetProjectId = activeProjectId;
        const targetPath = activeFilePath;
        fileSaveDebounceRef.current = window.setTimeout(() => {
          fileSaveDebounceRef.current = null;
          if (targetProjectId) {
            savedProjectsStorage.saveFile(targetProjectId, targetPath, newCode).catch(console.error);
          } else {
            projectStorage.saveFile(targetPath, newCode).catch(console.error);
          }
        }, 450);
      }

      if (extractDebounceRef.current !== null) {
        window.clearTimeout(extractDebounceRef.current);
      }
      extractDebounceRef.current = window.setTimeout(() => {
        extractParamsForFile(newCode, nextFiles, installedLibraries, activeFilePath);
      }, 600);
    },
    [activeFilePath, activeProjectId, projectFiles, installedLibraries, extractParamsForFile]
  );

  // Persist parameterSets into companion JSON file inside active project in IndexedDB
  const handleParameterSetsChange = useCallback(
    (newSets: Record<string, Record<string, string>>) => {
      setParameterSets(newSets);

      if (activeFilePath && Object.keys(projectFiles).length > 0) {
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
        if (activeProjectId) {
          savedProjectsStorage.saveFile(activeProjectId, targetJsonPath, jsonStr).catch(console.error);
        } else {
          projectStorage.saveFile(targetJsonPath, jsonStr).catch(console.error);
        }
      }
    },
    [activeFilePath, activeProjectId, projectFiles, companionJsonPath]
  );

  // Update active Customizer parameter overrides (and optionally render immediately)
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

  // Auto-render & extract Customizer parameters once WASM and persistent storage are ready
  const initialRenderDone = useRef(false);
  useEffect(() => {
    if (isWasmReady && isStorageReady && !initialRenderDone.current) {
      initialRenderDone.current = true;
      handleRender(code, projectFiles, installedLibraries, activeFilePath, activeParamValues);
      extractParamsForFile(code, projectFiles, installedLibraries, activeFilePath);
    }
  }, [
    isWasmReady,
    isStorageReady,
    handleRender,
    extractParamsForFile,
    code,
    projectFiles,
    installedLibraries,
    activeFilePath,
    activeParamValues
  ]);

  // Handle Missing Include Dynamic Download
  const handleDownloadMissingInclude = async () => {
    if (!missingInclude) return;
    setIsResolvingInclude(true);
    try {
      const res = await libraryResolver.fetchInclude(missingInclude);
      if (!res) {
        throw new Error(
          `Kein automatischer Download-Pfad für "${missingInclude}" gefunden. Bitte manuell im Bibliotheks-Manager hinzufügen.`
        );
      }

      await libraryStorage.saveFile(res.localPath, res.content, res.source);
      const updatedLibs = await refreshLibraries();
      setMissingInclude(null);

      // Re-render and re-extract parameters with newly acquired library
      handleRender(code, projectFiles, updatedLibs, activeFilePath, activeParamValues);
      extractParamsForFile(code, projectFiles, updatedLibs, activeFilePath);
    } catch (err: any) {
      alert(`Fehler beim Laden der Bibliothek: ${err.message}`);
    } finally {
      setIsResolvingInclude(false);
    }
  };

  // Save a newly uploaded project/ZIP/file in IndexedDB and activate it in the workspace
  const persistAndActivateProject = async (
    savedName: string,
    kind: SavedProjectKind,
    filesMap: Record<string, ProjectFileContent>,
    mainPath: string
  ) => {
    await flushPendingFileSave();

    const existingList = await savedProjectsStorage.list();
    const existingId = findExistingProjectId(existingList, savedName, kind);
    const id = existingId || makeProjectId(savedName);

    const scadCount = countScadFiles(filesMap);
    const meta: SavedProjectMeta = {
      id,
      name: savedName,
      kind,
      fileCount: Object.keys(filesMap).length,
      scadCount,
      activeFilePath: mainPath,
      updatedAt: Date.now()
    };

    await savedProjectsStorage.saveProject(meta, filesMap);
    await refreshSavedProjects();

    const mainContent = fileContentToString(filesMap[mainPath]);
    const baseName = mainPath.split('/').pop()?.replace(/\.scad$/i, '') || savedName;
    const companion = findCompanionPresetJson(mainPath, filesMap);

    setParamDefs([]);
    setActiveProjectId(id);
    setProjectFiles(filesMap);
    setActiveFilePath(mainPath);
    setCode(mainContent);
    setProjectName(baseName);
    setActiveProfile(DESIGN_DEFAULTS_ID);
    setActiveParamValues({});

    if (companion) {
      setParameterSets(companion.parameterSets);
      setCompanionJsonPath(companion.jsonPath);
      const count = Object.keys(companion.parameterSets).length;
      showToast(
        `${kind === 'zip' ? 'ZIP' : savedName} gespeichert & geladen (${count} Profile)`
      );
    } else {
      setParameterSets({});
      setCompanionJsonPath('');
      if (scadCount > 1) {
        showToast(
          `Projekt "${savedName}" gespeichert (${scadCount} Modelle). Über "Datei wechseln" jederzeit abrufbar!`
        );
      } else {
        showToast(`"${mainPath}" gespeichert & geladen`);
      }
    }

    handleRender(mainContent, filesMap, installedLibraries, mainPath, {});
    extractParamsForFile(mainContent, filesMap, installedLibraries, mainPath);
  };

  // Process selected or dropped files (supports .scad, .zip, .json, and folders)
  const processFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    // 0. Single JSON profile file uploaded / dropped
    if (files.length === 1 && files[0].name.endsWith('.json')) {
      try {
        const text = await files[0].text();
        const loaded = tryParsePresetJson(text);
        if (loaded) {
          const mergedSets = { ...parameterSets, ...loaded };
          handleParameterSetsChange(mergedSets);
          const firstKey = Object.keys(loaded)[0];
          if (firstKey) {
            const firstVals = { ...loaded[firstKey] };
            setActiveProfile(firstKey);
            setActiveParamValues(firstVals);
            handleRender(code, projectFiles, installedLibraries, activeFilePath, firstVals);
          }
          showToast(
            `Profile aus ${files[0].name} geladen (${Object.keys(loaded).length} Profile)`
          );
          return;
        }
      } catch (err: any) {
        alert('Fehler beim Lesen der JSON-Datei: ' + err.message);
        return;
      }
    }

    // 1. Check for ZIP archive (e.g. from Google Drive or GitHub download)
    const zipFile = files.find((f) => /\.zip$/i.test(f.name));
    if (zipFile) {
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

        await persistAndActivateProject(zipName, 'zip', newFilesMap, mainChosenPath);
        return;
      } catch (err: any) {
        alert(`ZIP-Datei konnte nicht entpackt werden: ${err.message}`);
        return;
      }
    }

    // 2. Multi-file, Folder, STL/Asset drop, or Single SCAD upload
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
        console.error('Error reading file:', f.name, e);
      }
    }

    const mainRelPath = pickDefaultScadPath(newFilesMap);
    if (!mainRelPath) {
      const addedKeys = Object.keys(newFilesMap);
      if (addedKeys.length > 0) {
        // Asset file(s) such as .stl/.3mf/.svg dropped/selected onto active model
        const mergedFiles: Record<string, ProjectFileContent> = {
          ...projectFiles,
          ...newFilesMap
        };
        setProjectFiles(mergedFiles);

        if (activeProjectId) {
          await savedProjectsStorage.saveFiles(activeProjectId, newFilesMap);
          await refreshSavedProjects();
        }

        showToast(
          addedKeys.length === 1
            ? `"${addedKeys[0]}" zum Projekt hinzugefügt`
            : `${addedKeys.length} Dateien zum Projekt hinzugefügt`
        );
        handleRender(code, mergedFiles, installedLibraries, activeFilePath, activeParamValues);
        return;
      }

      alert('Keine .scad-Datei gefunden.');
      return;
    }

    const baseName = mainRelPath.split('/').pop()?.replace(/\.scad$/i, '') || mainRelPath;
    const firstRel = files.find(
      (f) => f.webkitRelativePath && f.webkitRelativePath.includes('/')
    )?.webkitRelativePath;
    const savedName = firstRel ? firstRel.split('/')[0] : baseName;
    const kind: SavedProjectKind = firstRel ? 'folder' : files.length > 1 ? 'folder' : 'file';

    await persistAndActivateProject(savedName, kind, newFilesMap, mainRelPath);
  };

  // Switch active project file within the currently open project
  const handleSelectProjectFile = async (selectedPath: string) => {
    await flushPendingFileSave();

    const updatedFiles =
      activeFilePath && projectFiles[activeFilePath] !== undefined
        ? { ...projectFiles, [activeFilePath]: code }
        : projectFiles;

    const rawContent = updatedFiles[selectedPath];
    if (rawContent === undefined) return;
    const fileContent = fileContentToString(rawContent);

    if (activeProjectId) {
      savedProjectsStorage
        .updateMeta(activeProjectId, { activeFilePath: selectedPath, updatedAt: Date.now() })
        .then(() => refreshSavedProjects())
        .catch(console.error);
    }

    const baseName = selectedPath.split('/').pop()?.replace(/\.scad$/i, '') || selectedPath;
    const companion = findCompanionPresetJson(selectedPath, updatedFiles);

    setParamDefs([]);
    setActiveFilePath(selectedPath);
    setCode(fileContent);
    setProjectName(baseName);
    setActiveProfile(DESIGN_DEFAULTS_ID);
    setActiveParamValues({});

    if (companion) {
      setParameterSets(companion.parameterSets);
      setCompanionJsonPath(companion.jsonPath);
      showToast(
        `Datei "${selectedPath}" geöffnet (${Object.keys(companion.parameterSets).length} Profile)`
      );
    } else {
      setParameterSets({});
      setCompanionJsonPath('');
      showToast(`Datei "${selectedPath}" geöffnet`);
    }

    handleRender(fileContent, updatedFiles, installedLibraries, selectedPath, {});
    extractParamsForFile(fileContent, updatedFiles, installedLibraries, selectedPath);
  };

  // Reopen any persistently saved project from IndexedDB without re-uploading
  const handleOpenSavedProject = async (projectId: string) => {
    await flushPendingFileSave();

    const loaded = await savedProjectsStorage.getProject(projectId);
    if (!loaded || Object.keys(loaded.files).length === 0) {
      await refreshSavedProjects();
      showToast('Gespeichertes Projekt nicht gefunden');
      return;
    }

    const targetPath =
      loaded.meta.activeFilePath && loaded.files[loaded.meta.activeFilePath] !== undefined
        ? loaded.meta.activeFilePath
        : pickDefaultScadPath(loaded.files);

    if (!targetPath || loaded.files[targetPath] === undefined) {
      showToast('Keine gültige .scad-Datei in diesem Projekt');
      return;
    }

    await savedProjectsStorage.updateMeta(projectId, {
      activeFilePath: targetPath,
      updatedAt: Date.now()
    });
    await refreshSavedProjects();

    const fileContent = fileContentToString(loaded.files[targetPath]);
    const baseName =
      targetPath.split('/').pop()?.replace(/\.scad$/i, '') || loaded.meta.name;
    const companion = findCompanionPresetJson(targetPath, loaded.files);

    setParamDefs([]);
    setActiveProjectId(projectId);
    setProjectFiles(loaded.files);
    setActiveFilePath(targetPath);
    setCode(fileContent);
    setProjectName(baseName);
    setActiveProfile(DESIGN_DEFAULTS_ID);
    setActiveParamValues({});

    if (companion) {
      setParameterSets(companion.parameterSets);
      setCompanionJsonPath(companion.jsonPath);
      showToast(
        `Projekt "${loaded.meta.name}" geöffnet (${loaded.meta.fileCount} Dateien, ${Object.keys(companion.parameterSets).length} Profile)`
      );
    } else {
      setParameterSets({});
      setCompanionJsonPath('');
      showToast(`Projekt "${loaded.meta.name}" geöffnet (${loaded.meta.fileCount} Dateien)`);
    }

    handleRender(fileContent, loaded.files, installedLibraries, targetPath, {});
    extractParamsForFile(fileContent, loaded.files, installedLibraries, targetPath);
  };

  // Permanently delete a saved project from IndexedDB
  const handleDeleteSavedProject = async (projectId: string) => {
    if (fileSaveDebounceRef.current !== null && projectId === activeProjectId) {
      window.clearTimeout(fileSaveDebounceRef.current);
      fileSaveDebounceRef.current = null;
    }
    await savedProjectsStorage.deleteProject(projectId);
    await refreshSavedProjects();

    if (projectId === activeProjectId) {
      setActiveProjectId('');
      setProjectFiles({});
      setActiveFilePath('');
      setCompanionJsonPath('');
      localStorage.removeItem('webscad_active_project_id');
      localStorage.removeItem('webscad_current_filepath');
    }
    showToast('Projekt aus dem Speicher entfernt');
  };

  // Import customizer presets from a JSON file in projectFiles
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
      showToast(`Profile aus ${path} importiert (${Object.keys(loaded).length} Profile)!`);
    } else {
      alert(`Konnte keine gültigen OpenSCAD-Profile in ${path} finden.`);
    }
  };

  // Clear active project from saved projects storage
  const handleClearProjectFiles = async () => {
    if (activeProjectId) {
      await handleDeleteSavedProject(activeProjectId);
      return;
    }
    setProjectFiles({});
    setActiveFilePath('');
    setCompanionJsonPath('');
    localStorage.removeItem('webscad_current_filepath');
    showToast('Projektdateien geleert');
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handleFolderInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(e.target.files);
    }
    e.target.value = '';
  };

  // Keyboard shortcuts (Ctrl+O to open, F6 to render like OpenSCAD)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'o') {
        e.preventDefault();
        fileInputRef.current?.click();
      } else if (e.key === 'F6') {
        e.preventDefault();
        e.stopPropagation();
        if (isWasmReady && !e.repeat) {
          handleRender();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [handleRender, isWasmReady]);

  // Export File Helper
  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Export STL
  const handleExportSTL = () => {
    if (!stlBuffer) {
      alert('Bitte zuerst rendern!');
      return;
    }
    const blob = new Blob([stlBuffer], { type: 'model/stl' });
    downloadBlob(blob, `${projectName}.stl`);
  };

  // Export 3MF
  const handleExport3MF = async () => {
    try {
      setIsRendering(true);
      const res = await openscadService.compile(
        code,
        '3mf',
        'manifold',
        Object.keys(projectFiles).length > 0 ? projectFiles : undefined,
        Object.keys(installedLibraries).length > 0 ? installedLibraries : undefined,
        activeFilePath || undefined,
        Object.keys(activeParamValues).length > 0 ? activeParamValues : undefined
      );
      const blob = new Blob([res.buffer], { type: 'model/3mf' });
      downloadBlob(blob, `${projectName}.3mf`);
    } catch (err: any) {
      alert('3MF Export fehlgeschlagen: ' + err.message);
    } finally {
      setIsRendering(false);
    }
  };

  // Export SCAD Code
  const handleExportSCAD = () => {
    const blob = new Blob([code], { type: 'text/plain' });
    downloadBlob(blob, `${projectName}.scad`);
  };

  // Android Web Share API
  const handleShare = async () => {
    if (!stlBuffer) {
      alert('Bitte zuerst rendern!');
      return;
    }

    try {
      const file = new File([stlBuffer], `${projectName}.stl`, { type: 'model/stl' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `${projectName}.stl`,
          text: 'OpenSCAD 3D Modell exportiert mit WebSCAD'
        });
      } else {
        handleExportSTL();
      }
    } catch {
      handleExportSTL();
    }
  };

  const activeProjectMeta = savedProjects.find((p) => p.id === activeProjectId);
  const projectFileCount = Object.keys(projectFiles).length;
  const renderActiveFileBar = () =>
    projectFileCount > 0 ? (
      <button
        type="button"
        onClick={() => setIsProjectFilesOpen(true)}
        title="Projekt-Dateien öffnen"
        className="w-full h-7 bg-slate-900 hover:bg-slate-800/80 border-b border-slate-800 px-3 flex items-center gap-1.5 text-xs text-slate-300 shrink-0 select-none text-left transition-colors"
      >
        <FileCode className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        <span className="truncate font-mono text-[11px] text-slate-200 font-medium">
          {activeFilePath || `${projectName}.scad`}
        </span>
      </button>
    ) : null;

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
          processFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Hidden file input for opening .scad projects, .zip archives, .stl assets, or .json presets */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".scad,.json,.zip,.stl,.3mf,.svg,.dxf,.off,.amf,.png,application/zip,text/plain"
        multiple
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Hidden folder input */}
      <input
        ref={folderInputRef}
        type="file"
        {...({ webkitdirectory: '', directory: '', multiple: true } as any)}
        onChange={handleFolderInputChange}
        className="hidden"
      />

      {/* Toast Notification */}
      {toastMessage && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-50 bg-slate-900/95 border border-amber-500/50 text-amber-300 px-4 py-2 rounded-2xl shadow-2xl flex items-center gap-2 text-xs backdrop-blur-md animate-fade-in max-w-[90vw]">
          <BookmarkCheck className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="truncate">{toastMessage}</span>
        </div>
      )}

      {/* Drag & Drop Overlay */}
      {isDraggingOver && (
        <div className="absolute inset-0 z-50 bg-slate-950/85 backdrop-blur-sm border-2 border-dashed border-amber-400 flex flex-col items-center justify-center gap-3 p-6 pointer-events-none">
          <UploadCloud className="w-16 h-16 text-amber-400 animate-bounce" />
          <div className="text-lg font-bold text-slate-100">.scad, .stl, .zip oder .json hier ablegen</div>
          <div className="text-xs text-slate-400">
            Wird sofort geöffnet, entpackt und gerendert
          </div>
        </div>
      )}

      {/* Top Header */}
      <Header
        projectName={projectName}
        onProjectNameChange={setProjectName}
        isRendering={isRendering}
        isWasmReady={isWasmReady}
        onRender={() => handleRender()}
        onOpenTemplates={() => setIsTemplatesOpen(true)}
        onOpenFileClick={() => fileInputRef.current?.click()}
        onOpenFolderClick={() => folderInputRef.current?.click()}
        onOpenLibraries={() => setIsLibrariesOpen(true)}
        onExportSTL={handleExportSTL}
        onExport3MF={handleExport3MF}
        onExportSCAD={handleExportSCAD}
        onShare={handleShare}
        toggleConsole={() => setIsConsoleOpen(!isConsoleOpen)}
        hasErrors={hasErrors}
        hasWarnings={hasWarnings}
        durationMs={durationMs}
        projectFilesCount={Object.keys(projectFiles).length}
        onOpenProjectFiles={() => setIsProjectFilesOpen(true)}
        savedProjects={savedProjects}
        activeProjectId={activeProjectId}
        onOpenSavedProject={handleOpenSavedProject}
      />

      {/* Missing Include Banner (Dynamic Auto-Resolver) */}
      {missingInclude && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-3 py-2 flex items-center justify-between gap-2 z-20 text-xs shrink-0 backdrop-blur-md">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="text-slate-200 truncate">
              <span>Fehlende Bibliothek: </span>
              <code className="text-amber-300 font-mono font-bold bg-amber-500/20 px-1 py-0.5 rounded">
                {missingInclude}
              </code>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleDownloadMissingInclude}
              disabled={isResolvingInclude}
              className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg flex items-center gap-1 shadow-sm active:scale-95 transition-all text-[11px]"
            >
              {isResolvingInclude ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Download className="w-3 h-3" />
              )}
              <span>Aus Web laden</span>
            </button>
            <button
              onClick={() => setIsLibrariesOpen(true)}
              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[11px]"
            >
              Verwalten
            </button>
            <button
              onClick={() => setMissingInclude(null)}
              className="p-1 hover:bg-slate-800 text-slate-400 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-h-0 relative overflow-hidden">
        {/* Split View */}
        {viewMode === 'split' && (
          <div
            className={`flex h-full w-full ${
              splitOrientation === 'side-by-side' ? 'flex-row-reverse' : 'flex-col'
            }`}
          >
            <div
              className={`relative min-h-0 min-w-0 border-slate-800 ${
                splitOrientation === 'side-by-side'
                  ? 'w-1/2 h-full border-l'
                  : 'h-[45%] w-full border-b'
              }`}
            >
              <Viewport3D stlBuffer={stlBuffer} isRendering={isRendering} />

              {/* Split Orientation Toggle (Übereinander / Nebeneinander) */}
              {!isRendering && (
                <div
                  role="group"
                  aria-label="Anordnung im geteilten Modus"
                  className="absolute top-3 left-3 z-10 flex items-center gap-1 bg-slate-900/85 backdrop-blur-md p-1 rounded-xl border border-slate-700/70 shadow-lg"
                >
                  <button
                    type="button"
                    aria-pressed={splitOrientation === 'stacked'}
                    onClick={() => setSplitOrientation('stacked')}
                    title="Übereinander (3D oben, Code unten)"
                    className={`px-2 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 transition-all active:scale-95 border ${
                      splitOrientation === 'stacked'
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'text-slate-400 hover:text-slate-200 border-transparent'
                    }`}
                  >
                    <SplitSquareVertical className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Übereinander</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={splitOrientation === 'side-by-side'}
                    onClick={() => setSplitOrientation('side-by-side')}
                    title="Nebeneinander (Code links, 3D rechts)"
                    className={`px-2 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 transition-all active:scale-95 border ${
                      splitOrientation === 'side-by-side'
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'text-slate-400 hover:text-slate-200 border-transparent'
                    }`}
                  >
                    <SplitSquareHorizontal className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Nebeneinander</span>
                  </button>
                </div>
              )}
            </div>
            <div
              className={`relative flex flex-col min-h-0 min-w-0 ${
                splitOrientation === 'side-by-side' ? 'w-1/2 h-full' : 'h-[55%] w-full'
              }`}
            >
              {renderActiveFileBar()}
              <div className="flex-1 min-h-0 relative">
                <CodeEditor code={code} onChange={handleCodeChange} />
              </div>
            </div>
          </div>
        )}

        {/* Fullscreen Code View */}
        {viewMode === 'code' && (
          <div className="h-full w-full flex flex-col min-h-0">
            {renderActiveFileBar()}
            <div className="flex-1 min-h-0 relative">
              <CodeEditor code={code} onChange={handleCodeChange} />
            </div>
          </div>
        )}

        {/* Fullscreen 3D View */}
        {viewMode === '3d' && (
          <div className="h-full w-full">
            <Viewport3D stlBuffer={stlBuffer} isRendering={isRendering} />
          </div>
        )}

        {/* Customizer View */}
        {viewMode === 'customizer' && (
          <div className="h-full w-full">
            <Customizer
              paramDefs={paramDefs}
              isLoadingParams={isLoadingParams}
              projectName={projectName}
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
              parameterSets={parameterSets}
              onParameterSetsChange={handleParameterSetsChange}
              activeProfile={activeProfile}
              onActiveProfileChange={setActiveProfile}
              activeParamValues={activeParamValues}
              onActiveParamValuesChange={handleActiveParamValuesChange}
            />
          </div>
        )}
      </main>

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
      />

      {/* Mobile Bottom Navigation Bar */}
      <nav className="flex items-center justify-around bg-slate-900 border-t border-slate-800 py-1.5 px-2 shrink-0 pb-[max(0.5rem,var(--sab))]">
        <button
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
          onClick={() => setViewMode('customizer')}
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

      {/* Templates / Project Dialog */}
      <TemplatesModal
        isOpen={isTemplatesOpen}
        onClose={() => setIsTemplatesOpen(false)}
        savedProjects={savedProjects}
        activeProjectId={activeProjectId}
        onOpenSavedProject={handleOpenSavedProject}
        onDeleteSavedProject={handleDeleteSavedProject}
        onSelectTemplate={async (tmpl: Template) => {
          await flushPendingFileSave();
          setParamDefs([]);
          setActiveProjectId('');
          setCode(tmpl.code);
          setActiveFilePath('');
          setProjectName(tmpl.name.replace(/\s+/g, ''));
          setProjectFiles({});
          setCompanionJsonPath('');
          setParameterSets({});
          setActiveProfile(DESIGN_DEFAULTS_ID);
          setActiveParamValues({});
          handleRender(tmpl.code, {}, installedLibraries, '', {});
          extractParamsForFile(tmpl.code, {}, installedLibraries, '');
        }}
        onNewProject={async () => {
          await flushPendingFileSave();
          const defaultCode = '// Neues OpenSCAD Modell\n$fn = 40;\n\ncube([20, 20, 20], center = true);\n';
          setParamDefs([]);
          setActiveProjectId('');
          setCode(defaultCode);
          setActiveFilePath('');
          setProjectName('NeuesProjekt');
          setProjectFiles({});
          setCompanionJsonPath('');
          setParameterSets({});
          setActiveProfile(DESIGN_DEFAULTS_ID);
          setActiveParamValues({});
          handleRender(defaultCode, {}, installedLibraries, '', {});
          extractParamsForFile(defaultCode, {}, installedLibraries, '');
        }}
        onOpenFileClick={() => fileInputRef.current?.click()}
        onOpenFolderClick={() => folderInputRef.current?.click()}
        onOpenLibraries={() => setIsLibrariesOpen(true)}
      />

      {/* Dynamic Libraries Manager Dialog */}
      <LibrariesModal
        isOpen={isLibrariesOpen}
        onClose={() => setIsLibrariesOpen(false)}
        onLibrariesChanged={async () => {
          const libs = await refreshLibraries();
          handleRender(code, projectFiles, libs, activeFilePath, activeParamValues);
          extractParamsForFile(code, projectFiles, libs, activeFilePath);
        }}
      />

      {/* Project Files Explorer Dialog */}
      <ProjectFilesModal
        isOpen={isProjectFilesOpen}
        onClose={() => setIsProjectFilesOpen(false)}
        projectFiles={projectFiles}
        activeFilePath={activeFilePath}
        onSelectFile={handleSelectProjectFile}
        onImportPresetFile={handleImportPresetFile}
        onClearProjectFiles={handleClearProjectFiles}
        onOpenFolderClick={() => folderInputRef.current?.click()}
        onOpenFileClick={() => fileInputRef.current?.click()}
        projectTitle={activeProjectMeta?.name}
        onSwitchProject={savedProjects.length > 0 ? () => setIsTemplatesOpen(true) : undefined}
      />
    </div>
  );
}

export default App;
