import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  BookOpen,
  Download,
  Trash2,
  Plus,
  Check,
  Loader2,
  FolderPlus,
  Globe,
  Type,
  Copy,
  Info
} from 'lucide-react';
import {
  libraryStorage,
  fontStorage,
  StoredLibraryFile,
  StoredFontFile
} from '../services/libraryStorage';
import { libraryResolver, KNOWN_LIBRARIES } from '../services/libraryResolver';
import { ProjectFileContent, getFileByteLength } from '../services/projectUtils';
import {
  BUILTIN_FONT_FAMILIES,
  FONT_FILE_ACCEPT,
  formatOpenScadFontSpec,
  isFontFile,
  parseFontMetadata,
  sanitizeFontPath
} from '../services/fontUtils';
import { useI18n } from '../i18n/useI18n';

interface LibrariesModalProps {
  isOpen: boolean;
  initialTab?: 'libraries' | 'fonts';
  projectFiles?: Record<string, ProjectFileContent>;
  onClose: () => void;
  onLibrariesChanged: () => void;
  onFontsChanged: () => void;
}

interface ProjectFontItem {
  path: string;
  family: string;
  style: string;
  altFamily?: string;
  faceCount: number;
  size: number;
}

export const LibrariesModal: React.FC<LibrariesModalProps> = ({
  isOpen,
  initialTab = 'libraries',
  projectFiles,
  onClose,
  onLibrariesChanged,
  onFontsChanged
}) => {
  const { t, tPlural } = useI18n();
  const [activeTab, setActiveTab] = useState<'libraries' | 'fonts'>(initialTab);
  const [libraries, setLibraries] = useState<StoredLibraryFile[]>([]);
  const [fonts, setFonts] = useState<StoredFontFile[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [installingName, setInstallingName] = useState<string | null>(null);
  const [customRepo, setCustomRepo] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const fontFileInputRef = useRef<HTMLInputElement>(null);
  const fontFolderInputRef = useRef<HTMLInputElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  const projectFontItems = useMemo<ProjectFontItem[]>(() => {
    if (!projectFiles) return [];
    const items: ProjectFontItem[] = [];
    for (const [path, content] of Object.entries(projectFiles)) {
      if (!isFontFile(path)) continue;
      if (content instanceof Uint8Array) {
        const meta = parseFontMetadata(content, path, t('fonts.unknownFont'));
        items.push({
          path,
          family: meta.family,
          style: meta.style,
          ...(meta.altFamily ? { altFamily: meta.altFamily } : {}),
          faceCount: meta.faces.length || 1,
          size: content.byteLength
        });
      } else {
        const meta = parseFontMetadata(new Uint8Array(0), path, t('fonts.unknownFont'));
        items.push({
          path,
          family: meta.family,
          style: meta.style,
          faceCount: 1,
          size: getFileByteLength(content)
        });
      }
    }
    items.sort((a, b) => a.path.localeCompare(b.path, undefined, { sensitivity: 'base' }));
    return items;
  }, [projectFiles, t]);

  const loadAll = async () => {
    setIsLoading(true);
    try {
      const [libList, fontList] = await Promise.all([
        libraryStorage.getList(),
        fontStorage.getList()
      ]);
      setLibraries(libList);
      setFonts(fontList);
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setErrorMsg(null);
      setCopiedKey(null);
      loadAll();
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopySpec = async (spec: string, key: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(spec);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = spec;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedKey(key);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey(null);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDeleteLibrary = async (path: string) => {
    await libraryStorage.deleteFile(path);
    await loadAll();
    onLibrariesChanged();
  };

  const handleDeleteFont = async (path: string) => {
    await fontStorage.deleteFont(path);
    await loadAll();
    onFontsChanged();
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
      await loadAll();
      onLibrariesChanged();
    } catch (err: any) {
      setErrorMsg(t('libraries.loadError', { error: err.message }));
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
      await loadAll();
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
    setErrorMsg(null);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const content = await file.text();
        const relPath = file.webkitRelativePath || file.name;
        await libraryStorage.saveFile(relPath, content, 'local');
      }
      await loadAll();
      onLibrariesChanged();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleLocalFontFiles = async (fileList: FileList | null, isFolder: boolean) => {
    if (!fileList || fileList.length === 0) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const files = Array.from(fileList);
      const fontCandidates = files.filter((f) => isFontFile(f.webkitRelativePath || f.name));

      if (fontCandidates.length === 0) {
        setErrorMsg(
          isFolder
            ? t('libraries.fontNoFolderFiles')
            : t('libraries.fontOnlyTrueType')
        );
        return;
      }

      const toSave: Array<{
        path: string;
        content: Uint8Array;
        meta: ReturnType<typeof parseFontMetadata>;
      }> = [];
      const invalidNames: string[] = [];

      for (const file of fontCandidates) {
        const rawPath = file.webkitRelativePath || file.name;
        const cleanPath = sanitizeFontPath(rawPath) || file.name;
        const bytes = new Uint8Array(await file.arrayBuffer());
        const meta = parseFontMetadata(bytes, cleanPath, t('fonts.unknownFont'));
        if (!meta.isValidFont) {
          invalidNames.push(file.name);
          continue;
        }
        toSave.push({ path: cleanPath, content: bytes, meta });
      }

      if (toSave.length > 0) {
        await fontStorage.saveFonts(toSave);
        await loadAll();
        onFontsChanged();
      }

      if (invalidNames.length > 0) {
        setErrorMsg(
          tPlural(invalidNames.length, 'libraries.invalidFontOne', 'libraries.invalidFontOther', {
            names: invalidNames.join(', ')
          })
        );
      } else if (!isFolder && fontCandidates.length < files.length) {
        setErrorMsg(t('libraries.skippedUnsupportedFonts'));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || t('libraries.importFontsError'));
    } finally {
      setIsLoading(false);
    }
  };

  const renderCopySpecPill = (spec: string, key: string) => {
    const isCopied = copiedKey === key;
    return (
      <button
        type="button"
        onClick={() => handleCopySpec(spec, key)}
        title={t('libraries.copyFontSpecTitle', { spec })}
        className={`px-2 py-1 rounded-lg border font-mono text-[10px] flex items-center gap-1 shrink-0 transition-colors active:scale-95 ${
          isCopied
            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
            : 'bg-slate-900 hover:bg-slate-800 text-amber-300 border-slate-700/80'
        }`}
      >
        <span className="max-w-[140px] sm:max-w-[190px] truncate">{spec}</span>
        {isCopied ? (
          <Check className="w-3 h-3 text-emerald-400 shrink-0" />
        ) : (
          <Copy className="w-3 h-3 text-slate-400 shrink-0" />
        )}
      </button>
    );
  };

  if (!isOpen) return null;

  const totalFontCount = fonts.length + projectFontItems.length;

  return (
    <div className="fixed inset-x-0 top-[var(--app-offset-top,0px)] h-[var(--app-height,100dvh)] z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col max-h-full overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2 text-slate-100 font-semibold text-sm">
            {activeTab === 'fonts' ? (
              <Type className="w-4 h-4 text-emerald-400" />
            ) : (
              <BookOpen className="w-4 h-4 text-amber-400" />
            )}
            <span>{t('libraries.title')}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 hover:bg-slate-800 text-slate-400 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="px-4 pt-3 pb-2 border-b border-slate-800/80 shrink-0">
          <div className="grid grid-cols-2 gap-1 bg-slate-950/80 p-1 rounded-xl border border-slate-800">
            <button
              type="button"
              onClick={() => {
                setActiveTab('libraries');
                setErrorMsg(null);
              }}
              className={`h-9 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'libraries'
                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>{t('libraries.tabLibraries')}</span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-300">
                {libraries.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('fonts');
                setErrorMsg(null);
              }}
              className={`h-9 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'fonts'
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Type className="w-3.5 h-3.5 shrink-0" />
              <span>{t('libraries.tabFonts')}</span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-300">
                {totalFontCount}
              </span>
            </button>
          </div>
        </div>

        {/* Hidden File / Folder Inputs */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".scad"
          multiple
          onChange={(e) => {
            handleLocalFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
        <input
          ref={folderInputRef}
          type="file"
          {...({ webkitdirectory: '', directory: '', multiple: true } as any)}
          onChange={(e) => {
            handleLocalFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
        <input
          ref={fontFileInputRef}
          type="file"
          accept={FONT_FILE_ACCEPT}
          multiple
          onChange={(e) => {
            handleLocalFontFiles(e.target.files, false);
            e.target.value = '';
          }}
          className="hidden"
        />
        <input
          ref={fontFolderInputRef}
          type="file"
          {...({ webkitdirectory: '', directory: '', multiple: true } as any)}
          onChange={(e) => {
            handleLocalFontFiles(e.target.files, true);
            e.target.value = '';
          }}
          className="hidden"
        />

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300">
              {errorMsg}
            </div>
          )}

          {activeTab === 'libraries' ? (
            <>
              {/* Quick Import Buttons */}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 h-10 p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/60 flex items-center justify-center gap-2 active:scale-95 transition-transform"
                >
                  <Plus className="w-4 h-4 text-amber-400" />
                  <span>{t('libraries.chooseLocalScad')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  className="flex-1 h-10 p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/60 flex items-center justify-center gap-2 active:scale-95 transition-transform"
                >
                  <FolderPlus className="w-4 h-4 text-cyan-400" />
                  <span>{t('libraries.importFolder')}</span>
                </button>
              </div>

              {/* Popular Community Libraries */}
              <div className="space-y-2">
                <div className="font-semibold text-slate-400 uppercase tracking-wider text-[10px] font-mono">
                  {t('libraries.popularHeading')}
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
                                <span>{t('libraries.installedBadge')}</span>
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate mt-0.5">
                            {t(lib.descriptionKey)}
                          </div>
                        </div>

                        {!isInstalled ? (
                          <button
                            type="button"
                            onClick={() => handleInstallKnown(lib)}
                            disabled={isBusy}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 flex items-center gap-1 shrink-0 font-medium active:scale-95 transition-transform"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                            <span>{t('libraries.download')}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleInstallKnown(lib)}
                            disabled={isBusy}
                            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 text-[11px] shrink-0"
                          >
                            {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : t('libraries.update')}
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
                  {t('libraries.customRepoHeading')}
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Globe className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-500" />
                    <input
                      type="text"
                      placeholder={t('libraries.customRepoPlaceholder')}
                      value={customRepo}
                      onChange={(e) => setCustomRepo(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-8 pr-2 py-1.5 text-slate-200 text-xs focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleInstallCustom}
                    disabled={installingName === 'custom' || !customRepo.trim()}
                    className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 text-slate-950 disabled:text-slate-500 font-bold rounded-xl flex items-center gap-1 shrink-0 transition-colors"
                  >
                    {installingName === 'custom' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>{t('libraries.download')}</span>
                  </button>
                </div>
              </div>

              {/* Installed Libraries List */}
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-400 uppercase tracking-wider text-[10px] font-mono">
                    {t('libraries.installedFilesHeading', { count: libraries.length })}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {t('libraries.offlineStorageHint')}
                  </span>
                </div>

                {libraries.length === 0 ? (
                  <div className="p-4 text-center text-slate-500 italic bg-slate-950/40 rounded-xl">
                    {t('libraries.emptyLibraries')}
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
                          type="button"
                          onClick={() => handleDeleteLibrary(item.path)}
                          title={t('common.delete')}
                          className="p-1 hover:bg-rose-500/20 text-slate-500 hover:text-rose-400 rounded transition-colors shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Font Import Buttons */}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => fontFileInputRef.current?.click()}
                  className="flex-1 h-10 p-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-200 border border-slate-700/60 flex items-center justify-center gap-2 active:scale-95 transition-transform"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4 text-emerald-400" />
                  )}
                  <span>{t('libraries.chooseFontFile')}</span>
                </button>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => fontFolderInputRef.current?.click()}
                  className="flex-1 h-10 p-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-slate-200 border border-slate-700/60 flex items-center justify-center gap-2 active:scale-95 transition-transform"
                >
                  <FolderPlus className="w-4 h-4 text-cyan-400" />
                  <span>{t('libraries.chooseFontFolder')}</span>
                </button>
              </div>

              {/* Compact Usage Hint */}
              <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 text-[11px] text-slate-400 flex items-start gap-2">
                <Info className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p>
                    {t('libraries.fontInfoMainBefore')}{' '}
                    <code className="text-slate-200">.ttf</code>,{' '}
                    <code className="text-slate-200">.otf</code> {t('libraries.fontInfoMainMiddle')}{' '}
                    <code className="text-slate-200">.ttc</code>{' '}
                    {t('libraries.fontInfoMainAfter')}{' '}
                    <code className="text-amber-300">text(..., font = "...")</code>.
                  </p>
                  <p className="text-slate-500">
                    {t('libraries.fontInfoTip')}
                  </p>
                </div>
              </div>

              {/* Global User Fonts */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-400 uppercase tracking-wider text-[10px] font-mono">
                    {t('libraries.userFontsHeading', { count: fonts.length })}
                  </span>
                  <span className="text-[10px] text-slate-500">{t('libraries.globalIndexedDb')}</span>
                </div>

                {fonts.length === 0 ? (
                  <div className="p-4 text-center text-slate-500 italic bg-slate-950/40 rounded-xl">
                    {t('libraries.emptyFonts')}
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-52 overflow-y-auto">
                    {fonts.map((item) => {
                      const spec = formatOpenScadFontSpec(item.family, item.style);
                      return (
                        <div
                          key={item.path}
                          className="p-2.5 bg-slate-950/60 rounded-xl border border-slate-800 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-slate-200 truncate">
                                {item.family}
                              </span>
                              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                {item.style}
                              </span>
                              {item.altFamily && (
                                <span
                                  title={t('libraries.altFamilyTitle')}
                                  className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-800 text-slate-300"
                                >
                                  {item.altFamily}
                                </span>
                              )}
                              {item.faceCount && item.faceCount > 1 && (
                                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-cyan-500/15 text-cyan-300">
                                  {t('libraries.faceCount', { count: item.faceCount })}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono truncate mt-0.5">
                              {item.path} • {(item.size / 1024).toFixed(1)} KB
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {renderCopySpecPill(spec, `user:${item.path}`)}
                            <button
                              type="button"
                              onClick={() => handleDeleteFont(item.path)}
                              title={t('libraries.deleteFontTitle')}
                              className="p-1.5 hover:bg-rose-500/20 text-slate-500 hover:text-rose-400 rounded-lg transition-colors shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Project-Local Fonts */}
              {projectFontItems.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-400 uppercase tracking-wider text-[10px] font-mono">
                      {t('libraries.projectFontsHeading', { count: projectFontItems.length })}
                    </span>
                    <span className="text-[10px] text-cyan-400">{t('libraries.autoActive')}</span>
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {projectFontItems.map((item) => {
                      const spec = formatOpenScadFontSpec(item.family, item.style);
                      return (
                        <div
                          key={item.path}
                          className="p-2.5 bg-slate-950/60 rounded-xl border border-slate-800 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-slate-200 truncate">
                                {item.family}
                              </span>
                              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                                {item.style}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono truncate mt-0.5">
                              {item.path} • {(item.size / 1024).toFixed(1)} KB
                            </div>
                          </div>
                          {renderCopySpecPill(spec, `proj:${item.path}`)}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Built-in Fallback Fonts */}
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <div className="font-semibold text-slate-400 uppercase tracking-wider text-[10px] font-mono">
                  {t('libraries.builtinFontsHeading')}
                </div>
                {BUILTIN_FONT_FAMILIES.map((builtin) => (
                  <div
                    key={builtin.family}
                    className="p-2.5 bg-slate-950/40 rounded-xl border border-slate-800/80 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-200">{builtin.family}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        {builtin.styles.join(' • ')} {t('libraries.defaultFallback')}
                      </div>
                    </div>
                    {renderCopySpecPill(builtin.family, `builtin:${builtin.family}`)}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
