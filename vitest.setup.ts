/*
  jsdom in this setup does not hand us a working localStorage, and the store
  reads the saved theme at module scope — so it throws on import before any
  test runs. A tiny in-memory shim is enough; nothing under test cares what is
  in it, only that the API exists.
*/
if (typeof localStorage === 'undefined' || typeof localStorage.getItem !== 'function') {
  const mem = new Map<string, string>()
  const shim: Storage = {
    get length() {
      return mem.size
    },
    clear: () => mem.clear(),
    getItem: (k) => mem.get(k) ?? null,
    key: (i) => [...mem.keys()][i] ?? null,
    removeItem: (k) => void mem.delete(k),
    setItem: (k, v) => void mem.set(k, String(v)),
  }
  Object.defineProperty(globalThis, 'localStorage', { value: shim, configurable: true })
}
