function db() {
  return new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('index-replay', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('kv')
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })
}
export async function load<T>(key: string): Promise<T | undefined> {
  const d = await db()
  return new Promise((ok, no) => {
    const r = d.transaction('kv').objectStore('kv').get(key)
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })
}
export async function save(key: string, value: unknown) {
  const d = await db()
  d.transaction('kv', 'readwrite').objectStore('kv').put(value, key)
}
