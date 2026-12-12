(function () {
  if (chrome.extension.inIncognitoContext) return;

  const STORAGE_KEYS = {
    AUTH_TOKEN: 'auth_token',
    REFRESH_TOKEN: 'refresh_token',
    AUTH_USER: 'auth_user',
    TOKEN_EXPIRES_AT: 'token_expires_at'
  };

  const authKey = {
    'https://xingchiapi.com': 'authData',
    'https://ai.chatflowsai.com': 'chatflowsAuthData',
    'https://sub.omniai.cc': 'omniaiAuthData',
    'https://openminds.one': 'openmindsAuthData',
    'https://apifuli.com': 'apifuliAuthData'
  }[location.origin];
  if (!authKey) return;
  let lastSentToken;

  function updatePageAuth(pageToken, newer) {
    if (!newer?.authToken || localStorage.getItem(STORAGE_KEYS.AUTH_TOKEN)?.trim() !== pageToken) return;
    localStorage.setItem(STORAGE_KEYS.AUTH_TOKEN, newer.authToken);
    if (newer.refreshToken) localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, newer.refreshToken);
    if (newer.expiresAt) localStorage.setItem(STORAGE_KEYS.TOKEN_EXPIRES_AT, String(newer.expiresAt));
    lastSentToken = undefined;
  }

  function syncTokenToExtension(force = false) {
    try {
      const authToken = localStorage.getItem(STORAGE_KEYS.AUTH_TOKEN)?.trim() || null;
      if ((!authToken && authKey === 'authData') || (!force && authToken === lastSentToken)) return;

      const refreshToken = localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN)?.trim() || null;
      const userRaw = localStorage.getItem(STORAGE_KEYS.AUTH_USER);
      const expiresAt = parseInt(localStorage.getItem(STORAGE_KEYS.TOKEN_EXPIRES_AT), 10) || null;

      let user = null;
      if (userRaw) {
        try {
          user = JSON.parse(userRaw);
        } catch (_) {}
      }

      lastSentToken = authToken;
      chrome.runtime.sendMessage({
        type: 'SYNC_AUTH_DATA',
        payload: { authToken, refreshToken, user, expiresAt }
      }, (response) => {
        if (chrome.runtime.lastError || !response?.success) {
          if (lastSentToken === authToken) lastSentToken = undefined;
          return;
        }
        updatePageAuth(authToken, response.newerAuth);
      });
    } catch (_) {
      lastSentToken = undefined;
    }
  }

  syncTokenToExtension();
  // 同一标签页写入 localStorage 时不会触发 storage 事件。
  setInterval(syncTokenToExtension, 3000);

  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key === STORAGE_KEYS.AUTH_TOKEN || e.key === STORAGE_KEYS.REFRESH_TOKEN) {
      syncTokenToExtension(true);
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    const auth = changes[authKey]?.newValue;
    if (area === 'local' && auth?.authToken && auth.authToken !== auth.pageToken) updatePageAuth(auth.pageToken, auth);
  });
})();
