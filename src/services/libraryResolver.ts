// Dynamic library resolver for OpenSCAD community libraries

export interface KnownLibraryMapping {
  matchPrefix: string;
  githubOwner: string;
  githubRepo: string;
  defaultBranch?: string;
  description: string;
}

export const KNOWN_LIBRARIES: KnownLibraryMapping[] = [
  {
    matchPrefix: 'Chamfers-for-OpenSCAD',
    githubOwner: 'SebiTimeWaster',
    githubRepo: 'Chamfers-for-OpenSCAD',
    defaultBranch: 'master',
    description: '45° Abfasungen für saubere 3D-Drucke ohne Stützstrukturen'
  },
  {
    matchPrefix: 'BOSL2',
    githubOwner: 'BelfrySCAD',
    githubRepo: 'BOSL2',
    defaultBranch: 'master',
    description: 'Belfry OpenSCAD Library v2 (Leistungsstarke Standard-Bibliothek)'
  },
  {
    matchPrefix: 'MCAD',
    githubOwner: 'openscad',
    githubRepo: 'MCAD',
    defaultBranch: 'master',
    description: 'Klassische OpenSCAD Modellbau-Bibliothek'
  },
  {
    matchPrefix: 'scad-utils',
    githubOwner: 'OskarLinde',
    githubRepo: 'scad-utils',
    defaultBranch: 'master',
    description: 'Mathematische & Transformations-Hilfen'
  },
  {
    matchPrefix: 'round-anything',
    githubOwner: 'Irev-Dev',
    githubRepo: 'Round-Anything',
    defaultBranch: 'master',
    description: 'Abrundungen & Bézier-Kurven für OpenSCAD'
  }
];

class LibraryResolver {
  /**
   * Resolves a missing include path (e.g. "Chamfers-for-OpenSCAD/Chamfer.scad")
   * into a CDN URL from jsDelivr.
   */
  public getDownloadUrl(includePath: string): { url: string; localPath: string; repo: string } | null {
    const cleanPath = includePath.replace(/^\/+/, '');

    // Check against known mappings
    for (const lib of KNOWN_LIBRARIES) {
      if (cleanPath.startsWith(lib.matchPrefix)) {
        const subPath = cleanPath.slice(lib.matchPrefix.length).replace(/^\/+/, '');
        const branch = lib.defaultBranch || 'master';
        const url = `https://cdn.jsdelivr.net/gh/${lib.githubOwner}/${lib.githubRepo}@${branch}/${subPath}`;
        return {
          url,
          localPath: cleanPath,
          repo: `${lib.githubOwner}/${lib.githubRepo}`
        };
      }
    }

    // Check if the include path itself is formatted like "Owner/Repo/file.scad"
    const parts = cleanPath.split('/');
    if (parts.length >= 3) {
      const owner = parts[0];
      const repo = parts[1];
      const subPath = parts.slice(2).join('/');
      return {
        url: `https://cdn.jsdelivr.net/gh/${owner}/${repo}@master/${subPath}`,
        localPath: cleanPath,
        repo: `${owner}/${repo}`
      };
    }

    return null;
  }

  /**
   * Fetches the library code from CDN
   */
  public async fetchLibraryFile(url: string): Promise<string> {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Konnte Bibliothek nicht herunterladen (${response.status}: ${response.statusText})`);
    }
    return await response.text();
  }

  /**
   * Resolves and downloads a missing include file directly
   */
  public async fetchInclude(includePath: string): Promise<{ localPath: string; content: string; source: string } | null> {
    const resolved = this.getDownloadUrl(includePath);
    if (!resolved) return null;

    const content = await this.fetchLibraryFile(resolved.url);
    return {
      localPath: resolved.localPath,
      content,
      source: `github:${resolved.repo}`
    };
  }
}

export const libraryResolver = new LibraryResolver();
