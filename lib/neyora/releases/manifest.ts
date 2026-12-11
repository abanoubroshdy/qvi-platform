const SHA256_RE = /[a-f0-9]{64}/gi;

export function extractManifestBlobSha256s(manifestJson: unknown): string[] {
  const found = new Set<string>();
  const walk = (value: unknown): void => {
    if (value === null || value === undefined) return;
    if (typeof value === "string") {
      const matches = value.toLowerCase().match(SHA256_RE);
      if (matches) {
        for (const m of matches) {
          if (m.length === 64) found.add(m);
        }
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (typeof value === "object") {
      for (const entry of Object.values(value as Record<string, unknown>)) walk(entry);
    }
  };
  walk(manifestJson);
  return Array.from(found).sort();
}

export function parseManifestJson(text: string): unknown {
  return JSON.parse(text) as unknown;
}