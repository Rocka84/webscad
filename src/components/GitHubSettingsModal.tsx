import React, { useState, useEffect } from 'react';
import {
  X,
  Key,
  Eye,
  EyeOff,
  HelpCircle,
  ExternalLink,
  CheckCircle2,
  RefreshCw,
  LogOut,
  LogIn,
  Loader2,
  AlertTriangle,
  Globe
} from 'lucide-react';
import { GitHubIcon } from './GitHubIcon';
import { GitHubAuthState, githubClient } from '../services/githubClient';

interface GitHubSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  githubAuth: GitHubAuthState;
  onAuthChanged: (nextAuth: GitHubAuthState) => void;
}

export const GitHubSettingsModal: React.FC<GitHubSettingsModalProps> = ({
  isOpen,
  onClose,
  githubAuth,
  onAuthChanged
}) => {
  const [tokenInput, setTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [rememberToken, setRememberToken] = useState(githubAuth.rememberToken);
  const [showSetupHelp, setShowSetupHelp] = useState(!githubAuth.isSignedIn);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTokenInput('');
    setShowToken(false);
    setRememberToken(githubClient.getConfig().rememberToken);
    setErrorMsg(null);
    setStatusMsg(null);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim() || isConnecting) return;

    setIsConnecting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const user = await githubClient.signInWithToken(tokenInput, rememberToken);
      onAuthChanged(githubClient.getAuthState());
      setTokenInput('');
      setShowSetupHelp(false);
      setStatusMsg(`Verbunden als @${user.login}`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'GitHub-Anmeldung fehlgeschlagen.');
    } finally {
      setIsConnecting(false);
    }
  };

  const handleVerify = async () => {
    setIsVerifying(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const user = await githubClient.verifyConnection();
      onAuthChanged(githubClient.getAuthState());
      setStatusMsg(`Verbindung aktiv (@${user.login})`);
    } catch (err: unknown) {
      onAuthChanged(githubClient.getAuthState());
      setErrorMsg(err instanceof Error ? err.message : 'Verbindungsprüfung fehlgeschlagen.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleSignOut = () => {
    githubClient.signOut();
    onAuthChanged(githubClient.getAuthState());
    setStatusMsg(null);
    setErrorMsg(null);
  };

  const tokenTypeLabel =
    githubAuth.tokenType === 'fine-grained'
      ? 'Fine-Grained PAT'
      : githubAuth.tokenType === 'classic'
      ? 'Classic PAT'
      : 'Personal Access Token';

  return (
    <div className="fixed inset-x-0 top-[var(--app-offset-top,0px)] h-[var(--app-height,100dvh)] z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-sm">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col max-h-full overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2 text-slate-100 font-semibold text-sm">
            <GitHubIcon className="w-4 h-4 text-emerald-400" />
            <span>GitHub-Einstellungen</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 hover:bg-slate-800 text-slate-400 rounded-lg flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {/* Connected Account Card */}
          {githubAuth.isSignedIn && githubAuth.user ? (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {githubAuth.user.avatarUrl ? (
                    <img
                      src={githubAuth.user.avatarUrl}
                      alt={githubAuth.user.login}
                      className="w-9 h-9 rounded-full border border-emerald-500/40 shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
                      <GitHubIcon className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-100 truncate flex items-center gap-1.5">
                      <span>{githubAuth.user.name}</span>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    </div>
                    <div className="text-[11px] text-emerald-300/90 font-mono truncate">
                      @{githubAuth.user.login} • {tokenTypeLabel} (
                      {githubAuth.rememberToken ? 'gespeichert' : 'nur Sitzung'})
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleVerify}
                  disabled={isVerifying}
                  className="h-8 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isVerifying ? 'animate-spin' : ''}`} />
                  <span>Verbindung prüfen</span>
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="h-8 px-3 rounded-lg bg-slate-800 hover:bg-red-500/20 text-slate-200 hover:text-red-300 font-medium flex items-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Abmelden</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 flex items-start gap-2.5 text-slate-300">
              <Globe className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
              <div className="text-[11px] leading-relaxed">
                Öffentliche GitHub-Repositories können auch <strong>ohne Token</strong> importiert
                werden. Für private Repos, höhere API-Limits und zum <strong>Pushen</strong> wird
                ein Personal Access Token benötigt.
              </div>
            </div>
          )}

          {/* PAT Input Form */}
          <form
            onSubmit={handleConnect}
            className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <label className="font-semibold text-slate-200 flex items-center gap-1.5">
                <Key className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  {githubAuth.isSignedIn
                    ? 'Token ersetzen / aktualisieren'
                    : 'GitHub Personal Access Token (PAT)'}
                </span>
              </label>
              <button
                type="button"
                onClick={() => setShowSetupHelp((prev) => !prev)}
                className="text-[11px] text-cyan-300 hover:text-cyan-200 flex items-center gap-1"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>{showSetupHelp ? 'Anleitung ausblenden' : 'Token-Hilfe'}</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <input
                  type={showToken ? 'text' : 'password'}
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="github_pat_... oder ghp_..."
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full h-9 bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl pl-3 pr-9 font-mono text-[11px] text-slate-100 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((p) => !p)}
                  title={showToken ? 'Token verbergen' : 'Token anzeigen'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-1"
                >
                  {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={!tokenInput.trim() || isConnecting}
                className="h-9 px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold flex items-center gap-1.5 shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isConnecting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LogIn className="w-3.5 h-3.5" />
                )}
                <span>Verbinden</span>
              </button>
            </div>

            <label className="flex items-start gap-2 cursor-pointer select-none text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={rememberToken}
                onChange={(e) => {
                  setRememberToken(e.target.checked);
                  githubClient.saveConfig({ rememberToken: e.target.checked });
                }}
                className="mt-0.5 rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-0"
              />
              <span>
                Token dauerhaft im Browser merken (sonst nur bis zum Schließen des Tabs aktiv)
              </span>
            </label>

            {showSetupHelp && (
              <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 text-[11px] text-slate-300 space-y-2 leading-relaxed">
                <div className="font-semibold text-emerald-300">
                  Kurzanleitung: Token auf GitHub erstellen
                </div>
                <ol className="list-decimal list-inside space-y-1 text-slate-400">
                  <li>
                    Empfohlen: <strong>Fine-Grained PAT</strong> anlegen und gewünschten Repos
                    zuweisen.
                  </li>
                  <li>
                    Erforderliche Repository-Rechte:{' '}
                    <code className="text-emerald-300">Contents: Read and write</code> &amp;{' '}
                    <code className="text-emerald-300">Metadata: Read-only</code>. Für{' '}
                    <strong>Forks &amp; neue Repos</strong> zusätzlich Zugriff auf alle
                    Repositories mit{' '}
                    <code className="text-cyan-300">Administration: Read and write</code>{' '}
                    aktivieren.
                  </li>
                  <li>
                    Alternativ funktioniert ein <strong>Classic PAT</strong> mit Scope{' '}
                    <code className="text-amber-300">repo</code>. Das Token verbleibt nur in deinem
                    Browser.
                  </li>
                </ol>
                <div className="flex flex-wrap gap-2 pt-1">
                  <a
                    href="https://github.com/settings/personal-access-tokens/new"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 font-medium"
                  >
                    <span>Fine-Grained PAT erstellen</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <a
                    href="https://github.com/settings/tokens/new?scopes=repo"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-medium"
                  >
                    <span>Classic PAT (repo)</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            )}
          </form>

          {statusMsg && (
            <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-slate-800 bg-slate-950/60 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium"
          >
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
};
