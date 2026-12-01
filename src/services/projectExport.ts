import JSZip from 'jszip';
import { ProjectFileContent } from './projectUtils';
import { normalizeRelativePath, sanitizeDownloadName } from './fileTreeUtils';

/**
 * Triggers a browser file download for a Blob.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Packages all project files (text and binary assets) into a compressed ZIP archive.
 */
export async function createProjectZipBlob(
  files: Record<string, ProjectFileContent>
): Promise<{ blob: Blob; fileCount: number }> {
  const zip = new JSZip();
  let fileCount = 0;

  for (const [rawPath, content] of Object.entries(files)) {
    const cleanPath = normalizeRelativePath(rawPath) || rawPath.replace(/^\/+/, '');
    if (!cleanPath) continue;

    if (content instanceof Uint8Array) {
      zip.file(cleanPath, new Uint8Array(content), { binary: true });
    } else {
      zip.file(cleanPath, String(content));
    }
    fileCount++;
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 }
  });

  return { blob, fileCount };
}

/**
 * Creates and downloads a ZIP archive for an entire multi-file project.
 */
export async function exportProjectAsZip(
  projectName: string,
  files: Record<string, ProjectFileContent>
): Promise<{ filename: string; fileCount: number; byteSize: number }> {
  const { blob, fileCount } = await createProjectZipBlob(files);
  const baseName = sanitizeDownloadName(projectName);
  const filename = baseName.toLowerCase().endsWith('.zip') ? baseName : `${baseName}.zip`;
  downloadBlob(blob, filename);
  return { filename, fileCount, byteSize: blob.size };
}

/**
 * Downloads a single project file (text or binary) to the user's device.
 */
export function exportSingleFile(relPath: string, content: ProjectFileContent): void {
  const filename = sanitizeDownloadName(relPath.split('/').pop() || relPath || 'datei');
  const blob =
    content instanceof Uint8Array
      ? new Blob([new Uint8Array(content)], { type: 'application/octet-stream' })
      : new Blob([content], { type: 'text/plain;charset=utf-8' });
  downloadBlob(blob, filename);
}
