export interface BuiltinDocEntry {
  description: string;
  params?: Record<string, string>;
  signature?: string;
  snippet?: string;
}

export type BuiltinDocsMap<K extends string = string> = Record<K, BuiltinDocEntry>;
