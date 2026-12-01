import React, { useState, useEffect, useRef } from 'react';
import { X, BookOpen, Download, Trash2, Plus, Check, Loader2, FolderPlus, Globe } from 'lucide-react';
import { libraryStorage, StoredLibraryFile } from '../services/libraryStorage';
import { libraryResolver, KNOWN_LIBRARIES } from '../services/libraryResolver';

interface LibrariesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLibrariesChanged: () => void;
}

export const LibrariesModal: React.FC<LibrariesModalProps> = ({
  isOpen,
  onClose,
  onLibrariesChanged
}) => {
  const [libraries, setLibraries] = useState<StoredLibraryFile[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [installingName, setInstallingName] = useState<string | null>(null);
  const [customRepo, setCustomRepo] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const loadList = async () => {
    setIsLoading(true);
    try {
      const list = await libraryStorage.getList();
      setLibraries(list);
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadList();
      setErrorMsg(null);
    }
  }, [isOpen]);

  const handleDelete = async (path: string) => {
    await libraryStorage.deleteFile(path);
    await loadList();
    onLibrariesChanged();
  };

  const saveFetchedTree = async (
    files: Array<{ localPath: string; content: string; source: string }>
  ) => {
    const bySource = new Map<string, Record<string, string>>();
    for (const f of files) {
      let bucket = bySource.get(f.source);
      if (!bucket) {
        bucket = {};
        bySource.set(f.source, bucket);
      }
      bucket[f.localPath] = f.content;
    }
    for (const [source, filesMap] of bySource.entries()) {
      await libraryStorage.saveFiles(filesMap, source);
    }
  };

  const handleInstallKnown = async (lib: (typeof KNOWN_LIBRARIES)[0]) => {
    setInstallingName(lib.matchPrefix);
    setErrorMsg(null);
    try {
      const entryPath =
        lib.matchPrefix === 'Chamfers-for-OpenSCAD'
          ? 'Chamfers-for-OpenSCAD/Chamfer.scad'
          : lib.matchPrefix === 'BOSL2'
          ? 'BOSL2/std.scad'
          : lib.matchPrefix === 'round-anything'
          ? 'round-anything/polyround.scad'
          : `${lib.matchPrefix}/${lib.matchPrefix}.scad`;

      const fetched = await libraryResolver.fetchIncludeTree(entryPath);
      await saveFetchedTree(fetched);
      await loadList();
      onLibrariesChanged();
    } catch (err: any) {
      setErrorMsg(`Fehler beim Laden: ${err.message}`);
    } finally {
      setInstallingName(null);
    }
  };

  const handleInstallCustom = async () => {
    if (!customRepo.trim()) return;
    setInstallingName('custom');
    setErrorMsg(null);
    try {
      const path = customRepo.trim().replace(/^https?:\/\/github\.com\//, '');
      const fetched = await libraryResolver.fetchIncludeTree(path);
      await saveFetchedTree(fetched);
      setCustomRepo('');
      await loadList();
      onLibrariesChanged();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setInstallingName(null);
    }
  };

  const handleLocalFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsLoading(true);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const content = await file.text();
        const relPath = file.webkitRelativePath || file.name;
        await libraryStorage.saveFile(relPath, content, 'local');
      }
      await loadList();
      onLibrariesChanged();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-x-0 top-[var(--app-offset-top,0px)] h-[var(--app-height,100dvh)] z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col max-h-full overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <div className="flex items-center gap-2 text-slate-100 font-semibold text-sm">
            <BookOpen className="w-4 h-4 text-amber-400" />
            <span>Bibliotheken & Module (Dynamisch)</span>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-slate-800 text-slate-400 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Hidden File / Folder Inputs */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".scad"
          multiple
          onChange={(e) => handleLocalFiles(e.target.files)}
          className="hidden"
        />
        <input
          ref={folderInputRef}
          type="file"
          {...({ webkitdirectory: '', directory: '', multiple: true } as any)}
          onChange={(e) => handleLocalFiles(e.target.files)}
          className="hidden"
        />

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300">
              {errorMsg}
            </div>
          )}

          {/* Quick Import Buttons */}
          <div className="flex gap-2">
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/60 flex items-center justify-center gap-2 active:scale-95 transition-transform"
            >
              <Plus className="w-4 h-4 text-amber-400" />
              <span>Lokale .scad wählen</span>
            </button>
            <button
              onClick={() => folderInputRef.current?.click()}
              className="flex-1 p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/60 flex items-center justify-center gap-2 active:scale-95 transition-transform"
            >
              <FolderPlus className="w-4 h-4 text-cyan-400" />
              <span>Ordner importieren</span>
            </button>
          </div>

          {/* Popular Community Libraries */}
          <div className="space-y-2">
            <div className="font-semibold text-slate-400 uppercase tracking-wider text-[10px] font-mono">
              Beliebte Community-Bibliotheken (1-Klick)
            </div>
            <div className="grid grid-cols-1 gap-2">
              {KNOWN_LIBRARIES.map((lib) => {
                const isInstalled = libraries.some((l) =>
                  l.path.toLowerCase().startsWith(lib.matchPrefix.toLowerCase())
                );
                const isBusy = installingName === lib.matchPrefix;

                return (
                  <div
                    key={lib.matchPrefix}
                    className="p-3 bg-slate-950/60 rounded-xl border border-slate-800 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-200 flex items-center gap-2">
                        <span>{lib.matchPrefix}</span>
                        {isInstalled && (
                          <span className="text-[10px] bg-emerald-500/15 text-emerald-400 px-1.5 py-0.5 rounded flex items-center gap-1">
                            <Check className="w-3 h-3" />
                            <span>Installiert</span>
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">
                        {lib.description}
                      </div>
                    </div>

                    {!isInstalled ? (
                      <button
                        onClick={() => handleInstallKnown(lib)}
                        disabled={isBusy}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 flex items-center gap-1 shrink-0 font-medium active:scale-95 transition-transform"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        <span>Laden</span>
                      </button>
                    ) : (
                      <button
                        onClick={() => handleInstallKnown(lib)}
                        disabled={isBusy}
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 text-[11px] shrink-0"
                      >
                        {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Aktualisieren'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Custom GitHub Repo Input */}
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-400 uppercase tracking-wider text-[10px] font-mono">
              Beliebiges GitHub Repository nachladen
            </div>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Globe className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-500" />
                <input
                  type="text"
                  placeholder="z. B. SebiTimeWaster/Chamfers-for-OpenSCAD/Chamfer.scad"
                  value={customRepo}
                  onChange={(e) => setCustomRepo(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-8 pr-2 py-1.5 text-slate-200 text-xs focus:outline-none focus:border-amber-500"
                />
              </div>
              <button
                onClick={handleInstallCustom}
                disabled={installingName === 'custom' || !customRepo.trim()}
                className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 text-slate-950 disabled:text-slate-500 font-bold rounded-xl flex items-center gap-1 shrink-0 transition-colors"
              >
                {installingName === 'custom' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>Laden</span>
              </button>
            </div>
          </div>

          {/* Installed Libraries List */}
          <div className="space-y-2 pt-2 border-t border-slate-800">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-400 uppercase tracking-wider text-[10px] font-mono">
                Installierte Dateien ({libraries.length})
              </span>
              <span className="text-[10px] text-slate-500">
                Im Offline-Speicher (IndexedDB)
              </span>
            </div>

            {libraries.length === 0 ? (
              <div className="p-4 text-center text-slate-500 italic bg-slate-950/40 rounded-xl">
                Noch keine Bibliotheken hinterlegt.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {libraries.map((item) => (
                  <div
                    key={item.path}
                    className="p-2 bg-slate-950/50 rounded-lg border border-slate-800/80 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-slate-300 truncate">{item.path}</div>
                      <div className="text-[10px] text-slate-500">
                        {(item.size / 1024).toFixed(1)} KB • {item.source}
                      </div>
                    </div>
                    <button
                      onClick={() => handleDelete(item.path)}
                      title="Löschen"
                      className="p-1 hover:bg-rose-500/20 text-slate-500 hover:text-rose-400 rounded transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
