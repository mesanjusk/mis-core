import axios from "axios";
import toast from "react-hot-toast";
import { getStoredToken, clearStoredToken } from "./utils/authStorage";
import { DATA_CHANGED } from "./utils/dataChanged";
import { IS_LOCALHOST, SERVER_URL } from "./utils/serverAddress";
import { forgetCopies, keepCopy, mayKeepCopy, readCopy } from "./offline/copies";
import { addToOutbox } from "./offline/outbox";
import { copyShown, offlineState, setOfflineState } from "./offline/status";

let redirectingToLogin = false;

const client = axios.create({
  baseURL: SERVER_URL,
});

// Short-lived, user-scoped GET cache. It removes repeated loading when users
// revisit screens while keeping business data fresh. Successful writes clear
// it immediately, so create/update/delete flows never show their own stale data.
const GET_CACHE_TTL_MS = 30_000;
const GET_CACHE_MAX_ENTRIES = 120;
const responseCache = new Map();

const stableSerialize = (value) => {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(",")}]`;
  if (typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableSerialize(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
};

const authHeader = (headers) => {
  if (!headers) return "";
  if (typeof headers.get === "function") {
    return headers.get("Authorization") || headers.get("authorization") || "";
  }
  return headers.Authorization || headers.authorization || "";
};

export const isCurrentSessionRejected = (error, currentToken) => {
  const config = error?.config || {};
  const sentBearer = authHeader(config.headers).replace(/^Bearer\s+/i, '');
  return error?.response?.status === 401
    && error?.response?.data?.code === 'AUTH_SESSION_INVALID'
    && Boolean(sentBearer)
    && sentBearer === currentToken
    && !config.url?.includes('/login');
};

const shouldCacheGet = (config) => {
  if (String(config?.method || "get").toLowerCase() !== "get") return false;
  if (config?.cache === false) return false;

  const url = String(config?.url || "");
  // Real-time/auth/health endpoints should always hit the backend.
  return !/(\/auth\/|\/login(?:[/?]|$)|\/logout(?:[/?]|$)|\/health(?:[/?]|$)|\/version(?:[/?]|$)|\/status(?:[/?]|$)|\/whatsapp|\/messages(?:[/?]|$)|\/notifications(?:[/?]|$))/i.test(url);
};

const cacheKeyFor = (config) => [
  String(config?.baseURL || SERVER_URL),
  String(config?.url || ""),
  stableSerialize(config?.params),
  authHeader(config?.headers),
].join("|");

const getCachedResponse = (key) => {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > GET_CACHE_TTL_MS) {
    responseCache.delete(key);
    return null;
  }

  // Refresh insertion order so frequently reused screens remain in the LRU set.
  responseCache.delete(key);
  responseCache.set(key, entry);
  return entry;
};

const putCachedResponse = (key, response) => {
  if (!key) return;

  if (responseCache.size >= GET_CACHE_MAX_ENTRIES && !responseCache.has(key)) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey) responseCache.delete(oldestKey);
  }

  responseCache.set(key, {
    cachedAt: Date.now(),
    data: response.data,
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
};

export const clearApiCache = () => {
  responseCache.clear();
};

const isChange = (config) => /^(put|patch|delete)$/i.test(config?.method || "");

// What is on screen came from this device and can be days old. Saving a change
// made from it would undo what others did since.
const oldPage = (config) => {
  const message = offlineState().online
    ? "This page shows older data. Press Reload on top, then make the change."
    : "Changing something that exists needs the internet. New entries can be made without it.";
  const error = new Error(message);
  error.config = config;
  // Pages show the message of a response.
  error.response = { status: 409, data: { success: false, message }, headers: {}, config };
  error.notSent = true;
  return error;
};

const isOurs = (config) => String(config?.url || "").startsWith("/");

/** No answer at all: a saved copy for a page, or a new entry kept on this device. */
async function withoutServer(error) {
  const { config } = error;

  if (mayKeepCopy(config)) {
    // A moment without signal is not worth showing old data for.
    if (navigator.onLine && offlineState().online && !config.__misRetried) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return client({ ...config, adapter: undefined, __misRetried: true });
    }
    setOfflineState({ online: false });
    const copy = await readCopy(config);
    if (!copy) throw error;
    copyShown(copy.savedAt);
    return { data: copy.data, status: 200, statusText: "OK", headers: {}, config, request: { __misOffline: true } };
  }

  setOfflineState({ online: false });
  if (config.offlineSave) {
    try {
      await addToOutbox(config);
    } catch {
      throw error; // not kept, so the page must say that it failed
    }
    error.savedOffline = true;
    error.message = "No internet. Saved on this device; it is sent by itself when the internet is back.";
    toast(error.message, { icon: "📥", duration: 6000 });
  }
  throw error;
}

client.interceptors.request.use(
  (config) => {
    const token = getStoredToken();
    if (token) {
      config.headers = {
        ...(config.headers || {}),
        Authorization: `Bearer ${token}`,
      };
    }

    // `offlineSave: 'Receipt ...'` marks a new entry that may wait on this device.
    // The key makes the server save it once, also when it is sent again.
    if (config.offlineSave) config.params = { saveKey: crypto.randomUUID(), ...config.params };

    if (isChange(config) && offlineState().showingSince) return Promise.reject(oldPage(config));

    if (shouldCacheGet(config)) {
      const key = cacheKeyFor(config);
      config.__misCacheKey = key;
      const cached = getCachedResponse(key);

      if (cached) {
        // Axios supports a per-request adapter. Returning the cached response
        // here skips the network while preserving the normal interceptor chain.
        config.adapter = async () => ({
          data: cached.data,
          status: cached.status,
          statusText: cached.statusText,
          headers: cached.headers,
          config,
          request: { __misMemoryCache: true },
        });
        config.__misFromMemoryCache = true;
      }
    }

    return config;
  },
  (error) => Promise.reject(error)
);

// An admin's edit that waits for the super admin. It is not saved, so the page
// must not treat it as saved: it gets an error with the reason, and this message
// takes the place of the page's own "failed" one.
const waitForApproval = (response) => {
  const message = response.data.message;
  setTimeout(() => { toast.dismiss(); toast(message, { id: 'approval', icon: '⏳', duration: 6000 }); }, 120);
  const error = new Error(message);
  error.response = response;
  error.config = response.config;
  return Promise.reject(error);
};

client.interceptors.response.use(
  (response) => {
    if (response.status === 202 && response.data?.pendingApproval) return waitForApproval(response);

    const config = response?.config || {};
    const method = String(config.method || "get").toLowerCase();
    if (isOurs(config) && !config.__misFromMemoryCache) {
      setOfflineState({ online: true });
      if (response.status === 200 && mayKeepCopy(config)) keepCopy(config, response.data);
    }

    if (method === "get" && shouldCacheGet(config) && !config.__misFromMemoryCache) {
      putCachedResponse(config.__misCacheKey || cacheKeyFor(config), response);
    } else if (method !== "get") {
      // A successful mutation can make any previously fetched list/summary
      // stale, so invalidate centrally instead of relying on every page author.
      clearApiCache();
      window.dispatchEvent(new Event(DATA_CHANGED));
    }

    return response;
  },
  async (error) => {
    const isNetworkFailure = !error?.response;

    // Only a rejection of the MIS login session should log the user out.
    // Other integrations can return 401 for their own credentials; treating
    // every 401 as a JWT expiry causes seemingly random weekly logouts.
    // Also ignore delayed failures from a token that has since been replaced.
    if (isCurrentSessionRejected(error, getStoredToken())) {
      if (!redirectingToLogin) {
        redirectingToLogin = true;
        clearApiCache();
        forgetCopies();
        clearStoredToken();
        // The scan page says itself what a signed-out phone must do.
        if (window.location.pathname === '/scan-attendance') window.location.reload();
        else window.location.href = '/login';
      }
      return Promise.reject(error);
    }

    // A local request that cannot reach a local server used to be retried
    // against the configured server — production by default — for every method,
    // so a development POST, PUT or DELETE could be replayed against live data
    // whenever the local backend was simply not running. The environment is
    // chosen once, at startup, in utils/serverAddress; a failure
    // to reach it is reported rather than quietly sent somewhere else.
    if (IS_LOCALHOST && isNetworkFailure) {
      console.error(
        `Could not reach the API at ${SERVER_URL}. Start the local backend, or point VITE_API_LOCAL at the environment you mean to use.`
      );
    }

    if (isNetworkFailure && !axios.isCancel(error) && isOurs(error.config)) return withoutServer(error);
    if (error?.response && !error.notSent && isOurs(error.config)) setOfflineState({ online: true });

    return Promise.reject(error);
  }
);

export default client;
export const getApiBase = () => SERVER_URL;
