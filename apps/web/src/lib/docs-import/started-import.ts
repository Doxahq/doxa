const KEY_PREFIX = "doxa:started-import:"

/**
 * The import that made a project. A failed first import deletes its project, so
 * this ID is then the only way to read why it failed, also after a reload.
 */
export function writeStartedImport(projectId: string, importId: string): void {
  try {
    sessionStorage.setItem(KEY_PREFIX + projectId, importId)
  } catch {
    // Storage can be unavailable in private or restricted browser contexts.
  }
}

export function readStartedImport(projectId: string): string | null {
  try {
    return sessionStorage.getItem(KEY_PREFIX + projectId)
  } catch {
    return null
  }
}
