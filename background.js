// background.js - 星驰API后台服务与自动签到核心

const BASE_URL = 'https://xingchiapi.com/api/v1';
const ALARM_NAME = 'daily_checkin_alarm';

const DEFAULT_CONFIG = {
  autoCheckinOnStartup: true,
  dailyAlarmEnabled: true,
  enableNotification: true,
  lastCheckinDate: '',
  lastCheckinStatus: 'none', // 'none' | 'success' | 'already' | 'disabled' | 'error' | 'no_token'
  lastCheckinMsg: '尚未执行签到',
  lastCheckinTime: null
};

const DONE_STATUSES = ['success', 'already', 'disabled'];

// 服务端签到日按北京时间重置，与本机时区无关
function getTodayDateStr() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

async function getConfig() {
  const data = await chrome.storage.local.get(['config', 'authData']);
  return {
    config: { ...DEFAULT_CONFIG, ...(data.config || {}) },
    authData: data.authData || null
  };
}

async function updateConfig(newConfig) {
  const { config } = await getConfig();
  const merged = { ...config, ...newConfig };
  await chrome.storage.local.set({ config: merged });
  return merged;
}

function showNotification(title, message, isError = false) {
  getConfig().then(({ config }) => {
    if (!config.enableNotification) return;
    chrome.notifications.create({
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: title || '星驰API签到助手',
      message: message || '',
      priority: isError ? 2 : 1
    });
  }).catch(() => {});
}

// 接口统一返回 {code, message, reason, data}，code === 0 才算成功
async function parseResponse(res) {
  const body = await res.json().catch(() => null);
  const ok = res.ok && !!body && body.code === 0;
  return { ok, status: res.status, data: ok ? (body.data || {}) : null, body: body || {} };
}

// 服务端会轮换 refresh token，必须每次从 storage 读取最新值
async function refreshAuthToken() {
  const { authData } = await getConfig();
  if (!authData || !authData.refreshToken) return null;
  try {
    const res = await fetch(`${BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: authData.refreshToken })
    });
    const { ok, data } = await parseResponse(res);
    if (!ok || !data.access_token) return null;
    const newAuth = {
      ...authData,
      authToken: data.access_token,
      refreshToken: data.refresh_token || authData.refreshToken,
      expiresAt: Date.now() + (data.expires_in || 3600) * 1000
    };
    await chrome.storage.local.set({ authData: newAuth });
    console.log('[自动签到] 令牌刷新成功');
    return newAuth.authToken;
  } catch (err) {
    console.warn('[自动签到] 刷新令牌失败:', err);
    return null;
  }
}

async function requestCheckin(method, token) {
  const res = await fetch(`${BASE_URL}/user/checkin`, {
    method,
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'X-User-UI-Request': '1'
    }
  });
  if (res.status === 401) return { needRefresh: true };
  return parseResponse(res);
}

// 401 时刷新一次令牌后重试；返回 null 表示会话失效
async function requestWithRefresh(method, token) {
  let res = await requestCheckin(method, token);
  if (!res.needRefresh) return { res, token };
  console.log('[自动签到] 令牌过期，尝试刷新...');
  const refreshed = await refreshAuthToken();
  if (!refreshed) return null;
  res = await requestCheckin(method, refreshed);
  return res.needRefresh ? null : { res, token: refreshed };
}

async function doCheckin(isManual) {
  const today = getTodayDateStr();
  const { config, authData } = await getConfig();

  if (!isManual && config.lastCheckinDate === today && DONE_STATUSES.includes(config.lastCheckinStatus)) {
    console.log(`[自动签到] 今日(${today})已签到过，无需重复签到`);
    return { success: true, status: config.lastCheckinStatus, message: config.lastCheckinMsg };
  }

  const finish = async (status, msg, notifyTitle, extra = {}) => {
    const done = DONE_STATUSES.includes(status);
    // 自动触发时同一失败状态只通知一次，避免每小时重复弹窗
    const changed = config.lastCheckinStatus !== status || config.lastCheckinMsg !== msg;
    await updateConfig({
      ...(done ? { lastCheckinDate: today } : {}),
      lastCheckinStatus: status,
      lastCheckinMsg: msg,
      lastCheckinTime: Date.now()
    });
    if (notifyTitle && (isManual || status === 'success' || (!done && changed))) {
      showNotification(notifyTitle, msg, !done);
    }
    return { success: done, status, message: msg, ...extra };
  };

  if (!authData || !authData.authToken) {
    return finish('no_token', '未检测到星驰API登录凭据，请先在浏览器登录星驰API控制台', '未登录星驰API');
  }

  const expiredMsg = '登录会话已过期，请重新登录星驰API控制台';

  const statusResult = await requestWithRefresh('GET', authData.authToken);
  if (!statusResult) return finish('no_token', expiredMsg, '会话已失效');

  const statusData = statusResult.res.ok ? statusResult.res.data : null;
  if (statusData) {
    if (statusData.enabled === false) {
      return finish('disabled', '星驰API系统当前未开启每日签到功能', null);
    }
    if (statusData.claimed_today === true) {
      return finish('already', `今日已签到 (累计签到 ${statusData.total_count || 0} 次)`, '星驰API签到', { checkinData: statusData });
    }
  }

  const postResult = await requestWithRefresh('POST', statusResult.token);
  if (!postResult) return finish('no_token', expiredMsg, '签到失败');

  const { res } = postResult;
  if (res.ok) {
    const amount = res.data.amount;
    const msg = amount !== undefined ? `签到成功，获得 ${amount} 额度！` : '签到成功！';
    return finish('success', msg, '星驰API 签到成功 🎉', { data: res.data });
  }

  const body = res.body;
  if (body.reason === 'CHECKIN_ALREADY_CLAIMED' || (body.message && body.message.includes('已经签到'))) {
    return finish('already', '今天已经签到过了', '星驰API 签到提醒');
  }

  return finish('error', body.message || `签到失败 (HTTP ${res.status})`, '星驰API 签到失败 ⚠️');
}

let inflightCheckin = null;

// 多个触发源（启动、定时器、页面同步、手动）共用同一次签到，避免并发签到和并发刷新令牌
function runCheckin(isManual = false) {
  if (!inflightCheckin) {
    inflightCheckin = doCheckin(isManual)
      .catch(async (err) => {
        const msg = `签到请求异常: ${err.message || err}`;
        console.error('[自动签到]', err);
        await updateConfig({ lastCheckinStatus: 'error', lastCheckinMsg: msg, lastCheckinTime: Date.now() }).catch(() => {});
        if (isManual) showNotification('星驰API 签到失败 ⚠️', msg, true);
        return { success: false, status: 'error', message: msg };
      })
      .finally(() => { inflightCheckin = null; });
  }
  return inflightCheckin;
}

// 浏览器重启后 alarm 可能被清除，SW 每次启动都检查一遍
chrome.alarms.get(ALARM_NAME).then((alarm) => {
  if (!alarm) chrome.alarms.create(ALARM_NAME, { periodInMinutes: 60 });
});

chrome.runtime.onStartup.addListener(async () => {
  const { config } = await getConfig();
  if (config.autoCheckinOnStartup) {
    // 延迟执行，避开启动初期网络未就绪
    setTimeout(() => runCheckin(false), 3000);
  }
});

chrome.runtime.onInstalled.addListener(async (details) => {
  const { config } = await getConfig();
  if (details.reason === 'install') {
    showNotification('星驰API签到助手已安装', '登录 xingchiapi.com 即可自动同步凭据并每日启动签到');
  } else if (config.autoCheckinOnStartup) {
    runCheckin(false);
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  const { config } = await getConfig();
  if (config.dailyAlarmEnabled) runCheckin(false);
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!request || !request.type) return false;

  switch (request.type) {
    case 'SYNC_AUTH_DATA': {
      const payload = request.payload || {};
      chrome.storage.local.get(['authData'], (result) => {
        const oldAuth = result.authData || {};
        // 页面令牌与上次同步的相同，说明扩展持有的可能是后台刷新过的更新令牌，不能用页面旧值覆盖
        // 同时把新令牌回传给页面，否则网站会拿已被轮换作废的 refresh token 刷新而掉线
        if (payload.authToken === oldAuth.pageToken) {
          const newer = oldAuth.authToken !== payload.authToken;
          sendResponse({
            success: true,
            newerAuth: newer ? { authToken: oldAuth.authToken, refreshToken: oldAuth.refreshToken, expiresAt: oldAuth.expiresAt } : null
          });
          runCheckin(false);
          return;
        }
        const newAuth = {
          ...oldAuth,
          authToken: payload.authToken,
          pageToken: payload.authToken,
          refreshToken: payload.refreshToken || oldAuth.refreshToken,
          user: payload.user || oldAuth.user,
          expiresAt: payload.expiresAt || oldAuth.expiresAt,
          updatedAt: Date.now()
        };
        chrome.storage.local.set({ authData: newAuth }, () => {
          console.log('[自动签到] 凭证存储已更新, 用户:', newAuth.user ? (newAuth.user.username || newAuth.user.email) : '已同步');
          sendResponse({ success: true });
          runCheckin(false);
        });
      });
      return true;
    }

    case 'TRIGGER_CHECKIN': {
      runCheckin(true).then(sendResponse);
      return true;
    }

    case 'GET_STATUS_INFO': {
      getConfig().then(async ({ config, authData }) => {
        let checkinDetail = null;
        if (authData && authData.authToken) {
          try {
            const res = await requestCheckin('GET', authData.authToken);
            if (res.ok) checkinDetail = res.data;
          } catch (_) {}
        }
        sendResponse({ config, authData, checkinDetail, todayDate: getTodayDateStr() });
      });
      return true;
    }

    case 'UPDATE_CONFIG': {
      updateConfig(request.payload || {}).then((updated) => {
        sendResponse({ success: true, config: updated });
      });
      return true;
    }

    default:
      return false;
  }
});
