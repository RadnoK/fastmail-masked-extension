// Everything the extension keeps lives in chrome.storage.local, in this browser only.
const get = async (key) => (await chrome.storage.local.get(key))[key];

export const getToken = () => get("token");
export const setToken = (token) => chrome.storage.local.set({ token });

// The last address this extension created: { email, description, host, createdAt (ms) }.
export const getLast = () => get("last");
export const setLast = (last) => chrome.storage.local.set({ last });
