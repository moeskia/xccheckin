// content.js - 星驰API凭证同步与辅助脚本
(function () {
  const STORAGE_KEYS = {
    AUTH_TOKEN: 'auth_token',
    REFRESH_TOKEN: 'refresh_token',
    AUTH_USER: 'auth_user',
    TOKEN_EXPIRES_AT: 'token_expires_at'
  };

  let lastSentToken = null;

  function getStoredAuthData() {
    try {
      const authToken = localStorage.getItem(STORAGE_KEYS.AUTH_TOKEN);
      const refreshToken = localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN);
      const userRaw = localStorage.getItem(STORAGE_KEYS.AUTH_USER);
      const expiresAt = localStorage.getItem(STORAGE_KEYS.TOKEN_EXPIRES_AT);

      let user = null;
      if (userRaw) {
        try {
          user = JSON.parse(userRaw);
        } catch (_) {}
      }

      return {
        authToken: authToken ? authToken.trim() : null,
        refreshToken: refreshToken ? refreshToken.trim() : null,
        user,
        expiresAt: expiresAt ? parseInt(expiresAt, 10) : null
      };
    } catch (e) {
      console.warn('[星驰API自动签到] 读取本地存储失败:', e);
      return null;
    }
  }

  function syncTokenToExtension(force = false) {
    const data = getStoredAuthData();
    if (!data || !data.authToken) return;

    if (!force && data.authToken === lastSentToken) {
      return;
    }

    lastSentToken = data.authToken;
    try {
      chrome.runtime.sendMessage({
        type: 'SYNC_AUTH_DATA',
        payload: {
          authToken: data.authToken,
          refreshToken: data.refreshToken,
          user: data.user,
          expiresAt: data.expiresAt,
          url: window.location.href
        }
      }, (response) => {
        if (chrome.runtime.lastError || !response || !response.success) return;
        // 后台刷新过令牌（旧 refresh token 已被服务端作废），写回页面以免网站掉线
        const newer = response.newerAuth;
        if (newer && newer.authToken && getStoredAuthData()?.authToken === data.authToken) {
          localStorage.setItem(STORAGE_KEYS.AUTH_TOKEN, newer.authToken);
          if (newer.refreshToken) localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, newer.refreshToken);
          if (newer.expiresAt) localStorage.setItem(STORAGE_KEYS.TOKEN_EXPIRES_AT, String(newer.expiresAt));
          lastSentToken = null;
        }
      });
    } catch (_) {}
  }

  syncTokenToExtension();

  // SPA 路由切换和登录完成后的延迟检查
  setTimeout(() => syncTokenToExtension(), 1500);
  setTimeout(() => syncTokenToExtension(), 4000);

  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEYS.AUTH_TOKEN || e.key === STORAGE_KEYS.REFRESH_TOKEN) {
      syncTokenToExtension(true);
    }
  });

  // 点击登录、切换账号等操作后检查
  document.addEventListener('click', () => {
    setTimeout(() => syncTokenToExtension(), 1000);
  }, { passive: true });
})();
