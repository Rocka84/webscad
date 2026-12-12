import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Cloud,
  AlertTriangle,
  HelpCircle,
  LogIn,
  LogOut,
  Folder,
  FolderPlus,
  CheckCircle2,
  RefreshCw,
  ChevronRight,
  ChevronDown,
  Copy,
  Check,
  Loader2
} from 'lucide-react';
import {
  DriveAuthState,
  DriveFolderItem,
  GoogleDriveConfig,
  checkOAuthOriginCompatibility,
  googleDriveClient
} from '../services/googleDrive';
import { t as translate } from '../i18n';
import { useI18n } from '../i18n/useI18n';

interface DriveSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  driveConfig: GoogleDriveConfig;
  driveAuth: DriveAuthState;
  onConfigUpdated: (nextConfig: GoogleDriveConfig) => void;
  onAuthChanged: (nextAuth: DriveAuthState) => Promise<void> | void;
}

interface BreadcrumbEntry {
  id: string;
  name: string;
}

export const DriveSettingsModal: React.FC<DriveSettingsModalProps> = ({
  isOpen,
  onClose,
  driveConfig,
  driveAuth,
  onConfigUpdated,
  onAuthChanged
}) => {
  const { t } = useI18n();
  const hasEnvDefaultClientId = googleDriveClient.hasDefaultClientId();
  const hasEnvDefaultApiKey = googleDriveClient.hasDefaultApiKey();
  const [clientIdInput, setClientIdInput] = useState(driveConfig.clientId);
  const [apiKeyInput, setApiKeyInput] = useState(driveConfig.apiKey || '');
  const [autoSyncInput, setAutoSyncInput] = useState(driveConfig.autoSync);
  const [showSetupHelp, setShowSetupHelp] = useState(!driveConfig.clientId && !hasEnvDefaultClientId);
  const [copiedTailscale, setCopiedTailscale] = useState(false);

  const hasEffectiveClientId = Boolean(clientIdInput.trim() || hasEnvDefaultClientId);
  const hasKnownAccount = Boolean(!driveAuth.isSignedIn && driveConfig.lastUserEmail);

  const [isConnecting, setIsConnecting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [gisLoadState, setGisLoadState] = useState<'ready' | 'loading' | 'error'>(() =>
    googleDriveClient.isGisLoaded() ? 'ready' : 'loading'
  );
  const [gisLoadError, setGisLoadError] = useState<string | null>(null);
  const [showPopupHint, setShowPopupHint] = useState(false);

  // Drive Folder Browser state
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbEntry[]>([
    { id: 'root', name: 'root' }
  ]);
  const [folders, setFolders] = useState<DriveFolderItem[]>([]);
  const [isLoadingFolders, setIsLoadingFolders] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);

  const [showNewFolderForm, setShowNewFolderForm] = useState(false);
  const [newFolderName, setNewFolderName] = useState('WebSCAD');
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);

  const originCheck = checkOAuthOriginCompatibility();
  const currentParent = breadcrumbs[breadcrumbs.length - 1] || { id: 'root', name: 'root' };

  const loadFoldersFor = useCallback(async (parentId: string) => {
    setIsLoadingFolders(true);
    setFolderError(null);
    try {
      const rows = await googleDriveClient.listFolders(parentId);
      setFolders(rows);
    } catch (err: unknown) {
      setFolderError(err instanceof Error ? err.message : translate('drive.loadFoldersError'));
    } finally {
      setIsLoadingFolders(false);
    }
  }, []);

  const startGisPreload = useCallback((isCancelled?: () => boolean) => {
    if (googleDriveClient.isGisLoaded()) {
      setGisLoadState('ready');
      setGisLoadError(null);
      return;
    }

    setGisLoadState('loading');
    setGisLoadError(null);
    googleDriveClient
      .preloadGis()
      .then(() => {
        if (!isCancelled?.()) {
          setGisLoadState('ready');
          setGisLoadError(null);
        }
      })
      .catch((err: unknown) => {
        if (!isCancelled?.()) {
          setGisLoadState('error');
          setGisLoadError(
            err instanceof Error ? err.message : translate('drive.gisLoadError')
          );
        }
      });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setClientIdInput(driveConfig.clientId);
    setApiKeyInput(driveConfig.apiKey || '');
    setAutoSyncInput(driveConfig.autoSync);
    setAuthError(null);
    setFolderError(null);
    if (driveAuth.isSignedIn) {
      loadFoldersFor(currentParent.id);
    }
  }, [isOpen, driveConfig.clientId, driveConfig.apiKey, driveConfig.autoSync, driveAuth.isSignedIn]);

  useEffect(() => {
    if (!isOpen) {
      googleDriveClient.cancelSignIn();
      setIsConnecting(false);
      setShowPopupHint(false);
      return;
    }
    if (driveAuth.isSignedIn || !originCheck.compatible) return;

    let cancelled = false;
    startGisPreload(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [isOpen, driveAuth.isSignedIn, originCheck.compatible, startGisPreload]);

  useEffect(() => {
    if (!isConnecting) {
      setShowPopupHint(false);
      return;
    }
    const timer = window.setTimeout(() => setShowPopupHint(true), 4000);
    return () => window.clearTimeout(timer);
  }, [isConnecting]);

  if (!isOpen) return null;

  const handleRetryGisPreload = () => {
    setAuthError(null);
    startGisPreload();
  };

  const handleCancelSignIn = () => {
    googleDriveClient.cancelSignIn();
  };

  const handleSaveClientId = () => {
    const prevEffective = googleDriveClient.getEffectiveClientId();
    const next = googleDriveClient.saveConfig({
      clientId: clientIdInput.trim(),
      autoSync: autoSyncInput
    });
    setClientIdInput(next.clientId);
    onConfigUpdated(next);
    if (googleDriveClient.getEffectiveClientId(next) !== prevEffective) {
      void onAuthChanged(googleDriveClient.getAuthState());
    }
  };

  const handleSaveApiKey = () => {
    const next = googleDriveClient.saveConfig({
      apiKey: apiKeyInput.trim(),
      autoSync: autoSyncInput
    });
    setApiKeyInput(next.apiKey || '');
    onConfigUpdated(next);
  };

  const handleSignIn = async (forceAccountPicker = false) => {
    setAuthError(null);
    setIsConnecting(true);
    try {
      const updated = googleDriveClient.saveConfig({
        clientId: clientIdInput.trim(),
        apiKey: apiKeyInput.trim(),
        autoSync: autoSyncInput
      });
      onConfigUpdated(updated);
      setClientIdInput(updated.clientId);
      setApiKeyInput(updated.apiKey || '');
      await googleDriveClient.signIn({ interactive: true, forceAccountPicker });
      let latestConfig = googleDriveClient.getConfig();
      if (!latestConfig.rootFolderId) {
        try {
          const existing = await googleDriveClient.findFolderByName('root', 'WebSCAD');
          if (existing) {
            handleSelectRootFolder({ id: existing.id, name: existing.name });
            latestConfig = googleDriveClient.getConfig();
          }
        } catch {
          // Non-fatal: user can pick or create root folder manually below
        }
      }
      onConfigUpdated(latestConfig);
      const nextAuth = googleDriveClient.getAuthState();
      await onAuthChanged(nextAuth);
      setBreadcrumbs([{ id: 'root', name: 'root' }]);
      await loadFoldersFor('root');
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : t('drive.signInError'));
    } finally {
      setIsConnecting(false);
    }
  };

  const handleSignOut = async () => {
    googleDriveClient.signOut();
    onConfigUpdated(googleDriveClient.getConfig());
    setFolders([]);
    await onAuthChanged(googleDriveClient.getAuthState());
  };

  const handleSelectRootFolder = (folder: { id: string; name: string }) => {
    const next = googleDriveClient.saveConfig({
      rootFolderId: folder.id,
      rootFolderName: folder.name,
      autoSync: autoSyncInput
    });
    onConfigUpdated(next);
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFolderName.trim();
    if (!clean) return;
    setIsCreatingFolder(true);
    setFolderError(null);
    try {
      const created = await googleDriveClient.createFolder(clean, currentParent.id);
      handleSelectRootFolder({ id: created.id, name: created.name });
      setShowNewFolderForm(false);
      await loadFoldersFor(currentParent.id);
    } catch (err: unknown) {
      setFolderError(err instanceof Error ? err.message : t('drive.createFolderError'));
    } finally {
      setIsCreatingFolder(false);
    }
  };

  const handleAutoSyncToggle = (checked: boolean) => {
    setAutoSyncInput(checked);
    const next = googleDriveClient.saveConfig({ autoSync: checked });
    onConfigUpdated(next);
  };

  return (
    <div className="fixed inset-x-0 top-[var(--app-offset-top,0px)] h-[var(--app-height,100dvh)] z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-sm">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col max-h-full overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2 text-slate-100 font-semibold text-sm">
            <Cloud className="w-4 h-4 text-cyan-400" />
            <span>{t('drive.title')}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 hover:bg-slate-800 text-slate-400 rounded-lg flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {/* Origin Compatibility Check */}
          {!originCheck.compatible && (
            <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 space-y-2">
              <div className="flex items-start gap-2 font-semibold">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>{t('drive.httpsRequired')}</span>
              </div>
              <p className="text-[11px] text-amber-200/90 leading-relaxed">
                {originCheck.reason}
              </p>
              <div className="flex items-center gap-2 bg-slate-950/80 border border-amber-500/30 rounded-lg px-2.5 py-1.5 font-mono text-[11px]">
                <code className="flex-1 truncate text-cyan-300">tailscale serve --bg 4173</code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText('tailscale serve --bg 4173');
                    setCopiedTailscale(true);
                    setTimeout(() => setCopiedTailscale(false), 2000);
                  }}
                  className="text-slate-300 hover:text-amber-300 p-1 shrink-0"
                  title={t('drive.copyCommandTitle')}
                >
                  {copiedTailscale ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
          )}

          {/* OAuth Client ID */}
          <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="font-semibold text-slate-200">
                {t('drive.clientIdLabel')}
              </label>
              <button
                type="button"
                onClick={() => setShowSetupHelp((prev) => !prev)}
                className="text-[11px] text-cyan-300 hover:text-cyan-200 flex items-center gap-1"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>{showSetupHelp ? t('drive.hideHelp') : t('drive.showHelp')}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={clientIdInput}
                onChange={(e) => setClientIdInput(e.target.value)}
                onBlur={handleSaveClientId}
                placeholder={
                  hasEnvDefaultClientId
                    ? t('drive.clientIdPlaceholderEnv')
                    : t('drive.clientIdPlaceholderNoEnv')
                }
                className="flex-1 min-w-0 h-9 bg-slate-900 border border-slate-700 focus:border-cyan-400 rounded-xl px-3 font-mono text-[11px] text-slate-100 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSaveClientId}
                className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium shrink-0"
              >
                {t('common.save')}
              </button>
            </div>

            {hasEnvDefaultClientId && (
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {clientIdInput.trim()
                  ? t('drive.customClientIdActive')
                  : t('drive.defaultClientIdHint')}
              </p>
            )}

            {showSetupHelp && (
              <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 text-[11px] text-slate-300 space-y-1.5 leading-relaxed">
                <div className="font-semibold text-cyan-300">
                  {t('drive.guideTitle')}
                </div>
                <ol className="list-decimal list-inside space-y-1 text-slate-400">
                  <li>
                    {t('drive.guideStep1Before')}{' '}
                    <span className="text-slate-200 font-medium">Google Drive API</span>
                    {t('drive.guideStep1After')}
                  </li>
                  <li>
                    {t('drive.guideStep2A')}{' '}
                    <span className="text-slate-200">{t('drive.guideStep2External')}</span>{' '}
                    {t('drive.guideStep2B')}{' '}
                    <span className="text-slate-200">{t('drive.guideStep2Testing')}</span>
                    {t('drive.guideStep2C')}{' '}
                    <span className="text-slate-200">{t('drive.guideStep2TestUser')}</span>{' '}
                    {t('drive.guideStep2D')}
                  </li>
                  <li>
                    {t('drive.guideStep3Before')}{' '}
                    <em>{t('drive.guideStep3Credentials')}</em>{' '}
                    {t('drive.guideStep3Middle')}{' '}
                    <span className="text-slate-200">{t('drive.guideStep3ClientType')}</span>
                    {t('drive.guideStep3After')}
                  </li>
                  <li>
                    {t('drive.guideStep4Before')}{' '}
                    <em>{t('drive.guideStep4Origins')}</em>{' '}
                    {t('drive.guideStep4Middle')}{' '}
                    <code className="text-amber-300 bg-slate-950 px-1 py-0.5 rounded">
                      {originCheck.compatible ? originCheck.origin : 'https://<host>.ts.net'}
                    </code>
                  </li>
                  <li>
                    <span className="text-slate-200 font-medium">{t('drive.guideStep5Bold')}</span>{' '}
                    {t('drive.guideStep5A')} <em>{t('drive.guideStep3Credentials')}</em>{' '}
                    {t('drive.guideStep5B')}{' '}
                    <span className="text-slate-200">{t('drive.guideStep5ApiKey')}</span>
                    {t('drive.guideStep5C')}{' '}
                    <span className="text-slate-200">Google Drive API</span>
                    {t('drive.guideStep5D')}{' '}
                    <code className="text-amber-300 bg-slate-950 px-1 py-0.5 rounded">VITE_GOOGLE_API_KEY</code>
                    {t('drive.guideStep5E')}
                  </li>
                </ol>
              </div>
            )}
          </div>

          {/* Optional API Key for login-free public Drive share links */}
          <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
            <label className="block font-semibold text-slate-200">
              {t('drive.apiKeyLabel')}{' '}
              <span className="text-slate-500 font-normal">{t('drive.apiKeyOptional')}</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                onBlur={handleSaveApiKey}
                placeholder={
                  hasEnvDefaultApiKey
                    ? t('drive.apiKeyPlaceholderEnv')
                    : t('drive.apiKeyPlaceholderNoEnv')
                }
                className="flex-1 min-w-0 h-9 bg-slate-900 border border-slate-700 focus:border-cyan-400 rounded-xl px-3 font-mono text-[11px] text-slate-100 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSaveApiKey}
                className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium shrink-0"
              >
                {t('common.save')}
              </button>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {hasEnvDefaultApiKey
                ? apiKeyInput.trim()
                  ? t('drive.customApiKeyActive')
                  : t('drive.defaultApiKeyHint')
                : t('drive.noEnvApiKeyHint')}
            </p>
          </div>

          {/* Account Sign In / Status */}
          <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-slate-200">{t('drive.accountConnection')}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {driveAuth.isSignedIn
                    ? `${driveAuth.user?.displayName || t('drive.connectedFallback')} (${driveAuth.user?.email || ''})`
                    : hasKnownAccount
                    ? t('drive.sessionExpiredAccount', { email: driveConfig.lastUserEmail || '' })
                    : t('drive.notSignedIn')}
                </div>
              </div>

              {driveAuth.isSignedIn ? (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-red-500/20 text-slate-200 hover:text-red-300 flex items-center gap-1.5 font-medium transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{t('drive.signOut')}</span>
                </button>
              ) : isConnecting ? (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled
                    className="h-9 px-3 rounded-xl bg-cyan-500/40 text-slate-950 font-bold flex items-center gap-1.5 opacity-70 cursor-not-allowed"
                  >
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{t('drive.waitingForGoogle')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelSignIn}
                    className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium transition-colors"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              ) : gisLoadState === 'loading' && originCheck.compatible ? (
                <button
                  type="button"
                  disabled
                  className="h-9 px-3.5 rounded-xl bg-cyan-500/40 text-slate-950 font-bold flex items-center gap-1.5 opacity-70 cursor-not-allowed"
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{t('drive.loadingGoogle')}</span>
                </button>
              ) : gisLoadState === 'error' && originCheck.compatible ? (
                <button
                  type="button"
                  onClick={handleRetryGisPreload}
                  className="h-9 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold flex items-center gap-1.5 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{t('drive.reloadGoogle')}</span>
                </button>
              ) : hasKnownAccount ? (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleSignIn(false)}
                    disabled={!hasEffectiveClientId || !originCheck.compatible}
                    className="h-9 px-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>{t('drive.quickReconnect')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSignIn(true)}
                    disabled={!hasEffectiveClientId || !originCheck.compatible}
                    className="h-9 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {t('drive.otherAccount')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSignIn(false)}
                  disabled={!hasEffectiveClientId || !originCheck.compatible}
                  className="h-9 px-3.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{t('drive.signInWithGoogle')}</span>
                </button>
              )}
            </div>

            {isConnecting && showPopupHint && (
              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 leading-relaxed">
                {t('drive.popupHint')}
              </div>
            )}

            {(authError || gisLoadError) && (
              <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/40 text-[11px] text-red-300">
                {authError || gisLoadError}
              </div>
            )}
          </div>

          {/* Root Folder Picker */}
          {driveAuth.isSignedIn && (
            <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-slate-200">{t('drive.rootFolderHeading')}</div>
                  <div className="text-[11px] text-slate-400">
                    {driveConfig.rootFolderId ? (
                      <span className="text-emerald-300 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        {t('drive.rootSelected')} <strong>{driveConfig.rootFolderName}</strong>
                      </span>
                    ) : (
                      <span className="text-amber-300">{t('drive.noRootSelected')}</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowNewFolderForm((p) => !p)}
                    title={t('drive.newFolderTitle')}
                    className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 flex items-center gap-1 text-[11px] font-medium"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>{t('drive.newFolderButton')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => loadFoldersFor(currentParent.id)}
                    title={t('drive.reloadFoldersTitle')}
                    className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isLoadingFolders ? 'animate-spin' : ''}`}
                    />
                  </button>
                </div>
              </div>

              {/* Breadcrumbs */}
              <div className="flex items-center gap-1 flex-wrap text-[11px] bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-800">
                {breadcrumbs.map((crumb, idx) => (
                  <React.Fragment key={crumb.id}>
                    {idx > 0 && <ChevronRight className="w-3 h-3 text-slate-600" />}
                    <button
                      type="button"
                      onClick={() => {
                        setBreadcrumbs(breadcrumbs.slice(0, idx + 1));
                        loadFoldersFor(crumb.id);
                      }}
                      className={`hover:text-cyan-300 truncate max-w-[140px] ${
                        idx === breadcrumbs.length - 1
                          ? 'text-cyan-300 font-semibold'
                          : 'text-slate-400'
                      }`}
                    >
                      {crumb.id === 'root' ? t('drive.myDrive') : crumb.name}
                    </button>
                  </React.Fragment>
                ))}
              </div>

              {showNewFolderForm && (
                <form onSubmit={handleCreateFolder} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder={t('drive.folderNamePlaceholder')}
                    className="flex-1 h-8 bg-slate-900 border border-slate-700 focus:border-cyan-400 rounded-lg px-2.5 text-xs text-slate-100 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isCreatingFolder}
                    className="h-8 px-3 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs shrink-0"
                  >
                    {isCreatingFolder ? '...' : t('common.create')}
                  </button>
                </form>
              )}

              {/* Folder list */}
              <div className="max-h-44 overflow-y-auto space-y-1 pr-0.5">
                {isLoadingFolders ? (
                  <div className="py-6 text-center text-slate-500 flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t('drive.loadingFolders')}</span>
                  </div>
                ) : folders.length === 0 ? (
                  <div className="py-4 text-center text-slate-500">
                    {t('drive.noSubfolders')}
                  </div>
                ) : (
                  folders.map((folder) => {
                    const isSelected = driveConfig.rootFolderId === folder.id;
                    return (
                      <div
                        key={folder.id}
                        className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border transition-colors ${
                          isSelected
                            ? 'bg-emerald-500/15 border-emerald-500/40'
                            : 'bg-slate-900/70 hover:bg-slate-800 border-slate-800'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setBreadcrumbs([...breadcrumbs, { id: folder.id, name: folder.name }]);
                            loadFoldersFor(folder.id);
                          }}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left"
                        >
                          <Folder className="w-4 h-4 text-cyan-400 shrink-0" />
                          <span className="truncate text-slate-200 font-medium">
                            {folder.name}
                          </span>
                          <ChevronDown className="w-3 h-3 text-slate-500 -rotate-90 shrink-0" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleSelectRootFolder(folder)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold shrink-0 ml-2 ${
                            isSelected
                              ? 'bg-emerald-500 text-slate-950'
                              : 'bg-slate-800 hover:bg-cyan-500 hover:text-slate-950 text-cyan-300'
                          }`}
                        >
                          {isSelected ? t('drive.folderActive') : t('drive.folderSelect')}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              {currentParent.id !== 'root' && (
                <button
                  type="button"
                  onClick={() => handleSelectRootFolder(currentParent)}
                  className="w-full h-8 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 font-semibold text-[11px]"
                >
                  {t('drive.useCurrentFolder', { name: currentParent.name })}
                </button>
              )}

              {folderError && (
                <div className="text-[11px] text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-2">
                  {folderError}
                </div>
              )}
            </div>
          )}

          {/* Auto-Sync Setting */}
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-950/70 border border-slate-800 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoSyncInput}
              onChange={(e) => handleAutoSyncToggle(e.target.checked)}
              className="mt-0.5 rounded border-slate-600 bg-slate-900 text-cyan-500 focus:ring-0"
            />
            <div>
              <div className="font-semibold text-slate-200">
                {t('drive.autoSyncTitle')}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {t('drive.autoSyncDesc')}
              </div>
            </div>
          </label>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-slate-800 bg-slate-950/60 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium"
          >
            {t('common.done')}
          </button>
        </div>
      </div>
    </div>
  );
};
