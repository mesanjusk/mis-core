// The browser database of MIS.
//   copies: the last answer of every list and page, shown when there is no internet
//   outbox: entries made without internet, until the server has them
const NAME = 'mis-offline';
const VERSION = 1;

let opening = null;

function open() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(NAME, VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore('copies', { keyPath: 'key' }).createIndex('savedAt', 'savedAt');
        db.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true });
      };
      request.onsuccess = () => {
        const db = request.result;
        // Another tab with a newer MIS needs the database: let go of it.
        db.onversionchange = () => { db.close(); opening = null; };
        db.onclose = () => { opening = null; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => { opening = null; throw error; });
  }
  return opening;
}

/** Runs `work(store)` and resolves once it is really written, with its request's result. */
export async function withStore(name, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const request = work(tx.objectStore(name));
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
