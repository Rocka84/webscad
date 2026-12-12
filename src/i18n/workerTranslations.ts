import { DEFAULT_LOCALE, SupportedLocale, isSupportedLocale } from './locale';

export type WorkerMessageKey =
  | 'urlLoadedPrefix'
  | 'urlCachePrefix'
  | 'remoteHtmlError'
  | 'remoteTimeoutError'
  | 'remoteCorsOrNetworkError'
  | 'remoteHttpError'
  | 'remoteTooLargeError'
  | 'remoteMaxUrlsError'
  | 'paramExtractionFailed'
  | 'previewFailed'
  | 'compileFailed';

const WORKER_MESSAGES: Record<SupportedLocale, Record<WorkerMessageKey, string>> = {
  en: {
    urlLoadedPrefix: 'URL loaded',
    urlCachePrefix: 'URL (Cache)',
    remoteHtmlError:
      'ERROR: URL returned an HTML web page instead of a file ({url}). Please use a direct link to the raw file.',
    remoteTimeoutError: 'ERROR: Timeout while loading URL ({seconds}s): {url}',
    remoteCorsOrNetworkError:
      'ERROR: Failed to load URL: {url} — Possible cause: The server does not allow direct browser access (CORS) or is unreachable. Tip: Download the file and add it locally to the project.',
    remoteHttpError: 'ERROR: Failed to load URL (HTTP {status}): {url}',
    remoteTooLargeError: 'ERROR: URL file exceeds the 25 MB limit ({url}).',
    remoteMaxUrlsError: 'ERROR: Maximum of {max} external URL files allowed per render.',
    paramExtractionFailed: 'OpenSCAD parameter extraction failed with exit code {exitCode}',
    previewFailed: 'OpenSCAD preview failed with exit code {exitCode}',
    compileFailed: 'OpenSCAD compilation failed with exit code {exitCode}'
  },
  de: {
    urlLoadedPrefix: 'URL geladen',
    urlCachePrefix: 'URL (Cache)',
    remoteHtmlError:
      'ERROR: URL lieferte eine HTML-Webseite statt einer Datei ({url}). Bitte einen Direkt-Link zur Rohdatei verwenden.',
    remoteTimeoutError: 'ERROR: Zeitüberschreitung beim Laden der URL ({seconds}s): {url}',
    remoteCorsOrNetworkError:
      'ERROR: URL konnte nicht geladen werden: {url} — Mögliche Ursache: Der Server erlaubt keinen direkten Browser-Zugriff (CORS) oder ist nicht erreichbar. Tipp: Datei herunterladen und lokal ins Projekt hinzufügen.',
    remoteHttpError: 'ERROR: URL konnte nicht geladen werden (HTTP {status}): {url}',
    remoteTooLargeError: 'ERROR: URL-Datei überschreitet das Limit von 25 MB ({url}).',
    remoteMaxUrlsError: 'ERROR: Maximal {max} externe URL-Dateien pro Render erlaubt.',
    paramExtractionFailed: 'OpenSCAD-Parameterextraktion fehlgeschlagen (Exit-Code {exitCode})',
    previewFailed: 'OpenSCAD-Vorschau fehlgeschlagen (Exit-Code {exitCode})',
    compileFailed: 'OpenSCAD-Kompilierung fehlgeschlagen (Exit-Code {exitCode})'
  },
  fr: {
    urlLoadedPrefix: 'URL chargée',
    urlCachePrefix: 'URL (Cache)',
    remoteHtmlError:
      "ERROR: L'URL a renvoyé une page web HTML au lieu d'un fichier ({url}). Veuillez utiliser un lien direct vers le fichier brut.",
    remoteTimeoutError: "ERROR: Délai d'attente dépassé lors du chargement de l'URL ({seconds}s) : {url}",
    remoteCorsOrNetworkError:
      "ERROR: Impossible de charger l'URL : {url} — Cause possible : le serveur n'autorise pas l'accès direct depuis le navigateur (CORS) ou est inaccessible. Astuce : téléchargez le fichier et ajoutez-le localement au projet.",
    remoteHttpError: "ERROR: Impossible de charger l'URL (HTTP {status}) : {url}",
    remoteTooLargeError: "ERROR: Le fichier de l'URL dépasse la limite de 25 Mo ({url}).",
    remoteMaxUrlsError: 'ERROR: Maximum de {max} fichiers URL externes autorisés par rendu.',
    paramExtractionFailed: "L'extraction des paramètres OpenSCAD a échoué avec le code de sortie {exitCode}",
    previewFailed: "L'aperçu OpenSCAD a échoué avec le code de sortie {exitCode}",
    compileFailed: 'La compilation OpenSCAD a échoué avec le code de sortie {exitCode}'
  },
  es: {
    urlLoadedPrefix: 'URL cargada',
    urlCachePrefix: 'URL (Caché)',
    remoteHtmlError:
      'ERROR: La URL devolvió una página web HTML en lugar de un archivo ({url}). Usa un enlace directo al archivo sin formato.',
    remoteTimeoutError: 'ERROR: Tiempo de espera agotado al cargar la URL ({seconds}s): {url}',
    remoteCorsOrNetworkError:
      'ERROR: No se pudo cargar la URL: {url} — Causa posible: el servidor no permite el acceso directo desde el navegador (CORS) o no es accesible. Consejo: descarga el archivo y añádelo localmente al proyecto.',
    remoteHttpError: 'ERROR: No se pudo cargar la URL (HTTP {status}): {url}',
    remoteTooLargeError: 'ERROR: El archivo de la URL supera el límite de 25 MB ({url}).',
    remoteMaxUrlsError: 'ERROR: Se permite un máximo de {max} archivos de URL externas por renderizado.',
    paramExtractionFailed: 'La extracción de parámetros de OpenSCAD falló con el código de salida {exitCode}',
    previewFailed: 'La vista previa de OpenSCAD falló con el código de salida {exitCode}',
    compileFailed: 'La compilación de OpenSCAD falló con el código de salida {exitCode}'
  }
};

const REMOTE_URL_PREFIXES = Array.from(
  new Set(
    (Object.values(WORKER_MESSAGES) as Array<Record<WorkerMessageKey, string>>).flatMap((dict) => [
      `${dict.urlLoadedPrefix}:`,
      `${dict.urlCachePrefix}:`
    ])
  )
);

let activeWorkerLocale: SupportedLocale = DEFAULT_LOCALE;

export function setWorkerLocale(locale: unknown): void {
  activeWorkerLocale = isSupportedLocale(locale) ? locale : DEFAULT_LOCALE;
}

export function getWorkerLocale(): SupportedLocale {
  return activeWorkerLocale;
}

export function formatWorkerMessage(
  locale: SupportedLocale,
  key: WorkerMessageKey,
  params?: Record<string, string | number>
): string {
  const dict = WORKER_MESSAGES[locale] || WORKER_MESSAGES[DEFAULT_LOCALE];
  const template = dict[key] ?? WORKER_MESSAGES[DEFAULT_LOCALE][key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, token) =>
    Object.prototype.hasOwnProperty.call(params, token) ? String(params[token]) : match
  );
}

/**
 * Matches remote-URL status lines emitted to stdout by `openscad.worker.ts` across all supported locales.
 */
export function isRemoteUrlLogLine(trimmedLine: string): boolean {
  return REMOTE_URL_PREFIXES.some((prefix) => trimmedLine.startsWith(prefix));
}
