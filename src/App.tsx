import React, { useState, useEffect, useCallback, useRef } from 'react';
import JSZip from 'jszip';
import { Viewport3D } from './components/Viewport3D';
import { CodeEditor } from './components/CodeEditor';
import { Customizer } from './components/Customizer';
import { Header } from './components/Header';
import { ConsoleDrawer } from './components/ConsoleDrawer';
import { TemplatesModal } from './components/TemplatesModal';
import { LibrariesModal } from './components/LibrariesModal';
import { TEMPLATES, Template } from './data/templates';
import { openscadService } from './services/openscad';
import { libraryStorage } from './services/libraryStorage';
import { libraryResolver } from './services/libraryResolver';
import { Code2, Box, SplitSquareVertical, Sliders, UploadCloud, AlertCircle, Download, X, Loader2 } from 'lucide-react';

type ViewMode = 'split' | 'code' | '3d' | 'customizer';

export function App() {
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [projectName, setProjectName] = useState('MeineBox');
  const [code, setCode] = useState(TEMPLATES[0].code);
  const [projectFiles, setProjectFiles] = useState<Record<string, string>>({});
  const [installedLibraries, setInstalledLibraries] = useState<Record<string, string>>({});
  const [stlBuffer, setStlBuffer] = useState<ArrayBuffer | null>(null);

  const [isWasmReady, setIsWasmReady] = useState(openscadService.ready);
  const [isRendering, setIsRendering] = useState(false);
  const [stdout, setStdout] = useState('');
  const [stderr, setStderr] = useState('');
  const [durationMs, setDurationMs] = useState<number | undefined>(undefined);
  const [isConsoleOpen, setIsConsoleOpen] = useState(false);
  const [isTemplatesOpen, setIsTemplatesOpen] = useState(false);
  const [isLibrariesOpen, setIsLibrariesOpen] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // Missing Include notification state
  const [missingInclude, setMissingInclude] = useState<string | null>(null);
  const [isResolvingInclude, setIsResolvingInclude] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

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

  useEffect(() => {
    refreshLibraries();
  }, [refreshLibraries]);

  // Load saved state from LocalStorage
  useEffect(() => {
    try {
      const savedCode =
        localStorage.getItem('webscad_current_code') ||
        localStorage.getItem('scadpocket_current_code');
      const savedName =
        localStorage.getItem('webscad_current_name') ||
        localStorage.getItem('scadpocket_current_name');
      if (savedCode) setCode(savedCode);
      if (savedName) setProjectName(savedName);
    } catch {}
  }, []);

  // Save state to LocalStorage
  useEffect(() => {
    try {
      localStorage.setItem('webscad_current_code', code);
      localStorage.setItem('webscad_current_name', projectName);
    } catch {}
  }, [code, projectName]);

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

  // Main Render Routine
  const handleRender = useCallback(
    async (
      codeToRender: string = code,
      filesToPass: Record<string, string> = projectFiles,
      libsToPass: Record<string, string> = installedLibraries
    ) => {
      if (isRendering) return;
      setIsRendering(true);
      setStderr('');

      try {
        const result = await openscadService.compile(
          codeToRender,
          'stl',
          'manifold',
          Object.keys(filesToPass).length > 0 ? filesToPass : undefined,
          Object.keys(libsToPass).length > 0 ? libsToPass : undefined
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
        setIsRendering(false);
      }
    },
    [code, projectFiles, installedLibraries, isRendering]
  );

  const hasErrors = Boolean(
    stderr &&
      (/^(ERROR|syntax error|parse error)/im.test(stderr) || stderr.includes('exited with code'))
  );
  const hasWarnings = Boolean(stderr && /^WARNING:/im.test(stderr));

  // Auto-render once WASM is ready
  const initialRenderDone = useRef(false);
  useEffect(() => {
    if (isWasmReady && !initialRenderDone.current) {
      initialRenderDone.current = true;
      handleRender();
    }
  }, [isWasmReady, handleRender]);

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

      // Re-render immediately with newly acquired library!
      handleRender(code, projectFiles, updatedLibs);
    } catch (err: any) {
      alert(`Fehler beim Laden der Bibliothek: ${err.message}`);
    } finally {
      setIsResolvingInclude(false);
    }
  };

  // Process selected or dropped files (supports .scad, .zip, multi-files, and folders)
  const processFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    // 1. Check for ZIP archive (e.g. from Google Drive or local backup)
    const zipFile = files.find((f) => f.name.endsWith('.zip'));
    if (zipFile) {
      try {
        const zip = await JSZip.loadAsync(zipFile);
        const newFilesMap: Record<string, string> = {};
        let mainContent = '';
        let detectedName = zipFile.name.replace(/\.zip$/i, '');

        for (const [relPath, zipEntry] of Object.entries(zip.files)) {
          if (!zipEntry.dir) {
            // Read supported files (.scad, .stl, .svg, .txt, .json)
            if (/\.(scad|stl|svg|txt|json)$/i.test(relPath)) {
              const text = await zipEntry.async('string');
              newFilesMap[relPath] = text;

              if (relPath.endsWith('.scad')) {
                // Find main file: prefer main.scad or file matching zip name, or first top-level .scad
                if (
                  !mainContent ||
                  relPath.toLowerCase().endsWith('main.scad') ||
                  (!relPath.includes('/') && !mainContent.includes('main.scad'))
                ) {
                  mainContent = text;
                  const basename = relPath.split('/').pop()?.replace(/\.scad$/i, '') || detectedName;
                  detectedName = basename;
                }
              }
            }
          }
        }

        if (mainContent) {
          setCode(mainContent);
          setProjectName(detectedName);
          setProjectFiles(newFilesMap);
          handleRender(mainContent, newFilesMap, installedLibraries);
          return;
        }
      } catch (err: any) {
        alert(`ZIP-Datei konnte nicht entpackt werden: ${err.message}`);
        return;
      }
    }

    // 2. Multi-file or Folder upload
    const newFilesMap: Record<string, string> = {};
    let mainFile: File | undefined = undefined;

    for (const f of files) {
      try {
        const content = await f.text();
        // Extract clean relative path if webkitRelativePath exists
        let relPath = f.webkitRelativePath || f.name;
        if (f.webkitRelativePath && f.webkitRelativePath.includes('/')) {
          // Strip top-level directory name
          relPath = f.webkitRelativePath.substring(f.webkitRelativePath.indexOf('/') + 1);
        }
        newFilesMap[relPath] = content;

        if (relPath.endsWith('.scad')) {
          if (!mainFile || relPath.toLowerCase().endsWith('main.scad')) {
            mainFile = f;
          }
        }
      } catch (e) {
        console.error('Error reading file:', f.name, e);
      }
    }

    if (!mainFile) mainFile = files[0];
    const mainRelPath = mainFile.webkitRelativePath
      ? mainFile.webkitRelativePath.substring(mainFile.webkitRelativePath.indexOf('/') + 1)
      : mainFile.name;

    const mainContent = newFilesMap[mainRelPath] || (await mainFile.text());
    const baseName = mainFile.name.replace(/\.scad$/i, '');

    setCode(mainContent);
    setProjectName(baseName);
    setProjectFiles(newFilesMap);

    handleRender(mainContent, newFilesMap, installedLibraries);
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

  // Keyboard shortcut (Ctrl+O)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'o') {
        e.preventDefault();
        fileInputRef.current?.click();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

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
        Object.keys(installedLibraries).length > 0 ? installedLibraries : undefined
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
    } catch (err) {
      handleExportSTL();
    }
  };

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
      {/* Hidden file input for opening .scad projects or .zip archives (Google Drive friendly) */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".scad,.zip,application/zip,text/plain"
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

      {/* Drag & Drop Overlay */}
      {isDraggingOver && (
        <div className="absolute inset-0 z-50 bg-slate-950/85 backdrop-blur-sm border-2 border-dashed border-amber-400 flex flex-col items-center justify-center gap-3 p-6 pointer-events-none">
          <UploadCloud className="w-16 h-16 text-amber-400 animate-bounce" />
          <div className="text-lg font-bold text-slate-100">.scad oder .zip hier ablegen</div>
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
          <div className="flex flex-col h-full w-full">
            <div className="h-[45%] w-full relative border-b border-slate-800">
              <Viewport3D stlBuffer={stlBuffer} isRendering={isRendering} />
            </div>
            <div className="h-[55%] w-full relative">
              <CodeEditor code={code} onChange={setCode} />
            </div>
          </div>
        )}

        {/* Fullscreen Code View */}
        {viewMode === 'code' && (
          <div className="h-full w-full">
            <CodeEditor code={code} onChange={setCode} />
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
              code={code}
              onCodeChange={setCode}
              onRender={() => handleRender()}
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
          onClick={() => setViewMode('split')}
          className={`flex flex-col items-center gap-1 py-1 px-3 rounded-xl transition-all ${
            viewMode === 'split'
              ? 'text-amber-400 font-semibold bg-amber-500/10'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <SplitSquareVertical className="w-4 h-4" />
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
        onSelectTemplate={(tmpl: Template) => {
          setCode(tmpl.code);
          setProjectName(tmpl.name.replace(/\s+/g, ''));
          setProjectFiles({});
          handleRender(tmpl.code, {});
        }}
        onNewProject={() => {
          const defaultCode = '// Neues OpenSCAD Modell\n$fn = 40;\n\ncube([20, 20, 20], center = true);\n';
          setCode(defaultCode);
          setProjectName('NeuesProjekt');
          setProjectFiles({});
          handleRender(defaultCode, {});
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
          handleRender(code, projectFiles, libs);
        }}
      />
    </div>
  );
}

export default App;
