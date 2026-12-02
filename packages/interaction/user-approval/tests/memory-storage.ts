/** Minimal in-memory storage-domain test double for approval service compositions. */

interface MemoryTable {
  get(key: string): unknown
  entries(): IterableIterator<[string, unknown]>
  keys(): IterableIterator<string>
  readonly size: number
  put(key: string, value: unknown): Promise<void>
  delete(key: string): Promise<boolean>
  deleteMany(keys: readonly string[]): Promise<number>
  update(key: string, fn: (current: unknown) => unknown): Promise<unknown>
}

function memoryTable(records: Map<string, unknown>): MemoryTable {
  return {
    get: key => records.get(key),
    entries: () => [...records.entries()][Symbol.iterator](),
    keys: () => [...records.keys()][Symbol.iterator](),
    get size() { return records.size },
    put: async (key, value) => { records.set(key, value) },
    delete: async key => records.delete(key),
    deleteMany: async (keys) => {
      let count = 0
      for (const key of new Set(keys)) if (records.delete(key)) count += 1
      return count
    },
    update: async (key, fn) => {
      if (!records.has(key)) throw new Error('missing-key')
      const next = fn(records.get(key))
      records.set(key, next)
      return next
    },
  }
}

/**
 * Provide just the storageDomain shape the approval service consumes. Media
 * live on the returned object, so disposing and remounting the service in one
 * test can model a restart without coupling the suite to a disk backend.
 */
export function memoryStorageDomain() {
  const media = new Map<string, Map<string, Map<string, unknown>>>()
  return {
    async open(spec: { name: string; tables: Record<string, unknown> }) {
      let domainMedia = media.get(spec.name)
      if (domainMedia === undefined) {
        domainMedia = new Map()
        media.set(spec.name, domainMedia)
      }
      const handles = new Map<string, MemoryTable>()
      return {
        name: spec.name,
        global: undefined,
        table(name: string) {
          let handle = handles.get(name)
          if (handle === undefined) {
            let records = domainMedia.get(name)
            if (records === undefined) {
              records = new Map()
              domainMedia.set(name, records)
            }
            handle = memoryTable(records)
            handles.set(name, handle)
          }
          return handle
        },
        close: async () => {},
      }
    },
  }
}
